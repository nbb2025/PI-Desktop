import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { IagentBillingCheckout, IagentPaymentOrder, IagentRedeemResult } from "@pi-desktop/shared";
import { IconCheck } from "../../components/icons";
import { SettingsMenuSelect } from "../../components/settings/SettingsMenuSelect";
import { Badge, Button, Field, Input } from "../../components/ui";
import { api } from "../../lib/api";
import { SettingsCard } from "../settings/primitives";
import { formatIagentDate, formatIagentMoney, iagentOrderState, iagentPaymentMethodKey } from "./iagent-format";
import { IagentOrderActions } from "./IagentOrderActions";
import { IagentQr, IagentQueryState } from "./IagentUi";
import { useIagentQuery } from "./useIagentQuery";

const quickAmounts = [10, 20, 50, 100, 200];
const orderPollInterval = 3000;

function RechargeForm({ checkout, creating, onCreate }: {
  checkout: IagentBillingCheckout;
  creating: boolean;
  onCreate: (amount: number, method: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [amount, setAmount] = useState("");
  const [methodId, setMethodId] = useState("");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const available = checkout.methods.filter((item) => item.available);
  const method = available.find((item) => item.id === methodId) ?? available[0];
  if (!checkout.enabled || checkout.balanceDisabled || !method) {
    return <p className="iagent-message iagent-muted">{t("settings.iagent.payment.unavailable")}</p>;
  }

  const currency = method.currency.toUpperCase();
  const money = (value: number) => formatIagentMoney(value, locale, currency);
  const percent = (value: number) => new Intl.NumberFormat(locale, {
    style: "percent", maximumFractionDigits: 3,
  }).format(value / 100);
  const parsed = Number(amount);
  const maximum = checkout.globalMax > 0 ? checkout.globalMax : undefined;
  const inRange = (value: number) => value > 0 && value >= checkout.globalMin && (maximum === undefined || value <= maximum);
  const suggested = quickAmounts.filter(inRange);
  const bonusTiers = (checkout.rechargeBonusTiers ?? [])
    .filter((tier) => tier.minAmount >= 0 && tier.bonusPercent > 0)
    .sort((left, right) => right.minAmount - left.minAmount);
  const tier = bonusTiers.find((tier) => parsed >= tier.minAmount) ?? bonusTiers.at(-1);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!creating && method && Number.isFinite(parsed) && inRange(parsed)) onCreate(parsed, method.id);
  }

  return (
    <form className="iagent-form" onSubmit={submit} aria-busy={creating}>
      {suggested.length > 0 ? (
        <div className="iagent-actions" role="group" aria-label={t("settings.iagent.payment.quickAmounts")}>
          {suggested.map((value) => (
            <Button key={value} type="button" size="sm" className="iagent-amount-chip"
              aria-pressed={parsed === value} disabled={creating} onClick={() => setAmount(String(value))}>
              {money(value)}
            </Button>
          ))}
        </div>
      ) : null}
      <div className="iagent-checkout-fields">
        <Field label={t("settings.iagent.payment.amount", { currency })}>
          <Input type="number" min={Math.max(checkout.globalMin, 0)}
            max={maximum} step="any" inputMode="decimal" required disabled={creating}
            value={amount} onChange={(event) => setAmount(event.target.value)} />
        </Field>
        <div className="iagent-picker-field">
          <div className="iagent-field-label">{t("settings.iagent.payment.method")}</div>
          <SettingsMenuSelect fullWidth value={method.id} onChange={setMethodId} busy={creating}
            label={t("settings.iagent.payment.method")}
            options={available.map(({ id }) => {
              const key = iagentPaymentMethodKey(id);
              return { id, label: key ? t(key) : id };
            })} />
        </div>
      </div>
      {method.feeRate > 0 || checkout.rechargeBonusNotice || tier ? (
        <div className="iagent-checkout-note iagent-muted">
          {method.feeRate > 0 ? <p>{t("settings.iagent.payment.fee", { rate: percent(method.feeRate) })}</p> : null}
          {checkout.rechargeBonusNotice ? <p>{checkout.rechargeBonusNotice}</p>
            : tier ? <p>{t("settings.iagent.payment.bonusTier", {
              amount: money(tier.minAmount), rate: percent(tier.bonusPercent),
            })}</p> : null}
        </div>
      ) : null}
      <div className="iagent-actions">
        <Button type="submit" variant="primary" disabled={creating || !Number.isFinite(parsed) || !inRange(parsed)}>
          {t(creating ? "settings.iagent.payment.creatingOrder" : "settings.iagent.payment.createOrder")}
        </Button>
      </div>
    </form>
  );
}

