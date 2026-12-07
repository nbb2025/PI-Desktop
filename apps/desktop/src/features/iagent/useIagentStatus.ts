import { useSyncExternalStore } from "react";
import type { IagentStatus } from "@pi-desktop/shared";
import { api } from "../../lib/api";

type Snapshot = { status?: IagentStatus; loading: boolean };

const initial: Snapshot = { loading: true };
let snapshot = initial;
let revision = 0;
let unsubscribe: (() => void) | undefined;
const listeners = new Set<() => void>();

function publish(next: Snapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}

function setStatus(status: IagentStatus) {
  if (listeners.size === 0) return;
  revision++;
  publish({ status, loading: false });
}

async function refresh() {
  const request = ++revision;
  if (!snapshot.status && !snapshot.loading) publish(initial);
  try {
    const status = await api.iagentStatus();
    // Main may publish a newer snapshot while the initial read is in flight.
    if (request === revision) setStatus(status);
  } catch {
    if (request === revision) publish({ status: snapshot.status, loading: false });
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    unsubscribe = api.onIagentChanged(({ status }) => setStatus(status));
    void refresh();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      unsubscribe?.();
      unsubscribe = undefined;
      revision++;
      snapshot = initial;
    }
  };
}

const getSnapshot = () => snapshot;
const getServerSnapshot = () => initial;

export function useIagentStatus() {
  const current = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return { ...current, refresh, setStatus };
}
