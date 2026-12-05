/**
 * WebSocket connection pool for upstream Codex Responses API.
 *
 * ## Why
 *
 * OpenAI's WebSocket gateway routes each new connection to a backend instance
 * via load-balancer hashing of the connection ID. Within a connection, all
 * requests stay on the same backend, which keeps the prompt cache warm.
 * Across connections, the LB ignores `prompt_cache_key`, `previous_response_id`,
 * and `x-codex-installation-id` as routing hints — so re-opening a fresh WS
 * for every turn (which the proxy used to do) randomly bounces between
 * backend instances and produces erratic 5%~99% cache hit rates.
 *
 * Real Codex CLI sidesteps this by maintaining `WebsocketSession.connection`
 * (codex-rs `core/src/client.rs:802`) and reusing it across turns until the
 * server-side 60-minute connection cap kicks in.
 *
 * This pool replicates that behavior: pin same `(entryId, conversationId)`
 * to the same physical WS for all turns, so the upstream LB pins us to the
 * same backend and prompt cache stays warm.
 *
 * ## Design
 *
 * - **Pool key**: `${entryId}:${conversationId}` — both stable across turns
 *   (entryId from `account/account-pool.ts`, conversationId from
 *   `proxy-handler.ts:226`). Empty conversationId → don't pool.
 * - **Per-WS strict serial**: Codex protocol requires one in-flight at a
 *   time per WS (mirrors codex-rs's `last_response_rx` pattern). Pool busy
 *   → caller bypasses to `openOneShotWs` (no internal queue, no deadlock).
 * - **No idle TTL**: kept open until natural death (server close / TCP RST →
 *   immediate evict), `max_age_ms` (55 min, leaves 5 min margin under the
 *   server's 60 min hard cap), or account state change (refresh / banned /
 *   disabled / rate-limited → cascade evict via `evictByEntryId`).
 * - **Account slot decoupled**: WS lifecycle is independent of the
 *   account-pool acquire/release slot. `proxy-handler` releases the slot
 *   when the stream finishes; the WS stays in the pool for the next turn.
 *
 * ## Failure semantics
 *
 * - WS dies **before** first response frame on a reused connection →
 *   `WsReusedConnectionError` (caller may retry once with a fresh WS).
 * - WS dies **after** the first frame (mid-stream RST) → `controller.error()`
 *   on the live ReadableStream. Cannot retry — the client already saw
 *   partial data, must propagate the error.
 * - Caller `AbortSignal.abort()` → reject current send + immediately evict
 *   the WS (server may continue pushing tail frames that would corrupt the
 *   next reuser).
 */

import {
  PersistentWs,
  type PersistentWsHooks,
} from "./persistent-ws.js";

// ── WsConnectionPool ───────────────────────────────────────────────

export interface WsPoolConfig {
  enabled: boolean;
  maxAgeMs: number;
  maxPerAccount: number;
}

export const DEFAULT_WS_POOL_CONFIG: WsPoolConfig = {
  enabled: true,
  maxAgeMs: 3_300_000, // 55 minutes (under server's 60-min hard cap). Mirrored in `IMPLICIT_RESUME_MAX_AGE_MS` (proxy-session-helpers.ts) — keep them in sync.
  maxPerAccount: 8,
};

export interface AcquireResult {
  ws: PersistentWs;
  reused: boolean;
}

export type AcquireBypassReason =
  | "busy"
  | "cap"
  | "dead"
  | "expired"
  | "disabled"
  | "no_key"
  | "missing_owner"
  | "account_mismatch";

export interface AcquireBypass {
  bypass: AcquireBypassReason;
}

export type ResponseOwnerBypassReason = Exclude<AcquireBypassReason, "cap">;

export interface ResponseOwnerBypass {
  bypass: ResponseOwnerBypassReason;
}

export interface PersistentWsFactory {
  /** Called when the pool needs a new WS. The factory must construct a
   *  PersistentWs whose `hooks.onDead` callback maps back to the pool. */
  (deps: { entryId: string; poolKey: string; hooks: PersistentWsHooks }): Promise<PersistentWs>;
}

export class WsConnectionPool {
  private readonly map = new Map<string, PersistentWs>();
  private readonly byEntry = new Map<string, Set<string>>();
  /** In-progress factories count against the per-account cap. */
  private readonly pendingCreatesByEntry = new Map<string, number>();
  /** Response IDs are valid only on the physical WS that completed them. */
  private readonly ownerByResponse = new Map<string, string>();
  /** The upstream keeps only the most recent response per physical WS. */
  private readonly responseByPoolKey = new Map<string, string>();
  private readonly config: WsPoolConfig;
  private gcInterval: NodeJS.Timeout | undefined;
  private shuttingDown = false;

