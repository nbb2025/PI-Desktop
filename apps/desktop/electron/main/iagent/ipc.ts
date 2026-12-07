import { ErrorCodes, IPC } from "@pi-desktop/shared";
import type { IpcRegistrar } from "../ipc/types";
import type { IagentIntegration } from "./integration";

export function registerIagentIpc(registrar: IpcRegistrar, iagent: IagentIntegration) {
  const handle = <Input>(channel: string, action: (input: Input) => Promise<unknown>) => {
    registrar.handleWithEvent(channel, async (event, input: Input) => {
      registrar.assertMainWindowSender(event);
      if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
        event.senderFrame.url !== event.sender.getURL()) {
        throw Object.assign(new Error("iAgent requires the Main window"), { errorCode: ErrorCodes.PERMISSION_DENIED });
      }
      return action(input);
    });
  };
  handle(IPC.invoke.iagentRemoteStatus, iagent.remoteStatus);
  handle(IPC.invoke.iagentRemoteAction, iagent.remoteAction);
  handle(IPC.invoke.iagentStatus, () => iagent.status());
  handle(IPC.invoke.iagentLogin, iagent.login);
  handle(IPC.invoke.iagentConfirm, iagent.confirm);
  handle(IPC.invoke.iagentLogout, iagent.logout);
  handle(IPC.invoke.iagentRefresh, () => iagent.refresh(true));
  handle(IPC.invoke.iagentSetImageModel, iagent.setImageModel);

  const services = iagent.accountServices;
  handle(IPC.invoke.iagentProfile, services.profile);
  handle(IPC.invoke.iagentTotpStatus, services.totpStatus);
  handle(IPC.invoke.iagentTotpMethod, services.totpMethod);
  handle(IPC.invoke.iagentTotpSendCode, services.totpSendCode);
  handle(IPC.invoke.iagentTotpSetup, services.totpSetup);
  handle(IPC.invoke.iagentTotpEnable, services.totpEnable);
  handle(IPC.invoke.iagentTotpDisable, services.totpDisable);
  handle(IPC.invoke.iagentUsageStats, services.usageStats);
  handle(IPC.invoke.iagentUsageSnapshot, services.usageSnapshot);
  handle(IPC.invoke.iagentUsageLogs, services.usageLogs);
  handle(IPC.invoke.iagentBillingCheckout, services.billingCheckout);
  handle(IPC.invoke.iagentBillingOrders, services.billingOrders);
  handle(IPC.invoke.iagentBillingCreateOrder, services.billingCreateOrder);
  handle(IPC.invoke.iagentBillingOrderStatus, services.billingOrderStatus);
  handle(IPC.invoke.iagentBillingCancelOrder, services.billingCancelOrder);
  handle(IPC.invoke.iagentRedeem, services.redeem);
}
