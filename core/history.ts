import { V2Database } from "./db";
import {
  NotebookDocumentRecord,
  NotebookPageRecord,
  RevisionRecord,
  RevisionTrigger,
  TrashRecord,
  genId,
} from "./schemas";

export interface CreateRevisionOptions {
  documentId: string;
  revision?: number;
  title?: string;
  trigger: RevisionTrigger;
  actor?: string;
  summary?: string;
  parentRevisionId?: string | null;
  snapshot: any;
}

export interface RevisionDiffSummary {
  pagesAdded: string[];
  pagesRemoved: string[];
  pagesModified: string[];
  elementsAdded: number;
  elementsRemoved: number;
  elementsUpdated: number;
  summaryText: string;
}

function deepClone<T>(v: T): T {
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(v);
    } catch {
      // Fallback
    }
  }
  return JSON.parse(JSON.stringify(v));
}

export async function listRevisions(
  db: V2Database,
  documentId: string,
): Promise<RevisionRecord[]> {
  const rows = await db.getByIndex<RevisionRecord>(
    "revisions",
    "documentId",
    documentId,
  );
  return rows.sort((a, b) => b.createdAt - a.createdAt || b.revision - a.revision);
}

export async function createRevision(
  db: V2Database,
  opts: CreateRevisionOptions,
): Promise<RevisionRecord> {
  const existing = await listRevisions(db, opts.documentId);
  const latest = existing[0];
  const revNum =
    opts.revision !== undefined
      ? opts.revision
      : (latest?.revision || 0) + 1;
  const triggerLabelMap: Record<RevisionTrigger, string> = {
    autosave: "自动检查点",
    manual: "手动命名版本",
    "pre-ai": "AI 修改前",
    "post-ai": "AI 修改后",
    "pre-import": "导入前备份",
    "pre-restore": "恢复前备份",
    "pre-migration": "迁移前备份",
  };

  const record: RevisionRecord = {
    id: genId("rev"),
    documentId: opts.documentId,
    revision: revNum,
    title: opts.title?.trim() || `${triggerLabelMap[opts.trigger]} #${revNum}`,
    trigger: opts.trigger,
    actor: opts.actor || "teacher",
    summary: opts.summary || triggerLabelMap[opts.trigger],
    parentRevisionId: opts.parentRevisionId ?? latest?.id ?? null,
    createdAt: Date.now(),
    snapshot: deepClone(opts.snapshot),
  };
  await db.put("revisions", record);
  return record;
}

function collectPagesFromSnapshot(snapshot: any): Array<{ id: string; items: any[] }> {
  if (!snapshot) return [];
  if (Array.isArray(snapshot.pages)) {
    return snapshot.pages.map((p: any, idx: number) => ({
      id: p.id || `page_${idx}`,
      items: Array.isArray(p.items) ? p.items : Array.isArray(p.elements) ? p.elements : [],
    }));
  }
  if (Array.isArray(snapshot.elements)) {
    return [{ id: snapshot.pageId || "canvas", items: snapshot.elements }];
  }
  return [];
}

export function diffRevisions(
  older: RevisionRecord | any,
  newer: RevisionRecord | any,
): RevisionDiffSummary {
  const pagesA = collectPagesFromSnapshot(older?.snapshot ?? older);
  const pagesB = collectPagesFromSnapshot(newer?.snapshot ?? newer);
  const mapA = new Map(pagesA.map((p) => [p.id, p]));
  const mapB = new Map(pagesB.map((p) => [p.id, p]));

  const pagesAdded: string[] = [];
  const pagesRemoved: string[] = [];
  const pagesModified: string[] = [];
  let elementsAdded = 0;
  let elementsRemoved = 0;
  let elementsUpdated = 0;

  for (const [pid, pA] of mapA) {
    if (!mapB.has(pid)) {
      pagesRemoved.push(pid);
      elementsRemoved += pA.items.length;
    }
  }
  for (const [pid, pB] of mapB) {
    const pA = mapA.get(pid);
    if (!pA) {
      pagesAdded.push(pid);
      elementsAdded += pB.items.length;
      continue;
    }
    const itemsA = new Map(pA.items.map((e: any) => [e.id, e]));
    const itemsB = new Map(pB.items.map((e: any) => [e.id, e]));
    let pageChanged = false;
    for (const [eid, eA] of itemsA) {
      if (!itemsB.has(eid)) {
        elementsRemoved++;
        pageChanged = true;
      } else {
        const eB = itemsB.get(eid);
        if (
          eA.version !== eB.version ||
          eA.updatedAt !== eB.updatedAt ||
          JSON.stringify(eA) !== JSON.stringify(eB)
        ) {
          elementsUpdated++;
          pageChanged = true;
        }
      }
    }
    for (const [eid] of itemsB) {
      if (!itemsA.has(eid)) {
        elementsAdded++;
        pageChanged = true;
      }
    }
    if (pageChanged) pagesModified.push(pid);
  }

  const parts: string[] = [];
  if (pagesAdded.length) parts.push(`新增 ${pagesAdded.length} 页`);
  if (pagesRemoved.length) parts.push(`删除 ${pagesRemoved.length} 页`);
  if (elementsAdded) parts.push(`新增 ${elementsAdded} 个对象`);
  if (elementsUpdated) parts.push(`修改 ${elementsUpdated} 个对象`);
  if (elementsRemoved) parts.push(`删除 ${elementsRemoved} 个对象`);
  return {
    pagesAdded,
    pagesRemoved,
    pagesModified,
    elementsAdded,
    elementsRemoved,
    elementsUpdated,
    summaryText: parts.join("，") || "无结构差异",
  };
}

