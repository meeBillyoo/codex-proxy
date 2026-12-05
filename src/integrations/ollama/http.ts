/** HTTP/CORS/JSON helpers for the Ollama bridge. */

import { isLoopbackHostname } from "../../utils/host.js";

export interface OllamaBridgeOptions {
  upstreamBaseUrl: string;
  proxyApiKey: string | null;
  version: string;
  disableVision: boolean;
  corsAllowNullOrigin?: boolean;
}

export class OllamaBridgeError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "OllamaBridgeError";
  }
}

export const encoder = new TextEncoder();

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

export function getString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function getAllowedCorsOrigin(request?: Request, corsAllowNullOrigin = false): string | null {
  const origin = request?.headers.get("Origin");
  if (!origin) return null;
  if (origin === "null") {
    return corsAllowNullOrigin ? "null" : null;
  }
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return isLoopbackHostname(url.hostname) ? url.origin : null;
  } catch {
    return null;
  }
}

export function responseHeaders(init: HeadersInit, request?: Request, corsAllowNullOrigin = false): Headers {
  const headers = new Headers(init);
  const origin = getAllowedCorsOrigin(request, corsAllowNullOrigin);
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  return headers;
}

export function jsonResponse(status: number, body: unknown, request?: Request, corsAllowNullOrigin = false): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: responseHeaders({
      "Content-Type": "application/json",
    }, request, corsAllowNullOrigin),
  });
}

export function textResponse(status: number, body: string, request?: Request, corsAllowNullOrigin = false): Response {
  return new Response(body, {
    status,
    headers: responseHeaders({
      "Content-Type": "text/plain; charset=utf-8",
    }, request, corsAllowNullOrigin),
  });
}

export function errorResponse(status: number, message: string, request?: Request, corsAllowNullOrigin = false): Response {
  return jsonResponse(status, { error: message }, request, corsAllowNullOrigin);
}

export function corsNoContent(request: Request, corsAllowNullOrigin = false): Response {
  const headers = responseHeaders({}, request, corsAllowNullOrigin);
  if (request.headers.has("Origin") && !headers.has("Access-Control-Allow-Origin")) {
    return new Response(null, { status: 403 });
  }
  headers.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  return new Response(null, {
    status: 204,
    headers,
  });
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (!raw) return {};
  const parsed = safeParseJson(raw);
  if (parsed === null) {
    throw new OllamaBridgeError(400, "Invalid JSON body");
  }
  if (!isRecord(parsed)) {
    throw new OllamaBridgeError(400, "JSON body must be an object");
  }
  return parsed;
}

export function safeParseJson(text: string): unknown | null {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function enqueueJson(controller: ReadableStreamDefaultController<Uint8Array>, value: unknown): void {
  controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
}

export async function copyUpstreamResponse(upstreamResponse: Response, request: Request, corsAllowNullOrigin = false): Promise<Response> {
  const headers = responseHeaders({}, request, corsAllowNullOrigin);
  const contentType = upstreamResponse.headers.get("content-type");
  if (contentType) headers.set("Content-Type", contentType);
  const cacheControl = upstreamResponse.headers.get("cache-control");
  if (cacheControl) headers.set("Cache-Control", cacheControl);
  return new Response(upstreamResponse.body ?? await upstreamResponse.text(), {
    status: upstreamResponse.status,
    headers,
  });
}

/** Headers we forward verbatim from the client to the upstream OpenAI-compat endpoint. */
export const FORWARDED_HEADERS = [
  "content-type",
  "accept",
  "user-agent",
  "x-request-id",
  "traceparent",
  "tracestate",
] as const;
