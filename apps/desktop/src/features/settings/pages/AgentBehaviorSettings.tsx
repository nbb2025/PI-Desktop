import type { AppSettings, GlobalPermissionMode } from "@pi-desktop/shared";
import { useTranslation } from "react-i18next";
import { SegmentedControl } from "../../../components/ui";
import { SettingsMenuSelect } from "../../../components/settings/SettingsMenuSelect";
import { CommandShellRow, SettingsCard, SettingsRow } from "../primitives";

export function AgentBehaviorSettings({
  settings,
  saveSettings,
}: {
  settings: AppSettings;
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>;
}) {
  const { t } = useTranslation();
  return (
    <div className="settings-stack">
      <SettingsCard
        title={t("settings.sessionDefaults")}
        caption={t("settings.sessionDefaultsCaption")}
      >
        <SettingsRow title={t("settings.mode")} description={t("settings.modeDesc")}>
          <SegmentedControl
            value={settings.defaultMode ?? "agent"}
            onChange={(value) => void saveSettings({ defaultMode: value })}
            options={[
              { value: "agent", label: t("settings.modeAgent") },
              { value: "plan", label: t("settings.modePlan") },
              { value: "goal", label: t("settings.modeGoal") },
            ]}
            label={t("settings.mode")}
            role="group"
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.permissionMode")}
          description={t("settings.permissionModeDesc")}
        >
          <SettingsMenuSelect
            className="settings-permission-select"
            label={t("settings.permissionMode")}
            value={settings.defaultPermissionMode ?? "ask"}
            onChange={(mode) =>
              void saveSettings({
                defaultPermissionMode: mode as GlobalPermissionMode,
              })
            }
            options={[
              { id: "ask", label: t("settings.permissionModeAsk") },
              {
                id: "accept-edits",
                label: t("settings.permissionModeAcceptEdits"),
              },
              { id: "auto", label: t("settings.permissionModeAuto") },
            ]}
          />
        </SettingsRow>
        <CommandShellRow settings={settings} saveSettings={saveSettings} />
      </SettingsCard>
    </div>
  );
}