  constructor(config: Partial<WsPoolConfig> = {}, opts: { startGc?: boolean; gcIntervalMs?: number } = {}) {
    this.config = { ...DEFAULT_WS_POOL_CONFIG, ...config };
    if (opts.startGc !== false && this.config.enabled) {
      this.gcInterval = setInterval(() => this.gcSweep(), opts.gcIntervalMs ?? 60_000);
      this.gcInterval.unref?.();
    }
  }

  /** Try to get a usable PersistentWs for `(entryId, poolKey)`.
   *
   *  - Empty `poolKey` (no conversationId derivable) → bypass.
   *  - Pool disabled → bypass.
   *  - Hit + tryAcquire → reused=true.
   *  - Hit + busy → bypass(busy).
   *  - Hit + dead/closed → evict + treat as miss.
   *  - Miss + at cap for entryId → bypass(cap).
   *  - Miss + free slot → factory(), insert, reused=false.
   */
  async acquire(
    entryId: string,
    poolKey: string,
    factory: PersistentWsFactory,
  ): Promise<AcquireResult | AcquireBypass> {
    if (!this.config.enabled || this.shuttingDown) {
      return { bypass: "disabled" };
    }
    if (!entryId || !poolKey) {
      return { bypass: "no_key" };
    }

    let existing = this.map.get(poolKey);
    if (existing && (!existing.isAlive() || existing.isExpired(this.config.maxAgeMs))) {
      existing.closeGracefully();
      this.removeEntry(existing);
      existing = undefined;
    }
    if (existing) {
      if (existing.tryAcquire()) {
        return { ws: existing, reused: true };
      }
      return { bypass: "busy" };
    }

    // Miss: reserve capacity before awaiting the factory so concurrent
    // different-key acquires cannot all pass the same per-account cap check.
    const keys = this.byEntry.get(entryId);
    const pendingCreates = this.pendingCreatesByEntry.get(entryId) ?? 0;
    if ((keys?.size ?? 0) + pendingCreates >= this.config.maxPerAccount) {
      return { bypass: "cap" };
    }
    this.pendingCreatesByEntry.set(entryId, pendingCreates + 1);

    let freshRef: PersistentWs | undefined;
    let fresh: PersistentWs;
    try {
      fresh = await factory({
        entryId,
        poolKey,
        hooks: {
          onDead: () => {
            // A same-key connection may have won the factory race. Never let a
            // discarded fresh connection remove that winner from the pool.
            if (freshRef && this.map.get(poolKey) === freshRef) {
              this.removeEntryByKey(poolKey);
            }
          },
          onResponseCompleted: (responseId) => {
            if (freshRef && this.map.get(poolKey) === freshRef) {
              this.registerResponseOwner(poolKey, responseId);
            }
          },
        },
      });
      freshRef = fresh;
    } finally {
      this.releasePendingCreate(entryId);
    }

    // Race: another acquire for the same key may have completed during
    // factory() await. If so, prefer the one already in the map.
    const racer = this.map.get(poolKey);
    if (racer) {
      // Discard the freshly-created ws — close it cleanly.
      fresh.closeGracefully();
      if (racer.isAlive() && racer.tryAcquire()) {
        return { ws: racer, reused: true };
      }
      // Racer is busy too — bypass and let caller open a one-shot.
      return { bypass: "busy" };
    }

    if (!fresh.tryAcquire()) {
      // Should be impossible (we just created it), but be defensive: don't
      // leave a permanently-busy entry in the map.
      fresh.closeGracefully();
      return { bypass: "dead" };
    }

    this.map.set(poolKey, fresh);
    let entryKeys = this.byEntry.get(entryId);
    if (!entryKeys) {
      entryKeys = new Set();
      this.byEntry.set(entryId, entryKeys);
    }
    entryKeys.add(poolKey);
    return { ws: fresh, reused: false };
  }

  /** Atomically acquire the physical WS that owns `previousResponseId`.
   *  This method never creates a connection: a response ID must not cross a
   *  physical WebSocket boundary when store=false. */
  acquireForResponse(entryId: string, previousResponseId: string): AcquireResult | ResponseOwnerBypass {
    if (!this.config.enabled || this.shuttingDown) return { bypass: "disabled" };
    if (!entryId || !previousResponseId) return { bypass: "no_key" };

    const poolKey = this.ownerByResponse.get(previousResponseId);
    if (!poolKey) return { bypass: "missing_owner" };
    const owner = this.map.get(poolKey);
    if (!owner) {
      this.forgetResponseOwner(previousResponseId);
      return { bypass: "missing_owner" };
    }
    if (owner.entryId !== entryId) return { bypass: "account_mismatch" };
    if (!owner.isAlive()) {
      this.removeEntry(owner);
      return { bypass: "dead" };
    }
    if (owner.isExpired(this.config.maxAgeMs)) {
      owner.closeGracefully();
      this.removeEntry(owner);
      return { bypass: "expired" };
    }
    if (!owner.tryAcquire()) return { bypass: "busy" };
    return { ws: owner, reused: true };
  }

