import { normalize } from "../../normalize.cjs";
import { formula as mathjaxRender } from "../../a4/formula";
import katex from "katex";
import {
  MathObjectStyle,
  MathObjectV2,
  MathRenderEngine,
  MathRenderMode,
  genId,
  validateMathObjectV2,
} from "../../core/schemas";

export interface LatexCheckResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface RenderedFormula {
  svg: string;
  width: number;
  height: number;
  previewHtml: string;
  engine: MathRenderEngine;
}

export interface FormulaFavoriteItem {
  id: string;
  label: string;
  category: string;
  latex: string;
  createdAt: number;
  updatedAt: number;
}

export interface RecognitionRequest {
  imageDataUrl?: string;
  inkStrokes?: any[];
  context?: string;
}

export interface RecognitionResponse {
  ok: boolean;
  latex: string;
  confidence?: number;
  provider: string;
  requiresConfirmation: boolean;
  error?: string;
}

export interface FormulaRecognitionProvider {
  id: string;
  name: string;
  recognize(req: RecognitionRequest): Promise<RecognitionResponse>;
}

export interface ComputeRequest {
  latex: string;
  op?: "simplify" | "solve" | "factor" | "expand" | "diff" | "integrate" | "verify";
  varName?: string;
}

export interface ComputeResponse {
  ok: boolean;
  resultLatex?: string;
  resultText?: string;
  steps?: string[];
  notice: string;
  provider: string;
  error?: string;
}

export interface MathComputeProvider {
  id: string;
  name: string;
  compute(req: ComputeRequest): Promise<ComputeResponse>;
}

const UNSUPPORTED_PATTERNS: Array<[RegExp, string]> = [
  [/\\tikz|\\begin\{tikzpicture\}/, "检测到 TikZ 绘图命令，公式引擎仅支持数学排版，不执行 TikZ 绘图；已原样保留源码"],
  [/\\usepackage\b|\\documentclass\b/, "检测到文档级导言命令（\\usepackage / \\documentclass），已忽略导言指令并保留源码"],
  [/\\newcommand\b|\\renewcommand\b|\\def\b/, "检测到自定义宏定义，跨端或公式库预览时可能无法展开；已原样保留源码"],
  [/\\includegraphics\b/, "检测到图片插入命令（\\includegraphics），不支持在公式节点中内嵌外部图片"],
  [/\\label\b|\\ref\b|\\eqref\b/, "检测到交叉引用命令（\\label / \\ref），独立画布对象间不支持自动编号联动"],
  [/\\href\b|\\url\b/, "检测到超链接命令，公式 SVG 导出中不会保留交互跳转链接"],
];

