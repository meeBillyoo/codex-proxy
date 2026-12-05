/** Model catalog types shared by the store, fetcher and routes. */

import type { AppConfig } from "../config/schema.js";

// ── Types ────────────────────────────────────────────────────────────

export interface CodexModelInfo {
  id: string;
  displayName: string;
  description: string;
  isDefault: boolean;
  supportedReasoningEfforts: { reasoningEffort: string; description: string }[];
  defaultReasoningEffort: string;
  inputModalities: string[];
  /** Output content types. Defaults to ['text'] when absent (chat models). */
  outputModalities?: string[];
  supportsPersonality: boolean;
  upgrade: string | null;
  /** Maximum total context window in tokens, when known. */
  contextWindow?: number;
  /** Maximum expandable context window reported by the Codex backend, when known. */
  maxContextWindow?: number;
  /** Maximum configurable output token budget, when known. */
  maxOutputTokens?: number;
  /** Token threshold where clients should compact conversation history, when known. */
  autoCompactTokenLimit?: number;
  /** Backend truncation policy limit, when reported. */
  truncationPolicyLimit?: number;
  /** Where this model entry came from */
  source?: "static" | "backend" | "custom";
}

export interface ModelsConfig {
  models: CodexModelInfo[];
  aliases: Record<string, string>;
}

export interface ModelsCacheConfig extends Partial<ModelsConfig> {
  planSnapshots?: Record<string, CodexModelInfo[]>;
}

/**
 * Raw model entry from backend (fields are optional — format may vary).
 */
export interface BackendModelEntry {
  slug?: string;
  id?: string;
  name?: string;
  display_name?: string;
  description?: string;
  is_default?: boolean;
  default_reasoning_effort?: string;
  default_reasoning_level?: string;
  supported_reasoning_efforts?: Array<{
    reasoning_effort?: string;
    reasoningEffort?: string;
    effort?: string;
    description?: string;
  }>;
  supported_reasoning_levels?: Array<{
    effort?: string;
    description?: string;
  }>;
  input_modalities?: string[];
  output_modalities?: string[];
  supports_personality?: boolean;
  upgrade?: string | null;
  prefer_websockets?: boolean;
  context_window?: number;
  contextWindow?: number;
  max_context_window?: number;
  maxContextWindow?: number;
  max_output_tokens?: number;
  maxOutputTokens?: number;
  auto_compact_token_limit?: number | null;
  autoCompactTokenLimit?: number | null;
  truncation_policy?: {
    limit?: number;
  };
  truncationPolicy?: {
    limit?: number;
  };
  available_in_plans?: string[];
  priority?: number;
  visibility?: string;
}

export type ConfiguredCustomModel = AppConfig["model"]["custom_models"][number];

export interface ParsedModelName {
  modelId: string;
  serviceTier: string | null;
  reasoningEffort: string | null;
}

/** Intermediate type with explicit efforts flag for merge logic. */
export interface NormalizedModelWithMeta extends CodexModelInfo {
  _hasExplicitEfforts: boolean;
}
