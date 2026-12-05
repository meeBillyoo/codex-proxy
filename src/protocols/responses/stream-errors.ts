/** Builders for Responses-protocol SSE error events (response.failed, premature close). */

import { randomUUID } from "crypto";
import { isRecord } from "../shared/shared-utils.js";

// ── Stream error builders ─────────────────────────────────────────

export const STREAM_DISCONNECTED_CODE = "stream_disconnected";
export const STREAM_DISCONNECTED_MESSAGE = "Upstream stream closed before response.completed";

export interface ResponsesStreamError {
  type: string;
  code: string;
  message: string;
}

export function isTerminalResponsesEvent(event: string): boolean {
  return event === "response.completed" || event === "response.failed" || event === "error";
}

export function extractResponseIdFromEventData(data: unknown): string | null {
  if (!isRecord(data) || !isRecord(data.response)) return null;
  return typeof data.response.id === "string" ? data.response.id : null;
}

export function buildPrematureCloseFailedEvent(responseId: string | null, detail?: string): string {
  const message = detail ? `${STREAM_DISCONNECTED_MESSAGE}: ${detail}` : STREAM_DISCONNECTED_MESSAGE;
  return buildResponseFailedEvent(responseId, {
    type: "server_error",
    code: STREAM_DISCONNECTED_CODE,
    message,
  });
}

export function buildResponseFailedEvent(responseId: string | null, error: ResponsesStreamError): string {
  const id = responseId ?? `resp_proxy_${randomUUID().replace(/-/g, "").slice(0, 24)}`;
  return `event: response.failed\ndata: ${JSON.stringify({
    type: "response.failed",
    response: {
      id,
      status: "failed",
      error,
    },
    error,
  })}\n\n`;
}

export function stripCodexErrorPrefix(message: string): string {
  return message.replace(/^Codex API error \(\d+\):\s*/, "");
}

export function classifyResponsesStreamError(status: number, message: string): ResponsesStreamError {
  const cleanMessage = stripCodexErrorPrefix(message);
  if (cleanMessage.startsWith("The Codex CLI account request queue is full.")) {
    return { type: "server_error", code: "account_queue_full", message: cleanMessage };
  }
  if (cleanMessage.startsWith("Timed out waiting for a Codex CLI account concurrency slot.")) {
    return { type: "server_error", code: "account_queue_timeout", message: cleanMessage };
  }
  if (cleanMessage.toLowerCase().startsWith("the codex cli account is busy")) {
    return {
      type: "server_error",
      code: "account_busy",
      message: cleanMessage,
    };
  }
  if (status === 429) {
    return {
      type: "rate_limit_error",
      code: "rate_limit_exceeded",
      message: cleanMessage,
    };
  }
  if (status === 401 || status === 403) {
    return {
      type: "invalid_request_error",
      code: "authentication_error",
      message: cleanMessage,
    };
  }
  if (cleanMessage.toLowerCase().includes("error sending request")) {
    return {
      type: "server_error",
      code: "upstream_transport_error",
      message: cleanMessage,
    };
  }
  return {
    type: status >= 400 && status < 500 ? "invalid_request_error" : "server_error",
    code: "codex_api_error",
    message: cleanMessage,
  };
}

export function buildResponsesStreamError(status: number, message: string): string {
  return buildResponseFailedEvent(null, classifyResponsesStreamError(status, message));
}
