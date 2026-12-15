import { formula } from "../a4/formula";
import { makeShapeElement, makeTextElement } from "../a4/shapes";
import { uid } from "../notebook/model";
import { getV2Db } from "../core/db";
import { createRevision } from "../core/history";
import { genId, ConflictRecord } from "../core/schemas";
import { patchStatusMeta, setSaveSyncStatus } from "../core/status";
import type { CanvasAdapter, CanvasOperation } from "./context";

function esc(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderFormulaPreviewSvg(latex: string): {
  svg: string;
  width: number;
  height: number;
} {
  return formula(latex);
}

export function computePrimitivesBounds(primitives: any[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const expand = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };

  for (const p of primitives || []) {
    if (!p || typeof p !== "object") continue;
    if (p.kind === "segment" || p.kind === "arrow" || p.kind === "axes") {
      if (p.kind === "axes") {
        const x = Number(p.x ?? 40);
        const y = Number(p.y ?? 40);
        const w = Number(p.width ?? 240);
        const h = Number(p.height ?? 180);
        expand(x, y);
        expand(x + w, y + h);
      } else {
        expand(Number(p.x1 ?? 0), Number(p.y1 ?? 0));
        expand(Number(p.x2 ?? 100), Number(p.y2 ?? 0));
      }
    } else if (p.kind === "circle") {
      const cx = Number(p.cx ?? 100);
      const cy = Number(p.cy ?? 100);
      const r = Math.abs(Number(p.r ?? 40));
      expand(cx - r, cy - r);
      expand(cx + r, cy + r);
    } else if (p.kind === "ellipse") {
      const cx = Number(p.cx ?? 100);
      const cy = Number(p.cy ?? 100);
      const rx = Math.abs(Number(p.rx ?? 60));
      const ry = Math.abs(Number(p.ry ?? 40));
      expand(cx - rx, cy - ry);
      expand(cx + rx, cy + ry);
    } else if (p.kind === "rect") {
      const x = Number(p.x ?? 20);
      const y = Number(p.y ?? 20);
      const w = Number(p.width ?? 120);
      const h = Number(p.height ?? 80);
      expand(x, y);
      expand(x + w, y + h);
    } else if ((p.kind === "polygon" || p.kind === "curve") && Array.isArray(p.points)) {
      for (const pt of p.points) {
        if (Array.isArray(pt) && pt.length >= 2) expand(Number(pt[0]), Number(pt[1]));
      }
    } else if (p.kind === "point") {
      expand(Number(p.x ?? 50) - 8, Number(p.y ?? 50) - 8);
      expand(Number(p.x ?? 50) + 28, Number(p.y ?? 50) + 18);
    } else if (p.kind === "text") {
      const x = Number(p.x ?? 20);
      const y = Number(p.y ?? 20);
      const txt = String(p.text || p.label || "");
      expand(x, y);
      expand(x + Math.max(40, txt.length * 14), y + 28);
    }
  }

  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 280, maxY: 200 };
  return { minX, minY, maxX, maxY };
}

