import { useT } from "../i18n/context";
import { useGeneralSettings } from "../hooks/use-general-settings";
import { useSettings } from "../hooks/use-settings";
import { FieldValidationError, useFieldDrafts } from "../hooks/use-field-drafts";
import { SettingItemControl } from "./settings/SettingItemControl";
import { CheckboxField } from "./settings/CheckboxField";
import { SettingsSection } from "./ui/SettingsSection";
import { inputCls } from "./ui/form";
import { ICONS } from "./ui/icons";

export function LogsSettings() {
  const t = useT();
  const settings = useSettings();
  const gs = useGeneralSettings(settings.apiKey);
  const { field } = useFieldDrafts(gs.save);
  const d = gs.data;

  const enabled = field("logs_enabled", d?.logs_enabled ?? false, (v) => ({ logs_enabled: v }));
  const capacity = field("logs_capacity", String(d?.logs_capacity ?? 2000), (v) => {
    const val = parseInt(v, 10);
    if (isNaN(val) || val < 1) throw new FieldValidationError(t("settingErrorCapacity"));
    return { logs_capacity: val };
  });
  const captureBody = field("logs_capture_body", d?.logs_capture_body ?? false, (v) => ({ logs_capture_body: v }));
  const llmOnly = field("logs_llm_only", d?.logs_llm_only ?? true, (v) => ({ logs_llm_only: v }));

  return (
    <SettingsSection icon={ICONS.server} title={t("logsSettings")}>
      <CheckboxField id="logs-enabled" label={t("logsEnable")} hint={t("logsEnabledHint")} field={enabled} />

      <SettingItemControl label={t("logsCapacity")} hint={t("logsCapacityHint")} {...capacity.control}>
        <input
          type="number"
          min="1"
          class={`${inputCls} max-w-[160px]`}
          value={capacity.value}
          onInput={(e) => capacity.set((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => { if (e.key === "Enter") capacity.save(); }}
        />
      </SettingItemControl>

      <CheckboxField id="logs-capture-body" label={t("logsCaptureBody")} hint={t("logsCaptureBodyHint")} field={captureBody} />
      <CheckboxField id="logs-llm-only" label={t("logsLlmOnly")} hint={t("logsLlmOnlyHint")} field={llmOnly} />
    </SettingsSection>
  );
}
