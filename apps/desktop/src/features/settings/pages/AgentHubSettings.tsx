import type { AppSettings } from "@pi-desktop/shared";
import { AgentSubagentsPage } from "../../../components/settings/AgentSubagentsPage";
import { ModelConfigPage } from "../../../components/settings/ModelConfigPage";
import type { SettingsSubtabId } from "../../../lib/settings-search";
import { ModesSettingsPage } from "../../modes/ModesSettingsPage";
import { AgentBehaviorSettings } from "./AgentBehaviorSettings";

export function AgentHubSettings({
  subtab,
  settings,
  saveSettings,
  onManageIagentAccount,
}: {
  subtab: SettingsSubtabId | null;
  settings: AppSettings | undefined;
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onManageIagentAccount?: () => void;
}) {
  if (subtab === "behavior") {
    return settings && (
      <div data-settings-anchor="settings.agentBehavior">
        <AgentBehaviorSettings settings={settings} saveSettings={saveSettings} />
      </div>
    );
  }
  if (subtab === "subagents") {
    return (
      <div className="settings-stack">
        <div data-settings-anchor="settings.subagents"><AgentSubagentsPage /></div>
        <div data-settings-anchor="modes.settings.title"><ModesSettingsPage /></div>
      </div>
    );
  }
  return (
    <div data-settings-anchor="settings.configuration"><ModelConfigPage onManageIagentAccount={onManageIagentAccount} /></div>
  );
}
