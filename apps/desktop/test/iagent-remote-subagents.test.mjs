import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { IPC } from "@pi-desktop/shared";
import { BRIDGE_CAPABILITIES } from "../electron/main/iagent/remote/ipc-server.ts";

register(new URL("./helpers/ts-import-hooks.mjs", import.meta.url));
const { createAgentHostBridge } = await import("../electron/main/agent-host-bridge.ts");
const { createRemoteOperations } = await import("../electron/main/iagent/remote/operations.ts");

const chat = "chat-1";
const other = "other-chat";
const time = Date.parse("2026-12-06T00:00:00Z");
const stamp = (offset = 0) => new Date(time + offset).toISOString();

function taskRow(callId, nativeId, role, status = "running", extra = {}) {
  return {
    id: "message-" + callId, toolCallId: callId, role: "tool", toolName: "Task",
    toolArgs: { agent: role, task: "Full brief", description: role + " assignment" },
    toolResult: {
      content: [{ type: "text", text: "Delegation " + nativeId + ": " + status + "." }],
      details: { delegationId: nativeId, agent: role, status, modelId: role + "-model",
        delegationModel: { providerId: role + "-provider" }, groupName: "Team " + role, ...extra },
    },
    content: "", createdAt: stamp(), toolStatus: "success", turnId: "root-1",
  };
}

