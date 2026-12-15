export interface ValidationResult<T> {
  ok: boolean;
  data?: T;
  errors: string[];
}

export type MathRenderMode = "inline" | "display" | "multiline";
export type MathRenderEngine = "mathjax" | "katex";

export interface MathObjectStyle {
  color?: string;
  fontSize?: number;
  background?: string;
  padding?: number;
  alignment?: "left" | "center" | "right";
}

export interface MathObjectV2 {
  id: string;
  schemaVersion: 2;
  type: "math-formula";
  latex: string;
  normalizedLatex?: string;
  renderMode: MathRenderMode;
  renderEngine: MathRenderEngine;
  style?: MathObjectStyle;
  previewAssetId?: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  multilineRows?: string[];
  warnings?: string[];
  source?: "user" | "ocr" | "ai" | "import";
}

export interface NotebookPageRecord {
  id: string;
  documentId: string;
  order: number;
  paper: string;
  format?: string;
  landscape?: boolean;
  wMm?: number;
  hMm?: number;
  rotation?: number;
  name?: string;
  star?: boolean;
  bg?: string;
  source?: string;
  n?: number;
  pdfPage?: number;
  items: any[];
  revision: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface NotebookDocumentRecord {
  id: string;
  schemaVersion: 2;
  title: string;
  mode: "a4" | "infinite";
  subject?: string;
  pinned?: boolean;
  activePageId?: string;
  pageIds: string[];
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface AssetRecord {
  assetId: string;
  mimeType: string;
  size: number;
  storage: "idb" | "opfs" | "remote";
  uploadState: "local" | "uploading" | "uploaded" | "verified" | "failed";
  refCount: number;
  createdAt: number;
  updatedAt: number;
  blob?: Blob | ArrayBuffer | Uint8Array;
  remoteUrl?: string;
}

export interface FormulaIndexRecord {
  id: string;
  documentId: string;
  pageId: string;
  elementId: string;
  latex: string;
  normalizedLatex?: string;
  renderMode: MathRenderMode;
  updatedAt: number;
}

export type CanvasActionName =
  | "insert_formula"
  | "update_formula"
  | "delete_formula"
  | "insert_elements"
  | "update_elements"
  | "delete_elements"
  | "insert_image"
  | "insert_interactive"
  | "create_page"
  | "reorder_pages"
  | "delete_page"
  | "update_page_meta"
  | "replace_ink_with_formula"
  | "batch";

export interface CanvasOperation {
  schemaVersion: 2;
  operationId: string;
  taskId?: string;
  documentId: string;
  pageId: string;
  baseRevision: number;
  action: CanvasActionName;
  payload: Record<string, any>;
  expectedElementVersions?: Record<string, number>;
  source: "user" | "ai" | "sync" | "system";
  createdAt: number;
}

export type RevisionTrigger =
  | "autosave"
  | "manual"
  | "pre-ai"
  | "post-ai"
  | "pre-import"
  | "pre-restore"
  | "pre-migration";

export interface RevisionRecord {
  id: string;
  documentId: string;
  revision: number;
  title: string;
  trigger: RevisionTrigger;
  actor: string;
  summary: string;
  parentRevisionId?: string | null;
  createdAt: number;
  snapshot: any;
}

export type OutboxStatus =
  | "pending"
  | "sending"
  | "acknowledged"
  | "retrying"
  | "blocked"
  | "conflict"
  | "failed";

export interface OutboxEntry {
  id: string;
  operationId: string;
  documentId: string;
  pageId?: string;
  status: OutboxStatus;
  attempts: number;
  nextRetryAt: number;
  lastError?: string;
  createdAt: number;
  updatedAt: number;
  operation: CanvasOperation;
}

export type ConflictScenario = "D" | "E" | "F" | "G" | "revision";

export interface ConflictRecord {
  id: string;
  documentId: string;
  pageId?: string;
  elementId?: string;
  scenario: ConflictScenario;
  status: "open" | "resolved";
  description: string;
  localVersion: any;
  remoteVersion: any;
  baseVersion?: any;
  createdAt: number;
  resolvedAt?: number;
  resolution?: "keep_local" | "keep_remote" | "keep_both" | "manual_merge";
}

export interface AgentTaskRecord {
  taskId: string;
  sessionId?: string;
  nodeId: string;
  agentId: string;
  roleId?: string;
  status:
    | "created"
    | "queued"
    | "dispatched"
    | "running"
    | "waiting_approval"
    | "succeeded"
    | "failed"
    | "cancelled"
    | "unknown";
  prompt?: string;
  contextSummary?: any;
  documentId?: string;
  pageId?: string;
  baseRevision?: number;
  operations?: any[];
  error?: string;
  createdAt: number;
  updatedAt: number;
}

export interface TrashRecord {
  id: string;
  kind: "notebook" | "page" | "element";
  documentId: string;
  pageId?: string;
  title: string;
  deletedAt: number;
  expiresAt: number;
  payload: any;
}

/**
 * Generates a collision-resistant ID without relying on crypto.randomUUID(),
 * which is unavailable in non-HTTPS browser contexts (e.g. LAN HTTP 5080).
 */
export function genId(prefix = "id"): string {
  let rand = "";
  const g = typeof globalThis !== "undefined" ? (globalThis as any) : null;
  if (g?.crypto?.getRandomValues) {
    const buf = new Uint8Array(8);
    g.crypto.getRandomValues(buf);
    rand = Array.from(buf, (b) => b.toString(36).padStart(2, "0"))
      .join("")
      .slice(0, 10);
  } else {
    rand = Math.random().toString(36).slice(2, 12);
  }
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function validateMathObjectV2(input: any): ValidationResult<MathObjectV2> {
  const errors: string[] = [];
  if (!input || typeof input !== "object") {
    return { ok: false, errors: ["MathObject 必须是对象"] };
  }
  if (input.schemaVersion !== 2) {
    errors.push("schemaVersion 必须为 2");
  }
  if (input.type !== "math-formula") {
    errors.push("type 必须为 math-formula");
  }
  if (typeof input.id !== "string" || !input.id.trim()) {
    errors.push("id 不能为空");
  }
  if (typeof input.latex !== "string" || !input.latex.trim()) {
    errors.push("latex 不能为空");
  } else if (input.latex.length > 20000) {
    errors.push("latex 长度不能超过 20000 字符");
  }
  if (!["inline", "display", "multiline"].includes(input.renderMode)) {
    errors.push("renderMode 必须是 inline/display/multiline");
  }
  if (!["mathjax", "katex"].includes(input.renderEngine)) {
    errors.push("renderEngine 必须是 mathjax/katex");
  }
  if (!Number.isInteger(input.revision) || input.revision < 1) {
    errors.push("revision 必须是正整数");
  }
  if (!Number.isFinite(input.createdAt) || !Number.isFinite(input.updatedAt)) {
    errors.push("createdAt/updatedAt 必须是有效时间戳");
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, data: input as MathObjectV2, errors: [] };
}

const VALID_ACTIONS = new Set<string>([
  "insert_formula",
  "update_formula",
  "delete_formula",
  "insert_elements",
  "update_elements",
  "delete_elements",
  "insert_image",
  "insert_interactive",
  "create_page",
  "reorder_pages",
  "delete_page",
  "update_page_meta",
  "replace_ink_with_formula",
  "batch",
]);

export function validateCanvasOperation(
  input: any,
): ValidationResult<CanvasOperation> {
  const errors: string[] = [];
  if (!input || typeof input !== "object") {
    return { ok: false, errors: ["CanvasOperation 必须是对象"] };
  }
  if (input.schemaVersion !== 2) {
    errors.push("schemaVersion 必须为 2");
  }
  if (typeof input.operationId !== "string" || input.operationId.length < 4) {
    errors.push("operationId 无效");
  }
  if (typeof input.documentId !== "string" || !input.documentId.trim()) {
    errors.push("documentId 不能为空");
  }
  if (typeof input.pageId !== "string" || !input.pageId.trim()) {
    errors.push("pageId 不能为空");
  }
  if (!Number.isInteger(input.baseRevision) || input.baseRevision < 0) {
    errors.push("baseRevision 必须是非负整数");
  }
  if (!VALID_ACTIONS.has(String(input.action || ""))) {
    errors.push(`未知 action: ${String(input.action || "")}`);
  }
  if (!input.payload || typeof input.payload !== "object") {
    errors.push("payload 必须是对象");
  }
  if (!["user", "ai", "sync", "system"].includes(input.source)) {
    errors.push("source 必须是 user/ai/sync/system");
  }
  if (!Number.isFinite(input.createdAt)) {
    errors.push("createdAt 无效");
  }
  if (input.expectedElementVersions !== undefined) {
    if (
      !input.expectedElementVersions ||
      typeof input.expectedElementVersions !== "object" ||
      Array.isArray(input.expectedElementVersions)
    ) {
      errors.push("expectedElementVersions 必须是键值映射对象");
    } else {
      for (const [k, v] of Object.entries(input.expectedElementVersions)) {
        if (!k || !Number.isInteger(v) || (v as number) < 0) {
          errors.push(`expectedElementVersions[${k}] 必须是非负整数`);
        }
      }
    }
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, data: input as CanvasOperation, errors: [] };
}

export function validateNotebookDocument(
  input: any,
): ValidationResult<NotebookDocumentRecord> {
  const errors: string[] = [];
  if (!input || typeof input !== "object") {
    return { ok: false, errors: ["NotebookDocument 必须是对象"] };
  }
  if (input.schemaVersion !== 2) errors.push("schemaVersion 必须为 2");
  if (typeof input.id !== "string" || !input.id.trim()) errors.push("id 无效");
  if (typeof input.title !== "string") errors.push("title 无效");
  if (!["a4", "infinite"].includes(input.mode)) errors.push("mode 无效");
  if (!Array.isArray(input.pageIds)) errors.push("pageIds 必须是数组");
  if (!Number.isInteger(input.revision) || input.revision < 0) {
    errors.push("revision 无效");
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, data: input as NotebookDocumentRecord, errors: [] };
}
