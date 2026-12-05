/**
 * Model Store — manages model catalog + aliases.
 *
 * Data flow:
 *   1. loadStatic() — load last successful backend snapshot from data/models-cache.yaml
 *   2. applyBackendModelsForPlan() — replace that plan's backend model snapshot
 *   3. getters — runtime reads from mutable state
 *
 * Aliases come only from local `model.aliases`; they are not exposed as models.
 *
 * The ModelStore class owns all state. Module-level free functions delegate
 * to a default instance. Types live in ./types.ts, built-in model knowledge in
 * ./catalog.ts and entry normalization in ./normalize.ts.
 */

import { readFileSync, writeFile, existsSync, mkdirSync } from "fs";
import { resolve } from "path";
import yaml from "js-yaml";
import { getConfig } from "../config/config.js";
import { getConfigDir, getDataDir } from "../config/paths.js";
import type {
  BackendModelEntry,
  CodexModelInfo,
  ConfiguredCustomModel,
  ModelsCacheConfig,
  ModelsConfig,
  ParsedModelName,
} from "./types.js";
import {
  BUILTIN_MODEL_ALIASES,
  KNOWN_OFFICIAL_MODELS,
  isAdmittedBackendModel,
  isOfficialCodexShape,
  normalizeAliases,
  stripKnownModelSuffixes,
} from "./catalog.js";
import { normalizeBackendModel, normalizeCustomModel, stripNormalizeMetadata } from "./normalize.js";

// ── Class ────────────────────────────────────────────────────────────

export class ModelStore {
  private catalog: CodexModelInfo[] = [];
  private aliases: Record<string, string> = {};
  private lastFetchTime: string | null = null;
  private planModelMap = new Map<string, Set<string>>();
  private planModelSnapshots = new Map<string, CodexModelInfo[]>();
  private modelPlanIndex = new Map<string, Set<string>>();
  private defaultModelFn: () => string;

  constructor(defaultModelFn?: () => string) {
    this.defaultModelFn = defaultModelFn ?? (() => getConfig().model.default);
  }

  // ── Static loading ──────────────────────────────────────────────

  loadStatic(configDir?: string): void {
    const dir = configDir ?? getConfigDir();
    const configPath = resolve(dir, "models.yaml");
    const raw = yaml.load(readFileSync(configPath, "utf-8")) as ModelsConfig;

    this.catalog = (raw.models ?? []).map((m) => ({ ...m, source: "static" as const }));
    this.aliases = this.getConfiguredAliases();
    this.planModelMap = new Map();
    this.planModelSnapshots = new Map();
    this.modelPlanIndex = new Map();

    try {
      const cachePath = resolve(getDataDir(), "models-cache.yaml");
      if (existsSync(cachePath)) {
        const cached = yaml.load(readFileSync(cachePath, "utf-8")) as ModelsCacheConfig;
        const planSnapshots = cached.planSnapshots ?? null;
        if (planSnapshots) {
          for (const [planType, models] of Object.entries(planSnapshots)) {
            const backendModels = models
              .filter(isAdmittedBackendModel)
              .map((m) => ({ ...m, source: "backend" as const }));
            this.planModelSnapshots.set(planType, backendModels);
            this.planModelMap.set(planType, new Set(backendModels.map((m) => m.id)));
          }
          this.rebuildCatalogFromPlanSnapshots();
          console.log(`[ModelStore] Loaded ${this.catalog.length} cached backend models from data/models-cache.yaml`);
        } else {
          const cachedModels = (cached.models ?? []).filter(isAdmittedBackendModel);
          this.catalog = cachedModels.map((m) => ({ ...m, source: "backend" as const }));
          if (this.catalog.length > 0) {
            this.planModelSnapshots.set("cache", this.catalog.map((m) => ({ ...m })));
            this.planModelMap.set("cache", new Set(this.catalog.map((m) => m.id)));
            this.rebuildPlanIndex();
            console.log(`[ModelStore] Loaded ${this.catalog.length} cached backend models from data/models-cache.yaml`);
          }
        }
      }
    } catch {
      // Cache missing or corrupt — safe to ignore, backend fetch will repopulate
    }

    const customCount = this.applyConfiguredCustomModels();
    if (customCount > 0) {
      console.log(`[ModelStore] Applied ${customCount} custom models from local config`);
    }
    console.log(`[ModelStore] Loaded ${this.catalog.length} models, ${Object.keys(this.aliases).length} configured aliases`);
  }

