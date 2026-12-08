import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconActivity } from "../../../components/icons";
import { Button, cx, Panel, SegmentedControl } from "../../../components/ui";
import { api } from "../../../lib/api";
import { useAppStore } from "../../../stores/app-store";
import {
  connectedIagentAccount,
  formatIagentCost,
  formatIagentDuration,
  formatIagentMoney,
  formatIagentTokens,
} from "../../iagent/iagent-format";
import { iagentUsagePoints, iagentUsageWindow, type IagentUsageRange } from "../../iagent/iagent-usage";
import { IagentBillingHistory } from "../../iagent/IagentBillingHistory";
import { IagentQueryState } from "../../iagent/IagentUi";
import { IagentUsageModels, IagentUsageTrend } from "../../iagent/IagentUsageTrend";
import { useIagentQuery } from "../../iagent/useIagentQuery";
import { useIagentStatus } from "../../iagent/useIagentStatus";
import { SettingsCard } from "../primitives";

function SignedInBilling({ balance }: { balance?: number }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const [range, setRange] = useState<IagentUsageRange>("7d");
  const statsQuery = useIagentQuery(api.iagentUsageStats);
  const loadSnapshot = useCallback(async () => {
    const { query, start, end } = iagentUsageWindow(range);
    const snapshot = await api.iagentUsageSnapshot(query);
    return { snapshot, points: iagentUsagePoints(snapshot, start, end) };
  }, [range]);
  const { result, reload } = useIagentQuery(loadSnapshot);
  const stats = statsQuery.result.status === "ready" ? statsQuery.result.data : undefined;
  const cost = (amount: number) => formatIagentCost(amount, locale);
  const tokens = (amount: number) => formatIagentTokens(amount, locale);
  const metrics = [
    { label: "settings.iagent.balance", value: formatIagentMoney(balance, locale) },
    {
      label: "settings.iagent.usage.todayCost",
      value: stats ? cost(stats.todayActualCost) : "—",
      detail: stats && t("settings.iagent.usage.requests", { count: stats.todayRequests }),
    },
    {
      label: "settings.iagent.usage.totalCost",
      value: stats ? cost(stats.totalActualCost) : "—",
      detail: stats && t("settings.iagent.usage.requests", { count: stats.totalRequests }),
    },
    {
      label: "settings.iagent.usage.todayTotalTokens",
      value: stats ? `${tokens(stats.todayTokens)} / ${tokens(stats.totalTokens)}` : "—",
      detail: stats && t("settings.iagent.usage.avgLatency", { time: formatIagentDuration(stats.averageDurationMs, locale) }),
    },
  ];
  const modelsCaption = result.status === "ready" && range === "24h"
    ? t("settings.iagent.usage.modelCalendarRange", {
      start: result.data.snapshot.startDate, end: result.data.snapshot.endDate,
    })
    : undefined;

  return (
    <div className="settings-stack iagent-settings">
      <div className="iagent-kpis" aria-busy={statsQuery.result.status === "loading"}>
        {metrics.map((metric) => (
          <Panel key={metric.label} className={cx("iagent-kpi", metric.label === "settings.iagent.balance" && "iagent-kpi-balance")}>
            <dl>
              <dt>{t(metric.label)}</dt>
              <dd>{metric.value}</dd>
            </dl>
            {metric.detail ? <span className="iagent-muted">{metric.detail}</span> : null}
          </Panel>
        ))}
      </div>
      {statsQuery.result.status === "error" ? (
        <IagentQueryState state="error" error={t("settings.iagent.usage.statsError")} retry={statsQuery.reload} />
      ) : null}
      <SettingsCard title={t("settings.iagent.usage.trend")} action={
        <SegmentedControl role="group" label={t("settings.iagent.usage.range")} value={range} onChange={setRange}
          className="iagent-usage-range"
          options={[
            { value: "24h", label: t("settings.iagent.usage.last24Hours") },
            { value: "7d", label: t("settings.iagent.usage.last7Days") },
            { value: "30d", label: t("settings.iagent.usage.last30Days") },
          ]} />
      }>
        {result.status === "ready" ? (
          <IagentUsageTrend key={range} points={result.data.points} granularity={result.data.snapshot.granularity} />
        ) : (
          <IagentQueryState state={result.status} error={t("settings.iagent.usage.trendError")} retry={reload} />
        )}
      </SettingsCard>
      {result.status === "ready" ? (
        <SettingsCard title={t("settings.iagent.usage.models")} caption={modelsCaption}>
          <IagentUsageModels snapshot={result.data.snapshot} locale={locale} />
        </SettingsCard>
      ) : null}
      <IagentBillingHistory locale={locale} />
    </div>
  );
}

export function IagentBillingSettings() {
  const { t } = useTranslation();
  const openSettings = useAppStore((s) => s.openSettings);
  const { status, loading, refresh } = useIagentStatus();
  const owner = connectedIagentAccount(status);
  if (!status) {
    return <IagentQueryState state={loading ? "loading" : "error"}
      error={t("settings.iagent.accountError")} retry={() => void refresh()} />;
  }
  if (!owner) {
    return (
      <Panel className="iagent-billing-empty">
        <span className="iagent-empty-icon" aria-hidden><IconActivity size={18} /></span>
        <p>{t("settings.iagent.usage.signInPrompt")}</p>
        <Button type="button" variant="primary" onClick={() => openSettings("account")}>
          {t("settings.iagent.signIn")}
        </Button>
      </Panel>
    );
  }
  return <SignedInBilling key={owner.id} balance={status.balance} />;
}
