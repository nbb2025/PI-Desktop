import {
  isComputerUsePluginTool,
  isWindowsOnlyComputerUsePlugin,
  type PluginSummary,
} from "@pi-desktop/shared";
import type { TFunction } from "i18next";
import { useState } from "react";
import { IconCircleAlert } from "../../../components/icons";
import { Button } from "../../../components/ui";
import { useHostCollection } from "../../../hooks/use-host-collection";
import { api } from "../../../lib/api";
import { useAppStore } from "../../../stores/app-store";

const EMPTY_PLUGINS: { plugins: PluginSummary[] } = { plugins: [] };

export function ComputerUsePluginConflicts({ t, platform }: { t: TFunction; platform?: string }) {
  const showToast = useAppStore((state) => state.showToast);
  const { data, setData, reload } = useHostCollection(
    api.listPlugins,
    EMPTY_PLUGINS,
    () => showToast(t("computerUse.pluginCheckFailed"), { variant: "error" }),
  );
  const [disabling, setDisabling] = useState<string | null>(null);
  const conflicts = data.plugins.filter((plugin) => plugin.enabled && (
    plugin.computerUseToolConflict
    || isComputerUsePluginTool({ pluginId: plugin.id, name: plugin.name })
    || plugin.agentExtension?.toolNames.some((name) => isComputerUsePluginTool({ pluginId: plugin.id, name }))
  ));

  async function disable(id: string) {
    if (disabling !== null) return;
    setDisabling(id);
    try {
      await api.disablePlugin(id);
      setData(({ plugins }) => ({ plugins: plugins.filter((plugin) => plugin.id !== id) }));
      await reload();
    } catch {
      showToast(t("computerUse.disableConflictFailed"), { variant: "error" });
    } finally {
      setDisabling(null);
    }
  }

  return conflicts.map((plugin) => (
    <div className="computer-use-plugin-conflict" key={plugin.id}>
      <IconCircleAlert size={16} aria-hidden />
      <div className="computer-use-plugin-conflict-copy" role="status">
        <strong>{t("computerUse.pluginConflictTitle")}</strong>
        <p id={`computer-use-conflict-${plugin.id}`}>{t("computerUse.pluginConflict", { name: plugin.name })}</p>
        {platform && platform !== "win32" && isWindowsOnlyComputerUsePlugin(plugin.id) && (
          <p>{t("computerUse.pluginWindowsOnly")}</p>
        )}
      </div>
      <Button
        size="sm"
        variant="secondary"
        disabled={disabling !== null}
        aria-busy={disabling === plugin.id}
        aria-describedby={`computer-use-conflict-${plugin.id}`}
        onClick={() => void disable(plugin.id)}
      >
        {t("computerUse.disableConflict")}
      </Button>
    </div>
  ));
}
