import type { RegisteredPluginTool } from "../plugin-runtime";

export function sessionPluginTool(tool: RegisteredPluginTool) {
  const { risk, planSafeActions } = tool;
  return {
    name: tool.fullName,
    description: tool.description,
    parameters: tool.schema ?? { type: "object", properties: {} },
    ...(risk === "low" || risk === "medium" || risk === "high" ? { risk } : {}),
    // Host-core uses this allowlist to admit individual Plan and Goal actions.
    ...(planSafeActions?.length ? { planSafeActions } : {}),
  };
}
