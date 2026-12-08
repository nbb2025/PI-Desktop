import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { catalogs, flattenCatalog } from "@pi-desktop/i18n";
import { IPC } from "@pi-desktop/shared";
import { SidebarFooter } from "../../src/components/SidebarNavigation";
import { SettingsPage } from "../../src/features/settings/SettingsPage";
import { AppOverlayHost } from "../../src/features/startup/AppOverlayHost";
import { useAppStore } from "../../src/stores/app-store";

const owner = { id: 41, email: "desktop@example.test" };
const imageModels = [
  { groupId: 2, group: "Fixture images", model: "fixture-image" },
  { groupId: 2, group: "Fixture images", model: "fixture-image-alt" },
];
const managedProvider = {
  id: "iagent:fixture", name: "Fixture models", managedBy: "iagent",
  enabled: true, hasSecret: true, models: [{ id: "fixture-chat" }],
};
const connected = {
  account: owner, username: "Desktop Fixture", balance: 12.5, frozenBalance: 1.25, sync: "ready",
  totpEnabled: false,
  groups: [
    { id: "fixture", name: "Fixture models", models: 4 },
    { id: "fixture-pro", name: "ChatGPT-Pro", models: 9 },
  ],
  image: imageModels[0], imageModels,
};
const signedOut = { sync: "idle", groups: [] };
let status = signedOut;
const subscriptions = new Set();
const calls = [];
const paymentUrl = "https://pay.example.test/order/42";
const order = {
  id: 42, outTradeNo: "order-42", amount: 20, payAmount: 20.3, currency: "CNY",
  status: "PENDING", paymentType: "alipay", createdAt: "2026-12-01T10:00:00Z",
};
let paid = false;
let canceled = false;
const secret = "JBSWY3DPEHPK3PXP";
let copied;
let completeInitialStatus;
const initialRead = new Promise((resolve) => { completeInitialStatus = resolve; });
const ok = (data) => ({ ok: true, data });
const failure = (code, status = 400) => ({
  ok: false, error: { code, details: { apiCode: code, status }, message: "Fixture error" },
});

function publish(value) {
  status = value;
  for (const listener of subscriptions) listener({ status, catalogChanged: false });
}

Object.defineProperty(navigator, "clipboard", {
  value: { writeText: async (value) => { copied = value; } },
});

