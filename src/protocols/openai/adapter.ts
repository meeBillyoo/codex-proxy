/**
 * OpenAI Chat Completions format adapter: error bodies and Codex→OpenAI
 * translators plugged into the shared proxy pipeline.
 */

import type { FormatAdapter } from "../../http/pipeline/proxy-handler-types.js";
import { streamCodexToOpenAI, collectCodexResponse } from "./response.js";

export function makeOpenAIFormat(
  wantReasoning: boolean,
  customToolCallsAsFunctions = false,
): FormatAdapter {
  return {
    tag: "Chat",
    noAccountStatus: 503,
    formatNoAccount: (message = "The Codex CLI account is unavailable, expired, or rate-limited.") => ({
      error: {
        message,
        type: "server_error",
        param: null,
        code: "no_available_accounts",
      },
    }),
    format429: (msg) => ({
      error: {
        message: msg,
        type: "rate_limit_error",
        param: null,
        code: "rate_limit_exceeded",
      },
    }),
    formatQuotaExhausted: (msg) => ({
      error: {
        message: msg,
        type: "rate_limit_error",
        param: null,
        code: "quota_exhausted",
      },
    }),
    formatError: (_status, msg) => ({
      error: {
        message: msg,
        type: "server_error",
        param: null,
        code: "codex_api_error",
      },
    }),
    streamTranslator: ({ api, response, model, onUsage, onResponseId, onResponseCompleted, tupleSchema }) =>
      streamCodexToOpenAI(
        api,
        response,
        model,
        onUsage,
        onResponseId,
        wantReasoning,
        tupleSchema,
        onResponseCompleted,
        customToolCallsAsFunctions,
      ),
    collectTranslator: ({ api, response, model, tupleSchema }) =>
      collectCodexResponse(api, response, model, wantReasoning, tupleSchema, customToolCallsAsFunctions),
  };
}

export function formatModelNotFound(model: string) {
  return {
    error: {
      message: `Model '${model}' not found`,
      type: "invalid_request_error",
      param: "model",
      code: "model_not_found",
    },
  };
}