export async function restoreRevision(
  db: V2Database,
  opts: {
    revisionId: string;
    currentSnapshot?: any;
    scope?: "notebook" | "page" | "element";
    targetPageId?: string;
    targetElementId?: string;
  },
): Promise<{
  restoredSnapshot: any;
  backupRevision?: RevisionRecord;
  newRevision: RevisionRecord;
}> {
  const target = await db.get<RevisionRecord>("revisions", opts.revisionId);
  if (!target) {
    throw new Error("指定的历史版本不存在");
  }
  const scope = opts.scope || "notebook";
  const now = Date.now();
  let backupRevision: RevisionRecord | undefined;

  if (opts.currentSnapshot) {
    backupRevision = await createRevision(db, {
      documentId: target.documentId,
      trigger: "pre-restore",
      title: `恢复前备份 (-> ${target.title})`,
      summary: `在恢复至版本 #${target.revision} 前自动保留现场`,
      snapshot: opts.currentSnapshot,
    });
  }

  let restoredSnapshot: any;
  if (scope === "notebook") {
    restoredSnapshot = deepClone(target.snapshot);
  } else if (scope === "page") {
    const base = deepClone(opts.currentSnapshot || target.snapshot);
    const revPages = target.snapshot?.pages || [];
    const wantedPage =
      revPages.find((p: any) => p.id === opts.targetPageId) || revPages[0];
    if (!wantedPage) throw new Error("历史版本中未找到目标页面");
    const basePages = Array.isArray(base.pages) ? [...base.pages] : [];
    const idx = basePages.findIndex((p: any) => p.id === wantedPage.id);
    if (idx >= 0) basePages[idx] = deepClone(wantedPage);
    else basePages.push(deepClone(wantedPage));
    restoredSnapshot = { ...base, pages: basePages, updatedAt: now };
  } else {
    const base = deepClone(opts.currentSnapshot || target.snapshot);
    if (!opts.targetElementId) throw new Error("单对象恢复必须指定 targetElementId");
    let foundEl: any = null;
    for (const p of target.snapshot?.pages || []) {
      const hit = (p.items || []).find((e: any) => e.id === opts.targetElementId);
      if (hit) {
        foundEl = deepClone(hit);
        break;
      }
    }
    if (!foundEl && Array.isArray(target.snapshot?.elements)) {
      foundEl = deepClone(
        target.snapshot.elements.find((e: any) => e.id === opts.targetElementId),
      );
    }
    if (!foundEl) throw new Error("历史版本中未找到指定对象");

    if (Array.isArray(base.pages)) {
      const pageIdx = base.pages.findIndex(
        (p: any) =>
          p.id === opts.targetPageId ||
          (p.items || []).some((e: any) => e.id === opts.targetElementId),
      );
      const destIdx = pageIdx >= 0 ? pageIdx : 0;
      const destPage = base.pages[destIdx];
      if (!destPage) throw new Error("当前文档无目标页面");
      const items = [...(destPage.items || [])];
      const elIdx = items.findIndex((e: any) => e.id === foundEl.id);
      const nextEl = {
        ...foundEl,
        version: Number(foundEl.version || 1) + 1,
        updatedAt: now,
      };
      if (elIdx >= 0) items[elIdx] = nextEl;
      else items.push(nextEl);
      base.pages[destIdx] = { ...destPage, items, updatedAt: now };
    } else if (Array.isArray(base.elements)) {
      const elIdx = base.elements.findIndex((e: any) => e.id === foundEl.id);
      const nextEl = {
        ...foundEl,
        version: Number(foundEl.version || 1) + 1,
        updatedAt: now,
      };
      if (elIdx >= 0) base.elements[elIdx] = nextEl;
      else base.elements.push(nextEl);
    }
    restoredSnapshot = base;
  }

  const newRevision = await createRevision(db, {
    documentId: target.documentId,
    trigger: "manual",
    title: `从版本 #${target.revision} 恢复 (${scope})`,
    summary: `恢复范围: ${scope === "notebook" ? "整本笔记" : scope === "page" ? "单页" : "单个对象"}`,
    parentRevisionId: backupRevision?.id || target.id,
    snapshot: restoredSnapshot,
  });

  return { restoredSnapshot, backupRevision, newRevision };
}

