import { useT } from "../i18n/context";
import { NAV_ITEMS } from "../navigation";

const TABS = NAV_ITEMS;

export function TabBar({ activeHash }: { activeHash: string }) {
  const t = useT();
  return (
    <div class="flex flex-wrap items-center gap-1.5 mb-4 max-w-full">
      {TABS.map((tab) => {
        const isActive = activeHash === tab.hash;
        return (
          <a
            key={tab.hash}
            href={tab.hash || "#/"}
            class={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              isActive
                ? "bg-primary-container text-primary"
                : "text-slate-500 dark:text-text-dim hover:bg-slate-100 dark:hover:bg-border-dark"
            }`}
          >
            {t(tab.label)}
          </a>
        );
      })}
    </div>
  );
}