function reply(id, owner, content, offset) {
  return {
    id, role: "assistant", parentToolCallId: owner, content, createdAt: stamp(offset),
    status: "complete", turnId: "root-1",
  };
}

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), "pi-remote-subagents-"));
  const saved = new Map([[chat, []], [other, []]]);
  const versions = new Map([[chat, 0], [other, 0]]);
  const permissions = new Map();
  const events = [];
  const warnings = [];
  const decisions = [];
  const answers = [];
  const stops = [];
  const pendingStops = new Set();
  const transcriptReads = [];
  let allowDesktop = true;
  let eventOffset = 0;
  const activeTurns = new Map();
  let bridge;
  let connection;

  const host = {
    async call(method, params) {
      if (method === "permissions.pending") return { requests: [...permissions.values()].filter(({ sessionId }) => sessionId === params.sessionId) };
      if (method === "project.groups.list") return { groups: [] };
      if (method === "session.get") {
        const rows = saved.get(params.id);
        if (!rows) return { session: null };
        if ("messageRevision" in params) transcriptReads.push(params);
        const end = params.messageBefore ?? rows.length;
        const start = Math.max(0, end - params.messageLimit);
        return { session: {
          id: params.id, providerId: "provider", modelId: "model", mode: "agent", messageCount: rows.length,
          messages: rows.slice(start, end), messageStart: start, hasMoreBefore: start > 0,
          messageRevision: "fixture-" + versions.get(params.id),
        } };
      }
      assert.fail(method);
    },
  };
  function publish(event, { sessionId = chat, turnId = "root-1", parentToolCallId, agentName } = {}) {
    bridge.ingest({ sessionId, turnId, parentToolCallId, agentName, ts: time + eventOffset++, event });
  }
  function save(sessionId, row) {
    const rows = saved.get(sessionId);
    const index = rows.findIndex(({ id }) => id === row.id);
    if (index < 0) rows.push(row);
    else rows[index] = row;
    versions.set(sessionId, versions.get(sessionId) + 1);
  }
  async function invoke(channel, [arg]) {
    if (channel === IPC.invoke.toolResolvePermission) {
      assert.ok(permissions.delete(arg.requestId));
      decisions.push(arg);
      bridge.settleApproval(arg.requestId, arg);
      return { ok: true };
    }
    if (channel === IPC.invoke.askToolResolve) {
      assert.equal(await bridge.resolveAskByRequestId(arg), null);
      answers.push(arg);
      return { ok: true };
    }
    if (channel === IPC.invoke.agentStopSubagents) {
      stops.push(arg);
      const stopped = [];
      const pending = [];
      for (const child of bridge.agentHost.activeDelegations(arg.sessionId)) {
        const id = child.childId;
        if (!arg.taskCallIds.includes(id)) continue;
        if (pendingStops.has(id)) {
          pending.push(id);
          continue;
        }
        const row = { ...child.task, toolResult: {
          ...child.task.toolResult,
          details: { ...child.task.toolResult.details, status: "stopped", completedAt: time + eventOffset },
        } };
        publish({ type: "message_end", message: row }, { sessionId: arg.sessionId, turnId: child.rootTurnId });
        save(arg.sessionId, row);
        stopped.push(id);
      }
      return { stopped, pending };
    }
    assert.fail(channel);
  }
  function connect({ restartDesktop = false } = {}) {
    if (connection) {
      connection.ops.stopAdmission();
      void connection.ops.dispose();
    }
    if (!bridge || restartDesktop) bridge = createAgentHostBridge({
      channels: IPC.invoke, getHost: () => host, log: (_level, warning) => warnings.push(warning), invoke,
    });
    const generation = randomUUID();
    const ops = createRemoteOperations({
      dataDir, host, bridge, generation, invoke, ownerId: 42, deviceId: "device-1", bridgeVersion: "test",
      mediaSeed: Buffer.alloc(32), activeTurns, isCurrent: () => true,
      allowDesktopApprovals: () => allowDesktop, emit: (...event) => events.push(event),
      onActiveTurns() {}, notifyDesktop() {}, warn: (message) => warnings.push(message),
    });
    connection = { generation, ops };
    return generation;
  }
  connect();
  t.after(async () => {
    connection.ops.stopAdmission();
    await connection.ops.dispose();
    await rm(dataDir, { recursive: true, force: true });
    assert.deepEqual(warnings, []);
  });
  return {
    publish, save, connect, events, decisions, answers, stops, pendingStops, transcriptReads, activeTurns,
    get agent() { return bridge.agentHost; },
    request(op, params, generation = connection.generation) {
      return connection.ops.handle({ type: "request", id: op, generation, peer: { ownerId: 42, peerId: "browser" }, op, params });
    },
    allowApprovals(value) { allowDesktop = value; connection.ops.approvalsChanged(); },
    toolPermission(requestId, toolCallId, sessionId = chat, expiresAt) {
      const request = { requestId, sessionId, toolName: "Bash", toolCallId, reason: "Review", argsPreview: { command: "pwd" } };
      // Rust keeps the original turn and request id but supplies Task lineage
      // through the runtime event rather than the pending request RPC.
      permissions.set(requestId, { ...request, turnId: "root-1", expiresAt });
      publish({ type: "tool_permission_request", request }, { sessionId });
    },
    startTask(row, sessionId = chat, persist = true) {
      publish({ type: "tool_start", toolName: "Task", toolCallId: row.toolCallId, args: row.toolArgs }, { sessionId });
      publish({ type: "tool_end", toolCallId: row.toolCallId, result: row.toolResult }, { sessionId });
      publish({ type: "message_end", message: row }, { sessionId });
      if (persist) save(sessionId, row);
    },
  };
}

