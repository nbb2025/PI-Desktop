import type { AgentEventEnvelope, UiMessage } from "@pi-desktop/shared";

type RecordValue = Record<string, unknown>;
type DelegationStatus = "running" | "done" | "failed" | "stopped";
type Origin = { rootTurnId?: string; runtimeTurnId?: string; subject?: string };

const MAX_BUFFERED_DELEGATIONS = 24;
const MAX_BUFFERED_ROWS = 80;
const MAX_BUFFERED_TEXT = 16_384;

export function delegationObject(value: unknown): RecordValue | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : undefined;
}

export function delegationString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function delegationResult(value: unknown) {
  if (typeof value === "string" && value.startsWith("{")) {
    try { return delegationObject(JSON.parse(value)); } catch { return undefined; }
  }
  return delegationObject(value);
}

export function delegationStatus(value: unknown): DelegationStatus | undefined {
  switch (value) {
    case "running": return "running";
    case "done":
    case "success":
    case "complete":
    case "completed": return "done";
    case "denied":
    case "error":
    case "timed_out":
    case "failed": return "failed";
    case "aborted":
    case "cancelled":
    case "canceled":
    case "interrupted":
    case "stopped": return "stopped";
    default: return undefined;
  }
}

/** Only the display text of a native tool result crosses the projection boundary. */
export function delegationToolText(value: unknown): string {
  const parsed = delegationResult(value);
  if (typeof value === "string" && !parsed) return value;
  const content = parsed?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.flatMap((part) => {
    const entry = delegationObject(part);
    return entry?.type === "text" && typeof entry.text === "string" ? [entry.text] : [];
  }).join("\n");
}

export type LiveDelegation = Origin & {
  childId: string;
  nativeId?: string;
  role?: string;
  status: DelegationStatus;
  /** A Task tool can start before the runtime has admitted the delegate. */
  confirmed: boolean;
  startedAt: number;
  finishedAt?: number;
  error?: string;
  task?: UiMessage;
  rows: ReadonlyMap<string, UiMessage>;
};

type Entry = Omit<LiveDelegation, "rows"> & { rows: Map<string, UiMessage> };

export class SessionDelegations {
  private readonly entries = new Map<string, Entry>();
  private readonly runningTools = new Map<string, string>();

  values(): IterableIterator<LiveDelegation> {
    return this.entries.values();
  }

  active(childId: string | undefined): LiveDelegation | undefined {
    const entry = childId ? this.entries.get(childId) : undefined;
    return entry?.confirmed && entry.status === "running" ? entry : undefined;
  }

  ownerOfTool(toolCallId: string): string | undefined {
    return this.runningTools.get(toolCallId);
  }

  taskForNativeId(nativeId: string): string | undefined {
    return [...this.entries.values()].find((entry) => entry.nativeId === nativeId)?.childId;
  }

  observe(envelope: AgentEventEnvelope, origin: Origin): string | undefined {
    const { event, ts, parentToolCallId, agentName } = envelope;
    if (parentToolCallId) {
      const entry = this.get(parentToolCallId, ts, origin);
      if (entry.rootTurnId && origin.rootTurnId && entry.rootTurnId !== origin.rootTurnId) return undefined;
      entry.confirmed = true;
      entry.role = agentName ?? entry.role;
      this.observeChild(entry, envelope);
      return entry.childId;
    }

    if (event.type === "tool_start" && event.toolName === "Task") {
      const entry = this.get(event.toolCallId, ts, origin);
      entry.task = { id: event.toolCallId, role: "tool", content: "", createdAt: new Date(ts).toISOString(),
        toolCallId: event.toolCallId, toolName: "Task", toolArgs: event.args, toolStatus: "running" };
      return entry.childId;
    }
    if ((event.type === "tool_update" || event.type === "tool_end") && this.entries.has(event.toolCallId)) {
      const entry = this.entries.get(event.toolCallId)!;
      if (event.type === "tool_end" && entry.task) {
        this.observeTask(entry, { ...entry.task, toolResult: event.result, toolStatus: event.isError ? "error" : "success" }, ts);
      } else if (event.type === "tool_update" && entry.task) {
        const partial = delegationResult(event.partialResult);
        const details = delegationObject(partial?.details);
        if (details?.delegationId) this.observeTask(entry, { ...entry.task, toolResult: partial }, ts);
      }
      return entry.childId;
    }
    if (event.type === "message_end" && event.message.toolName === "Task" && event.message.role === "tool") {
      const { message } = event;
      const entry = this.get(message.toolCallId ?? message.id, ts, origin);
      this.observeTask(entry, message, ts);
      return entry.childId;
    }
    return undefined;
  }

