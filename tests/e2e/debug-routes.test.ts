/**
 * E2E tests for debug/diagnostics routes.
 *
 * - GET /debug/fingerprint
 * - GET /debug/diagnostics
 */

import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from "vitest";

// ── Mock control ──────────────────────────────────────────────────

let mockRemoteAddress = "127.0.0.1";

vi.mock("@hono/node-server/conninfo", () => ({
  getConnInfo: vi.fn(() => ({ remote: { address: mockRemoteAddress } })),
}));

vi.mock("@src/config/config.js", () => ({
  getConfig: vi.fn(() => ({
    client: {
      app_version: "1.2024.0",
      build_number: "1",
      platform: "darwin",
      arch: "arm64",
      originator: "desktop",
    },
    api: { base_url: "https://chatgpt.com/backend-api" },
    model: { default: "gpt-5.4" },
    server: { proxy_api_key: null },
    auth: {
      rate_limit_backoff_seconds: 60,
      max_concurrent_per_account: 3,
    },
    quota: { skip_exhausted: true },
  })),
  getFingerprint: vi.fn(() => ({
    user_agent_template: "Codex/{version} ({platform}; {arch})",
    header_order: [],
    auth_domains: ["chatgpt.com"],
    auth_domain_exclusions: [],
    default_headers: {},
  })),
}));

vi.mock("@src/config/paths.js", () => ({
  getConfigDir: vi.fn(() => "/tmp/codex-e2e-debug/config"),
  getDataDir: vi.fn(() => "/tmp/codex-e2e-debug/data"),
  getBinDir: vi.fn(() => "/tmp/codex-e2e-debug/bin"),
  isEmbedded: vi.fn(() => false),
}));

vi.mock("fs", () => ({
  existsSync: vi.fn(() => true),
  readFileSync: vi.fn(() => JSON.stringify({
    auth_mode: "chatgpt",
    tokens: { access_token: "test-token", account_id: "acct-test" },
  })),
  writeFileSync: vi.fn(),
  renameSync: vi.fn(),
  mkdirSync: vi.fn(),
}));

vi.mock("@src/tls/transport.js", () => ({
  getTransportInfo: vi.fn(() => ({
    type: "native",
    initialized: true,
    impersonate: false,
  })),
}));

vi.mock("@src/account/jwt-utils.js", () => ({
  decodeJwtPayload: vi.fn(() => ({ exp: Math.floor(Date.now() / 1000) + 3600 })),
  extractChatGptAccountId: vi.fn((token: string) => `acct-${token.slice(0, 8)}`),
  extractUserProfile: vi.fn(() => ({
    email: "test@test.com",
    chatgpt_plan_type: "free",
    chatgpt_user_id: "uid-test",
  })),
  isTokenExpired: vi.fn(() => false),
}));

vi.mock("@src/utils/jitter.js", () => ({
  jitter: vi.fn((val: number) => val),
}));

vi.mock("@src/models/model-store.js", () => ({
  getModelPlanTypes: vi.fn(() => []),
  isPlanFetched: vi.fn(() => true),
}));

// ── Imports ──────────────────────────────────────────────────────

import { Hono } from "hono";
import { createHealthRoutes } from "@src/http/admin/health.js";
import { AccountPool } from "@src/account/account-pool.js";

// ── Helpers ──────────────────────────────────────────────────────

function buildApp(): { app: Hono; pool: AccountPool } {
  const pool = new AccountPool();
  const routes = createHealthRoutes(pool);
  const app = new Hono();
  app.route("/", routes);
  return { app, pool };
}

// ── Tests ────────────────────────────────────────────────────────

let app: Hono;
let pool: AccountPool;
const origEnv = process.env.NODE_ENV;

beforeEach(() => {
  vi.clearAllMocks();
  mockRemoteAddress = "127.0.0.1";
  process.env.NODE_ENV = "development";
  ({ app, pool } = buildApp());
});

