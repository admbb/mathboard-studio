export type SaveSyncState =
  | "saving"
  | "saved_local"
  | "offline"
  | "pending_sync"
  | "syncing"
  | "synced"
  | "conflict"
  | "error";

export interface SaveSyncStatusSnapshot {
  state: SaveSyncState;
  label: string;
  detail?: string;
  pendingCount: number;
  conflictCount: number;
  offlineReady: boolean;
  updatedAt: number;
}

const LABELS: Record<SaveSyncState, string> = {
  saving: "正在保存",
  saved_local: "已保存到本地",
  offline: "离线编辑",
  pending_sync: "等待同步",
  syncing: "正在同步",
  synced: "已同步",
  conflict: "存在冲突",
  error: "保存失败",
};

let snapshot: SaveSyncStatusSnapshot = {
  state:
    typeof navigator !== "undefined" && navigator.onLine === false
      ? "offline"
      : "saved_local",
  label:
    typeof navigator !== "undefined" && navigator.onLine === false
      ? LABELS.offline
      : LABELS.saved_local,
  pendingCount: 0,
  conflictCount: 0,
  offlineReady: false,
  updatedAt: Date.now(),
};

const listeners = new Set<(s: SaveSyncStatusSnapshot) => void>();

function emit() {
  for (const fn of listeners) {
    try {
      fn(snapshot);
    } catch {
      // Ignore subscriber error
    }
  }
}

export function getStatusSnapshot(): SaveSyncStatusSnapshot {
  return snapshot;
}

export function setSaveSyncStatus(
  state: SaveSyncState,
  extra?: Partial<Omit<SaveSyncStatusSnapshot, "state" | "updatedAt">>,
): void {
  const effectiveState =
    typeof navigator !== "undefined" &&
    navigator.onLine === false &&
    state !== "saving" &&
    state !== "error" &&
    state !== "conflict"
      ? "offline"
      : state;
  snapshot = {
    ...snapshot,
    ...(extra || {}),
    state: effectiveState,
    label: extra?.label || LABELS[effectiveState],
    updatedAt: Date.now(),
  };
  emit();
}

export function patchStatusMeta(
  patch: Partial<Omit<SaveSyncStatusSnapshot, "updatedAt">>,
): void {
  const nextState = patch.state || snapshot.state;
  snapshot = {
    ...snapshot,
    ...patch,
    state: nextState,
    label: patch.label || LABELS[nextState] || snapshot.label,
    updatedAt: Date.now(),
  };
  emit();
}

export function subscribeStatus(
  fn: (s: SaveSyncStatusSnapshot) => void,
): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("offline", () => {
    setSaveSyncStatus("offline");
  });
  window.addEventListener("online", () => {
    if (snapshot.state === "offline") {
      setSaveSyncStatus(snapshot.pendingCount > 0 ? "pending_sync" : "saved_local");
    }
  });
}
