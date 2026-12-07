import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { IPC, IPC_WHITELIST } from "@pi-desktop/shared";
import { applyInstallationUserData } from "../electron/main/data-paths.ts";
import { createIagentIntegration } from "../electron/main/iagent/integration.ts";
import { IagentAccount } from "../electron/main/iagent/account.ts";
import { registerIagentIpc } from "../electron/main/iagent/ipc.ts";
import { createIagentApi } from "../src/lib/iagent-api.ts";

const profileEndpoint = "GET /api/v1/auth/me";
const profile = {
  id: 41, email: "desktop@example.test", username: "desktop", avatar_url: null,
  role: "user", balance: 12.5, frozen_balance: 1.25, status: "active",
  created_at: "2026-11-19T10:00:00Z",
};
const pendingOrder = {
  order_id: 76, out_trade_no: "desktop-order-76", amount: 20, pay_amount: 20.2,
  currency: "CNY", status: "pending", payment_type: "alipay", paid_at: null,
};
const accessToken = "fixture-access-token";

async function signIn() {
  const changes = [];
  const requests = [];
  const responses = new Map([
    ["POST /api/v1/auth/login", {
      user: { id: profile.id, email: profile.email }, access_token: accessToken, expires_in: 3600,
    }],
    [profileEndpoint, profile],
    ["GET /api/v1/groups/available", []],
    ["GET /api/v1/groups/rates", {}],
    ["GET /api/v1/model-plaza", {}],
    ["GET /site-api/models", { models: [] }],
    ["GET /site-api/channels", []],
  ]);
  let savedSession;
  const integration = createIagentIntegration({
    now: () => 1_800_000_000_000,
    language: () => "en",
    onChange: (update) => changes.push(update),
    call: async (method, params) => {
      if (method === "secrets.getForRuntime") return { value: savedSession };
      if (method === "secrets.set") savedSession = params.value;
      else if (method === "secrets.delete") savedSession = undefined;
      else assert.fail(`Unexpected host call: ${method}`);
    },
    fetchImpl: async (input, init) => {
      const url = new URL(input);
      assert.equal(url.origin, "https://ai.iagent.dev");
      assert.equal(init.redirect, "error");
      const endpoint = `${init.method} ${url.pathname}`;
      const headers = new Headers(init.headers);
      if (endpoint !== "POST /api/v1/auth/login" && url.pathname.startsWith("/api/v1/")) {
        assert.equal(headers.get("authorization"), `Bearer ${accessToken}`);
      }
      requests.push({
        endpoint,
        query: Object.fromEntries(url.searchParams),
        body: init.body === undefined ? undefined : JSON.parse(init.body),
        idempotencyKey: headers.get("idempotency-key"),
      });
      assert.ok(responses.has(endpoint), `Unexpected request: ${endpoint}`);
      const response = responses.get(endpoint);
      if (response instanceof Response) return response;
      return Response.json(url.pathname.startsWith("/site-api/") ? response : { code: 0, data: response });
    },
  });
  const login = await integration.login({ email: profile.email, password: "fixture-password" });
  assert.equal(login.requiresTwoFactor, false);
  return {
    integration, login, services: integration.accountServices, changes, requests,
    respond: (endpoint, response) => responses.set(endpoint, response),
  };
}

test("login fetches the profile and later profile updates cache and broadcast the balance", async () => {
  const { integration, login, services, changes, requests, respond } = await signIn();
  assert.equal(login.status.balance, 12.5);
  assert.equal(login.status.frozenBalance, 1.25);
  assert.equal(login.status.username, "desktop");
  assert.ok(changes.some(({ status }) => status.balance === 12.5));
  assert.equal(requests.filter(({ endpoint }) => endpoint === profileEndpoint).length, 1);

  changes.length = 0;
  respond(profileEndpoint, { ...profile, balance: 0, frozen_balance: 0, username: "renamed" });
  assert.deepEqual(await services.profile(), {
    id: 41, email: "desktop@example.test", username: "renamed", avatarUrl: null,
    role: "user", balance: 0, frozenBalance: 0, status: "active", createdAt: "2026-11-19T10:00:00Z",
  });
  const status = await integration.status();
  assert.equal(status.balance, 0);
  assert.equal(status.frozenBalance, 0);
  assert.equal(status.username, "renamed");
  assert.equal(requests.filter(({ endpoint }) => endpoint === profileEndpoint).length, 2);
  assert.deepEqual(changes, [{ status, catalogChanged: false }]);

  await services.profile();
  assert.equal(changes.length, 1, "an unchanged profile emits no duplicate balance update");
  assert.equal((await integration.logout()).balance, undefined);
  assert.equal(changes.at(-1).status.balance, undefined);
});

