/** Overview building blocks: Panel, Detail, KpiCard and ResourceMeter. */

import type { ComponentChildren } from "preact";
import { toneForPercentage } from "../../lib/quota-windows";

export interface PanelProps {
  title: string;
  description: string;
  children: ComponentChildren;
  class?: string;
}

export const panelClass =
  "rounded-xl border border-slate-200/80 bg-white shadow-sm dark:border-border-dark dark:bg-card-dark";

export function Panel({
  title,
  description,
  children,
  class: className = "",
}: PanelProps) {
  return (
    <section class={`${panelClass} ${className}`}>
      <div class="border-b border-slate-100 px-5 py-4 dark:border-border-dark md:px-6">
        <h2 class="text-sm font-bold text-slate-900 dark:text-text-main">
          {title}
        </h2>
        <p class="mt-1 text-xs leading-5 text-slate-500 dark:text-text-dim">
          {description}
        </p>
      </div>
      <div class="p-5 md:p-6">{children}</div>
    </section>
  );
}

export function Detail({
  label,
  value,
  mono = false,
  hint,
}: {
  label: string;
  value: string;
  mono?: boolean;
  hint?: string;
}) {
  return (
    <div class="min-w-0 rounded-lg bg-slate-50 px-3.5 py-3 dark:bg-bg-dark/70">
      <dt class="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400 dark:text-text-dim">
        {label}
      </dt>
      <dd
        class={`mt-1.5 break-words text-sm font-semibold text-slate-800 dark:text-text-main ${mono ? "font-mono text-xs" : ""}`}
      >
        {value}
      </dd>
      {hint && (
        <p class="mt-1 text-[11px] leading-4 text-slate-400 dark:text-text-dim">
          {hint}
        </p>
      )}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  hint,
  tone = "neutral",
  progress,
  trend,
}: {
  label: string;
  value: string;
  hint: string;
  tone?: "neutral" | "success" | "warning" | "info";
  progress?: number | null;
  trend?: string;
}) {
  const valueTone =
    tone === "success"
      ? "text-emerald-500"
      : tone === "warning"
        ? "text-amber-400"
        : tone === "info"
          ? "text-sky-400"
          : "text-slate-900 dark:text-text-main";
  const barTone =
    tone === "warning"
      ? "bg-amber-400"
      : tone === "info"
        ? "bg-sky-400"
        : "bg-primary";
  return (
    <section class="rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-border-dark dark:bg-card-dark">
      <div class="flex items-center justify-between gap-3">
        <span class="text-xs font-semibold text-slate-500 dark:text-text-dim">
          {label}
        </span>
        {trend && (
          <span class={`text-[11px] font-semibold ${valueTone}`}>{trend}</span>
        )}
      </div>
      <div class={`mt-3 text-2xl font-bold tabular-nums ${valueTone}`}>
        {value}
      </div>
      {progress != null && (
        <div
          class="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-bg-dark"
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            class={`h-full rounded-full ${barTone}`}
            style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
          />
        </div>
      )}
      <p class="mt-2 truncate text-[11px] text-slate-400 dark:text-text-dim">
        {hint}
      </p>
    </section>
  );
}

export function ResourceMeter({
  label,
  value,
  detail,
}: {
  label: string;
  value: number | null;
  detail: string;
}) {
  const normalized =
    value == null || !Number.isFinite(value)
      ? null
      : Math.max(0, Math.min(100, value));
  return (
    <div>
      <div class="flex items-baseline justify-between gap-3">
        <span class="text-xs font-semibold text-slate-600 dark:text-text-dim">
          {label}
        </span>
        <span class="text-sm font-bold tabular-nums text-slate-900 dark:text-text-main">
          {normalized == null ? "—" : `${normalized.toFixed(1)}%`}
        </span>
      </div>
      <div
        class="mt-2 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-bg-dark"
        role="progressbar"
        aria-label={label}
        aria-valuenow={normalized ?? 0}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          class={`h-full rounded-full ${toneForPercentage(normalized, false)}`}
          style={{ width: `${normalized ?? 0}%` }}
        />
      </div>
      <p class="mt-1.5 text-[11px] text-slate-400 dark:text-text-dim">
        {detail}
      </p>
    </div>
  );
}
