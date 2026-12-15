import { getFlags } from "./flags";
import { patchStatusMeta } from "./status";

export interface OfflineStateSnapshot {
  supported: boolean;
  registered: boolean;
  offlineReady: boolean;
  updateAvailable: boolean;
  online: boolean;
  cacheVersion?: string;
  error?: string;
}

export interface StorageEstimateReport {
  supported: boolean;
  usageBytes: number;
  quotaBytes: number;
  persisted: boolean;
}

let swState: OfflineStateSnapshot = {
  supported:
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    typeof location !== "undefined" &&
    /^https?:$/.test(location.protocol),
  registered: false,
  offlineReady: false,
  updateAvailable: false,
  online: typeof navigator !== "undefined" ? navigator.onLine !== false : true,
};

let waitingWorker: ServiceWorker | null = null;
const listeners = new Set<(s: OfflineStateSnapshot) => void>();

function emit(next: OfflineStateSnapshot) {
  swState = next;
  patchStatusMeta({ offlineReady: next.offlineReady });
  for (const fn of listeners) {
    try {
      fn(swState);
    } catch {
      // Ignore subscriber failure
    }
  }
}

export function getOfflineSnapshot(): OfflineStateSnapshot {
  return swState;
}

export function subscribeOffline(
  fn: (s: OfflineStateSnapshot) => void,
): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

let regStarted = false;

export async function initOfflineServiceWorker(): Promise<OfflineStateSnapshot> {
  if (regStarted || !swState.supported || !getFlags().offlineSyncV2) {
    return swState;
  }
  regStarted = true;
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    const hasCache = await checkOfflineCachePopulated();
    emit({
      ...swState,
      registered: true,
      offlineReady: !!reg.active || hasCache,
      updateAvailable: !!reg.waiting,
    });
    if (reg.waiting) waitingWorker = reg.waiting;
    reg.addEventListener("updatefound", () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (installing.state === "installed") {
          if (navigator.serviceWorker.controller) {
            waitingWorker = installing;
            emit({ ...swState, updateAvailable: true });
          } else {
            emit({ ...swState, offlineReady: true });
          }
        }
      });
    });
    return swState;
  } catch (err: any) {
    emit({
      ...swState,
      registered: false,
      error: err?.message || "Service Worker 注册失败",
    });
    return swState;
  }
}

export async function checkOfflineCachePopulated(): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  try {
    const keys = await caches.keys();
    return keys.some((k) => k.startsWith("mathboard-shell-"));
  } catch {
    return false;
  }
}

export function applySwUpdateSafe(hasUnsavedEdits: boolean): {
  applied: boolean;
  reason?: string;
} {
  if (hasUnsavedEdits) {
    return {
      applied: false,
      reason: "当前仍有未保存内容，已推迟应用更新，避免丢失本地修改",
    };
  }
  if (!waitingWorker) {
    return { applied: false, reason: "当前已是最新版本" };
  }
  waitingWorker.postMessage({ type: "SKIP_WAITING" });
  emit({ ...swState, updateAvailable: false });
  return { applied: true };
}

export async function getStorageEstimate(): Promise<StorageEstimateReport> {
  let usageBytes = 0;
  let quotaBytes = 0;
  let persisted = false;
  const supported =
    typeof navigator !== "undefined" && !!navigator.storage?.estimate;
  if (supported) {
    try {
      const est = await navigator.storage.estimate();
      usageBytes = Number(est.usage || 0);
      quotaBytes = Number(est.quota || 0);
      if (navigator.storage.persisted) {
        persisted = await navigator.storage.persisted();
      }
    } catch {
      // Ignore estimate failure
    }
  }
  return { supported, usageBytes, quotaBytes, persisted };
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => emit({ ...swState, online: true }));
  window.addEventListener("offline", () => emit({ ...swState, online: false }));
}
