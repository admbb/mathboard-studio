import { V2Database } from "./db";
import { createRevision } from "./history";
import {
  CanvasActionName,
  CanvasOperation,
  ConflictRecord,
  OutboxEntry,
  genId,
  validateCanvasOperation,
} from "./schemas";

export interface CanvasAdapter {
  documentId: string;
  pageId: string;
  getRevision(): number;
  getElements(pageId?: string): any[];
  setElements(
    nextElements: any[],
    opts?: { selectedIds?: string[]; pageId?: string },
  ): void;
  addFiles?(files: any[]): void;
  createPage?(payload: Record<string, any>): { pageId: string; page: any };
  reorderPages?(orderedIds: string[]): void;
  deletePage?(pageId: string): void;
  updatePageMeta?(pageId: string, patch: Record<string, any>): void;
  getSnapshot?(): any;
  setSnapshot?(snapshot: any): void;
}

export interface ExecuteOperationOptions {
  enqueueOutbox?: boolean;
  recordRevisions?: boolean;
  skipLockCheck?: boolean;
}

export interface ExecuteOperationResult {
  ok: boolean;
  applied: boolean;
  idempotentHit?: boolean;
  code?:
    | "INVALID_SCHEMA"
    | "ELEMENT_LOCKED"
    | "CONFLICT_HUMAN_EDIT"
    | "CONFLICT_REVISION"
    | "EXECUTION_FAILED";
  errors?: string[];
  conflict?: ConflictRecord;
  revision: number;
  affectedIds: string[];
  operationId: string;
  undo?: () => Promise<void> | void;
}

function clone<T>(v: T): T {
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(v);
    } catch {
      // Fallback
    }
  }
  return JSON.parse(JSON.stringify(v));
}

export class CanvasActionSDK {
  private db?: V2Database;
  private appliedIds = new Set<string>();

  constructor(db?: V2Database) {
    this.db = db;
  }

  private async hasApplied(operationId: string): Promise<boolean> {
    if (this.appliedIds.has(operationId)) return true;
    if (!this.db) return false;
    const hit = await this.db.get("operations", operationId);
    if (hit) {
      this.appliedIds.add(operationId);
      return true;
    }
    return false;
  }

