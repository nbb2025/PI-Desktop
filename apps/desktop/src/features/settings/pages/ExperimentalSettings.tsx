import type { AppSettings } from "@pi-desktop/shared";
import { useTranslation } from "react-i18next";
import { SettingsToggle } from "../../../components/ui";
import { SettingsCard, SettingsRow } from "../primitives";

export function ExperimentalSettings({
  settings,
  saveSettings,
}: {
  settings: AppSettings;
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>;
}) {
  const { t } = useTranslation();
  return (
    <SettingsCard title={t("settings.execution")}>
      <SettingsRow
        title={t("settings.foregroundCacheWarming")}
        description={t("settings.foregroundCacheWarmingDesc")}
      >
        <SettingsToggle
          checked={settings.foregroundCacheWarmingEnabled === true}
          label={t("settings.foregroundCacheWarming")}
          onChange={() => void saveSettings({ foregroundCacheWarmingEnabled: !settings.foregroundCacheWarmingEnabled })}
        />
      </SettingsRow>
      <SettingsRow title={t("settings.backgroundJobContinuation")} description={t("settings.backgroundJobContinuationDesc")}>
        <SettingsToggle
          checked={settings.backgroundJobContinuationEnabled === true}
          label={t("settings.backgroundJobContinuation")}
          onChange={() => void saveSettings({ backgroundJobContinuationEnabled: settings.backgroundJobContinuationEnabled !== true })}
        />
      </SettingsRow>
      <SettingsRow title={t("settings.codemode")} description={t("settings.codemodeDesc")}>
        <SettingsToggle
          checked={settings.codemodeEnabled === true}
          label={t("settings.codemode")}
          onChange={() => void saveSettings({ codemodeEnabled: settings.codemodeEnabled !== true })}
        />
      </SettingsRow>
      <SettingsRow
        title={t("settings.infiniteProviderRetry")}
        description={t("settings.infiniteProviderRetryDesc")}
      >
        <SettingsToggle
          checked={settings.infiniteProviderRetry === true}
          label={t("settings.infiniteProviderRetry")}
          onChange={() => void saveSettings({ infiniteProviderRetry: settings.infiniteProviderRetry !== true })}
        />
      </SettingsRow>
      <SettingsRow
        title={t("settings.scheduledTasks")}
        description={t("settings.scheduledTasksDesc")}
      >
        <SettingsToggle
          checked={settings.scheduledTasksEnabled !== false}
          label={t("settings.scheduledTasks")}
          onChange={() => void saveSettings({
            scheduledTasksEnabled: settings.scheduledTasksEnabled === false,
          })}
        />
      </SettingsRow>
    </SettingsCard>
  );
}
