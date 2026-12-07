import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { IagentTotpIdentity, IagentTotpSetup, IagentTotpVerificationMethod } from "@pi-desktop/shared";
import { IconCopy } from "../../components/icons";
import { Badge, Button, Field, Input, PasswordInput } from "../../components/ui";
import { api } from "../../lib/api";
import { SettingsCard, SettingsRow } from "../settings/primitives";
import { iagentTotpErrorKey } from "./iagent-format";
import { IagentQr, IagentQueryState } from "./IagentUi";
import { useIagentQuery } from "./useIagentQuery";

type Verification = {
  step: "identity";
  action: "enable" | "disable";
  method: IagentTotpVerificationMethod;
} | {
  step: "authenticator";
  setup: IagentTotpSetup;
  expiresAt: number;
};

const secondsLeft = (deadline: number, now: number) => Math.max(0, Math.ceil((deadline - now) / 1000));

export function IagentTotpSettings({ enabled }: { enabled?: boolean }) {
  const { t } = useTranslation();
  const { result, reload } = useIagentQuery(api.iagentTotpStatus);
  const [flow, setFlow] = useState<Verification>();
  const [identity, setIdentity] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [emailDeadline, setEmailDeadline] = useState(0);
  const [now, setNow] = useState(Date.now);
  const setupDeadline = flow?.step === "authenticator" ? flow.expiresAt : 0;
  const emailRemaining = secondsLeft(emailDeadline, now);
  const setupRemaining = secondsLeft(setupDeadline, now);
  const isEnabled = enabled ?? (result.status === "ready" && result.data.enabled);

  useEffect(() => {
    const deadline = Math.max(emailDeadline, setupDeadline);
    if (deadline <= Date.now()) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [emailDeadline, setupDeadline]);

  useEffect(() => {
    if (flow?.step === "authenticator" && !setupRemaining && !busy) {
      setFlow(undefined);
      setCode("");
      setNotice(undefined);
      setError("settings.iagent.errors.setupExpired");
    }
  }, [flow, setupRemaining, busy]);

  function reset() {
    setFlow(undefined);
    setIdentity("");
    setCode("");
    setError(undefined);
    setNotice(undefined);
  }

  async function run(action: () => Promise<void>, fallback: string) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      await action();
    } catch (failure) {
      const message = iagentTotpErrorKey(failure);
      if (message === "settings.iagent.errors.setupExpired") reset();
      setError(message ?? fallback);
    } finally {
      setBusy(false);
    }
  }

  function begin() {
    void run(async () => {
      const method = await api.iagentTotpMethod();
      setFlow({ step: "identity", action: isEnabled ? "disable" : "enable", method });
    }, "settings.iagent.security.methodError");
  }

  function sendCode() {
    if (Date.now() < emailDeadline) return;
    void run(async () => {
      if (!(await api.iagentTotpSendCode()).success) throw new Error("iAgent verification email was rejected");
      const sentAt = Date.now();
      setNow(sentAt);
      setEmailDeadline(sentAt + 60_000);
      setNotice("settings.iagent.security.emailSent");
    }, "settings.iagent.security.sendError");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!flow) return;
    void run(async () => {
      if (flow.step === "authenticator") {
        if (Date.now() >= flow.expiresAt) {
          reset();
          setError("settings.iagent.errors.setupExpired");
          return;
        }
        if (!(await api.iagentTotpEnable(code, flow.setup.setupToken)).success) {
          throw new Error("iAgent rejected two-factor activation");
        }
        reset();
        setNotice("settings.iagent.security.enabledNotice");
        return;
      }

      const credential: IagentTotpIdentity = flow.method === "email" ? { emailCode: identity } : { password: identity };
      try {
        if (flow.action === "disable") {
          if (!(await api.iagentTotpDisable(credential)).success) throw new Error("iAgent rejected two-factor deactivation");
          reset();
          setNotice("settings.iagent.security.disabledNotice");
        } else {
          const setup = await api.iagentTotpSetup(credential);
          const startedAt = Date.now();
          setNow(startedAt);
          setFlow({ step: "authenticator", setup, expiresAt: startedAt + setup.countdown * 1000 });
        }
      } finally {
        if (flow.method === "password" || flow.action === "enable") setIdentity("");
      }
    }, "settings.iagent.security.verifyError");
  }

  function copySecret(secret: string) {
    void navigator.clipboard.writeText(secret).then(
      () => { setError(undefined); setNotice("settings.iagent.security.copied"); },
      () => { setNotice(undefined); setError("settings.iagent.security.copyError"); },
    );
  }

  if (result.status === "ready" && !result.data.featureEnabled) return null;

  return (
    <SettingsCard title={t("settings.iagent.security.title")}>
      {result.status !== "ready" ? (
        <IagentQueryState state={result.status} error={t("settings.iagent.security.loadError")} retry={reload} />
      ) : (
        <>
          <SettingsRow title={t("settings.iagent.security.authenticator")}>
            <Badge tone={isEnabled ? "success" : "neutral"}>
              {t(isEnabled ? "settings.iagent.security.enabled" : "settings.iagent.security.disabled")}
            </Badge>
            {flow ? null : (
              <Button type="button" size="sm" disabled={busy} onClick={begin}>
                {t(isEnabled ? "settings.iagent.security.disable" : "settings.iagent.security.enable")}
              </Button>
            )}
          </SettingsRow>
          {flow ? (
            <form className="iagent-form iagent-security-form" onSubmit={submit}>
              {flow.step === "authenticator" ? (
                <>
                  <div className="iagent-qr-layout">
                    <IagentQr value={flow.setup.qrCodeUrl} label={t("settings.iagent.security.setupQr")} />
                    <div className="iagent-form">
                      <p>{t("settings.iagent.security.scanPrompt")}</p>
                      <div>
                        <div className="iagent-muted">{t("settings.iagent.security.manualKey")}</div>
                        <code className="iagent-manual-key">{flow.setup.secret}</code>
                      </div>
                      <div className="iagent-actions">
                        <Button type="button" size="sm" disabled={busy} onClick={() => copySecret(flow.setup.secret)}>
                          <IconCopy size={13} /> {t("settings.iagent.security.copyKey")}
                        </Button>
                      </div>
                    </div>
                  </div>
                  <Field label={t("settings.iagent.security.authenticatorCode")}>
                    <Input key="totp" value={code} onChange={(event) => setCode(event.target.value)}
                      inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code"
                      disabled={busy} autoFocus required />
                  </Field>
                </>
              ) : flow.method === "email" ? (
                <div className="iagent-form-inline">
                  <Field label={t("settings.iagent.security.emailCode")}>
                    <Input key="email-code" value={identity} onChange={(event) => setIdentity(event.target.value)}
                      inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code"
                      disabled={busy} autoFocus required />
                  </Field>
                  <Button type="button" disabled={busy || emailRemaining > 0} onClick={sendCode}>
                    {emailRemaining ? t("settings.iagent.security.resendIn", { seconds: emailRemaining })
                      : t("settings.iagent.security.sendCode")}
                  </Button>
                </div>
              ) : (
                <Field label={t("settings.iagent.password")}>
                  <PasswordInput value={identity} onChange={(event) => setIdentity(event.target.value)}
                    autoComplete="current-password" maxLength={4096} disabled={busy} autoFocus required
                    showLabel={t("settings.iagent.showPassword")} hideLabel={t("settings.iagent.hidePassword")} />
                </Field>
              )}
              <div className="iagent-actions">
                <Button type="submit" variant="primary" disabled={busy}>
                  {t(flow.step === "identity" && flow.action === "disable"
                    ? "settings.iagent.security.disable" : "settings.iagent.verify")}
                </Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={reset}>{t("common.cancel")}</Button>
              </div>
            </form>
          ) : null}
          {error ? <p className="iagent-message iagent-error" role="alert">{t(error)}</p> : null}
          {notice ? <p className="iagent-message iagent-success" role="status">{t(notice)}</p> : null}
        </>
      )}
    </SettingsCard>
  );
}