export function renderGeometryPreviewSvg(primitives: any[], title = "几何构造"): string {
  const b = computePrimitivesBounds(primitives);
  const pad = 20;
  const vbX = Math.floor(b.minX - pad);
  const vbY = Math.floor(b.minY - pad);
  const vbW = Math.max(120, Math.ceil(b.maxX - b.minX + pad * 2));
  const vbH = Math.max(90, Math.ceil(b.maxY - b.minY + pad * 2));

  const chunks: string[] = [];
  chunks.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="${Math.min(360, vbW)}" height="${Math.min(220, vbH)}">`,
  );
  chunks.push(
    `<defs><marker id="orcaArrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Z" fill="#192534"/></marker></defs>`,
  );

  for (const p of primitives || []) {
    if (!p || typeof p !== "object") continue;
    const stroke = esc(p.color || "#192534");
    const fill = esc(p.fill || "none");
    const sw = Number(p.strokeWidth || 2);
    const dash = p.dashed ? ` stroke-dasharray="6 4"` : "";

    if (p.kind === "segment" || p.kind === "arrow") {
      chunks.push(
        `<line x1="${Number(p.x1 ?? 0)}" y1="${Number(p.y1 ?? 0)}" x2="${Number(p.x2 ?? 100)}" y2="${Number(p.y2 ?? 0)}" stroke="${stroke}" stroke-width="${sw}"${dash}${p.kind === "arrow" ? ' marker-end="url(#orcaArrow)"' : ""}/>`,
      );
    } else if (p.kind === "circle") {
      chunks.push(
        `<circle cx="${Number(p.cx ?? 100)}" cy="${Number(p.cy ?? 100)}" r="${Math.abs(Number(p.r ?? 40))}" stroke="${stroke}" stroke-width="${sw}" fill="${fill}"${dash}/>`,
      );
    } else if (p.kind === "ellipse") {
      chunks.push(
        `<ellipse cx="${Number(p.cx ?? 100)}" cy="${Number(p.cy ?? 100)}" rx="${Math.abs(Number(p.rx ?? 60))}" ry="${Math.abs(Number(p.ry ?? 40))}" stroke="${stroke}" stroke-width="${sw}" fill="${fill}"${dash}/>`,
      );
    } else if (p.kind === "rect") {
      chunks.push(
        `<rect x="${Number(p.x ?? 20)}" y="${Number(p.y ?? 20)}" width="${Number(p.width ?? 120)}" height="${Number(p.height ?? 80)}" rx="4" stroke="${stroke}" stroke-width="${sw}" fill="${fill}"${dash}/>`,
      );
    } else if (p.kind === "polygon" && Array.isArray(p.points) && p.points.length >= 2) {
      const pts = p.points.map((pt: number[]) => `${Number(pt[0])},${Number(pt[1])}`).join(" ");
      chunks.push(
        `<polygon points="${pts}" stroke="${stroke}" stroke-width="${sw}" fill="${fill}"${dash}/>`,
      );
    } else if (p.kind === "curve" && Array.isArray(p.points) && p.points.length >= 2) {
      const pts = p.points.map((pt: number[]) => `${Number(pt[0])},${Number(pt[1])}`).join(" ");
      chunks.push(
        `<polyline points="${pts}" stroke="${stroke}" stroke-width="${sw}" fill="none"${dash}/>`,
      );
    } else if (p.kind === "axes") {
      const x = Number(p.x ?? 20);
      const y = Number(p.y ?? 20);
      const w = Number(p.width ?? 220);
      const h = Number(p.height ?? 160);
      const ox = x + w / 2;
      const oy = y + h / 2;
      chunks.push(
        `<line x1="${x}" y1="${oy}" x2="${x + w}" y2="${oy}" stroke="#44566c" stroke-width="1.8" marker-end="url(#orcaArrow)"/>`,
      );
      chunks.push(
        `<line x1="${ox}" y1="${y + h}" x2="${ox}" y2="${y}" stroke="#44566c" stroke-width="1.8" marker-end="url(#orcaArrow)"/>`,
      );
      chunks.push(`<text x="${ox + 6}" y="${oy + 16}" font-size="13" fill="#44566c">O</text>`);
    } else if (p.kind === "point") {
      const x = Number(p.x ?? 50);
      const y = Number(p.y ?? 50);
      chunks.push(`<circle cx="${x}" cy="${y}" r="4" fill="${esc(p.color || "#2065ce")}"/>`);
      if (p.label || p.text) {
        chunks.push(
          `<text x="${x + 8}" y="${y - 6}" font-size="14" fill="${stroke}">${esc(String(p.label || p.text))}</text>`,
        );
      }
    } else if (p.kind === "text") {
      chunks.push(
        `<text x="${Number(p.x ?? 20)}" y="${Number(p.y ?? 20) + 16}" font-size="${Number(p.fontSize || 16)}" fill="${stroke}">${esc(String(p.text || p.label || ""))}</text>`,
      );
    }
  }
  if (title) {
    chunks.push(`<title>${esc(title)}</title>`);
  }
  chunks.push(`</svg>`);
  return chunks.join("");
}

