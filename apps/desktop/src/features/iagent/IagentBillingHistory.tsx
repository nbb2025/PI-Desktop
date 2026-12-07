import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { IagentPaymentOrder, IagentUsageLog } from "@pi-desktop/shared";
import { IconChevronLeft, IconChevronRight } from "../../components/icons";
import { Badge, Button, SegmentedControl } from "../../components/ui";
import { api } from "../../lib/api";
import { useAppStore } from "../../stores/app-store";
import { SettingsCard } from "../settings/primitives";
import {
  formatIagentCost,
  formatIagentDate,
  formatIagentDuration,
  formatIagentMoney,
  formatIagentTokens,
  iagentOrderState,
  iagentPaymentMethodKey,
} from "./iagent-format";
import { IagentOrderActions } from "./IagentOrderActions";
import { IagentQueryState } from "./IagentUi";
import { useIagentQuery } from "./useIagentQuery";

const pageSize = 15;
const historyKeys = { logs: "settings.iagent.usage.logs", orders: "settings.iagent.usage.orders" } as const;

function UsageTable({ items, locale }: { items: IagentUsageLog[]; locale: string }) {
  const { t } = useTranslation();
  const number = new Intl.NumberFormat(locale);
  const tokenPair = (key: string, count: number) => (
    <span title={number.format(count)}>
      <span className="iagent-muted">{t(key)}</span>{" "}{formatIagentTokens(count, locale)}
    </span>
  );

  return (
    <div className="iagent-table-scroll" tabIndex={0} role="region" aria-label={t("settings.iagent.usage.logs")}>
      <table className="iagent-table">
        <thead>
          <tr>
            <th scope="col">{t("settings.iagent.usage.model")}</th>
            <th scope="col">{t("settings.iagent.usage.tokens")}</th>
            <th scope="col">{t("settings.iagent.usage.cost")}</th>
            <th scope="col">{t("settings.iagent.usage.duration")}</th>
            <th scope="col">{t("settings.iagent.usage.createdAt")}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((log) => (
            <tr key={log.id}>
              <th scope="row">{log.model}</th>
              <td>
                <div className="iagent-token-pairs">
                  {tokenPair("settings.iagent.usage.inputTokens", log.inputTokens)}
                  {tokenPair("settings.iagent.usage.outputTokens", log.outputTokens)}
                </div>
                {log.cacheReadTokens !== undefined || log.cacheCreationTokens !== undefined ? (
                  <div className="iagent-token-pairs">
                    {log.cacheReadTokens !== undefined ? tokenPair("settings.iagent.usage.cacheRead", log.cacheReadTokens) : null}
                    {log.cacheCreationTokens !== undefined ? tokenPair("settings.iagent.usage.cacheWrite", log.cacheCreationTokens) : null}
                  </div>
                ) : null}
              </td>
              <td className="iagent-table-number">{formatIagentCost(log.actualCost, locale)}</td>
              <td className="iagent-table-number">{formatIagentDuration(log.durationMs, locale)}</td>
              <td>{formatIagentDate(log.createdAt, locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OrderTable({ items, locale, busy, onCancel, onOpenError }: {
  items: IagentPaymentOrder[];
  locale: string;
  busy: boolean;
  onCancel: (order: IagentPaymentOrder) => void;
  onOpenError: () => void;
}) {
  const { t } = useTranslation();
  const hasPending = items.some((item) => iagentOrderState(item.status) === "pending");
  return (
    <div className="iagent-table-scroll" tabIndex={0} role="region" aria-label={t("settings.iagent.usage.orders")}>
      <table className="iagent-table">
        <thead>
          <tr>
            <th scope="col">{t("settings.iagent.usage.orderNumber")}</th>
            <th scope="col">{t("settings.iagent.usage.orderAmount")}</th>
            <th scope="col">{t("settings.iagent.payment.method")}</th>
            <th scope="col">{t("settings.iagent.usage.orderStatus")}</th>
            <th scope="col">{t("settings.iagent.usage.createdAt")}</th>
            {hasPending ? <th scope="col"><span className="sr-only">{t("settings.iagent.usage.orderActions")}</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {items.map((order) => {
            const state = iagentOrderState(order.status);
            const method = iagentPaymentMethodKey(order.paymentType);
            return (
              <tr key={order.id}>
                <th scope="row">{order.outTradeNo}</th>
                <td className="iagent-table-number">
                  {formatIagentMoney(order.amount, locale)}
                  {order.payAmount !== undefined ? (
                    <small>{t("settings.iagent.payment.payTotal", {
                      amount: formatIagentMoney(order.payAmount, locale, order.currency ?? "CNY"),
                    })}</small>
                  ) : null}
                </td>
                <td>{method ? t(method) : order.paymentType || "—"}</td>
                <td>
                  <Badge tone={state === "paid" ? "success" : state === "pending" ? "warning" : "neutral"}>
                    {t(`settings.iagent.payment.states.${state}`)}
                  </Badge>
                </td>
                <td>{formatIagentDate(order.createdAt, locale)}</td>
                {hasPending ? (
                  <td>
                    <IagentOrderActions order={order} busy={busy} onCancel={() => onCancel(order)} onOpenError={onOpenError} />
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function IagentBillingHistory({ locale }: { locale: string }) {
  const { t } = useTranslation();
  const anchor = useAppStore((state) => state.settingsAnchor);
  const [seenAnchor, setSeenAnchor] = useState<string | null>(null);
  const [kind, setKind] = useState<keyof typeof historyKeys>("logs");
  if (anchor !== seenAnchor) {
    setSeenAnchor(anchor);
    if (anchor === historyKeys.orders) setKind("orders");
    if (anchor === historyKeys.logs) setKind("logs");
  }
  const [pages, setPages] = useState({ logs: 1, orders: 1 });
  const [canceling, setCanceling] = useState(false);
  const [error, setError] = useState<string>();
  const [canceled, setCanceled] = useState(false);
  const cancelInFlight = useRef(false);
  const page = pages[kind];
  const load = useCallback(async () => kind === "logs"
    ? { kind, page: await api.iagentUsageLogs({ page, pageSize }) }
    : { kind, page: await api.iagentBillingOrders({ page, pageSize }) }, [kind, page]);
  const { result, reload } = useIagentQuery(load);

  async function cancelOrder(order: IagentPaymentOrder) {
    if (cancelInFlight.current) return;
    cancelInFlight.current = true;
    setCanceling(true);
    setCanceled(false);
    setError(undefined);
    try {
      await api.iagentBillingCancelOrder(order.id);
      setCanceled(true);
    } catch {
      setError("settings.iagent.payment.cancelError");
    } finally {
      reload();
      cancelInFlight.current = false;
      setCanceling(false);
    }
  }

  function goToPage(next: number) {
    setPages((previous) => ({ ...previous, [kind]: next }));
    setError(undefined);
    setCanceled(false);
  }

  const history = result.status === "ready" ? result.data : undefined;
  return (
    <div data-settings-anchor={historyKeys[kind]}>
      <SettingsCard title={t("settings.iagent.usage.history")} action={
        <SegmentedControl role="group" label={t("settings.iagent.usage.history")} value={kind} onChange={setKind}
          options={[
            { value: "logs", label: t(historyKeys.logs) },
            { value: "orders", label: t(historyKeys.orders) },
          ]} />
      }>
        {result.status !== "ready" ? (
          <IagentQueryState state={result.status} error={t("settings.iagent.usage.historyError")} retry={reload} />
        ) : history?.page.items.length ? (
          history.kind === "logs" ? <UsageTable items={history.page.items} locale={locale} /> : (
            <OrderTable items={history.page.items} locale={locale} busy={canceling}
              onCancel={(order) => void cancelOrder(order)}
              onOpenError={() => { setCanceled(false); setError("settings.iagent.payment.openError"); }} />
          )
        ) : (
          <p className="iagent-message iagent-muted">
            {t(kind === "logs" ? "settings.iagent.usage.noLogs" : "settings.iagent.usage.noOrders")}
          </p>
        )}
        {kind === "orders" && error ? <p className="iagent-message iagent-error" role="alert">{t(error)}</p> : null}
        {kind === "orders" && canceled ? <p className="iagent-message iagent-success" role="status">
          {t("settings.iagent.payment.states.canceled")}
        </p> : null}
        {history && (page > 1 || history.page.pages > 1) ? (
          <div className="iagent-pagination">
            <span>{t("settings.iagent.usage.pagination", {
              page: history.page.page, pages: Math.max(1, history.page.pages),
            })}</span>
            <div className="iagent-actions">
              <Button type="button" size="sm" disabled={page <= 1 || canceling} onClick={() => goToPage(page - 1)}>
                <IconChevronLeft size={13} /> {t("settings.iagent.usage.previous")}
              </Button>
              <Button type="button" size="sm" disabled={page >= history.page.pages || canceling} onClick={() => goToPage(page + 1)}>
                {t("settings.iagent.usage.next")} <IconChevronRight size={13} />
              </Button>
            </div>
          </div>
        ) : null}
      </SettingsCard>
    </div>
  );
}
