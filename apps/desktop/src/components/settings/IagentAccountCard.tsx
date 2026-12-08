import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { IagentRemoteAction, IagentRemoteStatus } from "@pi-desktop/shared";
import { connectedIagentAccount } from "../../features/iagent/iagent-format";
import { IagentSignInForm } from "../../features/iagent/IagentSignInForm";
import { useIagentStatus } from "../../features/iagent/useIagentStatus";
import { SettingsCard, SettingsRow } from "../../features/settings/primitives";
import { api } from "../../lib/api";
import { useAppStore } from "../../stores/app-store";
import { Badge, Button, Panel, SettingsToggle } from "../ui";
import { IconChevronDown } from "../icons";

export function IagentAccountCard({ onManageAccount }: { onManageAccount?: () => void }) {
  const { t, i18n } = useTranslation();
  const { status, loading, setStatus } = useIagentStatus();
  const openSettings = useAppStore((state) => state.openSettings);
  const owner = connectedIagentAccount(status);
  const groups = owner ? status?.groups ?? [] : [];
  const total = groups.reduce((count, group) => count + group.models, 0);
  const detail = owner
    ? t("settings.iagent.catalogCount", { groups: groups.length, models: total })
    : t(loading ? "common.loading" : status?.sync === "expired" ? "settings.iagent.expired" : "settings.iagent.caption");
  const signInId = useId();
  const groupsId = useId();
  const [signInOpen, setSignInOpen] = useState(false);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const numberFormat = new Intl.NumberFormat(i18n.resolvedLanguage ?? i18n.language);

  return (
    <Panel className="iagent-model-summary">
      <SettingsRow title={t("settings.iagent.title")} detail={detail}>
        {owner ? (
          <Button type="button" size="sm" onClick={onManageAccount ?? (() => openSettings("account"))}>
            {t("settings.iagent.manageAccount")}
          </Button>
        ) : (
          <Button type="button" size="sm" aria-expanded={signInOpen} aria-controls={signInId}
            onClick={() => setSignInOpen((open) => !open)}>
            {t("settings.iagent.signIn")}
          </Button>
        )}
      </SettingsRow>
      {!owner && (
        <div id={signInId} className="iagent-inline-sign-in" hidden={!signInOpen}>
          {signInOpen && <IagentSignInForm focusEmail onSignIn={(next) => {
            setStatus(next);
            setSignInOpen(false);
          }} />}
        </div>
      )}
      {groups.length > 0 && (
        <div className="iagent-model-groups">
          <Button type="button" size="sm" variant="ghost" className="iagent-group-toggle"
            aria-expanded={groupsOpen} aria-controls={groupsId} onClick={() => setGroupsOpen((open) => !open)}>
            {t("settings.iagent.groups")}
            <IconChevronDown size={14} aria-hidden />
          </Button>
          <ul id={groupsId} className="iagent-group-grid" hidden={!groupsOpen}>
            {groups.map(({ id, name, models }) => (
              <li key={id}>
                <span>{name}</span>
                <span className="iagent-group-count">{numberFormat.format(models)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

export function IagentAccountControls({ ownerId, accountBusy }: {
  ownerId: number;
  accountBusy: boolean;
}) {
  const { t } = useTranslation();
  return (
    <SettingsCard title={t("settings.iagent.accountControls")}>
      <IagentRemoteSettingsRows ownerId={ownerId} accountBusy={accountBusy} />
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
