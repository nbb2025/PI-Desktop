import assert from "node:assert/strict";
import test from "node:test";
import { catalogs, flattenCatalog } from "@pi-desktop/i18n";
import {
  DEFAULT_SETTINGS_TAB,
  SETTINGS_NAV,
  findSettingsSection,
  normalizeSettingsTab,
  resolveSettingsLocation,
  searchSettings,
  settingsSubtabs,
} from "../src/lib/settings-search.ts";

test("Settings offers six destinations with a localized account default", () => {
  assert.equal(DEFAULT_SETTINGS_TAB, "account");
  assert.deepEqual(SETTINGS_NAV.map(({ id }) => id), [
    "account", "billing", "agent", "tools", "appearance", "system",
  ]);
  assert.deepEqual(settingsSubtabs("agent").map(({ id }) => id), ["models", "behavior", "subagents"]);
  assert.deepEqual(settingsSubtabs("tools").map(({ id }) => id), ["computer", "skills", "mcp", "extensions"]);
  assert.deepEqual(settingsSubtabs("appearance").map(({ id }) => id), ["theme", "chat", "shortcuts"]);

  for (const [locale, catalog] of Object.entries(catalogs)) {
    const copy = flattenCatalog(catalog);
    for (const entry of SETTINGS_NAV) {
      for (const key of [entry.labelKey, ...entry.keywordKeys, ...settingsSubtabs(entry.id).map((tab) => tab.labelKey)]) {
        assert.ok(copy[key]?.trim(), `${locale} is missing ${key}`);
      }
    }
  }
});

test("retired IDs land on their original sections through the new destinations", () => {
  const expected = {
    chat: ["appearance", "chat", null],
    shortcuts: ["appearance", "shortcuts", null],
    general: ["appearance", "theme", null],
    behavior: ["agent", "behavior", null],
    subagents: ["agent", "subagents", null],
    modes: ["agent", "subagents", "modes.settings.title"],
    ai: ["agent", "behavior", null],
    skills: ["tools", "skills", null],
    mcp: ["tools", "mcp", null],
    instructions: ["tools", "skills", "settings.instructions"],
    projects: ["system", null, "settings.projectArchive"],
    voice: ["system", null, "liveVoice.title"],
    sync: ["system", null, "settings.configSync.title"],
    remoteHosts: ["system", null, "settings.remoteHosts.title"],
    about: ["system", null, "settings.about"],
  };
  for (const [id, [tab, subtab, anchor]] of Object.entries(expected)) {
    assert.equal(normalizeSettingsTab(id), tab, id);
    assert.deepEqual(resolveSettingsLocation(id), { tab, subtab, anchor }, id);
  }
  for (const id of ["nonsense", "__proto__", "constructor"]) {
    assert.equal(normalizeSettingsTab(id), "account");
  }
  for (const { id } of SETTINGS_NAV) assert.equal(normalizeSettingsTab(id), id);
});

test("row anchors open the matching subsection and reveal experiments on demand", () => {
  const targets = [
    ["updates.title", "account", "system", null, false],
    ["settings.codemode", "behavior", "system", null, true],
    ["settings.backgroundJobContinuation", "behavior", "system", null, true],
    ["liveVoice.enable", "voice", "system", null, true],
    ["settings.configSync.endpoint", "sync", "system", null, true],
    ["settings.remoteHosts.sshHost", "remoteHosts", "system", null, true],
    ["settings.developerMode", "about", "system", null, true],
    ["computerUse.title", "behavior", "tools", "computer", false],
    ["settings.sidebarModule.scheduled", "general", "tools", "extensions", false],
    ["settings.proxy", "general", "system", null, false],
    ["settings.imageModel", "agent", "agent", "models", false],
    ["settings.iagent.image", "account", "agent", "models", false],
    ["settings.iagent.byok", "agent", "agent", "models", false],
    ["settings.iagent.usage.orders", "billing", "billing", null, false],
  ];
  for (const [anchor, requested, tab, subtab, advanced] of targets) {
    assert.deepEqual(resolveSettingsLocation(requested, { anchor }), { tab, subtab, anchor });
    assert.equal(findSettingsSection(anchor, tab, subtab)?.advanced === true, advanced, anchor);
  }
  assert.deepEqual(resolveSettingsLocation("agent", { anchor: "settings.iagent" }), {
    tab: "agent", subtab: "models", anchor: "settings.iagent.title",
  });
  assert.equal(findSettingsSection("settings.iagent.image", "agent", "models").anchor, "settings.imageModel");
  const sharedAnchor = "settings.globalScopeDescription";
  assert.equal(resolveSettingsLocation("tools", { subtab: "mcp", anchor: sharedAnchor }).subtab, "mcp");
  assert.equal(resolveSettingsLocation("tools", { subtab: "skills", anchor: sharedAnchor }).subtab, "skills");
});

test("localized settings search lands on the matching row and sub-tab", () => {
  const copy = flattenCatalog(catalogs["zh-CN"]);
  const cases = [
    ["MCP", "tools", "mcp", "settings.mcp"],
    ["TOTP", "account", undefined, "settings.iagent.security.title"],
    ["电脑操作", "tools", "computer", "computerUse.title"],
    ["Codemode", "system", undefined, "settings.codemode"],
    ["快捷键", "appearance", "shortcuts", "settings.shortcuts"],
    ["更新", "system", undefined, "updates.title"],
    ["代理", "system", undefined, "settings.proxy"],
  ];
  for (const [query, tab, subtab, rowKey] of cases) {
    assert.ok(
      searchSettings(query, (key) => copy[key] ?? key, { limit: Infinity })
        .some((hit) => hit.tab === tab && hit.subtab === subtab && hit.rowKey === rowKey),
      query,
    );
  }
  assert.deepEqual(searchSettings("  ", (key) => key), []);
  assert.equal(searchSettings("settings", (key) => key, { limit: 2 }).length, 2);
});
