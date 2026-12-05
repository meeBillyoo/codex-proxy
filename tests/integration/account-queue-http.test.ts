import { afterEach, describe, expect, it, vi } from "vitest";
import { request } from "node:http";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { AccountPool } from "@src/account/account-pool.js";
import { ConfigSchema, setConfigForTesting } from "@src/config/config.js";

vi.mock("@src/upstream/ws/pool.js", () => ({ getWsPool: () => ({ evictByEntryId: vi.fn() }) }));

let pool: AccountPool;
afterEach(() => pool?.destroy());

describe("account queue over HTTP", () => {
  it("removes a queued HTTP request when its client disconnects before response headers", async () => {
    setConfigForTesting(ConfigSchema.parse({
      api: {}, client: {}, model: {}, server: {}, session: {},
      auth: { max_concurrent_per_account: 6, max_queued_requests: 8, queue_timeout_ms: 180_000 },
      quota: { skip_exhausted: false },
    }));
    pool = new AccountPool();
    for (let i = 0; i < 6; i++) expect(pool.acquire()).not.toBeNull();
    const queued = Promise.withResolvers<void>();
    const canceled = Promise.withResolvers<void>();
    const app = new Hono();
    app.post("/wait", async (c) => {
      await c.req.text();
      const pending = pool.acquireQueued({ signal: c.req.raw.signal });
      queued.resolve();
      try {
        await pending;
        return c.text("unexpected acquisition", 500);
      } catch {
        canceled.resolve();
        return new Response(null, { status: 499 });
      }
    });
    const listening = Promise.withResolvers<void>();
    const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, () => listening.resolve());
    await listening.promise;
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No HTTP listener");
    const client = request({ hostname: "127.0.0.1", port: address.port, path: "/wait", method: "POST" });
    client.on("error", () => {});
    try {
      client.end("queued request");
      await queued.promise;
      expect(pool.getCapacitySummary()).toMatchObject({ used_slots: 6, queued_requests: 1 });
      client.destroy();
      await canceled.promise;
      expect(pool.getCapacitySummary()).toMatchObject({ used_slots: 6, queued_requests: 0 });
    } finally {
      client.destroy();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
