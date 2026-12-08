import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { dirname, join } from "node:path";
import { register } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(join(here, "helpers/ts-import-hooks.mjs")));
register(pathToFileURL(join(here, "helpers/updater-module-stubs.mjs")));

const { AppUpdaterController, AUTO_CHECK_TIMEOUT_MS, MANUAL_CHECK_TIMEOUT_MS } =
  await import("../electron/main/updater.ts");
const { shell } = await import("electron");
const releasesUrl = "https://cnb.cool/ai.iagent.dev/iAgent/-/releases/latest";

class FakeUpdater extends EventEmitter {
  autoDownload = false;
  autoInstallOnAppQuit = false;
  allowPrerelease = false;
  logger = null;
  nextVersion = "0.16.1";
  downloadStarts = [];
  cancellations = [];
  finishCancellation = (finish) => finish();

  setFeedURL(feed) {
    this.feed = feed;
  }

  async checkForUpdates() {
    this.emit("checking-for-update");
    const info = {
      version: this.nextVersion,
      files: [],
      path: "",
      sha512: "",
      releaseDate: "2026-10-03T00:00:00.000Z",
    };
    this.emit("update-available", info);
    const download = this.autoDownload ? Promise.withResolvers() : null;
    if (download) this.downloadStarts.push(info.version);
    const cancellationToken = {
      cancel: () => {
        this.cancellations.push(info.version);
        this.finishCancellation(() => {
          this.emit("update-cancelled", info);
          download?.reject(new Error("cancelled"));
        });
      },
    };
    const downloadPromise = download?.promise ?? null;
    return { updateInfo: info, cancellationToken, downloadPromise };
  }

  async downloadUpdate() {
    return [];
  }

  quitAndInstall() {}

  finishDownload() {
    this.emit("update-downloaded", { version: this.nextVersion });
  }
}

function createController({ updater, settings = {}, persist = async () => {}, ...installation }) {
  const logs = [];
  const logger = { app: (...entry) => logs.push(entry) };
  const sent = [];
  const controller = new AppUpdaterController({
    logger,
    send: (channel, payload) => sent.push({ channel, payload }),
    currentVersion: "0.16.0",
    platform: "darwin",
    isPackaged: true,
    autoUpdater: updater,
    readUpdateSettings: async () => settings,
    persistDismissedVersion: persist,
    ...installation,
  });
  return { controller, sent, logs };
}

test("manual macOS discovers the release and opens CNB, even with automatic saved", async (t) => {
  const updater = new FakeUpdater();
  const { controller } = createController({
    updater, macUpdatesCapable: false, settings: { updatePreference: "automatic" },
  });
  t.after(() => controller.dispose());
  const openExternal = t.mock.method(shell, "openExternal", async () => {});
  await controller.check();
  assert.equal(controller.getState().mode, "manual");
  assert.equal(controller.getState().releasesUrl, releasesUrl);
  assert.equal(updater.feed.provider, "custom");
  assert.equal(updater.allowDowngrade, false);
  assert.deepEqual(updater.downloadStarts, []);
  await controller.openReleases();
  assert.deepEqual(openExternal.mock.calls[0].arguments, [releasesUrl]);
});

test("Windows uses the installer release and can download in-app", async () => {
  const updater = new FakeUpdater();
  const { controller } = createController({
    updater, platform: "win32", distribution: "installed",
  });
  await controller.check();
  assert.equal(controller.getState().mode, "in-app");
  assert.equal(updater.feed.provider, "custom");
  assert.equal(updater.disableDifferentialDownload, true);
  assert.equal(updater.disableWebInstaller, true);
  assert.equal(updater.allowDowngrade, false);
  assert.deepEqual(updater.downloadStarts, ["0.16.1"]);
  controller.dispose();
});

