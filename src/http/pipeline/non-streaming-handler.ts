import type { Context } from "hono";
import type { StatusCode } from "hono/utils/http-status";
import { CodexApiError } from "../../upstream/codex-types.js";
import type { CodexApi, WsPoolContext } from "../../upstream/codex-api.js";
import type { AccountPool } from "../../account/account-pool.js";
import type { CookieJar } from "../../upstream/cookie-jar.js";
import { EmptyResponseError, UpstreamPrematureCloseError } from "../../protocols/codex/event-extractor.js";
import type { ChainAdvanceTicket, SessionAffinityMap } from "../../account/session-affinity.js";
import type { FormatAdapter, ProxyRequest, UsageHint } from "./proxy-handler-types.js";
import {
  retryNonStreamingEmptyResponse,
  handleNonStreamingPrematureClose,
  logNonStreamingUsage,
  recordNonStreamingSuccessAffinity,
  handleNonStreamingEmptyResponseExhausted,
  handleNonStreamingCollectFailure,
  rethrowNonStreamingCodexApiErrorDuringCollect,
  releaseNonStreamingSuccessAccount,
  collectNonStreamingResponse,
} from "./non-streaming-helpers.js";
import {
  containsInvalidEncryptedContentSignal,
  getReasoningReplayCache,
} from "../../upstream/reasoning-replay-cache.js";
import { forwardCodexRateLimitHeaders } from "./codex-rate-limit-response-headers.js";
import { relayCodexTurnState } from "./codex-turn-state.js";
import { updateLogEntry } from "../../observability/request-log/entry.js";
import { calculateLogMetrics } from "../../observability/request-log/metrics.js";
import { isWebSocketUpstreamResponse } from "../../upstream/upstream-transport-policy.js";


const MAX_EMPTY_RETRIES = 2;

export interface HandleNonStreamingOptions {
  c: Context;
  accountPool: AccountPool;
  cookieJar?: CookieJar;
  req: ProxyRequest;
  fmt: FormatAdapter;
  initialApi: CodexApi;
  initialResponse: Response;
  entryId: string;
  abortController: AbortController;
  released: Set<string>;
  requestId: string;
  affinityMap?: SessionAffinityMap;
  conversationId?: string | null;
  turnState?: string;
  getUsageHint?: () => UsageHint | undefined;
  restoreImplicitResumeRequest?: () => void;
  buildPoolCtx?: (forEntryId: string) => WsPoolContext | undefined;
  setActiveAccount?: (entryId: string, api: CodexApi) => void;
  variantHash?: string;
  chainAdvanceTicket?: ChainAdvanceTicket;
}