function makePolylineElement(
  rawPoints: number[][],
  closed: boolean,
  offsetX: number,
  offsetY: number,
  opts: Record<string, any>,
) {
  const pts = closed ? [...rawPoints, rawPoints[0]] : rawPoints;
  const xs = pts.map((p) => Number(p[0]) + offsetX);
  const ys = pts.map((p) => Number(p[1]) + offsetY);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  const el = makeShapeElement("line", minX, minY, maxX, maxY, opts);
  el.points = pts.map((p) => [Number(p[0]) + offsetX - minX, Number(p[1]) + offsetY - minY]);
  return el;
}

export function geometryPrimitivesToElements(
  primitives: any[],
  originX = 80,
  originY = 80,
): any[] {
  const b = computePrimitivesBounds(primitives);
  const dx = originX - b.minX;
  const dy = originY - b.minY;
  const groupId = uid();
  const out: any[] = [];

  for (const p of primitives || []) {
    if (!p || typeof p !== "object") continue;
    const style = {
      strokeColor: p.color || "#192534",
      backgroundColor: p.fill && p.fill !== "none" ? p.fill : "transparent",
      strokeWidth: Number(p.strokeWidth) || 2,
      strokeStyle: p.dashed ? "dashed" : "solid",
    };

    let created: any[] = [];
    if (p.kind === "segment" || p.kind === "arrow") {
      created.push(
        makeShapeElement(
          p.kind === "arrow" ? "arrow" : "line",
          Number(p.x1 ?? 0) + dx,
          Number(p.y1 ?? 0) + dy,
          Number(p.x2 ?? 100) + dx,
          Number(p.y2 ?? 0) + dy,
          style,
        ),
      );
    } else if (p.kind === "circle") {
      const cx = Number(p.cx ?? 100) + dx;
      const cy = Number(p.cy ?? 100) + dy;
      const r = Math.abs(Number(p.r ?? 40));
      created.push(
        makeShapeElement("ellipse", cx - r, cy - r, cx + r, cy + r, style),
      );
    } else if (p.kind === "ellipse") {
      const cx = Number(p.cx ?? 100) + dx;
      const cy = Number(p.cy ?? 100) + dy;
      const rx = Math.abs(Number(p.rx ?? 60));
      const ry = Math.abs(Number(p.ry ?? 40));
      created.push(
        makeShapeElement("ellipse", cx - rx, cy - ry, cx + rx, cy + ry, style),
      );
    } else if (p.kind === "rect") {
      const x = Number(p.x ?? 20) + dx;
      const y = Number(p.y ?? 20) + dy;
      const w = Number(p.width ?? 120);
      const h = Number(p.height ?? 80);
      created.push(makeShapeElement("rectangle", x, y, x + w, y + h, style));
    } else if ((p.kind === "polygon" || p.kind === "curve") && Array.isArray(p.points) && p.points.length >= 2) {
      created.push(
        makePolylineElement(p.points, p.kind === "polygon", dx, dy, style),
      );
    } else if (p.kind === "axes") {
      const x = Number(p.x ?? 20) + dx;
      const y = Number(p.y ?? 20) + dy;
      const w = Number(p.width ?? 220);
      const h = Number(p.height ?? 160);
      const ox = x + w / 2;
      const oy = y + h / 2;
      created.push(makeShapeElement("arrow", x, oy, x + w, oy, { ...style, strokeColor: "#44566c" }));
      created.push(makeShapeElement("arrow", ox, y + h, ox, y, { ...style, strokeColor: "#44566c" }));
      created.push(makeTextElement(ox + 6, oy + 4, "O", { fontSize: 15, strokeColor: "#44566c" }));
    } else if (p.kind === "point") {
      const x = Number(p.x ?? 50) + dx;
      const y = Number(p.y ?? 50) + dy;
      created.push(
        makeShapeElement("ellipse", x - 4, y - 4, x + 4, y + 4, {
          strokeColor: p.color || "#2065ce",
          backgroundColor: p.color || "#2065ce",
          strokeWidth: 1,
        }),
      );
      if (p.label || p.text) {
        created.push(
          makeTextElement(x + 8, y - 16, String(p.label || p.text), {
            fontSize: Number(p.fontSize) || 16,
            strokeColor: p.color || "#192534",
          }),
        );
      }
    } else if (p.kind === "text") {
      created.push(
        makeTextElement(
          Number(p.x ?? 20) + dx,
          Number(p.y ?? 20) + dy,
          String(p.text || p.label || ""),
          {
            fontSize: Number(p.fontSize) || 18,
            strokeColor: p.color || "#192534",
          },
        ),
      );
    }

    for (const el of created) {
      el.groupIds = [groupId];
      out.push(el);
    }
  }
  return out;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("无法读取二进制数据"));
    reader.readAsDataURL(blob);
  });
}

