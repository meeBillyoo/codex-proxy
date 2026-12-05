/** Ollama model listing (/api/tags, /api/show): catalog fetch and Ollama-shaped metadata. */

import { createHash } from "node:crypto";

import { OllamaBridgeOptions, asRecord, getString } from "./http.js";

export interface ModelInfo {
  id: string;
  displayName?: string;
  inputModalities?: string[];
  supportedReasoningEfforts?: Array<{ reasoningEffort: string }>;
  defaultReasoningEffort?: string | null;
}

export const CONTEXT_WINDOW_OVERRIDES = new Map<string, number>([
  // GPT-6 family (GA 2026-09-03) — 1 M token context window
  ["gpt-6-astra", 1050000],
  ["gpt-6-astra-aeon", 1050000],
  ["gpt-6", 1050000],
  // GPT-5.6 family (GA 2026-07-09) — 1 M token context window
  ["gpt-5.6-sol", 1050000],
  ["gpt-5.6-terra", 1050000],
  ["gpt-5.6-luna", 1050000],
  ["gpt-5.6", 1050000],
  ["gpt-5.5", 400000],
  ["gpt-5.4", 400000],
  ["gpt-5.4-pro", 400000],
  ["gpt-5.4-mini", 400000],
  ["gpt-5.4-nano", 400000],
  ["gpt-reserve", 872000],
  ["gpt-5.3-codex", 272000],
  ["gpt-5.3-codex-spark", 272000],
  ["gpt-5.2", 272000],
  ["gpt-5.2-codex", 272000],
  ["gpt-5.1-codex-max", 272000],
  ["gpt-5.1-codex-mini", 272000],
]);

export function inferFamily(modelId: string): string {
  const normalized = modelId.toLowerCase();
  if (normalized.startsWith("gpt-6")) return "gpt-6";
  if (normalized.startsWith("gpt-5.6")) return "gpt-5.6";
  if (normalized.startsWith("gpt-5.5")) return "gpt-5.5";
  if (normalized.startsWith("gpt-5.4")) return "gpt-5.4";
  if (normalized.startsWith("gpt-5.3")) return "gpt-5.3";
  if (normalized.startsWith("gpt-5.2")) return "gpt-5.2";
  if (normalized.startsWith("gpt-5.1")) return "gpt-5.1";
  if (normalized.startsWith("gpt-oss")) return "gpt-oss";
  if (normalized.startsWith("gpt-reserve")) return "gpt-reserve";
  if (normalized.startsWith("codex")) return "codex";
  return normalized.split(/[:/-]/, 1)[0] || normalized;
}

export function modelDigest(modelId: string): string {
  return createHash("sha256").update(modelId).digest("hex");
}

export function modelDetails(modelId: string) {
  const family = inferFamily(modelId);
  return {
    parent_model: "",
    format: "codex-proxy",
    family,
    families: [family],
    parameter_size: "unknown",
    quantization_level: "unknown",
  };
}

export function inferContextWindow(modelId: string): number {
  return CONTEXT_WINDOW_OVERRIDES.get(modelId) ?? 131072;
}

export function synthesizeCapabilities(info: ModelInfo, disableVision: boolean): string[] {
  const capabilities = new Set<string>(["completion", "tools"]);
  if (!disableVision && (info.inputModalities ?? []).includes("image")) capabilities.add("vision");
  if ((info.supportedReasoningEfforts?.length ?? 0) > 0) capabilities.add("thinking");
  return [...capabilities];
}

export function makeUpstreamFetch(options: OllamaBridgeOptions) {
  const upstreamVersionBase = `${options.upstreamBaseUrl.replace(/\/+$/, "")}/v1`;
  return async (pathname: string, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers);
    if (options.proxyApiKey && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${options.proxyApiKey}`);
    }
    if (init.body !== undefined && init.body !== null && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    return fetch(`${upstreamVersionBase}${pathname}`, {
      ...init,
      headers,
    });
  };
}

export function parseModelInfo(value: unknown): ModelInfo {
  const raw = asRecord(value);
  const id = getString(raw.id) ?? "unknown";
  const modalities = Array.isArray(raw.inputModalities)
    ? raw.inputModalities.filter((item): item is string => typeof item === "string")
    : undefined;
  const efforts = Array.isArray(raw.supportedReasoningEfforts)
    ? raw.supportedReasoningEfforts
        .map((item) => asRecord(item))
        .map((item) => ({ reasoningEffort: getString(item.reasoningEffort) ?? "" }))
        .filter((item) => item.reasoningEffort)
    : undefined;
  return {
    id,
    displayName: getString(raw.displayName),
    inputModalities: modalities,
    supportedReasoningEfforts: efforts,
    defaultReasoningEffort: getString(raw.defaultReasoningEffort) ?? null,
  };
}

export async function getCatalog(upstreamFetch: ReturnType<typeof makeUpstreamFetch>): Promise<ModelInfo[]> {
  const response = await upstreamFetch("/models/catalog");
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Upstream /models/catalog failed: ${response.status} ${text}`);
  }
  const parsed = await response.json() as unknown;
  return Array.isArray(parsed) ? parsed.map(parseModelInfo) : [];
}

export async function getModelInfo(
  upstreamFetch: ReturnType<typeof makeUpstreamFetch>,
  model: string,
): Promise<ModelInfo> {
  const response = await upstreamFetch(`/models/${encodeURIComponent(model)}/info`);
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Upstream /models/${model}/info failed: ${response.status} ${text}`);
  }
  return parseModelInfo(await response.json() as unknown);
}

export function toOllamaTag(info: ModelInfo, startedAt: string) {
  return {
    name: info.id,
    model: info.id,
    modified_at: startedAt,
    size: 0,
    digest: modelDigest(info.id),
    details: modelDetails(info.id),
  };
}

export function toShowResponse(model: string, info: ModelInfo, startedAt: string, disableVision: boolean) {
  const architecture = inferFamily(model);
  const contextLength = inferContextWindow(model);
  const capabilities = synthesizeCapabilities(info, disableVision);
  const parameterLines = [`num_ctx ${contextLength}`];
  if ((info.supportedReasoningEfforts?.length ?? 0) > 0) {
    parameterLines.push(`reasoning ${info.defaultReasoningEffort ?? "medium"}`);
  }
  return {
    model,
    remote_model: model,
    license: "Proxied via codex-proxy",
    modelfile: `FROM ${model}`,
    parameters: parameterLines.join("\n"),
    template: "{{ .Prompt }}",
    capabilities,
    modified_at: startedAt,
    details: modelDetails(model),
    model_info: {
      "general.architecture": architecture,
      [`${architecture}.context_length`]: contextLength,
      "general.basename": model,
      upstream_id: info.id,
      display_name: info.displayName ?? model,
      input_modalities: info.inputModalities ?? ["text"],
      context_length: contextLength,
      supported_reasoning_efforts: info.supportedReasoningEfforts?.map((item) => item.reasoningEffort) ?? [],
      default_reasoning_effort: info.defaultReasoningEffort ?? null,
    },
  };
}