export async function handleNonStreaming(options: HandleNonStreamingOptions): Promise<Response> {
  const {
    c,
    accountPool,
    cookieJar,
    req,
    fmt,
    initialApi,
    initialResponse,
    entryId,
    abortController,
    released,
    requestId,
    affinityMap,
    conversationId,
    turnState,
    getUsageHint,
    restoreImplicitResumeRequest,
    buildPoolCtx,
    setActiveAccount,
    variantHash,
    chainAdvanceTicket,
  } = options;
  let currentEntryId = entryId;
  let currentApi = initialApi;
  let currentRawResponse = initialResponse;
  const initialStartMs = Date.now();
  const evictReasoningReplayIdentity = (): void => {
    if (!conversationId || !variantHash) return;
    getReasoningReplayCache().evictByIdentity({
      entryId: currentEntryId,
      conversationId,
      variantHash,
    });
  };

  for (let attempt = 1; ; attempt++) {
    try {
      const collected = await collectNonStreamingResponse({
        fmt,
        api: currentApi,
        rawResponse: currentRawResponse,
        req,
        usageHint: getUsageHint?.(),
        onResponseMetadata: (metadata) => {
          if (metadata.invalidReasoningReplay) evictReasoningReplayIdentity();
        },
      });
      const { result, responseFunctionCallIds, reasoningReplayItems } = collected;
      const canRecordResponseContinuity = isWebSocketUpstreamResponse(
        currentRawResponse,
        req.codexRequest.useWebSocket,
      );
      if (canRecordResponseContinuity) {
        recordNonStreamingSuccessAffinity({
          affinityMap,
          responseId: result.responseId,
          entryId: currentEntryId,
          conversationId,
          turnState,
          instructions: req.codexRequest.instructions ?? undefined,
          inputTokens: result.usage.input_tokens,
          responseFunctionCallIds,
          variantHash,
          chainAdvanceTicket,
        });
      }
      if (canRecordResponseContinuity && result.responseId && conversationId && variantHash && reasoningReplayItems.length > 0) {
        getReasoningReplayCache().record({
          responseId: result.responseId,
          entryId: currentEntryId,
          conversationId,
          variantHash,
          items: reasoningReplayItems,
        });
      }
      if (result.usage) {
        logNonStreamingUsage({ tag: fmt.tag, entryId: currentEntryId, requestId, usage: result.usage });
      }
      const metrics = calculateLogMetrics({
        startMs: initialStartMs,
        endMs: Date.now(),
        model: req.model,
        usage: result.usage,
      });
      c.set("metrics", metrics);
      updateLogEntry(requestId, {
        status: 200,
        latencyMs: metrics.durationMs,
        ttftMs: metrics.ttftMs,
        durationMs: metrics.durationMs,
        costUsd: metrics.costUsd,
        tokensPerSecond: metrics.tokensPerSecond,
        usage: result.usage,
        metrics,
      });

      releaseNonStreamingSuccessAccount({
        accountPool,
        entryId: currentEntryId,
        usage: result.usage,
        expectsImageGen: req.expectsImageGen,
        model: req.model,
        released,
      });
      forwardCodexRateLimitHeaders(
        c,
        currentRawResponse.headers,
        accountPool.getEntry(currentEntryId)?.cachedQuota,
      );
      relayCodexTurnState(c, currentRawResponse, fmt.tag);
      return c.json(result.response);
    } catch (collectErr) {
      if (conversationId && variantHash && containsInvalidEncryptedContentSignal(collectErr)) {
        evictReasoningReplayIdentity();
      }
      // Upstream FIN'd mid-reasoning (typically gpt-5.5 xhigh > 120 s cap).
      // Retrying would re-hit the same cap, so we fail fast with 504. The client
      // needs to lower reasoning effort or pick a different model.
      if (collectErr instanceof UpstreamPrematureCloseError) {
        const responsePlan = handleNonStreamingPrematureClose({
          accountPool,
          entryId: currentEntryId,
          err: collectErr,
          req,
          tag: fmt.tag,
          requestId,
          released,
          variantHash,
        });
        c.status(responsePlan.status);
        return c.json(fmt.formatError(responsePlan.status, responsePlan.message));
      }

      if (collectErr instanceof EmptyResponseError && attempt <= MAX_EMPTY_RETRIES) {
        const retry = await retryNonStreamingEmptyResponse({
          accountPool,
          currentEntryId,
          collectErr,
          req,
          tag: fmt.tag,
          attempt,
          maxRetries: MAX_EMPTY_RETRIES,
          cookieJar,
          abortSignal: abortController.signal,
          released,
          requestId,
          restoreImplicitResumeRequest,
          buildPoolCtx,
          setActiveAccount,
        });
        if (retry.action === "respond") {
          c.status(retry.status as StatusCode);
          return c.json(fmt.formatError(retry.status, retry.message));
        }
        currentEntryId = retry.entryId;
        currentApi = retry.api;
        currentRawResponse = retry.rawResponse;
        continue;
      }

      // Mid-SSE upstream errors (e.g. "No tool output found for function call",
      // "previous_response_not_found") need the same strip+retry recovery as
      // HTTP-time errors. Rethrow so the outer handleProxyRequest catch runs
      // its unified classification once. Critically, do NOT release the slot
      // here — outer catch's strip+retry continues on the same entryId and
      // would race another acquirer if we released early. Outer catch is
      // responsible for the release on the final respond/retry decision (the
      // released Set guards against double-release on terminal paths).
      if (collectErr instanceof CodexApiError) {
        rethrowNonStreamingCodexApiErrorDuringCollect({
          err: collectErr,
          tag: fmt.tag,
          entryId: currentEntryId,
        });
      }
      if (collectErr instanceof EmptyResponseError) {
        const responsePlan = handleNonStreamingEmptyResponseExhausted({
          accountPool,
          entryId: currentEntryId,
          req,
          tag: fmt.tag,
          attempt,
          maxRetries: MAX_EMPTY_RETRIES,
          released,
        });
        c.status(responsePlan.status);
        return c.json(fmt.formatError(responsePlan.status, responsePlan.message));
      }
      const responsePlan = handleNonStreamingCollectFailure({
        accountPool,
        entryId: currentEntryId,
        req,
        collectErr,
        released,
      });
      c.status(responsePlan.status);
      return c.json(fmt.formatError(responsePlan.status, responsePlan.message));
    }
  }
}
