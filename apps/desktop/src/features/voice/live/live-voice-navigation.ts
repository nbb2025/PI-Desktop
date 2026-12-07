import { useAppStore } from "../../../stores/app-store";

export function openLiveVoiceSettings() {
  useAppStore.getState().setSettingsTab("voice");
}
