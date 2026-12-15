import { V2Database } from "../../core/db";
import { getFlags } from "../../core/flags";
import {
  CanvasOperation,
  ConflictRecord,
  OutboxEntry,
  genId,
} from "../../core/schemas";
import { patchStatusMeta, setSaveSyncStatus } from "../../core/status";
import { broadcastTabMessage, withCrossTabSyncLock } from "./tabs";

export interface SyncConfig {
  enabled: boolean;
  endpointUrl: string;
  deviceId: string;
  deviceName: string;
  autoPush: boolean;
}

const SYNC_CFG_KEY = "mb_v2_sync_config";

export function getSyncConfig(): SyncConfig {
  const defaultCfg: SyncConfig = {
    enabled: false,
    endpointUrl: "/api/sync",
    deviceId: genOrReadDeviceId(),
    deviceName: "Teacher Browser",
    autoPush: false,
  };
  if (typeof localStorage === "undefined") return defaultCfg;
  try {
    const raw = localStorage.getItem(SYNC_CFG_KEY);
    if (!raw) return defaultCfg;
    return { ...defaultCfg, ...JSON.parse(raw) };
  } catch {
    return defaultCfg;
  }
}

function genOrReadDeviceId(): string {
  if (typeof localStorage === "undefined") return genId("dev");
  try {
    const existing = localStorage.getItem("mb_v2_device_id");
    if (existing) return existing;
    const next = genId("dev");
    localStorage.setItem("mb_v2_device_id", next);
    return next;
  } catch {
    return genId("dev");
  }
}

export function setSyncConfig(patch: Partial<SyncConfig>): SyncConfig {
  const next = { ...getSyncConfig(), ...patch };
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  }
  return next;
}

export async function enqueueOutboxOperation(
  db: V2Database,
  op: CanvasOperation,
): Promise<OutboxEntry> {
  const now = Date.now();
  const entry: OutboxEntry = {
    id: genId("out"),
    operationId: op.operationId,
    documentId: op.documentId,
    pageId: op.pageId,
    status: "pending",
    attempts: 0,
    nextRetryAt: now,
    createdAt: now,
    updatedAt: now,
    operation: op,
  };
  await db.put("outbox", entry);
  const openOutbox = (await db.getAll<OutboxEntry>("outbox")).filter(
    (x) => x.status !== "acknowledged",
  );
  patchStatusMeta({ pendingCount: openOutbox.length });
  return entry;
}

export interface SyncCycleReport {
  skipped?: boolean;
  reason?: string;
  pushed: number;
  pulledOps: number;
  conflicts: number;
  serverSeq: number;
  error?: string;
}

// Store snapshots and operations before advancing the cursor. If a write fails,
// the next pull can safely replay it; the operation record is written last.
async function applyRemoteSnapshot(
  db: V2Database,
  documentId: string,
  snapshot: any,
  revision: number,
  now: number,
): Promise<void> {
  const current = await db.get<any>("notebooks", documentId);
  const rawPages = snapshot?.pages;
  const pages: any[] = Array.isArray(rawPages)
    ? rawPages
    : rawPages && typeof rawPages === "object"
      ? Object.values(rawPages)
      : [];
  const pageIds: string[] = Array.isArray(current?.pageIds) ? [...current.pageIds] : [];
  for (const raw of pages) {
    if (!raw || typeof raw.id !== "string" || !raw.id) continue;
    const existing = await db.get<any>("pages", raw.id);
    if (existing && existing.documentId !== documentId) {
      throw new Error(`同步页面 ${raw.id} 属于其他笔记`);
    }
    const items = Array.isArray(raw.items) ? raw.items : Array.isArray(raw.elements) ? raw.elements : (existing?.items || existing?.elements || []);
    await db.put("pages", {
      order: pageIds.length,
      paper: "空白",
      ...existing,
      ...raw,
      id: raw.id,
      documentId,
      items,
      elements: items,
      revision: Math.max(Number(existing?.revision || 0), revision),
      updatedAt: now,
    });
    if (!pageIds.includes(raw.id)) pageIds.push(raw.id);
  }
  const { pages: _pages, ...metadata } = snapshot || {};
  await db.put("notebooks", {
    title: "云端笔记",
    mode: "a4",
    createdAt: now,
    deletedAt: null,
    ...current,
    ...metadata,
    id: documentId,
    schemaVersion: 2,
    pageIds: [...new Set([...pageIds, ...(Array.isArray(metadata.pageIds) ? metadata.pageIds : [])])],
    revision: Math.max(Number(current?.revision || 0), revision),
    updatedAt: now,
  });
}

