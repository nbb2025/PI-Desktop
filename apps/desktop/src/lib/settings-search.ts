/**
 * Settings rail, sub-tabs and searchable row keys share one index. A section
 * owns its row keys, including keys used by links from older versions.
 */
export type SettingsTabId = "account" | "billing" | "agent" | "tools" | "appearance" | "system";

const SETTINGS_SUBTABS = {
  agent: [
    { id: "models", labelKey: "settings.nav.models" },
    { id: "behavior", labelKey: "settings.hub.behavior" },
    { id: "subagents", labelKey: "settings.hub.subagents" },
  ],
  tools: [
    { id: "computer", labelKey: "computerUse.title" },
    { id: "skills", labelKey: "settings.hub.skills" },
    { id: "mcp", labelKey: "settings.nav.mcp" },
    { id: "extensions", labelKey: "settings.hub.extensions" },
  ],
  appearance: [
    { id: "theme", labelKey: "settings.nav.appearance" },
    { id: "chat", labelKey: "settings.nav.chat" },
    { id: "shortcuts", labelKey: "settings.nav.shortcuts" },
  ],
} as const;

export type SettingsSubtabId = (typeof SETTINGS_SUBTABS)[keyof typeof SETTINGS_SUBTABS][number]["id"];

export function settingsSubtabs(tab: SettingsTabId) {
  return tab === "agent" || tab === "tools" || tab === "appearance" ? SETTINGS_SUBTABS[tab] : [];
}

export const DEFAULT_SETTINGS_TAB: SettingsTabId = "account";

export type SettingsNavigation = {
  subtab?: SettingsSubtabId;
  /** Pass null to clear a pending anchor and open a subsection at its top. */
  anchor?: string | null;
};

const RETIRED_SETTINGS_TABS = {
  chat: { tab: "appearance", subtab: "chat" },
  shortcuts: { tab: "appearance", subtab: "shortcuts" },
  general: { tab: "appearance", subtab: "theme" },
  behavior: { tab: "agent", subtab: "behavior" },
  subagents: { tab: "agent", subtab: "subagents" },
  modes: { tab: "agent", subtab: "subagents", anchor: "modes.settings.title" },
  ai: { tab: "agent", subtab: "behavior" },
  skills: { tab: "tools", subtab: "skills" },
  mcp: { tab: "tools", subtab: "mcp" },
  instructions: { tab: "tools", subtab: "skills", anchor: "settings.instructions" },
  projects: { tab: "system", anchor: "settings.projectArchive" },
  voice: { tab: "system", anchor: "liveVoice.title" },
  sync: { tab: "system", anchor: "settings.configSync.title" },
  remoteHosts: { tab: "system", anchor: "settings.remoteHosts.title" },
  about: { tab: "system", anchor: "settings.about" },
} as const satisfies Record<string, { tab: SettingsTabId } & SettingsNavigation>;

export type SettingsTabRequest = SettingsTabId | keyof typeof RETIRED_SETTINGS_TABS;

type SettingsSection = {
  /** Section to reveal when there is no individual row for the matched key. */
  anchor: string;
  keywordKeys: readonly string[];
  subtab?: SettingsSubtabId;
  advanced?: true;
  /** Route other deep links in this family even when they are not search terms. */
  prefixes?: readonly string[];
};

type SettingsNavEntry = {
  id: SettingsTabId;
  labelKey: string;
  sections: SettingsSection[];
};

function section(
  anchor: string,
  keywordKeys: string[],
  options?: Omit<SettingsSection, "anchor" | "keywordKeys">,
): SettingsSection {
  return { anchor, keywordKeys: [anchor, ...keywordKeys], ...options };
}

export const BYOK_SETTINGS_KEYWORDS = [
  "settings.iagent.byok",
  "settings.providers",
  "settings.models",
  "settings.apiKey",
  "settings.baseUrl",
  "settings.apiStyle",
  "settings.vendorAccounts",
  "settings.vendorSubscription",
  "settings.importTitle",
  "settings.importModelsScanDesc",
  "settings.importModelsTitle",
  "settings.importSourceClaudeCode",
  "settings.importSourceOpenCode",
  "settings.importSourceCodex",
  "settings.importSourcePi",
  "settings.importSourceCcSwitch",
  "settings.refreshModelCatalog",
  "settings.jevTitle",
];