  /** Test/diagnostic helper: return the owning physical WS id. */
  ownerWsId(previousResponseId: string): string | null {
    const poolKey = this.ownerByResponse.get(previousResponseId);
    return poolKey ? this.map.get(poolKey)?.id ?? null : null;
  }

  /** Remove a stale response owner without evicting an otherwise healthy WS. */
  forgetResponseOwner(previousResponseId: string): void {
    const poolKey = this.ownerByResponse.get(previousResponseId);
    if (!poolKey) return;
    this.ownerByResponse.delete(previousResponseId);
    if (this.responseByPoolKey.get(poolKey) === previousResponseId) {
      this.responseByPoolKey.delete(poolKey);
    }
  }

  /** Evict every WS for the given entryId. Used when the account is
   *  rate-limited / banned / disabled / refreshed (token rotated). */
  evictByEntryId(entryId: string): void {
    const keys = this.byEntry.get(entryId);
    if (!keys) return;
    // Snapshot keys before iteration — closeGracefully → onDead → removeEntryByKey
    // would mutate the set we're iterating.
    for (const key of [...keys]) {
      const ws = this.map.get(key);
      if (ws) ws.closeGracefully();
    }
    // closeGracefully on a busy ws sets pendingClose; the actual map removal
    // happens when the in-flight request completes. Force-clear the byEntry
    // index now so subsequent acquires don't count against the cap.
    this.byEntry.delete(entryId);
  }

  /** Returns the number of pooled connections for `entryId`. Test helper. */
  countByEntryId(entryId: string): number {
    return this.byEntry.get(entryId)?.size ?? 0;
  }

  /** Returns total pool size. Test helper. */
  size(): number {
    return this.map.size;
  }

  /** Gracefully close all pooled connections. Called from process exit. */
  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    if (this.gcInterval) {
      clearInterval(this.gcInterval);
      this.gcInterval = undefined;
    }
    for (const ws of [...this.map.values()]) {
      ws.closeGracefully();
    }
    // Leave map empty after all entries are forcibly closed; subsequent
    // acquires would fail the disabled check anyway.
    this.map.clear();
    this.byEntry.clear();
    this.pendingCreatesByEntry.clear();
    this.ownerByResponse.clear();
    this.responseByPoolKey.clear();
  }

  /** Periodic sweep: drop dead/expired idle entries. Skips busy ones. */
  gcSweep(): void {
    for (const [, ws] of this.map) {
      if (ws.isBusy()) continue;
      if (!ws.isAlive() || ws.isExpired(this.config.maxAgeMs)) {
        ws.closeGracefully();
      }
    }
  }

  private releasePendingCreate(entryId: string): void {
    const pendingCreates = this.pendingCreatesByEntry.get(entryId);
    if (!pendingCreates || pendingCreates <= 1) {
      this.pendingCreatesByEntry.delete(entryId);
      return;
    }
    this.pendingCreatesByEntry.set(entryId, pendingCreates - 1);
  }

  private registerResponseOwner(poolKey: string, responseId: string): void {
    if (!this.map.has(poolKey)) return;
    const previous = this.responseByPoolKey.get(poolKey);
    if (previous && previous !== responseId) this.ownerByResponse.delete(previous);
    const previousPoolKey = this.ownerByResponse.get(responseId);
    if (previousPoolKey && previousPoolKey !== poolKey) {
      this.responseByPoolKey.delete(previousPoolKey);
    }
    this.responseByPoolKey.set(poolKey, responseId);
    this.ownerByResponse.set(responseId, poolKey);
  }

  private removeEntry(ws: PersistentWs): void {
    this.removeEntryByKey(ws.poolKey);
  }

  private removeEntryByKey(poolKey: string): void {
    const ws = this.map.get(poolKey);
    if (!ws) return;
    this.map.delete(poolKey);
    const ownedResponse = this.responseByPoolKey.get(poolKey);
    if (ownedResponse) {
      this.responseByPoolKey.delete(poolKey);
      this.ownerByResponse.delete(ownedResponse);
    }
    const entryKeys = this.byEntry.get(ws.entryId);
    if (entryKeys) {
      entryKeys.delete(poolKey);
      if (entryKeys.size === 0) this.byEntry.delete(ws.entryId);
    }
  }
}

// ── Singleton (used by app code; tests construct their own) ────────

let _singleton: WsConnectionPool | null = null;

export function getWsPool(): WsConnectionPool {
  if (!_singleton) _singleton = new WsConnectionPool();
  return _singleton;
}

export function setWsPoolConfig(config: Partial<WsPoolConfig>): WsConnectionPool {
  if (_singleton) {
    // Replace existing singleton with new config; let GC clean old one.
    void _singleton.shutdown();
  }
  _singleton = new WsConnectionPool(config);
  return _singleton;
}

/** Test-only: reset the singleton so each test gets a clean pool. */
export function _resetWsPoolForTests(): void {
  if (_singleton) void _singleton.shutdown();
  _singleton = null;
}
