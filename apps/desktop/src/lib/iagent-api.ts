import {
  IPC,
  type IagentBillingCheckout,
  type IagentImageSelection,
  type IagentLoginResult,
  type IagentPageQuery,
  type IagentPaymentOrder,
  type IagentPaymentOrdersPage,
  type IagentProfile,
  type IagentRedeemResult,
  type IagentRemoteAction,
  type IagentRemoteStatus,
  type IagentRemoteUpdate,
  type IagentStatus,
  type IagentTotpIdentity,
  type IagentTotpSetup,
  type IagentTotpStatus,
  type IagentTotpVerificationMethod,
  type IagentUpdate,
  type IagentUsageLogsPage,
  type IagentUsageLogsQuery,
  type IagentUsageSnapshot,
  type IagentUsageSnapshotQuery,
  type IagentUsageStats,
} from "@pi-desktop/shared";

export function createIagentApi(invoke: <T>(channel: string, ...args: unknown[]) => Promise<T>) {
  return {
    iagentRemoteStatus: () => invoke<IagentRemoteUpdate | null>(IPC.invoke.iagentRemoteStatus),
    iagentRemoteAction: (action: IagentRemoteAction) => invoke<IagentRemoteStatus>(IPC.invoke.iagentRemoteAction, action),
    onIagentRemoteChanged: (listener: (event: IagentRemoteUpdate) => void) => {
      if (!window.piDesktop) return () => {};
      return window.piDesktop.on(IPC.event.iagentRemoteChanged, (payload) => listener(payload as IagentRemoteUpdate));
    },
    iagentStatus: () => invoke<IagentStatus>(IPC.invoke.iagentStatus),
    iagentLogin: (email: string, password: string) =>
      invoke<IagentLoginResult>(IPC.invoke.iagentLogin, { email, password }),
    iagentConfirm: (challengeId: string, code: string) =>
      invoke<IagentStatus>(IPC.invoke.iagentConfirm, { challengeId, code }),
    iagentLogout: () => invoke<IagentStatus>(IPC.invoke.iagentLogout),
    iagentRefresh: () => invoke<IagentStatus>(IPC.invoke.iagentRefresh),
    iagentSetImageModel: (accountId: number, choice: Pick<IagentImageSelection, "groupId" | "model"> | null) =>
      invoke<IagentImageSelection | null>(IPC.invoke.iagentSetImageModel, { accountId, choice }),
    onIagentChanged: (listener: (update: IagentUpdate) => void) => {
      if (!window.piDesktop?.on) return () => undefined;
      return window.piDesktop.on(IPC.event.iagentChanged, (payload) => listener(payload as IagentUpdate));
    },
    iagentProfile: () => invoke<IagentProfile>(IPC.invoke.iagentProfile),
    iagentTotpStatus: () => invoke<IagentTotpStatus>(IPC.invoke.iagentTotpStatus),
    iagentTotpMethod: () => invoke<IagentTotpVerificationMethod>(IPC.invoke.iagentTotpMethod),
    iagentTotpSendCode: () => invoke<{ success: boolean }>(IPC.invoke.iagentTotpSendCode),
    iagentTotpSetup: (identity: IagentTotpIdentity) => invoke<IagentTotpSetup>(IPC.invoke.iagentTotpSetup, identity),
    iagentTotpEnable: (code: string, setupToken: string) =>
      invoke<{ success: boolean }>(IPC.invoke.iagentTotpEnable, { code, setupToken }),
    iagentTotpDisable: (identity: IagentTotpIdentity) =>
      invoke<{ success: boolean }>(IPC.invoke.iagentTotpDisable, identity),
    iagentUsageStats: () => invoke<IagentUsageStats>(IPC.invoke.iagentUsageStats),
    iagentUsageSnapshot: (query?: IagentUsageSnapshotQuery) =>
      invoke<IagentUsageSnapshot>(IPC.invoke.iagentUsageSnapshot, query),
    iagentUsageLogs: (query?: IagentUsageLogsQuery) => invoke<IagentUsageLogsPage>(IPC.invoke.iagentUsageLogs, query),
    iagentBillingCheckout: () => invoke<IagentBillingCheckout>(IPC.invoke.iagentBillingCheckout),
    iagentBillingOrders: (query?: IagentPageQuery) => invoke<IagentPaymentOrdersPage>(IPC.invoke.iagentBillingOrders, query),
    iagentBillingCreateOrder: (amount: number, paymentMethod: string) =>
      invoke<IagentPaymentOrder>(IPC.invoke.iagentBillingCreateOrder, { amount, paymentMethod }),
    iagentBillingOrderStatus: (orderId: number) => invoke<IagentPaymentOrder>(IPC.invoke.iagentBillingOrderStatus, orderId),
    iagentBillingCancelOrder: (orderId: number) =>
      invoke<{ message: string }>(IPC.invoke.iagentBillingCancelOrder, orderId),
    iagentRedeem: (code: string) => invoke<IagentRedeemResult>(IPC.invoke.iagentRedeem, code),
  };
}