export async function measureImageUrl(
  url: string,
): Promise<{ width: number; height: number }> {
  const im = new Image();
  im.src = url;
  await im.decode();
  return {
    width: im.naturalWidth || 480,
    height: im.naturalHeight || 320,
  };
}

export interface OperationPreview {
  title: string;
  detail: string;
  previewSvg?: string;
}

export function buildOperationPreview(op: CanvasOperation): OperationPreview {
  if (op.tool === "insert_formula") {
    const latex = String(op.args?.latex || "");
    let previewSvg = "";
    try {
      previewSvg = renderFormulaPreviewSvg(latex).svg;
    } catch {}
    return {
      title: `插入公式${op.args?.label ? " · " + op.args.label : ""}`,
      detail: latex,
      ...(previewSvg ? { previewSvg } : {}),
    };
  }
  if (op.tool === "draw_geometry" || op.tool === "insert_geometry") {
    const primitives = Array.isArray(op.args?.primitives) ? op.args.primitives : [];
    return {
      title: `绘制几何图 · ${op.args?.title || "几何构造"}`,
      detail: `共 ${primitives.length} 个几何图元`,
      previewSvg: renderGeometryPreviewSvg(primitives, op.args?.title || "几何构造"),
    };
  }
  if (op.tool === "insert_graph") {
    const expr = String(op.args?.expression || "x^2");
    return {
      title: `函数图像 · ${op.args?.title || expr}`,
      detail: `表达式: ${expr}`,
    };
  }
  if (op.tool === "insert_image") {
    return {
      title: `插入图像 · ${op.args?.title || "AI 图像"}`,
      detail: op.args?.artifactId ? `产物 ${op.args.artifactId}` : op.args?.url || "图片",
    };
  }
  if (op.tool === "insert_interactive") {
    return {
      title: `插入交互实验 · ${op.args?.title || "交互对象"}`,
      detail: op.args?.kind || "html",
    };
  }
  if (op.tool === "create_page") {
    return {
      title: `新建页面 · ${op.args?.title || "AI 新增页"}`,
      detail: `${op.args?.format || "A4"} · ${op.args?.paper || "空白"}${op.args?.landscape ? " 横向" : ""}`,
    };
  }
  if (op.tool === "modify_object") {
    return {
      title: `修改对象 · ${op.args?.targetId}`,
      detail: JSON.stringify(op.args?.patch || {}),
    };
  }
  if (op.tool === "insert_courseware") {
    return {
      title: `插入课件 (${op.args?.kind || "html"}) · ${op.args?.title || "教学课件"}`,
      detail: op.args?.artifactId
        ? `产物 ${op.args.artifactId}`
        : op.args?.url || "内联内容",
    };
  }
  return {
    title: `导出画布 (${op.args?.format || "png"})`,
    detail: op.args?.saveArtifact === false ? "仅生成预览" : "导出并保存为 Orca 产物",
  };
}

