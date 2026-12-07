import { randomUUID } from "node:crypto";
import {
  ErrorCodes, IAGENT_ORIGIN,
  type IagentBillingCheckout, type IagentPaymentMethodLimit, type IagentPaymentOrder, type IagentPaymentOrdersPage,
  type IagentProfile, type IagentRedeemResult, type IagentStatus, type IagentTotpSetup, type IagentTotpStatus,
  type IagentTotpVerificationMethod, type IagentUsageLog, type IagentUsageLogsPage, type IagentUsageModelStat,
  type IagentUsageSnapshot, type IagentUsageStats, type IagentUsageTrendPoint,
} from "@pi-desktop/shared";
import { type IagentAccount, IagentHttpError, type IagentSession } from "./account.ts";
import { validId } from "./catalog.ts";

type JsonObject = Record<string, unknown>;
type AccountSummary = Pick<IagentStatus, "balance" | "frozenBalance" | "username" | "totpEnabled">;
type AccountState = {
  summary: AccountSummary;
  profileRead: number;
  profileApplied: number;
  totpRevision: number;
  totpMutation: Promise<unknown>;
};

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function invalidResponse(): never {
  throw new Error("Invalid iAgent account response");
}

function object(value: unknown): JsonObject {
  return isObject(value) ? value : invalidResponse();
}

function string(value: unknown): string {
  return typeof value === "string" ? value : invalidResponse();
}

function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : invalidResponse();
}

function boolean(value: unknown): boolean {
  return typeof value === "boolean" ? value : invalidResponse();
}

function optional<T>(value: unknown, parse: (input: unknown) => T): T | undefined {
  return value == null ? undefined : parse(value);
}

function list<T>(value: unknown, parse: (input: unknown) => T): T[] {
  return Array.isArray(value) ? value.map(parse) : invalidResponse();
}

function page<T>(value: unknown, mapItem: (item: unknown) => T) {
  const data = object(value);
  return {
    items: list(data.items ?? [], mapItem),
    total: number(data.total),
    page: number(data.page),
    pageSize: number(data.page_size),
    pages: number(data.pages),
  };
}

function mapProfile(data: JsonObject): IagentProfile {
  return {
    id: number(data.id),
    email: string(data.email),
    username: string(data.username),
    avatarUrl: data.avatar_url === null ? null : optional(data.avatar_url, string),
    role: string(data.role),
    balance: number(data.balance),
    frozenBalance: optional(data.frozen_balance, number),
    status: string(data.status),
    createdAt: string(data.created_at),
  };
}

function mapUsageStats(data: JsonObject): IagentUsageStats {
  return {
    totalRequests: number(data.total_requests),
    totalTokens: number(data.total_tokens),
    totalActualCost: number(data.total_actual_cost),
    todayRequests: number(data.today_requests),
    todayTokens: number(data.today_tokens),
    todayActualCost: number(data.today_actual_cost),
    averageDurationMs: number(data.average_duration_ms),
    rpm: number(data.rpm),
    tpm: number(data.tpm),
  };
}

function mapTrendPoint(value: unknown): IagentUsageTrendPoint {
  const data = object(value);
  return {
    date: string(data.date),
    requests: number(data.requests),
    totalTokens: number(data.total_tokens),
    actualCost: number(data.actual_cost),
  };
}

function mapModelStat(value: unknown): IagentUsageModelStat {
  const data = object(value);
  return {
    model: string(data.model),
    requests: number(data.requests),
    inputTokens: number(data.input_tokens),
    outputTokens: number(data.output_tokens),
    totalTokens: number(data.total_tokens),
    actualCost: number(data.actual_cost),
  };
}

function mapSnapshot(data: JsonObject): IagentUsageSnapshot {
  if (data.granularity !== "hour" && data.granularity !== "day") invalidResponse();
  return {
    generatedAt: string(data.generated_at),
    startDate: string(data.start_date),
    endDate: string(data.end_date),
    granularity: data.granularity,
    trend: list(data.trend ?? [], mapTrendPoint),
    models: list(data.models ?? [], mapModelStat),
  };
}

function mapUsageLog(value: unknown): IagentUsageLog {
  const data = object(value);
  const inputTokens = number(data.input_tokens);
  const outputTokens = number(data.output_tokens);
  const cacheCreationTokens = optional(data.cache_creation_tokens, number);
  const cacheReadTokens = optional(data.cache_read_tokens, number);
  return {
    id: number(data.id),
    requestId: string(data.request_id),
    model: string(data.model),
    inputTokens,
    outputTokens,
    cacheCreationTokens,
    cacheReadTokens,
    totalTokens: optional(data.total_tokens, number) ??
      (inputTokens + outputTokens + (cacheCreationTokens ?? 0) + (cacheReadTokens ?? 0)),
    actualCost: number(data.actual_cost),
    durationMs: optional(data.duration_ms, number) ?? null,
    stream: boolean(data.stream),
    createdAt: string(data.created_at),
    groupName: optional(data.group_name ?? optional(data.group, object)?.name, string),
  };
}

