import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { capabilitiesFromModelConfig, modelConfigWithBinding } from "@pi-desktop/agent-runtime";
register(new URL("./helpers/ts-import-hooks.mjs", import.meta.url));
const { createSessionLaunchRuntime } = await import("../electron/main/runtime/session-launch.ts");
const { projectIagentCatalog } = await import("../electron/main/iagent/catalog.ts");

function launchFixture(t, { providers, iagent }) {
  const root = mkdtempSync(join(tmpdir(), "pi-model-launch-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "reviewer.md");
  const secretReads = [];
  const logs = [];
  const shell = { id: "bash", label: "Bash", dialect: "posix", available: true, isDefault: true };
  const runtime = createSessionLaunchRuntime({
    runtimeState: { host: {
      isAvailable: () => true,
      call: async (method, params) => {
        if (method === "commandShells.list") return { configuredId: "bash", effective: shell, fallback: false, choices: [shell] };
        if (method === "providers.list") return { providers };
        if (method === "providers.getSecret") {
          secretReads.push(params.id);
          return {};
        }
        if (method === "agents.active") return { subagents: [{ id: "reviewer", path }] };
        if (method === "skills.disabledBuiltins") return { disabled: [] };
        if (method === "skills.active") return { skills: [] };
        if (method === "mcp.active") return { servers: [] };
        if (method === "project.memory.get") return {};
        throw new Error(`Unexpected host call ${method}`);
      },
    } },
    logger: { app: (...entry) => logs.push(entry) }, userMcp: { setRecords() {}, toolsForProject: async () => [] },
    plugins: { listLoaded: () => [], getSkills: () => [], getTools: () => [], getAgentExtensions: () => [] },
    sessionProjects: new Map(), dataDir: root, vendorOAuth: {}, iagent,
    modelsDevCatalog: { configureAccount: () => {}, ensureLoaded: async () => {}, findModel: () => undefined },
    getWorkspacePath: () => root, pluginActiveInProject: () => true,
    bindingForModel: (row, id) => row.models.find((m) => m.id === id),
    effectiveSubagentModelConfig: (row, id, catalog) => {
      const modelConfig = modelConfigWithBinding(catalog, row.models.find((m) => m.id === id));
      return { modelConfig, capabilities: capabilitiesFromModelConfig(modelConfig) };
    },
    normalizeThinkingLevel: () => "off",
  });
  return {
    path, secretReads, logs,
    launch: () => runtime.resolveAgentRuntimeLaunch("session", {
      providerId: providers[0].id, modelId: "parent", projectPath: root,
    }, {}),
  };
}

const localProvider = (models) => ({
  id: "fixture-provider", vendorKey: "fixture", name: "Fixture", enabled: true,
  authKind: "none", baseUrl: "http://127.0.0.1:1/v1", apiStyle: "openai-chat",
  models: [{ id: "parent" }, ...models].map((binding) => ({ ...binding, thinkingLevels: ["off"] })),
});

test("launch resolves definition-only pins without granting Task.model selection (#286)", async (t) => {
  const provider = localProvider([
    { id: "private", availableForSubagents: false }, { id: "allowed", availableForSubagents: true },
  ]);
  const providers = [provider];
  const { launch, path } = launchFixture(t, { providers });
  writeFileSync(path, "---\nname: private-reviewer\ndescription: Fixture reviewer\nmodel: fixture/private\nfallbackModels: [fixture/backup]\n---\nInspect the fixture.\n");
  const initial = (await launch()).sidecarParams;
  assert.ok(initial.subagentProviders["fixture/private"]);
  assert.ok(initial.subagentProviders["fixture/backup"]);
  assert.deepEqual(initial.subagents.find((d) => d.name === "private-reviewer").fallbackModels, [{ providerId: "fixture", modelId: "backup" }]);
  assert.deepEqual(initial.subagentModelKeys, ["fixture/allowed"]);
  assert.equal(initial.subagents.find((d) => d.name === "private-reviewer").model.modelId, "private");

  // A pin already in the resolved map still needs an independent opt-in.
  provider.models[1].availableForSubagents = true;
  const optedIn = (await launch()).sidecarParams;
  assert.deepEqual(optedIn.subagentModelKeys, ["fixture/private", "fixture/allowed"]);
  provider.models[1].availableForSubagents = false;
  provider.models[2].availableForSubagents = false;
  const revoked = (await launch()).sidecarParams;
  assert.ok(revoked.subagentProviders["fixture/private"]);
  assert.deepEqual(revoked.subagentModelKeys, []);

  // A second configured account sharing the vendor alias cannot lend its
  // opt-in to the first account's private pin.
  providers.push({ ...provider, id: "other-account", name: "Other", models: [
    { id: "private", availableForSubagents: true, thinkingLevels: ["off"] },
  ] });
  const collision = (await launch()).sidecarParams;
  assert.equal(collision.subagentProviders["fixture/private"].id, provider.id);
  assert.equal(collision.subagentProviders["other-account/private"].id, "other-account");
  assert.deepEqual(collision.subagentModelKeys, ["other-account/private"]);
});

test("a local session resolves managed pins and opted-in models by group and drops a revoked group", async (t) => {
  const groups = [2, 8].map((id) => ({ id, name: "Shared gateway", platform: "openai", status: "active" }));
  const catalog = {
    group_order: [2, 8],
    models: groups.flatMap(({ id }) => [
      { group_id: id, id: "shared", context_length: 180_000, max_output_tokens: 6_144 },
      { group_id: id, id: "private", context_length: 55_000, max_output_tokens: 4_096 },
    ]),
  };
  const metadata = (_provider, modelId) => modelId === "shared"
    ? { reasoning: true, supportedThinkingLevels: ["low", "high"] }
    : undefined;
  const project = () => projectIagentCatalog(41, groups, catalog, 0, metadata).providers;
  const [first, second] = project();
  let visible = [];
  let revoked = false;
  let refreshes = 0;
  const { path, launch, secretReads, logs } = launchFixture(t, {
    providers: [localProvider([])],
    iagent: {
      status: async () => ({ account: { id: 41 }, sync: "idle" }),
      providers: () => visible,
      refresh: async () => {
        refreshes += 1;
        visible = project();
        for (const provider of visible) {
          provider.models.find(({ id }) => id === "shared").availableForSubagents = true;
        }
      },
      async resolveChat(id, modelId) {
        const provider = visible.find((item) => item.id === id);
        assert.ok(provider?.models.some(({ id }) => id === modelId));
        if (revoked && id === first.id) throw new Error("private gateway failure");
        return { provider, modelId, value: `group-key-${id}` };
      },
    },
  });
  const diagnostics = () => logs.findLast(([, , message]) => message === "subagent definitions have problems")?.[3].data.diagnostics;
  writeFileSync(path, "---\nname: reviewer\ndescription: Fixture reviewer\n---\nInspect.\n");
  const cold = (await launch()).sidecarParams;
  assert.equal(refreshes, 1);
  assert.deepEqual(cold.subagentModelKeys, [`${first.id}/shared`, `${second.id}/shared`]);
  assert.equal(cold.subagentProviders[`${first.id}/shared`].apiKey, `group-key-${first.id}`);
  assert.equal(cold.subagentProviders[`${second.id}/shared`].apiKey, `group-key-${second.id}`);
  assert.equal(cold.subagentProviders[`${first.id}/shared`].modelConfig.maxTokens, 6_144);
  assert.deepEqual(cold.subagentProviders[`${first.id}/shared`].supportedThinkingLevels, ["low", "high"]);

  writeFileSync(path, `---\nname: reviewer\ndescription: Fixture reviewer\nmodel: ${first.id}/private\n---\nInspect.\n`);
  const pinned = (await launch()).sidecarParams;
  assert.equal(refreshes, 2);
  assert.equal(pinned.subagentProviders[`${first.id}/private`].modelConfig.contextWindow, 55_000);
  assert.deepEqual(pinned.subagentModelKeys, cold.subagentModelKeys);

  revoked = true;
  const afterRevocation = (await launch()).sidecarParams;
  assert.deepEqual(afterRevocation.subagentModelKeys, [`${second.id}/shared`]);
  assert.equal(afterRevocation.subagentProviders[`${first.id}/private`], undefined);
  assert.equal(afterRevocation.subagentProviders[`${first.id}/shared`], undefined);
  assert.deepEqual(diagnostics(), [`reviewer: managed provider "${first.name}" could not resolve "private"`]);

  groups[0].status = "inactive";
  const afterRemoval = (await launch()).sidecarParams;
  assert.deepEqual(afterRemoval.subagentModelKeys, [`${second.id}/shared`]);
  assert.equal(afterRemoval.subagentProviders[`${first.id}/private`], undefined);
  assert.deepEqual(diagnostics(), [`reviewer: managed provider "${first.id}" is unavailable for "private"`]);
  assert.doesNotMatch(JSON.stringify(logs), /private gateway failure|group-key/);
  assert.deepEqual(new Set(secretReads), new Set(["fixture-provider"]));
});
