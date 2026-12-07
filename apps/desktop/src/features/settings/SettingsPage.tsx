import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AppSettings, PluginScenicThemesDestinationMeta } from "@pi-desktop/shared";
import {
  IconActivity,
  IconBot,
  IconMonitor,
  IconPalette,
  IconSearch,
  IconShield,
  IconWrench,
} from "../../components/icons";
import { PluginScenicThemesDestination } from "../../components/settings/PluginScenicThemesDestination";
import { Button, Input, cx } from "../../components/ui";
import { api } from "../../lib/api";
import { pluginViewIcon } from "../../lib/plugin-view-icons";
import { SETTINGS_NAV, findSettingsSection, searchSettings } from "../../lib/settings-search";
import { useAppStore } from "../../stores/app-store";
import { SettingsDestinationContent } from "./SettingsDestinationContent";
import { useSettingsPersistence } from "./useSettingsPersistence";

const DESTINATION_ICONS = {
  account: IconShield,
  billing: IconActivity,
  agent: IconBot,
  tools: IconWrench,
  appearance: IconPalette,
  system: IconMonitor,
};

const ANCHOR_TITLES =
  ".settings-row-title, .settings-card-heading, .about-update-title, summary > span, [aria-label]";

export function SettingsPage() {
  const { t } = useTranslation();
  const tab = useAppStore((s) => s.settingsTab);
  const subtab = useAppStore((s) => s.settingsSubtab);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);
  const settingsAnchor = useAppStore((s) => s.settingsAnchor);
  const settingsTabNonce = useAppStore((s) => s.settingsTabNonce);
  const setSettingsAnchor = useAppStore((s) => s.setSettingsAnchor);
  const { saveSettings } = useSettingsPersistence();

  const [query, setQuery] = useState("");
  const [extensions, setExtensions] = useState<PluginScenicThemesDestinationMeta[]>([]);
  const [selectedExtension, setSelectedExtension] = useState<{ ref: string; nonce: number } | null>(null);
  const activeExtension = selectedExtension?.nonce === settingsTabNonce && !settingsAnchor
    ? extensions.find((entry) => entry.ref === selectedExtension.ref)
    : undefined;

  const contentRef = useRef<HTMLDivElement>(null);
  const settingsSearchRef = useRef<HTMLInputElement>(null);
  const destination = activeExtension
    ? `extension:${activeExtension.ref}`
    : `builtin:${tab}:${subtab ?? ""}`;
  const anchorSection = settingsAnchor ? findSettingsSection(settingsAnchor, tab, subtab) : undefined;
  const fallbackAnchor = anchorSection?.anchor;

  useLayoutEffect(() => {
    settingsSearchRef.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [destination]);

  useEffect(() => {
    let revision = 0;
    const refresh = () => {
      const current = ++revision;
      void api.listPluginScenicThemesDestinations().then(
        (entries) => { if (current === revision) setExtensions(entries); },
        () => { if (current === revision) setExtensions([]); },
      );
    };
    refresh();
    const unsubscribe = api.onPluginChanged(refresh);
    return () => {
      revision += 1;
      unsubscribe();
    };
  }, []);

  // Explicit anchors win over translated headings. Retry while a destination
  // loads, then fall back to its section for keywords that describe a control.
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!settingsAnchor || !content) return;
    const title = t(settingsAnchor).trim();
    const baseTitle = t(settingsAnchor.replace(/(?:Desc|Description|Caption|Subtitle)$/, "")).trim();
    let timer: number | undefined;

    const tryFind = (attempt: number) => {
      const anchors = Array.from(content.querySelectorAll<HTMLElement>("[data-settings-anchor]"));
      const titles = Array.from(content.querySelectorAll<HTMLElement>(ANCHOR_TITLES));
      const findTitle = (text: string) => titles.find((node) =>
        node.textContent?.trim() === text || node.getAttribute("aria-label") === text);
      const match = anchors.find((node) => node.dataset.settingsAnchor === settingsAnchor)
        ?? findTitle(title)
        ?? findTitle(baseTitle)
        ?? (attempt >= 8 ? anchors.find((node) => node.dataset.settingsAnchor === fallbackAnchor) : undefined);
      if (match) {
        const row = match.closest<HTMLElement>(".settings-row")
          ?? match.closest<HTMLElement>(".settings-card-block")
          ?? match;
        for (let disclosure = match.closest("details"); disclosure; disclosure = disclosure.parentElement?.closest("details") ?? null) {
          disclosure.open = true;
        }
        row.scrollIntoView({ block: row.clientHeight > content.clientHeight / 2 ? "start" : "center", inline: "nearest" });
        row.classList.add("settings-anchor-flash");
        window.setTimeout(() => row.classList.remove("settings-anchor-flash"), 1800);
        setSettingsAnchor(null);
      } else if (attempt < 8) {
        timer = window.setTimeout(() => tryFind(attempt + 1), 120);
      } else {
        setSettingsAnchor(null);
      }
    };

    tryFind(0);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [destination, fallbackAnchor, settingsAnchor, settingsTabNonce, t, setSettingsAnchor]);

  const openExtension = (entry: PluginScenicThemesDestinationMeta) => {
    setSettingsTab("tools", { subtab: "extensions", anchor: null });
    setSelectedExtension({ ref: entry.ref, nonce: useAppStore.getState().settingsTabNonce });
  };

  const q = query.trim().toLowerCase();
  const hits = searchSettings(q, t, { limit: Infinity });
  const extensionHits = q
    ? extensions.filter((entry) => [entry.label, ...entry.keywords].some((text) => text.toLowerCase().includes(q)))
    : [];
  const activeNav = SETTINGS_NAV.find((entry) => entry.id === tab);
  const PageIcon = activeExtension ? pluginViewIcon(activeExtension.icon) ?? IconPalette : DESTINATION_ICONS[tab];

  return (
    <div className="settings-shell settings-shell-full">
      <nav className="settings-nav sidebar-surface" aria-label={t("settings.title")}>
        <div className="settings-nav-top">
          <div className="settings-search-wrap">
            <IconSearch size={14} aria-hidden />
            <Input
              ref={settingsSearchRef}
              className="settings-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("settings.searchPlaceholder")}
              aria-label={t("settings.search")}
            />
          </div>
        </div>

        <div className="settings-nav-scroll">
          {!q && SETTINGS_NAV.map((entry) => {
            const Icon = DESTINATION_ICONS[entry.id];
            const active = tab === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                className={cx("settings-nav-item", active && "active")}
                aria-current={active ? "page" : undefined}
                onClick={() => setSettingsTab(entry.id, { subtab: active ? subtab ?? undefined : undefined, anchor: null })}
              >
                <span className="settings-nav-icon"><Icon size={15} aria-hidden /></span>
                <span className="settings-nav-label">{t(entry.labelKey)}</span>
              </button>
            );
          })}
          {q && hits.length === 0 && extensionHits.length === 0 && (
            <div className="settings-nav-empty" role="status">{t("settings.noResults")}</div>
          )}
          {hits.map((hit) => {
            const Icon = DESTINATION_ICONS[hit.tab];
            return (
              <button
                key={`${hit.tab}:${hit.subtab ?? ""}:${hit.rowKey ?? ""}`}
                type="button"
                className="settings-nav-item settings-nav-result"
                onClick={() => setSettingsTab(hit.tab, { subtab: hit.subtab, anchor: hit.rowKey })}
              >
                <span className="settings-nav-icon"><Icon size={15} aria-hidden /></span>
                <span className="settings-search-result-copy">
                  <span className="settings-nav-label">{t(hit.rowKey ?? hit.tabLabelKey)}</span>
                  {hit.rowKey && <span className="settings-search-result-destination">{t(hit.tabLabelKey)}</span>}
                </span>
              </button>
            );
          })}
          {extensionHits.map((entry) => {
            const Icon = pluginViewIcon(entry.icon) ?? IconPalette;
            return (
              <button
                key={entry.ref}
                type="button"
                className="settings-nav-item"
                onClick={() => openExtension(entry)}
              >
                <span className="settings-nav-icon"><Icon size={15} aria-hidden /></span>
                <span className="settings-nav-label">{entry.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <div className="settings-content" ref={contentRef}>
        <div className="settings-content-inner">
          <div className="settings-content-enter">
            {activeExtension && (
              <Button variant="ghost" size="sm" onClick={() => setSelectedExtension(null)}>
                {t("settings.hub.extensions")}
              </Button>
            )}
            <header className="settings-page-header">
              <span className="settings-page-icon" aria-hidden><PageIcon size={18} /></span>
              <h1 className="settings-section-title">{activeExtension?.label ?? t(activeNav?.labelKey ?? "settings.title")}</h1>
            </header>
            {activeExtension ? (
              <PluginScenicThemesDestination
                destination={activeExtension}
                selectTheme={(theme) => saveSettings({ theme: theme as AppSettings["theme"] })}
              />
            ) : (
              <SettingsDestinationContent
                tab={tab}
                subtab={subtab}
                onSubtabChange={(next) => setSettingsTab(tab, { subtab: next, anchor: null })}
                revealAdvanced={anchorSection?.advanced === true}
                extensions={extensions}
                onSelectExtension={openExtension}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