window.piDesktop = {
  platform: "darwin",
  on(channel, listener) {
    if (channel !== IPC.event.iagentChanged) return () => {};
    subscriptions.add(listener);
    return () => subscriptions.delete(listener);
  },
  async invoke(channel, input) {
    calls.push({ channel, input });
    switch (channel) {
      case IPC.invoke.iagentStatus:
        return calls.filter((call) => call.channel === IPC.invoke.iagentStatus).length === 1
          ? initialRead : ok(status);
      case IPC.invoke.iagentLogin:
        assert(input.email === owner.email && input.password === "fixture-password", "Sign-in forwarded credentials");
        return ok({ requiresTwoFactor: true, challengeId: "challenge" });
      case IPC.invoke.iagentConfirm:
        if (input.code === "999999") return failure("TOTP_CHALLENGE_EXPIRED");
        if (input.code !== "123456") return failure("TOTP_INVALID_CODE");
        publish(connected);
        await useAppStore.getState().refreshProviders();
        return ok(status);
      case IPC.invoke.iagentSetImageModel:
        assert(input.accountId === owner.id, "Image selection belongs to the signed-in account");
        return ok(input.choice ? { accountId: input.accountId, ...input.choice } : null);
      case IPC.invoke.iagentLogout:
        publish(signedOut);
        return ok(status);
      case IPC.invoke.iagentRefresh:
        return ok(status);
      case IPC.invoke.providersList:
        return ok({ providers: status.account ? [managedProvider] : [] });
      case IPC.invoke.sessionList:
        return ok({ sessions: [] });
      case IPC.invoke.settingsGet:
        return ok(useAppStore.getState().settings);
      case IPC.invoke.appGetOnboarding:
        return ok({ steps: [], showChecklist: false });
      case IPC.invoke.iagentProfile:
        return ok({ ...owner, balance: status.balance, username: status.username });
      case IPC.invoke.iagentRemoteStatus:
        return ok({ ownerId: owner.id, status: {
          enabled: false, allowRemoteDesktopApprovals: true, state: "disabled", deviceName: "Fixture",
        } });
      case IPC.invoke.iagentTotpStatus:
        return ok({ enabled: status.totpEnabled, featureEnabled: true });
      case IPC.invoke.iagentTotpMethod:
        return ok(status.totpEnabled ? "password" : "email");
      case IPC.invoke.iagentTotpSendCode:
        return ok({ success: true });
      case IPC.invoke.iagentTotpSetup:
        if (input.emailCode !== "234567") return failure("INVALID_EMAIL_CODE");
        return ok({ secret, qrCodeUrl: "otpauth://totp/fixture?secret=" + secret, setupToken: "setup", countdown: 300 });
      case IPC.invoke.iagentTotpEnable:
        assert(input.code === "345678" && input.setupToken === "setup", "Setup token and authenticator code sent");
        publish({ ...status, totpEnabled: true });
        return ok({ success: true });
      case IPC.invoke.iagentTotpDisable:
        if (input.password !== "fixture-password") return failure("INVALID_PASSWORD");
        publish({ ...status, totpEnabled: false });
        return ok({ success: true });
      case IPC.invoke.iagentBillingCheckout:
        return ok({
          enabled: true, globalMin: 15, globalMax: 120,
          rechargeBonusNotice: "**Fixture promotion** Earn a bonus. - Get **3%** - <b>Terms apply</b>",
          rechargeBonusTiers: [{ minAmount: 20, bonusPercent: 3 }],
          methods: [
            { id: "alipay", available: true, currency: "CNY", feeRate: 1.5 },
            { id: "wxpay", available: true, currency: "USD", feeRate: 0 },
            { id: "stripe", available: false, currency: "USD", feeRate: 0 },
          ],
        });
      case IPC.invoke.iagentBillingCreateOrder:
        assert(input.amount === 20 && input.paymentMethod === "alipay", "Selected amount and method used");
        paid = false;
        return ok({ ...order, payUrl: paymentUrl, qrCode: "https://pay.example.test/scan" });
      case IPC.invoke.iagentBillingOrderStatus:
        assert(input === order.id, "Pending order checked");
        if (paid) publish({ ...status, balance: 32.5 });
        return ok({ ...order, status: paid ? "SUCCESS" : "PENDING" });
      case IPC.invoke.iagentBillingCancelOrder:
        if (input === 81) canceled = true;
        return ok({ message: "Canceled" });
      case IPC.invoke.iagentRedeem:
        assert(input === "fixture-redeem", "Redemption code is trimmed");
        publish({ ...status, balance: 37.5 });
        return ok({ balance: 37.5, value: 5, type: "balance" });
      case IPC.invoke.iagentUsageStats:
        return ok({
          totalRequests: 10, todayRequests: 2, totalTokens: 2500, todayTokens: 800,
          averageDurationMs: 900, todayActualCost: 0.1, totalActualCost: 0.9,
        });
      case IPC.invoke.iagentUsageSnapshot: {
        const date = input.granularity === "hour"
          ? new Date(Date.now() - 3_600_000).toISOString() : input.startDate;
        return ok({
          ...input, generatedAt: new Date().toISOString(),
          trend: [{ date, requests: 2, totalTokens: 800, actualCost: 0.1 }],
          models: [
            { model: "fixture-light", requests: 1, totalTokens: 200, actualCost: 0.01 },
            { model: "fixture-pro", requests: 1, totalTokens: 600, actualCost: 0.09 },
          ],
        });
      }
      case IPC.invoke.iagentUsageLogs:
        return ok({ ...input, pages: 2, total: 16, items: [{
          id: input.page, model: "model-on-page-" + input.page, inputTokens: 1600,
          outputTokens: 300, cacheReadTokens: 120, durationMs: 900, actualCost: 0.1, createdAt: order.createdAt,
        }] });
      case IPC.invoke.iagentBillingOrders:
        return ok({ ...input, pages: 1, total: 1, items: [{
          ...order, id: 81, outTradeNo: "order-81", status: canceled ? "CANCELED" : "PENDING",
          payUrl: "http://pay.example.test/insecure",
        }] });
      case IPC.invoke.browserOpenExternal:
        return ok(null);
      case IPC.invoke.pluginScenicThemesDestinations:
      case IPC.invoke.pluginProviderCatalog:
      case IPC.invoke.oauthVendors:
        return ok([]);
      default:
        return failure("UNSUPPORTED", 404);
    }
  },
};

