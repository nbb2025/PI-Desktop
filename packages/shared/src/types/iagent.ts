import type { SessionThinkingLevel, ThinkingLevel } from "./models.js";

export const IAGENT_ORIGIN = "https://ai.iagent.dev";
export const IAGENT_PROVIDER_PREFIX = "iagent:";

export function isIagentProvider(id: string): boolean {
  return id.startsWith(IAGENT_PROVIDER_PREFIX);
}

/** A pre-match session may have saved off before it had a reasoning ladder. */
export function iagentThinkingLevel(level: SessionThinkingLevel, supported: readonly ThinkingLevel[]): SessionThinkingLevel {
  return level === "off" && supported.length > 0 && !supported.includes("off") ? "omit" : level;
}

/** Standard iAgent chat prices after the signed-in account's group rate. */
export type IagentChatPrice = {
  source: "effective" | "reference";
  unit: "million-tokens" | "request";
  tiers: Array<{
    label?: string;
    minTokens?: number;
    maxTokens?: number | null;
    input?: number;
    output?: number;
    request?: number;
  }>;
};

export type IagentImageSelection = {
  accountId: number;
  groupId: number;
  model: string;
};

export type IagentImageOption = { groupId: number; group: string; model: string; rate?: number };

export type IagentStatus = {
  account?: { id: number; email: string };
  balance?: number;
  frozenBalance?: number;
  username?: string;
  totpEnabled?: boolean;
  sync: "idle" | "ready" | "stale" | "expired";
  syncedAt?: number;
  groups: { id: string; name: string; models: number }[];
  image?: { group: string; model: string };
  imageModels?: IagentImageOption[];
};

export type IagentProfile = {
  id: number;
  email: string;
  username: string;
  avatarUrl?: string | null;
  role: string;
  balance: number;
  frozenBalance?: number;
  status: string;
  createdAt: string;
};

export type IagentTotpStatus = {
  enabled: boolean;
  enabledAt?: number;
  featureEnabled: boolean;
};

export type IagentTotpVerificationMethod = "email" | "password";
export type IagentTotpIdentity = { emailCode: string } | { password: string };
export type IagentTotpSetup = {
  secret: string;
  qrCodeUrl: string;
  setupToken: string;
  countdown: number;
};

export type IagentUsageStats = {
  totalRequests: number;
  totalTokens: number;
  totalActualCost: number;
  todayRequests: number;
  todayTokens: number;
  todayActualCost: number;
  averageDurationMs: number;
  rpm: number;
  tpm: number;
};

export type IagentUsageTrendPoint = {
  date: string;
  requests: number;
  totalTokens: number;
  actualCost: number;
};

export type IagentUsageModelStat = {
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  actualCost: number;
};

export type IagentUsageSnapshotQuery = {
  granularity?: "hour" | "day";
  startDate?: string;
  endDate?: string;
};

export type IagentUsageSnapshot = {
  generatedAt: string;
  startDate: string;
  endDate: string;
  granularity: "hour" | "day";
  trend: IagentUsageTrendPoint[];
  models: IagentUsageModelStat[];
};

export type IagentUsageLog = {
  id: number;
  requestId: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens?: number;
  cacheReadTokens?: number;
  totalTokens: number;
  actualCost: number;
  durationMs: number | null;
  stream: boolean;
  createdAt: string;
  groupName?: string;
};

export type IagentPageQuery = { page?: number; pageSize?: number };
export type IagentUsageLogsQuery = IagentPageQuery & { model?: string };

export type IagentUsageLogsPage = {
  items: IagentUsageLog[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
};

export type IagentPaymentMethodLimit = {
  id: string;
  currency: string;
  singleMin: number;
  singleMax: number;
  feeRate: number;
  available: boolean;
  dailyLimit?: number;
  dailyRemaining?: number;
};

export type IagentBillingCheckout = {
  enabled: boolean;
  balanceDisabled?: boolean;
  globalMin: number;
  globalMax: number;
  balanceRechargeMultiplier?: number;
  rechargeBonusTiers?: Array<{ minAmount: number; bonusPercent: number }>;
  rechargeBonusNotice?: string;
  methods: IagentPaymentMethodLimit[];
};

export type IagentPaymentOrder = {
  id: number;
  outTradeNo: string;
  amount: number;
  payAmount?: number;
  bonusAmount?: number;
  feeRate?: number;
  currency?: string;
  status: string;
  paymentType?: string;
  payUrl?: string;
  qrCode?: string;
  createdAt?: string;
  expiresAt?: string;
  paidAt?: string | null;
  completedAt?: string | null;
};

export type IagentPaymentOrdersPage = {
  items: IagentPaymentOrder[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
};

export type IagentRedeemResult = {
  id: number;
  code: string;
  type: string;
  value: number;
  status: string;
  balance?: number;
};

export type IagentLoginResult =
  | { requiresTwoFactor: true; challengeId: string }
  | { requiresTwoFactor: false; status: IagentStatus };

export type IagentUpdate = { status: IagentStatus; catalogChanged: boolean };

export type IagentRemoteStatus = {
  enabled: boolean;
  allowRemoteDesktopApprovals: boolean;
  state: "disabled" | "connecting" | "ready" | "reconnecting" | "error" | "revoked";
  deviceName: string;
  deviceId?: string;
  peers?: number;
  cleanupPending?: boolean;
};

export type IagentRemoteUpdate = { ownerId: number; status: IagentRemoteStatus };

export type IagentRemoteAction =
  | { ownerId: number; kind: "enable"; enabled: boolean }
  | { ownerId: number; kind: "desktop-approvals"; allowed: boolean }
  | { ownerId: number; kind: "retry" | "disconnect" };
