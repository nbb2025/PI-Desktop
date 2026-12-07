import type { IagentStatus } from "@pi-desktop/shared";
import { qrSvgPath } from "../../lib/qr-svg.ts";

export function connectedIagentAccount(status: IagentStatus | undefined) {
  return status?.sync === "expired" ? undefined : status?.account;
}

export function iagentAccountInitial(name: string, locale?: string) {
  const [initial] = name.trim();
  return initial?.toLocaleUpperCase(locale) || "i";
}

export function formatIagentMoney(
  amount: number | undefined,
  locale?: string,
  currency = "USD",
) {
  if (amount === undefined || !Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: /^[a-z]{3}$/i.test(currency) ? currency : "USD",
    currencyDisplay: "narrowSymbol",
  }).format(amount === 0 ? 0 : amount);
}

export function formatIagentCost(amount: number, locale?: string) {
  if (!Number.isFinite(amount)) return "—";
  const formatter = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    currencyDisplay: "narrowSymbol",
    maximumFractionDigits: 6,
  });
  if (amount > 0 && amount < 0.000001) return `<${formatter.format(0.000001)}`;
  return formatter.format(amount);
}

export function formatIagentTokens(tokens: number, locale?: string) {
  if (!Number.isFinite(tokens)) return "—";
  return new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(tokens);
}

export function formatIagentDuration(duration: number | null, locale?: string) {
  if (duration === null || !Number.isFinite(duration)) return "—";
  const seconds = duration >= 1000;
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: seconds ? "second" : "millisecond",
    maximumFractionDigits: seconds ? 1 : 0,
  }).format(seconds ? duration / 1000 : duration);
}

export function formatIagentDate(value: string | undefined, locale?: string) {
  const date = value && new Date(value);
  if (!date || Number.isNaN(date.valueOf())) return "—";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

const totpErrors = {
  TOTP_SETUP_EXPIRED: "setupExpired",
  TOTP_CHALLENGE_EXPIRED: "loginExpired",
  TOTP_INVALID_CODE: "invalidTotp",
  TOTP_TOO_MANY_ATTEMPTS: "rateLimited",
  VERIFY_CODE_TOO_FREQUENT: "rateLimited",
  VERIFY_CODE_MAX_ATTEMPTS: "emailCodeAttempts",
  INVALID_PASSWORD: "invalidPassword",
  PASSWORD_INCORRECT: "invalidPassword",
  INVALID_EMAIL_CODE: "invalidEmailCode",
  INVALID_VERIFY_CODE: "invalidEmailCode",
} as const;

export function iagentTotpErrorKey(error: unknown) {
  const failure = error as {
    code?: string;
    apiCode?: string;
    status?: number;
    message?: string;
    details?: { status?: number; apiCode?: string; errorCode?: string };
  } | null | undefined;
  const reason = failure?.details?.apiCode ?? failure?.apiCode ??
    failure?.details?.errorCode ?? failure?.code;
  if (reason && Object.hasOwn(totpErrors, reason)) {
    return `settings.iagent.errors.${totpErrors[reason as keyof typeof totpErrors]}` as const;
  }
  if (failure?.details?.status === 429 || failure?.status === 429) {
    return "settings.iagent.errors.rateLimited";
  }
  // Some sign-in responses identify an expired challenge only in the message.
  if (/invalid or expired 2fa session/i.test(failure?.message ?? "")) {
    return "settings.iagent.errors.loginExpired";
  }
}

export function safeIagentHttpsUrl(value: string | undefined) {
  if (!value || !/^https:\/\//i.test(value)) return undefined;
  const url = URL.parse(value);
  return url?.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
}

/** Encode locally as a path with the same four-module quiet zone as pairing-qr. */
export function iagentQrSvg(value: string | undefined) {
  if (!value) return null;
  try {
    return qrSvgPath(value);
  } catch {
    // An oversized payload cannot be encoded. The other payment or setup
    // options remain available.
    return null;
  }
}

export function iagentOrderState(status: string) {
  switch (status.trim().toLowerCase()) {
    case "pending": return "pending";
    case "processing":
    case "recharging": return "processing";
    case "paid":
    case "completed":
    case "success": return "paid";
    case "cancelled":
    case "canceled": return "canceled";
    case "expired": return "expired";
    case "failed": return "failed";
    case "refunded": return "refunded";
    case "refunding": return "refunding";
    case "partially_refunded": return "partiallyRefunded";
    default: return "unknown";
  }
}

export function iagentPaymentMethodKey(method: string | undefined) {
  switch (method?.toLowerCase()) {
    case "alipay": return "settings.iagent.payment.alipay";
    case "wxpay":
    case "wechat": return "settings.iagent.payment.wxpay";
    case "stripe": return "settings.iagent.payment.stripe";
    default: return undefined;
  }
}
