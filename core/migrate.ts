import { V2Database } from "./db";
import {
  AssetRecord,
  FormulaIndexRecord,
  NotebookDocumentRecord,
  NotebookPageRecord,
  RevisionRecord,
  genId,
} from "./schemas";

export const MIGRATION_ID = "v1-idb-keyval-to-v2";

export interface LegacyKeyvalReader {
  get<T = any>(key: string): Promise<T | undefined>;
}

export interface MigrationReport {
  skipped: boolean;
  reason?: string;
  migratedNotebooks: number;
  migratedPages: number;
  indexedFormulas: number;
  indexedAssets: number;
  backupRevisionId?: string;
}

function extractFormulasFromPage(
  docId: string,
  page: any,
  now: number,
): FormulaIndexRecord[] {
  const out: FormulaIndexRecord[] = [];
  for (const item of page?.items || []) {
    const v2 = item?.customData?.mathObjectV2;
    const latex = v2?.latex || item?.customData?.excalimath_latex;
    if (typeof latex === "string" && latex.trim()) {
      out.push({
        id: `${docId}:${page.id}:${item.id}`,
        documentId: docId,
        pageId: page.id,
        elementId: item.id,
        latex,
        normalizedLatex: v2?.normalizedLatex,
        renderMode: v2?.renderMode || "display",
        updatedAt: item.updatedAt || page.updatedAt || now,
      });
    }
  }
  return out;
}

export async function mirrorA4DocumentToV2(
  db: V2Database,
  doc: any,
): Promise<{ formulas: number }> {
  if (!doc || typeof doc.id !== "string" || !Array.isArray(doc.pages)) {
    return { formulas: 0 };
  }
  const now = Date.now();
  const existingDoc = await db.get<NotebookDocumentRecord>("notebooks", doc.id);
  const nextRevision = Math.max(1, Number(doc.revision || existingDoc?.revision || 0) + (existingDoc ? 1 : 0));

  const docRec: NotebookDocumentRecord = {
    id: doc.id,
    schemaVersion: 2,
    title: doc.title || "未命名笔记",
    mode: "a4",
    ...(doc.subject ? { subject: doc.subject } : {}),
    ...(doc.pinned ? { pinned: true } : {}),
    activePageId: doc.active || doc.pages[0]?.id,
    pageIds: doc.pages.map((p: any) => p.id),
    revision: existingDoc ? existingDoc.revision + 1 : nextRevision,
    createdAt: existingDoc?.createdAt || doc.createdAt || now,
    updatedAt: doc.updatedAt || now,
    deletedAt: null,
  };

  const pageRecs: NotebookPageRecord[] = [];
  const formulaRecs: FormulaIndexRecord[] = [];
  const prevFormulas = await db.getByIndex<FormulaIndexRecord>(
    "formulas",
    "documentId",
    doc.id,
  );
  for (const oldF of prevFormulas) {
    await db.delete("formulas", oldF.id);
  }

  for (let i = 0; i < doc.pages.length; i++) {
    const p = doc.pages[i];
    if (!p?.id) continue;
    pageRecs.push({
      id: p.id,
      documentId: doc.id,
      order: i,
      paper: p.paper || "空白",
      ...(p.format ? { format: p.format } : {}),
      ...(p.landscape ? { landscape: true } : {}),
      ...(p.wMm ? { wMm: p.wMm } : {}),
      ...(p.hMm ? { hMm: p.hMm } : {}),
      ...(p.rotation ? { rotation: p.rotation } : {}),
      ...(p.name ? { name: p.name } : {}),
      ...(p.star ? { star: true } : {}),
      ...(p.bg ? { bg: p.bg } : {}),
      ...(p.source ? { source: p.source } : {}),
      ...(p.n !== undefined ? { n: p.n } : {}),
      ...(p.pdfPage !== undefined ? { pdfPage: p.pdfPage } : {}),
      items: Array.isArray(p.items) ? p.items : [],
      revision: Number(p.revision || docRec.revision),
      updatedAt: p.updatedAt || now,
      deletedAt: null,
    });
    formulaRecs.push(...extractFormulasFromPage(doc.id, p, now));
  }

  await db.put("notebooks", docRec);
  await db.putMany("pages", pageRecs);
  if (formulaRecs.length) await db.putMany("formulas", formulaRecs);
  return { formulas: formulaRecs.length };
}

