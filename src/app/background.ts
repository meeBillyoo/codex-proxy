/**
 * Background jobs started after the HTTP app is built: update checkers,
 * model catalog refresh, quota refresh and dashboard session cleanup.
 */

import type { AppContainer } from "./container.js";
import { startUpdateChecker, stopUpdateChecker } from "../update/checker.js";
import { startProxyUpdateChecker, stopProxyUpdateChecker, getDeployMode } from "../update/self-update.js";
import { startModelRefresh, stopModelRefresh } from "../models/model-fetcher.js";
import { startQuotaRefresh, stopQuotaRefresh } from "../account/usage-refresher.js";
import { ActiveQuotaRefresher } from "../account/active-quota-refresher.js";
import { startSessionCleanup, stopSessionCleanup } from "../account/dashboard-session.js";

export interface BackgroundJobs {
  stop(): void;
}

export function startBackgroundJobs({ accountPool, cookieJar, usageStats }: AppContainer): BackgroundJobs {
  startSessionCleanup();

  // Electron has its own native auto-updater — skip the proxy update checker there.
  startUpdateChecker();
  if (getDeployMode() !== "electron") {
    startProxyUpdateChecker();
  }

  startModelRefresh(accountPool, cookieJar);
  // Usage snapshot timer (passive — no upstream requests).
  startQuotaRefresh(accountPool, usageStats);
  // Proactively syncs limit_reached / dirty accounts.
  const activeQuotaRefresher = new ActiveQuotaRefresher(accountPool, { cookieJar });
  activeQuotaRefresher.start();

  return {
    stop() {
      stopUpdateChecker();
      stopProxyUpdateChecker();
      stopModelRefresh();
      stopQuotaRefresh();
      activeQuotaRefresher.stop();
      stopSessionCleanup();
    },
  };
}
