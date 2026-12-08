import type { RuntimeProviderConfig } from "@pi-desktop/agent-runtime";
import { isIagentProvider, type ComputerModelBinding, type ProviderPublic } from "@pi-desktop/shared";
import type { HostProcess } from "../host-process";

/**
 * Resolve the user's computer-use model into a provider config.
 *
 * It is deliberately its own binding rather than the conversation model
 * (ADR 0342 §9), so it is resolved the way image generation resolves its
 * binding: from the provider row the user picked, with its own secret. A
 * binding whose provider is gone, disabled, or missing its key resolves to
 * `null`, and the tool reports an unconfigured feature instead of quietly
 * running on the chat model.
 *
 * Managed rows use the iAgent account's dispatch path. Catalog metadata
 * preserves their input modalities while the loop keeps thinking off.
 */
export async function resolveComputerUseProvider(input: {
  host: Pick<HostProcess, "call">;
  binding: ComputerModelBinding;
  resolveAuth?: (providerId: string) => Promise<unknown>;
  resolveIagentChat?: (
    providerId: string, modelId: string,
  ) => Promise<{ provider: ProviderPublic; modelId: string; value: string } | undefined>;
  resolveModelConfig?: (
    provider: ProviderPublic, modelId: string,
  ) => Promise<RuntimeProviderConfig["modelConfig"]>;
}): Promise<RuntimeProviderConfig | null> {
  if (isIagentProvider(input.binding.providerId)) {
    const managed = await input.resolveIagentChat?.(input.binding.providerId, input.binding.modelId)
      .catch(() => undefined);
    if (!managed?.provider.enabled || !managed.value) return null;

    const { provider, modelId, value } = managed;
    const modelConfig = await input.resolveModelConfig?.(provider, modelId);
    return {
      id: provider.id,
      name: provider.name,
      ...(provider.vendorKey ? { vendorKey: provider.vendorKey } : {}),
      ...(provider.baseUrl ? { baseUrl: provider.baseUrl } : {}),
      modelId,
      apiKey: value,
      ...(provider.authKind ? { authKind: provider.authKind } : {}),
      ...(provider.apiStyle ? { apiStyle: provider.apiStyle } : {}),
      ...(provider.headers ? { headers: provider.headers } : {}),
      supportsReasoning: false,
      supportedThinkingLevels: ["off"],
      ...(modelConfig ? {
        modelConfig: { ...modelConfig, reasoning: false, supportedThinkingLevels: ["off"] },
      } : {}),
    };
  }

  const { provider } = await input.host.call<{ provider?: ProviderPublic }>("providers.get", {
    id: input.binding.providerId,
  });
  if (!provider?.enabled) return null;

  const needsSecret = provider.authKind !== "oauth" && provider.authKind !== "none";
  let apiKey = "";
  if (needsSecret) {
    const { value } = await input.host.call<{ value?: string }>("providers.getSecret", {
      id: provider.id,
    });
    if (!value) return null;
    apiKey = value;
  }

  return {
    id: provider.id,
    name: provider.name,
    ...(provider.vendorKey ? { vendorKey: provider.vendorKey } : {}),
    ...(provider.baseUrl ? { baseUrl: provider.baseUrl } : {}),
    modelId: input.binding.modelId,
    apiKey,
    ...(provider.authKind ? { authKind: provider.authKind } : {}),
    ...(provider.apiStyle ? { apiStyle: provider.apiStyle } : {}),
    supportsReasoning: false,
    supportedThinkingLevels: ["off"],
    ...(provider.headers ? { headers: provider.headers } : {}),
    ...(provider.authKind === "oauth" && input.resolveAuth
      ? { resolveAuth: () => input.resolveAuth!(provider.id) as never }
      : {}),
  } as RuntimeProviderConfig;
}