export async function saveRevisionAsNewNotebook(
  db: V2Database,
  revisionId: string,
  newTitle?: string,
): Promise<{
  notebook: NotebookDocumentRecord;
  snapshot: any;
}> {
  const target = await db.get<RevisionRecord>("revisions", revisionId);
  if (!target) throw new Error("指定的历史版本不存在");
  const now = Date.now();
  const newBookId = genId("book");
  const base = deepClone(target.snapshot || {});
  const oldPages = Array.isArray(base.pages) ? base.pages : [];
  const pageIdMap = new Map<string, string>();
  const newPages = oldPages.map((p: any, order: number) => {
    const newPid = genId("page");
    if (p.id) pageIdMap.set(p.id, newPid);
    return {
      ...p,
      id: newPid,
      documentId: newBookId,
      order,
      updatedAt: now,
    };
  });

  const title =
    newTitle?.trim() ||
    `${base.title || "笔记"} (版本 #${target.revision} 副本)`;
  const nextActive =
    (base.active && pageIdMap.get(base.active)) || newPages[0]?.id;

  const notebook: NotebookDocumentRecord = {
    id: newBookId,
    schemaVersion: 2,
    title,
    mode: base.mode === "infinite" ? "infinite" : "a4",
    activePageId: nextActive,
    pageIds: newPages.map((p: any) => p.id),
    revision: 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };

  await db.put("notebooks", notebook);
  for (let i = 0; i < newPages.length; i++) {
    const p = newPages[i];
    const pageRec: NotebookPageRecord = {
      ...p,
      documentId: newBookId,
      order: i,
      items: Array.isArray(p.items) ? p.items : [],
      revision: 1,
      updatedAt: now,
      deletedAt: null,
    };
    await db.put("pages", pageRec);
  }
  await createRevision(db, {
    documentId: newBookId,
    revision: 1,
    trigger: "manual",
    title: "初始版本（从历史另存）",
    summary: `另存自 ${target.documentId} 版本 #${target.revision}`,
    snapshot: {
      ...base,
      id: newBookId,
      title,
      active: nextActive,
      pages: newPages,
    },
  });

  return {
    notebook,
    snapshot: {
      ...base,
      id: newBookId,
      title,
      active: nextActive,
      pages: newPages,
    },
  };
}

export async function moveToTrash(
  db: V2Database,
  opts: {
    kind: "notebook" | "page" | "element";
    documentId: string;
    pageId?: string;
    title: string;
    payload: any;
    retentionDays?: number;
  },
): Promise<TrashRecord> {
  const now = Date.now();
  const days = Math.max(1, Math.min(365, opts.retentionDays ?? 30));
  const rec: TrashRecord = {
    id: genId("trash"),
    kind: opts.kind,
    documentId: opts.documentId,
    ...(opts.pageId ? { pageId: opts.pageId } : {}),
    title: opts.title || "已删除项目",
    deletedAt: now,
    expiresAt: now + days * 24 * 60 * 60 * 1000,
    payload: deepClone(opts.payload),
  };
  await db.put("trash", rec);
  return rec;
}

export async function listTrash(db: V2Database): Promise<TrashRecord[]> {
  const rows = await db.getAll<TrashRecord>("trash");
  return rows.sort((a, b) => b.deletedAt - a.deletedAt);
}

export async function restoreFromTrash(
  db: V2Database,
  trashId: string,
): Promise<TrashRecord> {
  const item = await db.get<TrashRecord>("trash", trashId);
  if (!item) throw new Error("回收站中不存在该项目");
  if (item.kind === "notebook" && item.payload) {
    const now = Date.now();
    const doc = item.payload;
    const pages = Array.isArray(doc.pages) ? doc.pages : [];
    const nb: NotebookDocumentRecord = {
      id: doc.id,
      schemaVersion: 2,
      title: doc.title || item.title,
      mode: doc.mode === "infinite" ? "infinite" : "a4",
      activePageId: doc.active || pages[0]?.id,
      pageIds: pages.map((p: any) => p.id),
      revision: Math.max(1, Number(doc.revision || 1)),
      createdAt: doc.createdAt || now,
      updatedAt: now,
      deletedAt: null,
    };
    await db.put("notebooks", nb);
    for (let i = 0; i < pages.length; i++) {
      await db.put("pages", {
        ...pages[i],
        documentId: doc.id,
        order: i,
        revision: Number(pages[i].revision || 1),
        updatedAt: now,
        deletedAt: null,
      });
    }
  }
  await db.delete("trash", trashId);
  return item;
}

export async function purgeTrash(db: V2Database, trashId: string): Promise<void> {
  await db.delete("trash", trashId);
}

export async function pruneExpiredTrash(
  db: V2Database,
  now = Date.now(),
): Promise<number> {
  const rows = await db.getAll<TrashRecord>("trash");
  let removed = 0;
  for (const r of rows) {
    if (r.expiresAt && r.expiresAt <= now) {
      await db.delete("trash", r.id);
      removed++;
    }
  }
  return removed;
}
