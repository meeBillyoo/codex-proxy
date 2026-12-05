import type { FieldControl } from "../../hooks/use-field-drafts";
import { checkboxCls } from "../ui/form";
import { SettingItemControl } from "./SettingItemControl";

/** Boolean setting rendered as an inline checkbox with its own save action. */
export function CheckboxField({
  id,
  label,
  hint,
  field,
  disabled = false,
  requiresRestart = false,
}: {
  id: string;
  label: string;
  hint?: string;
  field: FieldControl<boolean>;
  disabled?: boolean;
  requiresRestart?: boolean;
}) {
  return (
    <SettingItemControl label={label} hint={hint} layout="inline" requiresRestart={requiresRestart} disabled={disabled} {...field.control}>
      <input
        type="checkbox"
        id={id}
        checked={field.value}
        disabled={disabled}
        onChange={(e) => field.set((e.target as HTMLInputElement).checked)}
        class={`${checkboxCls} ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
      />
      <label
        for={id}
        class={`text-xs font-semibold cursor-pointer ${disabled ? "text-slate-400 dark:text-text-dim" : "text-slate-700 dark:text-text-main"}`}
      >
        {label}
      </label>
    </SettingItemControl>
  );
}
