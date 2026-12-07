import assert from "node:assert/strict";
import { dirname, join, resolve } from "node:path";
import { register } from "node:module";
import { tmpdir } from "node:os";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readMainModule } from "./helpers/source-contracts.mjs";

const here = dirname(fileURLToPath(import.meta.url));

register(pathToFileURL(join(here, "helpers/ts-import-hooks.mjs")));
const {
  applyInstallationUserData,
  DEVELOPMENT_DATA_DIR_NAME,
  DEVELOPMENT_INSTALLATION_NAME,
  INSTALLATION_DATA_DIR_NAME,
  resolveDataDir,
} = await import("../electron/main/data-paths.ts");

const indexSource = await readMainModule("index.ts");
const installationSource = await readMainModule("installation.ts");
const entrySource = await readMainModule("entry.ts");

test("a development build owns a different data directory than the shipped app", () => {
  const home = join(tmpdir(), "pi-desktop-profile-home");

  assert.equal(
    resolveDataDir({ override: undefined, development: false, home }),
    join(home, INSTALLATION_DATA_DIR_NAME),
  );
  assert.equal(
    resolveDataDir({ override: undefined, development: true, home }),
    join(home, DEVELOPMENT_DATA_DIR_NAME),
  );

  // A shipped installation must keep the directory its users already have, so
  // the split can only have moved the development side.
  assert.equal(INSTALLATION_DATA_DIR_NAME, ".pi-desktop");
  assert.equal(DEVELOPMENT_DATA_DIR_NAME, ".pi-desktop-dev");
  assert.equal(DEVELOPMENT_INSTALLATION_NAME, "PI-Desktop Dev");
});

test("PI_DESKTOP_DATA_DIR still overrides either profile", () => {
  const home = join(tmpdir(), "pi-desktop-profile-home");
  const override = join(tmpdir(), "pi-desktop-explicit-profile");

  for (const development of [false, true]) {
    assert.equal(
      resolveDataDir({ override, development, home }),
      override,
    );
  }

  // Every call site this replaced treated a blank value as unset, which is what
  // keeps `PI_DESKTOP_DATA_DIR=` from naming a relative directory.
  assert.equal(
    resolveDataDir({ override: "   ", development: true, home }),
    join(home, DEVELOPMENT_DATA_DIR_NAME),
  );
});

test("an explicit data directory reaches the child processes as an absolute path", () => {
  // host-core and the plugin host read the value as an environment variable
  // from a different working directory, so a relative override would resolve to
  // two different trees.
  const relative = join("pi-desktop-relative-profile");
  assert.equal(
    resolveDataDir({
      override: relative,
      development: false,
      home: join(tmpdir(), "pi-desktop-profile-home"),
    }),
    resolve(relative),
  );
});

test("development and explicit Electron profiles set both paths and respect --user-data-dir", () => {
  const calls = [];
  const appData = join(tmpdir(), "pi-desktop-app-data");
  const app = {
    commandLine: { hasSwitch: () => false },
    getPath: () => appData,
    setPath: (name, path) => calls.push([name, path]),
  };
  applyInstallationUserData(app, true, "");
  assert.deepEqual(calls, [
    ["userData", join(appData, DEVELOPMENT_INSTALLATION_NAME)],
    ["sessionData", join(appData, DEVELOPMENT_INSTALLATION_NAME)],
  ]);

  calls.length = 0;
  applyInstallationUserData(app, false, " pi-explicit-profile ");
  assert.deepEqual(calls, [
    ["userData", resolve("pi-explicit-profile")],
    ["sessionData", resolve("pi-explicit-profile")],
  ]);

  calls.length = 0;
  applyInstallationUserData(
    { ...app, commandLine: { hasSwitch: (name) => name === "user-data-dir" } },
    true,
    "pi-explicit-profile",
  );
  assert.equal(calls.length, 0);
});

test("installation uses the same build verdict for each profile root", () => {
  const development = installationSource.search(
    /const isDevelopmentBuild =\s*\n?\s*process\.env\.PI_DESKTOP_DEV === "1" \|\| !app\.isPackaged;/,
  );
  const apply = installationSource.indexOf("applyInstallationUserData(app, isDevelopmentBuild)");
  assert.ok(development > 0 && development < apply);
});

test("main resolves one data directory and publishes it to everything below", () => {
  assert.match(installationSource, /const defaultDataDir = desktopDataDir\(isDevelopmentBuild\);/);
  assert.match(entrySource, /prepareStorage\(defaultDataDir, !singleInstanceRequired\)/);
  assert.match(indexSource, /const storage = getStorageBootstrap\(\);/);
  assert.match(indexSource, /const dataDir = storage\.preferences\.roots\.data;/);
  // The plugin runtime resolves this root from the environment rather than
  // taking it as a parameter, so the resolved value has to be the one it reads.
  assert.match(indexSource, /process\.env\.PI_DESKTOP_DATA_DIR = dataDir;/);
  assert.doesNotMatch(indexSource, /join\(homedir\(\), "\.pi-desktop"\)/);

  // Publishing happens after the lock verdict, which reads the same variable:
  // moving the write above `singleInstanceRequired` would make every launch
  // look like it had been given an explicit data directory and skip the lock.
  const lockVerdict = installationSource.indexOf(
    "const singleInstanceRequired = !process.env.PI_DESKTOP_DATA_DIR;",
  );
  assert.ok(lockVerdict > 0);
  assert.doesNotMatch(installationSource, /process\.env\.PI_DESKTOP_DATA_DIR = dataDir;/);
  assert.match(entrySource, /from ["']\.\/installation["']/);
  assert.match(entrySource, /\.then\([\s\S]*?import\(["']\.\/index["']\)/);
});

test("downstream data directories follow the profile instead of the shipped default", async () => {
  const runtimeSource = await readMainModule("plugin-runtime.ts");
  assert.match(runtimeSource, /const root = desktopDataDir\(\);/);
  assert.doesNotMatch(runtimeSource, /join\(homedir\(\), "\.pi-desktop"\)/);

  // The plugin services already receive the resolved directory; the scratch
  // root was the one place that re-derived it.
  const servicesSource = await readMainModule("services/plugin-services.ts");
  assert.match(servicesSource, /return join\(dataDir, "scratch", sessionId\);/);
  assert.doesNotMatch(servicesSource, /join\(homedir\(\), "\.pi-desktop"\)/);
});
