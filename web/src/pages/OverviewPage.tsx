import { useState } from "preact/hooks";
import type { Account } from "../types";
import type { ServerRuntime } from "../hooks/use-status";
import { useUsageHistory, useUsageSummary } from "../hooks/use-usage-stats";
import { useResetCredits } from "../hooks/use-reset-credits";
import { useT } from "../i18n/context";
import { quotaRemaining, resolveQuotaWindows, toneForPercentage } from "../lib/quota-windows";
import { formatBytes, formatTimestamp, getExpiryCopy, statusLabel } from "./overview/format";
import { Detail, KpiCard, Panel, ResourceMeter } from "./overview/cards";
import { MiniUsageChart } from "./overview/MiniUsageChart";
import { AttentionPanel } from "./overview/AttentionPanel";

interface OverviewPageProps {
  account: Account | null;
  authFile: string;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  lastUpdated: Date | null;
  onReload: () => Promise<boolean>;
  onRefreshHealth: () => Promise<void>;
  runtime: ServerRuntime | null;
  codexCliVersion: string | null;
}

export function OverviewPage(props: OverviewPageProps) {
  const t = useT();
  const quotaWindows = resolveQuotaWindows(props.account?.quota);
  const usage = useUsageSummary();
  const usageHistory = useUsageHistory("hourly", 24);
  const resetCredits = useResetCredits();
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const account = props.account;
  const runtime = props.runtime;
  const expiry = getExpiryCopy(account?.expiresAt, t);
  const fiveHourRemaining = quotaRemaining(quotaWindows.fiveHour);
  const weeklyRemaining = quotaRemaining(quotaWindows.weekly);
  const primaryQuotaRemaining = fiveHourRemaining ?? weeklyRemaining;
  const primaryQuotaLabel = quotaWindows.fiveHour
    ? t("fiveHourLimit")
    : quotaWindows.weekly
      ? t("weeklyLimit")
      : t("quotaOverview");
  const availableResetCredits =
    resetCredits.snapshot?.available_count ??
    account?.quota?.reset_credits_available ??
    null;
  const totalTokens = usage.summary
    ? usage.summary.total_input_tokens +
      usage.summary.total_output_tokens +
      usage.summary.total_image_input_tokens +
      usage.summary.total_image_output_tokens
    : null;
  const memoryUsed = runtime
    ? runtime.memory_total_bytes - runtime.memory_free_bytes
    : null;
  const diskUsed =
    runtime?.disk_total_bytes != null && runtime.disk_free_bytes != null
      ? runtime.disk_total_bytes - runtime.disk_free_bytes
      : null;
  const memoryPercent =
    runtime?.memory_usage_percent ??
    (runtime && runtime.memory_total_bytes > 0
      ? (memoryUsed! / runtime.memory_total_bytes) * 100
      : null);
  const diskPercent =
    runtime?.disk_usage_percent ??
    (runtime?.disk_total_bytes && diskUsed != null
      ? (diskUsed / runtime.disk_total_bytes) * 100
      : null);
  const cpuPercent = runtime?.cpu_usage_percent ?? null;
  const hostHealthy =
    (cpuPercent == null || cpuPercent < 80) &&
    (memoryPercent == null || memoryPercent < 85) &&
    (diskPercent == null || diskPercent < 85);
  const accountHealthy = account?.status === "active";

  const refreshAll = async () => {
    setRefreshingAll(true);
    try {
      await Promise.all([
        props.onReload(),
        props.onRefreshHealth(),
        usage.reload(),
        usageHistory.reload(),
        resetCredits.reload(),
      ]);
    } finally {
      setRefreshingAll(false);
    }
  };

  return (
    <div class="flex flex-col gap-5">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 class="text-2xl font-bold tracking-tight text-slate-950 dark:text-text-main">
            {t("overview")}
          </h1>
          <p class="mt-1 text-sm text-slate-500 dark:text-text-dim">
            {t("overviewSubtitle")}
          </p>
        </div>
        <div class="flex items-center gap-3">
          <span
            class={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${accountHealthy && hostHealthy ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300" : "bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300"}`}
          >
            <span
              class={`size-1.5 rounded-full ${accountHealthy && hostHealthy ? "bg-emerald-500" : "bg-amber-500"}`}
            />
            {accountHealthy && hostHealthy
              ? t("overviewServiceHealthy")
              : t("overviewServiceAttention")}
          </span>
          {props.lastUpdated && (
            <span class="hidden text-[11px] text-slate-400 dark:text-text-dim sm:inline">
              {t("lastUpdated")}: {props.lastUpdated.toLocaleTimeString()}
            </span>
          )}
          <button
            type="button"
            disabled={refreshingAll || props.refreshing}
            onClick={() => {
              void refreshAll();
            }}
            class="inline-flex h-9 items-center gap-2 rounded-lg bg-primary-action px-3.5 text-xs font-semibold text-white transition-colors hover:bg-primary-action-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            <svg
              viewBox="0 0 24 24"
              class={`size-4 ${refreshingAll || props.refreshing ? "animate-spin" : ""}`}
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M20 11a8.1 8.1 0 0 0-15.5-2M4 4v5h5M4 13a8.1 8.1 0 0 0 15.5 2M20 20v-5h-5" />
            </svg>
            {refreshingAll || props.refreshing
              ? t("reloadingAuth")
              : t("refreshOverview")}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label={quotaWindows.fiveHour ? t("fiveHourLimit") : t("resetCredits")}
          value={
            quotaWindows.fiveHour
              ? fiveHourRemaining == null
                ? "—"
                : `${Math.round(fiveHourRemaining)}%`
              : availableResetCredits == null
                ? "—"
                : String(availableResetCredits)
          }
          tone={
            fiveHourRemaining != null && fiveHourRemaining < 50
              ? "warning"
              : "success"
          }
          progress={quotaWindows.fiveHour ? fiveHourRemaining : null}
          hint={
            quotaWindows.fiveHour?.reset_at
              ? `${t("resetsAt")}: ${formatTimestamp(quotaWindows.fiveHour.reset_at)}`
              : quotaWindows.fiveHour
                ? t("quotaUnavailable")
                : `${t("resetCardExpiry")}: ${formatTimestamp(resetCredits.snapshot?.next_expires_at)}`
          }
        />
        <KpiCard
          label={t("weeklyLimit")}
          value={
            weeklyRemaining == null ? "—" : `${Math.round(weeklyRemaining)}%`
          }
          tone={
            weeklyRemaining != null && weeklyRemaining <= 65
              ? "warning"
              : "success"
          }
          progress={weeklyRemaining}
          hint={
            quotaWindows.weekly?.reset_at
              ? `${t("resetsAt")}: ${formatTimestamp(quotaWindows.weekly.reset_at)}`
              : t("quotaUnavailable")
          }
        />
        <KpiCard
          label={t("overviewRecentRequests")}
          value={
            usageHistory.loading
              ? "…"
              : new Intl.NumberFormat().format(
                  usageHistory.dataPoints.reduce(
                    (sum, point) => sum + point.request_count,
                    0,
                  ),
                )
          }
          tone="info"
          trend={
            usageHistory.dataPoints.length > 1
              ? t("overviewLast24Hours")
              : undefined
          }
          hint={t("overviewRecentRequestsHint")}
        />
        <KpiCard
          label={t("overviewHostHealth")}
          value={
            accountHealthy && hostHealthy
              ? t("overviewHealthy")
              : t("overviewAttention")
          }
          tone={accountHealthy && hostHealthy ? "success" : "warning"}
          hint={
            runtime
              ? `${t("cpuUsage")} ${cpuPercent == null ? "—" : `${Math.round(cpuPercent)}%`} · ${t("memoryUsage")} ${memoryPercent == null ? "—" : `${Math.round(memoryPercent)}%`}`
              : t("overviewHostUnavailable")
          }
        />
      </div>

      <div class="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          title={t("overviewAccountQuotaTitle")}
          description={t("overviewAccountQuotaDescription")}
          class="xl:col-span-7"
        >
          {props.loading ? (
            <div class="space-y-3 animate-pulse">
              <div class="h-16 rounded-lg bg-slate-100 dark:bg-bg-dark" />
              <div class="grid grid-cols-3 gap-3">
                <div class="h-20 rounded-lg bg-slate-100 dark:bg-bg-dark" />
                <div class="h-20 rounded-lg bg-slate-100 dark:bg-bg-dark" />
                <div class="h-20 rounded-lg bg-slate-100 dark:bg-bg-dark" />
              </div>
            </div>
          ) : !account ? (
            <div class="rounded-lg bg-amber-50 p-4 text-sm text-amber-900 dark:bg-warning-container dark:text-warning">
              <p class="font-semibold">{t("noCliAccount")}</p>
              <p class="mt-1 text-xs leading-5">{t("runCodexLogin")}</p>
              {props.error && (
                <p class="mt-2 break-all font-mono text-[11px]">
                  {props.error}
                </p>
              )}
            </div>
          ) : (
            <>
              <div class="flex items-center justify-between gap-3 rounded-lg border border-emerald-100 bg-emerald-50/70 px-4 py-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <div class="flex min-w-0 items-center gap-3">
                  <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-sm font-bold text-white">
                    {(account.email ?? account.accountId ?? "?")
                      .slice(0, 1)
                      .toUpperCase()}
                  </span>
                  <div class="min-w-0">
                    <p class="truncate text-sm font-bold text-slate-900 dark:text-text-main">
                      {account.email ?? account.accountId ?? "—"}
                    </p>
                    <p class="mt-0.5 text-xs text-slate-500 dark:text-text-dim">
                      {account.planType ?? account.quota?.plan_type ?? "—"} ·{" "}
                      {props.codexCliVersion ?? "—"}
                    </p>
                  </div>
                </div>
                <span
                  class={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${account.status === "active" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300" : "bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300"}`}
                >
                  {statusLabel(account.status, t)}
                </span>
              </div>
              <dl class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Detail
                  label={t("authenticationExpiry")}
                  value={
                    expiry.days == null
                      ? "—"
                      : expiry.days < 0
                        ? t("expired")
                        : t("daysRemaining", { count: expiry.days })
                  }
                  hint={expiry.hint}
                />
                <Detail
                  label={t("resetCredits")}
                  value={
                    availableResetCredits == null
                      ? "—"
                      : String(availableResetCredits)
                  }
                  hint={`${t("resetCardExpiry")}: ${formatTimestamp(resetCredits.snapshot?.next_expires_at)}`}
                />
                <Detail
                  label={t("usageTrackedSince")}
                  value={
                    usage.summary?.tracking_started_at
                      ? formatTimestamp(usage.summary.tracking_started_at)
                      : "—"
                  }
                />
              </dl>
              <div class="mt-5 border-t border-slate-100 pt-5 dark:border-border-dark">
                <div class="mb-3 flex items-end justify-between gap-2">
                  <div>
                    <h3 class="text-xs font-bold text-slate-800 dark:text-text-main">
                      {t("overviewQuotaTrend")}
                    </h3>
                    <p class="mt-1 text-[11px] text-slate-400 dark:text-text-dim">
                      {t("localTrackingDisclaimer")}
                    </p>
                  </div>
                  <span class="text-[11px] text-slate-400 dark:text-text-dim">
                    {primaryQuotaRemaining == null
                      ? "—"
                      : `${Math.round(primaryQuotaRemaining)}%`}
                  </span>
                </div>
                <div class="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-bg-dark">
                  <div
                    class={`h-full rounded-full ${toneForPercentage(primaryQuotaRemaining, true)}`}
                    style={{ width: `${primaryQuotaRemaining ?? 0}%` }}
                  />
                </div>
                <div class="mt-2 flex justify-between text-[11px] text-slate-400 dark:text-text-dim">
                  <span>{primaryQuotaLabel}</span>
                  <span>
                    {(quotaWindows.fiveHour ?? quotaWindows.weekly)?.reset_at
                      ? `${t("resetsAt")}: ${formatTimestamp((quotaWindows.fiveHour ?? quotaWindows.weekly)?.reset_at)}`
                      : t("quotaUnavailable")}
                  </span>
                </div>
              </div>
            </>
          )}
        </Panel>

        <Panel
          title={t("overviewUsageTitle")}
          description={t("overviewUsageDescription")}
          class="xl:col-span-5"
        >
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-2">
            <Detail
              label={t("totalRequests")}
              value={
                usage.loading
                  ? "…"
                  : new Intl.NumberFormat().format(
                      usage.summary?.total_request_count ?? 0,
                    )
              }
            />
            <Detail
              label={t("tokensUsed")}
              value={
                usage.loading
                  ? "…"
                  : new Intl.NumberFormat().format(totalTokens ?? 0)
              }
            />
            <Detail
              label={t("estimatedApiCost")}
              value={
                usage.loading
                  ? "…"
                  : `$${(usage.summary?.total_estimated_cost_usd ?? 0).toFixed(2)}`
              }
              hint={t("estimatedApiCostHint")}
            />
            <Detail
              label={t("overviewActiveAccounts")}
              value={
                usage.loading
                  ? "…"
                  : `${usage.summary?.active_accounts ?? 0} / ${usage.summary?.total_accounts ?? 0}`
              }
            />
          </div>
          <div class="mt-5 border-t border-slate-100 pt-4 dark:border-border-dark">
            <MiniUsageChart
              data={usageHistory.dataPoints}
              loading={usageHistory.loading}
            />
          </div>
        </Panel>

        <Panel
          title={t("hostPerformance")}
          description={t("hostDescription")}
          class="xl:col-span-7"
        >
          <div class="space-y-5">
            <ResourceMeter
              label={t("cpuUsage")}
              value={cpuPercent}
              detail={
                runtime
                  ? `${runtime.cpu_count} CPU · load ${runtime.load_average[0]?.toFixed(2) ?? "—"}`
                  : "—"
              }
            />
            <ResourceMeter
              label={t("memoryUsage")}
              value={memoryPercent}
              detail={
                runtime
                  ? `${formatBytes(memoryUsed)} / ${formatBytes(runtime.memory_total_bytes)}`
                  : "—"
              }
            />
            <ResourceMeter
              label={t("storageUsage")}
              value={diskPercent}
              detail={
                runtime
                  ? `${formatBytes(diskUsed)} / ${formatBytes(runtime.disk_total_bytes)}`
                  : "—"
              }
            />
          </div>
          <div class="mt-5 border-t border-slate-100 pt-4 text-[11px] text-slate-400 dark:border-border-dark dark:text-text-dim">
            <span class="font-mono">
              {runtime?.public_ip ?? runtime?.server_ip ?? "—"}
            </span>{" "}
            · {runtime?.os_type ?? runtime?.platform ?? "—"}{" "}
            {runtime?.os_version ?? ""} ·{" "}
            <span class="font-mono">{runtime?.node_version ?? "—"}</span>
          </div>
        </Panel>

        <AttentionPanel
          weeklyRemaining={weeklyRemaining}
          expiry={expiry}
          memoryPercent={memoryPercent}
          diskPercent={diskPercent}
          cpuPercent={cpuPercent}
          t={t}
        />
      </div>

      <section class="rounded-xl border border-slate-200/80 bg-white dark:border-border-dark dark:bg-card-dark">
        <button
          type="button"
          onClick={() => setDetailsOpen((open) => !open)}
          aria-expanded={detailsOpen}
          class="flex w-full items-center gap-3 px-5 py-4 text-left md:px-6"
        >
          <svg
            class={`size-4 text-slate-400 transition-transform ${detailsOpen ? "rotate-180" : ""}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
          <span class="text-sm font-bold text-slate-800 dark:text-text-main">
            {t("overviewConnectionDetails")}
          </span>
          <span class="text-xs text-slate-400 dark:text-text-dim">
            {t("overviewConnectionDetailsHint")}
          </span>
          <span class="ml-auto text-xs font-semibold text-primary">
            {detailsOpen ? t("collapse") : t("expandAll")} ›
          </span>
        </button>
        {detailsOpen && (
          <dl class="grid grid-cols-1 gap-3 border-t border-slate-100 p-5 dark:border-border-dark md:grid-cols-2 md:p-6">
            <Detail
              label={t("authFile")}
              value={props.authFile || "~/.codex/auth.json"}
              mono
            />
            <Detail
              label={t("serverName")}
              value={runtime?.server_name ?? "—"}
            />
            <Detail
              label={t("operatingSystem")}
              value={
                [
                  runtime?.os_type ?? runtime?.platform,
                  runtime?.os_version,
                  runtime?.arch,
                ]
                  .filter(Boolean)
                  .join(" · ") || "—"
              }
            />
            <Detail
              label={t("processCount")}
              value={
                runtime?.process_count == null
                  ? "—"
                  : String(runtime.process_count)
              }
            />
          </dl>
        )}
      </section>
    </div>
  );
}