test("subagent snapshots and trace pages follow interleaved native Task lineages across reconnect", async (t) => {
  const fx = await fixture(t);
  assert.ok(BRIDGE_CAPABILITIES.includes("terminal.pty"));
  assert.ok(BRIDGE_CAPABILITIES.includes("subagents.v1"));
  const { generation } = await fx.request("subagents.snapshot", { chat });
  fx.publish({ type: "agent_start" });
  const a = taskRow("call-a", "native-a", "explorer", "running", { startedAt: time, worktreeBranch: "pi-desktop/branch" });
  a.toolArgs.description = "Inspect <browser-view>desktop-only</browser-view> file:///Users/private " + "T".repeat(300);
  const b = taskRow("call-b", "native-b", "code-reviewer");
  fx.startTask(a, chat, false);
  const active = (await fx.request("subagents.snapshot", { chat })).items[0];
  assert.equal(active.status, "running");
  assert.equal(active.anchorMessageId, undefined);
  fx.save(chat, a);
  fx.startTask(b);
  const aMeta = { parentToolCallId: "call-a", agentName: "explorer" };
  const bMeta = { parentToolCallId: "call-b", agentName: "code-reviewer" };
  const bRow = reply("reply-b", "call-b", "B report http://user:secret@localhost/hidden", 11);
  const aRow = reply("reply-a", "call-a", 'A report <gen-ui>hidden markup</gen-ui> password="sample secret" ' + "L".repeat(4600), 14);
  const aStreaming = { ...aRow, content: "A report file", status: "streaming" };
  fx.publish({ type: "message_start", message: aStreaming }, aMeta);
  fx.publish({ type: "message_update", message: { ...aStreaming, content: "" }, stream: "delta", deltaText: ":///secret/path live " }, aMeta);
  fx.publish({ type: "message_end", message: bRow }, bMeta);
  fx.publish({ type: "tool_start", toolName: "Read", toolCallId: "inspect-a", args: { password: "inspect-raw-value" } }, aMeta);
  fx.publish({ type: "tool_update", toolCallId: "inspect-a", partialResult: "live output pi-local://hidden" }, aMeta);

  const liveTrace = await fx.request("subagents.trace", { chat, childId: "call-a" });
  assert.match(JSON.stringify(liveTrace.entries), /A report \[Local content\] live/);
  assert.match(JSON.stringify(liveTrace.entries), /live output/);
  assert.doesNotMatch(JSON.stringify(liveTrace.entries), /inspect-raw-value|secret\/path|pi-local:/);

  fx.publish({ type: "tool_end", toolCallId: "inspect-a", result: {
    content: [{ type: "text", text: "A found file:///Users/private/a.txt" }],
    details: { apiKey: "structured-raw-value" },
  } }, aMeta);
  fx.publish({ type: "message_end", message: aRow }, aMeta);
  fx.save(chat, { ...aRow });
  fx.save(chat, { ...bRow, parentToolCallId: "native-b" });
  fx.save(chat, { id: "inspect-a", role: "tool", parentToolCallId: "call-a", toolCallId: "inspect-a",
    toolName: "Read", toolStatus: "success", createdAt: stamp(13), content: "A found file:///Users/private/a.txt" });
  const settledB = taskRow("call-b", "native-b", "code-reviewer", "failed",
    { error: { message: "B failed <script>private body</script> file:///private/error" }, completedAt: time + 18 });
  const settledA = { ...a, toolResult: { ...a.toolResult, details: { ...a.toolResult.details, status: "completed", completedAt: time + 17 } } };
  for (const row of [settledB, settledA]) {
    fx.publish({ type: "message_end", message: row });
    fx.save(chat, row);
  }

  const snapshot = await fx.request("subagents.snapshot", { chat });
  assert.equal(snapshot.generation, generation);
  assert.ok(snapshot.revision > 0);
  assert.deepEqual(snapshot.items.map(({ childId, role, status, anchorMessageId, model }) =>
    ({ childId, role, status, anchorMessageId, model })), [
    { childId: "call-a", role: "explorer", status: "done", anchorMessageId: a.id, model: "explorer-model" },
    { childId: "call-b", role: "code-reviewer", status: "failed", anchorMessageId: b.id, model: "code-reviewer-model" },
  ]);
  const [itemA, itemB] = snapshot.items;
  assert.equal(itemA.rootTurnId, "root-1");
  assert.equal(itemA.providerId, "explorer-provider");
  assert.equal(itemA.groupName, "Team explorer");
  assert.equal(itemA.worktreeBranch, "pi-desktop/branch");
  assert.equal(itemA.startedAt, time);
  assert.equal(itemA.finishedAt, time + 17);
  assert.equal(itemA.title.length, 200);
  assert.equal(itemA.summary.length, 1500);
  assert.match(itemA.summary, /\[Desktop visualization\]/);
  assert.match(itemB.error, /^B failed/);
  assert.doesNotMatch(JSON.stringify(snapshot), /file:|localhost|private body|hidden markup|sample secret|desktop-only/);

  const { history } = await fx.request("history.page", { chat, digestVersion: 2 });
  assert.deepEqual(history.messages.map(({ id }) => id), [a.id, b.id]);
  const first = await fx.request("subagents.trace", { chat, childId: "call-a", limit: 2 });
  const next = await fx.request("subagents.trace", { chat, childId: "call-a", cursor: first.nextCursor, limit: 2 });
  const allA = [...first.entries, ...next.entries];
  assert.deepEqual(allA.map(({ seq }) => seq), [1, 2, 3, 4]);
  assert.ok(first.hasMore);
  assert.equal(next.hasMore, false);
  assert.equal(allA.find(({ kind }) => kind === "text").text.length, 4000);
  const fullB = await fx.request("subagents.trace", { chat, childId: "native-b" });
  assert.deepEqual(fullB.entries.map(({ kind }) => kind), ["status", "text", "error"]);
  assert.doesNotMatch(JSON.stringify(allA), /B report|structured-raw-value|file:|sample secret/);
  assert.doesNotMatch(JSON.stringify(fullB.entries), /A report|localhost|secret@/);

  await delay(95);
  assert.deepEqual(fx.events.filter(([, event]) => event === "subagents.changed"), [
    ["device", "subagents.changed", { chat, generation, revision: snapshot.revision }],
  ]);

  // Force the settled rows outside the newest page and start a fresh Desktop bridge.
  for (let index = 0; index < 105; index += 1) fx.save(chat, reply("filler-" + index, undefined, "Parent answer", 100 + index));
  const newGeneration = fx.connect({ restartDesktop: true });
  assert.notEqual(newGeneration, generation);
  await assert.rejects(fx.request("subagents.snapshot", { chat }, generation), { code: "FORBIDDEN" });
  const reloaded = await fx.request("subagents.snapshot", { chat });
  assert.equal(reloaded.generation, newGeneration);
  assert.equal(reloaded.revision, 0);
  assert.deepEqual(reloaded.items, snapshot.items);
  assert.ok(fx.transcriptReads.some(({ messageBefore, messageRevision }) => messageBefore > 0 && messageRevision.startsWith("fixture-")));
  const reads = fx.transcriptReads.length;
  assert.deepEqual((await fx.request("subagents.trace", { chat, childId: "call-a" })).entries, allA);
  assert.equal(fx.transcriptReads.length, reads + 1);
});

