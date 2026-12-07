import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui";
import { iagentQrSvg } from "./iagent-format";

export function IagentQr({ value, label }: { value?: string; label: string }) {
  const qr = useMemo(() => iagentQrSvg(value), [value]);
  if (!qr) return null;
  return (
    <svg className="iagent-qr" viewBox={`0 0 ${qr.size} ${qr.size}`}
      role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={qr.size} height={qr.size} />
      <path d={qr.path} />
    </svg>
  );
}

export function IagentQueryState({
  state,
  error,
  retry,
}: {
  state: "loading" | "error";
  error: string;
  retry?: () => void;
}) {
  const { t } = useTranslation();
  return state === "loading" ? (
    <p className="iagent-message" role="status">{t("common.loading")}</p>
  ) : (
    <div className="iagent-message iagent-actions">
      <span role="alert">{error}</span>
      {retry ? <Button type="button" size="sm" onClick={retry}>{t("errors.action.retry")}</Button> : null}
    </div>
  );
}
