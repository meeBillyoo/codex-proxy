/** Formatting and aggregate statistics for request-log records. */

import type { LogFilterDirection, LogRecord } from "../hooks/use-logs";

export function formatDuration(ms?: number | null): string {
  if (ms == null) return "-";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function formatSpeed(tokPerSec?: number | null): string {
  if (tokPerSec == null || tokPerSec <= 0) return "-";
  return `${tokPerSec.toFixed(1)} t/s`;
}

export function formatCost(usd?: number | null): string {
  if (usd == null || usd === 0) return "-";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(3)}`;
}

export function formatTokens(tokens?: number | null): string {
  if (tokens == null) return "-";
  if (tokens < 1000) return `${tokens}`;
  return `${(tokens / 1000).toFixed(1)}k`;
}

export interface LogStats {
  avgTtft: number | null;
  avgSpeed: number | null;
  avgLatency: number | null;
  totalCost: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCachedTokens: number;
  successRate: number;
}

/**
 * Aggregate observability metrics over the loaded records. In "all" mode
 * ingress and egress entries share a requestId, so each request counts once.
 */
export function computeLogStats(records: readonly LogRecord[], direction: LogFilterDirection): LogStats {
  if (records.length === 0) {
    return {
      avgTtft: null as number | null,
      avgSpeed: null as number | null,
      avgLatency: null as number | null,
      totalCost: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCachedTokens: 0,
      successRate: 100,
    };
  }

  let ttftSum = 0;
  let ttftCount = 0;
  let speedSum = 0;
  let speedCount = 0;
  let latencySum = 0;
  let latencyCount = 0;
  let totalCost = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCachedTokens = 0;
  let successCount = 0;
  let completedCount = 0;

  const seenRequestIds = new Set<string>();
  for (const r of records) {
    if (direction === "all" && r.requestId) {
      if (seenRequestIds.has(r.requestId)) continue;
      seenRequestIds.add(r.requestId);
    }
    if (r.status != null) {
      completedCount++;
      if (r.status >= 200 && r.status < 400) {
        successCount++;
      }
    }
    if (r.ttftMs != null && r.ttftMs > 0) {
      ttftSum += r.ttftMs;
      ttftCount++;
    }
    if (r.tokensPerSecond != null && r.tokensPerSecond > 0) {
      speedSum += r.tokensPerSecond;
      speedCount++;
    }
    const lat = r.durationMs ?? r.latencyMs;
    if (lat != null && lat >= 0) {
      latencySum += lat;
      latencyCount++;
    }
    if (r.costUsd != null && r.costUsd > 0) {
      totalCost += r.costUsd;
    }
    if (r.usage) {
      totalInputTokens += r.usage.input_tokens ?? 0;
      totalOutputTokens += r.usage.output_tokens ?? 0;
      totalCachedTokens += r.usage.cached_tokens ?? 0;
    }
  }

  return {
    avgTtft: ttftCount > 0 ? Math.round(ttftSum / ttftCount) : null,
    avgSpeed: speedCount > 0 ? Math.round((speedSum / speedCount) * 10) / 10 : null,
    avgLatency: latencyCount > 0 ? Math.round(latencySum / latencyCount) : null,
    totalCost,
    totalInputTokens,
    totalOutputTokens,
    totalCachedTokens,
    successRate: completedCount > 0 ? Math.round((successCount / completedCount) * 100) : 100,
  };
}
