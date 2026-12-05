/**
 * Composition root: loads configuration and creates the long-lived services
 * every route factory needs. Nothing here touches the network listener.
 */

import { loadConfig, loadFingerprint, getConfig } from "../config/config.js";
import { initContext } from "../config/context.js";
import type { AppConfig } from "../config/schema.js";
import { AccountPool } from "../account/account-pool.js";
import { UsageStatsStore } from "../account/usage-stats.js";
import { CookieJar } from "../upstream/cookie-jar.js";
import { getWsPool, setWsPoolConfig } from "../upstream/ws/pool.js";
import { initProxy } from "../tls/proxy.js";
import { initTransport } from "../tls/transport.js";
import { loadStaticModels } from "../models/model-store.js";

export interface AppContainer {
  config: AppConfig;
  accountPool: AccountPool;
  cookieJar: CookieJar;
  usageStats: UsageStatsStore;
}

export async function createContainer(): Promise<AppContainer> {
  console.log("[Init] Loading configuration...");
  const config = loadConfig();
  if (!process.env.PROXY_API_KEY?.trim()) {
    throw new Error("PROXY_API_KEY is required. Set it in the process environment before starting codex-proxy.");
  }
  const fingerprint = loadFingerprint();

  // Static model catalog must exist before transport/auth init.
  loadStaticModels();

  // Detect outbound proxy (config > env > auto-detect local ports), then TLS transport.
  await initProxy();
  const transport = await initTransport();
  initContext(config, fingerprint, transport);

  const accountPool = new AccountPool();
  // Reloaded / disabled credentials must not keep using pooled upstream sockets.
  accountPool.onInvalidated((entryId) => getWsPool().evictByEntryId(entryId));
  const cookieJar = new CookieJar();

  // Wire the upstream WS pool to user config. Without this `getWsPool()` would
  // always use DEFAULT_WS_POOL_CONFIG and ignore `ws_pool.enabled: false`.
  const cfg = getConfig();
  setWsPoolConfig({
    enabled: cfg.ws_pool.enabled,
    maxAgeMs: cfg.ws_pool.max_age_ms,
    maxPerAccount: cfg.ws_pool.max_per_account,
  });

  const usageStats = new UsageStatsStore();
  usageStats.recoverBaseline(accountPool);

  return { config, accountPool, cookieJar, usageStats };
}