function isActiveOrder(order: IagentPaymentOrder | undefined) {
  if (!order) return false;
  const state = iagentOrderState(order.status);
  return state === "pending" || state === "processing";
}

function PaymentOrderPanel({ order, canceling, onCancel, onOpenError }: {
  order: IagentPaymentOrder;
  canceling: boolean;
  onCancel: () => void;
  onOpenError: () => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const state = iagentOrderState(order.status);
  return (
    <div className="iagent-qr-layout iagent-payment-order">
      {state === "pending" ? <IagentQr value={order.qrCode} label={t("settings.iagent.payment.paymentQr")} /> : null}
      <div className="iagent-form">
        <div className="iagent-order-heading">
          <strong>{order.payAmount !== undefined
            ? formatIagentMoney(order.payAmount, locale, order.currency ?? "CNY")
            : formatIagentMoney(order.amount, locale)}</strong>
          <Badge tone={state === "pending" ? "warning" : "neutral"}>{t(`settings.iagent.payment.states.${state}`)}</Badge>
        </div>
        <div className="iagent-muted iagent-order-reference">{order.outTradeNo}</div>
        {state === "pending" && order.expiresAt ? (
          <p className="iagent-muted">{t("settings.iagent.payment.expiresAt", {
            time: formatIagentDate(order.expiresAt, locale),
          })}</p>
        ) : null}
        <IagentOrderActions order={order} busy={canceling} onCancel={onCancel} onOpenError={onOpenError} />
      </div>
    </div>
  );
}

function RedeemCard({ refresh }: { refresh: () => Promise<void> }) {
  const { t, i18n } = useTranslation();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [redeemed, setRedeemed] = useState<Pick<IagentRedeemResult, "type" | "value" | "balance">>();
  const locale = i18n.resolvedLanguage ?? i18n.language;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = code.trim();
    if (busy || !value) return;
    setBusy(true);
    setError(false);
    setRedeemed(undefined);
    try {
      const { type, value: credited, balance } = await api.iagentRedeem(value);
      setRedeemed({ type, value: credited, balance });
      setCode("");
      void refresh();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard title={t("settings.iagent.payment.redeemTitle")}>
      <form className="iagent-form" onSubmit={(event) => void submit(event)} aria-busy={busy}>
        <div className="iagent-form-inline">
          <Field label={t("settings.iagent.payment.redeemCode")}>
            <Input value={code} onChange={(event) => setCode(event.target.value)} maxLength={256}
              autoComplete="off" disabled={busy} required />
          </Field>
          <Button type="submit" disabled={busy || !code.trim()}>{t("settings.iagent.payment.redeem")}</Button>
        </div>
        {error ? <p role="alert" className="iagent-error">{t("settings.iagent.payment.redeemError")}</p> : null}
        {redeemed ? (
          <p role="status" className="iagent-success">
            {redeemed.type === "balance" || redeemed.type === "admin_balance"
              ? t("settings.iagent.payment.redeemCredited", { amount: formatIagentMoney(redeemed.value, locale) })
              : t("settings.iagent.payment.redeemSuccess")}
            {redeemed.balance !== undefined ? (
              <span className="iagent-notice-detail">{t("settings.iagent.payment.updatedBalance", {
                amount: formatIagentMoney(redeemed.balance, locale),
              })}</span>
            ) : null}
          </p>
        ) : null}
      </form>
    </SettingsCard>
  );
}

export function IagentRechargeCard({ refresh }: { refresh: () => Promise<void> }) {
  const { t } = useTranslation();
  const { result, reload } = useIagentQuery(api.iagentBillingCheckout);
  const [order, setOrder] = useState<IagentPaymentOrder>();
  const [action, setAction] = useState<"create" | "cancel">();
  const [error, setError] = useState<string>();
  const [pollError, setPollError] = useState(false);
  const actionInFlight = useRef(false);
  const activeOrder = order && isActiveOrder(order) ? order : undefined;
  const orderId = activeOrder?.id;
  const canceling = action === "cancel";

  useEffect(() => {
    if (orderId === undefined || canceling) return;
    const activeId = orderId;
    let disposed = false;
    let timeout: number;
    async function check() {
      try {
        const next = await api.iagentBillingOrderStatus(activeId);
        if (disposed) return;
        setPollError(false);
        setOrder((current) => ({
          ...next,
          payUrl: next.payUrl ?? current?.payUrl,
          qrCode: next.qrCode ?? current?.qrCode,
          expiresAt: next.expiresAt ?? current?.expiresAt,
        }));
        if (!isActiveOrder(next)) {
          setError(undefined);
          if (iagentOrderState(next.status) === "paid") void refresh();
          return;
        }
      } catch {
        if (disposed) return;
        setPollError(true);
      }
      timeout = window.setTimeout(() => void check(), orderPollInterval);
    }
    timeout = window.setTimeout(() => void check(), orderPollInterval);
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
    };
  }, [orderId, canceling, refresh]);

  async function changeOrder(kind: "create" | "cancel", change: () => Promise<IagentPaymentOrder>) {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setAction(kind);
    setError(undefined);
    setPollError(false);
    if (kind === "create") setOrder(undefined);
    try {
      const next = await change();
      setOrder(next);
      if (iagentOrderState(next.status) === "paid") void refresh();
    } catch {
      setError(kind === "create" ? "settings.iagent.payment.createError" : "settings.iagent.payment.cancelError");
    } finally {
      actionInFlight.current = false;
      setAction(undefined);
    }
  }

  const settled = order && !activeOrder ? iagentOrderState(order.status) : undefined;
  return (
    <div className="settings-stack">
      <SettingsCard title={t("settings.iagent.payment.title")}>
        {activeOrder ? (
          <PaymentOrderPanel order={activeOrder} canceling={canceling}
            onCancel={() => void changeOrder("cancel", async () => {
              await api.iagentBillingCancelOrder(activeOrder.id);
              return { ...activeOrder, status: "canceled" };
            })}
            onOpenError={() => setError("settings.iagent.payment.openError")} />
        ) : result.status === "ready" ? (
          <RechargeForm checkout={result.data} creating={action === "create"}
            onCreate={(amount, method) => void changeOrder("create", () => api.iagentBillingCreateOrder(amount, method))} />
        ) : (
          <IagentQueryState state={result.status} error={t("settings.iagent.payment.loadError")} retry={reload} />
        )}
        {error ? <p className="iagent-message iagent-error" role="alert">{t(error)}</p> : null}
        {pollError ? <p className="iagent-message iagent-muted" role="status">{t("settings.iagent.payment.pollError")}</p> : null}
        {settled ? (
          <p className={settled === "paid" ? "iagent-message iagent-success" : "iagent-message iagent-muted"} role="status">
            {settled === "paid" ? <IconCheck size={14} /> : null}
            {t(settled === "paid" ? "settings.iagent.payment.paidNotice" : `settings.iagent.payment.states.${settled}`)}
          </p>
        ) : null}
      </SettingsCard>
      <RedeemCard refresh={refresh} />
    </div>
  );
}
