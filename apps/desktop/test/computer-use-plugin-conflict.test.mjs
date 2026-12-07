import assert from "node:assert/strict";
import test from "node:test";
import {
  isComputerUsePluginTool,
  isWindowsOnlyComputerUsePlugin,
  shouldSuppressPluginToolForComputerUse,
} from "../electron/main/computer-use/plugin-conflict.ts";

const star = { pluginId: "CN.Star.Computer-Use", name: "inspect" };
const portable = { pluginId: "com.example.control", name: "cua-driver" };

test("the Windows-only plugin is suppressed outside Windows even with native Computer Use off", () => {
  assert.equal(isWindowsOnlyComputerUsePlugin(star.pluginId), true);
  assert.equal(isWindowsOnlyComputerUsePlugin("com.example.computer-use"), false);
  for (const platform of ["darwin", "linux", "freebsd"]) {
    for (const nativeComputerUseEnabled of [false, true]) {
      assert.equal(shouldSuppressPluginToolForComputerUse(star, { platform, nativeComputerUseEnabled }), true);
    }
  }
  assert.equal(shouldSuppressPluginToolForComputerUse(star, { platform: "win32", nativeComputerUseEnabled: false }), false);
});

test("native Computer Use excludes plugins by ID, registered name, or qualified tool name", () => {
  const tools = [
    star,
    portable,
    { pluginId: "com.example.computer-use" },
    { pluginId: "com.example.control", fullName: "com.example.control::CUA_DRIVER_probe" },
    { pluginId: "com.example.control", fullName: "com.example.control::computer-use-inspect" },
  ];
  for (const platform of ["win32", "darwin", "linux"]) {
    for (const tool of tools) {
      assert.equal(isComputerUsePluginTool(tool), true, JSON.stringify(tool));
      assert.equal(shouldSuppressPluginToolForComputerUse(tool, { platform, nativeComputerUseEnabled: true }), true);
    }
    assert.equal(shouldSuppressPluginToolForComputerUse(portable, { platform, nativeComputerUseEnabled: false }), false);
  }
});

test("native host tools, the embedded Browser, and unrelated plugin tools remain available", () => {
  for (const tool of [
    { pluginId: "", name: "Computer" },
    { pluginId: "host", name: "computer-use" },
    { pluginId: "builtin", name: "cua-driver" },
    { pluginId: "pi.browser", name: "Browser" },
    { pluginId: "com.example.review", fullName: "com.example.review::inspect" },
  ]) {
    assert.equal(isComputerUsePluginTool(tool), false, JSON.stringify(tool));
    assert.equal(shouldSuppressPluginToolForComputerUse(tool, { platform: "darwin", nativeComputerUseEnabled: true }), false);
  }
});