  // ── Backend merge ───────────────────────────────────────────────

  applyBackendModels(backendModels: BackendModelEntry[]): void {
    this.applyBackendModelsForPlan("default", backendModels);
  }

  applyBackendModelsForPlan(planType: string, backendModels: BackendModelEntry[]): void {
    const models = backendModels
      .map((raw) => stripNormalizeMetadata(normalizeBackendModel(raw)))
      .filter(isAdmittedBackendModel);
    const admittedIds = new Set(models.map((model) => model.id));

    this.planModelSnapshots.delete(planType);
    this.planModelMap.delete(planType);
    this.planModelSnapshots.set(planType, models);
    this.planModelMap.set(planType, admittedIds);
    this.rebuildCatalogFromPlanSnapshots();
    this.lastFetchTime = new Date().toISOString();

    console.log(`[ModelStore] Plan "${planType}": ${admittedIds.size} admitted models, ${this.planModelMap.size} plans tracked`);
    console.log(`[ModelStore] Rebuilt ${this.catalog.length} models from backend snapshots`);
    this.syncCache();
  }

  // ── Getters ─────────────────────────────────────────────────────

  getModelPlanTypes(modelId: string): string[] {
    return [...(this.modelPlanIndex.get(modelId) ?? [])];
  }

  isPlanFetched(planType: string): boolean {
    return this.planModelMap.has(planType);
  }

  resolveModelId(input: string): string {
    const trimmed = input.trim();
    const resolved = this.resolveAliasChain(trimmed);
    if (resolved !== trimmed) return resolved;
    if (this.catalog.some((m) => m.id === resolved)) return resolved;
    // The bare `codex` sentinel means "use the default model", not a literal ID.
    if (resolved === "codex") return this.defaultModelFn();
    // Recognized-but-not-catalogued official models route as-is rather than
    // silently falling back to the default model (shape check from #776).
    if (isOfficialCodexShape(resolved)) return resolved;
    return this.defaultModelFn();
  }

  isRecognizedModelName(input: string): boolean {
    const trimmed = input.trim();
    if (!trimmed) return false;

    if (
      this.aliases[trimmed]
      || this.catalog.some((m) => m.id === trimmed)
      || isOfficialCodexShape(trimmed)
    ) {
      return true;
    }

    const stripped = stripKnownModelSuffixes(trimmed);
    if (
      stripped.modelName === trimmed
      || (!stripped.serviceTier && !stripped.reasoningEffort)
    ) {
      return false;
    }

    return !!this.aliases[stripped.modelName]
      || this.catalog.some((m) => m.id === stripped.modelName)
      || isOfficialCodexShape(stripped.modelName);
  }

  parseModelName(input: string): ParsedModelName {
    const trimmed = input.trim();

    if (
      this.aliases[trimmed]
      || this.catalog.some((m) => m.id === trimmed)
    ) {
      return { modelId: this.resolveModelId(trimmed), serviceTier: null, reasoningEffort: null };
    }

    const stripped = stripKnownModelSuffixes(trimmed);
    const modelId = this.resolveModelId(stripped.modelName);
    const { serviceTier, reasoningEffort } = stripped;
    return { modelId, serviceTier, reasoningEffort };
  }

  buildDisplayModelName(parsed: ParsedModelName): string {
    let name = parsed.modelId;
    if (parsed.reasoningEffort) name += `-${parsed.reasoningEffort}`;
    if (parsed.serviceTier) name += `-${parsed.serviceTier}`;
    return name;
  }

