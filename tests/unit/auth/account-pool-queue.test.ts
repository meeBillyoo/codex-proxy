import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountPool } from "@src/auth/account-pool.js";
import { ConfigSchema, setConfigForTesting } from "@src/config.js";

// Keep connection-pool side effects out of the account scheduling contract.
vi.mock("@src/proxy/ws-pool.js", () => ({ getWsPool: () => ({ evictByEntryId: vi.fn() }) }));

describe("AccountPool bounded FIFO queue", () => {
  let pool: AccountPool;

  beforeEach(() => {
    vi.useFakeTimers();
    setConfigForTesting(ConfigSchema.parse({
      api: {}, client: {}, model: {}, server: {}, session: {},
      auth: { max_concurrent_per_account: 6, max_queued_requests: 8, queue_timeout_ms: 180_000 },
      quota: { skip_exhausted: false },
    }));
    pool = new AccountPool();
  });

  afterEach(() => {
    pool.destroy();
    vi.useRealTimers();
  });

  function occupySlots() {
    const accounts = Array.from({ length: 6 }, () => pool.acquire({ model: "codex" }));
    expect(accounts.every(Boolean)).toBe(true);
    expect(pool.acquire()).toBeNull();
  }

  it("runs six requests, queues eight, and refuses the next request without taking a slot", async () => {
    occupySlots();
    const waiting = Array.from({ length: 8 }, () => pool.acquireQueued({ model: "codex" }));
    expect(pool.getCapacitySummary()).toMatchObject({ total_slots: 6, used_slots: 6, queued_requests: 8, queue_limit: 8, queue_timeout_ms: 180_000 });
    await expect(pool.acquireQueued()).rejects.toMatchObject({ code: "account_queue_full" });
    expect(pool.getCapacitySummary().queued_requests).toBe(8);
    pool.destroy();
    expect(await Promise.all(waiting)).toEqual(Array(8).fill(null));
  });

  it("grants released slots in FIFO order across models without admitting synchronous callers first", async () => {
    occupySlots();
    const granted: string[] = [];
    const first = pool.acquireQueued({ model: "model-a" }).then((a) => { granted.push("first"); return a; });
    const second = pool.acquireQueued({ model: "model-b" }).then((a) => { granted.push("second"); return a; });
    pool.releaseWithoutCounting("codex-cli");
    expect(pool.acquire()).toBeNull();
    expect(await first).toMatchObject({ entryId: "codex-cli" });
    expect(granted).toEqual(["first"]);
    expect(pool.getCapacitySummary()).toMatchObject({ used_slots: 6, queued_requests: 1 });
    pool.releaseWithoutCounting("codex-cli");
    expect(await second).toMatchObject({ entryId: "codex-cli" });
    expect(granted).toEqual(["first", "second"]);
    expect(pool.getCapacitySummary()).toMatchObject({ used_slots: 6, queued_requests: 0 });
  });

  it("removes canceled requests immediately and does not consume an execution slot", async () => {
    occupySlots();
    const abort = new AbortController();
    const waiting = pool.acquireQueued({ signal: abort.signal });
    const rejected = expect(waiting).rejects.toMatchObject({ name: "AbortError" });
    abort.abort();
    await rejected;
    expect(pool.getCapacitySummary()).toMatchObject({ used_slots: 6, queued_requests: 0 });
    const next = pool.acquireQueued();
    pool.releaseWithoutCounting("codex-cli");
    expect(await next).not.toBeNull();
    expect(pool.getCapacitySummary()).toMatchObject({ used_slots: 6, queued_requests: 0 });
  });

  it("waits up to 180 seconds and removes timed-out requests before granting a released slot", async () => {
    occupySlots();
    const waiting = pool.acquireQueued();
    const rejected = expect(waiting).rejects.toMatchObject({ code: "account_queue_timeout" });
    await vi.advanceTimersByTimeAsync(179_999);
    expect(pool.getCapacitySummary().queued_requests).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await rejected;
    expect(pool.getCapacitySummary()).toMatchObject({ used_slots: 6, queued_requests: 0 });
    pool.releaseWithoutCounting("codex-cli");
    expect(pool.getCapacitySummary().used_slots).toBe(5);
  });

  it("does not expire live slots at five minutes or clear them when account status changes", async () => {
    occupySlots();
    await vi.advanceTimersByTimeAsync(300_001);
    expect(pool.acquire()).toBeNull();
    const waiting = pool.acquireQueued();
    pool.markStatus("codex-cli", "disabled");
    expect(await waiting).toBeNull();
    pool.markStatus("codex-cli", "active");
    expect(pool.getCapacitySummary()).toMatchObject({ used_slots: 6, queued_requests: 0 });
    expect(pool.acquire()).toBeNull();
  });

  it("does not queue unavailable credentials or already canceled requests", async () => {
    pool.markStatus("codex-cli", "disabled");
    expect(await pool.acquireQueued()).toBeNull();
    pool.markStatus("codex-cli", "active");
    const abort = new AbortController();
    abort.abort();
    await expect(pool.acquireQueued({ signal: abort.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(pool.getCapacitySummary()).toMatchObject({ used_slots: 0, queued_requests: 0 });
  });
});
