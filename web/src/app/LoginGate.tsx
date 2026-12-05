import { createContext } from "preact";
import { Icon } from "../components/ui/Icon";
import type { ComponentChildren } from "preact";
import { useContext, useState } from "preact/hooks";
import { useI18n } from "../i18n/context";
import { useDashboardAuth } from "../hooks/use-dashboard-auth";

const DashboardAuthCtx = createContext<{ onLogout?: () => void }>({});

export function useDashboardAuthCtx() {
  return useContext(DashboardAuthCtx);
}

export function LoginGate({ children }: { children: ComponentChildren }) {
  const { t } = useI18n();
  const auth = useDashboardAuth();
  const [password, setPassword] = useState("");

  if (auth.status === "loading") {
    return (
      <div class="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-bg-dark">
        <div class="animate-pulse text-slate-400 dark:text-text-dim text-sm">
          Loading...
        </div>
      </div>
    );
  }

  if (auth.status === "login") {
    const handleSubmit = (e: Event) => {
      e.preventDefault();
      if (password.trim()) auth.login(password.trim());
    };
    return (
      <div class="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-bg-dark px-4">
        <div class="w-full max-w-sm bg-white dark:bg-card-dark border border-gray-200 dark:border-border-dark rounded-2xl shadow-lg p-8">
          <div class="flex flex-col items-center gap-2 mb-6">
            <div class="flex items-center justify-center size-12 rounded-full bg-primary-container text-primary border border-primary/20">
              <Icon path="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" class="size-6" />
            </div>
            <h1 class="text-lg font-bold text-slate-800 dark:text-text-main">
              {t("dashboardLogin")}
            </h1>
            <p class="text-xs text-slate-500 dark:text-text-dim text-center">
              {t("dashboardLoginRequired")}
            </p>
          </div>
          <form onSubmit={handleSubmit} class="flex flex-col gap-4">
            <div>
              <label class="block text-xs font-medium text-slate-600 dark:text-text-dim mb-1.5">
                {t("dashboardPassword")}
              </label>
              <input
                type="password"
                value={password}
                onInput={(e) =>
                  setPassword((e.target as HTMLInputElement).value)
                }
                class="w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-border-dark bg-slate-50 dark:bg-bg-dark text-sm text-slate-800 dark:text-text-main focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-colors"
                placeholder="proxy_api_key"
                autofocus
              />
            </div>
            {auth.error && (
              <p class="text-xs text-red-500 font-medium">
                {auth.error.includes("Too many")
                  ? t("dashboardTooManyAttempts")
                  : t("dashboardLoginError")}
              </p>
            )}
            <button
              type="submit"
              class="w-full py-2.5 bg-primary-action hover:bg-primary-action-hover text-white text-sm font-semibold rounded-lg transition-colors shadow-sm active:scale-[0.98]"
            >
              {t("dashboardLoginBtn")}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const ctxValue = auth.isRemoteSession ? { onLogout: auth.logout } : {};
  return (
    <DashboardAuthCtx.Provider value={ctxValue}>
      {children}
    </DashboardAuthCtx.Provider>
  );
}
