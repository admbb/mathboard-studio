export interface CanvasFormulaInfo {
  id: string;
  latex: string;
  x: number;
  y: number;
}

export interface CanvasTextInfo {
  id: string;
  text: string;
  x: number;
  y: number;
}

export interface CanvasSelectionItem {
  id: string;
  kind: string;
  x: number;
  y: number;
  width: number;
  height: number;
  latex?: string;
  text?: string;
  objectType?: string;
  title?: string;
}

export interface CanvasContextSnapshot {
  mode: "infinite" | "a4";
  page: {
    id: string;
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
  interactiveObjects: Array<{ id: string; objectType: string; title: string }>;
  totalElements: number;
  screenshot?: string;
}

export interface AppliedBatchRollback {
  description: string;
  restore: () => Promise<void> | void;
}

export interface CanvasOperation {
  tool:
    | "insert_formula"
    | "draw_geometry"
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
  captureScreenshot: () => Promise<string | null>;
  applyOperations: (
    ops: CanvasOperation[],
    fetchArtifactBlob: (id: string) => Promise<{ blob: Blob; contentType: string }>,
    uploadExportResult: (payload: Record<string, unknown>) => Promise<any>,
  ) => Promise<AppliedBatchRollback>;
}

function summarizeElementKind(el: any): string {
  if (el?.customData?.excalimath_latex) return "formula";
  if (el?.customData?.excalimath_type === "graph") return "graph";
  if (el?.customData?.geogebra) return "geogebra";
  if (el?.customData?.mathObject) return "mathObject:" + el.customData.mathObject.type;
  return String(el?.type || "unknown");
}

export async function captureCanvasContext(
  adapter: CanvasAdapter,
  { includeScreenshot = false }: { includeScreenshot?: boolean } = {},
): Promise<CanvasContextSnapshot> {
  const elements = (adapter.getElements() || []).filter((e) => !e?.isDeleted);
  const selSet = new Set(adapter.getSelectedIds() || []);

  const formulas: CanvasFormulaInfo[] = [];
  const texts: CanvasTextInfo[] = [];
  const shapes: CanvasContextSnapshot["shapes"] = [];
  const images: CanvasContextSnapshot["images"] = [];
  const interactiveObjects: CanvasContextSnapshot["interactiveObjects"] = [];
  const selection: CanvasSelectionItem[] = [];
  let inkCount = 0;

  for (const el of elements) {
    if (el.customData?.nbPage) continue;
    const kind = summarizeElementKind(el);
    if (selSet.has(el.id)) {
      selection.push({
        id: String(el.id),
        kind,
        x: Math.round(el.x || 0),
        y: Math.round(el.y || 0),
        width: Math.round(el.width || 0),
        height: Math.round(el.height || 0),
        ...(el.customData?.excalimath_latex
          ? { latex: String(el.customData.excalimath_latex) }
          : {}),
        ...(el.type === "text" && el.text ? { text: String(el.text) } : {}),
        ...(el.customData?.mathObject
          ? {
              objectType: el.customData.mathObject.type,
              title: el.customData.mathObject.title,
            }
          : {}),
      });
    }

    if (el.type === "freedraw") {
      inkCount += 1;
    } else if (el.customData?.excalimath_latex) {
      formulas.push({
        id: String(el.id),
        latex: String(el.customData.excalimath_latex),
        x: Math.round(el.x || 0),
        y: Math.round(el.y || 0),
      });
    } else if (el.type === "text") {
      texts.push({
        id: String(el.id),
        text: String(el.text || "").slice(0, 300),
        x: Math.round(el.x || 0),
        y: Math.round(el.y || 0),
      });
    } else if (el.customData?.mathObject) {
      interactiveObjects.push({
        id: String(el.id),
        objectType: String(el.customData.mathObject.type || "web"),
        title: String(el.customData.mathObject.title || ""),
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
    page: adapter.getPageInfo(),
    selection,
    formulas: formulas.slice(0, 40),
    texts: texts.slice(0, 40),
    inkCount,
    shapes: shapes.slice(0, 60),
    images: images.slice(0, 40),
    interactiveObjects: interactiveObjects.slice(0, 30),
    totalElements: elements.length,
    ...(screenshot ? { screenshot } : {}),
  };
}
