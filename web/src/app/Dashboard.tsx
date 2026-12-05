import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import { Header } from "../components/Header";
import { UpdateModal } from "../components/UpdateModal";
import { SettingsTab } from "../components/SettingsTab";
import { Footer } from "../components/Footer";
import { Sidebar } from "../components/Sidebar";
import { OverviewPage } from "../pages/OverviewPage";
import { UsageStats } from "../pages/UsageStats";
import { LogsPage } from "../pages/LogsPage";
import { ErrorsPage } from "../pages/ErrorsPage";
import { InfoPage } from "../pages/InfoPage";
import { useAccounts } from "../hooks/use-accounts";
import { useErrorLogsCount } from "../hooks/use-error-logs";
import { useStatus } from "../hooks/use-status";
import { shouldAutoOpenUpdateModal } from "../update-modal-policy";
import { getLayoutMode, type LayoutMode } from "../lib/layout-preferences";
import { NAV_ITEMS } from "../navigation";
import { useDashboardAuthCtx } from "./LoginGate";
import { TabBar } from "./TabBar";
import { useHash } from "./use-hash";
import { useUpdateMessage } from "./use-update-message";

type PageDeps = {
  accounts: ReturnType<typeof useAccounts>;
  status: ReturnType<typeof useStatus>;
};

/** Route table: one entry per NAV_ITEMS hash. */
const PAGES: Record<string, (deps: PageDeps) => JSX.Element> = {
  "": ({ accounts, status }) => (
    <div class="flex flex-col gap-6">
      <OverviewPage
        account={accounts.account}
        authFile={accounts.authFile}
        loading={accounts.loading}
        refreshing={accounts.refreshing}
        lastUpdated={accounts.lastUpdated}
        error={accounts.error}
        onReload={accounts.reload}
        onRefreshHealth={status.refreshHealth}
        runtime={status.runtime}
        codexCliVersion={status.codexCliVersion}
      />
    </div>
  ),
  "#/usage-stats": () => <UsageStats embedded />,
  "#/logs": () => <LogsPage embedded />,
  "#/errors": () => <ErrorsPage />,
  "#/info": ({ status }) => (
    <InfoPage
      baseUrl={status.baseUrl}
      apiKey={status.apiKey}
      models={status.models}
      selectedModel={status.selectedModel}
      onModelChange={status.setSelectedModel}
      modelFamilies={status.modelFamilies}
      selectedEffort={status.selectedEffort}
      onEffortChange={status.setSelectedEffort}
      selectedSpeed={status.selectedSpeed}
      onSpeedChange={status.setSelectedSpeed}
    />
  ),
  "#/settings": ({ status }) => <SettingsTab models={status.models} />,
};

function renderPage(hash: string, deps: PageDeps) {
  const page = PAGES[hash];
  return page ? page(deps) : null;
}

export function Dashboard() {
  const accounts = useAccounts();
  const status = useStatus();
  const update = useUpdateMessage();
  const { onLogout } = useDashboardAuthCtx();
  const [showModal, setShowModal] = useState(false);
  const prevUpdateAvailable = useRef(false);
  const hash = useHash();
  const errorCount = useErrorLogsCount();
  // Layout is a per-browser preference (localStorage); there is no in-app toggle.
  const [layoutMode] = useState<LayoutMode>(() => getLayoutMode());
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  useEffect(() => {
    if (
      shouldAutoOpenUpdateModal({
        hasUpdate: update.hasUpdate,
        previousHasUpdate: prevUpdateAvailable.current,
        mode: update.proxyUpdateInfo?.mode ?? null,
        showUpdateDialog: update.showUpdateDialog,
      })
    ) {
      setShowModal(true);
    }
    prevUpdateAvailable.current = update.hasUpdate;
  }, [update.hasUpdate, update.proxyUpdateInfo?.mode, update.showUpdateDialog]);

  const activeTab = NAV_ITEMS.find((t) => t.hash === hash)?.hash ?? "";

  const isSidebarLayout = layoutMode === "sidebar";
  const visibleErrorCount = errorCount.unread;

  return (
    <div class="min-h-screen flex bg-slate-50 dark:bg-bg-dark">
      {isSidebarLayout && (
        <Sidebar
          activeHash={activeTab}
          unreadErrors={visibleErrorCount}
          uptimeSeconds={status.uptimeSeconds}
          mobileOpen={mobileSidebarOpen}
          onMobileClose={() => setMobileSidebarOpen(false)}
        />
      )}
      <div
        class={`min-h-screen min-w-0 flex flex-1 flex-col ${isSidebarLayout ? "lg:pl-60" : ""}`}
      >
        <Header
          onCheckUpdate={update.checkForUpdate}
          onOpenUpdateModal={() => setShowModal(true)}
          checking={update.checking}
          updateStatusMsg={update.msg}
          updateStatusColor={update.color}
          version={update.status?.proxy.version ?? null}
          commit={update.status?.proxy.commit ?? null}
          hasUpdate={update.hasUpdate}
          onLogout={onLogout}
          unreadErrors={visibleErrorCount}
          showBrand={!isSidebarLayout}
          onOpenSidebar={
            isSidebarLayout ? () => setMobileSidebarOpen(true) : undefined
          }
        />

        <main class="flex-1 bg-slate-50 px-4 py-5 dark:bg-bg-dark md:px-6 md:py-6 lg:px-8 xl:px-10">
          <div
            class={`mx-auto flex w-full flex-col ${isSidebarLayout ? "max-w-[1240px]" : "max-w-[1100px]"}`}
          >
            {!isSidebarLayout && <TabBar activeHash={activeTab} />}

            {renderPage(activeTab, { accounts, status })}
          </div>
        </main>

        <Footer updateStatus={update.status} />
        {update.proxyUpdateInfo && (
          <UpdateModal
            open={showModal}
            onClose={() => setShowModal(false)}
            mode={update.proxyUpdateInfo.mode}
            commits={update.proxyUpdateInfo.commits}
            changelog={update.proxyUpdateInfo.changelog}
            release={update.proxyUpdateInfo.release}
            onApply={update.applyUpdate}
            applying={update.applying}
            restarting={update.restarting}
            restartFailed={update.restartFailed}
            updateSteps={update.updateSteps}
          />
        )}
      </div>
    </div>
  );
}
