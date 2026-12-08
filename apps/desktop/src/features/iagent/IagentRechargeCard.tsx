import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { IagentBillingCheckout, IagentPaymentOrder, IagentRedeemResult } from "@pi-desktop/shared";
import { IconChat, IconCheck, IconCreditCard, IconSmartphone } from "../../components/icons";
import { Badge, Button, Field, Input, SegmentedControl } from "../../components/ui";
import { api } from "../../lib/api";
import { SettingsCard } from "../settings/primitives";
import {
  formatIagentDate,
  formatIagentMoney,
  formatIagentPresetAmount,
  getIagentRechargeBonus,
  getIagentRechargePresets,
  iagentOrderState,
  iagentPaymentMethodKey,
  isIagentRechargeAmountInRange,
  parseRechargeNotice,
} from "./iagent-format";
import { IagentOrderActions } from "./IagentOrderActions";
import { IagentQr, IagentQueryState } from "./IagentUi";
import { useIagentQuery } from "./useIagentQuery";

const orderPollInterval = 3000;

function RechargePromo({ notice }: { notice: string }) {
  const { title, intro, bullets } = parseRechargeNotice(notice);
  if (!title.length && !bullets.length) return null;
  const render = (segments: typeof title) => segments.map(({ text, bold }, index) => (
    bold ? <strong key={index}>{text}</strong> : <Fragment key={index}>{text}</Fragment>
  ));
  return (
    <div className="iagent-promo-banner">
      {title.length > 0 ? <h4>{render(title)}</h4> : null}
      {intro.length > 0 ? <p>{render(intro)}</p> : null}
      {bullets.length > 0 ? (
        <ul>{bullets.map((item, index) => <li key={index}>{render(item)}</li>)}</ul>
      ) : null}
    </div>
  );
}