  getModelInfo(modelId: string): CodexModelInfo | undefined {
    const key = BUILTIN_MODEL_ALIASES[modelId] ?? modelId;
    return this.catalog.find((m) => m.id === key) ?? KNOWN_OFFICIAL_MODELS.get(key);
  }

  getModelCatalog(): CodexModelInfo[] {
    const staticModels = [...KNOWN_OFFICIAL_MODELS.values()].filter(
      (m) => !this.catalog.some((c) => c.id === m.id),
    );
    return [...this.catalog, ...staticModels];
  }

  getModelAliases(): Record<string, string> {
    return { ...this.aliases };
  }

  getModelStoreDebug(): {
    totalModels: number;
    backendModels: number;
    staticOnlyModels: number;
    aliasCount: number;
    lastFetchTime: string | null;
    models: Array<{ id: string; source: string }>;
    planMap: Record<string, string[]>;
  } {
    const backendCount = this.catalog.filter((m) => m.source === "backend").length;
    const planMap: Record<string, string[]> = {};
    for (const [planType, modelIds] of this.planModelMap) {
      planMap[planType] = [...modelIds];
    }
    return {
      totalModels: this.catalog.length,
      backendModels: backendCount,
      staticOnlyModels: this.catalog.length - backendCount,
      aliasCount: Object.keys(this.aliases).length,
      lastFetchTime: this.lastFetchTime,
      models: this.catalog.map((m) => ({ id: m.id, source: m.source ?? "static" })),
      planMap,
    };
  }

  // ── Private ─────────────────────────────────────────────────────

  private syncCache(): void {
    const dataDir = getDataDir();
    const cachePath = resolve(dataDir, "models-cache.yaml");
    const today = new Date().toISOString().slice(0, 10);

    const planSnapshots: Record<string, CodexModelInfo[]> = {};
    for (const [planType, models] of this.planModelSnapshots) {
      planSnapshots[planType] = models.map(({ source: _s, ...rest }) => rest);
    }
    const modelCount = Object.values(planSnapshots).reduce((total, models) => total + models.length, 0);

    const header = [
      "# Codex model cache",
      "#",
      "# Auto-synced by model-store from backend fetch results.",
      "# This is a runtime cache — do NOT commit to git.",
      "#",
      `# Last updated: ${today}`,
      "",
    ].join("\n");

    const body = yaml.dump(
      { planSnapshots, aliases: {} },
      { lineWidth: 120, noRefs: true, sortKeys: false },
    );

    try {
      mkdirSync(dataDir, { recursive: true });
    } catch {
      // already exists
    }

    writeFile(cachePath, header + body, "utf-8", (err) => {
      if (err) {
        console.warn(`[ModelStore] Failed to sync models cache: ${err.message}`);
      } else {
        console.log(`[ModelStore] Synced ${modelCount} models to data/models-cache.yaml`);
      }
    });
  }

  private getConfiguredAliases(): Record<string, string> {
    try {
      return normalizeAliases(getConfig().model.aliases);
    } catch {
      return {};
    }
  }

  private getConfiguredCustomModels(): ConfiguredCustomModel[] {
    try {
      const customModels = getConfig().model.custom_models;
      return Array.isArray(customModels) ? customModels : [];
    } catch {
      return [];
    }
  }

  private applyConfiguredCustomModels(): number {
    let applied = 0;

    for (const raw of this.getConfiguredCustomModels()) {
      const model = normalizeCustomModel(raw);
      if (!model) continue;

      const existingIndex = this.catalog.findIndex((entry) => entry.id === model.id);
      if (existingIndex >= 0) {
        this.catalog[existingIndex] = model;
      } else {
        this.catalog.push(model);
      }
      applied++;
    }

    return applied;
  }

  private rebuildCatalogFromPlanSnapshots(): void {
    const modelsById = new Map<string, CodexModelInfo>();
    for (const models of this.planModelSnapshots.values()) {
      for (const model of models) {
        modelsById.set(model.id, { ...model, source: "backend" });
      }
    }
    this.catalog = [...modelsById.values()];
    this.applyConfiguredCustomModels();
    this.rebuildPlanIndex();
  }

