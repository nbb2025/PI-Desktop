import { APP_NAME, GITHUB_REPO } from "@pi-desktop/shared";
import { useTranslation } from "react-i18next";
import { api } from "../../../lib/api";
import { useAppStore } from "../../../stores/app-store";
import { Button } from "../../../components/ui";
import { IconExternal } from "../../../components/icons";
import { SettingsCard, SettingsRow } from "../primitives";
import { useStartupGuideRequest } from "../../startup/startup-guide-request";

export function AboutSettings() {
  const { t } = useTranslation();
  const version = useAppStore((s) => s.version);
  return (
    <div className="settings-stack">
      <div className="settings-about-hero" data-settings-anchor="settings.about">
        <div className="settings-about-hero-name">{version?.name || APP_NAME}</div>
        <div className="settings-about-hero-version">
          {t("settings.aboutVersion", { version: version?.version ?? "" })}
        </div>
        <div className="settings-about-hero-meta">
          protocol {version?.protocolVersion} · host {version?.hostVersion}
        </div>
      </div>
      <SettingsCard
        title={t("settings.aboutOpenSourceTitle")}
        caption={t("settings.aboutOpenSourceAttribution")}
      >
        <SettingsRow title={t("settings.aboutSourceRepository")}>
          <Button variant="secondary" onClick={() => void api.browserOpenExternal(`https://github.com/${GITHUB_REPO}`)}>
            {t("settings.aboutOpenRepository")}
            <IconExternal size={13} aria-hidden="true" />
          </Button>
        </SettingsRow>
        <SettingsRow title={t("settings.aboutLicenseText")}>
          <Button variant="secondary" onClick={() => void api.browserOpenExternal("https://www.gnu.org/licenses/lgpl-3.0.html")}>
            {t("settings.aboutReadLicense")}
            <IconExternal size={13} aria-hidden="true" />
          </Button>
        </SettingsRow>
      </SettingsCard>
      <SettingsCard>
        <SettingsRow
          title={t("settings.startupGuide")}
          description={t("settings.startupGuideDesc")}
        >
          <Button
            variant="secondary"
            data-action="replay-startup-guide"
            onClick={() => useStartupGuideRequest.getState().request()}
          >
            {t("settings.openStartupGuide")}
          </Button>
        </SettingsRow>
        <SettingsRow title={t("settings.logs")}>
          <Button variant="secondary" onClick={() => void api.openLogs()}>
            {t("settings.openLogs")}
          </Button>
        </SettingsRow>
        <SettingsRow
          title={t("settings.feedback")}
          description={t("settings.feedbackDesc")}
        >
          <Button
            variant="secondary"
            onClick={() => void api.openFeedback().catch(() => undefined)}
          >
            {t("settings.openFeedback")}
          </Button>
        </SettingsRow>
      </SettingsCard>
    </div>
  );
}
