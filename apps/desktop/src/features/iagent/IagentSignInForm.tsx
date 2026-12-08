import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { IAGENT_ORIGIN, type IagentStatus } from "@pi-desktop/shared";
import { IconArrowUpRight } from "../../components/icons";
import { Button, Field, Input, PasswordInput } from "../../components/ui";
import { api } from "../../lib/api";
import { iagentTotpErrorKey } from "./iagent-format";

export function IagentSignInForm({
  expired = false,
  focusEmail = false,
  onSignIn,
}: {
  expired?: boolean;
  focusEmail?: boolean;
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
              type="email" autoComplete="username" maxLength={320} disabled={busy} autoFocus={focusEmail} required />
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
  );
}