export const SETTINGS_NAV = ([
  {
    id: "account",
    labelKey: "settings.hub.account",
    sections: [
      section("settings.iagent.accountTitle", [
        "settings.iagent.signIn",
        "settings.iagent.balance",
        "settings.iagent.payment.title",
        "settings.iagent.payment.redeemTitle",
        "settings.iagent.security.title",
        "settings.iagent.accountControls",
        "settings.iagent.remote.title",
        "settings.iagent.security.authenticator",
        "settings.iagent.security.authenticatorCode",
        "settings.iagent.remote.approvals",
        "settings.iagent.payment.redeemCode",
      ], { prefixes: ["settings.iagent.security.", "settings.iagent.payment.", "settings.iagent.remote."] }),
    ],
  },
  {
    id: "billing",
    labelKey: "settings.iagent.billingTitle",
    sections: [
      section("settings.iagent.billingTitle", [
        "settings.iagent.usage.trend",
        "settings.iagent.usage.models",
        "settings.iagent.usage.history",
        "settings.iagent.usage.logs",
        "settings.iagent.usage.orders",
        "settings.iagent.usage.todayCost",
        "settings.iagent.usage.totalCost",
        "settings.iagent.usage.todayTotalTokens",
        "settings.iagent.usage.range",
      ], { prefixes: ["settings.iagent.usage."] }),
    ],
  },
  {
    id: "agent",
    labelKey: "settings.hub.agent",
    sections: [
      section("settings.configuration", [
        "settings.nav.models",
        ...BYOK_SETTINGS_KEYWORDS,
        "settings.defaultModel",
      ], { subtab: "models" }),
      section("settings.iagent.title", ["settings.iagent.groups"], { subtab: "models" }),
      section("settings.imageModel", [
        "settings.iagent.image",
        "settings.iagent.imageCustom",
      ], { subtab: "models" }),
      section("settings.agentBehavior", [
        "settings.nav.behavior",
        "settings.agentBehaviorSubtitle",
        "settings.sessionDefaults",
        "settings.mode",
        "settings.modeDesc",
        "settings.permissions",
        "settings.permissionMode",
        "settings.permissionModeDesc",
        "settings.permissionModeAsk",
        "settings.permissionModeAcceptEdits",
        "settings.permissionModeAuto",
        "settings.commandShell",
      ], { subtab: "behavior" }),
      section("settings.subagents", [
        "settings.nav.subagents",
        "settings.subagentsGlobalPath",
        "settings.subagentsOnlyGlobal",
        "settings.globalScopeDescription",
        "extensions.subagents.add",
        "extensions.subagents.edit",
        "extensions.subagents.remove",
        "extensions.subagents.reveal",
        "extensions.subagents.copy",
        "extensions.subagents.sourceBuiltin",
        "extensions.subagents.presetExplorerName",
        "extensions.subagents.presetReviewerName",
        "extensions.subagents.presetTestRunnerName",
        "extensions.subagents.presetFixerName",
        "extensions.subagents.presetUiDesignerName",
        "extensions.subagents.tools",
      ], { subtab: "subagents" }),
      section("modes.settings.title", [
        "settings.nav.modes",
        "modes.settings.subtitle",
        "modes.settings.listTitle",
        "modes.settings.directory",
        "modes.settings.newMode",
        "modes.settings.duplicate",
        "modes.settings.source",
        "modes.settings.builtin",
        "modes.settings.user",
        "modes.settings.staged",
      ], { subtab: "subagents", prefixes: ["modes.settings."] }),
    ],
  },
  {
    id: "tools",
    labelKey: "settings.hub.tools",
    sections: [
      section("computerUse.title", [
        "computerUse.enable",
        "computerUse.platform",
        "computerUse.requestPermission",
        "computerUse.model",
        "computerUse.capture",
      ], { subtab: "computer", prefixes: ["computerUse."] }),
      section("settings.skills", [
        "settings.nav.skills",
        "settings.skillsGlobalPath",
        "settings.skillsProjectPath",
        "settings.globalScopeDescription",
        "settings.projectScopeDescription",
        "settings.importSkill",
        "settings.importSkillFromTools",
        "settings.importAgentSkillsTitle",
        "settings.importAgentSkillsDesc",
        "settings.capabilityFilterGlobal",
        "settings.capabilityFilterProject",
        "extensions.skills.add",
        "extensions.skills.edit",
        "extensions.skills.remove",
        "extensions.skills.reveal",
      ], { subtab: "skills" }),
      section("settings.instructions", [
        "settings.nav.instructions",
        "settings.instructionsGlobal",
        "settings.instructionsPath",
      ], { subtab: "skills" }),
      section("settings.mcp", [
        "settings.nav.mcp",
        "settings.mcpGlobalPath",
        "settings.mcpProjectPath",
        "settings.globalScopeDescription",
        "settings.projectScopeDescription",
        "settings.addMcp",
        "settings.importMcpFromTools",
        "settings.importAgentMcpTitle",
        "settings.importAgentMcpDesc",
        "settings.editMcp",
        "settings.transport",
        "settings.capabilityFilterGlobal",
        "settings.capabilityFilterProject",
        "extensions.mcp.test",
        "extensions.mcp.remove",
      ], { subtab: "mcp" }),
      section("settings.hub.extensions", [
        "settings.groupExtensions",
        "nav.pluginMarket",
        "plugins.browseMarket",
        "settings.sidebarModule.scheduled",
        "settings.sidebarModule.pluginMarket",
      ], { subtab: "extensions" }),
    ],
  },
  {
    id: "appearance",
    labelKey: "settings.hub.appearance",
    sections: [
      section("settings.appearance", [
        "settings.nav.appearance",
        "settings.appearanceSubtitle",
        "settings.theme",
        "settings.language",
        "settings.languageAuto",
        "settings.font",
        "settings.fontSize",
        "settings.windowTranslucency",
        "settings.windowTranslucencyDesc",
        "settings.sidebar",
        "settings.sidebarRunningIndicators",
        "settings.sidebarRunningIndicatorsDesc",
        "settings.sidebarRunningBadge",
        "settings.sidebarRunningRail",
        "settings.sidebarSessionTime",
        "settings.sidebarModules",
        "settings.sidebarModule.newTask",
        "settings.sidebarModule.pinnedSessions",
        "settings.sidebarModule.sessions",
        "settings.sidebarModule.sessionSort",
        "settings.sidebarModule.newSession",
        "settings.sidebarModule.projects",
        "settings.sidebarModule.newProject",
        "settings.sidebarModule.projectNewTask",
        "settings.sidebarModule.buildVersion",
        "settings.radialMenu",
        "settings.radialMenuDesc",
        "settings.radialMenuEnable",
        "settings.radialMenuEnableDesc",
        "settings.radialMenuUp",
        "settings.radialMenuRight",
        "settings.radialMenuDown",
        "settings.radialMenuLeft",
        "settings.radialMenuActionNone",
        "settings.startupAnimation",
        "settings.startupAnimationDesc",
        "settings.startupAnimationSkipWhenReady",
        "settings.startupAnimationSkipWhenReadyDesc",
      ], { subtab: "theme" }),
      section("settings.conversation", [
        "settings.nav.chat",
        "settings.conversationSubtitle",
        "settings.chatDisplay",
        "settings.showThinking",
        "settings.showThinkingDesc",
        "settings.autoCollapseThinking",
        "settings.autoCollapseThinkingDesc",
        "settings.transcriptDisplayMode",
        "settings.transcriptDisplayModeDesc",
        "settings.autoCollapseSettledGroups",
        "settings.autoCollapseSettledGroupsDesc",
        "settings.contextUsageDisplay",
        "settings.contextUsageDisplayRemaining",
        "settings.contextUsageDisplayUsed",
        "settings.smoothStreaming",
        "settings.smoothStreamingDesc",
        "settings.inlineVisualizations",
        "settings.inlineVisualizationsDesc",
        "settings.chatInput",
        "settings.enterToSend",
        "settings.enterToSendDesc",
        "settings.largePasteThreshold",
        "settings.linkOpenTarget",
      ], { subtab: "chat" }),
      section("settings.shortcuts", [
        "settings.nav.shortcuts",
        "settings.shortcutsSubtitle",
        "settings.keyboard",
        "settings.shortcutAction.openSearch",
        "settings.shortcutAction.openCommandPalette",
        "settings.shortcutAction.toggleSidebar",
        "settings.shortcutAction.openWorkPanel",
        "settings.shortcutAction.openSettings",
      ], { subtab: "shortcuts", prefixes: ["settings.shortcutAction."] }),
    ],
  },
  {
    id: "system",
    labelKey: "settings.hub.system",
    sections: [
      section("updates.title", [
        "updates.preferenceTitle",
        "updates.cardDesc",
      ], { prefixes: ["updates."] }),
      section("settings.projectArchive", [
        "settings.nav.projects",
        "project.title",
        "project.searchPlaceholder",
        "project.archive",
        "project.restore",
        "project.delete",
      ], { prefixes: ["project."] }),
      section("settings.system", [
        "settings.nav.system",
        "settings.systemSubtitle",
        "settings.network",
        "settings.proxy",
        "settings.proxySystem",
        "settings.proxyDirect",
        "settings.proxyCustom",
        "settings.proxyUrl",
        "settings.networkRelaxedModeDesc",
        "settings.networkRelaxedModeStrictDesc",
        "settings.storage.title",
        "settings.storage.dataPath",
        "settings.storage.cache",
        "settings.storage.clearCache",
        "settings.storage.backup",
        "settings.power",
        "settings.keepAwakeWhileRunning",
        "settings.keepAwakeWhileRunningDesc",
        "settings.preventScreenSleep",
        "settings.preventScreenSleepDesc",
        "settings.closeBehaviorTitle",
        "settings.closeBehaviorTray",
        "settings.closeBehaviorQuit",
      ], { prefixes: ["settings.storage."] }),
      section("settings.about", [
        "settings.nav.info",
        "settings.aboutSubtitle",
        "settings.application",
        "settings.startupGuide",
        "settings.logs",
        "settings.feedback",
        "settings.aboutOpenSourceTitle",
        "settings.aboutSourceRepository",
        "settings.aboutLicenseText",
      ]),
      section("settings.hub.advanced", [
        "settings.execution",
        "settings.foregroundCacheWarming",
        "settings.foregroundCacheWarmingDesc",
        "settings.infiniteProviderRetry",
        "settings.infiniteProviderRetryDesc",
        "settings.scheduledTasks",
        "settings.scheduledTasksDesc",
        "settings.backgroundJobContinuation",
        "settings.backgroundJobContinuationDesc",
        "settings.codemode",
        "settings.codemodeDesc",
      ], { advanced: true }),
      section("liveVoice.title", [
        "liveVoice.description",
        "liveVoice.enable",
        "liveVoice.provider",
        "liveVoice.model",
        "liveVoice.voice",
        "liveVoice.adapters.codex-live.title",
        "liveVoice.adapters.gemini-live.title",
        "liveVoice.adapters.openai-realtime.title",
      ], { advanced: true, prefixes: ["liveVoice."] }),
      section("settings.configSync.title", [
        "settings.nav.sync",
        "settings.configSync.experimental",
        "settings.configSync.connectionTitle",
        "settings.configSync.endpoint",
        "settings.configSync.statusTitle",
        "settings.configSync.categoriesTitle",
        "settings.configSync.approvalsTitle",
        "settings.configSync.syncNow",
      ], { advanced: true, prefixes: ["settings.configSync."] }),
      section("settings.remoteHosts.title", [
        "settings.nav.remoteHosts",
        "settings.remoteHosts.addTitle",
        "settings.remoteHosts.addSsh",
        "settings.remoteHosts.addPair",
        "settings.remoteHosts.pair",
        "settings.remoteHosts.fieldUrl",
        "settings.remoteHosts.fieldPairingToken",
        "settings.remoteHosts.sshHost",
        "settings.remoteHosts.sshAuthMode",
        "settings.remoteHosts.sshPassword",
        "settings.remoteHosts.statusOnline",
        "settings.remoteHosts.statusOffline",
        "settings.remoteHosts.experimental",
      ], { advanced: true, prefixes: ["settings.remoteHosts."] }),
      section("settings.developer", [
        "settings.developerMode",
        "settings.developerModeDesc",
        "settings.devTools",
        "settings.openDevTools",
      ], { advanced: true }),
    ],
  },
] satisfies SettingsNavEntry[]).map((entry) => ({
  ...entry,
  keywordKeys: [...new Set(entry.sections.flatMap((section) => section.keywordKeys))],
}));