class CnbMacUpdater extends FakeUpdater {
  currentVersion = { compare: () => -1 };
  responseStatus = 200;
  netSession = {
    fetch: async (url) => {
      assert.equal(url, releasesUrl.replace(/\/latest$/, ""));
      if (this.responseStatus !== 200) return new Response("", { status: this.responseStatus });
      const version = this.nextVersion;
      const arch = process.arch === "arm64" ? "arm64" : "x64";
      const name = `iAgent-${version}-${arch}.dmg`;
      const sha512 = createHash("sha512").update(name).digest("base64");
      const releases = [{
        tag_ref: `refs/tags/v${version}`,
        is_latest: true,
        is_draft: false,
        is_prerelease: false,
        published_at: "2026-11-24T00:00:00Z",
        assets: [{ name, size_in_byte: name.length, path: name, expired_at: "" }],
        body: `<!-- pi-desktop-installers: ${JSON.stringify({ [name]: sha512 })} -->`,
      }];
      const payload = { props: { pageProps: { initialState: { slug: { repo: { index: { releasesInfo: { releases } } } } } } } };
      return new Response(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(payload)}</script>`);
    },
  };

  setFeedURL(feed) {
    super.setFeedURL(feed);
    this.provider = new feed.updateProvider({}, this, { platform: "darwin", executor: {} });
  }

  async checkForUpdates() {
    this.emit("checking-for-update");
    try {
      const info = await this.provider.getLatestVersion();
      this.emit("update-available", info);
      return { updateInfo: info };
    } catch (error) {
      this.emit("error", error);
      throw error;
    }
  }
}

test("CNB uses the existing normalized reminder and dismissal versions after a restart", async (t) => {
  const settings = { lastNotifiedUpdateVersion: "0.16.1", updateDismissedVersion: "0.16.1" };
  const notified = [];
  const updater = new CnbMacUpdater();
  const { controller } = createController({
    updater,
    macUpdatesCapable: false,
    settings,
    persistLastNotifiedVersion: async (version) => notified.push(version),
  });
  t.after(() => controller.dispose());
  const recovered = await controller.check();
  assert.equal(recovered.availableVersion, "0.16.1");
  assert.equal(recovered.dismissed, true);
  assert.equal(recovered.manualReminder, false);
  assert.deepEqual(notified, []);
});

test("transient CNB failures recover without reannouncing a version, including after restart", async (t) => {
  const settings = {};
  const notified = [];
  const updater = new CnbMacUpdater();
  const start = (instance) => createController({
    updater: instance,
    settings,
    macUpdatesCapable: false,
    persistLastNotifiedVersion: async (version) => {
      notified.push(version);
      settings.lastNotifiedUpdateVersion = version;
    },
  }).controller;
  const first = start(updater);
  t.after(() => first.dispose());

  assert.equal(AUTO_CHECK_TIMEOUT_MS, 8_000);
  assert.equal(MANUAL_CHECK_TIMEOUT_MS, 15_000);
  updater.responseStatus = 503;
  assert.equal((await first.check()).status, "error");
  assert.equal(first.getState().manual, false);
  updater.responseStatus = 200;
  assert.equal((await first.check()).manualReminder, true);
  updater.responseStatus = 503;
  await assert.rejects(first.check({ manual: true }), { code: "ERR_UPDATER_CNB_SOURCE" });
  updater.responseStatus = 200;
  assert.equal((await first.check()).manualReminder, true);

  const restarted = start(new CnbMacUpdater());
  t.after(() => restarted.dispose());
  assert.equal((await restarted.check()).manualReminder, false);
  assert.deepEqual(notified, ["0.16.1"]);
});

test("beforeInstall completes before the explicit installer launch and concurrent requests are rejected", async (t) => {
  const updater = new FakeUpdater();
  const events = [];
  const shutdown = Promise.withResolvers();
  const { controller } = createController({
    updater,
    platform: "win32",
    distribution: "installed",
    beforeInstall: async () => {
      events.push("shutdown started");
      await shutdown.promise;
      events.push("shutdown complete");
    },
  });
  t.after(() => controller.dispose());
  updater.quitAndInstall = (...args) => {
    assert.equal(controller.isInstallingUpdate(), true);
    assert.deepEqual(args, [false, true]);
    events.push("installer launched");
  };
  await controller.check();
  updater.finishDownload();
  assert.equal(updater.autoInstallOnAppQuit, false);
  const install = controller.install();
  assert.equal(controller.isInstallingUpdate(), false);
  assert.deepEqual(events, ["shutdown started"]);
  await assert.rejects(controller.install(), /already in progress/);
  shutdown.resolve();
  await install;
  assert.deepEqual(events, ["shutdown started", "shutdown complete", "installer launched"]);
  await assert.rejects(controller.install(), /already in progress/);
});

test("a failed beforeInstall surfaces the error and allows a newly checked download to install", async (t) => {
  const updater = new FakeUpdater();
  const signedUrl = "https://asset.cnb.cool/assets/t/installer?signature=never-log";
  let shutdowns = 0;
  const { controller, logs, sent } = createController({
    updater,
    platform: "win32",
    distribution: "installed",
    beforeInstall: async () => {
      if (++shutdowns === 1) throw new Error(`Bridge did not exit while fetching ${signedUrl}`);
    },
  });
  t.after(() => controller.dispose());
  const launch = t.mock.method(updater, "quitAndInstall");
  await controller.check();
  updater.finishDownload();

  await assert.rejects(controller.install(), { message: "Bridge did not exit while fetching [CNB asset URL]" });
  assert.equal(controller.isInstallingUpdate(), false);
  assert.equal(launch.mock.callCount(), 0);
  assert.equal(updater.autoInstallOnAppQuit, false);
  const state = sent.at(-1).payload;
  assert.equal(state.status, "error");
  assert.equal(state.manual, true);
  assert.match(JSON.stringify(logs), /Bridge did not exit/);
  assert.doesNotMatch(JSON.stringify({ logs, state }), /never-log|asset\.cnb\.cool/);

  await controller.check();
  updater.finishDownload();
  await controller.install();
  assert.equal(launch.mock.callCount(), 1);
});

test("signed CDN URLs are removed from updater diagnostics, state and explicit download errors", async (t) => {
  const updater = new FakeUpdater();
  const { controller, logs, sent } = createController({ updater, platform: "win32", distribution: "installed" });
  t.after(() => controller.dispose());
  const signedUrl = "https://asset.cnb.cool/assets/t/asset?signature=never-log";
  updater.downloadUpdate = async () => {
    const failure = new Error(`Download failed at "${signedUrl}"`);
    updater.logger.debug(failure.stack);
    updater.emit("error", failure);
    throw failure;
  };
  await assert.rejects(controller.download(), { message: 'Download failed at "[CNB asset URL]"' });
  assert.equal(controller.getState().error, 'Download failed at "[CNB asset URL]"');
  assert.doesNotMatch(JSON.stringify({ logs, sent }), /never-log|asset\.cnb\.cool/);
});

test("install IPC waits for the controller before reporting success", async () => {
  const ipc = await readFile(new URL("../electron/main/ipc/app-ipc.ts", import.meta.url), "utf8");
  assert.match(ipc, /updatesInstall, async \(\) => \{\s+await updater\.install\(\);\s+return \{ ok: true \}/);
});

test("dismissing a downloading update only hides the banner and keeps the download", async () => {
  const updater = new FakeUpdater();
  const persisted = [];
  const { controller } = createController({
    updater,
    persist: async (version) => persisted.push(version),
  });

  await controller.check();
  assert.deepEqual(updater.downloadStarts, ["0.16.1"]);
  assert.equal(controller.getState().status, "downloading");

  await controller.dismiss();

  assert.deepEqual(updater.cancellations, []);
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.equal(controller.getState().status, "downloading");
  assert.equal(controller.getState().dismissed, true);
  assert.deepEqual(persisted, []);
  controller.dispose();
});

test("a session dismissal survives update-downloaded for the same version and keeps installs available", async () => {
  const updater = new FakeUpdater();
  const persisted = [];
  const { controller } = createController({
    updater,
    persist: async (version) => persisted.push(version),
  });

  await controller.check();
  assert.equal(controller.getState().status, "downloading");

  // User closes the banner while the download is in flight.
  await controller.dismiss();
  assert.equal(controller.getState().dismissed, true);

  // The download completes and electron-updater emits update-downloaded for
  // the same version: the banner must stay hidden for this session, without
  // a persisted dismissal and without blocking a Settings install.
  updater.emit("update-downloaded", {
    version: updater.nextVersion,
    files: [],
    path: "",
    sha512: "",
    releaseDate: "2026-10-03T00:00:00.000Z",
  });
  const state = controller.getState();
  assert.equal(state.status, "downloaded");
  assert.equal(state.dismissed, true);
  assert.equal(state.availableVersion, "0.16.1");
  // Session banner dismissal must not disable install-on-quit at completion:
  // with automatic updates enabled the staged release still installs on quit.
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.deepEqual(updater.cancellations, []);
  assert.deepEqual(persisted, []);
  // Settings can still hand the staged release to the installer.
  await controller.install();
  controller.dispose();
});

test("a manual check clears a restored dismissal so the release can be downloaded again", async () => {
  const updater = new FakeUpdater();
  const persisted = [];
  const { controller } = createController({
    updater,
    settings: { updatePreference: "automatic", updateDismissedVersion: "0.16.1" },
    persist: async (version) => persisted.push(version),
  });

  await controller.check();
  assert.equal(controller.getState().status, "available");
  assert.equal(controller.getState().dismissed, true);
  assert.deepEqual(updater.downloadStarts, []);

  await controller.check({ manual: true });
  assert.equal(controller.getState().dismissed, false);
  assert.deepEqual(updater.downloadStarts, ["0.16.1"]);
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.deepEqual(persisted, [null]);
  controller.dispose();
});

test("an explicit download clears a restored dismissal", async () => {
  const updater = new FakeUpdater();
  const persisted = [];
  const { controller } = createController({
    updater,
    settings: { updatePreference: "automatic", updateDismissedVersion: "0.16.1" },
    persist: async (version) => persisted.push(version),
  });

  await controller.check();
  assert.equal(controller.getState().dismissed, true);
  assert.equal(updater.autoDownload, false);

  await controller.download();
  assert.equal(controller.getState().dismissed, false);
  assert.deepEqual(persisted, [null]);
  controller.dispose();
});

test("a restored dismissal blocks that release and a newer release resumes automatic delivery", async () => {
  const updater = new FakeUpdater();
  const persisted = [];
  let clearDismissal;
  const cleared = new Promise((resolve) => {
    clearDismissal = resolve;
  });
  const { controller } = createController({
    updater,
    settings: { updatePreference: "automatic", updateDismissedVersion: "0.16.1" },
    persist: async (version) => {
      persisted.push(version);
      if (version === null) clearDismissal();
    },
  });

  await controller.check();
  assert.deepEqual(updater.downloadStarts, []);
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(controller.getState().dismissed, true);

  updater.nextVersion = "0.16.2";
  await controller.check();
  await cleared;
  assert.deepEqual(updater.downloadStarts, ["0.16.2"]);
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.equal(controller.getState().dismissed, false);
  assert.deepEqual(persisted, [null]);
  controller.dispose();
});

test("switching to manual cancels an automatic download and automatic can resume it", async (context) => {
  const updater = new FakeUpdater();
  const persisted = [];
  const { controller, sent } = createController({
    updater,
    persist: async (version) => persisted.push(version),
  });
  context.after(() => controller.dispose());

  await controller.check();
  updater.emit("download-progress", { percent: 42 });
  assert.equal(controller.getState().progressPercent, 42);

  controller.setPreference("manual");

  assert.deepEqual(updater.cancellations, ["0.16.1"]);
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(controller.getState().status, "available");
  assert.equal(controller.getState().progressPercent, undefined);
  assert.equal(controller.getState().dismissed, false);
  assert.equal(sent.at(-1).payload.mode, "manual");
  await assert.rejects(controller.install(), /no downloaded update/);

  updater.emit("download-progress", { percent: 60 });
  assert.equal(controller.getState().status, "available");
  assert.equal(controller.getState().progressPercent, undefined);

  await controller.check();
  assert.deepEqual(updater.downloadStarts, ["0.16.1"]);
  controller.setPreference("manual");
  assert.deepEqual(updater.cancellations, ["0.16.1"]);

  const resumed = new Promise((resolve) => updater.once("update-available", resolve));
  controller.setPreference("automatic");
  await resumed;
  assert.deepEqual(updater.downloadStarts, ["0.16.1", "0.16.1"]);
  assert.equal(controller.getState().status, "downloading");
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.deepEqual(persisted, []);
});

test("switching to manual cancels an update started from the Download update action", async (t) => {
  const updater = new FakeUpdater();
  const started = Promise.withResolvers();
  const download = Promise.withResolvers();
  updater.downloadUpdate = (token) => {
    token.onCancel(() => download.reject(new Error("cancelled")));
    started.resolve();
    return download.promise;
  };
  const { controller } = createController({
    updater,
    settings: { updatePreference: "automatic", updateDismissedVersion: "0.16.1" },
  });
  t.after(() => controller.dispose());
  await controller.check();
  const downloading = controller.download();
  await started.promise;
  assert.equal(controller.getState().status, "downloading");

  controller.setPreference("manual");

  const state = await downloading;
  assert.equal(state.status, "available");
  assert.equal(state.mode, "manual");
  assert.equal(state.dismissed, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
});

test("switching to manual cancels a download whose check result arrives later", async (context) => {
  const updater = new FakeUpdater();
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const checkForUpdates = updater.checkForUpdates.bind(updater);
  updater.checkForUpdates = async () => {
    const result = await checkForUpdates();
    started.resolve();
    await release.promise;
    return result;
  };
  const { controller } = createController({ updater });
  context.after(() => controller.dispose());
  const checking = controller.check();
  await started.promise;
  assert.deepEqual(updater.downloadStarts, ["0.16.1"]);

  controller.setPreference("manual");
  release.resolve();
  await checking;

  assert.deepEqual(updater.cancellations, ["0.16.1"]);
  assert.equal(controller.getState().mode, "manual");
  assert.equal(controller.getState().status, "available");
  assert.equal(controller.getState().dismissed, false);
  assert.equal(updater.autoInstallOnAppQuit, false);

  await controller.dismiss();
  assert.deepEqual(updater.cancellations, ["0.16.1"]);
});

test("returning to automatic waits for cancellation cleanup before starting another download", async (context) => {
  const updater = new FakeUpdater();
  const cancellation = Promise.withResolvers();
  updater.finishCancellation = (finish) => cancellation.resolve(finish);
  const { controller } = createController({ updater });
  context.after(() => controller.dispose());
  await controller.check();

  controller.setPreference("manual");
  const finishCancellation = await cancellation.promise;
  controller.setPreference("automatic");
  const checking = controller.check();
  updater.emit("download-progress", { percent: 99 });
  assert.equal(controller.getState().status, "available");
  updater.emit("update-downloaded", { version: "0.16.1" });
  assert.equal(controller.getState().status, "available");
  assert.equal(updater.autoInstallOnAppQuit, false);

  finishCancellation();
  await checking;

  assert.deepEqual(updater.cancellations, ["0.16.1"]);
  assert.deepEqual(updater.downloadStarts, ["0.16.1", "0.16.1"]);
  assert.equal(controller.getState().status, "downloading");
  assert.equal(updater.autoInstallOnAppQuit, true);
});

test("a manual check clears a session-only dismissal while the download is in flight", async () => {
  const updater = new FakeUpdater();
  const persisted = [];
  const { controller } = createController({
    updater,
    persist: async (version) => persisted.push(version),
  });

  await controller.check();
  assert.equal(controller.getState().status, "downloading");

  await controller.dismiss();
  assert.equal(controller.getState().dismissed, true);

  // An explicit manual check re-surfaces the banner even though the check
  // itself cannot run while a download is in flight, without restarting the
  // download or touching install-on-quit or persistence (#2725).
  await controller.check({ manual: true });

  assert.equal(controller.getState().status, "downloading");
  assert.equal(controller.getState().dismissed, false);
  assert.deepEqual(updater.downloadStarts, ["0.16.1"]);
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.deepEqual(persisted, []);
  controller.dispose();
});

test("a manual check clears a session-only dismissal after the download finished", async () => {
  const updater = new FakeUpdater();
  const persisted = [];
  const { controller } = createController({
    updater,
    persist: async (version) => persisted.push(version),
  });

  await controller.check();
  await controller.dismiss();

  updater.emit("update-downloaded", {
    version: updater.nextVersion,
    files: [],
    path: "",
    sha512: "",
    releaseDate: "2026-10-03T00:00:00.000Z",
  });
  assert.equal(controller.getState().status, "downloaded");
  assert.equal(controller.getState().dismissed, true);

  // The same explicit reconsideration applies once the release is staged:
  // the manual check clears the session-only dismissal so the banner and
  // Settings entry come back, without re-running the check itself.
  await controller.check({ manual: true });

  assert.equal(controller.getState().status, "downloaded");
  assert.equal(controller.getState().dismissed, false);
  assert.deepEqual(updater.downloadStarts, ["0.16.1"]);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.deepEqual(persisted, []);
  controller.dispose();
});

test("a session dismissal does not stop automatic updates when the same release is re-detected", async () => {
  const updater = new FakeUpdater();
  const persisted = [];
  const { controller } = createController({
    updater,
    persist: async (version) => persisted.push(version),
  });

  await controller.check();
  await controller.dismiss();
  assert.equal(controller.getState().dismissed, true);

  // The in-flight download fails; the next automatic check finds the same
  // release again. The banner stays hidden, but updating must continue.
  updater.emit("error", new Error("network reset"));
  assert.equal(controller.getState().status, "error");
  await controller.check();

  const state = controller.getState();
  assert.equal(state.status, "downloading");
  assert.equal(state.dismissed, true);
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.deepEqual(updater.downloadStarts, ["0.16.1", "0.16.1"]);
  assert.deepEqual(persisted, []);
  controller.dispose();
});
