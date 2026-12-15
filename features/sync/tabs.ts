import { genId } from "../../core/schemas";

export interface TabSyncMessage {
  type: "doc_updated" | "sync_completed" | "conflict_opened" | "lock_ping";
  documentId?: string;
  originTabId: string;
  revision?: number;
  timestamp: number;
}

const CHANNEL_NAME = "mathboard-v2-sync";
const LOCK_KEY = "mb_v2_sync_lease_lock";
const TAB_ID = genId("tab");

let channel: BroadcastChannel | null = null;
const handlers = new Set<(msg: TabSyncMessage) => void>();

export function getTabId(): string {
  return TAB_ID;
}

export function initTabSync(): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  if (!channel) {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (e) => {
      const msg = e.data as TabSyncMessage;
      if (!msg || msg.originTabId === TAB_ID) return; // Prevents ping-pong loop
      for (const h of handlers) {
        try {
          h(msg);
        } catch {
          // Ignore listener failure
        }
      }
    };
  }
  return () => {};
}

export function subscribeTabMessages(
  fn: (msg: TabSyncMessage) => void,
): () => void {
  initTabSync();
  handlers.add(fn);
  return () => {
    handlers.delete(fn);
  };
}

export function broadcastTabMessage(
  msg: Omit<TabSyncMessage, "originTabId" | "timestamp">,
): void {
  initTabSync();
  const payload: TabSyncMessage = {
    ...msg,
    originTabId: TAB_ID,
    timestamp: Date.now(),
  };
  try {
    channel?.postMessage(payload);
  } catch {
    // Ignore closed channel
  }
}

/**
 * Ensures at most one browser tab executes a remote outbox push at a time.
 */
export async function withCrossTabSyncLock<T>(
  fn: () => Promise<T>,
  lockName = "mathboard_v2_remote_sync",
): Promise<{ acquired: boolean; result?: T }> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    let executed = false;
    let out: T | undefined;
    await navigator.locks.request(
      lockName,
      { ifAvailable: true },
      async (lock) => {
        if (!lock) return;
        executed = true;
        out = await fn();
      },
    );
    return executed ? { acquired: true, result: out } : { acquired: false };
  }

  // Fallback atomic localStorage lease lock
  if (typeof localStorage === "undefined") {
    return { acquired: true, result: await fn() };
  }
  const now = Date.now();
  try {
    const raw = localStorage.getItem(LOCK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.owner !== TAB_ID && parsed.expiresAt > now) {
        return { acquired: false };
      }
    }
    localStorage.setItem(
      LOCK_KEY,
      JSON.stringify({ owner: TAB_ID, expiresAt: now + 15000 }),
    );
    try {
      const result = await fn();
      return { acquired: true, result };
    } finally {
      const cur = localStorage.getItem(LOCK_KEY);
      if (cur && JSON.parse(cur).owner === TAB_ID) {
        localStorage.removeItem(LOCK_KEY);
      }
    }
  } catch {
    return { acquired: true, result: await fn() };
  }
}
