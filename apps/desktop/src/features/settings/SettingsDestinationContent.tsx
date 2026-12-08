import type { PluginScenicThemesDestinationMeta, ShortcutPlatform } from "@pi-desktop/shared";
import { useTranslation } from "react-i18next";
import { Button, SegmentedControl } from "../../components/ui";
import { SETTINGS_NAV, settingsSubtabs, type SettingsSubtabId, type SettingsTabId } from "../../lib/settings-search";
import { AgentHubSettings } from "./pages/AgentHubSettings";
import { AppearanceHubSettings } from "./pages/AppearanceHubSettings";
import { IagentAccountSettings } from "./pages/IagentAccountSettings";
import { IagentBillingSettings } from "./pages/IagentBillingSettings";
import { SystemHubSettings } from "./pages/SystemHubSettings";
import { ToolsHubSettings } from "./pages/ToolsHubSettings";
import { useSettingsPersistence } from "./useSettingsPersistence";

/** Destination body. The startup guide embeds the Models body without its sub-tabs. */
export function SettingsDestinationContent({
  tab,
  subtab,
  onSubtabChange,
  revealAdvanced = false,
  onManageIagentAccount,
  extensions,
  onSelectExtension,
}: {
  tab: SettingsTabId;
  subtab?: SettingsSubtabId | null;
  onSubtabChange?: (subtab: SettingsSubtabId) => void;
  revealAdvanced?: boolean;
  onManageIagentAccount?: () => void;
  extensions?: readonly PluginScenicThemesDestinationMeta[];
  onSelectExtension?: (entry: PluginScenicThemesDestinationMeta) => void;
}) {
  const { t } = useTranslation();
  const { settings, saveSettings, recovering, recoveryFailed, recoverSettings } =
    useSettingsPersistence();
  const platform = (window.piDesktop?.platform ?? "darwin") as ShortcutPlatform;
  const tabs = settingsSubtabs(tab);
  const activeSubtab = subtab ?? tabs[0]?.id ?? null;
  const tabLabel = SETTINGS_NAV.find((entry) => entry.id === tab)?.labelKey ?? "settings.title";
  const tabNeedsSettings = tab === "appearance" || tab === "system"
    || (tab === "agent" && activeSubtab !== "subagents")
    || (tab === "tools" && (activeSubtab === "computer" || activeSubtab === "extensions"));

  return (
    <>
      {activeSubtab && onSubtabChange && (
        <SegmentedControl
          className="settings-hub-tabs"
          role="group"
          label={t(tabLabel)}
          value={activeSubtab}
          onChange={onSubtabChange}
          options={tabs.map(({ id, labelKey }) => ({ value: id, label: t(labelKey) }))}
        />
      )}
      {tabNeedsSettings && !settings && (
        <div className="settings-recovery" role="status" aria-live="polite">
          {recovering ? (
            <>
              <span className="route-pending-indicator" aria-hidden />
              <span>{t("common.loading")}</span>
            </>
          ) : recoveryFailed ? (
            <>
              <span>{t("errors.HOST_UNAVAILABLE")}</span>
              <Button variant="secondary" onClick={() => void recoverSettings()}>
                {t("errors.action.retry")}
              </Button>
            </>
          ) : null}
        </div>
      )}

      {tab === "account" && (
        <div data-settings-anchor="settings.iagent.accountTitle"><IagentAccountSettings /></div>
      )}
      {tab === "billing" && (
        <div data-settings-anchor="settings.iagent.billingTitle"><IagentBillingSettings /></div>
      )}
      {tab === "agent" && (
        <AgentHubSettings
          subtab={activeSubtab}
          settings={settings}
          saveSettings={saveSettings}
          onManageIagentAccount={onManageIagentAccount}
        />
      )}
      {tab === "tools" && (
        <ToolsHubSettings
          subtab={activeSubtab}
          settings={settings}
          saveSettings={saveSettings}
          extensions={extensions}
          onSelectExtension={onSelectExtension}
        />
      )}
      {tab === "appearance" && settings && (
        <AppearanceHubSettings
          subtab={activeSubtab}
          settings={settings}
          saveSettings={saveSettings}
          platform={platform}
        />
      )}
      {tab === "system" && (
        <SystemHubSettings
          settings={settings}
          saveSettings={saveSettings}
          platform={platform}
          revealAdvanced={revealAdvanced}
        />
      )}
    </>
  );
}
