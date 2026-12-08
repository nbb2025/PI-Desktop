import assert from "node:assert/strict";
import test from "node:test";
import { catalogs, flattenCatalog } from "@pi-desktop/i18n";
import {
  connectedIagentAccount,
  formatIagentCost,
  formatIagentDuration,
  formatIagentMoney,
  formatIagentPresetAmount,
  formatIagentTokens,
  getIagentRechargeBonus,
  getIagentRechargePresets,
  iagentAccountInitial,
  iagentOrderState,
  iagentQrSvg,
  iagentTotpErrorKey,
  parseRechargeNotice,
  safeIagentHttpsUrl,
} from "../src/features/iagent/iagent-format.ts";
import { iagentUsagePoints, iagentUsageWindow } from "../src/features/iagent/iagent-usage.ts";
import { pairingQr } from "../src/features/lan-webui/pairing-qr.ts";
import {
  SETTINGS_NAV,
  resolveSettingsTab,
  searchSettings,
} from "../src/lib/settings-search.ts";

test("balance, payment currency, small usage charges and token counts format faithfully", () => {
  assert.equal(formatIagentMoney(0, "en-US"), "$0.00");
  assert.equal(formatIagentMoney(undefined, "en-US"), "—");
  assert.equal(formatIagentMoney(1234.56, "en-US"), "$1,234.56");
  assert.equal(formatIagentMoney(20.2, "en-US", "CNY"), "¥20.20");
  assert.equal(formatIagentMoney(950, "ja-JP", "JPY"), "￥950");
  assert.equal(formatIagentCost(0.000021, "en-US"), "$0.000021");
  assert.equal(formatIagentCost(0.0000001, "en-US"), "<$0.000001");
  assert.equal(formatIagentTokens(1_200_000, "en-US"), "1.2M");
  assert.equal(formatIagentTokens(12_000, "zh-CN"), "1.2万");
  assert.equal(formatIagentDuration(null, "en"), "—");
  assert.equal(formatIagentDuration(1600, "en"), "1.6 sec");
  assert.equal(iagentAccountInitial("ışık", "tr"), "I");

  const account = { id: 41, email: "fixture@example.test" };
  assert.equal(connectedIagentAccount({ sync: "stale", account }), account);
  assert.equal(connectedIagentAccount({ sync: "expired", account }), undefined);
});

test("recharge notices split the anniversary heading, intro, and inline bonus bullets", () => {
  const notice = "**🎁 iAgent 一周年庆 | 充值最高加赠 8%** 感谢这一年来的陪伴与支持！周年庆充值福利来了！ - 充值未满 300，加赠 **3%** - 充值满 300、未满 500，加赠 **5%** - 充值满 500，加赠 **8%**";
  assert.deepEqual(parseRechargeNotice(notice), {
    title: [{ text: "🎁 iAgent 一周年庆 | 充值最高加赠 8%", bold: true }],
    intro: [{ text: "感谢这一年来的陪伴与支持！周年庆充值福利来了！" }],
    bullets: [
      [{ text: "充值未满 300，加赠 " }, { text: "3%", bold: true }],
      [{ text: "充值满 300、未满 500，加赠 " }, { text: "5%", bold: true }],
      [{ text: "充值满 500，加赠 " }, { text: "8%", bold: true }],
    ],
  });
});

test("recharge notices keep plain text, ignore empty items, and treat markup as text", () => {
  assert.deepEqual(parseRechargeNotice(" Fixture promotion "), {
    title: [{ text: "Fixture promotion" }], intro: [], bullets: [],
  });
  assert.deepEqual(parseRechargeNotice("  **"), { title: [], intro: [], bullets: [] });
  assert.deepEqual(parseRechargeNotice("\r\n- **Early - 3%**\r\n  - <b>Literal</b>\n- \n- Unclosed **offer"), {
    title: [],
    intro: [],
    bullets: [
      [{ text: "Early - 3%", bold: true }],
      [{ text: "<b>Literal</b>" }],
      [{ text: "Unclosed " }, { text: "offer" }],
    ],
  });
});

test("recharge presets respect the bounds and omit decimal zeros on whole amounts", () => {
  assert.deepEqual(getIagentRechargePresets(10, 500), [10, 50, 100, 300, 500]);
  assert.deepEqual(getIagentRechargePresets(15, 120), [20, 50, 100]);
  assert.deepEqual(getIagentRechargePresets(101, 299), [200]);
  assert.deepEqual(getIagentRechargePresets(21, 49), []);
  assert.deepEqual(getIagentRechargePresets(0), [10, 50, 100, 300, 500]);
  assert.equal(formatIagentPresetAmount(10, "zh-CN", "CNY"), "¥10");
  assert.equal(formatIagentPresetAmount(20, "en-US", "USD"), "$20");
  assert.equal(formatIagentPresetAmount(10.5, "en-US", "CNY"), "¥10.50");
});

test("recharge bonus uses the highest eligible threshold and has no below-tier fallback", () => {
  const tiers = [
    { minAmount: 10, bonusPercent: 3 },
    { minAmount: 500, bonusPercent: 8 },
    { minAmount: 300, bonusPercent: 5 },
  ];
  assert.equal(getIagentRechargeBonus(9.99, tiers), undefined);
  assert.equal(getIagentRechargeBonus(Infinity, tiers), undefined);
  assert.equal(getIagentRechargeBonus(50), undefined);
  assert.deepEqual(getIagentRechargeBonus(50, tiers), { bonusPercent: 3, bonusAmount: 1.5 });
  assert.deepEqual(getIagentRechargeBonus(300, tiers), { bonusPercent: 5, bonusAmount: 15 });
  assert.deepEqual(getIagentRechargeBonus(500, tiers), { bonusPercent: 8, bonusAmount: 40 });
  assert.equal(getIagentRechargeBonus(500, [...tiers, { minAmount: 450, bonusPercent: 100 }])?.bonusPercent, 8);
  assert.equal(getIagentRechargeBonus(400, [...tiers, { minAmount: 400, bonusPercent: 0 }]), undefined);
  assert.deepEqual(tiers.map(({ minAmount }) => minAmount), [10, 500, 300]);
});

