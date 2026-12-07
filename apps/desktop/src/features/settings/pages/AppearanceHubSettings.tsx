import type { AppSettings, ShortcutPlatform } from "@pi-desktop/shared";
import { KeyboardShortcutsSection } from "../../../components/settings/KeyboardShortcutsSection";
import type { SettingsSubtabId } from "../../../lib/settings-search";
import { AppearanceSettings } from "./AppearanceSettings";
import { ConversationSettings } from "./ConversationSettings";

export function AppearanceHubSettings({
  subtab,
  settings,
  saveSettings,
  platform,
}: {
  subtab: SettingsSubtabId | null;
  settings: AppSettings;
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  platform: ShortcutPlatform;
}) {
  if (subtab === "chat") {
    return (
      <div data-settings-anchor="settings.conversation">
        <ConversationSettings settings={settings} saveSettings={saveSettings} />
      </div>
    );
  }
  if (subtab === "shortcuts") {
    return (
      <div className="settings-stack" data-settings-anchor="settings.shortcuts">
        <KeyboardShortcutsSection settings={settings} platform={platform} saveSettings={saveSettings} />
      </div>
    );
  }
  return (
    <div data-settings-anchor="settings.appearance">
      <AppearanceSettings settings={settings} saveSettings={saveSettings} platform={platform} />
    </div>
  );
}
