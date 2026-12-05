/**
 * Anthropic Messages format adapter: error bodies and Codex→Anthropic
 * translators plugged into the shared proxy pipeline.
 */

import type { StatusCode } from "hono/utils/http-status";
import type { FormatAdapter } from "../../http/pipeline/proxy-handler-types.js";
import type { AnthropicErrorBody, AnthropicErrorType } from "./schema.js";
import { streamCodexToAnthropic, collectCodexToAnthropicResponse } from "./response.js";

export function makeError(
  type: AnthropicErrorType,
  message: string,
): AnthropicErrorBody {
  return { type: "error", error: { type, message } };
}

export function makeAnthropicFormat(wantThinking: boolean): FormatAdapter {
  return {
    tag: "Messages",
    noAccountStatus: 529 as StatusCode,
    formatNoAccount: (message = "The Codex CLI account is unavailable, expired, or rate-limited.") =>
      makeError(
        "overloaded_error",
        message,
      ),
    format429: (msg) => makeError("rate_limit_error", msg),
    formatQuotaExhausted: (msg) => makeError("rate_limit_error", msg),
    formatError: (_status, msg) => makeError("api_error", msg),
    streamTranslator: ({
      api,
      response,
      model,
      onUsage,
      onResponseId,
      onResponseCompleted,
      usageHint,
      onResponseMetadata,
    }) =>
      streamCodexToAnthropic(api, response, model, onUsage, onResponseId, wantThinking, usageHint, onResponseMetadata, onResponseCompleted),
    collectTranslator: ({
      api,
      response,
      model,
      usageHint,
      onResponseMetadata,
    }) =>
      collectCodexToAnthropicResponse(api, response, model, wantThinking, usageHint, onResponseMetadata),
  };
}
