import { useT } from "../i18n/context";
import { useQuotaSettings } from "../hooks/use-quota-settings";
import { useSettings } from "../hooks/use-settings";
import { FieldValidationError, useFieldDrafts } from "../hooks/use-field-drafts";
import { SettingItemControl } from "./settings/SettingItemControl";
import { CheckboxField } from "./settings/CheckboxField";
import { SettingsSection } from "./ui/SettingsSection";
import { inputCls } from "./ui/form";
import { ICONS } from "./ui/icons";

const DEFAULT_THRESHOLDS = { primary: [80, 90], secondary: [80, 90] };

/** "80, 90" → [80, 90]; null when any entry is not an integer in 1..100. */
function parseThresholds(str: string): number[] | null {
  if (!str.trim()) return [];
  const nums = str.split(",").map((s) => s.trim()).filter(Boolean).map(Number);
  if (nums.some((n) => isNaN(n) || !Number.isInteger(n) || n < 1 || n > 100)) return null;
  return nums.sort((a, b) => a - b);
}

export function QuotaSettings() {
  const t = useT();
  const settings = useSettings();
  const qs = useQuotaSettings(settings.apiKey);
  const { field } = useFieldDrafts(qs.save);
  const thresholds = qs.data?.warning_thresholds ?? DEFAULT_THRESHOLDS;

  const interval = field("interval", String(qs.data?.refresh_interval_minutes ?? 5), (v) => {
    const val = parseInt(v, 10);
    if (isNaN(val) || val < 0) throw new FieldValidationError(t("settingErrorInterval"));
    return { refresh_interval_minutes: val };
  });
  const skip = field("skip", qs.data?.skip_exhausted ?? true, (v) => ({ skip_exhausted: v }));
  const thresholdField = (name: "primary" | "secondary") =>
    field(name, thresholds[name].join(", "), (v) => {
      const parsed = parseThresholds(v);
      if (!parsed) throw new FieldValidationError(t("settingErrorThresholds"));
      return { warning_thresholds: { ...thresholds, [name]: parsed } };
    });
  const primary = thresholdField("primary");
  const secondary = thresholdField("secondary");

  return (
    <SettingsSection icon={ICONS.chartBar} title={t("settingsCategoryQuota")}>
      <SettingItemControl label={t("quotaRefreshInterval")} hint={t("quotaRefreshIntervalHint")} {...interval.control}>
        <div class="flex items-center gap-2">
          <input
            type="number"
            min="0"
            class={`${inputCls} max-w-[140px]`}
            value={interval.value}
            onInput={(e) => interval.set((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => { if (e.key === "Enter") interval.save(); }}
          />
          <span class="text-xs text-slate-500 dark:text-text-dim">{t("minutes")}</span>
        </div>
      </SettingItemControl>

      <CheckboxField id="skip-exhausted" label={t("quotaSkipExhausted")} field={skip} />

      <SettingItemControl label={t("quotaPrimaryThresholds")} hint={t("quotaThresholdsHint")} {...primary.control}>
        <input
          type="text"
          class={inputCls}
          value={primary.value}
          onInput={(e) => primary.set((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => { if (e.key === "Enter") primary.save(); }}
          placeholder="80, 90"
        />
      </SettingItemControl>

      <SettingItemControl label={t("quotaSecondaryThresholds")} {...secondary.control}>
        <input
          type="text"
          class={inputCls}
          value={secondary.value}
          onInput={(e) => secondary.set((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => { if (e.key === "Enter") secondary.save(); }}
          placeholder="80, 90"
        />
      </SettingItemControl>
    </SettingsSection>
  );
}
