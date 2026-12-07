import type { SessionDetail, SessionSummary, UiMessage } from "@pi-desktop/shared";
import { BridgeRpcError } from "./ipc-server.ts";

type TranscriptPage = SessionDetail & { messageRevision?: string };
type Host = { call<T>(method: string, params?: Record<string, unknown>): Promise<T> };
const MAX_CACHED_CHATS = 4;
const MAX_CACHED_ROWS = 1_000;

export function createRemoteSubagentHistory(host: Host, assertCurrent: () => void) {
  const cache = new Map<string, { revision: string; rows: UiMessage[] }>();

  async function read(local: SessionSummary) {
    const pages: UiMessage[][] = [];
    let before: number | undefined;
    let revision: string | undefined;
    while (true) {
      const { session } = await host.call<{ session?: TranscriptPage | null }>("session.get", {
        id: local.id, messageLimit: 100, contentLimit: 16_384,
        ...(before === undefined ? { messageRevision: null } : {
          messageBefore: before, ...(revision ? { messageRevision: revision } : {}),
        }),
      });
      assertCurrent();
      if (!session || session.id !== local.id || session.projectPath !== local.projectPath) {
        throw new BridgeRpcError("STALE", "The Desktop session changed during the transcript read");
      }
      if (before === undefined) {
        const cached = cache.get(local.id);
        if (cached && session.messageRevision === cached.revision) return cached.rows;
        revision = session.messageRevision;
      }
      pages.push(session.messages.filter((row) => row.parentToolCallId || row.toolName === "Task" || "delegationId" in row));
      if (!session.hasMoreBefore) {
        const rows = pages.reverse().flat();
        if (revision && rows.length <= MAX_CACHED_ROWS) {
          cache.set(local.id, { revision, rows });
          if (cache.size > MAX_CACHED_CHATS) cache.delete(cache.keys().next().value!);
        }
        return rows;
      }
      if (!session.messageStart || (before !== undefined && session.messageStart >= before)) {
        throw new BridgeRpcError("STALE", "The Desktop transcript changed during the read");
      }
      before = session.messageStart;
    }
  }

  return async (local: SessionSummary) => {
    try {
      return await read(local);
    } catch (error) {
      // A Task settlement can rewrite its earlier transcript row during a
      // paged read. Retry against the new physical transcript revision.
      if (!(error instanceof Error) || error.message !== "transcript changed during history paging") throw error;
      assertCurrent();
      return read(local);
    }
  };
}