  private applySingleAction(
    action: CanvasActionName,
    payload: Record<string, any>,
    elements: any[],
    adapter: CanvasAdapter,
    now: number,
  ): {
    nextElements: any[];
    affectedIds: string[];
    files: any[];
    pageEffects: Array<() => void>;
  } {
    let nextElements = [...elements];
    const affectedIds: string[] = [];
    const files: any[] = [];
    const pageEffects: Array<() => void> = [];

    if (action === "insert_formula" || action === "insert_image" || action === "insert_interactive") {
      const items = Array.isArray(payload.elements)
        ? payload.elements
        : payload.element
          ? [payload.element]
          : [];
      for (const item of items) {
        const cloned = {
          ...clone(item),
          id: item.id || genId("el"),
          version: Math.max(1, Number(item.version || 1)),
          updatedAt: now,
        };
        nextElements.push(cloned);
        affectedIds.push(cloned.id);
      }
      if (Array.isArray(payload.files)) files.push(...payload.files);
      else if (payload.fileEntry) files.push(payload.fileEntry);
    } else if (action === "insert_elements") {
      const items = Array.isArray(payload.elements) ? payload.elements : [];
      for (const item of items) {
        const cloned = {
          ...clone(item),
          id: item.id || genId("el"),
          version: Math.max(1, Number(item.version || 1)),
          updatedAt: now,
        };
        nextElements.push(cloned);
        affectedIds.push(cloned.id);
      }
      if (Array.isArray(payload.files)) files.push(...payload.files);
    } else if (action === "update_formula" || action === "update_elements") {
      const patches = Array.isArray(payload.patches)
        ? payload.patches
        : payload.targetId
          ? [{ targetId: payload.targetId, patch: payload.patch || {} }]
          : [];
      for (const { targetId, patch } of patches) {
        const idx = nextElements.findIndex((e) => e.id === targetId);
        if (idx < 0) continue;
        const cur = nextElements[idx];
        const mergedCustom =
          patch.customData || cur.customData
            ? { ...(cur.customData || {}), ...(patch.customData || {}) }
            : undefined;
        nextElements[idx] = {
          ...cur,
          ...clone(patch),
          ...(mergedCustom ? { customData: mergedCustom } : {}),
          version: Number(cur.version || 1) + 1,
          updatedAt: now,
        };
        affectedIds.push(cur.id);
      }
      if (Array.isArray(payload.files)) files.push(...payload.files);
      else if (payload.fileEntry) files.push(payload.fileEntry);
    } else if (action === "delete_formula" || action === "delete_elements") {
      const ids = new Set<string>(
        Array.isArray(payload.elementIds)
          ? payload.elementIds
          : payload.targetId
            ? [payload.targetId]
            : [],
      );
      if (payload.softDelete) {
        nextElements = nextElements.map((e) =>
          ids.has(e.id)
            ? {
                ...e,
                isDeleted: true,
                version: Number(e.version || 1) + 1,
                updatedAt: now,
              }
            : e,
        );
      } else {
        nextElements = nextElements.filter((e) => !ids.has(e.id));
      }
      affectedIds.push(...ids);
    } else if (action === "replace_ink_with_formula") {
      const removeIds = new Set<string>(
        Array.isArray(payload.strokeIds) ? payload.strokeIds : [],
      );
      nextElements = nextElements.filter((e) => !removeIds.has(e.id));
      if (payload.element) {
        const el = {
          ...clone(payload.element),
          id: payload.element.id || genId("eq"),
          version: Math.max(1, Number(payload.element.version || 1)),
          updatedAt: now,
        };
        nextElements.push(el);
        affectedIds.push(el.id);
      }
      if (payload.fileEntry) files.push(payload.fileEntry);
    } else if (action === "create_page") {
      if (!adapter.createPage) {
        throw new Error("当前画布适配器不支持新建页面");
      }
      const pCopy = clone(payload);
      pageEffects.push(() => {
        const res = adapter.createPage!(pCopy);
        if (res?.pageId) affectedIds.push(res.pageId);
      });
    } else if (action === "reorder_pages") {
      if (!adapter.reorderPages || !Array.isArray(payload.orderedIds)) {
        throw new Error("pageIds 重排参数无效");
      }
      const idsCopy = [...payload.orderedIds];
      pageEffects.push(() => adapter.reorderPages!(idsCopy));
      affectedIds.push(...idsCopy);
    } else if (action === "delete_page") {
      if (!adapter.deletePage || !payload.targetPageId) {
        throw new Error("删除页面参数无效");
      }
      const pid = String(payload.targetPageId);
      pageEffects.push(() => adapter.deletePage!(pid));
      affectedIds.push(pid);
    } else if (action === "update_page_meta") {
      if (!adapter.updatePageMeta) {
        throw new Error("当前画布适配器不支持修改页面属性");
      }
      const pid = String(payload.targetPageId || adapter.pageId);
      const patchCopy = clone(payload.patch || {});
      pageEffects.push(() => adapter.updatePageMeta!(pid, patchCopy));
      affectedIds.push(pid);
    } else if (action === "batch") {
      const steps = Array.isArray(payload.steps) ? payload.steps : [];
      if (!steps.length) throw new Error("batch 操作 steps 不能为空");
      for (const step of steps) {
        if (!step || !step.action || step.action === "batch") {
          throw new Error("batch 子步骤无效");
        }
        const sub = this.applySingleAction(
          step.action,
          step.payload || {},
          nextElements,
          adapter,
          now,
        );
        nextElements = sub.nextElements;
        affectedIds.push(...sub.affectedIds);
        files.push(...sub.files);
        pageEffects.push(...sub.pageEffects);
      }
    }

    return { nextElements, affectedIds, files, pageEffects };
  }

