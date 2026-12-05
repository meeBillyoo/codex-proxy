import { useMemo } from "preact/hooks";
import { useT } from "../i18n/context";
import { useLogs } from "../hooks/use-logs";
import { useSettings } from "../hooks/use-settings";
import { useGeneralSettings } from "../hooks/use-general-settings";
import { computeLogStats } from "../lib/log-format";
import { LogStatsBanner } from "./logs/LogStatsBanner";
import { LogTable } from "./logs/LogTable";
import { LogDetailPanel } from "./logs/LogDetailPanel";

export function LogsPage({ embedded = false }: { embedded?: boolean }) {
  const t = useT();
  const logs = useLogs();
  const settings = useSettings();
  const gs = useGeneralSettings(settings.apiKey);
  const logsLlmOnly = gs.data?.logs_llm_only ?? true;

  const toggleLogsMode = async () => {
    await gs.save({ logs_llm_only: !logsLlmOnly });
  };

  const list = useMemo(() => {
    return logs.records.map((r) => ({
      ...r,
      time: new Date(r.ts).toLocaleTimeString(),
    }));
  }, [logs.records]);

  // Compute observability aggregate stats from current page/records
  const stats = useMemo(() => computeLogStats(logs.records, logs.direction), [logs.records, logs.direction]);

  const pageStart = logs.total === 0 ? 0 : logs.page * logs.pageSize + 1;
  const pageEnd = logs.total === 0 ? 0 : Math.min(logs.total, (logs.page + 1) * logs.pageSize);
  const pageInfo = `${pageStart}-${pageEnd}`;

  return (
    <div class={`flex flex-col gap-4 ${embedded ? "" : "p-6"}`}>
      {/* Top Filter & Control Bar */}
      <div class="flex items-center gap-3 flex-wrap">
        <button
          class={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
            logs.state?.enabled
              ? "bg-primary-container text-primary"
              : "bg-slate-200 dark:bg-border-dark text-slate-600 dark:text-text-dim"
          }`}
          onClick={() => logs.setLogState({ enabled: !logs.state?.enabled })}
        >
          {logs.state?.enabled ? t("logsEnabled") : t("logsDisabled")}
        </button>

        <button
          class={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
            !logs.state?.enabled
              ? "bg-slate-100 dark:bg-border-dark/60 text-slate-400 dark:text-text-dim cursor-not-allowed"
              : logs.state?.paused
                ? "bg-warning-container text-warning"
                : "bg-slate-200 dark:bg-border-dark text-slate-600 dark:text-text-dim"
          }`}
          onClick={() => logs.state?.enabled && logs.setLogState({ paused: !logs.state?.paused })}
          disabled={!logs.state?.enabled}
        >
          {logs.state?.paused ? t("logsPaused") : t("logsRunning")}
        </button>

        <div class="flex items-center gap-1.5 bg-slate-100 dark:bg-border-dark p-0.5 rounded-lg">
          {(["all", "ingress", "egress"] as const).map((dir) => (
            <button
              key={dir}
              class={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                logs.direction === dir
                  ? "bg-primary-action text-white shadow-sm"
                  : "text-slate-600 dark:text-text-dim hover:text-slate-900 dark:hover:text-text-main"
              }`}
              onClick={() => logs.setDirection(dir)}
            >
              {t(`logsFilter.${dir}`)}
            </button>
          ))}
        </div>

        <button
          class="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-200 dark:bg-border-dark text-slate-700 dark:text-text-dim hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors"
          onClick={toggleLogsMode}
          disabled={gs.saving}
        >
          {logsLlmOnly ? t("logsModeLlmOnlyToggle") : t("logsModeAllToggle")}
        </button>

        <input
          class="px-3 py-1.5 rounded-lg text-xs bg-white dark:bg-bg-dark text-slate-700 dark:text-text-main placeholder:text-slate-400 dark:placeholder:text-text-dim border border-slate-200 dark:border-border-dark focus:outline-none focus:ring-1 focus:ring-primary w-48"
          value={logs.search}
          onInput={(e) => logs.setSearch((e.target as HTMLInputElement).value)}
          placeholder={t("logsSearch")}
        />

        <button
          class="px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200/60 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition-colors"
          onClick={() => void logs.clearLogs()}
          title={t("logsClear")}
        >
          {t("logsClear")}
        </button>

        <div class="text-xs text-slate-500 dark:text-text-dim font-medium ml-auto">
          {t("logsCount", { count: logs.total })}
        </div>
      </div>

      <LogStatsBanner stats={stats} />

      {/* Main Content Area: Table + Details Drawer */}
      <div class="flex flex-col lg:flex-row gap-4 min-w-0">
        <LogTable logs={logs} list={list} pageInfo={pageInfo} />

        <LogDetailPanel logs={logs} />
      </div>
    </div>
  );
}
