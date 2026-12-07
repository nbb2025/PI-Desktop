import {
  isComputerUsePluginTool,
  isWindowsOnlyComputerUsePlugin,
  type ComputerUsePluginTool,
} from "@pi-desktop/shared";

export { isComputerUsePluginTool, isWindowsOnlyComputerUsePlugin };

export function shouldSuppressPluginToolForComputerUse(
  tool: ComputerUsePluginTool,
  { platform, nativeComputerUseEnabled }: {
    platform: NodeJS.Platform;
    nativeComputerUseEnabled: boolean;
  },
): boolean {
  return (platform !== "win32" && isWindowsOnlyComputerUsePlugin(tool.pluginId))
    || (nativeComputerUseEnabled && isComputerUsePluginTool(tool));
}
