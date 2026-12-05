import { describe, expect, it } from "vitest";
import type { LogRecord } from "../../hooks/use-logs";
import { computeLogStats, formatCost, formatDuration, formatSpeed, formatTokens } from "../log-format";

function record(partial: Partial<LogRecord>): LogRecord {
  return {
    id: partial.id ?? Math.random().toString(36).slice(2),
    requestId: "req-1",
    direction: "ingress",
    ts: "2026-01-01T00:00:00Z",
    method: "POST",
    path: "/v1/responses",
    ...partial,
  };
}

describe("log formatters", () => {
  it("formats durations, speed, cost and tokens", () => {
    expect(formatDuration(null)).toBe("-");
    expect(formatDuration(250)).toBe("250ms");
    expect(formatDuration(1500)).toBe("1.50s");
    expect(formatSpeed(0)).toBe("-");
    expect(formatSpeed(12.34)).toBe("12.3 t/s");
    expect(formatCost(0)).toBe("-");
    expect(formatCost(0.005)).toBe("$0.0050");
    expect(formatCost(0.1234)).toBe("$0.123");
    expect(formatTokens(999)).toBe("999");
    expect(formatTokens(1500)).toBe("1.5k");
  });
});

describe("computeLogStats", () => {
  it("returns neutral defaults for no records", () => {
    expect(computeLogStats([], "all")).toEqual({
      avgTtft: null,
      avgSpeed: null,
      avgLatency: null,
      totalCost: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCachedTokens: 0,
      successRate: 100,
    });
  });

  it("aggregates latency, tokens, cost and success rate", () => {
    const stats = computeLogStats(
      [
        record({ requestId: "a", status: 200, ttftMs: 100, durationMs: 1000, costUsd: 0.01, usage: { input_tokens: 10, output_tokens: 5, cached_tokens: 2 } }),
        record({ requestId: "b", status: 500, ttftMs: 300, latencyMs: 3000, tokensPerSecond: 20 }),
      ],
      "ingress",
    );
    expect(stats.avgTtft).toBe(200);
    expect(stats.avgLatency).toBe(2000);
    expect(stats.avgSpeed).toBe(20);
    expect(stats.totalCost).toBeCloseTo(0.01);
    expect(stats.totalInputTokens).toBe(10);
    expect(stats.totalOutputTokens).toBe(5);
    expect(stats.totalCachedTokens).toBe(2);
    expect(stats.successRate).toBe(50);
  });

  it("counts each request once when both directions are shown", () => {
    const records = [
      record({ requestId: "same", direction: "ingress", status: 200, usage: { input_tokens: 10, output_tokens: 1 } }),
      record({ requestId: "same", direction: "egress", status: 200, usage: { input_tokens: 10, output_tokens: 1 } }),
    ];
    expect(computeLogStats(records, "all").totalInputTokens).toBe(10);
    expect(computeLogStats(records, "egress").totalInputTokens).toBe(20);
  });
});
