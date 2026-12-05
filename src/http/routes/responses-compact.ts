/**
 * Responses API compact handler — non-streaming JSON proxy for /v1/responses/compact.
 */

import type { Context } from "hono";
import type { StatusCode } from "hono/utils/http-status";
import { AccountQueueError } from "../../account/account-pool.js";
import type { AcquiredAccount } from "../../account/types.js";
import type { AccountPool } from "../../account/account-pool.js";
import { clearCfChallengeCooldown } from "../../account/cf-challenge-cooldown.js";
import type { CookieJar } from "../../upstream/cookie-jar.js";
import { CodexApi } from "../../upstream/codex-api.js";
import { CodexApiError } from "../../upstream/codex-types.js";
import type { CodexCompactRequest } from "../../upstream/codex-types.js";
import { sanitizeCodexInputItems } from "../../upstream/reasoning-input-sanitizer.js";
import type { UsageInfo } from "../../protocols/codex/event-extractor.js";
import { parseModelName, resolveModelId, isRequestableModel } from "../../models/model-store.js";
import { releaseAccount } from "../pipeline/account-acquisition.js";
import { handleCodexApiError } from "../pipeline/proxy-error-handler.js";
import { staggerIfNeeded } from "../pipeline/proxy-stagger.js";
import { withRetry } from "../../utils/retry.js";
import { isRecord } from "../../protocols/shared/shared-utils.js";
import { annotateUsageCost } from "../pipeline/proxy-handler-utils.js";

// ── Helpers ───────────────────────────────────────────────────────

function formatResponsesError(status: number, msg: string): unknown {
  return {
    type: "error",
    error: {
      type: "server_error",
      code: "codex_api_error",
      message: msg,
    },
  };
}

function buildCodexApi(
  token: string,
  accountId: string | null,
  cookieJar: CookieJar | undefined,
  entryId: string,
): CodexApi {
  return new CodexApi(token, accountId, cookieJar, entryId);
}

// ── Compact handler ───────────────────────────────────────────────

export async function handleCompact(
  c: Context,
  accountPool: AccountPool,
  cookieJar: CookieJar | undefined,
  body: Record<string, unknown>,
): Promise<Response> {
  const rawModel = typeof body.model === "string" ? body.model : "codex";
  if (!isRequestableModel(rawModel)) {
    c.status(404);
    return c.json({
      type: "error",
      error: {
        type: "invalid_request_error",
        code: "model_not_found",
        message: `Model '${rawModel}' not found`,
        param: "model",
      },
    });
  }

  const parsed = parseModelName(rawModel);
  const modelId = resolveModelId(parsed.modelId);

  const compactRequest: CodexCompactRequest = {
    model: modelId,
    input: Array.isArray(body.input) ? sanitizeCodexInputItems(body.input) : [],
    instructions: typeof body.instructions === "string" ? body.instructions : "",
  };
  if (Array.isArray(body.tools) && body.tools.length > 0) {
    compactRequest.tools = body.tools;
  }
  const compactExpectsImageGen = Array.isArray(body.tools)
    && body.tools.some((t): t is Record<string, unknown> => isRecord(t) && t.type === "image_generation");
  const compactImageFailedUsage: UsageInfo | undefined = compactExpectsImageGen
    ? { input_tokens: 0, output_tokens: 0, image_request_attempted: true, image_request_succeeded: false }
    : undefined;
  if (typeof body.parallel_tool_calls === "boolean") {
    compactRequest.parallel_tool_calls = body.parallel_tool_calls;
  }
  if (isRecord(body.reasoning)) {
    const r: Record<string, string> = {};
    if (typeof body.reasoning.effort === "string") r.effort = body.reasoning.effort;
    if (typeof body.reasoning.summary === "string") r.summary = body.reasoning.summary;
    if (Object.keys(r).length > 0) compactRequest.reasoning = r;
  }
  if (
    isRecord(body.text) &&
    isRecord(body.text.format) &&
    typeof body.text.format.type === "string"
  ) {
    compactRequest.text = {
      format: {
        type: body.text.format.type as "text" | "json_object" | "json_schema",
        ...(typeof body.text.format.name === "string" ? { name: body.text.format.name } : {}),
        ...(isRecord(body.text.format.schema) ? { schema: body.text.format.schema as Record<string, unknown> } : {}),
        ...(typeof body.text.format.strict === "boolean" ? { strict: body.text.format.strict } : {}),
      },
    };
  }

  const TAG = "Compact";
  const released = new Set<string>();

  let acquired: AcquiredAccount | null;
  try {
    acquired = await accountPool.acquireQueued({ model: modelId, signal: c.req.raw.signal });
  } catch (error) {
    if (c.req.raw.signal.aborted) return new Response(null, { status: 499 });
    if (!(error instanceof AccountQueueError)) throw error;
    c.header("Retry-After", "5");
    c.header("X-Codex-Proxy-Error-Code", error.code);
    return c.json({ error: { type: "server_error", code: error.code, message: error.message } }, 503);
  }
  if (c.req.raw.signal.aborted) {
    if (acquired) accountPool.releaseWithoutCounting(acquired.entryId);
    return new Response(null, { status: 499 });
  }
  if (!acquired) {
    c.status(503);
    return c.json(formatResponsesError(503, "The Codex CLI account is unavailable, expired, or rate-limited."));
  }

  const entryId = acquired.entryId;
  const codexApi = buildCodexApi(acquired.token, acquired.accountId, cookieJar, entryId);

  console.log(
    `[${TAG}] Account ${entryId} | model=${modelId} | input_items=${compactRequest.input.length}`,
  );

  await staggerIfNeeded(acquired.prevSlotMs);

  try {
    const result = await withRetry(
      () => codexApi.createCompactResponse(compactRequest, c.req.raw.signal),
      { tag: TAG },
    );

    clearCfChallengeCooldown(entryId);
    releaseAccount(accountPool, entryId, annotateUsageCost(modelId, compactImageFailedUsage), released);
    return c.json(result);
  } catch (err) {
    if (!(err instanceof CodexApiError)) {
      releaseAccount(accountPool, entryId, annotateUsageCost(modelId, compactImageFailedUsage), released);
      throw err;
    }

    const decision = handleCodexApiError(err, accountPool, entryId, modelId, TAG);
    releaseAccount(accountPool, entryId, annotateUsageCost(modelId, compactImageFailedUsage), released);
    const status = decision.status as StatusCode;
    c.status(status);
    if (decision.useFormat429) {
      return c.json({
        type: "error",
        error: {
          type: "rate_limit_error",
          code: "rate_limit_exceeded",
          message: decision.message,
        },
      });
    }
    return c.json(formatResponsesError(status, decision.message));
  }
}
