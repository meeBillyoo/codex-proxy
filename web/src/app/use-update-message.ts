import { useI18n } from "../i18n/context";
import { useUpdateStatus } from "../hooks/use-update-status";
import { getShowUpdateDialogPreference } from "../update-modal-policy";

/** Update status plus the short status line shown in the header. */
export function useUpdateMessage() {
  const { t } = useI18n();
  const update = useUpdateStatus();

  let msg: string | null = null;
  let color = "text-primary";

  if (!update.checking && update.result) {
    const parts: string[] = [];
    const r = update.result;
    if (r.proxy?.error) {
      parts.push(`Proxy: ${r.proxy.error}`);
      color = "text-red-500";
    } else if (r.proxy?.update_available) {
      parts.push(t("updateAvailable"));
      color = "text-amber-500";
    }
    if (r.codex?.error) {
      parts.push(`Codex: ${r.codex.error}`);
      color = "text-red-500";
    } else if (r.codex_update_in_progress) {
      parts.push(t("fingerprintUpdating"));
    } else if (r.codex?.version_changed) {
      parts.push(`Codex: v${r.codex.current_version}`);
      color = "text-blue-500";
    }
    msg = parts.length > 0 ? parts.join(" · ") : t("upToDate");
  } else if (!update.checking && update.error) {
    msg = update.error;
    color = "text-red-500";
  }

  const hasUpdate = update.status?.proxy.update_available ?? false;
  const showUpdateDialog = getShowUpdateDialogPreference(update.status);
  const proxyUpdateInfo = hasUpdate
    ? {
        mode: update.status!.proxy.mode,
        commits: update.status!.proxy.commits,
        changelog: update.status!.proxy.changelog ?? null,
        release: update.status!.proxy.release,
      }
    : null;

  return {
    ...update,
    msg,
    color,
    hasUpdate,
    showUpdateDialog,
    proxyUpdateInfo,
  };
}
