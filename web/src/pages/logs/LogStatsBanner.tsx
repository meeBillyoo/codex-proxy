import { useT } from "../../i18n/context";
import { formatDuration, formatSpeed, formatTokens, type LogStats } from "../../lib/log-format";

/** Six KPI tiles summarising the currently loaded log records. */
export function LogStatsBanner({ stats }: { stats: LogStats }) {
  const t = useT();
  return (
    <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
      <div class="p-3 bg-white dark:bg-bg-dark border border-slate-200 dark:border-border-dark rounded-lg shadow-sm">
        <div class="text-[11px] text-slate-500 dark:text-text-dim font-medium">{t("logsAvgTtft")}</div>
        <div class="text-lg font-semibold text-slate-800 dark:text-white mt-1">
          {formatDuration(stats.avgTtft)}
        </div>
      </div>

      <div class="p-3 bg-white dark:bg-bg-dark border border-slate-200 dark:border-border-dark rounded-lg shadow-sm">
        <div class="text-[11px] text-slate-500 dark:text-text-dim font-medium">{t("logsAvgSpeed")}</div>
        <div class="text-lg font-semibold text-emerald-600 dark:text-emerald-400 mt-1">
          {formatSpeed(stats.avgSpeed)}
        </div>
      </div>

      <div class="p-3 bg-white dark:bg-bg-dark border border-slate-200 dark:border-border-dark rounded-lg shadow-sm">
        <div class="text-[11px] text-slate-500 dark:text-text-dim font-medium">{t("logsAvgLatency")}</div>
        <div class="text-lg font-semibold text-slate-800 dark:text-white mt-1">
          {formatDuration(stats.avgLatency)}
        </div>
      </div>

      <div class="p-3 bg-white dark:bg-bg-dark border border-slate-200 dark:border-border-dark rounded-lg shadow-sm">
        <div class="text-[11px] text-slate-500 dark:text-text-dim font-medium">{t("logsTotalCost")}</div>
        <div class="text-lg font-semibold text-amber-600 dark:text-amber-400 mt-1">
          {stats.totalCost > 0 ? `$${stats.totalCost.toFixed(4)}` : "$0.00"}
        </div>
      </div>

      <div class="p-3 bg-white dark:bg-bg-dark border border-slate-200 dark:border-border-dark rounded-lg shadow-sm">
        <div class="text-[11px] text-slate-500 dark:text-text-dim font-medium">{t("logsTokens")}</div>
        <div class="text-lg font-semibold text-slate-800 dark:text-white mt-1">
          {formatTokens(stats.totalInputTokens + stats.totalOutputTokens)}
        </div>
        <div class="text-[10px] text-slate-400 dark:text-text-dim">
          {formatTokens(stats.totalInputTokens)} in / {formatTokens(stats.totalOutputTokens)} out
        </div>
      </div>

      <div class="p-3 bg-white dark:bg-bg-dark border border-slate-200 dark:border-border-dark rounded-lg shadow-sm">
        <div class="text-[11px] text-slate-500 dark:text-text-dim font-medium">{t("logsSuccessRate")}</div>
        <div class={`text-lg font-semibold mt-1 ${stats.successRate >= 95 ? "text-green-600 dark:text-green-400" : "text-amber-500 dark:text-amber-400"}`}>
          {stats.successRate}%
        </div>
      </div>
    </div>
  );
}
