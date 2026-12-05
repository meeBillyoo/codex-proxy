/**
 * startServer(): wires the container, HTTP app, background jobs, the client
 * Responses WebSocket endpoint and the optional Ollama bridge together, then
 * starts listening. Shared by the CLI entry (src/index.ts) and the Lite
 * portable bundle (scripts/portable/server-entry.ts).
 */

import type { Server } from "http";
import { serve } from "@hono/node-server";
import { getConfig, hasLocalOverride } from "../config/config.js";
import { setCloseHandler } from "../update/self-update.js";
import { ResponsesWebSocketServer } from "../http/routes/responses-websocket.js";
import { startOllamaBridge, stopOllamaBridge } from "../integrations/ollama/server.js";
import { installUncaughtErrorHandlers } from "../observability/request-log/error-log.js";
import { awaitServerListening } from "../utils/await-listening.js";
import { createContainer } from "./container.js";
import { createHttpApp } from "./http-app.js";
import { startBackgroundJobs } from "./background.js";

export interface ServerHandle {
  close: () => Promise<void>;
  port: number;
}

export interface StartOptions {
  host?: string;
  port?: number;
}

function urlHostForLocalRequest(host: string): string {
  if (host === "0.0.0.0" || host === "::") return "127.0.0.1";
  if (host.includes(":") && !host.startsWith("[")) return `[${host}]`;
  return host;
}

function printBanner(container: Awaited<ReturnType<typeof createContainer>>, host: string, port: number): void {
  const { accountPool } = container;
  const displayHost = (host === "0.0.0.0" || host === "::") ? "localhost" : host;
  console.log(`
╔══════════════════════════════════════════╗
║           Codex Proxy Server             ║
╠══════════════════════════════════════════╣
║  Status: ${accountPool.isAuthenticated() ? "Authenticated ✓" : "Not logged in  "}             ║
║  Listen: http://${displayHost}:${port}              ║
║  API:    http://${displayHost}:${port}/v1            ║
╚══════════════════════════════════════════╝
`);
  if (accountPool.isAuthenticated()) {
    const user = accountPool.getUserInfo();
    console.log(`  User: ${user?.email ?? "unknown"}`);
    console.log(`  Plan: ${user?.planType ?? "unknown"}`);
    console.log("  Key:  configured through PROXY_API_KEY");
    console.log(`  Auth: ${accountPool.getAuthFilePath()}`);
  } else {
    console.log(`  Run codex login as this OS user, then POST /auth/reload`);
  }
  console.log();
}

/**
 * Core startup logic. Throws on config errors instead of calling process.exit().
 */
export async function startServer(options?: StartOptions): Promise<ServerHandle> {
  // Funnel uncaught errors into the local error log before anything can throw.
  installUncaughtErrorHandlers("server");

  const container = await createContainer();
  const { config, accountPool, cookieJar } = container;
  const app = createHttpApp(container);

  // An explicit local.yaml host wins over programmatic options.
  const port = options?.port ?? config.server.port;
  const host = hasLocalOverride("server", "host")
    ? config.server.host
    : (options?.host ?? config.server.host);

  printBanner(container, host, port);
  const jobs = startBackgroundJobs(container);

  const server = serve({ fetch: app.fetch, hostname: host, port });

  // Client WebSocket upgrades on /v1/responses: each response.create frame is
  // re-dispatched through the same POST handler.
  const responsesWebsocket = new ResponsesWebSocketServer({
    server: server as Server,
    app,
    accountPool,
  });

  // serve() returns before listen() binds; surface bind errors (EADDRINUSE) here.
  await awaitServerListening(server);

  const addr = server.address();
  const actualPort = (addr && typeof addr === "object") ? addr.port : port;
  const upstreamBaseUrl = `http://${urlHostForLocalRequest(host)}:${actualPort}`;
  await startOllamaBridge(getConfig(), { upstreamBaseUrl });

  const close = async (): Promise<void> => {
    await stopOllamaBridge();
    await responsesWebsocket.close();
    return new Promise((resolve) => {
      server.close(() => {
        jobs.stop();
        cookieJar.destroy();
        accountPool.destroy();
        resolve();
      });
    });
  };

  // Lets self-update attempt a graceful shutdown before restarting.
  setCloseHandler(close);

  return { close, port: actualPort };
}
