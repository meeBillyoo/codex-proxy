/**
 * Responses API passthrough translators — stream and collect paths.
 *
 * Accepts raw Codex SSE events and either streams them directly to the client
 * (streamPassthrough) or collects into a single JSON response (collectPassthrough).
 */

import type { UpstreamAdapter } from "../../upstream/upstream-adapter.js";
import type { CodexSSEEvent } from "../../upstream/codex-types.js";
import { EmptyResponseError } from "../codex/event-extractor.js";
import { reconvertTupleValues } from "../shared/tuple-schema.js";
import { extractCodexError } from "../codex/events.js";
import { recordStreamCloseEvent } from "../../observability/request-log/stream-close-event.js";
import type { ResponseMetadata, StreamTranslatorContext } from "../../http/pipeline/proxy-handler-types.js";
import { isRecord } from "../shared/shared-utils.js";
import {
  containsInvalidEncryptedContentSignal,
  sanitizeReasoningReplayItems,
} from "../../upstream/reasoning-replay-cache.js";
import type { ReasoningReplayItem } from "../../upstream/reasoning-replay-cache.js";

import { appendReplayArtifacts, backfillStreamedCompletedOutput, extractImageGenUsage, extractResponseUsage, syncOutputTextFromOutput } from "./output.js";
import { buildPrematureCloseFailedEvent, extractResponseIdFromEventData, isTerminalResponsesEvent } from "./stream-errors.js";

// ── Stream passthrough ────────────────────────────────────────────

