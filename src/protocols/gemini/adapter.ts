/**
 * Gemini generateContent format adapter: error bodies, URL action parsing and
 * Codex→Gemini translators plugged into the shared proxy pipeline.
 */

import type { FormatAdapter } from "../../http/pipeline/proxy-handler-types.js";
import type { GeminiErrorResponse } from "./schema.js";
import { GEMINI_STATUS_MAP } from "./schema.js";
import { streamCodexToGemini, collectCodexToGeminiResponse } from "./response.js";

export function makeError(
  code: number,
  message: string,
  status?: string,
): GeminiErrorResponse {
  return {
    error: {
      code,
      message,
      status: status ?? GEMINI_STATUS_MAP[code] ?? "INTERNAL",
    },
  };
}

/**
 * Parse model name and action from the URL param.
 * e.g. "gemini-2.5-pro:generateContent" → { model: "gemini-2.5-pro", action: "generateContent" }
 */
export function parseModelAction(param: string): {
  model: string;
  action: string;
} | null {
  const lastColon = param.lastIndexOf(":");
  if (lastColon <= 0) return null;
  return {
    model: param.slice(0, lastColon),
    action: param.slice(lastColon + 1),
  };
}

export const GEMINI_FORMAT: FormatAdapter = {
  tag: "Gemini",
  noAccountStatus: 503,
  formatNoAccount: (message = "The Codex CLI account is unavailable, expired, or rate-limited.") =>
    makeError(
      503,
      message,
      "UNAVAILABLE",
    ),
  format429: (msg) => makeError(429, msg, "RESOURCE_EXHAUSTED"),
  formatQuotaExhausted: (msg) => makeError(429, msg, "RESOURCE_EXHAUSTED"),
  formatError: (status, msg) => makeError(status, msg),
  streamTranslator: ({ api, response, model, onUsage, onResponseId, onResponseCompleted, tupleSchema }) =>
    streamCodexToGemini(api, response, model, onUsage, onResponseId, tupleSchema, onResponseCompleted),
  collectTranslator: ({ api, response, model, tupleSchema }) =>
    collectCodexToGeminiResponse(api, response, model, tupleSchema),
};
