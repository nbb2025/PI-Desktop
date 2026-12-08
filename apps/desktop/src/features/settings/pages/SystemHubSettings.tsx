import type { AppSettings, ShortcutPlatform } from "@pi-desktop/shared";
import { useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ConfigSyncPage } from "../../../components/settings/ConfigSyncPage";
import { RemoteHostsPage } from "../../../components/settings/RemoteHostsPage";
import { SettingsDisclosure } from "../../../components/settings/SettingsDisclosure";
import { Badge } from "../../../components/ui";
import { ProjectsPage } from "../../../pages/ProjectsPage";
import { useAppStore } from "../../../stores/app-store";
import { UpdatesRow } from "../agent-sections";
import { DeveloperSection } from "../developer-sections";
import { VoiceSettingsSection } from "../voice/VoiceSettingsSection";
import { AboutSettings } from "./AboutSettings";
import { ExperimentalSettings } from "./ExperimentalSettings";
import { SystemSettings } from "./SystemSettings";

export function SystemHubSettings({
  settings,
  saveSettings,
  platform,
  revealAdvanced,
}: {
  settings: AppSettings | undefined;
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  platform: ShortcutPlatform;
  revealAdvanced: boolean;
}) {
  const { t, i18n } = useTranslation();
  const version = useAppStore((state) => state.version?.version);
  const [projectCount, setProjectCount] = useState<number>();
  const [advancedOpen, setAdvancedOpen] = useState(revealAdvanced);
  useLayoutEffect(() => {
    if (revealAdvanced) setAdvancedOpen(true);
  }, [revealAdvanced]);
  const showAdvanced = revealAdvanced || advancedOpen;

  return (
    <div className="settings-stack">
      <UpdatesRow currentVersion={version} settings={settings ?? null} saveSettings={saveSettings} />
      {settings && (
        <div data-settings-anchor="settings.system">
          <SystemSettings settings={settings} saveSettings={saveSettings} platform={platform} />
        </div>
      )}
      <AboutSettings />
      <SettingsDisclosure
        title={t("settings.projectArchive")}
        className="settings-project-archive"
        data-settings-anchor="settings.projectArchive"
        badge={projectCount === undefined ? null : (
          <Badge>{new Intl.NumberFormat(i18n.resolvedLanguage ?? i18n.language).format(projectCount)}</Badge>
        )}
      >
        <ProjectsPage onProjectCountChange={setProjectCount} />
      </SettingsDisclosure>
      <SettingsDisclosure
        title={t("settings.hub.advanced")}
        className="settings-advanced"
        data-settings-anchor="settings.hub.advanced"
        open={showAdvanced}
        onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
      >
        {showAdvanced && (
          <div className="settings-stack">
            {settings && (
              <>
                <ExperimentalSettings settings={settings} saveSettings={saveSettings} />
                <VoiceSettingsSection t={t} settings={settings} saveSettings={saveSettings} />
              </>
            )}
            <section className="settings-hub-section" data-settings-anchor="settings.configSync.title">
              <h2 className="settings-card-heading">
                {t("settings.configSync.title")}
                <Badge tone="warning">{t("settings.configSync.experimental")}</Badge>
              </h2>
              <ConfigSyncPage />
            </section>
            <section className="settings-hub-section" data-settings-anchor="settings.remoteHosts.title">
              <h2 className="settings-card-heading">
                {t("settings.remoteHosts.title")}
                <Badge tone="warning">{t("settings.remoteHosts.experimental")}</Badge>
              </h2>
              <RemoteHostsPage />
            </section>
            {settings && <DeveloperSection settings={settings} saveSettings={saveSettings} />}
          </div>
        )}
      </SettingsDisclosure>
    </div>
  );
}