function RechargeForm({ checkout, creating, onCreate }: {
  checkout: IagentBillingCheckout;
  creating: boolean;
  onCreate: (amount: number, method: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const minimum = Math.max(checkout.globalMin, 0);
  const maximum = checkout.globalMax > 0 ? checkout.globalMax : undefined;
  const suggested = getIagentRechargePresets(minimum, maximum);
  const [amount, setAmount] = useState(() => {
    const initial = suggested.includes(50) ? 50 : suggested[0] ?? minimum;
    return initial > 0 ? String(initial) : "";
  });
  const [methodId, setMethodId] = useState("");
  const quickAmountsId = useId();
  const amountHintId = useId();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const available = checkout.methods.filter((item) => item.available);
  const method = available.find((item) => item.id === methodId) ?? available[0];
  if (!checkout.enabled || checkout.balanceDisabled || !method) {
    return <p className="iagent-message iagent-muted">{t("settings.iagent.payment.unavailable")}</p>;
  }

  const currency = method.currency.toUpperCase();
  const currencyPrefix = currency === "CNY" ? "¥" : currency === "USD" ? "$" : currency;
  const money = (value: number) => formatIagentMoney(value, locale, currency);
  const percentFormat = new Intl.NumberFormat(locale, {
    style: "percent", maximumFractionDigits: 3,
  });
  const percent = (value: number) => percentFormat.format(value / 100);
  const parsed = Number(amount);
  const validAmount = isIagentRechargeAmountInRange(parsed, minimum, maximum);
  const bonus = validAmount ? getIagentRechargeBonus(parsed, checkout.rechargeBonusTiers) : undefined;
  const methodLabel = t("settings.iagent.payment.method");

  function amountHint() {
    if (minimum > 0 && maximum !== undefined) {
      return t("settings.iagent.payment.amountRange", { minimum: money(minimum), maximum: money(maximum) });
    }
    if (minimum > 0) return t("settings.iagent.payment.amountMinimum", { minimum: money(minimum) });
    if (maximum !== undefined) return t("settings.iagent.payment.amountMaximum", { maximum: money(maximum) });
    return t("settings.iagent.payment.amountPositive");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!creating && method && validAmount) onCreate(parsed, method.id);
  }

  return (
    <form className="iagent-form iagent-recharge-form" onSubmit={submit} aria-busy={creating}>
      {checkout.rechargeBonusNotice ? <RechargePromo notice={checkout.rechargeBonusNotice} /> : null}
      {suggested.length > 0 ? (
        <div>
          <p className="iagent-field-label" id={quickAmountsId}>{t("settings.iagent.payment.quickAmounts")}</p>
          <div className="iagent-amount-grid" role="group" aria-labelledby={quickAmountsId}>
            {suggested.map((value) => {
              const presetBonus = getIagentRechargeBonus(value, checkout.rechargeBonusTiers);
              return (
                <Button key={value} type="button" className="iagent-amount-tile"
                  aria-pressed={parsed === value} disabled={creating} onClick={() => setAmount(String(value))}>
                  <span>{formatIagentPresetAmount(value, locale, currency)}</span>
                  {presetBonus ? <Badge className="iagent-amount-bonus">+{percent(presetBonus.bonusPercent)}</Badge> : null}
                </Button>
              );
            })}
          </div>
        </div>
      ) : null}
      <div className="iagent-checkout-fields">
        <div>
          <Field label={t("settings.iagent.payment.amount", { currency })}>
            <span className="iagent-amount-field">
              <span className="iagent-currency-prefix" aria-hidden>{currencyPrefix}</span>
              <Input type="number" min={minimum} max={maximum} step="any" inputMode="decimal" required
                aria-invalid={!validAmount} aria-describedby={!validAmount ? amountHintId : undefined}
                disabled={creating} value={amount} onChange={(event) => setAmount(event.target.value)} />
            </span>
          </Field>
          {!validAmount ? <p id={amountHintId} className="iagent-amount-hint">{amountHint()}</p> : null}
        </div>
        <div>
          <p className="iagent-field-label">{methodLabel}</p>
          <SegmentedControl role="radiogroup" label={methodLabel} value={method.id} onChange={setMethodId}
            className="iagent-methods" itemClassName="iagent-method-option" disabled={creating}
            options={available.map(({ id }) => {
              const key = iagentPaymentMethodKey(id);
              const alipay = key === "settings.iagent.payment.alipay";
              const wechat = key === "settings.iagent.payment.wxpay";
              const Icon = alipay ? IconSmartphone : wechat ? IconChat : IconCreditCard;
              return {
                value: id,
                label: <>
                  <span className="iagent-method-mark" data-method={alipay ? "alipay" : wechat ? "wechat" : undefined} aria-hidden>
                    <Icon size={14} />
                  </span>
                  <span className="iagent-method-name">{key ? t(key) : id}</span>
                </>,
              };
            })} />
        </div>
      </div>
      <div className="iagent-checkout-footer">
        {validAmount ? (
          <dl className="iagent-checkout-summary" aria-live="polite">
            <div>
              <dt>{t("settings.iagent.payment.payAmount")}</dt>
              <dd>{money(parsed)}</dd>
            </div>
            {bonus ? (
              <div className="iagent-checkout-bonus">
                <dt>{t("settings.iagent.payment.bonusCredit")}</dt>
                <dd>+{money(bonus.bonusAmount)} (+{percent(bonus.bonusPercent)})</dd>
              </div>
            ) : null}
            {method.feeRate > 0 ? (
              <div>
                <dt>{t("settings.iagent.payment.feeRate")}</dt>
                <dd>{percent(method.feeRate)}</dd>
              </div>
            ) : null}
            <div className="iagent-checkout-total">
              <dt>{t("settings.iagent.payment.estimatedCredit")}</dt>
              <dd>{money(parsed + (bonus?.bonusAmount ?? 0))}</dd>
            </div>
          </dl>
        ) : null}
        <Button type="submit" variant="primary" disabled={creating || !validAmount}>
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
      <form className="iagent-form iagent-redeem-form" onSubmit={(event) => void submit(event)} aria-busy={busy}>
        <div className="iagent-form-inline">
          <Field label={t("settings.iagent.payment.redeemCode")}>
            <Input value={code} onChange={(event) => setCode(event.target.value)} maxLength={256}
              placeholder={t("settings.iagent.payment.redeemPlaceholder")} autoComplete="off" disabled={busy} required />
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
