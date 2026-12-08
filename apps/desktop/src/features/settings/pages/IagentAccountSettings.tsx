import { useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { IAGENT_ORIGIN, type IagentStatus } from "@pi-desktop/shared";
import { IconArrowUpRight, IconPlus, IconRefresh } from "../../../components/icons";
import { IagentAccountControls } from "../../../components/settings/IagentAccountCard";
import { Badge, Button, Field, Input, Panel, PasswordInput } from "../../../components/ui";
import { api } from "../../../lib/api";
import { useAppStore } from "../../../stores/app-store";
import {
  connectedIagentAccount,
  formatIagentMoney,
  iagentAccountInitial,
  iagentTotpErrorKey,
} from "../../iagent/iagent-format";
import { IagentQueryState } from "../../iagent/IagentUi";
import { IagentRechargeCard } from "../../iagent/IagentRechargeCard";
import { IagentTotpSettings } from "../../iagent/IagentTotpSettings";
import { useIagentStatus } from "../../iagent/useIagentStatus";
import { SettingsCard } from "../primitives";

function IagentSignIn({
  expired,
  onSignIn,
}: {
  expired: boolean;
  onSignIn: (status: IagentStatus) => void;
}) {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  function resetChallenge() {
    setChallenge(undefined);
    setCode("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      if (challenge) {
        onSignIn(await api.iagentConfirm(challenge, code));
      } else {
        const result = await api.iagentLogin(email.trim(), password);
        if (result.requiresTwoFactor) setChallenge(result.challengeId);
        else onSignIn(result.status);
      }
    } catch (failure) {
      const message = iagentTotpErrorKey(failure);
      if (message === "settings.iagent.errors.loginExpired") resetChallenge();
      setError(message ?? "settings.iagent.loginError");
    } finally {
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <SettingsCard title={t("settings.iagent.signIn")}>
      <form className="iagent-form iagent-sign-in" onSubmit={(event) => void submit(event)}>
        {expired ? <p className="iagent-muted" role="status">{t("settings.iagent.expired")}</p> : null}
        {challenge ? (
          <>
            <p className="iagent-muted">{t("settings.iagent.security.loginPrompt")}</p>
            <Field label={t("settings.iagent.security.authenticatorCode")}>
              <Input value={code} onChange={(event) => setCode(event.target.value)}
                inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
                maxLength={6} disabled={busy} autoFocus required />
            </Field>
          </>
        ) : (
          <>
            <Field label={t("settings.iagent.email")}>
              <Input value={email} onChange={(event) => setEmail(event.target.value)}
                type="email" autoComplete="username" maxLength={320} disabled={busy} required />
            </Field>
            <Field label={t("settings.iagent.password")}>
              <PasswordInput value={password} onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password" maxLength={4096} disabled={busy} required
                showLabel={t("settings.iagent.showPassword")} hideLabel={t("settings.iagent.hidePassword")} />
            </Field>
          </>
        )}
        {error ? <p className="iagent-error" role="alert">{t(error)}</p> : null}
        <div className="iagent-actions">
          <Button type="submit" variant="primary" disabled={busy}>
            {t(challenge ? "settings.iagent.verify" : "settings.iagent.signIn")}
          </Button>
          {challenge ? (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => {
              resetChallenge();
              setError(undefined);
            }}>{t("common.cancel")}</Button>
          ) : (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => {
              void api.browserOpenExternal(IAGENT_ORIGIN).catch(() => setError("settings.iagent.accountError"));
            }}>
              {t("settings.iagent.register")} <IconArrowUpRight size={13} />
            </Button>
          )}
        </div>
      </form>
    </SettingsCard>
  );
}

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
      <IagentAccountControls status={status} ownerId={owner.id} accountBusy={busy} />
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
    : <IagentSignIn expired={status.sync === "expired"} onSignIn={setStatus} />;
}