  async execute(
    rawOp: CanvasOperation | Record<string, any>,
    adapter: CanvasAdapter,
    opts: ExecuteOperationOptions = {},
  ): Promise<ExecuteOperationResult> {
    const validated = validateCanvasOperation(rawOp);
    if (!validated.ok || !validated.data) {
      return {
        ok: false,
        applied: false,
        code: "INVALID_SCHEMA",
        errors: validated.errors,
        revision: adapter.getRevision(),
        affectedIds: [],
        operationId: String(rawOp?.operationId || ""),
      };
    }

    const op = validated.data;
    const currentRevision = adapter.getRevision();

    // 1. Idempotency check (same operationId never executes twice)
    if (await this.hasApplied(op.operationId)) {
      return {
        ok: true,
        applied: false,
        idempotentHit: true,
        revision: currentRevision,
        affectedIds: [],
        operationId: op.operationId,
      };
    }

    const currentElements = adapter.getElements(op.pageId);
    const byId = new Map(currentElements.map((e) => [e.id, e]));

    // 2. Gather target IDs for lock & version conflict checks
    const targetIds = new Set<string>(
      Object.keys(op.expectedElementVersions || {}),
    );
    if (op.payload?.targetId) targetIds.add(String(op.payload.targetId));
    if (Array.isArray(op.payload?.elementIds)) {
      for (const id of op.payload.elementIds) targetIds.add(String(id));
    }
    if (Array.isArray(op.payload?.patches)) {
      for (const p of op.payload.patches) {
        if (p?.targetId) targetIds.add(String(p.targetId));
      }
    }
    if (Array.isArray(op.payload?.strokeIds)) {
      for (const id of op.payload.strokeIds) targetIds.add(String(id));
    }

    // 3. Locked element protection
    if (!opts.skipLockCheck && op.source !== "user") {
      for (const tid of targetIds) {
        const el = byId.get(tid);
        if (el?.locked) {
          return {
            ok: false,
            applied: false,
            code: "ELEMENT_LOCKED",
            errors: [`对象 ${tid} 已锁定，禁止 AI/外部写入`],
            revision: currentRevision,
            affectedIds: [],
            operationId: op.operationId,
          };
        }
      }
    }

    // 4. AI vs human edit conflict check via expectedElementVersions
    if (op.expectedElementVersions) {
      for (const [tid, expectedVer] of Object.entries(
        op.expectedElementVersions,
      )) {
        const curEl = byId.get(tid);
        const curVer = curEl ? Number(curEl.version || 1) : -1;
        if (curEl && curVer > expectedVer) {
          const conflict: ConflictRecord = {
            id: genId("conflict"),
            documentId: op.documentId,
            pageId: op.pageId,
            elementId: tid,
            scenario: "F",
            status: "open",
            description: `人工已修改对象 ${tid} (版本 ${curVer} > 预期 ${expectedVer})，已阻止覆盖`,
            localVersion: clone(curEl),
            remoteVersion: clone(op),
            baseVersion: { expectedVer },
            createdAt: Date.now(),
          };
          if (this.db) {
            await this.db.put("conflicts", conflict);
          }
          return {
            ok: false,
            applied: false,
            code: "CONFLICT_HUMAN_EDIT",
            errors: [conflict.description],
            conflict,
            revision: currentRevision,
            affectedIds: [],
            operationId: op.operationId,
          };
        }
      }
    }

    // 5. Snapshot before applying for atomic rollback & undo
    const prevElements = clone(currentElements);
    const prevSnapshot = adapter.getSnapshot ? clone(adapter.getSnapshot()) : null;
    const now = Date.now();

    let resultBundle: ReturnType<CanvasActionSDK["applySingleAction"]>;
    try {
      resultBundle = this.applySingleAction(
        op.action,
        op.payload,
        prevElements,
        adapter,
        now,
      );
      if (resultBundle.files.length && adapter.addFiles) {
        adapter.addFiles(resultBundle.files);
      }
      if (
        !["create_page", "reorder_pages", "delete_page", "update_page_meta"].includes(
          op.action,
        ) ||
        resultBundle.nextElements.length !== prevElements.length
      ) {
        adapter.setElements(resultBundle.nextElements, {
          pageId: op.pageId,
          selectedIds: resultBundle.affectedIds,
        });
      }
      for (const fx of resultBundle.pageEffects) fx();
    } catch (err: any) {
      // Atomic rollback on any error during batch/page execution
      try {
        if (prevSnapshot && adapter.setSnapshot) {
          adapter.setSnapshot(prevSnapshot);
        } else {
          adapter.setElements(prevElements, { pageId: op.pageId });
        }
      } catch {
        // Ignore rollback failure
      }
      return {
        ok: false,
        applied: false,
        code: "EXECUTION_FAILED",
        errors: [err?.message || String(err)],
        revision: currentRevision,
        affectedIds: [],
        operationId: op.operationId,
      };
    }

    const nextRevision = Math.max(currentRevision + 1, op.baseRevision + 1);
    this.appliedIds.add(op.operationId);

    if (this.db) {
      if (opts.recordRevisions !== false && op.source === "ai" && prevSnapshot) {
        await createRevision(this.db, {
          documentId: op.documentId,
          revision: currentRevision,
          trigger: "pre-ai",
          actor: "ai",
          summary: `AI 操作 (${op.action}) 执行前`,
          snapshot: prevSnapshot,
        });
      }
      await this.db.put("operations", {
        ...op,
        appliedAt: now,
        resultingRevision: nextRevision,
      });
      if (opts.recordRevisions !== false && op.source === "ai" && adapter.getSnapshot) {
        await createRevision(this.db, {
          documentId: op.documentId,
          revision: nextRevision,
          trigger: "post-ai",
          actor: "ai",
          summary: `AI 操作 (${op.action}) 执行后`,
          snapshot: adapter.getSnapshot(),
        });
      }
      if (opts.enqueueOutbox) {
        const outboxItem: OutboxEntry = {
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
        await this.db.put("outbox", outboxItem);
      }
    }

    const uniqueAffected = [...new Set(resultBundle.affectedIds)];
    return {
      ok: true,
      applied: true,
      revision: nextRevision,
      affectedIds: uniqueAffected,
      operationId: op.operationId,
      undo: () => {
        if (prevSnapshot && adapter.setSnapshot) {
          adapter.setSnapshot(clone(prevSnapshot));
        } else {
          adapter.setElements(clone(prevElements), { pageId: op.pageId });
        }
      },
    };
  }
}