test("TOTP status, verification, setup, enable, and disable update the account", async () => {
  const { integration, services, changes, requests, respond } = await signIn();
  respond("GET /api/v1/user/totp/status", { enabled: false, feature_enabled: true });
  assert.deepEqual(await services.totpStatus(), { enabled: false, enabledAt: undefined, featureEnabled: true });
  assert.equal((await integration.status()).totpEnabled, false);

  respond("GET /api/v1/user/totp/verification-method", { method: "email" });
  assert.equal(await services.totpMethod(), "email");

  respond("POST /api/v1/user/totp/send-code", { success: true });
  assert.deepEqual(await services.totpSendCode(), { success: true });
  assert.deepEqual(requests.at(-1).body, {});

  const qrCodeUrl = "otpauth://totp/fixture?secret=JBSWY3DPEHPK3PXP";
  respond("POST /api/v1/user/totp/setup", {
    secret: "JBSWY3DPEHPK3PXP", qr_code_url: qrCodeUrl, setup_token: "fixture-setup-token", countdown: 300,
  });
  const setup = await services.totpSetup({ emailCode: " 418503 " });
  assert.deepEqual(requests.at(-1).body, { email_code: "418503" });
  assert.deepEqual(setup, {
    secret: "JBSWY3DPEHPK3PXP", qrCodeUrl, setupToken: "fixture-setup-token", countdown: 300,
  });

  respond("POST /api/v1/user/totp/enable", { success: true });
  assert.deepEqual(await services.totpEnable({ code: " 012345 ", setupToken: setup.setupToken }), { success: true });
  assert.deepEqual(requests.at(-1).body, { totp_code: "012345", setup_token: "fixture-setup-token" });
  assert.equal(changes.at(-1).status.totpEnabled, true);

  respond("GET /api/v1/user/totp/status", { enabled: true, enabled_at: 1_800_000_000, feature_enabled: true });
  assert.deepEqual(await services.totpStatus(), { enabled: true, enabledAt: 1_800_000_000, featureEnabled: true });

  respond("GET /api/v1/user/totp/verification-method", { method: "password" });
  assert.equal(await services.totpMethod(), "password");
  respond("POST /api/v1/user/totp/disable", { success: true });
  assert.deepEqual(await services.totpDisable({ password: " fixture-password " }), { success: true });
  assert.deepEqual(requests.at(-1).body, { password: " fixture-password " });
  assert.equal((await integration.status()).totpEnabled, false);
  assert.equal(changes.at(-1).status.totpEnabled, false);
});

test("expired login challenges return a localizable error before a network request", async () => {
  let now = 1_800_000_000_000;
  let requests = 0;
  const account = new IagentAccount({
    now: () => now,
    language: () => "en",
    call: async () => ({}),
    fetchImpl: async () => {
      requests++;
      return Response.json({ code: 0, data: { requires_2fa: true, temp_token: "fixture-challenge" } });
    },
  });
  const login = await account.login("fixture@example.test", "fixture-password");
  assert.equal(login.requiresTwoFactor, true);
  now += 5 * 60_000;
  await assert.rejects(account.confirm(login.challengeId, "123456"), {
    data: { status: 400, errorCode: "TOTP_CHALLENGE_EXPIRED", apiCode: "TOTP_CHALLENGE_EXPIRED" },
  });
  assert.equal(requests, 1);
});

