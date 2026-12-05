/** Compact token-usage sparkline chart for the Overview page. */

import { useMemo } from "preact/hooks";
import { type UsageDataPoint } from "../../hooks/use-usage-stats";
import { useT } from "../../i18n/context";

export function MiniUsageChart({
  data,
  loading,
}: {
  data: UsageDataPoint[];
  loading: boolean;
}) {
  const t = useT();
  const points = useMemo(() => {
    if (data.length === 0) return null;
    const width = 520;
    const height = 150;
    const inset = 8;
    const max = Math.max(...data.map((item) => item.request_count), 1);
    const toX = (index: number) =>
      inset + (index / Math.max(data.length - 1, 1)) * (width - inset * 2);
    const toY = (value: number) =>
      height - inset - (value / max) * (height - inset * 2);
    const path = data
      .map(
        (item, index) =>
          `${index === 0 ? "M" : "L"} ${toX(index).toFixed(1)} ${toY(item.request_count).toFixed(1)}`,
      )
      .join(" ");
    return { width, height, path, max };
  }, [data]);

  if (loading)
    return (
      <div class="flex h-[150px] items-center justify-center text-xs text-slate-400 dark:text-text-dim">
        {t("overviewUsageLoading")}
      </div>
    );
  if (!points)
    return (
      <div class="flex h-[150px] items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-400 dark:border-border-dark dark:text-text-dim">
        {t("overviewUsageEmpty")}
      </div>
    );
  return (
    <div>
      <div class="mb-2 flex items-center justify-between text-[11px] text-slate-400 dark:text-text-dim">
        <span>{t("overviewUsageRequestsPerHour")}</span>
        <span>
          {t("overviewUsageMax", {
            count: new Intl.NumberFormat().format(points.max),
          })}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${points.width} ${points.height}`}
        class="h-[150px] w-full"
        role="img"
        aria-label={t("overviewUsageChartLabel")}
      >
        <defs>
          <linearGradient id="overview-chart-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stop-color="var(--chart-blue)" />
            <stop offset="1" stop-color="transparent" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((fraction) => (
          <line
            key={fraction}
            x1="8"
            x2={points.width - 8}
            y1={points.height * fraction}
            y2={points.height * fraction}
            stroke="currentColor"
            class="text-slate-200 dark:text-border-dark"
            stroke-width="1"
          />
        ))}
        <path
          d={points.path}
          fill="none"
          stroke="var(--chart-blue)"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        <path
          d={`${points.path} L ${points.width - 8} ${points.height - 8} L 8 ${points.height - 8} Z`}
          fill="url(#overview-chart-fill)"
          opacity=".22"
        />
      </svg>
      <div class="mt-1 flex justify-between text-[10px] text-slate-400 dark:text-text-dim">
        <span>
          {data[0]
            ? new Date(data[0].timestamp).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })
            : ""}
        </span>
        <span>{t("overviewHours24")}</span>
        <span>{t("overviewNow")}</span>
      </div>
    </div>
  );
}
