/** Overview-specific display helpers (timestamps, bytes, status and credential-expiry copy). */

import { useT } from "../../i18n/context";

export function formatTimestamp(value?: string | number | null): string {
  if (value == null) return "—";
  const date =
    typeof value === "number" ? new Date(value * 1000) : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "—";
}

export function formatBytes(value?: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function statusLabel(status: string, t: ReturnType<typeof useT>): string {
  const labels: Record<string, string> = {
    active: t("active"),
    expired: t("expired"),
    quota_exhausted: t("quotaExhausted"),
    refreshing: t("refreshing"),
    disabled: t("disabled"),
    banned: t("banned"),
  };
  return labels[status] ?? status;
}

export function getExpiryCopy(
  expiresAt: string | null | undefined,
  t: ReturnType<typeof useT>,
): { value: string; hint: string; days: number | null } {
  if (!expiresAt)
    return { value: "—", hint: t("credentialExpiryHint"), days: null };
  const expires = new Date(expiresAt);
  if (!Number.isFinite(expires.getTime()))
    return { value: "—", hint: t("credentialExpiryHint"), days: null };
  const days = Math.ceil((expires.getTime() - Date.now()) / 86_400_000);
  const hint =
    days > 0
      ? t("daysRemaining", { count: days })
      : days === 0
        ? t("expiresToday")
        : t("expiredDaysAgo", { count: Math.abs(days) });
  return {
    value: expires.toLocaleString(),
    hint: `${hint} · ${t("credentialExpiryHint")}`,
    days,
  };
}