test("TOTP preserves structured API errors and redacts credentials", async () => {
  const { integration, services, respond } = await signIn();
  const input = { code: "123456", setupToken: "expired-fixture-token" };
  respond("POST /api/v1/user/totp/enable", Response.json({
    code: 400, reason: "TOTP_SETUP_EXPIRED", message: `<b>Expired</b> ${input.setupToken}`,
  }, { status: 400 }));
  await assert.rejects(services.totpEnable(input), {
    apiCode: "TOTP_SETUP_EXPIRED",
    data: { status: 400, errorCode: "TOTP_SETUP_EXPIRED", apiCode: "TOTP_SETUP_EXPIRED" },
    message: "Expired [redacted]",
  });

  respond("POST /api/v1/user/totp/enable", Response.json({
    code: "TOTP_INVALID_CODE", message: `Invalid code ${input.code}`,
  }));
  await assert.rejects(services.totpEnable(input), {
    apiCode: "TOTP_INVALID_CODE",
    data: { status: 200, errorCode: "TOTP_INVALID_CODE", apiCode: "TOTP_INVALID_CODE" },
    message: "Invalid code [redacted]",
  });

  respond("POST /api/v1/user/totp/send-code", Response.json({
    code: 429, reason: "VERIFY_CODE_TOO_FREQUENT", message: `Retry later, Bearer ${accessToken}`,
  }, { status: 429 }));
  await assert.rejects(services.totpSendCode(), {
    apiCode: "VERIFY_CODE_TOO_FREQUENT",
    data: { status: 429, errorCode: "VERIFY_CODE_TOO_FREQUENT", apiCode: "VERIFY_CODE_TOO_FREQUENT" },
    message: "Retry later, Bearer [redacted]",
  });

  assert.equal((await integration.status()).totpEnabled, undefined);
  respond("POST /api/v1/user/totp/enable", { success: true });
  assert.deepEqual(await services.totpEnable({ ...input, setupToken: "fresh-fixture-token" }), { success: true });
});

test("usage stats and snapshot-v2 map the response and validate calendar queries", async () => {
  const { services, requests, respond } = await signIn();
  respond("GET /api/v1/usage/dashboard/stats", {
    total_requests: 13, total_tokens: 275, total_actual_cost: 0.5, today_requests: 2,
    today_tokens: 50, today_actual_cost: 0.1, average_duration_ms: 350, rpm: 3, tpm: 20,
  });
  assert.deepEqual(await services.usageStats(), {
    totalRequests: 13, totalTokens: 275, totalActualCost: 0.5, todayRequests: 2,
    todayTokens: 50, todayActualCost: 0.1, averageDurationMs: 350, rpm: 3, tpm: 20,
  });

  respond("GET /api/v1/usage/dashboard/snapshot-v2", {
    generated_at: "2024-03-01T14:00:00Z", start_date: "2024-02-29", end_date: "2024-03-01", granularity: "hour",
    trend: [{ date: "2024-02-29T14:00:00Z", requests: 2, total_tokens: 50, actual_cost: 0.1 }],
    models: [{ model: "fixture-model", requests: 2, input_tokens: 40, output_tokens: 10, total_tokens: 50, actual_cost: 0.1 }],
  });
  assert.deepEqual(await services.usageSnapshot({ granularity: "hour", startDate: "2024-02-29", endDate: "2024-03-01" }), {
    generatedAt: "2024-03-01T14:00:00Z", startDate: "2024-02-29", endDate: "2024-03-01", granularity: "hour",
    trend: [{ date: "2024-02-29T14:00:00Z", requests: 2, totalTokens: 50, actualCost: 0.1 }],
    models: [{ model: "fixture-model", requests: 2, inputTokens: 40, outputTokens: 10, totalTokens: 50, actualCost: 0.1 }],
  });
  assert.deepEqual(requests.at(-1).query, {
    granularity: "hour", start_date: "2024-02-29", end_date: "2024-03-01",
    include_trend: "true", include_model_stats: "true", include_group_stats: "true",
  });
  const count = requests.length;
  for (const query of [
    { granularity: "week" }, { startDate: "2025-02-29" }, { endDate: "2024-4-1" },
    { startDate: "2024-03-02", endDate: "2024-03-01" }, { include_model_stats: false }, [],
  ]) {
    await assert.rejects(services.usageSnapshot(query), { errorCode: "INVALID_ARGUMENT" });
  }
  assert.equal(requests.length, count, "invalid filters never reach the API");
});

test("usage logs send pagination and sorting and map the returned page", async () => {
  const { services, requests, respond } = await signIn();
  respond("GET /api/v1/usage", {
    page: 2, page_size: 5, total: 8, pages: 2,
    items: [{
      id: 9, request_id: "request-9", model: "fixture-model",
      input_tokens: 20, output_tokens: 4, cache_creation_tokens: 2, cache_read_tokens: 3,
      actual_cost: 0.01, duration_ms: null, stream: true, created_at: "2026-11-19T10:00:00Z",
      group: { name: "Fixture plan" },
    }],
  });
  assert.deepEqual(await services.usageLogs({ page: 2, pageSize: 5, model: " fixture-model " }), {
    page: 2, pageSize: 5, total: 8, pages: 2,
    items: [{
      id: 9, requestId: "request-9", model: "fixture-model",
      inputTokens: 20, outputTokens: 4, cacheCreationTokens: 2, cacheReadTokens: 3,
      totalTokens: 29, actualCost: 0.01, durationMs: null, stream: true, createdAt: "2026-11-19T10:00:00Z",
      groupName: "Fixture plan",
    }],
  });
  assert.deepEqual(requests.at(-1).query, {
    page: "2", page_size: "5", sort_by: "created_at", sort_order: "desc", model: "fixture-model",
  });
  const count = requests.length;
  await assert.rejects(services.usageLogs({ page: 0 }), { errorCode: "INVALID_ARGUMENT" });
  await assert.rejects(services.usageLogs({ pageSize: 101 }), { errorCode: "INVALID_ARGUMENT" });
  assert.equal(requests.length, count);
});