export function checkLatexCompatibility(latex: string): LatexCheckResult {
  const src = String(latex ?? "");
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!src.trim()) {
    errors.push("公式内容不能为空");
    return { valid: false, errors, warnings };
  }
  if (src.length > 20000) {
    errors.push("公式长度超过 20000 字符上限");
  }

  for (const [pattern, msg] of UNSUPPORTED_PATTERNS) {
    if (pattern.test(src)) warnings.push(msg);
  }

  // Check brace and environment balance without altering user raw LaTeX
  let braceDepth = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "\\" && i + 1 < src.length) {
      i++;
      continue;
    }
    if (ch === "{") braceDepth++;
    else if (ch === "}") {
      braceDepth--;
      if (braceDepth < 0) {
        errors.push("存在多余的右大括号 '}'");
        break;
      }
    }
  }
  if (braceDepth > 0) {
    errors.push(`缺少 ${braceDepth} 个闭合右大括号 '}'`);
  }

  const beginMatches = [...src.matchAll(/\\begin\{([A-Za-z0-9*]+)\}/g)].map(
    (m) => m[1],
  );
  const endMatches = [...src.matchAll(/\\end\{([A-Za-z0-9*]+)\}/g)].map(
    (m) => m[1],
  );
  if (beginMatches.length !== endMatches.length) {
    errors.push("\\begin{...} 与 \\end{...} 环境数量不匹配");
  }

  const hasMultilineMarkers =
    /\\begin\{(aligned|align\*?|cases|gather\*?|matrix|pmatrix|bmatrix|vmatrix|array)\}/.test(
      src,
    );
  if (!hasMultilineMarkers && /\\\\/.test(src)) {
    warnings.push("检测到换行符 '\\\\'，建议使用多行推导模式自动包裹 aligned 环境");
  }

  // Validate against MathJax renderer directly so preview & insert agree
  if (!errors.length) {
    try {
      mathjaxRender(src);
    } catch (e: any) {
      try {
        katex.renderToString(src, { displayMode: true, throwOnError: true, trust: false });
        warnings.push("该公式含 MathJax 扩展语法差异，建议检查预览排版效果");
      } catch {
        errors.push(e?.message || "LaTeX 语法无法解析，请检查命令拼写或括号匹配");
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function normalizeMathLatex(latex: string, normalizeUnits = true): string {
  try {
    return normalize(String(latex || ""), normalizeUnits);
  } catch {
    return String(latex || "");
  }
}

export function detectRenderMode(latex: string): MathRenderMode {
  if (/\\begin\{(?:aligned|align\*?|gather\*?)\}/.test(latex) || /\\\\/.test(latex)) {
    return "multiline";
  }
  return "display";
}

function escapeXmlAttr(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function applySvgStyle(
  svg: string,
  width: number,
  height: number,
  style?: MathObjectStyle,
): { svg: string; width: number; height: number } {
  const fontSize = Math.max(12, Math.min(64, Number(style?.fontSize || 20)));
  const scale = fontSize / 20;
  const color = style?.color || "#172637";
  const padding = Math.max(0, Math.min(32, Number(style?.padding || 0)));
  const bg = style?.background && style.background !== "transparent" ? style.background : "";

  const scaledW = Number((width * scale).toFixed(2));
  const scaledH = Number((height * scale).toFixed(2));
  const totalW = Number((scaledW + padding * 2).toFixed(2));
  const totalH = Number((scaledH + padding * 2).toFixed(2));

  let styled = svg
    .replace(/width="[^"]+"/, `width="${scaledW}"`)
    .replace(/height="[^"]+"/, `height="${scaledH}"`)
    .replace(/color="[^"]+"/, `color="${escapeXmlAttr(color)}"`);

  if (bg || padding > 0) {
    const outer = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">` +
      (bg ? `<rect x="0" y="0" width="${totalW}" height="${totalH}" rx="8" fill="${escapeXmlAttr(bg)}" />` : "") +
      `<g transform="translate(${padding} ${padding})">${styled}</g></svg>`;
    return { svg: outer, width: totalW, height: totalH };
  }
  return { svg: styled, width: totalW, height: totalH };
}

export function renderFormulaSvg(
  latex: string,
  style?: MathObjectStyle,
  preferredEngine: MathRenderEngine = "mathjax",
): RenderedFormula {
  const src = String(latex || "").trim();
  const base = mathjaxRender(src);
  const finalSvg = applySvgStyle(base.svg, base.width, base.height, style);
  let previewHtml = "";
  try {
    previewHtml = katex.renderToString(src, {
      displayMode: true,
      throwOnError: false,
      trust: false,
    });
  } catch {
    previewHtml = finalSvg.svg;
  }
  return {
    svg: finalSvg.svg,
    width: finalSvg.width,
    height: finalSvg.height,
    previewHtml: preferredEngine === "mathjax" && /<svg/.test(finalSvg.svg) && !previewHtml ? finalSvg.svg : previewHtml,
    engine: preferredEngine,
  };
}

export function renderFormulaPreviewHtml(latex: string): string {
  const src = String(latex || "").trim();
  if (!src) return "";
  try {
    return katex.renderToString(src, {
      displayMode: true,
      throwOnError: false,
      trust: false,
    });
  } catch {
    try {
      return mathjaxRender(src).svg;
    } catch {
      return "";
    }
  }
}

export function createMathObject(
  latex: string,
  opts: {
    id?: string;
    renderMode?: MathRenderMode;
    renderEngine?: MathRenderEngine;
    style?: MathObjectStyle;
    previewAssetId?: string;
    revision?: number;
    multilineRows?: string[];
    source?: "user" | "ocr" | "ai" | "import";
    normalizeUnits?: boolean;
  } = {},
): MathObjectV2 {
  const now = Date.now();
  const compat = checkLatexCompatibility(latex);
  const normalizedLatex = normalizeMathLatex(latex, opts.normalizeUnits ?? true);
  const obj: MathObjectV2 = {
    id: opts.id || genId("math"),
    schemaVersion: 2,
    type: "math-formula",
    latex,
    normalizedLatex,
    renderMode: opts.renderMode || detectRenderMode(latex),
    renderEngine: opts.renderEngine || "mathjax",
    ...(opts.style ? { style: opts.style } : {}),
    ...(opts.previewAssetId ? { previewAssetId: opts.previewAssetId } : {}),
    revision: Math.max(1, Number(opts.revision || 1)),
    createdAt: now,
    updatedAt: now,
    ...(opts.multilineRows?.length ? { multilineRows: opts.multilineRows } : {}),
    ...(compat.warnings.length ? { warnings: compat.warnings } : {}),
    ...(opts.source ? { source: opts.source } : { source: "user" }),
  };
  return obj;
}

export function readMathObjectFromCustomData(
  customData: Record<string, any> | undefined,
): MathObjectV2 | null {
  if (!customData || typeof customData !== "object") return null;
  if (customData.mathObjectV2) {
    const check = validateMathObjectV2(customData.mathObjectV2);
    if (check.ok && check.data) return check.data;
  }
  const legacyLatex = customData.excalimath_latex;
  if (typeof legacyLatex === "string" && legacyLatex.trim()) {
    return createMathObject(legacyLatex, {
      source: "import",
    });
  }
  return null;
}

export function writeMathObjectToCustomData(
  obj: MathObjectV2,
  existing?: Record<string, any>,
): Record<string, any> {
  return {
    ...(existing || {}),
    excalimath_type: "equation",
    excalimath_source: existing?.excalimath_source || "equation-panel",
    excalimath_latex: obj.latex,
    mathObjectV2: obj,
  };
}

// ── Providers ──

export class LocalOcrRecognitionProvider implements FormulaRecognitionProvider {
  id = "local-ocr";
  name = "本地手写公式识别 (UniMERNet)";

  async recognize(req: RecognitionRequest): Promise<RecognitionResponse> {
    if (!req.imageDataUrl) {
      return {
        ok: false,
        latex: "",
        provider: this.id,
        requiresConfirmation: true,
        error: "缺少手写区域图像数据",
      };
    }
    const resp = await fetch("/api/ocr/recognize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: req.imageDataUrl }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.latex) {
      return {
        ok: false,
        latex: "",
        provider: this.id,
        requiresConfirmation: true,
        error: data?.error || `识别失败 (${resp.status})`,
      };
    }
    return {
      ok: true,
      latex: String(data.latex).trim(),
      confidence: typeof data.confidence === "number" ? data.confidence : undefined,
      provider: this.id,
      requiresConfirmation: true,
    };
  }
}

export class SymPyComputeProvider implements MathComputeProvider {
  id = "sympy-local";
  name = "SymPy 符号计算引擎";

  async compute(req: ComputeRequest): Promise<ComputeResponse> {
    const op = req.op || (/=/.test(req.latex) ? "solve" : "simplify");
    const endpoint =
      op === "solve"
        ? "/api/calc/solve"
        : op === "diff" || op === "integrate"
          ? "/api/calc/calculus"
          : "/api/calc/eval";
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        expr: req.latex,
        op,
        var: req.varName || "x",
      }),
    });
    const data = await resp.json().catch(() => ({}));
    const notice =
      "提示：符号计算默认在复数/实数一般情形下求解，请结合题目条件核对定义域、分母非零与增根。";
    if (!resp.ok || data?.ok === false) {
      return {
        ok: false,
        provider: this.id,
        notice,
        error: data?.error || `SymPy 服务暂不可用 (${resp.status})`,
      };
    }
    return {
      ok: true,
      resultLatex: data?.latex || data?.result_latex || data?.result || "",
      resultText: String(data?.text || data?.result || ""),
      steps: Array.isArray(data?.steps) ? data.steps : undefined,
      notice,
      provider: this.id,
    };
  }
}

