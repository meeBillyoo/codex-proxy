import type { ComponentChildren } from "preact";
import { Icon } from "./Icon";
import { cardCls } from "./form";

/** Card with an icon + title header used by every settings group. */
export function SettingsSection({
  icon,
  title,
  actions,
  bodyClass = "px-5 py-2",
  children,
}: {
  icon: string;
  title: ComponentChildren;
  actions?: ComponentChildren;
  /** Body wrapper classes; defaults to the compact settings-row padding. */
  bodyClass?: string;
  children: ComponentChildren;
}) {
  return (
    <section class={cardCls}>
      <div class="px-5 py-4 border-b border-gray-100 dark:border-border-dark flex items-center justify-between">
        <div class="flex items-center gap-2.5">
          <div class="flex size-7 items-center justify-center rounded-lg bg-primary-container text-primary">
            <Icon path={icon} />
          </div>
          <h2 class="text-sm font-bold text-slate-800 dark:text-text-main">{title}</h2>
        </div>
        {actions}
      </div>
      <div class={bodyClass}>{children}</div>
    </section>
  );
}