export async function guardAndBeginAiBatch(
  ops: CanvasOperation[],
  adapter: CanvasAdapter,
): Promise<{
  ok: boolean;
  idempotentSkip?: boolean;
  code?: "ELEMENT_LOCKED" | "CONFLICT_HUMAN_EDIT";
  error?: string;
  conflict?: ConflictRecord;
  documentId: string;
  pageId: string;
}> {
  const db = getV2Db();
  const pageInfo = adapter.getPageInfo();
  const documentId =
    ops[0]?.documentId ||
    pageInfo.documentId ||
    (adapter.mode === "infinite" ? "infinite-board-main" : pageInfo.id || "a4-doc");
  const pageId = ops[0]?.pageId || pageInfo.id || "default";

  // 1. Check idempotency across all operationIds
  const opIds = (ops || [])
    .map((o) => o?.operationId)
    .filter((id): id is string => typeof id === "string" && id.length >= 4);
  if (opIds.length > 0) {
    let allApplied = true;
    for (const opId of opIds) {
      const existing = await db.get("operations", opId);
      if (!existing) {
        allApplied = false;
        break;
      }
    }
    if (allApplied) {
      return {
        ok: true,
        idempotentSkip: true,
        documentId,
        pageId,
      };
    }
  }

  // 2. Verify locked elements & expectedElementVersions (AI vs human conflict)
  const elements = adapter.getElements() || [];
  const byId = new Map(elements.map((e: any) => [e.id, e]));
  for (const op of ops || []) {
    const targetId = op?.args?.targetId;
    if (targetId) {
      const cur = byId.get(targetId);
      if (cur?.locked) {
        return {
          ok: false,
          code: "ELEMENT_LOCKED",
          error: `对象 ${targetId} 已锁定，禁止 AI 覆盖`,
          documentId,
          pageId,
        };
      }
    }
    const verMap = op?.expectedElementVersions || {};
    for (const [eid, expectedVer] of Object.entries(verMap)) {
      const cur = byId.get(eid);
      const curVer = cur ? Number(cur.version || 1) : -1;
      if (cur && curVer > expectedVer) {
        const conflict: ConflictRecord = {
          id: genId("cfl"),
          documentId,
          pageId,
          elementId: eid,
          scenario: "F",
          status: "open",
          description: `教师已在本地更新对象 ${eid} (v${curVer} > AI 基准 v${expectedVer})，已拦截 AI 覆盖`,
          localVersion: cur,
          remoteVersion: op,
          baseVersion: { expectedVer },
          createdAt: Date.now(),
        };
        await db.put("conflicts", conflict);
        const openConflicts = (await db.getAll<ConflictRecord>("conflicts")).filter(
          (c) => c.status === "open",
        );
        setSaveSyncStatus("conflict", { conflictCount: openConflicts.length });
        return {
          ok: false,
          code: "CONFLICT_HUMAN_EDIT",
          error: conflict.description,
          conflict,
          documentId,
          pageId,
        };
      }
    }
  }

  // 3. Create pre-AI snapshot revision
  await createRevision(db, {
    documentId,
    trigger: "pre-ai",
    actor: "ai",
    summary: `AI 批量操作 (${ops.length} 项) 执行前`,
    snapshot: {
      documentId,
      pageId,
      mode: adapter.mode,
      elements,
    },
  });

  return { ok: true, documentId, pageId };
}

export async function recordAiBatchApplied(
  ops: CanvasOperation[],
  adapter: CanvasAdapter,
  ctxMeta: { documentId: string; pageId: string; summary: string },
): Promise<void> {
  const db = getV2Db();
  const now = Date.now();
  const baseRev = adapter.getDocumentRevision ? adapter.getDocumentRevision() : 1;

  for (const op of ops || []) {
    const opId = op?.operationId || genId("aiop");
    await db.put("operations", {
      schemaVersion: 2,
      operationId: opId,
      taskId: op?.taskId,
      documentId: ctxMeta.documentId,
      pageId: ctxMeta.pageId,
      baseRevision: baseRev,
      action: op?.tool || "batch",
      payload: op?.args || {},
      source: "ai",
      createdAt: now,
      appliedAt: now,
    });
  }

  await createRevision(db, {
    documentId: ctxMeta.documentId,
    trigger: "post-ai",
    actor: "ai",
    summary: `AI 操作完成：${ctxMeta.summary}`,
    snapshot: {
      documentId: ctxMeta.documentId,
      pageId: ctxMeta.pageId,
      mode: adapter.mode,
      elements: adapter.getElements(),
    },
  });
  patchStatusMeta({ state: "saved_local" });
}
