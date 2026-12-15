export interface CanvasFormulaInfo {
  id: string;
  latex: string;
  x: number;
  y: number;
  version?: number;
}

export interface CanvasTextInfo {
  id: string;
  text: string;
  x: number;
  y: number;
  version?: number;
}

export interface CanvasSelectionItem {
  id: string;
  kind: string;
  x: number;
  y: number;
  width: number;
  height: number;
  version?: number;
  latex?: string;
  text?: string;
  objectType?: string;
  title?: string;
}

export interface CanvasContextSnapshot {
  mode: "infinite" | "a4";
  scope: "selection" | "page";
  documentId: string;
  baseRevision: number;
  elementVersions: Record<string, number>;
  page: {
    id: string;
    documentId?: string;
    title: string;
    paper?: string;
    pageNumber?: number;
    totalPages?: number;
    width?: number;
    height?: number;
  };
  selection: CanvasSelectionItem[];
  formulas: CanvasFormulaInfo[];
  texts: CanvasTextInfo[];
  inkCount: number;
  shapes: Array<{ id: string; type: string; x: number; y: number; width: number; height: number }>;
  images: Array<{ id: string; x: number; y: number; width: number; height: number; name?: string }>;
  interactiveObjects: Array<{
    id: string;
    objectType: string;
    title: string;
    config?: any;
  }>;
  totalElements: number;
  screenshot?: string;
}

export interface AppliedBatchRollback {
  description: string;
  restore: () => Promise<void> | void;
}

export interface CanvasOperation {
  operationId?: string;
  taskId?: string;
  documentId?: string;
  pageId?: string;
  baseRevision?: number;
  expectedElementVersions?: Record<string, number>;
  tool:
    | "insert_formula"
    | "draw_geometry"
    | "insert_geometry"
    | "insert_graph"
    | "insert_image"
    | "insert_interactive"
    | "create_page"
    | "modify_object"
    | "insert_courseware"
    | "export_canvas";
  args: Record<string, any>;
}

export interface CanvasAdapter {
  mode: "infinite" | "a4";
  isStudentIsolated: () => boolean;
  getRoomMode: () => string;
  getPageInfo: () => CanvasContextSnapshot["page"];
  getElements: () => any[];
  getSelectedIds: () => string[];
  getDocumentRevision?: () => number;
  captureScreenshot: () => Promise<string | null>;
  applyOperations: (
    ops: CanvasOperation[],
    fetchArtifactBlob: (id: string) => Promise<{ blob: Blob; contentType: string }>,
    uploadExportResult: (payload: Record<string, unknown>) => Promise<any>,
  ) => Promise<AppliedBatchRollback>;
}

function summarizeElementKind(el: any): string {
  if (el?.customData?.mathObjectV2?.latex || el?.customData?.excalimath_latex) return "formula";
  if (el?.customData?.excalimath_type === "graph") return "graph";
  if (el?.customData?.geogebra) return "geogebra";
  if (el?.customData?.mathObject) return "mathObject:" + el.customData.mathObject.type;
  return String(el?.type || "unknown");
}