test("delegate approval and cancellation survive the parent becoming idle", async (t) => {
  const fx = await fixture(t);
  const rootTurnId = "root-1";
  await fx.request("history.watch", { chat, digestVersion: 2, subscription: "watch" });
  fx.publish({ type: "agent_start" });
  fx.startTask(taskRow("a", "worker-a", "fixer"));
  fx.startTask(taskRow("b", "worker-b", "explorer"));
  fx.startTask(taskRow("foreign", "foreign-runtime", "other-role"), other);
  fx.publish({ type: "tool_start", toolName: "Bash", toolCallId: "bash-a", args: { command: "pwd" } }, { parentToolCallId: "a", agentName: "fixer" });
  fx.toolPermission("allow-a", "bash-a");
  fx.events.length = 0;
  fx.publish({ type: "agent_end", messageIds: [] });
  fx.toolPermission("expired", "bash-a", chat, "2000-01-01T00:00:00Z");
  fx.publish({ type: "asktool_request", request: {
    requestId: "ask-b", sessionId: chat, toolCallId: "question-b", questions: [{ question: "Continue?", options: ["Yes"] }],
  } }, { parentToolCallId: "b", agentName: "explorer" });
  assert.equal(fx.agent.activeRuntimeTurnId(chat), undefined);

  const { history } = await fx.request("history.page", { chat, digestVersion: 2 });
  assert.equal(history.busy, true);
  assert.deepEqual(history.approvals.map(({ id, subagent }) => ({ id, subagent })), [
    { id: "allow-a", subagent: { childId: "a", role: "fixer", title: "fixer assignment", model: "fixer-model" } },
    { id: "ask-b", subagent: { childId: "b", role: "explorer", title: "explorer assignment", model: "explorer-model" } },
  ]);
  assert.deepEqual((await fx.request("subagents.snapshot", { chat })).items.map(({ status, approvalIds }) => [status, approvalIds]), [
    ["approval", ["allow-a"]], ["approval", ["ask-b"]],
  ]);
  assert.ok(fx.events.some(([, event, value]) => event === "session.activity" && value.chat === chat && value.busy));
  await assert.rejects(fx.request("command.decide", { chat, decision: "expired", allow: true }), { code: "STALE" });
  await assert.rejects(fx.request("command.decide", { chat: other, decision: "allow-a", allow: true }), { code: "STALE" });
  await assert.rejects(fx.request("ask_user", { chat: other, decision: "ask-b", allow: false }), { code: "STALE" });

  fx.connect();
  assert.deepEqual((await fx.request("subagents.snapshot", { chat })).items.map(({ approvalIds }) => approvalIds), [
    ["allow-a"], ["ask-b"],
  ]);
  fx.allowApprovals(false);
  const hidden = await fx.request("subagents.snapshot", { chat });
  assert.deepEqual(hidden.items.map(({ status, approvalIds }) => [status, approvalIds]), [
    ["approval", undefined], ["approval", undefined],
  ]);
  await assert.rejects(fx.request("command.decide", { chat, decision: "allow-a", allow: true }), { code: "FORBIDDEN" });
  await assert.rejects(fx.request("ask_user", { chat, decision: "ask-b", allow: false }), { code: "FORBIDDEN" });
  fx.allowApprovals(true);
  await fx.request("command.decide", { chat, decision: "allow-a", allow: true });
  await fx.request("ask_user", { chat, decision: "ask-b", allow: true, answers: [["Yes"]] });
  assert.deepEqual(fx.decisions, [{ requestId: "allow-a", decision: "allow-once" }]);
  assert.deepEqual(fx.answers, [{ requestId: "ask-b", sessionId: chat, answers: [["Yes"]] }]);
  await assert.rejects(fx.request("command.decide", { chat, decision: "allow-a", allow: false }), { code: "STALE" });
  await assert.rejects(fx.request("ask_user", { chat, decision: "ask-b", allow: false }), { code: "STALE" });

  await assert.rejects(fx.request("subagents.stop", { chat, childId: "foreign" }), { code: "NOT_FOUND" });
  await assert.rejects(fx.request("subagents.stop", { chat, childId: "a", rootTurnId: "wrong" }), { code: "STALE" });
  assert.deepEqual(fx.stops, []);
  assert.deepEqual(await fx.request("subagents.stop", { chat, childId: "a", rootTurnId }), { ok: true, stoppedIds: ["a"] });
  assert.deepEqual(fx.stops[0], { sessionId: chat, taskCallIds: ["a"] });
  await assert.rejects(fx.request("subagents.stop", { chat, childId: "a" }), { code: "STALE" });
  assert.deepEqual((await fx.request("subagents.snapshot", { chat })).items.map(({ status }) => status), ["stopped", "running"]);
  // Agent Host observed the end before the durable root finalizer releases its slot.
  fx.activeTurns.set(chat, rootTurnId);
  assert.deepEqual(await fx.request("chat.stop", { chat, expectedTurnId: rootTurnId }), { ok: true, turnId: rootTurnId });
  assert.deepEqual(fx.stops[1], { sessionId: chat, taskCallIds: ["b"] });
  assert.deepEqual(await fx.request("subagents.stop", { chat }), { ok: true, stoppedIds: [] });
  assert.equal((await fx.request("history.page", { chat, digestVersion: 2 })).history.busy, false);
});

test("bulk subagent stop reports confirmed cancellations and preserves pending workers", async (t) => {
  const fx = await fixture(t);
  fx.publish({ type: "agent_start" });
  fx.startTask(taskRow("a", "worker-a", "explorer"));
  fx.startTask(taskRow("b", "worker-b", "fixer"));
  fx.publish({ type: "agent_end", messageIds: [] });
  fx.pendingStops.add("b");
  assert.deepEqual(await fx.request("subagents.stop", { chat }), { ok: true, stoppedIds: ["a"] });
  assert.deepEqual(fx.stops, [{ sessionId: chat, taskCallIds: ["a", "b"] }]);
  assert.deepEqual((await fx.request("subagents.snapshot", { chat })).items.map(({ status }) => status), ["stopped", "running"]);
  fx.pendingStops.clear();
  assert.deepEqual(await fx.request("subagents.stop", { chat }), { ok: true, stoppedIds: ["b"] });
});