function mapMethod(id: string, value: unknown, globalFeeRate?: number): IagentPaymentMethodLimit {
  const data = object(value);
  return {
    id,
    currency: optional(data.currency, string) || "CNY",
    singleMin: number(data.single_min),
    singleMax: number(data.single_max),
    feeRate: globalFeeRate ?? optional(data.fee_rate, number) ?? 0,
    available: optional(data.available, boolean) ?? true,
    dailyLimit: optional(data.daily_limit, number),
    dailyRemaining: optional(data.daily_remaining, number),
  };
}

function mapCheckout(data: JsonObject): IagentBillingCheckout {
  const globalMin = number(data.global_min ?? data.min_amount);
  const globalMax = number(data.global_max ?? data.max_amount);
  const globalFeeRate = optional(data.recharge_fee_rate, number);
  const methods = isObject(data.methods)
    ? Object.entries(data.methods).map(([id, method]) => mapMethod(id, method, globalFeeRate))
    : Array.from(new Set(list(data.enabled_payment_types ?? [], string)), (id) => ({
      id, currency: "CNY", singleMin: globalMin, singleMax: globalMax,
      feeRate: globalFeeRate ?? 0, available: true,
    }));
  return {
    enabled: optional(data.enabled, boolean) !== false && optional(data.payment_enabled, boolean) !== false,
    balanceDisabled: optional(data.balance_disabled, boolean),
    globalMin,
    globalMax,
    balanceRechargeMultiplier: optional(data.balance_recharge_multiplier, number),
    rechargeBonusTiers: optional(data.recharge_bonus_tiers, (tiers) => list(tiers, (value) => {
      const tier = object(value);
      return { minAmount: number(tier.min_amount), bonusPercent: number(tier.bonus_percent) };
    })),
    rechargeBonusNotice: optional(data.recharge_bonus_notice, string),
    methods,
  };
}

function paymentUrl(value: unknown): string | undefined {
  const url = typeof value === "string" ? URL.parse(value) : null;
  if (url?.protocol === "https:" && !url.username && !url.password) return url.href;
}

function mapOrder(value: unknown): IagentPaymentOrder {
  const data = object(value);
  const id = data.order_id ?? data.id;
  if (!validId(id)) invalidResponse();
  return {
    id,
    outTradeNo: string(data.out_trade_no),
    amount: number(data.amount),
    payAmount: optional(data.pay_amount, number),
    bonusAmount: optional(data.bonus_amount, number),
    feeRate: optional(data.fee_rate, number),
    currency: optional(data.currency, string),
    status: string(data.status),
    paymentType: optional(data.payment_type ?? data.payment_method, string),
    payUrl: paymentUrl(data.pay_url),
    qrCode: optional(data.qr_code, string),
    createdAt: optional(data.created_at, string),
    expiresAt: optional(data.expires_at, string),
    paidAt: data.paid_at === null ? null : optional(data.paid_at, string),
    completedAt: data.completed_at === null ? null : optional(data.completed_at, string),
  };
}

function invalidInput(field: string): never {
  throw Object.assign(new Error(`Invalid iAgent ${field}`), { errorCode: ErrorCodes.INVALID_ARGUMENT });
}

function inputObject(value: unknown): JsonObject {
  return isObject(value) ? value : invalidInput("request");
}

function trimmedInput(value: unknown, maxLength: number, field: string): string {
  if (typeof value !== "string" || value.length > maxLength || !value.trim() || /\p{Cc}/u.test(value.trim())) {
    invalidInput(field);
  }
  return value.trim();
}

function identity(input: unknown) {
  const { emailCode, password } = inputObject(input);
  if (password === undefined) return { email_code: trimmedInput(emailCode, 64, "email code") };
  if (emailCode !== undefined || typeof password !== "string" || !password || password.length > 4096) {
    invalidInput("verification identity");
  }
  return { password };
}

function calendarDate(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) {
    invalidInput("usage date");
  }
  const date = new Date(value + "T00:00:00Z");
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) invalidInput("usage date");
  return value;
}