function retiredSettingsLocation(tab: string): ({ tab: SettingsTabId } & SettingsNavigation) | undefined {
  return Object.hasOwn(RETIRED_SETTINGS_TABS, tab)
    ? RETIRED_SETTINGS_TABS[tab as keyof typeof RETIRED_SETTINGS_TABS]
    : undefined;
}

export function normalizeSettingsTab(tab: string): SettingsTabId {
  return SETTINGS_NAV.find((entry) => entry.id === tab)?.id
    ?? retiredSettingsLocation(tab)?.tab
    ?? DEFAULT_SETTINGS_TAB;
}

// Retain the original resolver for consumers of the settings index.
export const resolveSettingsTab = normalizeSettingsTab;

const SETTINGS_SECTIONS = SETTINGS_NAV.flatMap((entry) =>
  entry.sections.map((section) => ({ tab: entry.id, ...section })),
);

export function findSettingsSection(anchor: string, tab: SettingsTabId, subtab?: SettingsSubtabId | null) {
  const exact = SETTINGS_SECTIONS.filter((section) => section.keywordKeys.includes(anchor));
  const matches = exact.length > 0
    ? exact
    : SETTINGS_SECTIONS.filter((section) => section.prefixes?.some((prefix) => anchor.startsWith(prefix)));
  return matches.find((section) => section.tab === tab && section.subtab === subtab)
    ?? matches.find((section) => section.tab === tab)
    ?? matches[0];
}

