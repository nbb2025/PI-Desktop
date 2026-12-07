import { useTranslation } from "react-i18next";
import type { IagentPaymentOrder } from "@pi-desktop/shared";
import { IconArrowUpRight } from "../../components/icons";
import { Button } from "../../components/ui";
import { api } from "../../lib/api";
import { iagentOrderState, safeIagentHttpsUrl } from "./iagent-format";

export function IagentOrderActions({
  order, busy, onCancel, onOpenError,
}: {
  order: IagentPaymentOrder;
  busy: boolean;
  onCancel: () => void;
  onOpenError: () => void;
}) {
  const { t } = useTranslation();
  if (iagentOrderState(order.status) !== "pending") return null;
  const payUrl = safeIagentHttpsUrl(order.payUrl);
  return (
    <div className="iagent-actions">
      {payUrl ? (
        <Button type="button" size="sm" disabled={busy}
          onClick={() => void api.browserOpenExternal(payUrl).catch(onOpenError)}>
          {t("settings.iagent.payment.openPay")} <IconArrowUpRight size={12} />
        </Button>
      ) : null}
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
        {t("settings.iagent.payment.cancelOrder")}
      </Button>
    </div>
  );
}
