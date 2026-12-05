import { describe, it, expect, vi, beforeEach } from "vitest";
import { Hono } from "hono";

const mockConfig = {
  server: {
    proxy_api_key: null as string | null,
    trust_proxy: false,
  },
  model: {
    default: "gpt-5.3-codex",
    default_reasoning_effort: null as string | null,
    default_service_tier: null as string | null,
    suppress_desktop_directives: false,
  },
  auth: {
    rate_limit_backoff_seconds: 60,
    request_interval_ms: 0,
  },
  logs: {
    capture_body: false,
  },
};

let mockCreateResponse: (() => Promise<Response>) | null = null;

vi.mock("@src/config/config.js", () => ({
  getConfig: vi.fn(() => mockConfig),
}));

vi.mock("@src/observability/request-log/entry.js", () => ({
  enqueueLogEntry: vi.fn(),
}));

vi.mock("@src/utils/retry.js", () => ({
  withRetry: vi.fn(async (fn: () => Promise<unknown>) => fn()),
}));

vi.mock("@src/upstream/codex-api.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@src/upstream/codex-api.js")>();
  return {
    ...actual,
    CodexApi: vi.fn().mockImplementation(function () {
      return {
        tag: "codex",
        createResponse: vi.fn((): Promise<Response> => {
          if (mockCreateResponse) return mockCreateResponse();
          return Promise.resolve(new Response("data: {}\n\n"));
        }),
        parseStream: vi.fn(async function* () {
          yield { event: "response.completed", data: { response: { id: "resp_ok" } } };
        }),
      };
    }),
  };
});

import { AccountQueueError } from "@src/account/account-pool.js";
import { CodexApiError } from "@src/upstream/codex-types.js";
import { createResponsesRoutes } from "@src/http/routes/responses.js";

function createMockAccountPool() {
  return {
    isAuthenticated: vi.fn(() => true),
    validateProxyApiKey: vi.fn(() => true),
    async acquireQueued(options: { model?: string } = {}) {
      return this.acquire({ model: options.model });
    },
    acquire: vi.fn(() => ({
      entryId: "entry_1",
      token: "token_1",
      accountId: "acct_1",
      prevSlotMs: null,
    })),
    release: vi.fn(),
    getEntry: vi.fn(() => ({
      email: "test@example.com",
      planType: null,
      cachedQuota: null,
    })),
    updateCachedQuota: vi.fn(),
    syncRateLimitWindow: vi.fn(),
    markRateLimited: vi.fn(),
    markStatus: vi.fn(),
    hasAvailableAccounts: vi.fn(() => false),
    getPoolSummary: vi.fn(() => ({
      total: 1,
      active: 0,
      expired: 0,
      quota_exhausted: 0,
      rate_limited: 0,
      refreshing: 0,
      disabled: 0,
      banned: 0,
    })),
    recordEmptyResponse: vi.fn(),
  };
}

function parseFirstSSEEvent(text: string): { event: string; data: unknown } {
  const block = text.trim().split("\n\n").find(Boolean);
  if (!block) throw new Error("No SSE event found");

  const lines = block.split("\n");
  const eventLine = lines.find((line) => line.startsWith("event: "));
  const data = lines
    .filter((line) => line.startsWith("data: "))
    .map((line) => line.slice("data: ".length))
    .join("\n");

  return {
    event: eventLine?.slice("event: ".length) ?? "",
    data: JSON.parse(data) as unknown,
  };
}

describe("/v1/responses stream error formatting", () => {
  beforeEach(() => {
    mockCreateResponse = null;
    vi.clearAllMocks();
  });

  it("emits upstream_transport_error when the upstream request fails before SSE starts", async () => {
    mockCreateResponse = () =>
      Promise.reject(new CodexApiError(0, "error sending request for url"));

    const accountPool = createMockAccountPool();
    const routes = createResponsesRoutes(accountPool as never);
    const app = new Hono();
    app.use("*", async (c, next) => {
      c.set("authRole", "master");
      await next();
    });
    app.route("/", routes);

    const res = await app.request("/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "codex",
        input: [{ role: "user", content: "Hello" }],
        stream: true,
      }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/event-stream");

    const event = parseFirstSSEEvent(await res.text());
    expect(event.event).toBe("response.failed");
    expect(event.data).toMatchObject({
      type: "response.failed",
      response: {
        status: "failed",
        error: {
          type: "server_error",
          code: "upstream_transport_error",
          message: "error sending request for url",
        },
      },
      error: {
        type: "server_error",
        code: "upstream_transport_error",
        message: "error sending request for url",
      },
    });
    expect(accountPool.release).toHaveBeenCalledWith("entry_1", undefined);
  });

  it("exposes account_busy when all per-account concurrency slots are occupied", async () => {
    const accountPool = {
      ...createMockAccountPool(),
      acquire: vi.fn(() => null),
      isQuotaBlocked: vi.fn(() => false),
      getAvailability: vi.fn(() => ({
        available: false,
        reason: "busy" as const,
        maxConcurrent: 10,
        usedSlots: 10,
      })),
    };
    const routes = createResponsesRoutes(accountPool as never);
    const app = new Hono();
    app.use("*", async (c, next) => {
      c.set("authRole", "master");
      await next();
    });
    app.route("/", routes);

    const res = await app.request("/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "codex",
        input: [{ role: "user", content: "Hello" }],
        stream: true,
      }),
    });

    expect(res.status).toBe(503);
    expect(res.headers.get("x-codex-proxy-error-code")).toBe("account_busy");
    const event = parseFirstSSEEvent(await res.text());
    expect(event.event).toBe("response.failed");
    expect(event.data).toMatchObject({
      type: "response.failed",
      error: {
        type: "server_error",
        code: "account_busy",
        message: expect.stringContaining("10/10 concurrency slots in use"),
      },
    });
  });
  it.each(["account_queue_full", "account_queue_timeout"] as const)("exposes %s as retryable HTTP 503 with a Responses failure event", async (code) => {
    const accountPool = createMockAccountPool();
    accountPool.acquireQueued = vi.fn(async () => { throw new AccountQueueError(code); });
    const app = new Hono();
    app.use("*", async (c, next) => { c.set("authRole", "master"); await next(); });
    app.route("/", createResponsesRoutes(accountPool as never));
    const res = await app.request("/v1/responses", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "codex", input: "Hello", stream: true }),
    });
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("5");
    expect(res.headers.get("x-codex-proxy-error-code")).toBe(code);
    expect(parseFirstSSEEvent(await res.text())).toMatchObject({ event: "response.failed", data: { error: { code } } });
    expect(accountPool.acquire).not.toHaveBeenCalled();
    expect(accountPool.release).not.toHaveBeenCalled();
  });

});
