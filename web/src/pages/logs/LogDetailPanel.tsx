import { useCallback, useState } from "preact/hooks";
import { useT } from "../../i18n/context";
import type { useLogs } from "../../hooks/use-logs";
import { clipboardCopy } from "../../lib/clipboard";
import { formatCost, formatDuration, formatSpeed } from "../../lib/log-format";

type LogsState = ReturnType<typeof useLogs>;

/** Side panel with formatted / raw views of the selected log record. */
export function LogDetailPanel({ logs }: { logs: LogsState }) {
  const t = useT();
  const [detailTab, setDetailTab] = useState<"formatted" | "raw">("formatted");
  const [copied, setCopied] = useState(false);

  const copyDetailsJson = useCallback(async () => {
    if (!logs.selected) return;
    try {
      await clipboardCopy(JSON.stringify(logs.selected, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* ignore */ }
  }, [logs.selected]);

  if (!logs.selected) return null;

  return (
    <div class="w-full lg:w-[460px] shrink-0">
      <div class="border border-slate-200 dark:border-border-dark rounded-lg bg-white dark:bg-bg-dark shadow-sm h-full flex flex-col">
        <div class="px-3 py-2.5 border-b border-slate-200 dark:border-border-dark flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span class="text-xs font-semibold text-slate-800 dark:text-white">
              {t("logsDetails")}
            </span>
            <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-border-dark text-slate-600 dark:text-text-dim font-mono">
              {logs.selected.requestId?.slice(0, 8)}
            </span>
          </div>

          <div class="flex items-center gap-2">
            <div class="flex bg-slate-100 dark:bg-border-dark p-0.5 rounded-md">
              <button
                class={`px-2 py-0.5 text-[11px] rounded font-medium transition-colors ${
                  detailTab === "formatted"
                    ? "bg-white dark:bg-bg-dark text-primary shadow-sm"
                    : "text-slate-500 dark:text-text-dim hover:text-slate-900 dark:hover:text-text-main"
                }`}
                onClick={() => setDetailTab("formatted")}
              >
                {t("logsTabFormatted")}
              </button>
              <button
                class={`px-2 py-0.5 text-[11px] rounded font-medium transition-colors ${
                  detailTab === "raw"
                    ? "bg-white dark:bg-bg-dark text-primary shadow-sm"
                    : "text-slate-500 dark:text-text-dim hover:text-slate-900 dark:hover:text-text-main"
                }`}
                onClick={() => setDetailTab("raw")}
              >
                {t("logsTabRaw")}
              </button>
            </div>

            <button
              class={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                copied
                  ? "bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300 border border-green-200 dark:border-green-800"
                  : "bg-slate-100 dark:bg-border-dark text-slate-600 dark:text-text-dim hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
              onClick={copyDetailsJson}
            >
              {copied ? t("logsCopied") : t("logsCopyJson")}
            </button>

            <button
              class="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-border-dark transition-colors ml-1"
              onClick={() => void logs.selectLog(null)}
              title="Close"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <div class="p-3 text-xs flex-1 max-h-[580px] overflow-y-auto">
          {detailTab === "formatted" ? (
            <div class="flex flex-col gap-3.5">
              {/* KPI 4-Card Grid */}
              <div class="grid grid-cols-2 gap-2">
                <div class="p-2.5 rounded-lg bg-slate-50 dark:bg-card-dark border border-slate-200/60 dark:border-border-dark">
                  <div class="text-[10px] text-slate-400 dark:text-text-dim font-medium">{t("logsTtft")}</div>
                  <div class="text-base font-semibold font-mono text-slate-800 dark:text-white mt-0.5">
                    {formatDuration(logs.selected.ttftMs)}
                  </div>
                </div>

                <div class="p-2.5 rounded-lg bg-slate-50 dark:bg-card-dark border border-slate-200/60 dark:border-border-dark">
                  <div class="text-[10px] text-slate-400 dark:text-text-dim font-medium">{t("logsSpeed")}</div>
                  <div class="text-base font-semibold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {formatSpeed(logs.selected.tokensPerSecond)}
                  </div>
                </div>

                <div class="p-2.5 rounded-lg bg-slate-50 dark:bg-card-dark border border-slate-200/60 dark:border-border-dark">
                  <div class="text-[10px] text-slate-400 dark:text-text-dim font-medium">{t("logsCost")}</div>
                  <div class="text-base font-semibold font-mono text-amber-600 dark:text-amber-400 mt-0.5">
                    {formatCost(logs.selected.costUsd)}
                  </div>
                </div>

                <div class="p-2.5 rounded-lg bg-slate-50 dark:bg-card-dark border border-slate-200/60 dark:border-border-dark">
                  <div class="text-[10px] text-slate-400 dark:text-text-dim font-medium">{t("logsLatency")}</div>
                  <div class="text-base font-semibold font-mono text-slate-800 dark:text-white mt-0.5">
                    {logs.selected.latencyMs != null ? `${logs.selected.latencyMs}ms` : "-"}
                  </div>
                </div>
              </div>

              {/* Token Breakdown Card */}
              {logs.selected.usage && (
                <div class="p-3 rounded-lg border border-slate-200 dark:border-border-dark bg-slate-50/50 dark:bg-card-dark flex flex-col gap-2">
                  <div class="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    {t("logsTokensDetail")}
                  </div>
                  <div class="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span class="text-slate-400 dark:text-text-dim">{t("logsPromptTokens")}:</span>{" "}
                      <span class="font-mono font-medium">{logs.selected.usage.input_tokens ?? 0}</span>
                    </div>
                    <div>
                      <span class="text-slate-400 dark:text-text-dim">{t("logsCompletionTokens")}:</span>{" "}
                      <span class="font-mono font-medium">{logs.selected.usage.output_tokens ?? 0}</span>
                    </div>
                    {logs.selected.usage.cached_tokens != null && logs.selected.usage.cached_tokens > 0 && (
                      <div class="col-span-2">
                        <span class="text-slate-400 dark:text-text-dim">{t("logsCachedTokens")}:</span>{" "}
                        <span class="font-mono font-medium text-primary">
                          {logs.selected.usage.cached_tokens}
                          {logs.selected.usage.input_tokens > 0 && (
                            <span class="text-xs text-slate-400 dark:text-text-dim ml-1">
                              ({((logs.selected.usage.cached_tokens / logs.selected.usage.input_tokens) * 100).toFixed(1)}%)
                            </span>
                          )}
                        </span>
                      </div>
                    )}
                    {logs.selected.usage.reasoning_tokens != null && logs.selected.usage.reasoning_tokens > 0 && (
                      <div class="col-span-2">
                        <span class="text-slate-400 dark:text-text-dim">{t("logsReasoningTokens")}:</span>{" "}
                        <span class="font-mono font-medium text-indigo-600 dark:text-indigo-400">
                          {logs.selected.usage.reasoning_tokens}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Metadata List */}
              <div class="p-3 rounded-lg border border-slate-200 dark:border-border-dark bg-white dark:bg-bg-dark flex flex-col gap-1.5 text-[11px]">
                <div class="text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {t("logsMetadata")}
                </div>
                <div class="flex justify-between py-0.5 border-b border-slate-100 dark:border-border-dark">
                  <span class="text-slate-400 dark:text-text-dim">{t("logsRequestId")}</span>
                  <span class="font-mono text-slate-700 dark:text-slate-200 select-all">{logs.selected.requestId}</span>
                </div>
                {logs.selected.model && (
                  <div class="flex justify-between py-0.5 border-b border-slate-100 dark:border-border-dark">
                    <span class="text-slate-400 dark:text-text-dim">{t("logsModel")}</span>
                    <span class="font-medium text-slate-700 dark:text-slate-200">{logs.selected.model}</span>
                  </div>
                )}
                {logs.selected.provider && (
                  <div class="flex justify-between py-0.5 border-b border-slate-100 dark:border-border-dark">
                    <span class="text-slate-400 dark:text-text-dim">{t("logsProvider")}</span>
                    <span class="text-slate-700 dark:text-slate-200">{logs.selected.provider}</span>
                  </div>
                )}
                {logs.selected.account && (
                  <div class="flex justify-between py-0.5 border-b border-slate-100 dark:border-border-dark">
                    <span class="text-slate-400 dark:text-text-dim">{t("logsAccount")}</span>
                    <span class="text-slate-700 dark:text-slate-200">
                      {logs.selected.account}
                    </span>
                  </div>
                )}
                <div class="flex justify-between py-0.5 border-b border-slate-100 dark:border-border-dark">
                  <span class="text-slate-400 dark:text-text-dim">{t("logsPath")}</span>
                  <span class="font-mono text-slate-700 dark:text-slate-200">{logs.selected.method} {logs.selected.path}</span>
                </div>
                {logs.selected.stream !== undefined && (
                  <div class="flex justify-between py-0.5">
                    <span class="text-slate-400 dark:text-text-dim">{t("logsStreaming")}</span>
                    <span class="text-slate-700 dark:text-slate-200">
                      {logs.selected.stream ? t("logsStreaming") : t("logsNonStreaming")}
                    </span>
                  </div>
                )}
              </div>

              {/* Request Payload View */}
              {logs.selected.request !== undefined && (
                <div class="rounded-lg border border-slate-200 dark:border-border-dark overflow-hidden">
                  <div class="px-3 py-1.5 bg-slate-50 dark:bg-border-dark/50 text-[11px] font-semibold text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-border-dark flex justify-between items-center">
                    <span>{t("logsRequestPayload")}</span>
                  </div>
                  <pre class="p-3 bg-slate-900 dark:bg-[#0b1220] text-slate-100 text-[11px] font-mono whitespace-pre-wrap overflow-x-auto max-h-48">
                    {JSON.stringify(logs.selected.request, null, 2)}
                  </pre>
                </div>
              )}

              {/* Response Payload / Error View */}
              {(logs.selected.response !== undefined || logs.selected.error) && (
                <div class="rounded-lg border border-slate-200 dark:border-border-dark overflow-hidden">
                  <div class="px-3 py-1.5 bg-slate-50 dark:bg-border-dark/50 text-[11px] font-semibold text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-border-dark">
                    <span>{t("logsResponsePayload")}</span>
                  </div>
                  <pre class="p-3 bg-slate-900 dark:bg-[#0b1220] text-slate-100 text-[11px] font-mono whitespace-pre-wrap overflow-x-auto max-h-48">
                    {logs.selected.error
                      ? logs.selected.error
                      : JSON.stringify(logs.selected.response, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          ) : (
            <pre class="bg-slate-900 dark:bg-[#0b1220] text-slate-100 p-3 rounded-lg text-[11px] font-mono whitespace-pre-wrap overflow-auto max-h-[520px]">
              {JSON.stringify(logs.selected, null, 2)}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
