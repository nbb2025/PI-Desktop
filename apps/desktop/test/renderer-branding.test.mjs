import { readAppSource, readComposerSource } from "./helpers/source-contracts.mjs";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { loadStyles } from "./helpers/styles.mjs";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

const [
  english,
  chinese,
  brandLogo,
  icons,
  sidebar,
  app,
  chatSurface,
  composer,
  styles,
  rendererLanguage,
] = await Promise.all([
    read("../../../packages/i18n/src/locales/en/index.ts"),
    read("../../../packages/i18n/src/locales/zh-CN/index.ts"),
    read("../src/components/BrandLogo.tsx"),
    read("../src/components/icons.tsx"),
    read("../src/components/Sidebar.tsx"),
    readAppSource(),
    read("../src/components/ChatSurface.tsx"),
    readComposerSource(),
    loadStyles(),
    read("../src/lib/renderer-language.ts"),
  ]);

test("renderer uses the iAgent display name and keeps Codex as an import source", () => {
  assert.match(english, /shellName:\s*"iAgent"/);
  assert.match(chinese, /shellName:\s*"iAgent"/);
  assert.match(english, /placeholder:\s*"Ask iAgent anything"/);
  assert.match(chinese, /placeholder:\s*"让 iAgent 帮你做任何事"/);
  assert.match(english, /importSourceCodex:\s*"Codex"/);
  assert.match(chinese, /importSourceCodex:\s*"Codex"/);
});

test("desktop HTML and About show iAgent and About links to the source and license", async () => {
  const [html, about] = await Promise.all([
    read("../index.html"),
    read("../src/features/settings/pages/AboutSettings.tsx"),
  ]);
  assert.match(html, /<title>iAgent<\/title>/);
  assert.match(about, /version\?\.name \|\| APP_NAME/);
  assert.match(about, /caption=\{t\("settings\.aboutOpenSourceAttribution"\)\}/);
  assert.match(about, /browserOpenExternal\("https:\/\/github\.com\/nbb2025\/PI-Desktop"\)/);
  assert.match(about, /browserOpenExternal\("https:\/\/www\.gnu\.org\/licenses\/lgpl-3\.0\.html"\)/);
});

test("app chrome uses the shared brand asset without branding the composer input", async () => {
  assert.doesNotMatch(brandLogo, /\.\.\/\.\.\/build\//);
  assert.match(brandLogo, /export function BrandLogo/);
  assert.match(brandLogo, /className="brand-logo"\s+aria-hidden="true"/);
  assert.match(styles, /\.brand-logo\s*\{[^}]*url\("\.\.\/assets\/brand\/iagent-mark\.png"\)/s);
  assert.match(icons, /export const IconNewSession/);
  assert.doesNotMatch(icons, /IconCodexHome|IconCompose|IconPiMark|IconPiHome/);
  await access(new URL("../src/assets/brand/iagent-mark.png", import.meta.url));
  assert.match(chatSurface, /<BrandLogo size=\{100\} \/>/);
  assert.match(styles, /\.empty-hero-icon\s*\{[\s\S]*?height:\s*100px;[\s\S]*?width:\s*100px;/);
  assert.match(
    rendererLanguage,
    /if \(request === languageRequest\)\s*document\.documentElement\.lang = target/,
  );
  assert.doesNotMatch(styles, /background-size:\s*5000px 100px|image-rendering:\s*pixelated/);
  assert.doesNotMatch(composer, /composer-thread-mark/);
  assert.doesNotMatch(styles, /\.composer-thread-mark/);
  assert.doesNotMatch(styles, /\.composer-input-wrap\s*\{[^}]*\bgap:/s);
  assert.doesNotMatch(composer, /infinity-mark|∞/);
  assert.match(sidebar, /<BrandLogo\s+size=\{20\}/);
  assert.match(sidebar, /IconNewSession/);
  assert.match(app, /<IconNewSession\s+size=\{15\}/);
  assert.doesNotMatch(sidebar, /IconCompose|IconPiMark|IconPiHome/);
});
