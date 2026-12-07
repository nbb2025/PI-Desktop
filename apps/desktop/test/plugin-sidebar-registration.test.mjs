import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import ts from "typescript";
import { IPC, isComputerUsePluginTool } from "@pi-desktop/shared";

// Exercise the production plugin list (Electron is the external boundary).
function listFor(row, runtime) {
  const source = fs.readFileSync(new URL("../electron/main/ipc/plugin-ipc.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  new Function("exports", "require", outputText)(exports, (name) => name === "@pi-desktop/shared" ? { IPC, isComputerUsePluginTool } : {});
  const routes = new Map();
  exports.registerPluginIpc({ registrar: { handle: (id, handler) => routes.set(id, handler), handleWithEvent() {} },
    getHost: () => ({ call: async () => ({ plugins: [row] }) }), rememberPluginScopes() {},
    plugins: { getAgentExtensions: () => [], getTools: () => runtime.tools ?? [],
      rendererDescriptor: () => undefined, getComposerTransforms: () => [], getLoaded: () => runtime.loaded } });
  return async () => (await routes.get(IPC.invoke.pluginList)()).plugins[0];
}

test("sidebar opt-in is a live, declared registration rather than an installed plugin identity", async () => {
  const row = { id: "any.team", enabled: true, status: "ready" };
  const loaded = { ready: false, disposing: false, manifest: { contributes: {} } };
  const runtime = { loaded };
  const list = listFor(row, runtime);
  const read = async () => (await list()).sessionCollaborationSidebar;
  assert.equal(await read(), undefined);
  loaded.manifest.contributes.sessionCollaborationSidebar = true;
  assert.equal(await read(), undefined, "initializing");
  loaded.ready = true;
  assert.equal(await read(), true);
  row.enabled = false;
  assert.equal(await read(), undefined);
  row.enabled = true; loaded.disposing = true;
  assert.equal(await read(), undefined);
  runtime.loaded = undefined;
  assert.equal(await read(), undefined);
});

test("plugin inventory identifies a Computer Use tool even when the plugin name lacks the marker", async () => {
  const row = { id: "com.example.utility", enabled: true, status: "ready" };
  const tools = [{ pluginId: row.id, name: "probe", fullName: "utility::cua_driver_probe" }];
  const read = listFor(row, { tools });
  assert.equal((await read()).computerUseToolConflict, true);
  row.enabled = false;
  assert.equal((await read()).computerUseToolConflict, undefined);
});
