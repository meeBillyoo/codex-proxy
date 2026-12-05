/** Responses API format adapter for the shared proxy pipeline. */

import type { FormatAdapter } from "../../http/pipeline/proxy-handler-types.js";
import { buildResponsesStreamError } from "./stream-errors.js";
import { collectPassthrough, streamPassthrough } from "./passthrough.js";

// ── Format adapter ────────────────────────────────────────────────

export const PASSTHROUGH_FORMAT: FormatAdapter = {
  tag: "Responses",
  noAccountStatus: 503,
  formatNoAccount: (message = "The Codex CLI account is unavailable, expired, or rate-limited.") => ({
    type: "error",
    error: {
      type: "server_error",
      code: "no_available_accounts",
      message,
    },
  }),
  format429: (msg) => ({
    type: "error",
    error: {
      type: "rate_limit_error",
      code: "rate_limit_exceeded",
      message: msg,
    },
  }),
  formatQuotaExhausted: (msg) => ({
    type: "error",
    error: {
      type: "rate_limit_error",
      code: "quota_exhausted",
      message: msg,
    },
  }),
  formatError: (_status, msg) => ({
    type: "error",
    error: {
      type: "server_error",
      code: "codex_api_error",
      message: msg,
    },
  }),
  formatStreamError: (status, msg) => buildResponsesStreamError(status, msg),
  streamTranslator: ({ api, response, model, onUsage, onResponseId, onResponseCompleted, tupleSchema, streamContext, onResponseMetadata }) =>
    streamPassthrough(api, response, model, onUsage, onResponseId, tupleSchema, streamContext, onResponseCompleted, onResponseMetadata),
  collectTranslator: ({ api, response, model, tupleSchema, onResponseMetadata }) =>
    collectPassthrough(api, response, model, tupleSchema, onResponseMetadata),
};
