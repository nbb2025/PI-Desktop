import type { AppSettings, PluginScenicThemesDestinationMeta } from "@pi-desktop/shared";
import { useTranslation } from "react-i18next";
import { IconArrowUpRight } from "../../../components/icons";
import { AgentMcpPage } from "../../../components/settings/AgentMcpPage";
import { AgentSkillsPage } from "../../../components/settings/AgentSkillsPage";
import { SidebarModulesSettings } from "../../../components/settings/SidebarModulesSettings";
import { Button } from "../../../components/ui";
import type { SettingsSubtabId } from "../../../lib/settings-search";
import { useAppStore } from "../../../stores/app-store";
import { usePluginBrowseState } from "../../plugins/browse-state";
import { AgentInstructionsSection } from "../agent-sections";
import { ComputerUseSettings } from "../computer-use/ComputerUseSettings";
import { SettingsCard, SettingsRow } from "../primitives";

export function ToolsHubSettings({
  subtab,
  settings,
  saveSettings,
  extensions = [],
  onSelectExtension,
}: {
  subtab: SettingsSubtabId | null;
  settings: AppSettings | undefined;
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  extensions?: readonly PluginScenicThemesDestinationMeta[];
  onSelectExtension?: (entry: PluginScenicThemesDestinationMeta) => void;
}) {
  const { t } = useTranslation();
  const setPage = useAppStore((state) => state.setPage);

  if (subtab === "skills") {
    return (
      <div className="settings-stack">
        <div data-settings-anchor="settings.skills"><AgentSkillsPage /></div>
        <div data-settings-anchor="settings.instructions"><AgentInstructionsSection /></div>
      </div>
    );
  }
  if (subtab === "mcp") {
    return <div data-settings-anchor="settings.mcp"><AgentMcpPage /></div>;
  }
  if (subtab === "extensions") {
    return (
      <div className="settings-stack" data-settings-anchor="settings.hub.extensions">
        <SettingsCard>
          <SettingsRow title={t("nav.pluginMarket")}>
            <Button
              variant="primary"
              onClick={() => {
                usePluginBrowseState.getState().setTab("market");
                setPage("plugins");
              }}
            >
              {t("plugins.browseMarket")}
              <IconArrowUpRight size={14} aria-hidden />
            </Button>
          </SettingsRow>
        </SettingsCard>
        {settings && <SidebarModulesSettings settings={settings} saveSettings={saveSettings} placement="extensions" />}
        {extensions.length > 0 && onSelectExtension && (
          <SettingsCard title={t("settings.groupExtensions")}>
            {extensions.map((entry) => (
              <SettingsRow key={entry.ref} title={entry.label}>
                <Button variant="secondary" onClick={() => onSelectExtension(entry)}>
                  {t("plugins.openSettings")}
                </Button>
              </SettingsRow>
            ))}
          </SettingsCard>
        )}
      </div>
    );
  }
  return settings && <ComputerUseSettings t={t} settings={settings} saveSettings={saveSettings} />;
}
