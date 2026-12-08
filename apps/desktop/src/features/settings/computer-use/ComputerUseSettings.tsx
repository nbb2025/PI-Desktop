import { useEffect, useMemo, useState } from "react";
import type { TFunction } from "i18next";
import {
  COMPUTER_USE_DEFAULTS,
  type AppSettings,
  type ComputerCaptureMode,
  type ComputerUseSettings as ComputerUseSettingsValue,
  type ProviderPublic,
  needsAccessibilityRequest,
} from "@pi-desktop/shared";
import { Badge, Button, SettingsToggle } from "../../../components/ui";
import { SettingsMenuSelect } from "../../../components/settings/SettingsMenuSelect";
import { SettingsCard, SettingsRow } from "../primitives";
import { api } from "../../../lib/api";
import { computerUseApi } from "../../computer-use/computer-use-api";
import { useComputerPermission } from "../../computer-use/use-computer-permission";
import { ComputerUsePluginConflicts } from "./ComputerUsePluginConflicts";

const platformLabel = {
  darwin: "computerUse.platformMacos",
  win32: "computerUse.platformWindows",
  linux: "computerUse.platformLinux",
} as const;

/**
 * Computer use settings (ADR 0342, ADR 0344).
 *
 * The three things only the user can decide live here: whether the capability
 * exists at all, which model may drive it, and whether a run may take pixels.
 * The switch is the consent: the agent mints its own desktop-scope grant once
 * it is on. The compact card keeps controls and actionable status only.
 *
 * There is no input-approval row: `confirm-each` has no approval card behind it
 * yet, and a control that narrows nothing would misrepresent the capability.
 */
