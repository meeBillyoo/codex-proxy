import { useCallback, useState } from "preact/hooks";

/** Throw from a field's `toPatch` to show a validation message instead of saving. */
export class FieldValidationError extends Error {}

export interface FieldControl<T> {
  /** Draft value when edited, otherwise the committed value. */
  value: T;
  set: (value: T) => void;
  save: () => void;
  /** Props for <SettingItemControl>. */
  control: {
    isDirty: boolean;
    saving: boolean;
    saved: boolean;
    error: string | null;
    onSave: () => void;
  };
}

/**
 * Per-field draft/save state for settings forms: every field keeps its own
 * draft, spinner, "saved" flag and error, so saving one field never blocks
 * another. `save(patch)` persists a partial settings object.
 */
export function useFieldDrafts(save: (patch: Record<string, unknown>) => Promise<unknown>) {
  const [drafts, setDrafts] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string | null>>({});

  const commit = useCallback(async (name: string, patch: Record<string, unknown>) => {
    setSaving((prev) => ({ ...prev, [name]: true }));
    setErrors((prev) => ({ ...prev, [name]: null }));
    try {
      await save(patch);
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
      setSaved((prev) => ({ ...prev, [name]: true }));
    } catch (err: unknown) {
      setErrors((prev) => ({ ...prev, [name]: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSaving((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  }, [save]);

  function field<T>(name: string, current: T, toPatch: (value: T) => Record<string, unknown>): FieldControl<T> {
    const hasDraft = Object.prototype.hasOwnProperty.call(drafts, name);
    const value = hasDraft ? (drafts[name] as T) : current;
    const doSave = () => {
      if (!hasDraft) return;
      let patch: Record<string, unknown>;
      try {
        patch = toPatch(value);
      } catch (err) {
        if (err instanceof FieldValidationError) {
          setErrors((prev) => ({ ...prev, [name]: err.message }));
          return;
        }
        throw err;
      }
      void commit(name, patch);
    };
    return {
      value,
      set: (next: T) => setDrafts((prev) => ({ ...prev, [name]: next })),
      save: doSave,
      control: {
        isDirty: hasDraft && value !== current,
        saving: !!saving[name],
        saved: !!saved[name],
        error: errors[name] ?? null,
        onSave: doSave,
      },
    };
  }

  return { field };
}
