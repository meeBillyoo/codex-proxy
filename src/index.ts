/**
 * CLI entry point (`npm start` → dist/index.js, `npm run dev` → tsx src/index.ts).
 * Starts the server with port-in-use retries and handles graceful shutdown.
 * Embedders (the Lite bundle) import startServer from ./app/server.js instead.
 */

import "./observability/install-dev-logger.js";

import { startServer, type ServerHandle } from "./app/server.js";
import { getTransport } from "./tls/transport.js";
import { getWsPool } from "./upstream/ws/pool.js";

const MAX_START_RETRIES = 10;
const START_RETRY_DELAY_MS = 1000;
const SHUTDOWN_TIMEOUT_MS = 10_000;

async function startWithRetry(): Promise<ServerHandle> {
  // A previous process may still be releasing the port after a self-update restart.
  for (let attempt = 1; ; attempt++) {
    try {
      return await startServer();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "EADDRINUSE" && attempt < MAX_START_RETRIES) {
        console.warn(`[Init] Port in use, retrying in ${START_RETRY_DELAY_MS}ms (attempt ${attempt}/${MAX_START_RETRIES})...`);
        await new Promise((r) => setTimeout(r, START_RETRY_DELAY_MS));
        continue;
      }
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[Init] Failed to start server: ${msg}`);
      console.error("[Init] Make sure config/default.yaml and config/fingerprint.yaml exist and are valid YAML.");
      process.exit(1);
    }
  }
}

function installShutdownHandlers(handle: ServerHandle): void {
  let shutdownCalled = false;
  const shutdown = () => {
    if (shutdownCalled) return;
    shutdownCalled = true;
    console.log("\n[Shutdown] Stopping new connections...");

    const forceExit = setTimeout(() => {
      console.error("[Shutdown] Timeout after 10s — forcing exit");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref?.();

    handle.close().then(async () => {
      getTransport().destroy?.();
      try {
        await getWsPool().shutdown();
      } catch { /* never throws today, but defend against future regressions */ }
      console.log("[Shutdown] Server closed, cleanup complete.");
      clearTimeout(forceExit);
      process.exit(0);
    }).catch((err) => {
      console.error("[Shutdown] Error during cleanup:", err instanceof Error ? err.message : err);
      clearTimeout(forceExit);
      process.exit(1);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

async function main(): Promise<void> {
  const handle = await startWithRetry();
  installShutdownHandlers(handle);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.kill(process.pid, "SIGTERM");
  setTimeout(() => process.exit(1), 2000).unref();
});
