import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { composeMentionPrompt, findSkillMentions } from "@pi-desktop/shared";

register(new URL("./helpers/ts-import-hooks.mjs", import.meta.url));
const {
  assertBuiltinSkillEnabled, builtinSkillCatalog, builtinSkills, loadBuiltinSkillBody,
} = await import("../electron/main/builtin-skills.ts");
const { composerSkillIds, createComposerCommandService } = await import("../electron/main/ipc/composer-ipc.ts");

const names = ["advisor", "committee", "handoff"];
const skillId = (name) => `pi-desktop/${name}`;

function commandService(disabledIds = [], templates = []) {
  return createComposerCommandService({
    plugins: { listLoaded: () => [], getSkills: () => [], getCommands: () => [] },
    agentExtensions: { allCommands: () => [] },
    activeUserSkills: async () => [],
    disabledBuiltinSkills: async () => disabledIds,
    pluginActiveInProject: () => true,
    loadComposerTemplatesCached: async () => templates,
  });
}

test("orchestration skills are bundled and discoverable in local and remote composers", async () => {
  const service = commandService();
  const catalog = builtinSkillCatalog();
  for (const remote of [false, true]) {
    const active = builtinSkills({ remote });
    const commands = await service.buildComposerCommands("/project", { mode: "agent", remote });
    for (const name of names) {
      const id = skillId(name);
      const entry = catalog.find((skill) => skill.id === id);
      assert.equal(entry?.name, name);
      assert.ok(entry.description);
      assert.deepEqual(active.find((skill) => skill.id === id), entry);
      assert.deepEqual(commands.find((command) => command.skillId === id), {
        name: `skill:${id}`, kind: "skill", title: name, description: entry.description, skillId: id,
      });
      const document = loadBuiltinSkillBody(id);
      assert.match(document.body, /\bTask\b/);
      assert.match(document.body, /\bTaskWait\b/);
    }
  }
});

test("typed short commands and selected skill mentions resolve to the same enabled document", async () => {
  const commands = await commandService().buildComposerCommands("/project");
  const ids = composerSkillIds(commands);
  for (const name of names) {
    const id = skillId(name);
    for (const token of [`/${name}`, `/skill:${id}`]) {
      const draft = `${token} Review this implementation.`;
      const mentions = findSkillMentions(draft, ids);
      assert.deepEqual(mentions, [{ start: 0, end: token.length, id }]);
      const prompt = composeMentionPrompt(draft, mentions, []);
      assert.ok(prompt.includes(JSON.stringify(id)));
      assert.ok(prompt.endsWith("Review this implementation."));
    }
  }
});

test("disabled orchestration skills stay in Settings and are withheld from both slash forms", async () => {
  for (const name of names) {
    const id = skillId(name);
    const disabledIds = [id];
    assert.ok(builtinSkillCatalog().some((skill) => skill.id === id));
    assert.ok(!builtinSkills({ disabledIds }).some((skill) => skill.id === id));
    const commands = await commandService(disabledIds).buildComposerCommands("/project");
    assert.ok(!commands.some((command) => command.skillId === id));
    const ids = composerSkillIds(commands);
    assert.deepEqual(findSkillMentions(`/${name} /skill:${id}`, ids), []);
    assert.ok(names.filter((other) => other !== name).every((other) => ids.get(other) === skillId(other)));
    await assert.rejects(assertBuiltinSkillEnabled(id, async () => disabledIds), /disabled in Settings/);
  }
});

test("an existing template keeps its slash command while the bundled skill stays selectable", async () => {
  const commands = await commandService([], [{ name: "advisor", source: "project" }]).buildComposerCommands("/project");
  assert.equal(commands.find((command) => command.name === "advisor")?.kind, "template");
  const ids = composerSkillIds(commands);
  assert.equal(ids.has("advisor"), false);
  assert.equal(ids.get("skill:pi-desktop/advisor"), "pi-desktop/advisor");
});