await i18n.use(initReactI18next).init({
  lng: "en", fallbackLng: "en", keySeparator: false,
  resources: { en: { translation: flattenCatalog(catalogs.en) } },
  interpolation: { escapeValue: false },
});

useAppStore.setState({
  settings: { defaultMode: "agent", theme: "light", language: "en", developerMode: false },
  settingsOpen: false,
});
document.documentElement.dataset.theme = "light";
function Fixture({ startup = false }) {
  const settingsOpen = useAppStore((state) => state.settingsOpen);
  return <><SidebarFooter />{startup ? <AppOverlayHost active /> : settingsOpen ? <SettingsPage /> : null}</>;
}
const root = createRoot(document.getElementById("root"));
flushSync(() => root.render(<Fixture />));

// Run just the payment timeouts under a controlled clock.
const schedule = window.setTimeout.bind(window);
const clear = window.clearTimeout.bind(window);
const polls = new Map();
let pollId = 1_000_000;
window.setTimeout = (callback, delay, ...args) => {
  if (delay !== 3000) return schedule(callback, delay, ...args);
  const id = pollId++;
  polls.set(id, callback);
  return id;
};
window.clearTimeout = (id) => {
  if (!polls.delete(id)) clear(id);
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function button(label, scope = document) {
  return [...scope.querySelectorAll("button")]
    .find((entry) => entry.textContent.trim() === label && !entry.closest("[hidden]"));
}
function click(label, scope) {
  const target = button(label, scope);
  assert(target && !target.disabled, "Missing enabled action: " + label);
  flushSync(() => target.click());
}
function enter(selector, value) {
  const element = document.querySelector(selector);
  assert(element instanceof HTMLInputElement, "Missing input: " + selector);
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const frame = () => new Promise(requestAnimationFrame);
async function waitFor(predicate, message) {
  for (let attempt = 0; attempt < 90; attempt++) {
    const value = predicate();
    if (value) return value;
    await frame();
  }
  throw new Error(message);
}
const heading = (name) => document.querySelector(".settings-section-title")?.textContent === name;
const text = (selector, value) =>
  [...document.querySelectorAll(selector)].some((entry) => entry.textContent.includes(value));
const balanceIs = (value) => text(".sidebar-iagent-balance", value);
const checkout = () => document.querySelector(".iagent-scroll-target");
const security = () => [...document.querySelectorAll(".settings-card-block")]
  .find((card) => card.querySelector("h3")?.textContent === "Two-factor authentication");
const content = () => document.querySelector(".settings-content");
const nav = () => document.querySelector(".settings-nav");
const byok = () => document.querySelector(".iagent-byok-toggle");
const advancePoll = async () => {
  await waitFor(() => polls.size === 1, "Payment must schedule one three-second poll");
  const [id, callback] = polls.entries().next().value;
  polls.delete(id);
  await callback();
};

window.runIagentFixture = async () => {
  publish(signedOut);
  await waitFor(() => button("Sign in to iAgent"), "Signed-out sidebar action appears");
  completeInitialStatus(ok(connected));
  await frame();
  assert(button("Sign in to iAgent"), "A late initial read cannot overwrite the newer status event");
  click("Sign in to iAgent");
  await waitFor(() => heading("iAgent Account"), "Sidebar opened account settings");
  assert(subscriptions.size === 1, "Mounted account and sidebar share an event subscription");

  const signIn = (scope = content()) => {
    enter(".iagent-sign-in input[type=email]", owner.email);
    enter(".iagent-sign-in input[type=password]", "fixture-password");
    click("Sign in to iAgent", scope);
  };
  signIn();
  await waitFor(() => button("Verify"), "Sign-in reached the authenticator step");
  enter(".iagent-sign-in input[autocomplete=one-time-code]", "000000");
  click("Verify");
  await waitFor(() => text("[role=alert]", "That code is incorrect"), "Invalid sign-in code message appears");
  enter(".iagent-sign-in input[autocomplete=one-time-code]", "999999");
  click("Verify");
  await waitFor(() => text("[role=alert]", "Verification expired"), "Expired sign-in challenge returns to credentials");
  signIn();
  await waitFor(() => button("Verify"), "Sign-in offers a fresh challenge");
  enter(".iagent-sign-in input[autocomplete=one-time-code]", "123456");
  click("Verify");
  await waitFor(() => balanceIs("$12.50") && text(".iagent-account-hero", "$1.25 on hold"), "Account balance and hold appear");

  click("Refresh", content());
  await waitFor(() => calls.some(({ channel }) => channel === IPC.invoke.iagentProfile), "Refresh requests the account profile");

  click("Recharge", content());
  assert(document.activeElement === checkout(), "Recharge action focuses the checkout");
  const amountField = await waitFor(() => checkout().querySelector(".iagent-amount-field input"), "Checkout amount input is ready");
  const submitOrder = () => button("Create recharge order", checkout());
  const preset = (amount) => [...checkout().querySelectorAll(".iagent-amount-tile")]
    .find((tile) => tile.firstElementChild.textContent === amount);
  assert(amountField.value === "50" && submitOrder()?.disabled === false &&
    preset("¥50")?.getAttribute("aria-pressed") === "true", "Checkout opens with a valid 50 preset");
  assert(preset("¥20") && preset("¥100") && !preset("¥10") && !preset("¥200"),
    "Quick amounts include the bounded fallback and omit ineligible amounts");
  assert(preset("¥20").textContent.includes("+3%"), "Eligible quick amounts show the matching bonus");
  const promo = checkout().querySelector(".iagent-promo-banner");
  assert(promo?.querySelector("h4 strong")?.textContent === "Fixture promotion" &&
    promo.querySelector("li strong")?.textContent === "3%" &&
    promo.textContent.includes("<b>Terms apply</b>") && !promo.querySelector("b") && !promo.textContent.includes("**"),
    "Promotion renders the heading and emphasis while keeping server markup as text");
  assert(text(".iagent-checkout-summary", "¥50.00") && text(".iagent-checkout-summary", "1.5%") &&
    text(".iagent-checkout-bonus", "+¥1.50 (+3%)") && text(".iagent-checkout-total", "¥51.50"),
    "Checkout shows amount, fee, bonus and expected credit");
  const methods = checkout().querySelector("[role=radiogroup]");
  const [alipay, wechat] = methods.querySelectorAll("[role=radio]");
  assert(methods.getAttribute("aria-label") === "Payment method" && methods.children.length === 2 &&
    alipay.getAttribute("aria-checked") === "true" && alipay.tabIndex === 0 && wechat.tabIndex === -1,
    "Only available payment methods appear and the default is a radio tab stop");
  flushSync(() => {
    alipay.focus();
    alipay.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  });
  assert(wechat.getAttribute("aria-checked") === "true" && document.activeElement === wechat &&
    amountField.value === "50" && text(".iagent-currency-prefix", "$") &&
    text(".iagent-checkout-total", "$51.50") && !text(".iagent-checkout-summary", "Fee rate"),
    "Arrow navigation selects WeChat and updates currency and fee without changing the amount");
  click("Alipay", methods);
  enter(".iagent-amount-field input", "121");
  assert(submitOrder()?.disabled && amountField.getAttribute("aria-invalid") === "true" &&
    document.getElementById(amountField.getAttribute("aria-describedby"))?.textContent.includes("¥15.00 to ¥120.00") &&
    !checkout().querySelector(".iagent-checkout-summary"), "Invalid amounts explain the allowed range and cannot be submitted");
  enter(".iagent-amount-field input", "15.25");
  assert(submitOrder()?.disabled === false && text(".iagent-checkout-total", "¥15.25") &&
    !checkout().querySelector(".iagent-checkout-bonus"), "A valid custom amount below the first tier has no bonus");
  async function createOrder() {
    flushSync(() => preset("¥20").click());
    click("Create recharge order", checkout());
    await waitFor(() => document.querySelector('svg[aria-label="Payment QR code"]'), "Pending payment QR is visible");
  }
  await createOrder();
  click("Open payment in browser", checkout());
  assert(calls.some(({ channel, input }) => channel === IPC.invoke.browserOpenExternal && input.url === paymentUrl), "Confirmed external payment URL sent to Main");
  await advancePoll();
  await waitFor(() => button("Open payment in browser", checkout()), "Polling retains pending payment actions");
  paid = true;
  await advancePoll();
  await waitFor(() => balanceIs("$32.50") && text("[role=status]", "Payment confirmed."), "Paid order updates both surfaces");
  assert(polls.size === 0, "Paid order stops polling");
  await createOrder();
  click("Cancel order", checkout());
  await waitFor(() => text("[role=status]", "Canceled"), "Canceled order displays cancellation");
  assert(polls.size === 0, "Canceling an order stops polling");

  const redeemInput = checkout().querySelector("input[autocomplete=off][maxlength='256']");
  assert(redeemInput?.placeholder === "Enter your redemption code", "Redemption input shows the localized placeholder");
  enter("input[autocomplete=off][maxlength='256']", " fixture-redeem ");
  click("Redeem", checkout());
  await waitFor(() => balanceIs("$37.50") && text("[role=status]", "$5.00 added"), "Redemption credits the account and sidebar");

  click("Enable", security());
  await waitFor(() => button("Send code", security()), "TOTP setup selects email verification");
  click("Send code", security());
  await waitFor(() => button("Resend in 60s", security())?.disabled, "Sending email starts the resend cooldown");
  enter(".iagent-security-form input[autocomplete=one-time-code]", "000000");
  click("Verify", security());
  await waitFor(() => text("[role=alert]", "The email code is invalid"), "TOTP setup displays an email code error");
  enter(".iagent-security-form input[autocomplete=one-time-code]", "234567");
  click("Verify", security());
  await waitFor(() => document.querySelector('svg[aria-label="Authenticator setup QR code"]'), "Authenticator setup shows a local QR");
  click("Copy key", security());
  await waitFor(() => copied === secret && text("[role=status]", "Setup key copied."), "Manual key can be copied");
  enter(".iagent-security-form input[autocomplete=one-time-code]", "345678");
  click("Verify", security());
  await waitFor(() => text("[role=status]", "Two-factor authentication is on."), "TOTP becomes enabled");
  click("Disable", security());
  await waitFor(() => document.querySelector(".iagent-security-form input[type=password]"), "Disable uses password re-verification");
  enter(".iagent-security-form input[type=password]", "wrong-fixture-password");
  click("Disable", security());
  await waitFor(() => text("[role=alert]", "Your current password is incorrect"), "TOTP disable displays a password error");
  enter(".iagent-security-form input[type=password]", "fixture-password");
  click("Disable", security());
  await waitFor(() => text("[role=status]", "Two-factor authentication is off."), "TOTP becomes disabled");

  await createOrder();
  await waitFor(() => polls.size === 1, "Pending order starts polling");
  click("$37.50", document.querySelector(".sidebar-iagent"));
  await waitFor(() => heading("Usage & Billing"), "Sidebar balance opens billing");
  assert(polls.size === 0, "Leaving account settings stops payment polling");
  await waitFor(() => text(".iagent-kpis", "$37.50") && text(".iagent-kpis", "900 ms"), "Billing shows balance and usage KPIs");
  await waitFor(() => document.querySelector(".iagent-trend-svg"), "Usage chart is rendered");
  assert(document.querySelector(".iagent-model-cost-head strong").textContent === "fixture-pro", "Model breakdown is sorted by cost");
  click("24 hours");
  await waitFor(() => calls.some(({ channel, input }) => channel === IPC.invoke.iagentUsageSnapshot && input.granularity === "hour"), "The 24-hour filter requests hourly buckets");
  const chart = await waitFor(() => document.querySelector(".iagent-chart-plot"), "Hourly chart is rendered");
  flushSync(() => {
    chart.focus();
    chart.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  });
  await waitFor(() => text(".iagent-chart-tooltip", "$0.10"), "Chart data is available by keyboard");
  await waitFor(() => text(".iagent-table", "model-on-page-1"), "Usage history opens its first page");
  click("Next");
  await waitFor(() => text(".iagent-table", "model-on-page-2") && text(".iagent-pagination", "Page 2 of 2"), "Usage table advances pages");
  assert(calls.some(({ channel, input }) => channel === IPC.invoke.iagentUsageLogs &&
    input.page === 2 && input.pageSize === 15), "History requests a 15-row page");
  flushSync(() => {
    useAppStore.getState().setSettingsAnchor("settings.iagent.usage.orders");
    useAppStore.getState().openSettings("billing");
  });
  await waitFor(() => text(".iagent-table", "order-81"), "Recharge order search opens the order history");
  assert(!button("Open payment in browser", content()), "Orders with an insecure URL expose no browser action");
  click("Cancel order", content());
  await waitFor(() => text(".iagent-table", "Canceled"), "Order history reloads after cancellation");

  click("iAgent Account", nav());
  assert(text(".settings-card-heading", "Remote access") && !text(".settings-row-title", "iAgent image model"),
    "Account settings only owns remote access");
  click("Models & Agents", nav());
  await waitFor(() => byok()?.getAttribute("aria-expanded") === "false", "Connected users see BYOK collapsed");
  assert(text(".iagent-model-summary", "2 groups · 13 models"), "Models leads with the iAgent catalog");
  const groupToggle = button("View groups");
  const groupGrid = document.getElementById(groupToggle.getAttribute("aria-controls"));
  assert(groupGrid.hidden && groupToggle.getAttribute("aria-expanded") === "false", "Group chips start hidden");
  click("View groups");
  assert(!groupGrid.hidden && groupGrid.children.length === 2 && text(".iagent-group-count", "9"),
    "The group toggle opens named chips with model counts");
  click("View groups");
  assert(groupGrid.hidden, "Group chips can be collapsed again");

  const images = () => document.querySelector('[data-settings-anchor="settings.imageModel"]');
  assert(images()?.textContent.includes("Fixture images · fixture-image") && !images()?.querySelector(".model-image-row"),
    "Managed models appear in the image settings without an empty BYOK row");
  const openImagePicker = () => flushSync(() => images().querySelector(".settings-menu-select-trigger").click());
  openImagePicker();
  await waitFor(() => button("fixture-image-alt"), "Image model choices open from Models");
  click("fixture-image-alt");
  await waitFor(() => images().textContent.includes("Fixture images · fixture-image-alt")
    && useAppStore.getState().settings.iagentImageGeneration?.model === "fixture-image-alt",
  "Selecting the iAgent image model updates the displayed and stored binding");

  const customImage = { providerId: "custom-image", modelId: "fixture-custom" };
  flushSync(() => useAppStore.setState((state) => ({
    providers: [...state.providers, {
      id: "custom-image", name: "Custom fixture", enabled: true, hasSecret: true, baseUrl: "https://example.test", models: [{ id: "fixture-custom" }],
    }],
    settings: { ...state.settings, imageGeneration: customImage, imageGenerationModels: [customImage] },
  })));
  assert(images().querySelector(".model-image-row")?.textContent.includes("Custom fixture")
    && images().textContent.includes("A custom image model takes precedence"),
  "The two image sources share one card when a custom model is configured");
  flushSync(() => useAppStore.setState((state) => ({
    providers: state.providers.filter(({ id }) => id !== "custom-image"),
    settings: { ...state.settings, imageGeneration: null, imageGenerationModels: [] },
  })));
  flushSync(() => {
    useAppStore.getState().setSettingsAnchor("settings.providers");
    useAppStore.getState().openSettings("agent");
  });
  await waitFor(() => !useAppStore.getState().settingsAnchor && byok().getAttribute("aria-expanded") === "true",
    "Provider search opens BYOK and keeps it expanded after consuming the anchor");
  flushSync(() => byok().click());
  assert(byok().getAttribute("aria-expanded") === "false", "Connected users can collapse BYOK again");
  for (const anchor of ["settings.refreshModelCatalog", "settings.jevTitle"]) {
    flushSync(() => useAppStore.getState().setSettingsAnchor(anchor));
    await waitFor(() => !useAppStore.getState().settingsAnchor && byok().getAttribute("aria-expanded") === "true",
      "Advanced model link must reveal BYOK: " + anchor);
    flushSync(() => byok().click());
  }
  flushSync(() => byok().click());
  assert(byok().getAttribute("aria-expanded") === "true" && button("Add provider", content()), "Expanded BYOK exposes provider setup");
  click("iAgent Account", nav());
  click("Sign out", content());
  await waitFor(() => button("Sign in to iAgent"), "Sign-out updates the sidebar immediately");
  click("Usage & Billing", nav());
  assert(text(".iagent-billing-empty", "Sign in to view your balance"), "Billing offers a sign-in empty state");
  click("Sign in to iAgent", content());
  assert(heading("iAgent Account"), "Billing sign-in action opens Account");
  click("Models & Agents", nav());
  await waitFor(() => byok()?.getAttribute("aria-expanded") === "false", "Signed-out users see BYOK collapsed");
  flushSync(() => useAppStore.getState().setSettingsAnchor("settings.imageModel"));
  assert(images().classList.contains("settings-anchor-flash") && images().querySelector(".model-image-row"),
    "GenerateImages errors still land at image settings with no model configured");
  const modelSummary = () => document.querySelector(".iagent-model-summary");
  click("Sign in to iAgent", modelSummary());
  assert(modelSummary().querySelector("form") && heading("Models & Agents"), "Model settings opens sign-in inline");
  flushSync(() => modelSummary().querySelector("button[aria-expanded]").click());
  assert(!modelSummary().querySelector("form"), "The inline sign-in can be dismissed");
  flushSync(() => byok().click());
  click("Add provider", content());
  await waitFor(() => document.querySelector('[role="dialog"]'), "Add service dialog opened");
  flushSync(() => publish(connected));
  assert(byok().getAttribute("aria-expanded") === "true", "An in-progress provider setup keeps BYOK expanded");

  flushSync(() => {
    publish(signedOut);
    useAppStore.getState().closeSettings();
    useAppStore.setState({ providers: [] });
    root.render(<Fixture startup />);
  });
  const guide = () => document.querySelector(".startup-guide-dialog");
  await waitFor(() => guide()?.dataset.step === "model" && button("Sign in to iAgent", guide()),
    "The first-run model step offers iAgent sign-in");
  assert(byok().getAttribute("aria-expanded") === "false", "BYOK starts collapsed in first-run onboarding");
  click("Sign in to iAgent", guide());
  const inline = () => guide()?.querySelector(".iagent-inline-sign-in");
  assert(inline()?.querySelector("form") && !inline().hidden && !useAppStore.getState().settingsOpen,
    "The first click opens credentials inside the guide, without opening Settings");
  signIn(inline());
  await waitFor(() => button("Verify", inline()), "Two factor stays inside the guide");
  enter(".startup-guide-dialog input[autocomplete=one-time-code]", "123456");
  click("Verify", inline());
  await waitFor(() => guide()?.querySelector(".startup-guide-status.badge-success")?.textContent.includes("Model ready"),
    "Signing in makes the managed model available and turns the guide badge green");
  assert(byok().getAttribute("aria-expanded") === "false", "BYOK stays closed after onboarding sign-in");
  click("Manage account", guide());
  await waitFor(() => !guide() && heading("iAgent Account"), "Account management exits the guide and opens Account");

  flushSync(() => root.unmount());
  assert(subscriptions.size === 0, "Unmount removes the shared iAgent subscription");
  return "ok";
};