async function applyRemoteOperation(db: V2Database, op: any): Promise<void> {
  if (!op || typeof op.operationId !== "string" || !op.operationId || typeof op.documentId !== "string" || !op.documentId) {
    throw new Error("同步操作缺少 operationId 或 documentId");
  }
  if (await db.get("operations", op.operationId)) return;
  const now = Date.now();
  const current = await db.get<any>("notebooks", op.documentId);
  const revision = Math.max(Number(current?.revision || 0), Number(op.serverRevision || op.resultingRevision || (Number(op.baseRevision || 0) + 1)) || 1);
  const payload = op.payload || {};
  const snapshot = { ...(payload.doc || {}), ...(payload.notebook || {}) };
  if (payload.title !== undefined) snapshot.title = payload.title;
  if (payload.pages) snapshot.pages = payload.pages;
  else if (payload.page) snapshot.pages = [payload.page];
  await applyRemoteSnapshot(db, op.documentId, snapshot, revision, now);

  const pageId = op.pageId;
  const incoming = Array.isArray(payload.elements) ? payload.elements : payload.element ? [payload.element] : [];
  if (typeof payload.latex === "string" && !incoming.length) {
    const id = payload.elementId || payload.targetId || op.operationId;
    incoming.push({ id, type: "formula", latex: payload.latex, customData: { excalimath_latex: payload.latex } });
  }
  if (pageId && incoming.length) {
    const existing = await db.get<any>("pages", pageId);
    if (existing && existing.documentId !== op.documentId) throw new Error(`同步页面 ${pageId} 属于其他笔记`);
    const items = [...(existing?.items || existing?.elements || [])];
    for (const element of incoming) {
      if (!element || typeof element.id !== "string" || !element.id) throw new Error("同步元素缺少 id");
      const index = items.findIndex((item: any) => item.id === element.id);
      if (index < 0) items.push(element);
      else items[index] = { ...items[index], ...element };
    }
    await db.put("pages", { order: 0, paper: "空白", ...existing, id: pageId, documentId: op.documentId, items, elements: items, revision: Math.max(Number(existing?.revision || 0), revision), updatedAt: now });
    const notebook = await db.get<any>("notebooks", op.documentId);
    if (!notebook.pageIds.includes(pageId)) await db.put("notebooks", { ...notebook, pageIds: [...notebook.pageIds, pageId] });
  }
  await db.put("operations", { ...op, schemaVersion: 2, appliedAt: now });
}

