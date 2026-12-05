/**
 * Built-in model knowledge: known official Codex models, builtin aliases,
 * model-name suffix vocabulary and shape checks. Pure data + pure functions.
 */

import type { CodexModelInfo } from "./types.js";

// ── Constants ────────────────────────────────────────────────────────

export const SERVICE_TIER_SUFFIXES = new Set(["fast", "flex"]);
export const EFFORT_SUFFIXES = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"]);
/** ChatGPT UI selectors that are not valid Codex model IDs. */
export const CHATGPT_ONLY_MODEL_IDS = new Set(["auto"]);

export const KNOWN_OFFICIAL_MODELS: ReadonlyMap<string, CodexModelInfo> = new Map<string, CodexModelInfo>([
  [
    "gpt-6-astra",
    {
      id: "gpt-6-astra",
      displayName: "GPT-6 Astra",
      description: "Flagship frontier model for complex reasoning, coding, and end-to-end agentic work.",
      isDefault: false,
      contextWindow: 1050000,
      maxContextWindow: 1050000,
      maxOutputTokens: 128000,
      inputModalities: ["text", "image"],
      outputModalities: ["text"],
      supportedReasoningEfforts: [
        { reasoningEffort: "low", description: "Fast responses with lighter reasoning" },
        { reasoningEffort: "medium", description: "Balances speed and reasoning depth for everyday tasks" },
        { reasoningEffort: "high", description: "Greater reasoning depth for complex problems" },
        { reasoningEffort: "xhigh", description: "Extra high reasoning depth for complex problems" },
        { reasoningEffort: "max", description: "Maximum reasoning depth for the hardest problems" },
        { reasoningEffort: "ultra", description: "Maximum reasoning with automatic task delegation" },
      ],
      defaultReasoningEffort: "medium",
      supportsPersonality: false,
      upgrade: null,
      source: "static",
    },
  ],
  [
    "gpt-6-astra-aeon",
    {
      id: "gpt-6-astra-aeon",
      displayName: "GPT-6 Astra Aeon",
      description: "Specialized variant for long-horizon multi-agent tasks and extended reasoning runs.",
      isDefault: false,
      contextWindow: 1050000,
      maxContextWindow: 1050000,
      maxOutputTokens: 128000,
      inputModalities: ["text", "image"],
      outputModalities: ["text"],
      supportedReasoningEfforts: [
        { reasoningEffort: "low", description: "Fast responses with lighter reasoning" },
        { reasoningEffort: "medium", description: "Balances speed and reasoning depth for everyday tasks" },
        { reasoningEffort: "high", description: "Greater reasoning depth for complex problems" },
        { reasoningEffort: "xhigh", description: "Extra high reasoning depth for complex problems" },
        { reasoningEffort: "max", description: "Maximum reasoning depth for the hardest problems" },
        { reasoningEffort: "ultra", description: "Maximum reasoning with automatic task delegation" },
      ],
      defaultReasoningEffort: "high",
      supportsPersonality: false,
      upgrade: null,
      source: "static",
    },
  ],
  [
    "gpt-reserve",
    {
      id: "gpt-reserve",
      displayName: "GPT-Reserve",
      description: "Fast and affordable agentic coding model.",
      isDefault: false,
      contextWindow: 272000,
      maxContextWindow: 872000,
      maxOutputTokens: 128000,
      inputModalities: ["text", "image"],
      outputModalities: ["text"],
      supportedReasoningEfforts: [
        { reasoningEffort: "low", description: "Fast responses with lighter reasoning" },
        { reasoningEffort: "medium", description: "Balances speed and reasoning depth for everyday tasks" },
        { reasoningEffort: "high", description: "Greater reasoning depth for complex problems" },
        { reasoningEffort: "xhigh", description: "Extra high reasoning depth for complex problems" },
        { reasoningEffort: "max", description: "Maximum reasoning depth for the hardest problems" },
      ],
      defaultReasoningEffort: "medium",
      supportsPersonality: false,
      upgrade: null,
      source: "static",
    },
  ],
]);

export const BUILTIN_MODEL_ALIASES: Readonly<Record<string, string>> = {
  "gpt-6": "gpt-6-astra",
};

export function isAdmittedBackendModel(model: Pick<CodexModelInfo, "id">): boolean {
  return !CHATGPT_ONLY_MODEL_IDS.has(model.id);
}

export function stripKnownModelSuffixes(input: string): {
  modelName: string;
  serviceTier: string | null;
  reasoningEffort: string | null;
} {
  let remaining = input.trim();
  let serviceTier: string | null = null;
  let reasoningEffort: string | null = null;

  for (const tier of SERVICE_TIER_SUFFIXES) {
    if (remaining.endsWith(`-${tier}`)) {
      serviceTier = tier;
      remaining = remaining.slice(0, -(tier.length + 1));
      break;
    }
  }

  for (const effort of EFFORT_SUFFIXES) {
    if (remaining.endsWith(`-${effort}`)) {
      reasoningEffort = effort;
      remaining = remaining.slice(0, -(effort.length + 1));
      break;
    }
  }

  return { modelName: remaining, serviceTier, reasoningEffort };
}

export function normalizeAliases(input: Record<string, string> | undefined): Record<string, string> {
  const aliases: Record<string, string> = {};
  if (!input) return aliases;
  for (const [rawKey, rawValue] of Object.entries(input)) {
    const key = rawKey.trim();
    const value = rawValue.trim();
    if (key && value) aliases[key] = value;
  }
  return aliases;
}

/**
 * Whether a model name matches the shape of an official Codex/OpenAI model,
 * e.g. `gpt-6-astra`, `gpt-5.6-sol`, `gpt-oss-*`, `codex-mini`, `o1`/`o3`/`o4`.
 *
 * This is a *shape* check, not an allowlist. It lets newly released models that
 * aren't in the local catalog yet be routed upstream without a per-model code
 * change. Whether a given name is actually served is decided by the upstream
 * backend. Mirrors the regex used in `UpstreamRouter#isKnownCodexModel` so both
 * code paths agree on what is "official-looking".
 */
export const OFFICIAL_MODEL_SHAPE = /^(?:gpt|codex|o\d[\w.-]*)/i;

export function isOfficialCodexShape(modelId: string): boolean {
  return OFFICIAL_MODEL_SHAPE.test(modelId.trim());
}
