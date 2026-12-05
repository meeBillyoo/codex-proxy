import { useT } from "../i18n/context";
import { useGeneralSettings, type SystemPromptStrategy } from "../hooks/use-general-settings";
import { useSettings } from "../hooks/use-settings";
import { FieldValidationError, useFieldDrafts } from "../hooks/use-field-drafts";
import { SettingItemControl } from "./settings/SettingItemControl";
import { CheckboxField } from "./settings/CheckboxField";
import { SettingsSection } from "./ui/SettingsSection";
import { inputCls } from "./ui/form";
import { ICONS } from "./ui/icons";

function inputValue(e: Event): string {
  return (e.target as HTMLInputElement).value;
}

function onEnter(save: () => void) {
  return (e: KeyboardEvent) => {
    if (e.key === "Enter") save();
  };
}

export function GeneralSettings() {
  const t = useT();
  const settings = useSettings();
  const gs = useGeneralSettings(settings.apiKey);
  const { field } = useFieldDrafts(gs.save);
  const d = gs.data;

  const parseInteger = (raw: string, min: number, message: string): number => {
    const val = parseInt(raw, 10);
    if (isNaN(val) || val < min) throw new FieldValidationError(message);
    return val;
  };

  // ── Service & network ─────────────────────────────────────────────
  const port = field("port", String(d?.port ?? 8080), (v) => {
    const val = parseInt(v, 10);
    if (isNaN(val) || val < 1 || val > 65535) throw new FieldValidationError(t("settingErrorPort"));
    return { port: val };
  });
  const proxyUrl = field("proxy_url", d?.proxy_url ?? "", (v) => ({ proxy_url: v.trim() || null }));
  const forceHttp11 = field("force_http11", d?.force_http11 ?? false, (v) => ({ force_http11: v }));

  // ── Model & generation defaults ───────────────────────────────────
  const defaultModel = field("default_model", d?.default_model ?? "", (v) => ({ default_model: v.trim() }));
  const imageHostModel = field("image_host_model", d?.image_host_model ?? "", (v) => ({ image_host_model: v.trim() }));
  const imageHostModelAllowed = d?.image_host_model_allowed_models ?? [];
  const reasoningEffort = field("default_reasoning_effort", d?.default_reasoning_effort ?? "", (v) => ({
    default_reasoning_effort: v === "" ? null : v,
  }));
  const allowPromptStrategy = field(
    "allow_client_system_prompt_strategy",
    d?.allow_client_system_prompt_strategy ?? false,
    (v) => ({ allow_client_system_prompt_strategy: v }),
  );
  const promptStrategy = field<SystemPromptStrategy>(
    "system_prompt_strategy",
    d?.system_prompt_strategy ?? "instructions",
    (v) => ({ system_prompt_strategy: v }),
  );
  const injectContext = field("inject_desktop_context", d?.inject_desktop_context ?? false, (v) => ({ inject_desktop_context: v }));
  const suppressDirectives = field(
    "suppress_desktop_directives",
    d?.suppress_desktop_directives ?? false,
    (v) => ({ suppress_desktop_directives: v }),
  );
  const canEditPromptStrategy = allowPromptStrategy.value;

  // ── Request & usage ───────────────────────────────────────────────
  const maxConcurrent = field("max_concurrent_per_account", String(d?.max_concurrent_per_account ?? 3), (v) => ({
    max_concurrent_per_account: parseInteger(v, 1, t("settingErrorInvalidNumber")),
  }));
  const requestInterval = field("request_interval_ms", String(d?.request_interval_ms ?? 50), (v) => ({
    request_interval_ms: parseInteger(v, 0, t("settingErrorInvalidNumber")),
  }));
  const retention = d?.usage_history_retention_days ?? null;
  const usageRetention = field("usage_history_retention_days", retention === null ? "" : String(retention), (v) => {
    const trimmed = v.trim();
    const val = trimmed === "" ? null : Number(trimmed);
    if (val !== null && (!Number.isInteger(val) || val < 1)) throw new FieldValidationError(t("settingErrorInvalidNumber"));
    return { usage_history_retention_days: val };
  });

  return (
    <div class="space-y-6">
      <SettingsSection icon={ICONS.globe} title={t("settingsCategoryService")}>
        <SettingItemControl label={t("generalSettingsPort")} hint={t("generalSettingsPortHint")} requiresRestart {...port.control}>
          <input
            type="number"
            min="1"
            max="65535"
            class={`${inputCls} max-w-[180px]`}
            value={port.value}
            onInput={(e) => port.set(inputValue(e))}
            onKeyDown={onEnter(port.save)}
          />
        </SettingItemControl>

        <SettingItemControl label={t("generalSettingsProxyUrl")} hint={t("generalSettingsProxyUrlHint")} requiresRestart {...proxyUrl.control}>
          <input
            type="text"
            class={inputCls}
            value={proxyUrl.value}
            onInput={(e) => proxyUrl.set(inputValue(e))}
            onKeyDown={onEnter(proxyUrl.save)}
            placeholder="socks5://127.0.0.1:1080"
          />
        </SettingItemControl>

        <CheckboxField
          id="force-http11"
          label={t("generalSettingsForceHttp11")}
          hint={t("generalSettingsForceHttp11Hint")}
          field={forceHttp11}
          requiresRestart
        />
      </SettingsSection>

      <SettingsSection icon={ICONS.sparkles} title={t("settingsCategoryModel")}>
        <SettingItemControl label={t("generalSettingsDefaultModel")} hint={t("generalSettingsDefaultModelHint")} {...defaultModel.control}>
          <input
            type="text"
            class={inputCls}
            value={defaultModel.value}
            onInput={(e) => defaultModel.set(inputValue(e))}
            onKeyDown={onEnter(defaultModel.save)}
            placeholder="gpt-5.2-codex"
          />
        </SettingItemControl>

        <SettingItemControl label={t("generalSettingsImageHostModel")} hint={t("generalSettingsImageHostModelHint")} {...imageHostModel.control}>
          <input
            id="image-host-model"
            type="text"
            class={inputCls}
            value={imageHostModel.value}
            list="image-host-model-allowed-models"
            onInput={(e) => imageHostModel.set(inputValue(e))}
            onKeyDown={onEnter(imageHostModel.save)}
            placeholder="gpt-5.5"
          />
          <datalist id="image-host-model-allowed-models">
            {imageHostModelAllowed.map((model: string) => <option key={model} value={model} />)}
          </datalist>
        </SettingItemControl>

        <SettingItemControl label={t("generalSettingsReasoningEffort")} hint={t("generalSettingsReasoningEffortHint")} {...reasoningEffort.control}>
          <select
            class={`${inputCls} max-w-[220px]`}
            value={reasoningEffort.value}
            onChange={(e) => reasoningEffort.set((e.target as HTMLSelectElement).value)}
          >
            <option value="">Disabled (no reasoning)</option>
            <option value="low">low</option>
            <option value="medium">medium</option>
            <option value="high">high</option>
            <option value="xhigh">xhigh</option>
          </select>
        </SettingItemControl>

        <CheckboxField
          id="allow-system-prompt-strategy"
          label={t("generalSettingsAllowSystemPromptStrategy")}
          hint={t("generalSettingsAllowSystemPromptStrategyHint")}
          field={allowPromptStrategy}
        />

        <SettingItemControl
          label={t("generalSettingsSystemPromptStrategy")}
          hint={
            <div class="text-[0.73rem] text-slate-500 dark:text-text-dim space-y-1">
              <p>{t("generalSettingsSystemPromptStrategyHintIntro")}</p>
              <ul class="space-y-0.5">
                <li class="flex gap-1.5"><code class="font-mono text-[0.68rem] text-slate-600 dark:text-text-main shrink-0">instructions</code> <span>{t("generalSettingsSystemPromptStrategyDescInstructions")}</span></li>
                <li class="flex gap-1.5"><code class="font-mono text-[0.68rem] text-slate-600 dark:text-text-main shrink-0">developer_inline</code> <span>{t("generalSettingsSystemPromptStrategyDescDeveloperInline")}</span></li>
                <li class="flex gap-1.5"><code class="font-mono text-[0.68rem] text-slate-600 dark:text-text-main shrink-0">system_inline</code> <span>{t("generalSettingsSystemPromptStrategyDescSystemInline")}</span></li>
              </ul>
            </div>
          }
          disabled={!canEditPromptStrategy}
          {...promptStrategy.control}
        >
          <select
            class={`${inputCls} max-w-[280px] ${canEditPromptStrategy ? "" : "cursor-not-allowed opacity-50"}`}
            value={promptStrategy.value}
            disabled={!canEditPromptStrategy}
            onChange={(e) => promptStrategy.set((e.target as HTMLSelectElement).value as SystemPromptStrategy)}
          >
            <option value="instructions">{t("generalSettingsSystemPromptStrategyOptionInstructions")}</option>
            <option value="developer_inline">{t("generalSettingsSystemPromptStrategyOptionDeveloperInline")}</option>
            <option value="system_inline">{t("generalSettingsSystemPromptStrategyOptionSystemInline")}</option>
          </select>
        </SettingItemControl>

        <CheckboxField
          id="inject-desktop-context"
          label={t("generalSettingsInjectContext")}
          hint={t("generalSettingsInjectContextHint")}
          field={injectContext}
        />
        <CheckboxField
          id="suppress-desktop-directives"
          label={t("generalSettingsSuppressDirectives")}
          hint={t("generalSettingsSuppressDirectivesHint")}
          field={suppressDirectives}
          disabled={!injectContext.value}
        />
      </SettingsSection>

      <SettingsSection icon={ICONS.refresh} title={t("settingsCategoryRequestUsage")}>
        <SettingItemControl label={t("generalSettingsMaxConcurrent")} hint={t("generalSettingsMaxConcurrentHint")} {...maxConcurrent.control}>
          <input
            type="number"
            min="1"
            class={`${inputCls} max-w-[160px]`}
            value={maxConcurrent.value}
            onInput={(e) => maxConcurrent.set(inputValue(e))}
            onKeyDown={onEnter(maxConcurrent.save)}
          />
        </SettingItemControl>

        <SettingItemControl label={t("generalSettingsRequestInterval")} hint={t("generalSettingsRequestIntervalHint")} {...requestInterval.control}>
          <div class="flex items-center gap-2">
            <input
              type="number"
              min="0"
              class={`${inputCls} max-w-[160px]`}
              value={requestInterval.value}
              onInput={(e) => requestInterval.set(inputValue(e))}
              onKeyDown={onEnter(requestInterval.save)}
            />
            <span class="text-xs text-slate-500 dark:text-text-dim">ms</span>
          </div>
        </SettingItemControl>

        <SettingItemControl
          label={t("generalSettingsUsageHistoryRetention")}
          hint={t("generalSettingsUsageHistoryRetentionHint")}
          {...usageRetention.control}
        >
          <div class="flex items-center gap-2">
            <input
              type="number"
              min="1"
              class={`${inputCls} max-w-[160px]`}
              value={usageRetention.value}
              onInput={(e) => usageRetention.set(inputValue(e))}
              onKeyDown={onEnter(usageRetention.save)}
              placeholder={t("unlimited")}
            />
            <span class="text-xs text-slate-500 dark:text-text-dim">{t("days")}</span>
          </div>
        </SettingItemControl>
      </SettingsSection>
    </div>
  );
}
