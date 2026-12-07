import { useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import type { IagentUsageSnapshot } from "@pi-desktop/shared";
import { formatIagentCost, formatIagentTokens } from "./iagent-format";
import type { iagentUsagePoints } from "./iagent-usage";

const viewWidth = 600;
const viewHeight = 140;

export function IagentUsageTrend({
  points, granularity,
}: {
  points: ReturnType<typeof iagentUsagePoints>;
  granularity: IagentUsageSnapshot["granularity"];
}) {
  const { t, i18n } = useTranslation();
  const [selected, setSelected] = useState<number>();
  if (!points.length) return <p className="iagent-message iagent-muted">{t("settings.iagent.usage.noTrend")}</p>;

  const locale = i18n.resolvedLanguage ?? i18n.language;
  const hourly = granularity === "hour";
  const axisDate = new Intl.DateTimeFormat(locale, hourly
    ? { hour: "numeric", minute: "2-digit" }
    : { month: "short", day: "numeric" });
  const detailDate = new Intl.DateTimeFormat(locale, hourly
    ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" });
  const ceiling = Math.max(...points.map((point) => point.actualCost), 0) || 1;
  const bucketWidth = viewWidth / points.length;
  const active = selected === undefined ? undefined : points[selected];
  const ticks = points.length > 2
    ? [points[0], points[Math.floor(points.length / 2)], points[points.length - 1]]
    : points;
  const activePosition = selected === undefined ? 0 : (selected + 0.5) / points.length;
  const tooltipAlign = activePosition < 0.25 ? "start" : activePosition > 0.75 ? "end" : "center";
  const cost = (value: number) => formatIagentCost(value, locale);

  function moveSelection(event: KeyboardEvent<HTMLDivElement>) {
    const direction = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!direction) return;
    event.preventDefault();
    setSelected((current) => Math.min(points.length - 1, Math.max(0, (current ?? 0) + direction)));
  }

  return (
    <div className="iagent-chart">
      <div className="iagent-chart-scale" aria-hidden>
        <span>{cost(ceiling)}</span>
        <span>{cost(ceiling / 2)}</span>
        <span>{cost(0)}</span>
      </div>
      <div className="iagent-chart-main">
        <div className="iagent-chart-plot" role="group" tabIndex={0}
          aria-label={t("settings.iagent.usage.chartLabel")}
          onFocus={() => setSelected((current) => current ?? points.length - 1)}
          onBlur={() => setSelected(undefined)}
          onPointerLeave={(event) => {
            if (document.activeElement !== event.currentTarget) setSelected(undefined);
          }}
          onKeyDown={moveSelection}>
          <svg className="iagent-trend-svg" viewBox={`0 0 ${viewWidth} ${viewHeight}`}
            preserveAspectRatio="none" aria-hidden>
            {[1, viewHeight / 2, viewHeight - 1].map((y) => (
              <line key={y} x1={0} y1={y} x2={viewWidth} y2={y} className="iagent-chart-grid-line" />
            ))}
            {points.map((point, index) => {
              const x = index * bucketWidth;
              const height = Math.max(0, point.actualCost) / ceiling * (viewHeight - 2);
              return (
                <g key={`${point.date}-${index}`} className={index === selected ? "iagent-chart-bucket active" : "iagent-chart-bucket"}>
                  <rect className="iagent-chart-bar" x={x + bucketWidth * 0.15} y={viewHeight - height - 1}
                    width={bucketWidth * 0.7} height={height} />
                  <rect className="iagent-chart-hit" x={x} y={0} width={bucketWidth} height={viewHeight}
                    onPointerEnter={() => setSelected(index)} />
                </g>
              );
            })}
          </svg>
          {active ? (
            <div className="iagent-chart-tooltip" role="status" data-align={tooltipAlign}
              style={{ left: `${activePosition * 100}%` }}>
              <span>{detailDate.format(active.time)}</span><strong>{cost(active.actualCost)}</strong>
            </div>
          ) : null}
        </div>
        <div className="iagent-chart-dates" aria-hidden>
          {ticks.map((point) => <span key={point.date}>{axisDate.format(point.time)}</span>)}
        </div>
      </div>
    </div>
  );
}

export function IagentUsageModels({ snapshot, locale }: { snapshot: IagentUsageSnapshot; locale: string }) {
  const { t } = useTranslation();
  const models = [...snapshot.models].sort((left, right) => right.actualCost - left.actualCost);
  const total = models.reduce((sum, model) => sum + Math.max(0, model.actualCost), 0);
  if (!models.length) return <p className="iagent-message iagent-muted">{t("settings.iagent.usage.noModels")}</p>;

  return (
    <ul className="iagent-model-costs">
      {models.map((model) => (
        <li key={model.model} className="iagent-model-cost">
          <div className="iagent-model-cost-head">
            <strong>{model.model}</strong>
            <span>{formatIagentCost(model.actualCost, locale)}</span>
          </div>
          <div className="iagent-model-cost-rail" aria-hidden>
            <span style={{ width: `${total ? Math.max(0, model.actualCost) / total * 100 : 0}%` }} />
          </div>
          <p className="iagent-muted">
            {t("settings.iagent.usage.requests", { count: model.requests })}
            {" · "}
            {t("settings.iagent.usage.tokenCount", { tokens: formatIagentTokens(model.totalTokens, locale) })}
          </p>
        </li>
      ))}
    </ul>
  );
}
