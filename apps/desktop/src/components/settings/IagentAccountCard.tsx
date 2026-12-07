import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { IagentImageOption, IagentRemoteAction, IagentRemoteStatus, IagentStatus } from "@pi-desktop/shared";
import { connectedIagentAccount } from "../../features/iagent/iagent-format";
import { useIagentStatus } from "../../features/iagent/useIagentStatus";
import { SettingsCard, SettingsRow } from "../../features/settings/primitives";
import { api } from "../../lib/api";
import { useAppStore } from "../../stores/app-store";
import { Badge, Button, Panel, SettingsToggle } from "../ui";
import { IagentImageModelRow } from "./IagentImageModelRow";

export function IagentAccountCard() {
  const { t } = useTranslation();
  const { status, loading } = useIagentStatus();
  const openSettings = useAppStore((state) => state.openSettings);
  const owner = connectedIagentAccount(status);
  const groups = owner ? status?.groups ?? [] : [];
  const total = groups.reduce((count, group) => count + group.models, 0);
  const detail = owner
    ? t("settings.iagent.catalogCount", { groups: groups.length, models: total })
    : t(loading ? "common.loading" : status?.sync === "expired" ? "settings.iagent.expired" : "settings.iagent.caption");
  return (
    <Panel className="iagent-model-summary">
      <SettingsRow title={t("settings.iagent.title")} detail={detail}>
        <Button type="button" size="sm" onClick={() => openSettings("account")}>
          {t(owner ? "settings.iagent.manageAccount" : "settings.iagent.signIn")}
        </Button>
      </SettingsRow>
      {groups.length > 0 ? (
        <details className="iagent-model-groups">
          <summary>{t("settings.iagent.groups")}</summary>
          <ul>{groups.map((group) => <li key={group.id}>{group.name} · {group.models}</li>)}</ul>
        </details>
      ) : null}
    </Panel>
  );
}

export function IagentAccountControls({ status, ownerId, accountBusy }: {
  status: IagentStatus;
  ownerId: number;
  accountBusy: boolean;
}) {
  const { t } = useTranslation();
  const imageSelection = useAppStore((state) => state.settings?.iagentImageGeneration);
  const hasCustomImage = useAppStore((state) => Boolean(state.settings?.imageGeneration));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  async function selectImage(choice: IagentImageOption | null) {
    setSaving(true);
    setError(false);
    try {
      const selection = await api.iagentSetImageModel(
        ownerId,
        choice && { groupId: choice.groupId, model: choice.model },
      );
      useAppStore.setState((state) => ({
        settings: state.settings && { ...state.settings, iagentImageGeneration: selection },
      }));
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsCard title={t("settings.iagent.accountControls")}>
      <IagentRemoteSettingsRows ownerId={ownerId} accountBusy={accountBusy} />
      <IagentImageModelRow status={status} selection={imageSelection} customImage={hasCustomImage}
        busy={accountBusy || saving} onSelect={(choice) => void selectImage(choice)} />
      {error ? <p className="iagent-message iagent-error" role="alert">{t("settings.iagent.imageSaveError")}</p> : null}
    </SettingsCard>
  );
}

function IagentRemoteSettingsRows({ ownerId, accountBusy }: { ownerId: number; accountBusy: boolean }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<IagentRemoteStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const revision = useRef(0);
  useEffect(() => {
    let subscribed = true;
    const first = revision.current;
    const off = api.onIagentRemoteChanged((update) => {
      if (update.ownerId !== ownerId) return;
      revision.current += 1;
      setStatus(update.status);
    });
    void api.iagentRemoteStatus().then((update) => {
      if (subscribed && revision.current === first && update?.ownerId === ownerId) setStatus(update.status);
    }).catch(() => { if (subscribed) setError(true); });
    return () => { subscribed = false; off(); };
  }, [ownerId]);

  async function change(action: IagentRemoteAction) {
    const before = revision.current;
    setBusy(true);
    setError(false);
    try {
      const next = await api.iagentRemoteAction(action);
      if (revision.current === before) setStatus(next);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  const disabled = busy || accountBusy || !status;
  const tray = window.piDesktop?.platform === "win32" || window.piDesktop?.platform === "linux";
  const tone = status?.state === "ready" ? "success"
    : status?.state === "error" || status?.state === "revoked" ? "warning" : "neutral";
  return (
    <>
      <SettingsRow title={t("settings.iagent.remote.title")} detail={t("settings.iagent.remote.disclosure")}>
        <SettingsToggle checked={status?.enabled ?? false} disabled={disabled}
          label={t("settings.iagent.remote.title")}
          onChange={() => void change({ kind: "enable", ownerId, enabled: !status?.enabled })} />
      </SettingsRow>
      <SettingsRow title={t("settings.iagent.remote.approvals")} detail={t("settings.iagent.remote.approvalsDetail")}>
        <SettingsToggle checked={status?.allowRemoteDesktopApprovals ?? true} disabled={disabled}
          label={t("settings.iagent.remote.approvals")}
          onChange={() => void change({ kind: "desktop-approvals", ownerId, allowed: !status?.allowRemoteDesktopApprovals })} />
      </SettingsRow>
      {(status?.enabled || status?.deviceId || status?.state === "revoked" || status?.cleanupPending) ? (
        <SettingsRow title={status.deviceName} detail={[
            status.deviceId,
            status.enabled && tray && t("settings.iagent.remote.tray"),
            status.cleanupPending && t("settings.iagent.remote.cleanup"),
          ].filter(Boolean).join(" · ")}>
            <Badge tone={tone}>{t(`settings.iagent.remote.states.${status.state}`)}</Badge>
            {status.enabled && (status.state === "error" || status.state === "reconnecting") || status.cleanupPending ? (
              <Button disabled={disabled} onClick={() => void change({ kind: "retry", ownerId })}>
                {t("settings.iagent.remote.retry")}
              </Button>
            ) : null}
            {status.deviceId || status.enabled ? (
              <Button disabled={disabled} onClick={() => void change({ kind: "disconnect", ownerId })}>
                {t("settings.iagent.remote.disconnect")}
              </Button>
            ) : null}
        </SettingsRow>
      ) : null}
      {error ? <p className="p-4" role="alert">{t("settings.iagent.remote.error")}</p> : null}
    </>
  );
}
