/** Stateless normalization of backend / custom model entries into CodexModelInfo. */

import type { BackendModelEntry, CodexModelInfo, ConfiguredCustomModel, NormalizedModelWithMeta } from "./types.js";

// ── Helpers (module-level, stateless) ─────────────────────────────

export function stripNormalizeMetadata(model: NormalizedModelWithMeta): CodexModelInfo {
  const { _hasExplicitEfforts: _meta, ...info } = model;
  return info;
}

export function normalizeBackendModel(raw: BackendModelEntry): NormalizedModelWithMeta {
  const id = raw.slug ?? raw.id ?? raw.name ?? "unknown";

  const rawEfforts = raw.supported_reasoning_efforts ?? [];
  const rawLevels = raw.supported_reasoning_levels ?? [];
  const hasExplicitEfforts = rawEfforts.length > 0 || rawLevels.length > 0;

  const efforts = rawEfforts.length > 0
    ? rawEfforts.map((e) => ({
        reasoningEffort: e.reasoningEffort ?? e.reasoning_effort ?? e.effort ?? "medium",
        description: e.description ?? "",
      }))
    : rawLevels.map((e) => ({
        reasoningEffort: e.effort ?? "medium",
        description: e.description ?? "",
      }));

  const out: NormalizedModelWithMeta = {
    id,
    displayName: raw.display_name ?? raw.name ?? id,
    description: raw.description ?? "",
    isDefault: raw.is_default ?? false,
    supportedReasoningEfforts: efforts.length > 0
      ? efforts
      : [{ reasoningEffort: "medium", description: "Default" }],
    defaultReasoningEffort: raw.default_reasoning_effort ?? raw.default_reasoning_level ?? "medium",
    inputModalities: raw.input_modalities ?? ["text"],
    supportsPersonality: raw.supports_personality ?? false,
    upgrade: raw.upgrade ?? null,
    source: "backend",
    _hasExplicitEfforts: hasExplicitEfforts,
  };
  // Only set outputModalities when backend provided it — otherwise the spread
  // in applyBackendModels would clobber the static catalog value with undefined.
  if (raw.output_modalities) out.outputModalities = raw.output_modalities;
  if (typeof raw.context_window === "number") {
    out.contextWindow = raw.context_window;
  } else if (typeof raw.contextWindow === "number") {
    out.contextWindow = raw.contextWindow;
  }
  if (typeof raw.max_context_window === "number") {
    out.maxContextWindow = raw.max_context_window;
  } else if (typeof raw.maxContextWindow === "number") {
    out.maxContextWindow = raw.maxContextWindow;
  }
  if (typeof raw.max_output_tokens === "number") {
    out.maxOutputTokens = raw.max_output_tokens;
  } else if (typeof raw.maxOutputTokens === "number") {
    out.maxOutputTokens = raw.maxOutputTokens;
  }
  if (typeof raw.auto_compact_token_limit === "number") {
    out.autoCompactTokenLimit = raw.auto_compact_token_limit;
  } else if (typeof raw.autoCompactTokenLimit === "number") {
    out.autoCompactTokenLimit = raw.autoCompactTokenLimit;
  }
  if (typeof raw.truncation_policy?.limit === "number") {
    out.truncationPolicyLimit = raw.truncation_policy.limit;
  } else if (typeof raw.truncationPolicy?.limit === "number") {
    out.truncationPolicyLimit = raw.truncationPolicy.limit;
  }
  return out;
}

export function normalizeCustomModel(raw: ConfiguredCustomModel): CodexModelInfo | null {
  if (typeof raw === "string") {
    const id = raw.trim();
    if (!id) return null;

    return buildCustomModel({
      id,
      displayName: id,
      description: "Custom Codex-compatible model",
      supportedReasoningEfforts: [{ reasoningEffort: "medium", description: "Default" }],
      defaultReasoningEffort: "medium",
      inputModalities: ["text"],
      outputModalities: ["text"],
      supportsPersonality: false,
    });
  }

  const id = raw.id.trim();
  if (!id) return null;

  const supportedReasoningEfforts = (raw.supported_reasoning_efforts ?? ["medium"]).map((effort) => {
    const reasoningEffort = effort.trim();
    return { reasoningEffort, description: reasoningEffort };
  });

  const model = buildCustomModel({
    id,
    displayName: raw.display_name ?? id,
    description: raw.description ?? "Custom Codex-compatible model",
    supportedReasoningEfforts,
    defaultReasoningEffort: raw.default_reasoning_effort ?? "medium",
    inputModalities: raw.input_modalities ?? ["text"],
    outputModalities: raw.output_modalities ?? ["text"],
    supportsPersonality: raw.supports_personality ?? false,
  });

  if (typeof raw.context_window === "number") model.contextWindow = raw.context_window;
  if (typeof raw.max_context_window === "number") model.maxContextWindow = raw.max_context_window;
  if (typeof raw.max_output_tokens === "number") model.maxOutputTokens = raw.max_output_tokens;
  if (typeof raw.truncation_policy_limit === "number") model.truncationPolicyLimit = raw.truncation_policy_limit;

  return model;
}

export function buildCustomModel(
  input: Pick<
    CodexModelInfo,
    | "id"
    | "displayName"
    | "description"
    | "supportedReasoningEfforts"
    | "defaultReasoningEffort"
    | "inputModalities"
    | "outputModalities"
    | "supportsPersonality"
  >,
): CodexModelInfo {
  return {
    ...input,
    isDefault: false,
    upgrade: null,
    source: "custom",
  };
}