export function ComputerUseSettings({
  t,
  settings,
  saveSettings,
}: {
  t: TFunction;
  settings: AppSettings;
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>;
}) {
  const value: ComputerUseSettingsValue = settings.computerUse ?? { enabled: false };
  const { capabilities, requesting, waiting, errorCode, requestPermission, refresh } = useComputerPermission();
  const [refreshing, setRefreshing] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [restartFailed, setRestartFailed] = useState(false);
  const [providers, setProviders] = useState<ProviderPublic[]>([]);

  useEffect(() => {
    if (!value.enabled) return;
    let cancelled = false;
    void api
      .listProviders()
      .then((result) => {
        if (!cancelled) setProviders(result.providers.filter((provider) => provider.enabled));
      })
      .catch(() => {
        if (!cancelled) setProviders([]);
      });
    return () => {
      cancelled = true;
    };
  }, [value.enabled]);

  const modelOptions = useMemo(() => {
    const options = [{ id: "", label: t("computerUse.chooseModel") }];
    for (const provider of providers) {
      for (const model of provider.models ?? []) {
        options.push({ id: `${provider.id}\u0000${model.id}`, label: `${provider.name} · ${model.id}` });
      }
    }
    return options;
  }, [providers, t]);

  const selectedModel = value.model ? `${value.model.providerId}\u0000${value.model.modelId}` : "";
  const unsupported = capabilities?.backend === "unsupported";
  const needsPermission = capabilities !== null && needsAccessibilityRequest(capabilities);
  const backendPermissionMissing = capabilities?.applicationAccessibility === "granted"
    && capabilities.accessibility !== "granted";
  const authorized = capabilities?.accessibility === "granted"
    && (capabilities.applicationAccessibility ?? "granted") === "granted";
  const showRecovery = capabilities?.platform === "darwin" && (needsPermission || backendPermissionMissing);

  async function recheckPermission() {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }

  async function restartApp() {
    setRestarting(true);
    setRestartFailed(false);
    try {
      if ((await computerUseApi.relaunchApp()).ok) return;
    } catch {
      // Keep the recovery action available if main could not relaunch.
    }
    setRestarting(false);
    setRestartFailed(true);
  }

  const patch = (next: Partial<ComputerUseSettingsValue>) =>
    void saveSettings({ computerUse: { ...value, ...next } });

  return (
    <SettingsCard title={t("computerUse.title")}>
      <SettingsRow title={t("computerUse.enable")}>
        <SettingsToggle
          label={t("computerUse.enable")}
          checked={value.enabled}
          onChange={() => {
            const enabled = !value.enabled;
            patch({ enabled });
            if (enabled && needsPermission && !requesting) void requestPermission();
          }}
        />
      </SettingsRow>

      {/* Readable before enabling: a platform without a backend should say so
          rather than let the user turn on a feature that cannot act. */}
      <SettingsRow
        title={t("computerUse.platform")}
        detail={unsupported ? t("computerUse.platformUnsupported") : undefined}
      >
        <div className="computer-use-platform-status">
          {capabilities ? (
            <>
              {capabilities.platform !== "other" && <Badge>{t(platformLabel[capabilities.platform])}</Badge>}
              <span role="status">
                <Badge tone={authorized ? "success" : "warning"}>
                  {t(authorized ? "computerUse.permissionAuthorized" : "computerUse.permissionUnauthorized")}
                </Badge>
              </span>
            </>
          ) : !errorCode ? (
            <span className="settings-hint">{t("computerUse.platformUnknown")}</span>
          ) : null}
          {needsPermission && (
            <Button
              size="sm"
              variant={value.enabled ? "primary" : "secondary"}
              className="computer-use-permission-button"
              disabled={requesting || restarting}
              aria-busy={requesting}
              onClick={() => void requestPermission()}
            >
              {t(requesting ? "computerUse.requestingPermission" : "computerUse.requestPermission")}
            </Button>
          )}
          {(capabilities || errorCode) && (
            <Button size="sm" variant="ghost" disabled={requesting || refreshing || restarting}
              aria-busy={refreshing} onClick={() => void recheckPermission()}>
              {t("computerUse.refreshPermission")}
            </Button>
          )}
        </div>
      </SettingsRow>
      {(waiting || errorCode) && (
        <p className="computer-use-status-error" role="status">
          {errorCode
            ? t(capabilities ? "computerUse.permissionRequestFailed" : "computerUse.permissionCheckFailed", { code: errorCode })
            : t("computerUse.permissionPending")}
        </p>
      )}
      {showRecovery && (
        <div className="computer-use-permission-recovery">
          <div className="computer-use-permission-copy">
            {backendPermissionMissing && <p role="status">{t("computerUse.backendPermissionMissing")}</p>}
            <p>{t("computerUse.permissionRecovery")}</p>
            {restartFailed && <p className="computer-use-status-error" role="alert">{t("computerUse.restartFailed")}</p>}
          </div>
          <Button size="sm" disabled={requesting || restarting} aria-busy={restarting}
            onClick={() => void restartApp()}>
            {t("computerUse.restartForPermission")}
          </Button>
        </div>
      )}

      <ComputerUsePluginConflicts
        t={t}
        platform={capabilities?.platform ?? globalThis.window?.piDesktop?.platform}
      />

      {value.enabled && (
        <>
          <SettingsRow title={t("computerUse.model")}>
            <SettingsMenuSelect
              className="settings-model-select"
              label={t("computerUse.model")}
              value={selectedModel}
              onChange={(next) => {
                if (!next) {
                  patch({ model: null });
                  return;
                }
                const [providerId, modelId] = next.split("\u0000");
                if (providerId && modelId) patch({ model: { providerId, modelId } });
              }}
              options={modelOptions}
            />
          </SettingsRow>
          {!value.model && <div className="settings-hint">{t("computerUse.modelMissing")}</div>}

          <SettingsRow title={t("computerUse.capture")}>
            <SettingsMenuSelect
              label={t("computerUse.capture")}
              value={value.defaultCapture ?? COMPUTER_USE_DEFAULTS.capture}
              onChange={(next) => patch({ defaultCapture: next as ComputerCaptureMode })}
              options={[
                { id: "a11y-only", label: t("computerUse.captureA11yOnly") },
                { id: "a11y-and-pixels", label: t("computerUse.captureWithPixels") },
              ]}
            />
          </SettingsRow>
        </>
      )}
    </SettingsCard>
  );
}