export async function* streamPassthrough(
  api: UpstreamAdapter,
  response: Response,
  model: string,
  onUsage: (u: { input_tokens: number; output_tokens: number; cached_tokens?: number; image_input_tokens?: number; image_output_tokens?: number }) => void,
  onResponseId: (id: string) => void,
  tupleSchema?: Record<string, unknown> | null,
  streamContext?: StreamTranslatorContext,
  onResponseCompleted?: (id?: string) => void,
  onResponseMetadata?: (metadata: ResponseMetadata) => void,
): AsyncGenerator<string> {
  let tupleTextBuffer = tupleSchema ? "" : null;
  let sawTerminal = false;
  let responseId: string | null = null;
  const streamFunctionCallIds = new Set<string>();
  const streamReplayItems: ReasoningReplayItem[] = [];
  const streamOutputItems: unknown[] = [];
  let streamTextDeltas = "";

  const stream = api.parseStream(response);
  let upstreamDone = false;
  try {
    while (true) {
      let next: IteratorResult<CodexSSEEvent>;
      try {
        next = await stream.next();
      } catch (err) {
        if (sawTerminal) return;
        if (streamContext?.abortSignal?.aborted) return;
        const detail = err instanceof Error ? err.message : String(err);
        console.warn(
          `[Responses] premature stream close before terminal event responseId=${responseId ?? "unknown"}: ${detail}`,
        );
        recordStreamCloseEvent({
          kind: "upstream-premature",
          tag: streamContext?.tag ?? "Responses",
          requestId: streamContext?.requestId,
          provider: streamContext?.provider,
          path: streamContext?.path,
          model: streamContext?.model ?? model,
          accountEntryId: streamContext?.accountEntryId,
          variantHash: streamContext?.variantHash,
          responseId,
          detail,
        });
        onResponseMetadata?.({ prematureClose: true });
        yield buildPrematureCloseFailedEvent(responseId, detail);
        return;
      }

      if (next.done) {
        upstreamDone = true;
        break;
      }

      const raw = next.value;
      responseId = extractResponseIdFromEventData(raw.data) ?? responseId;
      if (raw.event === "response.output_text.delta" && isRecord(raw.data) && typeof raw.data.delta === "string") {
        streamTextDeltas += raw.data.delta;
      }
      const eventData = raw.event === "response.completed"
        ? backfillStreamedCompletedOutput(raw.data, streamOutputItems, streamTextDeltas)
        : raw.data;
      if (isTerminalResponsesEvent(raw.event)) sawTerminal = true;
      if (raw.event === "error" || raw.event === "response.failed") {
        // Terminal failure frames used to pass through with zero trace: no log
        // line, no Errors-tab entry, no metadata flag. When implicit resume was
        // active that made a fast-failing upstream (e.g. context-window
        // overflow on the prev id chain) look like a healthy stream, so the
        // poisoned chain was never dropped and the client retried into the
        // same failure indefinitely.
        const err = extractCodexError(raw.data);
        console.warn(
          `[Responses] upstream terminal ${raw.event} responseId=${responseId ?? "unknown"}: ${err.code}: ${err.message}`,
        );
        recordStreamCloseEvent({
          kind: "upstream-error",
          tag: streamContext?.tag ?? "Responses",
          requestId: streamContext?.requestId,
          provider: streamContext?.provider,
          path: streamContext?.path,
          model: streamContext?.model ?? model,
          accountEntryId: streamContext?.accountEntryId,
          variantHash: streamContext?.variantHash,
          responseId,
          detail: `${raw.event}: ${err.code}: ${err.message}`,
        });
        onResponseMetadata?.({ terminalFailure: true });
        if (containsInvalidEncryptedContentSignal(raw.data)) {
          onResponseMetadata?.({ invalidReasoningReplay: true });
        }
      }

      if (tupleTextBuffer !== null && raw.event === "response.output_text.delta") {
        const data = eventData;
        if (isRecord(data) && typeof data.delta === "string") {
          tupleTextBuffer += data.delta;
          continue;
        }
      }

      if (tupleTextBuffer !== null && tupleSchema && raw.event === "response.completed") {
        if (tupleTextBuffer) {
          let reconvertedText = tupleTextBuffer;
          try {
            const parsed = JSON.parse(tupleTextBuffer) as unknown;
            reconvertedText = JSON.stringify(reconvertTupleValues(parsed, tupleSchema));
          } catch (e) {
            console.warn("[tuple-reconvert] streaming JSON parse failed, emitting raw text:", e);
          }
          yield `event: response.output_text.delta\ndata: ${JSON.stringify({ type: "response.output_text.delta", delta: reconvertedText })}\n\n`;
        }
        const data = eventData;
        if (isRecord(data) && isRecord(data.response) && tupleTextBuffer) {
          const resp = data.response;
          if (Array.isArray(resp.output)) {
            for (const item of resp.output as unknown[]) {
              if (isRecord(item) && Array.isArray(item.content)) {
                for (const part of item.content as unknown[]) {
                  if (
                    isRecord(part) &&
                    (part.type === "output_text" || part.type === "text") &&
                    typeof part.text === "string"
                  ) {
                    try {
                      const parsed = JSON.parse(part.text) as unknown;
                      part.text = JSON.stringify(reconvertTupleValues(parsed, tupleSchema));
                    } catch { /* leave as-is */ }
                  }
                }
              }
            }
          }
        }
      }

      yield `event: ${raw.event}\ndata: ${JSON.stringify(eventData)}\n\n`;

      if (raw.event === "response.output_item.done") {
        const data = eventData;
        if (
          isRecord(data) && isRecord(data.item) &&
          (data.item.type === "function_call" || data.item.type === "custom_tool_call")
        ) {
          const callId = data.item.call_id;
          if (typeof callId === "string" && callId) streamFunctionCallIds.add(callId);
        }
        if (isRecord(data) && isRecord(data.item)) {
          streamOutputItems.push(data.item);
          appendReplayArtifacts(streamReplayItems, [data.item]);
        }
      }

      if (
        raw.event === "response.created" ||
        raw.event === "response.in_progress" ||
        raw.event === "response.completed"
      ) {
        const data = eventData;
        if (isRecord(data) && isRecord(data.response)) {
          const resp = data.response;
          if (typeof resp.id === "string") onResponseId(resp.id);
          if (raw.event === "response.completed" && isRecord(resp.usage)) {
            const imgUsage = extractImageGenUsage(resp);
            onUsage({ ...extractResponseUsage(resp.usage), ...(imgUsage ?? {}) });
          }
          if (raw.event === "response.completed") {
            if (Array.isArray(resp.output)) {
              appendReplayArtifacts(streamReplayItems, resp.output);
            }
            const replayItems = sanitizeReasoningReplayItems(streamReplayItems);
            if (replayItems.length > 0) {
              onResponseMetadata?.({ reasoningReplayItems: replayItems });
            }
            onResponseCompleted?.(typeof resp.id === "string" ? resp.id : undefined);
            if (streamFunctionCallIds.size > 0) {
              onResponseMetadata?.({ functionCallIds: [...streamFunctionCallIds] });
            }
          }
        }
      }
    }
  } finally {
    if (!upstreamDone) {
      try { await stream.return(undefined); } catch { /* cleanup best effort */ }
    }
  }

  if (!sawTerminal) {
    if (streamContext?.abortSignal?.aborted) return;
    console.warn(
      `[Responses] premature stream close before terminal event responseId=${responseId ?? "unknown"}`,
    );
    recordStreamCloseEvent({
      kind: "upstream-premature",
      tag: streamContext?.tag ?? "Responses",
      requestId: streamContext?.requestId,
      provider: streamContext?.provider,
      path: streamContext?.path,
      model: streamContext?.model ?? model,
      accountEntryId: streamContext?.accountEntryId,
      variantHash: streamContext?.variantHash,
      responseId,
    });
    onResponseMetadata?.({ prematureClose: true });
    yield buildPrematureCloseFailedEvent(responseId);
  }
}