afterEach(() => {
  pool?.destroy();
});

afterAll(() => {
  process.env.NODE_ENV = origEnv;
});

describe("GET /health", () => {
  it("returns the current account and concurrency capacity", async () => {
    const acquired = pool.acquire({});
    expect(acquired).not.toBeNull();

    const res = await app.request("/health");
    expect(res.status).toBe(200);
    const body = await res.json() as {
      authenticated: boolean;
      account: { available: boolean; status: string | null };
      concurrency: {
        max_concurrent_per_account: number;
        total_slots: number;
        used_slots: number;
        available_slots: number;
      };
      runtime: {
        public_ip: string | null;
        os_type: string;
        os_version: string;
        cpu_usage_percent: number | null;
        memory_usage_percent: number | null;
        disk_usage_percent: number | null;
        node_version: string;
      };
    };

    expect(body.authenticated).toBe(true);
    expect(body.account.available).toBe(true);
    expect(body.account.status).toBe("active");
    expect(body.concurrency.max_concurrent_per_account).toBe(3);
    expect(body.concurrency.total_slots).toBe(3);
    expect(body.concurrency.used_slots).toBe(1);
    expect(body.concurrency.available_slots).toBe(2);
    expect(body.runtime.public_ip).toBeNull();
    expect(body.runtime.os_type).toBeTruthy();
    expect(body.runtime.os_version).toBeTruthy();
    expect(body.runtime.cpu_usage_percent).toSatisfy((value: number | null) => value == null || (value >= 0 && value <= 100));
    expect(body.runtime.memory_usage_percent).toSatisfy((value: number | null) => value != null && value >= 0 && value <= 100);
    expect(body.runtime.disk_usage_percent).toSatisfy((value: number | null) => value == null || (value >= 0 && value <= 100));
    expect(body.runtime.node_version).toContain("v");
  });
});

describe("GET /debug/fingerprint", () => {
  it("returns fingerprint data from localhost", async () => {
    const res = await app.request("/debug/fingerprint");
    expect(res.status).toBe(200);
    const body = await res.json() as {
      headers: { "User-Agent": string };
      client: { app_version: string };
      model: { default: string };
    };
    expect(body.headers["User-Agent"]).toContain("Codex/");
    expect(body.client.app_version).toBe("1.2024.0");
    expect(body.model.default).toBe("gpt-5.4");
  });

  it("returns 404 in production from non-localhost", async () => {
    process.env.NODE_ENV = "production";
    mockRemoteAddress = "203.0.113.1";

    const res = await app.request("/debug/fingerprint");
    expect(res.status).toBe(404);
  });

  it("allows access in production from localhost", async () => {
    process.env.NODE_ENV = "production";
    mockRemoteAddress = "127.0.0.1";

    const res = await app.request("/debug/fingerprint");
    expect(res.status).toBe(200);
  });
});

describe("GET /debug/diagnostics", () => {
  it("returns diagnostic info", async () => {
    const res = await app.request("/debug/diagnostics");
    expect(res.status).toBe(200);
    const body = await res.json() as {
      transport: { type: string; initialized: boolean; impersonate: boolean };
      account: { available: boolean };
      paths: { bin: string; config: string; data: string };
      runtime: { platform: string; node_version: string };
    };
    expect(body.transport.type).toBe("native");
    expect(body.transport.initialized).toBe(true);
    expect(body.transport.impersonate).toBe(false);
    expect(body.account.available).toBe(true);
    expect(body.paths.bin).toBe("/tmp/codex-e2e-debug/bin");
    expect(body.runtime.node_version).toContain("v");
  });

  it("returns 404 in production from non-localhost", async () => {
    process.env.NODE_ENV = "production";
    mockRemoteAddress = "203.0.113.1";

    const res = await app.request("/debug/diagnostics");
    expect(res.status).toBe(404);
  });
});
