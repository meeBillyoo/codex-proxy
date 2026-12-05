import { Hono } from "hono";

import { FORWARDED_HEADERS, OllamaBridgeError, OllamaBridgeOptions, copyUpstreamResponse, corsNoContent, errorResponse, getString, jsonResponse, readJsonBody, textResponse } from "./http.js";
import { getCatalog, getModelInfo, makeUpstreamFetch, toOllamaTag, toShowResponse } from "./models.js";
import { handleChat } from "./chat.js";

async function proxyOpenAIRequest(
  request: Request,
  pathname: string,
  upstreamFetch: ReturnType<typeof makeUpstreamFetch>,
  corsAllowNullOrigin = false,
): Promise<Response> {
  const rawBody = request.method === "GET" || request.method === "HEAD"
    ? undefined
    : await request.text();
  const headers: Record<string, string> = {};
  for (const name of FORWARDED_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }
  const upstreamResponse = await upstreamFetch(pathname, {
    method: request.method,
    headers,
    body: rawBody && rawBody.length > 0 ? rawBody : undefined,
  });
  return copyUpstreamResponse(upstreamResponse, request, corsAllowNullOrigin);
}

export function createOllamaBridgeApp(options: OllamaBridgeOptions): Hono {
  const app = new Hono();
  const upstreamFetch = makeUpstreamFetch(options);
  const startedAt = new Date().toISOString();
  const corsAllowNullOrigin = options.corsAllowNullOrigin ?? false;

  app.options("*", (c) => corsNoContent(c.req.raw, corsAllowNullOrigin));

  app.get("/api/version", (c) => jsonResponse(200, { version: options.version }, c.req.raw, corsAllowNullOrigin));

  app.all("/v1/*", async (c) => {
    const search = new URL(c.req.raw.url).search;
    const upstreamPath = c.req.path.replace(/^\/v1/, "");
    return proxyOpenAIRequest(c.req.raw, `${upstreamPath}${search}`, upstreamFetch, corsAllowNullOrigin);
  });

  app.get("/api/tags", async (c) => {
    const catalog = await getCatalog(upstreamFetch);
    return jsonResponse(200, { models: catalog.map((info) => toOllamaTag(info, startedAt)) }, c.req.raw, corsAllowNullOrigin);
  });

  app.post("/api/show", async (c) => {
    const body = await readJsonBody(c.req.raw);
    const model = getString(body.model)?.trim();
    if (!model) return errorResponse(400, "Missing model", c.req.raw, corsAllowNullOrigin);
    const info = await getModelInfo(upstreamFetch, model);
    return jsonResponse(200, toShowResponse(model, info, startedAt, options.disableVision), c.req.raw, corsAllowNullOrigin);
  });

  app.post("/api/chat", async (c) => {
    const body = await readJsonBody(c.req.raw);
    return handleChat(body, upstreamFetch, c.req.raw, corsAllowNullOrigin);
  });

  app.get("/", (c) => textResponse(200, "codex-proxy ollama bridge", c.req.raw, corsAllowNullOrigin));

  app.notFound((c) => errorResponse(404, `Unsupported path: ${c.req.path}`, c.req.raw, corsAllowNullOrigin));

  app.onError((error, c) => {
    if (error instanceof OllamaBridgeError) {
      return errorResponse(error.status, error.message, c.req.raw, corsAllowNullOrigin);
    }
    const message = error instanceof Error ? error.message : String(error);
    return errorResponse(500, message, c.req.raw, corsAllowNullOrigin);
  });

  return app;
}
