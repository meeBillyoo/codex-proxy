/** "Needs attention" panel: surfaces account, quota and host problems. */

import { useT } from "../../i18n/context";
import { getExpiryCopy } from "./format";
import { Panel } from "./cards";

export function AttentionPanel({
  weeklyRemaining,
  expiry,
  memoryPercent,
  diskPercent,
  cpuPercent,
  t,
}: {
  weeklyRemaining: number | null;
  expiry: ReturnType<typeof getExpiryCopy>;
  memoryPercent: number | null;
  diskPercent: number | null;
  cpuPercent: number | null;
  t: ReturnType<typeof useT>;
}) {
  const items: Array<{
    tone: "warning" | "info";
    title: string;
    detail: string;
  }> = [];
  if (weeklyRemaining != null && weeklyRemaining <= 65)
    items.push({
      tone: "warning",
      title: t("overviewWeeklyAttention", {
        percent: Math.round(weeklyRemaining),
      }),
      detail: t("overviewWeeklyAttentionHint"),
    });
  if (expiry.days != null && expiry.days <= 30)
    items.push({
      tone: "info",
      title:
        expiry.days < 0
          ? t("overviewCredentialExpired")
          : t("overviewCredentialAttention", { days: expiry.days }),
      detail: t("overviewCredentialAttentionHint"),
    });
  if (
    (cpuPercent ?? 0) >= 80 ||
    (memoryPercent ?? 0) >= 85 ||
    (diskPercent ?? 0) >= 85
  )
    items.push({
      tone: "warning",
      title: t("overviewHostAttention"),
      detail: t("overviewHostAttentionHint"),
    });
  return (
    <Panel
      title={t("overviewAttentionTitle")}
      description={t("overviewAttentionDescription")}
      class="h-full xl:col-span-5"
    >
      {items.length === 0 ? (
        <div class="flex min-h-[164px] flex-col items-center justify-center rounded-lg border border-dashed border-emerald-200 bg-emerald-50/60 p-5 text-center dark:border-emerald-900/70 dark:bg-emerald-950/20">
          <span class="flex size-9 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
            ✓
          </span>
          <p class="mt-3 text-sm font-semibold text-slate-800 dark:text-text-main">
            {t("overviewAllHealthy")}
          </p>
          <p class="mt-1 text-xs text-slate-500 dark:text-text-dim">
            {t("overviewAllHealthyHint")}
          </p>
        </div>
      ) : (
        <div class="space-y-3">
          {items.map((item) => (
            <div
              key={item.title}
              class={`rounded-lg border p-3 ${item.tone === "warning" ? "border-amber-300/70 bg-amber-50 dark:border-amber-900/70 dark:bg-amber-950/20" : "border-sky-300/70 bg-sky-50 dark:border-sky-900/70 dark:bg-sky-950/20"}`}
            >
              <div class="flex items-start gap-2">
                <span
                  class={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${item.tone === "warning" ? "bg-amber-500 text-white" : "bg-sky-500 text-white"}`}
                >
                  {item.tone === "warning" ? "!" : "i"}
                </span>
                <div>
                  <p class="text-xs font-semibold text-slate-800 dark:text-text-main">
                    {item.title}
                  </p>
                  <p class="mt-1 text-[11px] leading-4 text-slate-500 dark:text-text-dim">
                    {item.detail}
                  </p>
                </div>
              </div>
            </div>
          ))}
          <a
            href="#/logs"
            class="inline-flex pt-1 text-xs font-semibold text-primary hover:underline"
          >
            {t("overviewViewEvents")} ›
          </a>
        </div>
      )}
    </Panel>
  );
}