// ── Formula Favorites & Recents Store ──

const FAV_KEY = "mb_v2_formula_favorites";
const RECENTS_KEY = "mb_v2_formula_recents";

export const DEFAULT_FAVORITES: FormulaFavoriteItem[] = [
  {
    id: "fav_quad",
    label: "一元二次方程求根公式",
    category: "代数",
    latex: "x_{1,2} = \\dfrac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}",
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  },
  {
    id: "fav_sin_cos",
    label: "同角三角函数关系",
    category: "三角",
    latex: "\\sin^2\\alpha + \\cos^2\\alpha = 1",
    createdAt: 1700000000001,
    updatedAt: 1700000000001,
  },
  {
    id: "fav_mean_ineq",
    label: "均值不等式",
    category: "不等式",
    latex: "\\dfrac{a+b}{2} \\geq \\sqrt{ab} \\quad (a,b>0)",
    createdAt: 1700000000002,
    updatedAt: 1700000000002,
  },
];

let memoryFavs: FormulaFavoriteItem[] | null = null;
let memoryRecents: string[] = [];

function readStorage<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, val: any): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota error
  }
}

export function listFavorites(): FormulaFavoriteItem[] {
  if (memoryFavs) return [...memoryFavs];
  const stored = readStorage<FormulaFavoriteItem[] | null>(FAV_KEY, null);
  const items = Array.isArray(stored) ? stored : DEFAULT_FAVORITES.slice();
  if (!stored) writeStorage(FAV_KEY, items);
  memoryFavs = items;
  return [...items];
}