test("billing checkout and order history preserve method limits and pagination", async () => {
  const { services, requests, respond } = await signIn();
  respond("GET /api/v1/payment/checkout-info", {
    enabled: true, balance_disabled: false, global_min: 1, global_max: 1000,
    balance_recharge_multiplier: 2, recharge_bonus_tiers: [{ min_amount: 100, bonus_percent: 5 }],
    recharge_bonus_notice: "Fixture bonus",
    methods: {
      alipay: { currency: "CNY", single_min: 2, single_max: 500, fee_rate: 0.01, available: true, daily_limit: 700, daily_remaining: 450 },
    },
  });
  assert.deepEqual(await services.billingCheckout(), {
    enabled: true, balanceDisabled: false, globalMin: 1, globalMax: 1000, balanceRechargeMultiplier: 2,
    rechargeBonusTiers: [{ minAmount: 100, bonusPercent: 5 }], rechargeBonusNotice: "Fixture bonus",
    methods: [{
      id: "alipay", currency: "CNY", singleMin: 2, singleMax: 500, feeRate: 0.01,
      available: true, dailyLimit: 700, dailyRemaining: 450,
    }],
  });

  respond("GET /api/v1/payment/orders/my", { items: [pendingOrder], total: 11, page: 3, page_size: 5, pages: 3 });
  const orders = await services.billingOrders({ page: 3, pageSize: 5 });
  assert.deepEqual(requests.at(-1).query, { page: "3", page_size: "5" });
  assert.equal(orders.page, 3);
  assert.equal(orders.pageSize, 5);
  assert.equal(orders.total, 11);
  assert.equal(orders.pages, 3);
  assert.equal(orders.items.length, 1);
  const [order] = orders.items;
  assert.equal(order.id, 76);
  assert.equal(order.outTradeNo, "desktop-order-76");
  assert.equal(order.payAmount, 20.2);
  assert.equal(order.paymentType, "alipay");
  assert.equal(order.paidAt, null);

  respond("GET /api/v1/payment/checkout-info", {
    global_min: 1, global_max: 1000, recharge_fee_rate: 1.5,
    methods: { alipay: { currency: "CNY", single_min: 1, single_max: 1000, fee_rate: 0 } },
  });
  assert.equal((await services.billingCheckout()).methods[0].feeRate, 1.5);
});

test("order creation admits only HTTPS payment URLs without credentials", async () => {
  const { services, requests, respond } = await signIn();
  const endpoint = "POST /api/v1/payment/orders";
  const input = { amount: 20, paymentMethod: " alipay " };
  const payUrl = "https://payments.example.test/checkout?order=76";
  respond(endpoint, { ...pendingOrder, pay_url: payUrl });
  assert.equal((await services.billingCreateOrder(input)).payUrl, payUrl);
  assert.deepEqual(requests.at(-1).body, {
    amount: 20, payment_type: "alipay", order_type: "balance", payment_source: "hosted_redirect",
    is_mobile: false, return_url: "https://ai.iagent.dev/payment/result",
  });
  assert.match(requests.at(-1).idempotencyKey, /^[a-f0-9-]{36}$/);

  for (const url of [
    "http://payments.example.test/checkout", "//payments.example.test/checkout",
    "file:///tmp/checkout", "https://fixture:password@payments.example.test/checkout",
  ]) {
    respond(endpoint, { ...pendingOrder, pay_url: url });
    assert.equal((await services.billingCreateOrder(input)).payUrl, undefined, url);
  }
});