  private rebuildPlanIndex(): void {
    this.modelPlanIndex = new Map();
    for (const [plan, modelIds] of this.planModelMap) {
      for (const id of modelIds) {
        let plans = this.modelPlanIndex.get(id);
        if (!plans) {
          plans = new Set();
          this.modelPlanIndex.set(id, plans);
        }
        plans.add(plan);
      }
    }
  }

  private resolveAliasChain(input: string): string {
    let current = input.trim();
    const seen = new Set<string>();

    for (let depth = 0; depth < 20; depth++) {
      const target = (this.aliases[current] ?? BUILTIN_MODEL_ALIASES[current])?.trim();
      if (!target) return current;
      if (seen.has(current) || seen.has(target)) return input.trim();
      seen.add(current);
      current = target;
    }

    return input.trim();
  }
}

// ── Default instance + backward-compatible free functions ─────────

let _instance: ModelStore = new ModelStore();

/** Get the default ModelStore instance. */
export function getModelStore(): ModelStore {
  return _instance;
}

/** Test-only: replace the default instance. */
export function setModelStoreForTesting(store: ModelStore): void {
  _instance = store;
}

/** Test-only: reset to a fresh default instance. */
export function resetModelStoreForTesting(): void {
  _instance = new ModelStore();
}

// Free-function wrappers — delegate to _instance for backward compat.
// Callers can gradually migrate to using ModelStore directly.

export function loadStaticModels(configDir?: string): void {
  _instance.loadStatic(configDir);
}

export function applyBackendModels(backendModels: BackendModelEntry[]): void {
  _instance.applyBackendModels(backendModels);
}

export function applyBackendModelsForPlan(planType: string, backendModels: BackendModelEntry[]): void {
  _instance.applyBackendModelsForPlan(planType, backendModels);
}

export function getModelPlanTypes(modelId: string): string[] {
  return _instance.getModelPlanTypes(modelId);
}

export function isPlanFetched(planType: string): boolean {
  return _instance.isPlanFetched(planType);
}

export function resolveModelId(input: string): string {
  return _instance.resolveModelId(input);
}

/**
 * Whether a client-supplied model name is requestable through the default
 * Codex/account path (as opposed to an api-key/adapter route).
 *
 * Treats the "codex" sentinel (used when a client omits the model) and the
 * configured default model as valid, since both legitimately resolve to the
 * default model. Any other name that is neither a catalog entry nor an alias
 * is unrecognised and should be rejected rather than silently defaulted.
 */
export function isRequestableModel(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  if (trimmed === "codex") return true;
  const defaultModel = getConfig().model.default;
  if (defaultModel && trimmed === defaultModel) return true;

  // The `codex` sentinel has no catalog entry, so a model built from it with a
  // known suffix (e.g. `codex-high-fast`, `codex-fast`) would not be found by
  // isRecognizedModelName. Strip known suffixes first: if the base name is the
  // sentinel or the configured default model, the suffixed form is requestable
  // too. Unknown names such as `gpt-9999` still fall through and are rejected.
  const stripped = stripKnownModelSuffixes(trimmed);
  if (stripped.modelName !== trimmed) {
    if (stripped.modelName === "codex" || (defaultModel && stripped.modelName === defaultModel)) {
      return true;
    }
  }

  return _instance.isRecognizedModelName(trimmed);
}

export function isRecognizedModelName(input: string): boolean {
  return _instance.isRecognizedModelName(input);
}

export function parseModelName(input: string): ParsedModelName {
  return _instance.parseModelName(input);
}

export function buildDisplayModelName(parsed: ParsedModelName): string {
  return _instance.buildDisplayModelName(parsed);
}

export function getModelInfo(modelId: string): CodexModelInfo | undefined {
  return _instance.getModelInfo(modelId);
}

export function getModelCatalog(): CodexModelInfo[] {
  return _instance.getModelCatalog();
}

export function getModelAliases(): Record<string, string> {
  return _instance.getModelAliases();
}

export function getModelStoreDebug() {
  return _instance.getModelStoreDebug();
}