test("TOTP localization handles API codes, the preload error envelope and HTTP rate limits", () => {
  const cases = [
    [{ code: "TOTP_SETUP_EXPIRED" }, "setupExpired"],
    [{ code: "TOTP_CHALLENGE_EXPIRED" }, "loginExpired"],
    [{ details: { apiCode: "TOTP_INVALID_CODE", status: 400 } }, "invalidTotp"],
    [{ code: "VERIFY_CODE_TOO_FREQUENT" }, "rateLimited"],
    [{ details: { status: 429 } }, "rateLimited"],
    [{ status: 429 }, "rateLimited"],
    [{ apiCode: "INVALID_PASSWORD" }, "invalidPassword"],
    [{ code: "PASSWORD_INCORRECT" }, "invalidPassword"],
    [{ code: "INVALID_EMAIL_CODE" }, "invalidEmailCode"],
    [{ code: "INVALID_VERIFY_CODE" }, "invalidEmailCode"],
    [{ code: "VERIFY_CODE_MAX_ATTEMPTS" }, "emailCodeAttempts"],
    [new Error("Invalid or expired 2FA session"), "loginExpired"],
  ];
  for (const [error, translation] of cases) {
    assert.equal(iagentTotpErrorKey(error), `settings.iagent.errors.${translation}`);
  }
  assert.equal(iagentTotpErrorKey(new Error("unrelated failure")), undefined);
});

test("payment links require absolute HTTPS with no credentials and status names are normalized", () => {
  assert.equal(safeIagentHttpsUrl("https://pay.example.test/order/42"), "https://pay.example.test/order/42");
  for (const value of [
    undefined, "", "https:", "https:pay.example.test", "//pay.example.test",
    "http://pay.example.test", "https://", "javascript:location.reload()",
    "file:///tmp/payment", "https://fixture:password@pay.example.test",
  ]) assert.equal(safeIagentHttpsUrl(value), undefined, value);
  for (const state of ["PAID", "completed", "success"]) assert.equal(iagentOrderState(state), "paid");
  assert.equal(iagentOrderState("RECHARGING"), "processing");
  assert.equal(iagentOrderState("CANCELLED"), "canceled");
  assert.equal(iagentOrderState("PENDING"), "pending");
});

test("payment and authenticator QR payloads use the pairing path geometry and reject oversized data", () => {
  const uri = "https://fixture.example.test/#pair=123456";
  assert.deepEqual(iagentQrSvg(uri), pairingQr("https://fixture.example.test", "123456"));
  const qr = iagentQrSvg("otpauth://totp/fixture?secret=JBSWY3DPEHPK3PXP");
  assert.ok(qr.size >= 29);
  assert.ok(qr.path.startsWith("M4 4"));
  assert.match(qr.path, /^(?:M\d+ \d+h1v1h-1z)+$/);
  assert.equal(iagentQrSvg(undefined), null);
  assert.equal(iagentQrSvg("x".repeat(4000)), null);
});

test("usage time windows are inclusive calendar dates and clip the hourly trend to 24 hours", () => {
  const now = new Date(2024, 2, 1, 14, 30);
  assert.deepEqual(iagentUsageWindow("7d", now).query, {
    granularity: "day", startDate: "2024-02-24", endDate: "2024-03-01",
  });
  assert.equal(iagentUsageWindow("30d", now).query.startDate, "2024-02-01");
  const { query, start, end } = iagentUsageWindow("24h", now);
  assert.deepEqual(query, { granularity: "hour", startDate: "2024-02-29", endDate: "2024-03-01" });
  const trend = [
    "2024-03-01T14:00:00", "2024-02-29T14:00:00", "2024-03-01T15:00:00",
    "2024-02-29 15:00:00", "invalid",
  ].map((date) => ({ date, requests: 1, actualCost: 0.1 }));
  assert.deepEqual(iagentUsagePoints({ granularity: "hour", trend }, start, end).map(({ date }) => date), [
    "2024-02-29 15:00:00",
    "2024-03-01T14:00:00",
  ]);
});

test("iAgent account and billing lead the Settings rail and remain searchable", () => {
  assert.deepEqual(SETTINGS_NAV.slice(0, 2).map(({ id }) => id), ["account", "billing"]);
  assert.equal(resolveSettingsTab("account"), "account");
  assert.equal(resolveSettingsTab("billing"), "billing");
  assert.equal(resolveSettingsTab("general"), "appearance");
  assert.equal(resolveSettingsTab("ai"), "agent");
  for (const [id, catalog] of Object.entries(catalogs)) {
    const flat = flattenCatalog(catalog);
    for (const [key, tab] of [
      ["settings.iagent.security.title", "account"],
      ["settings.iagent.usage.trend", "billing"],
    ]) {
      assert.ok(flat[key], `${id} ${key}`);
      assert.ok(searchSettings(flat[key], (entry) => flat[entry] ?? entry)
        .some((hit) => hit.tab === tab && hit.rowKey === key), `${id} ${key}`);
    }
  }
});