function snapshotQuery(value: unknown): URLSearchParams {
  const input = value === undefined ? {} : inputObject(value);
  if (Object.keys(input).some((key) => !["granularity", "startDate", "endDate"].includes(key))) {
    invalidInput("usage snapshot query");
  }
  const { granularity = "day", startDate, endDate } = input;
  if (granularity !== "hour" && granularity !== "day") invalidInput("usage granularity");
  const start = startDate === undefined ? undefined : calendarDate(startDate);
  const end = endDate === undefined ? undefined : calendarDate(endDate);
  if (start && end && start > end) invalidInput("usage date range");
  const query = new URLSearchParams({
    granularity, include_trend: "true", include_model_stats: "true", include_group_stats: "true",
  });
  if (start) query.set("start_date", start);
  if (end) query.set("end_date", end);
  return query;
}

function pageQuery(input: JsonObject, defaultSize: number): URLSearchParams {
  const { page = 1, pageSize = defaultSize } = input;
  if (!validId(page) || !validId(pageSize) || pageSize > 100) invalidInput("pagination");
  return new URLSearchParams({ page: String(page), page_size: String(pageSize) });
}

function orderPath(id: unknown) {
  if (!validId(id)) invalidInput("order ID");
  return `/api/v1/payment/orders/${id}`;
}

