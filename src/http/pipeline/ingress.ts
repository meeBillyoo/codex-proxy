/**
 * Shared ingress helpers for the protocol routes (chat, messages, gemini,
 * images, responses). Each route still owns its own validation, auth order
 * and protocol-specific error bodies; this module only removes the
 * boilerplate they all repeated.
 */

import type { Context } from "hono";
import { randomUUID } from "crypto";
import { getConfig } from "../../config/config.js";
import { enqueueLogEntry } from "../../observability/request-log/entry.js";
import { summarizeRequestForLog } from "../../observability/request-log/request-summary.js";
import { getRealClientIp } from "../../utils/get-real-client-ip.js";
import { isRecord } from "../../protocols/shared/shared-utils.js";
import { mergeDefaultTools } from "./default-tools.js";
import type { CodexResponsesRequest } from "../../upstream/codex-types.js";

/** Request id assigned by the request-id middleware, or a fresh short id. */
export function getRequestId(c: Context): string {
  return c.get("requestId") ?? randomUUID().slice(0, 8);
}

export interface IngressLogInput {
  /** Summary kind understood by summarizeRequestForLog (chat, messages, responses, images…). */
  route: string;
  body: unknown;
  model: string;
  stream: boolean;
  requestId?: string;
}

/** Record the client-facing request in the request log. Returns the request id used. */
export function logIngress(c: Context, input: IngressLogInput): string {
  const requestId = input.requestId ?? getRequestId(c);
  enqueueLogEntry({
    requestId,
    direction: "ingress",
    method: c.req.method,
    path: c.req.path,
    model: input.model,
    stream: input.stream,
    request: summarizeRequestForLog(input.route, input.body, {
      ip: getRealClientIp(c, getConfig()?.server?.trust_proxy ?? false),
      headers: Object.fromEntries(c.req.raw.headers.entries()),
    }),
  });
  return requestId;
}

/** True when the tool list contains a hosted image_generation tool. */
export function hasImageGenerationTool(tools: unknown): boolean {
  return Array.isArray(tools) && tools.some((tool) => isRecord(tool) && tool.type === "image_generation");
}

/** Merge configured default tools into a translated Codex request (no-op when empty). */
export function applyDefaultTools(
  codexRequest: CodexResponsesRequest,
  defaultTools: string[],
): void {
  if (defaultTools.length > 0) {
    codexRequest.tools = mergeDefaultTools(codexRequest.tools, defaultTools);
  }
}
