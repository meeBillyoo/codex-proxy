/**
 * Sends a single test request to one of the proxy's public API endpoints and
 * reports status, latency and a readable error. Used by the Info page's
 * endpoint tester.
 */

export type HttpMethod = "GET" | "POST";

export interface ApiRequest {
  url: string;
  method: HttpMethod;
  body?: Record<string, unknown>;
}

export interface ApiTestResult {
  model: string;
  ok: boolean;
  status: number | null;
  latencyMs: number;
  error: string | null;
}

const PROBE_TIMEOUT_MS = 120_000;

/** Readable message from an error body in OpenAI, Anthropic, Gemini or plain-text form. */
export function extractProbeError(text: string, status: number): string {
  if (!text.trim()) return `HTTP ${status}`;
  try {
    const payload = JSON.parse(text) as Record<string, unknown>;
    if (typeof payload.message === "string") return payload.message;
    if (typeof payload.error === "string") return payload.error;
    if (payload.error && typeof payload.error === "object") {
      const message = (payload.error as Record<string, unknown>).message;
      if (typeof message === "string") return message;
    }
  } catch {
    // Plain-text and SSE errors fall through.
  }
  return text.trim().slice(0, 240);
}

export async function probeEndpoint(request: ApiRequest, model: string, apiKey: string): Promise<ApiTestResult> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  const startedAt = performance.now();

  try {
    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (request.body) headers["Content-Type"] = "application/json";
    const response = await fetch(request.url, {
      method: request.method,
      headers,
      body: request.body ? JSON.stringify(request.body) : undefined,
      signal: controller.signal,
    });
    const text = await response.text();
    return {
      model,
      ok: response.ok,
      status: response.status,
      latencyMs: Math.round(performance.now() - startedAt),
      error: response.ok ? null : extractProbeError(text, response.status),
    };
  } catch (error) {
    return {
      model,
      ok: false,
      status: null,
      latencyMs: Math.round(performance.now() - startedAt),
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}