export function resolveSettingsLocation(requested: string, options: SettingsNavigation = {}) {
  const legacy = retiredSettingsLocation(requested);
  const preferredTab = normalizeSettingsTab(requested);
  const preferredSubtab = options.subtab ?? legacy?.subtab;
  const requestedAnchor = options.anchor === undefined ? legacy?.anchor ?? null : options.anchor;
  const anchor = requestedAnchor === "settings.iagent" ? "settings.iagent.title" : requestedAnchor;
  const section = anchor ? findSettingsSection(anchor, preferredTab, preferredSubtab) : undefined;
  const tab = section?.tab ?? preferredTab;
  const subtabs = settingsSubtabs(tab);
  const requestedSubtab = section?.subtab ?? preferredSubtab;
  const subtab = subtabs.find((item) => item.id === requestedSubtab)?.id ?? subtabs[0]?.id ?? null;
  return { tab, subtab, anchor };
}

export type SettingsSearchHit = {
  tab: SettingsTabId;
  tabLabelKey: string;
  subtab?: SettingsSubtabId;
  /** Matched row key; null when the destination label itself matched. */
  rowKey: string | null;
};

const SEARCH_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "settings.iagent.security.title": ["totp", "2fa"],
};

export function searchSettings(
  query: string,
  t: (key: string) => string,
  { limit = 8 }: { limit?: number } = {},
): SettingsSearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: SettingsSearchHit[] = [];
  const matches = (key: string) =>
    t(key).toLowerCase().includes(q) || SEARCH_ALIASES[key]?.some((alias) => alias.includes(q));
  for (const entry of SETTINGS_NAV) {
    const base = { tab: entry.id, tabLabelKey: entry.labelKey };
    if (matches(entry.labelKey)) hits.push({ ...base, rowKey: null });
    const seen = new Set<string>();
    for (const { subtab, keywordKeys } of entry.sections) {
      for (const key of keywordKeys) {
        if (key === entry.labelKey || !matches(key)) continue;
        const id = subtab ? `${subtab}:${key}` : key;
        if (seen.has(id)) continue;
        seen.add(id);
        hits.push({ ...base, ...(subtab ? { subtab } : {}), rowKey: key });
      }
    }
  }
  return hits.slice(0, limit);
}