  interrupt(ts: number): string[] {
    const interrupted: string[] = [];
    for (const entry of this.entries.values()) {
      if (entry.status !== "running") continue;
      this.finish(entry, "stopped", ts);
      interrupted.push(entry.childId);
    }
    return interrupted;
  }

  private get(childId: string, startedAt: number, origin: Origin): Entry {
    const existing = this.entries.get(childId);
    if (existing) {
      existing.rootTurnId ??= origin.rootTurnId;
      existing.runtimeTurnId ??= origin.runtimeTurnId;
      existing.subject ??= origin.subject;
      return existing;
    }
    const entry: Entry = { childId, startedAt, status: "running", confirmed: false, rows: new Map(), ...origin };
    this.entries.set(childId, entry);
    return entry;
  }

  private observeTask(entry: Entry, message: UiMessage, ts: number): void {
    const result = delegationResult(message.toolResult ?? message.content);
    const details = delegationObject(result?.details) ?? result;
    const nativeId = delegationString(details?.delegationId);
    if (!nativeId && !entry.confirmed && message.toolStatus !== "running") {
      this.entries.delete(entry.childId);
      return;
    }
    entry.task = message;
    entry.nativeId ??= nativeId;
    entry.confirmed ||= nativeId !== undefined;
    const status = delegationStatus(details?.status);
    if (status && status !== "running") this.finish(entry, status, ts);
  }

  private observeChild(entry: Entry, { event, ts }: AgentEventEnvelope): void {
    if (event.type === "error") {
      entry.error = event.error.message;
      this.finish(entry, "failed", ts);
    } else if (event.type === "agent_end" && entry.status === "running") {
      this.finish(entry, "done", ts);
    } else if (event.type === "message_start" || event.type === "message_update" || event.type === "message_end") {
      const { message } = event;
      if (message.modelSystem || message.role === "system") return;
      const old = entry.rows.get(message.id);
      const append = event.type === "message_update" && event.stream === "delta" && !event.resetText;
      const content = append ? (old?.content ?? "") + (event.deltaText ?? "") : message.content ?? "";
      const { id, role, createdAt, status, modelId, responseModelId, providerId, toolName, toolCallId, toolStatus, error } = message;
      this.rememberRow(entry, {
        id, role, createdAt, status, modelId, responseModelId, providerId, toolName, toolCallId, toolStatus, error,
        content: (role === "tool" ? delegationToolText(message.toolResult ?? content) : content).slice(0, MAX_BUFFERED_TEXT),
      });
    } else if (event.type === "tool_start" || event.type === "tool_update" || event.type === "tool_end") {
      const id = event.toolCallId;
      const old = entry.rows.get(id);
      if (event.type === "tool_start") this.runningTools.set(id, entry.childId);
      if (event.type === "tool_end") this.runningTools.delete(id);
      this.rememberRow(entry, {
        id, role: "tool", toolCallId: id, toolName: event.type === "tool_start" ? event.toolName : old?.toolName,
        createdAt: old?.createdAt ?? new Date(ts).toISOString(),
        toolStatus: event.type === "tool_end" ? event.isError ? "error" : "success" : "running",
        content: (event.type === "tool_start" ? "" : delegationToolText(
          event.type === "tool_end" ? event.result : event.partialResult,
        )).slice(0, MAX_BUFFERED_TEXT),
      });
    }
  }

  private rememberRow(entry: Entry, row: UiMessage) {
    entry.rows.set(row.id, row);
    if (entry.rows.size > MAX_BUFFERED_ROWS) entry.rows.delete(entry.rows.keys().next().value!);
  }

  private finish(entry: Entry, status: Exclude<DelegationStatus, "running">, ts: number): void {
    entry.status = status;
    entry.finishedAt ??= ts;
    for (const [toolCallId, owner] of this.runningTools) {
      if (owner === entry.childId) this.runningTools.delete(toolCallId);
    }
    if (this.entries.size > MAX_BUFFERED_DELEGATIONS) {
      const oldest = [...this.entries.values()].find((item) => item.status !== "running");
      if (oldest) this.entries.delete(oldest.childId);
    }
  }
}
