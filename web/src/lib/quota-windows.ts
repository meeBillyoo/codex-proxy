/** Quota window helpers: remaining %, 5-hour / weekly window detection and severity tone. */

import type { Account, AccountQuotaWindow } from "../types";

export function quotaRemaining(
  window?: AccountQuotaWindow | null,
): number | null {
  if (!window) return null;
  const value =
    window.remaining_percent ??
    (window.used_percent == null ? null : 100 - window.used_percent);
  if (value == null || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, value));
}

export const FIVE_HOUR_WINDOW_MAX_SECONDS = 6 * 60 * 60;

export const WEEKLY_WINDOW_MIN_SECONDS = 24 * 60 * 60;

export function hasWindowDuration(window?: AccountQuotaWindow | null): boolean {
  return (
    typeof window?.limit_window_seconds === "number" &&
    window.limit_window_seconds > 0
  );
}

export function isWeeklyWindow(window?: AccountQuotaWindow | null): boolean {
  return (
    hasWindowDuration(window) &&
    window!.limit_window_seconds! >= WEEKLY_WINDOW_MIN_SECONDS
  );
}

export function isFiveHourWindow(window?: AccountQuotaWindow | null): boolean {
  return (
    hasWindowDuration(window) &&
    window!.limit_window_seconds! <= FIVE_HOUR_WINDOW_MAX_SECONDS
  );
}

/** Classify quota windows by duration because upstream field order is not stable. */
export function resolveQuotaWindows(quota?: Account["quota"] | null): {
  fiveHour: AccountQuotaWindow | null;
  weekly: AccountQuotaWindow | null;
} {
  const primary = quota?.rate_limit ?? null;
  const secondary = quota?.secondary_rate_limit ?? null;
  const primaryIsWeekly = isWeeklyWindow(primary);
  const primaryIsFiveHour =
    isFiveHourWindow(primary) || !hasWindowDuration(primary);
  const secondaryIsWeekly = isWeeklyWindow(secondary);
  const secondaryIsFiveHour = isFiveHourWindow(secondary);

  return {
    fiveHour: primaryIsWeekly
      ? secondaryIsFiveHour
        ? secondary
        : null
      : primaryIsFiveHour
        ? primary
        : null,
    weekly: primaryIsWeekly ? primary : secondaryIsWeekly ? secondary : null,
  };
}

export function toneForPercentage(value: number | null, remaining: boolean): string {
  if (value == null) return "bg-slate-300 dark:bg-slate-600";
  const severity = remaining ? 100 - value : value;
  if (severity >= 80) return "bg-red-500";
  if (severity >= 50) return "bg-amber-500";
  return "bg-emerald-500";
}