test("checking a paid order refreshes the balance and a pending order can be canceled", async () => {
  const { integration, services, changes, requests, respond } = await signIn();
  const endpoint = "GET /api/v1/payment/orders/76";
  respond(endpoint, pendingOrder);
  assert.equal((await services.billingOrderStatus(76)).status, "pending");
  assert.equal(requests.at(-1).endpoint, endpoint);
  assert.equal((await integration.status()).balance, 12.5);

  respond("POST /api/v1/payment/orders/76/cancel", { message: "Order canceled" });
  assert.deepEqual(await services.billingCancelOrder(76), { message: "Order canceled" });
  assert.deepEqual(requests.at(-1).body, {});

  respond(endpoint, { ...pendingOrder, status: "PAID", paid_at: "2026-11-19T10:01:00Z" });
  respond(profileEndpoint, { ...profile, balance: 32.5 });
  const order = await services.billingOrderStatus(76);
  assert.equal(order.status, "PAID");
  assert.equal(order.paidAt, "2026-11-19T10:01:00Z");
  assert.deepEqual(requests.slice(-2).map(({ endpoint }) => endpoint), [endpoint, profileEndpoint]);
  assert.equal((await integration.status()).balance, 32.5);
  assert.equal(changes.at(-1).status.balance, 32.5);

  respond(endpoint, { ...pendingOrder, status: "SUCCESS" });
  respond(profileEndpoint, { ...profile, balance: 52.5 });
  assert.equal((await services.billingOrderStatus(76)).status, "SUCCESS");
  assert.equal(changes.at(-1).status.balance, 52.5);

  respond("POST /api/v1/payment/orders", { ...pendingOrder, status: "COMPLETED" });
  respond(profileEndpoint, { ...profile, balance: 72.5 });
  assert.equal((await services.billingCreateOrder({ amount: 20, paymentMethod: "alipay" })).status, "COMPLETED");
  assert.equal(changes.at(-1).status.balance, 72.5);
});

test("redeeming a code refreshes and broadcasts the authoritative profile balance", async () => {
  const { integration, services, changes, requests, respond } = await signIn();
  const endpoint = "POST /api/v1/redeem";
  respond(endpoint, { id: 3, code: "FIXTURE-GIFT", type: "balance", value: 5, status: "used", balance: 17.5 });
  respond(profileEndpoint, { ...profile, balance: 18.25 });
  assert.deepEqual(await services.redeem(" FIXTURE-GIFT "), {
    id: 3, code: "FIXTURE-GIFT", type: "balance", value: 5, status: "used", balance: 18.25,
  });
  const [redemption, refresh] = requests.slice(-2);
  assert.equal(redemption.endpoint, endpoint);
  assert.deepEqual(redemption.body, { code: "FIXTURE-GIFT" });
  assert.match(redemption.idempotencyKey, /^[a-f0-9-]{36}$/);
  assert.equal(refresh.endpoint, profileEndpoint);
  assert.equal((await integration.status()).balance, 18.25);
  assert.equal(changes.at(-1).status.balance, 18.25);
});

test("the renderer account API reaches allowlisted handlers from the main frame", async () => {
  const { integration, requests } = await signIn();
  const mainFrame = { url: "file:///fixture/index.html" };
  const sender = { mainFrame, getURL: () => mainFrame.url };
  const handlers = new Map();
  registerIagentIpc({
    handleWithEvent(channel, handler) {
      assert.ok(IPC_WHITELIST.has(channel), channel);
      assert.ok(!handlers.has(channel), channel);
      handlers.set(channel, handler);
    },
    assertMainWindowSender(event) {
      assert.equal(event.sender, sender);
    },
  }, integration);
  const api = createIagentApi((channel, ...args) => handlers.get(channel)({ sender, senderFrame: mainFrame }, ...args));
  assert.equal((await api.iagentProfile()).balance, profile.balance);

  const count = requests.length;
  await assert.rejects(handlers.get(IPC.invoke.iagentProfile)({ sender, senderFrame: { ...mainFrame } }), {
    errorCode: "PERMISSION_DENIED",
  });
  assert.equal(requests.length, count);
});

test("a shipped iAgent installation uses the legacy PI-Desktop Electron profile", () => {
  const appData = join(tmpdir(), "iagent-app-data");
  const paths = new Map();
  applyInstallationUserData({
    commandLine: { hasSwitch: () => false },
    getPath(name) {
      assert.equal(name, "appData");
      return appData;
    },
    setPath: (name, path) => paths.set(name, path),
  }, false, "");
  const legacy = resolve(appData, "PI-Desktop");
  assert.deepEqual(paths, new Map([["userData", legacy], ["sessionData", legacy]]));
});