export async function runSyncCycle(
  db: V2Database,
  opts: {
    endpointUrl?: string;
    authToken?: string;
    force?: boolean;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<SyncCycleReport> {
  const cfg = getSyncConfig();
  if (!opts.force && (!cfg.enabled || !getFlags().offlineSyncV2)) {
    return {
      skipped: true,
      reason: "sync_disabled",
      pushed: 0,
      pulledOps: 0,
      conflicts: 0,
      serverSeq: 0,
    };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    setSaveSyncStatus("offline");
    return {
      skipped: true,
      reason: "offline",
      pushed: 0,
      pulledOps: 0,
      conflicts: 0,
      serverSeq: 0,
    };
  }

  const baseUrl = String(opts.endpointUrl || cfg.endpointUrl || "/api/sync").replace(
    /\/+$/,
    "",
  );
  const fetcher = opts.fetchImpl || fetch;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (opts.authToken) headers.Authorization = `Bearer ${opts.authToken}`;

  const locked = await withCrossTabSyncLock(async () => {
    setSaveSyncStatus("syncing");
    const now = Date.now();
    const pending = (await db.getAll<OutboxEntry>("outbox")).filter(
      (e) =>
        (e.status === "pending" || e.status === "retrying") &&
        e.nextRetryAt <= now,
    );

    let pushed = 0;
    let conflictsCount = 0;
    let latestSeq = 0;

    if (pending.length) {
      for (const item of pending) {
        await db.put("outbox", { ...item, status: "sending", updatedAt: now });
      }
      const resp = await fetcher(`${baseUrl}/push`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          deviceId: cfg.deviceId,
          operations: pending.map((p) => p.operation),
        }),
      });
      if (!resp.ok) {
        for (const item of pending) {
          const attempts = item.attempts + 1;
          const delay = Math.min(60000, 1000 * Math.pow(2, attempts));
          await db.put("outbox", {
            ...item,
            status: attempts >= 5 ? "failed" : "retrying",
            attempts,
            nextRetryAt: Date.now() + delay,
            lastError: `HTTP ${resp.status}`,
            updatedAt: Date.now(),
          });
        }
        throw new Error(`同步推送失败 (${resp.status})`);
      }
      const data = await resp.json();
      latestSeq = Number(data.serverSeq || 0);
      const byOpId = new Map<string, any>(
        (data.results || []).map((r: any) => [r.operationId, r]),
      );
      for (const item of pending) {
        const res = byOpId.get(item.operationId);
        if (res?.ok) {
          pushed++;
          await db.put("outbox", {
            ...item,
            status: "acknowledged",
            updatedAt: Date.now(),
          });
        } else if (res?.code === "CONFLICT" && res.conflict) {
          conflictsCount++;
          await db.put("conflicts", res.conflict as ConflictRecord);
          await db.put("outbox", {
            ...item,
            status: "conflict",
            lastError: res.conflict.description,
            updatedAt: Date.now(),
          });
        } else {
          await db.put("outbox", {
            ...item,
            status: "retrying",
            attempts: item.attempts + 1,
            nextRetryAt: Date.now() + 3000,
            lastError: res?.code || "PUSH_ERROR",
            updatedAt: Date.now(),
          });
        }
      }
    }

    const cursorRec = await db.get<{ key: string; seq: number }>(
      "syncState",
      "serverCursor",
    );
    const sinceSeq = Number(cursorRec?.seq || 0);
    const pullUrl = baseUrl.endsWith("/api/sync")
      ? `${baseUrl}/pull?sinceSeq=${sinceSeq}`
      : `${baseUrl}/pull?sinceSeq=${sinceSeq}`;
    const pullResp = await fetcher(pullUrl, { method: "GET", headers });
    let pulledOps = 0;
    if (pullResp.ok) {
      const pullData = await pullResp.json();
      latestSeq = Math.max(latestSeq, Number(pullData.serverSeq || 0));
      pulledOps = (pullData.operations || []).length;
      const changedDocs = new Set<string>();
      for (const remoteOp of pullData.operations || []) {
        const alreadyApplied = remoteOp?.operationId && await db.get("operations", remoteOp.operationId);
        await applyRemoteOperation(db, remoteOp);
        if (!alreadyApplied) changedDocs.add(remoteOp.documentId);
      }
      const unsynced = await db.getAll<OutboxEntry>("outbox");
      for (const remoteDoc of pullData.documents || []) {
        if (!remoteDoc || typeof remoteDoc.id !== "string" || !remoteDoc.id) continue;
        const existing = await db.get<any>("notebooks", remoteDoc.id);
        // Never replace a local branch with a snapshot while it has unsent edits.
        if (unsynced.some((entry) => entry.documentId === remoteDoc.id && entry.status !== "acknowledged")) continue;
        if (existing && (!changedDocs.has(remoteDoc.id) || Number(existing.revision || 0) > Number(remoteDoc.revision || 0))) continue;
        await applyRemoteSnapshot(db, remoteDoc.id, remoteDoc, Number(remoteDoc.revision || 1), Date.now());
      }
      for (const c of pullData.conflicts || []) {
        await db.put("conflicts", c);
      }
      await db.put("syncState", {
        key: "serverCursor",
        seq: latestSeq,
        updatedAt: Date.now(),
      });
    }

    const remainingOutbox = (await db.getAll<OutboxEntry>("outbox")).filter(
      (e) => e.status === "pending" || e.status === "retrying",
    );
    const openConflicts = (await db.getAll<ConflictRecord>("conflicts")).filter(
      (c) => c.status === "open",
    );

    if (openConflicts.length > 0) {
      setSaveSyncStatus("conflict", {
        pendingCount: remainingOutbox.length,
        conflictCount: openConflicts.length,
      });
    } else if (remainingOutbox.length > 0) {
      setSaveSyncStatus("pending_sync", {
        pendingCount: remainingOutbox.length,
        conflictCount: 0,
      });
    } else {
      setSaveSyncStatus("synced", { pendingCount: 0, conflictCount: 0 });
    }

    broadcastTabMessage({
      type: openConflicts.length ? "conflict_opened" : "sync_completed",
    });

    return {
      pushed,
      pulledOps,
      conflicts: conflictsCount || openConflicts.length,
      serverSeq: latestSeq,
    };
  });

  if (!locked.acquired) {
    return {
      skipped: true,
      reason: "locked_by_other_tab",
      pushed: 0,
      pulledOps: 0,
      conflicts: 0,
      serverSeq: 0,
    };
  }
  return (
    locked.result || {
      pushed: 0,
      pulledOps: 0,
      conflicts: 0,
      serverSeq: 0,
    }
  );
}
