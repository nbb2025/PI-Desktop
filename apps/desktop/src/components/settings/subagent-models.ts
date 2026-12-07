/**
 * Model pins offered by the subagent create/edit sheet.
 *
 * A definition stores `provider/modelId` (or nothing, to inherit the session).
 * The sheet lists the same configured, runnable models as the Composer.
 */
import {
  isIagentProvider,
  modelWireIdsEqual as sameComposerModelId,
  type ModelInfo,
  type ProviderPublic,
} from "@pi-desktop/shared";
import { defaultModelOptions } from "./default-model";

export type SubagentModelChoice = {
  /** Frontmatter `model:` value. */
  value: string;
  modelId: string;
  providerId: string;
  providerName: string;
  vendorKey: string;
};

export type SubagentModelChoiceGroup = {
  providerId: string;
  providerName: string;
  choices: SubagentModelChoice[];
};

/** True when the Composer would offer this provider's configured models. */
export function isSubagentModelProvider(provider: ProviderPublic): boolean {
  return (
    provider.enabled &&
    (provider.hasSecret || Boolean(provider.hasOauth) || provider.authKind === "none")
  );
}

type ModelPinProvider = Pick<ProviderPublic, "vendorKey" | "name"> &
  Partial<Pick<ProviderPublic, "id" | "managedBy">>;

function isManagedModelProvider(provider: Pick<ModelPinProvider, "id" | "managedBy">): boolean {
  return provider.managedBy === "iagent" || isIagentProvider(provider.id ?? "");
}

/**
 * The pin a definition writes for one configured model.
 *
 * Managed groups use their account-scoped ids. Locally configured providers
 * use the vendor key or the display name of a custom endpoint.
 */
export function subagentModelPin(
  provider: ModelPinProvider,
  modelId: string,
): string {
  if (provider.id && isManagedModelProvider(provider)) return `${provider.id}/${modelId}`;
  const vendorKey = provider.vendorKey.trim();
  const providerPart =
    vendorKey && providerAlias(vendorKey) !== "custom"
      ? vendorKey
      : provider.name.trim();
  return `${providerPart}/${modelId}`;
}

