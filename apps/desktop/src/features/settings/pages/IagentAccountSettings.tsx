import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { IagentStatus } from "@pi-desktop/shared";
import { IconPlus, IconRefresh } from "../../../components/icons";
import { IagentAccountControls } from "../../../components/settings/IagentAccountCard";
import { Badge, Button, Panel } from "../../../components/ui";
import { api } from "../../../lib/api";
import { useAppStore } from "../../../stores/app-store";
import {
  connectedIagentAccount,
  formatIagentMoney,
  iagentAccountInitial,
} from "../../iagent/iagent-format";
import { IagentQueryState } from "../../iagent/IagentUi";
import { IagentSignInForm } from "../../iagent/IagentSignInForm";
import { IagentRechargeCard } from "../../iagent/IagentRechargeCard";
import { IagentTotpSettings } from "../../iagent/IagentTotpSettings";
import { useIagentStatus } from "../../iagent/useIagentStatus";
import { SettingsCard } from "../primitives";

function SignedInAccount({
  status,
  owner,
  refresh,
  setStatus,
}: {
  status: IagentStatus;
  owner: NonNullable<IagentStatus["account"]>;
  refresh: () => Promise<void>;
  setStatus: (status: IagentStatus) => void;
}) {
  const { t, i18n } = useTranslation();
  const openSettings = useAppStore((s) => s.openSettings);
  const rechargeRef = useRef<HTMLDivElement>(null);
  const rechargeId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const username = status.username?.trim();
  const initial = iagentAccountInitial(username || owner.email, locale);
  const syncedAt = status.syncedAt !== undefined
    ? new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(status.syncedAt)
    : "";

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      await action();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="settings-stack iagent-settings">
      <Panel className="iagent-account-hero">
        <div className="iagent-hero-top">
          <div className="iagent-identity">
            <span className="iagent-avatar" aria-hidden>{initial}</span>
            <div className="iagent-identity-copy">
              <strong>{username || owner.email}</strong>
              {username && username !== owner.email ? <span>{owner.email}</span> : null}
            </div>
          </div>
          <Button type="button" size="sm" variant="ghost" className="iagent-hero-sign-out" disabled={busy}
            onClick={() => void run(async () => setStatus(await api.iagentLogout()))}>
            {t("settings.iagent.signOut")}
          </Button>
        </div>
        <div className="iagent-hero-balance">
          <h3 className="settings-card-heading iagent-balance-label">{t("settings.iagent.balance")}</h3>
          <div className="iagent-balance-line">
            <strong>{formatIagentMoney(status.balance, locale)}</strong>
            {status.frozenBalance !== undefined && status.frozenBalance > 0 ? (
              <Badge>{t("settings.iagent.frozenBalance", { amount: formatIagentMoney(status.frozenBalance, locale) })}</Badge>
            ) : null}
          </div>
        </div>
        <div className="iagent-hero-footer">
          <div className="iagent-actions">
            <Button type="button" variant="primary" aria-controls={rechargeId} onClick={() => {
              rechargeRef.current?.focus({ preventScroll: true });
              rechargeRef.current?.scrollIntoView({ block: "start" });
            }}>
              <IconPlus size={14} aria-hidden /> {t("settings.iagent.payment.recharge")}
            </Button>
            <Button type="button" onClick={() => openSettings("billing")}>
              {t("settings.iagent.usage.shortTitle")}
            </Button>
          </div>
          <div className="iagent-sync">
            <span>{[t(`settings.iagent.${status.sync}`), syncedAt].filter(Boolean).join(" · ")}</span>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void run(async () => {
              await api.iagentRefresh();
              await api.iagentProfile();
              await refresh();
            })}>
              <IconRefresh size={13} /> {t("settings.iagent.refreshBalance")}
            </Button>
          </div>
        </div>
        {error ? <p className="iagent-error" role="alert">{t("settings.iagent.accountError")}</p> : null}
      </Panel>
      <div id={rechargeId} ref={rechargeRef} className="iagent-scroll-target" tabIndex={-1}
        role="region" aria-label={t("settings.iagent.payment.title")}>
        <IagentRechargeCard refresh={refresh} />
      </div>
      <IagentTotpSettings enabled={status.totpEnabled} />
      <IagentAccountControls ownerId={owner.id} accountBusy={busy} />
    </div>
  );
}

export function IagentAccountSettings() {
  const { t } = useTranslation();
  const { status, loading, refresh, setStatus } = useIagentStatus();
  if (!status) {
    return (
      <IagentQueryState state={loading ? "loading" : "error"}
        error={t("settings.iagent.accountError")} retry={() => void refresh()} />
    );
  }
  const owner = connectedIagentAccount(status);
  return owner
    ? <SignedInAccount key={owner.id} status={status} owner={owner} refresh={refresh} setStatus={setStatus} />
    : (
      <SettingsCard title={t("settings.iagent.signIn")}>
        <IagentSignInForm expired={status.sync === "expired"} onSignIn={setStatus} />
      </SettingsCard>
    );
}
