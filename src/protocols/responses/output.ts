/** Output-item helpers, usage extraction and replay bookkeeping for Responses passthrough. */

import { isRecord } from "../shared/shared-utils.js";
import { sanitizeReasoningReplayItems } from "../../upstream/reasoning-replay-cache.js";
import type { ReasoningReplayItem } from "../../upstream/reasoning-replay-cache.js";

// ── Shared helpers ────────────────────────────────────────────────

export function extractOutputTextFromItem(item: unknown): string {
  if (!isRecord(item) || !Array.isArray(item.content)) return "";
  const chunks: string[] = [];
  for (const part of item.content) {
    if (
      isRecord(part) &&
      (part.type === "output_text" || part.type === "text") &&
      typeof part.text === "string"
    ) {
      chunks.push(part.text);
    }
  }
  return chunks.join("");
}

export function outputItemIdentity(item: unknown): string | null {
  if (!isRecord(item) || typeof item.id !== "string" || !item.id) return null;
  return item.id;
}

export function dedupeOutputItems(items: readonly unknown[]): unknown[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const identity = outputItemIdentity(item);
    if (!identity) return true;
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}

export function syncOutputTextFromOutput(response: Record<string, unknown>): void {
  if (!Array.isArray(response.output)) return;
  const texts = (response.output as unknown[]).map(extractOutputTextFromItem).filter(Boolean);
  if (texts.length > 0) response.output_text = texts.join("\n\n");
}

/**
 * Reconstruct a missing or empty completed output from items already observed
 * on the stream. Image items are intentionally excluded because their base64
 * result has already been forwarded by response.output_item.done.
 */
export function backfillStreamedCompletedOutput(
  data: unknown,
  outputItems: readonly unknown[],
  textDeltas: string,
): unknown {
  if (!isRecord(data) || !isRecord(data.response)) return data;
  const response = data.response;
  if (Array.isArray(response.output) && response.output.length > 0) return data;

  // Image bytes have already been sent in response.output_item.done. Keep
  // that event as the single streamed transport of the base64 result instead
  // of copying the same payload into a synthetic response.completed output.
  // Other item types still need completion backfill for clients that consume
  // only the final response snapshot.
  const backfillableItems = dedupeOutputItems(
    outputItems.filter((item) => !isRecord(item) || item.type !== "image_generation_call"),
  );
  const output = backfillableItems.length > 0
    ? backfillableItems
    : textDeltas
      ? [{
          type: "message",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text: textDeltas }],
        }]
      : null;
  if (!output) return data;

  return {
    ...data,
    response: {
      ...response,
      output,
    },
  };
}

// ── Usage extraction ──────────────────────────────────────────────

/** Extract usage from a response.completed payload, including cached_tokens
 *  (nested in input_tokens_details per the OpenAI Responses API contract). */
export function extractResponseUsage(usage: Record<string, unknown>): { input_tokens: number; output_tokens: number; cached_tokens?: number } {
  const result: { input_tokens: number; output_tokens: number; cached_tokens?: number } = {
    input_tokens: typeof usage.input_tokens === "number" ? usage.input_tokens : 0,
    output_tokens: typeof usage.output_tokens === "number" ? usage.output_tokens : 0,
  };
  const inputDetails = isRecord(usage.input_tokens_details) ? usage.input_tokens_details : null;
  if (inputDetails && typeof inputDetails.cached_tokens === "number") {
    result.cached_tokens = inputDetails.cached_tokens;
  }
  return result;
}

/** Extract image_generation tool tokens from a response payload's tool_usage.image_gen
 *  block. Returns undefined when no image generation occurred (or counts are zero). */
export function extractImageGenUsage(response: Record<string, unknown>): { image_input_tokens: number; image_output_tokens: number } | undefined {
  if (!isRecord(response.tool_usage)) return undefined;
  const img = response.tool_usage.image_gen;
  if (!isRecord(img)) return undefined;
  const image_input_tokens = typeof img.input_tokens === "number" ? img.input_tokens : 0;
  const image_output_tokens = typeof img.output_tokens === "number" ? img.output_tokens : 0;
  if (image_input_tokens === 0 && image_output_tokens === 0) return undefined;
  return { image_input_tokens, image_output_tokens };
}

export function appendReplayArtifacts(
  target: ReasoningReplayItem[],
  candidates: readonly unknown[],
): void {
  target.push(...sanitizeReasoningReplayItems(candidates));
}