// ── Collect passthrough ───────────────────────────────────────────

export async function collectPassthrough(
  api: UpstreamAdapter,
  response: Response,
  _model: string,
  tupleSchema?: Record<string, unknown> | null,
  onResponseMetadata?: (metadata: ResponseMetadata) => void,
): Promise<{
  response: unknown;
  usage: { input_tokens: number; output_tokens: number; cached_tokens?: number; image_input_tokens?: number; image_output_tokens?: number };
  responseId: string | null;
}> {
  let finalResponse: unknown = null;
  let usage: { input_tokens: number; output_tokens: number; cached_tokens?: number; image_input_tokens?: number; image_output_tokens?: number } = { input_tokens: 0, output_tokens: 0 };
  let responseId: string | null = null;
  const outputItems: unknown[] = [];
  const collectFunctionCallIds = new Set<string>();
  const collectReplayItems: ReasoningReplayItem[] = [];
  let textDeltas = "";

  try {
    for await (const raw of api.parseStream(response)) {
      const data = raw.data;
      if (!isRecord(data)) continue;
      const resp = isRecord(data.response) ? data.response : null;

      if (raw.event === "response.created" || raw.event === "response.in_progress") {
        if (resp && typeof resp.id === "string") responseId = resp.id;
      }

      if (raw.event === "response.output_text.delta" && typeof data.delta === "string") {
        textDeltas += data.delta;
      }

      if (raw.event === "response.output_item.done" && isRecord(data.item)) {
        outputItems.push(data.item);
        appendReplayArtifacts(collectReplayItems, [data.item]);
        if (
          (data.item.type === "function_call" || data.item.type === "custom_tool_call") &&
          typeof data.item.call_id === "string" && data.item.call_id
        ) {
          collectFunctionCallIds.add(data.item.call_id as string);
        }
      }

      if (raw.event === "response.completed" && resp) {
        if (Array.isArray(resp.output)) {
          appendReplayArtifacts(collectReplayItems, resp.output);
        }
        const replayItems = sanitizeReasoningReplayItems(collectReplayItems);
        if (replayItems.length > 0) {
          onResponseMetadata?.({ reasoningReplayItems: replayItems });
        }
        if (collectFunctionCallIds.size > 0) {
          onResponseMetadata?.({ functionCallIds: [...collectFunctionCallIds] });
        }
        if (!Array.isArray(resp.output) || resp.output.length === 0) {
          if (outputItems.length > 0) {
            resp.output = outputItems;
          } else if (textDeltas) {
            resp.output = [{
              type: "message",
              role: "assistant",
              status: "completed",
              content: [{ type: "output_text", text: textDeltas }],
            }];
          }
        }
        if (typeof resp.output_text !== "string" || !resp.output_text) {
          syncOutputTextFromOutput(resp);
        }
        finalResponse = resp;
        if (typeof resp.id === "string") responseId = resp.id;
        if (isRecord(resp.usage)) {
          const imgUsage = extractImageGenUsage(resp);
          usage = { ...extractResponseUsage(resp.usage), ...(imgUsage ?? {}) };
        }
      }

      if (raw.event === "error" || raw.event === "response.failed") {
        if (containsInvalidEncryptedContentSignal(data)) {
          onResponseMetadata?.({ invalidReasoningReplay: true });
        }
        const err = extractCodexError(data);
        throw new Error(
          `Codex API error: ${err.code}: ${err.message}`,
        );
      }
    }
  } catch (streamErr) {
    if (!finalResponse) {
      throw new EmptyResponseError(responseId, usage);
    }
    throw streamErr;
  }

  if (!finalResponse) {
    throw new EmptyResponseError(responseId, usage);
  }

  if (tupleSchema && isRecord(finalResponse)) {
    const resp = finalResponse;
    if (Array.isArray(resp.output)) {
      for (const item of resp.output as unknown[]) {
        if (isRecord(item) && Array.isArray(item.content)) {
          for (const part of item.content as unknown[]) {
            if (
              isRecord(part) &&
              (part.type === "output_text" || part.type === "text") &&
              typeof part.text === "string"
            ) {
              try {
                const parsed = JSON.parse(part.text) as unknown;
                part.text = JSON.stringify(reconvertTupleValues(parsed, tupleSchema));
              } catch (e) {
                console.warn("[tuple-reconvert] collect JSON parse failed, passing through:", e);
              }
            }
          }
        }
      }
      syncOutputTextFromOutput(resp);
    }
  }

  return { response: finalResponse, usage, responseId };
}