/**
 * Non-destructive migration from legacy `idb-keyval` A4 store into `mathboard-v2`.
 * Creates a complete `pre-migration` backup revision BEFORE migrating records,
 * and NEVER deletes or mutates legacy `idb-keyval` keys so rollback is 100% safe.
 */
export async function migrateLegacyIdbKeyval(
  db: V2Database,
  legacyStore: LegacyKeyvalReader,
): Promise<MigrationReport> {
  const existingMig = await db.get<any>("migrations", MIGRATION_ID);
  const catalog = (await legacyStore.get<any[]>("catalog")) || [];
  const fingerprint = JSON.stringify(
    catalog.map((c) => [c?.id, c?.count, c?.updated]),
  );

  if (existingMig?.status === "completed" && existingMig?.fingerprint === fingerprint) {
    return {
      skipped: true,
      reason: "already_migrated",
      migratedNotebooks: 0,
      migratedPages: 0,
      indexedFormulas: 0,
      indexedAssets: 0,
    };
  }

  const now = Date.now();
  if (!catalog.length) {
    await db.put("migrations", {
      id: MIGRATION_ID,
      status: "completed",
      fingerprint,
      migratedAt: now,
      note: "无旧版 A4 目录，跳过迁移",
    });
    return {
      skipped: true,
      reason: "empty_legacy_catalog",
      migratedNotebooks: 0,
      migratedPages: 0,
      indexedFormulas: 0,
      indexedAssets: 0,
    };
  }

  // Step 1: Collect full legacy snapshot without deleting anything
  const legacySnapshotDocs: any[] = [];
  const sourceIds = new Set<string>();
  for (const entry of catalog) {
    if (!entry?.id) continue;
    const manifest = await legacyStore.get<any>("book:" + entry.id);
    if (!manifest || !Array.isArray(manifest.ids)) continue;
    const pages: any[] = [];
    for (const pid of manifest.ids) {
      const p = await legacyStore.get<any>(`page:${entry.id}:${pid}`);
      if (p) {
        pages.push(p);
        if (typeof p.source === "string" && p.source) sourceIds.add(p.source);
      }
    }
    legacySnapshotDocs.push({ ...manifest, pages });
  }

  // Step 2: Create mandatory pre-migration backup revision BEFORE writing migrated tables
  const backupRevisionId = genId("rev_pre_mig");
  const backupRev: RevisionRecord = {
    id: backupRevisionId,
    documentId: "__migration_backup__",
    revision: 1,
    title: "V1 -> V2 自动迁移前完整备份",
    trigger: "pre-migration",
    actor: "system",
    summary: `备份 ${legacySnapshotDocs.length} 本旧版笔记、${sourceIds.size} 个 PDF 原件引用`,
    createdAt: now,
    snapshot: {
      catalog,
      books: legacySnapshotDocs,
      sourceIds: [...sourceIds],
    },
  };
  await db.put("revisions", backupRev);
  await db.put("migrations", {
    id: MIGRATION_ID,
    status: "backup_created",
    backupRevisionId,
    fingerprint,
    startedAt: now,
  });

  // Step 3: Populate V2 tables (leaving legacy idb-keyval keys 100% untouched)
  let migratedPages = 0;
  let indexedFormulas = 0;
  for (const fullDoc of legacySnapshotDocs) {
    const res = await mirrorA4DocumentToV2(db, fullDoc);
    migratedPages += fullDoc.pages.length;
    indexedFormulas += res.formulas;
  }

  let indexedAssets = 0;
  for (const sid of sourceIds) {
    const raw = await legacyStore.get<ArrayBuffer | Uint8Array>("source:" + sid);
    const bytes = raw instanceof ArrayBuffer ? raw.byteLength : raw?.byteLength || 0;
    const assetRec: AssetRecord = {
      assetId: sid,
      mimeType: "application/pdf",
      size: bytes,
      storage: "idb",
      uploadState: "local",
      refCount: 1,
      createdAt: now,
      updatedAt: now,
    };
    await db.put("assets", assetRec);
    indexedAssets++;
  }

  await db.put("migrations", {
    id: MIGRATION_ID,
    status: "completed",
    backupRevisionId,
    fingerprint,
    migratedNotebooks: legacySnapshotDocs.length,
    migratedPages,
    indexedFormulas,
    indexedAssets,
    completedAt: Date.now(),
  });

  return {
    skipped: false,
    migratedNotebooks: legacySnapshotDocs.length,
    migratedPages,
    indexedFormulas,
    indexedAssets,
    backupRevisionId,
  };
}