export function createIagentAccountServices(account: IagentAccount, options: {
  onChange: (session: IagentSession) => void;
  onProfileError?: () => void;
}) {
  const states = new WeakMap<IagentSession, AccountState>();
  function stateFor(session: IagentSession) {
    let state = states.get(session);
    if (!state) {
      state = { summary: {}, profileRead: 0, profileApplied: 0, totpRevision: 0, totpMutation: Promise.resolve() };
      states.set(session, state);
    }
    return state;
  }

  function updateSummary(session: IagentSession, patch: AccountSummary) {
    account.assertSession(session);
    const state = stateFor(session);
    const next = { ...state.summary, ...patch };
    if (next.balance === state.summary.balance && next.frozenBalance === state.summary.frozenBalance &&
      next.username === state.summary.username && next.totpEnabled === state.summary.totpEnabled) return;
    state.summary = next;
    options.onChange(session);
  }

  async function withSession<T>(action: (session: IagentSession) => Promise<T>): Promise<T> {
    const session = await account.session();
    if (!session) throw Object.assign(new Error("Sign in to iAgent first"), { errorCode: ErrorCodes.UNAUTHORIZED });
    account.assertSession(session);
    const result = await action(session);
    account.assertSession(session);
    return result;
  }

  async function request(session: IagentSession, path: string, body?: unknown, idempotencyKey?: string) {
    return object(await account.authenticated(session, path, body, idempotencyKey));
  }

  async function loadProfile(session: IagentSession): Promise<IagentProfile> {
    const state = stateFor(session);
    const revision = ++state.profileRead;
    const profile = mapProfile(await request(session, "/api/v1/auth/me"));
    if (profile.id !== session.user.id) invalidResponse();
    if (revision > state.profileApplied) {
      state.profileApplied = revision;
      const { balance, frozenBalance, username } = profile;
      updateSummary(session, { balance, frozenBalance, username });
    }
    return profile;
  }

  async function refreshProfile(session: IagentSession) {
    try {
      return await loadProfile(session);
    } catch {
      options.onProfileError?.();
      return undefined;
    }
  }

  async function refreshIfPaid(session: IagentSession, order: IagentPaymentOrder) {
    if (["paid", "completed", "success"].includes(order.status.trim().toLowerCase())) await refreshProfile(session);
    return order;
  }

  async function setTotp(session: IagentSession, enabled: boolean, input: JsonObject) {
    const state = stateFor(session);
    const mutation = state.totpMutation.then(async () => {
      const result = await request(session, enabled ? "/api/v1/user/totp/enable" : "/api/v1/user/totp/disable", input);
      const success = boolean(result.success);
      if (success) {
        state.totpRevision++;
        updateSummary(session, { totpEnabled: enabled });
      }
      return { success };
    });
    state.totpMutation = mutation.catch(() => undefined);
    return mutation;
  }

  return {
    summary: (session: IagentSession) => states.get(session)?.summary,
    refreshProfile,
    profile: () => withSession(loadProfile),
    totpStatus: (): Promise<IagentTotpStatus> => withSession(async (session) => {
      const state = stateFor(session);
      const revision = ++state.totpRevision;
      const data = await request(session, "/api/v1/user/totp/status");
      const status = {
        enabled: boolean(data.enabled),
        enabledAt: optional(data.enabled_at, number),
        featureEnabled: boolean(data.feature_enabled),
      };
      if (revision === state.totpRevision) updateSummary(session, { totpEnabled: status.enabled });
      return status;
    }),
    totpMethod: (): Promise<IagentTotpVerificationMethod> => withSession(async (session) => {
      const { method } = await request(session, "/api/v1/user/totp/verification-method");
      if (method !== "email" && method !== "password") invalidResponse();
      return method;
    }),
    totpSendCode: () => withSession(async (session) => {
      const { success } = await request(session, "/api/v1/user/totp/send-code", {});
      return { success: boolean(success) };
    }),
    totpSetup: (input: unknown): Promise<IagentTotpSetup> => withSession(async (session) => {
      const data = await request(session, "/api/v1/user/totp/setup", identity(input));
      return {
        secret: string(data.secret),
        qrCodeUrl: string(data.qr_code_url),
        setupToken: string(data.setup_token),
        countdown: number(data.countdown),
      };
    }),
    totpEnable: (input: unknown) => withSession((session) => {
      const { code, setupToken } = inputObject(input);
      if (typeof code !== "string" || !/^\d{6}$/.test(code.trim())) invalidInput("TOTP code");
      return setTotp(session, true, { totp_code: code.trim(), setup_token: trimmedInput(setupToken, 4096, "setup token") });
    }),
    totpDisable: (input: unknown) => withSession((session) => setTotp(session, false, identity(input))),
    usageStats: () => withSession(async (session) => mapUsageStats(await request(session, "/api/v1/usage/dashboard/stats"))),
    usageSnapshot: (input: unknown) => withSession(async (session) => {
      const query = snapshotQuery(input);
      return mapSnapshot(await request(session, `/api/v1/usage/dashboard/snapshot-v2?${query}`));
    }),
    usageLogs: (input: unknown): Promise<IagentUsageLogsPage> => withSession(async (session) => {
      const filters = input === undefined ? {} : inputObject(input);
      const query = pageQuery(filters, 20);
      query.set("sort_by", "created_at");
      query.set("sort_order", "desc");
      if (filters.model !== undefined) query.set("model", trimmedInput(filters.model, 256, "usage model"));
      return page(await request(session, `/api/v1/usage?${query}`), mapUsageLog);
    }),
    billingCheckout: () => withSession(async (session) => {
      try {
        const checkout = await request(session, "/api/v1/payment/checkout-info");
        if (isObject(checkout.methods)) return mapCheckout(checkout);
      } catch (error) {
        if (!(error instanceof IagentHttpError) || !([404, 405].includes(error.status) || error.status >= 500)) throw error;
      }
      return mapCheckout(await request(session, "/api/v1/payment/config"));
    }),
    billingOrders: (input: unknown): Promise<IagentPaymentOrdersPage> => withSession(async (session) => {
      const query = pageQuery(input === undefined ? {} : inputObject(input), 50);
      return page(await request(session, `/api/v1/payment/orders/my?${query}`), mapOrder);
    }),
    billingCreateOrder: (input: unknown) => withSession(async (session) => {
      const { amount, paymentMethod } = inputObject(input);
      if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) invalidInput("payment amount");
      const method = trimmedInput(paymentMethod, 128, "payment method");
      const order = mapOrder(await request(session, "/api/v1/payment/orders", {
        amount, payment_type: method, order_type: "balance", payment_source: "hosted_redirect", is_mobile: false,
        return_url: `${IAGENT_ORIGIN}/payment/result`,
      }, randomUUID()));
      return refreshIfPaid(session, order);
    }),
    billingOrderStatus: (id: unknown) => withSession(async (session) => {
      const order = mapOrder(await request(session, orderPath(id)));
      return refreshIfPaid(session, order);
    }),
    billingCancelOrder: (id: unknown) => withSession(async (session) => {
      const { message } = await request(session, `${orderPath(id)}/cancel`, {});
      return { message: string(message) };
    }),
    redeem: (input: unknown): Promise<IagentRedeemResult> => withSession(async (session) => {
      const code = trimmedInput(input, 256, "redeem code");
      const data = await request(session, "/api/v1/redeem", { code }, randomUUID());
      const balance = optional(data.balance, number);
      const state = stateFor(session);
      const revision = ++state.profileRead;
      const profile = await refreshProfile(session);
      if (!profile && balance !== undefined && revision > state.profileApplied) {
        state.profileApplied = revision;
        updateSummary(session, { balance });
      }
      return {
        id: number(data.id),
        code: string(data.code),
        type: string(data.type),
        value: number(data.value),
        status: string(data.status),
        balance: profile ? state.summary.balance : balance,
      };
    }),
  };
}
