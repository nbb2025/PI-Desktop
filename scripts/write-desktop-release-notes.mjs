import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

async function installerChecksum(directory, name) {
  const hash = createHash("sha512");
  for await (const chunk of createReadStream(join(directory, name))) hash.update(chunk);
  return [name, hash.digest("base64")];
}

export async function writeDesktopReleaseNotes(directory, output, version, { macosSigned = false } = {}) {
  const installers = [
    `iAgent-Setup-${version}.exe`,
    `iAgent-${version}-universal.dmg`,
  ];
  const files = await readdir(directory, { withFileTypes: true });
  const filenames = new Set(files.map((file) => file.name));
  if (!installers.every((name) => filenames.has(name)) ||
      files.some((file) => !file.isFile() || !/^[0-9A-Za-z][0-9A-Za-z._-]*$/.test(file.name) ||
        (/^(?:iAgent|PI-Desktop)-(?:Setup-\d|\d+\.)/.test(file.name) && !installers.includes(file.name)))) {
    throw new Error("A desktop release must contain exactly one Windows EXE and one macOS Universal DMG");
  }
  const checksums = Object.fromEntries(
    await Promise.all(installers.map((name) => installerChecksum(directory, name))),
  );
  const manualMacInstall = macosSigned ? [] : [
    "### macOS manual installation",
    "",
    "After dragging `iAgent.app` to Applications, open Terminal and run this command before opening the app.",
    "",
    "```sh",
    "xattr -cr /Applications/iAgent.app",
    "```",
    "",
  ];
  // The updater checks the asset names and checksums in the raw release description.
  await writeFile(output, [
    "- **Windows** uses one setup executable for x86 and x64.",
    "- **macOS** uses one Universal DMG for Apple Silicon and Intel.",
    "",
    "On Windows, if your release had PI-Desktop installer filenames, run the new installer over your existing installation.",
    "",
    "To upgrade from v0.26.1 or earlier on macOS, download this Universal DMG and drag `iAgent.app` into Applications.",
    "",
    "On macOS, once you drag `iAgent.app` into Applications, you can remove the old `/Applications/PI-Desktop.app`. iAgent uses your existing local data and saved credentials.",
    "",
    ...manualMacInstall,
    `<!-- pi-desktop-installers: ${JSON.stringify(checksums)} -->`,
    "",
  ].join("\n"));
}

if (import.meta.main) {
  const version = process.argv[2];
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version ?? "")) {
    throw new Error("Expected the desktop version as the first argument");
  }
  await writeDesktopReleaseNotes("dist", "desktop-release-notes.md", version, {
    macosSigned: process.env.MACOS_SIGN_RELEASE === "true",
  });
}