function providerAlias(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * Split a pin into its provider half and model half, or null when it is not a
 * pin at all.
 *
 * Only the slash is structural. The provider half is matched by a normalized
 * alias at both ends of the app (`findProvider` in `agent-runtime` and
 * `providerAlias` here), so a display name is a valid spelling — and a custom
 * endpoint's display name may contain spaces. The editor validates drafts with
 * this same function so the picker can never offer an option it would reject.
 */
export function subagentModelPinParts(
  pin: string,
): { providerPart: string; modelId: string } | null {
  const trimmed = pin.trim();
  const slash = trimmed.indexOf("/");
  if (slash < 1 || slash === trimmed.length - 1) return null;
  return {
    providerPart: trimmed.slice(0, slash),
    modelId: trimmed.slice(slash + 1),
  };
}

export function pinMatchesChoice(pin: string, choice: SubagentModelChoice): boolean {
  const parts = subagentModelPinParts(pin);
  if (!parts) return false;
  if (!sameComposerModelId(parts.modelId, choice.modelId)) return false;
  if (parts.providerPart === choice.providerId) return true;
  const canonicalProviderPart = subagentModelPinParts(choice.value)?.providerPart;
  if (isIagentProvider(parts.providerPart) || canonicalProviderPart === choice.providerId) return false;
  const alias = providerAlias(parts.providerPart);
  if (!alias) return false;
  if (canonicalProviderPart && providerAlias(canonicalProviderPart) === alias) {
    return true;
  }
  // Legacy display-name pins still select a vendor-key option.
  return providerAlias(choice.providerName) === alias;
}

/** Saved-row identity is independent of whether the picker can offer it. */
export function subagentModelDisplay(
  pin: string,
  providers: readonly ProviderPublic[],
  imageGeneration?: import("@pi-desktop/shared").ImageGenerationBindings | null,
  discovered?: Record<string, readonly ModelInfo[] | undefined>,
): { providerId: string; providerName: string; modelId: string; status: "available" | "disabled" | "unavailable" } | null {
  const parts = subagentModelPinParts(pin);
  if (!parts) return null;
  const exact = providers.find((provider) => provider.id === parts.providerPart);
  if (!exact && isIagentProvider(parts.providerPart)) return null;
  const alias = providerAlias(parts.providerPart);
  const matches = exact ? [exact] : providers.filter((provider) => alias && !isManagedModelProvider(provider) && (
    providerAlias(provider.name) === alias ||
    (alias !== "custom" && providerAlias(provider.vendorKey) === alias)
  ));
  // Resolve the provider before its model: a duplicate alias must not silently
  // identify another account just because only that account has the binding.
  if (matches.length !== 1) return null;
  const provider = matches[0];
  const model = defaultModelOptions([provider], imageGeneration, discovered).find((option) =>
    sameComposerModelId(parts.modelId, option.modelId));
  if (!model) return null;
  return {
    providerId: provider.id,
    providerName: provider.name,
    modelId: model.modelId,
    status: !provider.enabled ? "disabled" : isSubagentModelProvider(provider) ? "available" : "unavailable",
  };
}

function uniqueProviderPart(
  provider: ProviderPublic,
  providers: readonly ProviderPublic[],
): string {
  if (isManagedModelProvider(provider)) return provider.id;
  const vendorKey = provider.vendorKey.trim();
  const vendorAlias = providerAlias(vendorKey);
  const vendorIsUsable = Boolean(vendorAlias) && vendorAlias !== "custom";
  if (
    vendorIsUsable &&
    providers.filter((candidate) => providerAlias(candidate.vendorKey) === vendorAlias)
      .length === 1
  ) {
    return vendorKey;
  }

  const name = provider.name.trim();
  const nameAlias = providerAlias(name);
  if (
    name &&
    nameAlias &&
    providers.filter((candidate) => providerAlias(candidate.name) === nameAlias).length === 1
  ) {
    return name;
  }

  return provider.id;
}

/** Configured models the sheet can pin, in provider order, with unambiguous pins. */
export function subagentModelChoices(
  providers: readonly ProviderPublic[],
  imageGeneration?: import("@pi-desktop/shared").ImageGenerationBindings | null,
  discovered?: Record<string, readonly ModelInfo[] | undefined>,
): SubagentModelChoice[] {
  const runnableProviders = providers.filter(isSubagentModelProvider);
  const aliasProviders = runnableProviders.filter((provider) => !isManagedModelProvider(provider));
  const seen = new Set<string>();
  const choices: SubagentModelChoice[] = [];
  for (const { provider, modelId } of defaultModelOptions(
    runnableProviders,
    imageGeneration,
    discovered,
  )) {
    const value = `${uniqueProviderPart(provider, aliasProviders)}/${modelId}`;
    if (seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    choices.push({
      value,
      modelId,
      providerId: provider.id,
      providerName: provider.name,
      vendorKey: provider.vendorKey,
    });
  }
  return choices;
}

export function groupSubagentModelChoices(
  choices: readonly SubagentModelChoice[],
): SubagentModelChoiceGroup[] {
  const groups: SubagentModelChoiceGroup[] = [];
  for (const choice of choices) {
    const last = groups[groups.length - 1];
    if (last && last.providerId === choice.providerId) last.choices.push(choice);
    else {
      groups.push({
        providerId: choice.providerId,
        providerName: choice.providerName,
        choices: [choice],
      });
    }
  }
  return groups;
}

/**
 * Value the native select should hold for a draft pin. A pin written with the
 * display name still highlights the vendor-key option, so the list does not
 * grow a duplicate row for the same model.
 */
export function subagentModelSelectValue(
  pin: string,
  choices: readonly SubagentModelChoice[],
): string {
  const trimmed = pin.trim();
  if (!trimmed) return "";
  const match = choices.find((choice) => pinMatchesChoice(trimmed, choice));
  return match?.value ?? trimmed;
}

/**
 * A pin that is not in the configured list, so the select must keep it as an
 * extra option instead of snapping to inherit on edit.
 */
export function subagentModelOrphanPin(
  pin: string,
  choices: readonly SubagentModelChoice[],
): string | null {
  const trimmed = pin.trim();
  if (!trimmed) return null;
  if (choices.some((choice) => pinMatchesChoice(trimmed, choice))) return null;
  return trimmed;
}