export async function captureCanvasContext(
  adapter: CanvasAdapter,
  {
    includeScreenshot = false,
    scope = "selection",
    excludedIds = [],
  }: {
    includeScreenshot?: boolean;
    scope?: "selection" | "page";
    excludedIds?: string[];
  } = {},
): Promise<CanvasContextSnapshot> {
  const pageInfo = adapter.getPageInfo();
  const excludedSet = new Set(excludedIds || []);
  const allElements = (adapter.getElements() || []).filter(
    (e) => !e?.isDeleted && !e?.customData?.nbPage && !excludedSet.has(e.id),
  );
  const selSet = new Set(adapter.getSelectedIds() || []);
  const useSelectionOnly = scope === "selection" && selSet.size > 0;
  const scopedElements = useSelectionOnly
    ? allElements.filter((e) => selSet.has(e.id))
    : allElements;

  const formulas: CanvasFormulaInfo[] = [];
  const texts: CanvasTextInfo[] = [];
  const shapes: CanvasContextSnapshot["shapes"] = [];
  const images: CanvasContextSnapshot["images"] = [];
  const interactiveObjects: CanvasContextSnapshot["interactiveObjects"] = [];
  const selection: CanvasSelectionItem[] = [];
  const elementVersions: Record<string, number> = {};
  let inkCount = 0;

  for (const el of allElements) {
    elementVersions[String(el.id)] = Math.max(1, Number(el.version || 1));
    if (selSet.has(el.id)) {
      const latex =
        el.customData?.mathObjectV2?.latex || el.customData?.excalimath_latex;
      selection.push({
        id: String(el.id),
        kind: summarizeElementKind(el),
        x: Math.round(el.x || 0),
        y: Math.round(el.y || 0),
        width: Math.round(el.width || 0),
        height: Math.round(el.height || 0),
        version: Number(el.version || 1),
        ...(latex ? { latex: String(latex) } : {}),
        ...(el.type === "text" && el.text ? { text: String(el.text) } : {}),
        ...(el.customData?.mathObject
          ? {
              objectType: el.customData.mathObject.type,
              title: el.customData.mathObject.title,
            }
          : {}),
      });
    }
  }

  for (const el of scopedElements) {
    const latex =
      el.customData?.mathObjectV2?.latex || el.customData?.excalimath_latex;
    if (el.type === "freedraw") {
      inkCount += 1;
    } else if (latex) {
      formulas.push({
        id: String(el.id),
        latex: String(latex),
        x: Math.round(el.x || 0),
        y: Math.round(el.y || 0),
        version: Number(el.version || 1),
      });
    } else if (el.type === "text") {
      texts.push({
        id: String(el.id),
        text: String(el.text || "").slice(0, 300),
        x: Math.round(el.x || 0),
        y: Math.round(el.y || 0),
        version: Number(el.version || 1),
      });
    } else if (el.customData?.mathObject || el.customData?.geogebra) {
      interactiveObjects.push({
        id: String(el.id),
        objectType: String(
          el.customData?.mathObject?.type || (el.customData?.geogebra ? "geogebra" : "web"),
        ),
        title: String(el.customData?.mathObject?.title || "交互对象"),
        ...(el.customData?.mathObject?.video
          ? { config: { video: el.customData.mathObject.video } }
          : el.customData?.geogebra
            ? { config: { geogebra: true } }
            : {}),
      });
    } else if (el.type === "image") {
      images.push({
        id: String(el.id),
        x: Math.round(el.x || 0),
        y: Math.round(el.y || 0),
        width: Math.round(el.width || 0),
        height: Math.round(el.height || 0),
        name: el.customData?.sourceName || el.customData?.excalimath_lib || undefined,
      });
    } else {
      shapes.push({
        id: String(el.id),
        type: String(el.type || "shape"),
        x: Math.round(el.x || 0),
        y: Math.round(el.y || 0),
        width: Math.round(el.width || 0),
        height: Math.round(el.height || 0),
      });
    }
  }

  let screenshot: string | undefined;
  if (includeScreenshot) {
    try {
      const dataUrl = await adapter.captureScreenshot();
      if (dataUrl) screenshot = dataUrl;
    } catch {}
  }

  return {
    mode: adapter.mode,
    scope: useSelectionOnly ? "selection" : scope,
    documentId:
      pageInfo.documentId ||
      (adapter.mode === "infinite" ? "infinite-board-main" : pageInfo.id || "a4-doc"),
    baseRevision: adapter.getDocumentRevision ? adapter.getDocumentRevision() : 1,
    elementVersions,
    page: pageInfo,
    selection,
    formulas,
    texts,
    inkCount,
    shapes,
    images,
    interactiveObjects,
    totalElements: allElements.length,
    ...(screenshot ? { screenshot } : {}),
  };
}
