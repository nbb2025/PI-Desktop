import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import test from "node:test";
import { repositoryRoot, resolveElectronBinary } from "../../../scripts/e2e/boot.mjs";

const root = repositoryRoot();
const { build } = createRequire(join(root, "packages/agent-runtime/package.json"))("esbuild");

test("iAgent onboarding and settings complete sign-in, security, billing, image models and BYOK", {
  timeout: 45_000,
  skip: process.platform === "linux" && !process.env.DISPLAY ? "Isolated Electron UI test requires a display" : false,
}, async () => {
  const fixture = await mkdtemp(join(tmpdir(), "pi-iagent-settings-ui-"));
  try {
    const modules = join(root, "apps/desktop/node_modules");
    await build({
      entryPoints: [join(root, "apps/desktop/test/fixtures/iagent-settings-user-path.tsx")],
      outfile: join(fixture, "renderer.js"),
      bundle: true,
      platform: "browser",
      format: "esm",
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"', "import.meta.env.DEV": "false" },
      alias: { "@pi-desktop/i18n": join(root, "packages/i18n/src") },
      nodePaths: [modules],
      plugins: [{
        name: "empty-announcement-catalog",
        setup(plugin) {
          // The fixture has no release announcements; production Vite expands the asset globs.
          plugin.onResolve({ filter: /announcements\/catalog$/ }, () => ({
            path: "announcements", namespace: "test-catalog",
          }));
          plugin.onLoad({ filter: /.*/, namespace: "test-catalog" }, () => ({
            contents: `
              export const RELEASE_ANNOUNCEMENT = null;
              export const hasAnnouncementContent = () => false;
              export const loadAnnouncementContent = async () => null;
            `,
          }));
        },
      }, {
        name: "url-assets",
        setup(plugin) {
          plugin.onResolve({ filter: /\?url$/ }, ({ path, resolveDir }) => ({
            path: join(resolveDir, path.slice(0, -4)), namespace: "url-asset",
          }));
          plugin.onLoad({ filter: /.*/, namespace: "url-asset" }, async ({ path }) => ({
            contents: await readFile(path), loader: "file",
          }));
        },
      }],
    });
    await writeFile(join(fixture, "index.html"), `
      <!doctype html><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'">
      <div id="root"></div><script type="module" src="renderer.js"></script>
    `);
    await writeFile(join(fixture, "main.cjs"), `
      const { app, BrowserWindow } = require("electron");
      const { join } = require("node:path");
      app.setPath("userData", join(__dirname, "profile"));
      app.whenReady().then(async () => {
        const window = new BrowserWindow({
          show: false, width: 960, height: 800,
          webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false },
        });
        window.webContents.on("console-message", (event) => {
          if (event.level === "error") console.error(event.message);
        });
        try {
          await window.loadFile(join(__dirname, "index.html"));
          const result = await window.webContents.executeJavaScript("window.runIagentFixture()");
          console.log("IAGENT_SETTINGS_RESULT " + result);
          app.exit(0);
        } catch (error) {
          console.error(error?.stack ?? error);
          app.exit(1);
        }
      });
    `);
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const { stdout } = await promisify(execFile)(
      resolveElectronBinary(root).electronBinary, [join(fixture, "main.cjs")],
      { env, timeout: 35_000, killSignal: "SIGKILL" },
    );
    assert.match(stdout, /^IAGENT_SETTINGS_RESULT ok$/m);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