function saveFavorites(items: FormulaFavoriteItem[]): FormulaFavoriteItem[] {
  memoryFavs = [...items];
  writeStorage(FAV_KEY, memoryFavs);
  return [...memoryFavs];
}

export function addFavorite(input: {
  label: string;
  category?: string;
  latex: string;
}): FormulaFavoriteItem {
  const now = Date.now();
  const item: FormulaFavoriteItem = {
    id: genId("fav"),
    label: String(input.label || "").trim() || "常用公式",
    category: String(input.category || "自定义").trim() || "自定义",
    latex: String(input.latex || "").trim(),
    createdAt: now,
    updatedAt: now,
  };
  if (!item.latex) throw new Error("收藏公式 LaTeX 不能为空");
  const cur = listFavorites();
  cur.unshift(item);
  saveFavorites(cur);
  return item;
}

export function updateFavorite(
  id: string,
  patch: Partial<Pick<FormulaFavoriteItem, "label" | "category" | "latex">>,
): FormulaFavoriteItem | null {
  const cur = listFavorites();
  const idx = cur.findIndex((f) => f.id === id);
  if (idx < 0) return null;
  cur[idx] = {
    ...cur[idx],
    ...(patch.label !== undefined ? { label: patch.label.trim() } : {}),
    ...(patch.category !== undefined ? { category: patch.category.trim() } : {}),
    ...(patch.latex !== undefined ? { latex: patch.latex.trim() } : {}),
    updatedAt: Date.now(),
  };
  saveFavorites(cur);
  return cur[idx];
}

export function deleteFavorite(id: string): boolean {
  const cur = listFavorites();
  const next = cur.filter((f) => f.id !== id);
  if (next.length === cur.length) return false;
  saveFavorites(next);
  return true;
}

export function searchFavorites(
  query = "",
  category = "",
): FormulaFavoriteItem[] {
  const q = query.trim().toLowerCase();
  const cat = category.trim();
  return listFavorites().filter((f) => {
    if (cat && f.category !== cat) return false;
    if (!q) return true;
    return (
      f.label.toLowerCase().includes(q) ||
      f.latex.toLowerCase().includes(q) ||
      f.category.toLowerCase().includes(q)
    );
  });
}

export function exportFavoritesJson(): string {
  return JSON.stringify(
    {
      format: "mathboard-formula-favorites",
      schemaVersion: 2,
      exportedAt: Date.now(),
      items: listFavorites(),
    },
    null,
    2,
  );
}

export function importFavoritesJson(
  jsonText: string,
  mode: "merge" | "replace" = "merge",
): { imported: number; total: number } {
  const parsed = JSON.parse(jsonText);
  const rawItems = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.items)
      ? parsed.items
      : null;
  if (!rawItems) throw new Error("无效的收藏公式库 JSON 格式");
  const clean: FormulaFavoriteItem[] = [];
  const now = Date.now();
  for (const r of rawItems) {
    if (!r || typeof r.latex !== "string" || !r.latex.trim()) continue;
    clean.push({
      id: typeof r.id === "string" && r.id ? r.id : genId("fav"),
      label: typeof r.label === "string" && r.label.trim() ? r.label.trim() : "导入公式",
      category: typeof r.category === "string" && r.category.trim() ? r.category.trim() : "导入",
      latex: r.latex.trim(),
      createdAt: Number(r.createdAt) || now,
      updatedAt: now,
    });
  }
  const base = mode === "replace" ? [] : listFavorites();
  const seenLatex = new Set(base.map((b) => b.latex));
  let added = 0;
  for (const c of clean) {
    if (!seenLatex.has(c.latex)) {
      base.push(c);
      seenLatex.add(c.latex);
      added++;
    }
  }
  saveFavorites(base);
  return { imported: added, total: base.length };
}

export function listRecentFormulas(): string[] {
  if (typeof localStorage === "undefined") return [...memoryRecents];
  return readStorage<string[]>(RECENTS_KEY, memoryRecents);
}

export function recordRecentFormula(latex: string): string[] {
  const clean = String(latex || "").trim();
  if (!clean) return listRecentFormulas();
  const cur = listRecentFormulas();
  const next = [clean, ...cur.filter((x) => x !== clean)].slice(0, 15);
  memoryRecents = next;
  writeStorage(RECENTS_KEY, next);
  return next;
}
