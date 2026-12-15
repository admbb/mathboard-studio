import { createFileEntry, createImageElement } from "../../src/core/elementFactory";
import { genId } from "../../core/schemas";
import {
  readMathObjectFromCustomData,
  renderFormulaSvg,
  writeMathObjectToCustomData,
  createMathObject,
} from "./service";

export interface CompatibilityReport {
  format: "excalidraw";
  version: 2;
  exportedAt: number;
  totalElements: number;
  formulaCount: number;
  interactiveDegradedCount: number;
  videoDegradedCount: number;
  unsupportedNotes: string[];
  warnings: string[];
}

export interface ExcalidrawExportInput {
  title?: string;
  elements?: any[];
  files?: Record<string, any>;
  pages?: Array<{
    id?: string;
    width?: number;
    height?: number;
    items?: any[];
  }>;
  appState?: Record<string, any>;
}

const SECRET_KEYS_RE = /token|secret|password|auth|credential|apiKey/i;

function sanitizeCustomData(raw: any): any {
  if (!raw || typeof raw !== "object") return raw;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (SECRET_KEYS_RE.test(k)) continue;
    out[k] = v;
  }
  return out;
}

function buildDegradedObjectPosterSvg(title: string, kindLabel: string, refUrl?: string): string {
  const esc = (s: string) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const safeTitle = esc(title.slice(0, 48));
  const safeKind = esc(kindLabel);
  const safeUrl = esc((refUrl || "").slice(0, 72));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="220" viewBox="0 0 520 220">
  <rect x="2" y="2" width="516" height="216" rx="14" fill="#f7faff" stroke="#2f6fe4" stroke-width="2"/>
  <rect x="18" y="18" width="110" height="26" rx="13" fill="#e4efff"/>
  <text x="73" y="35" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="600" fill="#1854bd">${safeKind}</text>
  <text x="20" y="78" font-family="sans-serif" font-size="18" font-weight="700" fill="#182638">${safeTitle}</text>
  <text x="20" y="112" font-family="sans-serif" font-size="12" fill="#52647d">官方 Excalidraw 兼容降级卡片（重新导入 MathBoard 可恢复交互能力）</text>
  ${safeUrl ? `<text x="20" y="156" font-family="monospace" font-size="11" fill="#2f6fe4">${safeUrl}</text>` : ""}
</svg>`;
}

export function exportOfficialExcalidraw(
  input: ExcalidrawExportInput,
): {
  json: string;
  scene: any;
  filename: string;
  report: CompatibilityReport;
} {
  const outElements: any[] = [];
  const outFiles: Record<string, any> = {};
  const srcFiles = input.files || {};

  let formulaCount = 0;
  let interactiveDegradedCount = 0;
  let videoDegradedCount = 0;
  const unsupportedNotes: string[] = [];
  const warnings: string[] = [];

  const pushElement = (rawEl: any, offsetX = 0, offsetY = 0) => {
    if (!rawEl || rawEl.isDeleted) return;
    const el: any = {
      ...rawEl,
      x: Number(rawEl.x || 0) + offsetX,
      y: Number(rawEl.y || 0) + offsetY,
      customData: sanitizeCustomData(rawEl.customData),
    };

    const { url: inlineDataUrl, ...cleanEl } = el;
    const mathObj = readMathObjectFromCustomData(cleanEl.customData);

    // 1. Equation / MathObject v2 -> pure vector MathJax SVG file + customData round-trip
    if (mathObj) {
      formulaCount++;
      try {
        const rendered = renderFormulaSvg(mathObj.latex, mathObj.style, "mathjax");
        const fid = cleanEl.fileId || genId("file_eq");
        const fe = createFileEntry(fid, rendered.svg);
        outFiles[fid] = fe;
        cleanEl.type = "image";
        cleanEl.fileId = fid;
        cleanEl.customData = writeMathObjectToCustomData(mathObj, cleanEl.customData);
      } catch (e: any) {
        warnings.push(`公式 "${mathObj.latex.slice(0, 24)}" 矢量渲染降级: ${e?.message || "未知错误"}`);
      }
      outElements.push(cleanEl);
      return;
    }

    // 2. Interactive / Video MathObject -> poster SVG + source link degradation
    const mo = cleanEl.customData?.mathObject;
    if (mo && typeof mo === "object") {
      const isVideo = mo.type === "video" || !!cleanEl.customData?.videoFrame;
      if (isVideo) videoDegradedCount++;
      else interactiveDegradedCount++;

      const refUrl =
        mo.video?.canonicalUrl ||
        cleanEl.customData?.videoFrame?.canonicalUrl ||
        (typeof mo.url === "string" && /^https?:\/\//i.test(mo.url) ? mo.url : "");
      const fid = cleanEl.fileId || genId("file_mo");
      const posterSvg = buildDegradedObjectPosterSvg(
        mo.title || "教学对象",
        isVideo ? `视频来源 · ${mo.video?.provider || "video"}` : `交互组件 · ${mo.type || "object"}`,
        refUrl,
      );
      outFiles[fid] = createFileEntry(fid, posterSvg);
      cleanEl.fileId = fid;
      if (refUrl) cleanEl.link = refUrl;
      outElements.push(cleanEl);
      if (isVideo) {
        unsupportedNotes.push(
          `视频对象 "${mo.title || "未命名"}" 已降级为静态封面与外部参考链接`,
        );
      } else {
        unsupportedNotes.push(
          `交互组件 "${mo.title || "未命名"}" 已降级为矢量卡片并保留恢复元数据`,
        );
      }
      return;
    }

    // 3. Regular image / stroke / shape
    if (cleanEl.type === "image") {
      const fid = cleanEl.fileId || genId("file_img");
      if (srcFiles[fid]) {
        outFiles[fid] = srcFiles[fid];
      } else if (typeof inlineDataUrl === "string" && inlineDataUrl.startsWith("data:")) {
        const mimeMatch = inlineDataUrl.match(/^data:([^;]+);base64,/);
        outFiles[fid] = {
          id: fid,
          mimeType: mimeMatch ? mimeMatch[1] : "image/png",
          dataURL: inlineDataUrl,
          created: cleanEl.updated || Date.now(),
        };
      }
      cleanEl.fileId = fid;
    }
    outElements.push(cleanEl);
  };

  if (Array.isArray(input.pages) && input.pages.length) {
    let cursorY = 0;
    for (let i = 0; i < input.pages.length; i++) {
      const p = input.pages[i];
      const pw = Number(p.width) || 794;
      const ph = Number(p.height) || 1123;
      // Add page frame rectangle in official Excalidraw scene
      outElements.push({
        id: p.id ? `a4_frame_${p.id}` : genId("a4frame"),
        type: "rectangle",
        x: 0,
        y: cursorY,
        width: pw,
        height: ph,
        angle: 0,
        strokeColor: "#cbd5e1",
        backgroundColor: "#ffffff",
        fillStyle: "solid",
        strokeWidth: 1,
        strokeStyle: "solid",
        roughness: 0,
        opacity: 100,
        groupIds: [],
        frameId: null,
        roundness: null,
        seed: i + 1,
        version: 1,
        versionNonce: 1,
        isDeleted: false,
        boundElements: null,
        updated: Date.now(),
        link: null,
        locked: false,
      });
      for (const item of p.items || []) {
        pushElement(item, 0, cursorY);
      }
      cursorY += ph + 48;
    }
  } else {
    for (const el of input.elements || []) {
      pushElement(el, 0, 0);
    }
  }

  const scene = {
    type: "excalidraw",
    version: 2,
    source: "MathBoard Studio V2",
    elements: outElements,
    appState: {
      viewBackgroundColor: input.appState?.viewBackgroundColor || "#ffffff",
      gridSize: input.appState?.gridSize ?? null,
    },
    files: outFiles,
  };

  const report: CompatibilityReport = {
    format: "excalidraw",
    version: 2,
    exportedAt: Date.now(),
    totalElements: outElements.length,
    formulaCount,
    interactiveDegradedCount,
    videoDegradedCount,
    unsupportedNotes,
    warnings,
  };

  const baseName = (input.title || "MathBoard").replace(/[\\/:*?"<>|]/g, "_");
  return {
    json: JSON.stringify(scene, null, 2),
    scene,
    filename: `${baseName}.excalidraw`,
    report,
  };
}

export function importOfficialExcalidraw(jsonText: string): {
  elements: any[];
  files: Record<string, any>;
  restoredFormulas: number;
  warnings: string[];
} {
  const parsed = JSON.parse(jsonText);
  if (
    !parsed ||
    parsed.type !== "excalidraw" ||
    !Array.isArray(parsed.elements)
  ) {
    throw new Error("不是有效的 .excalidraw v2 文件");
  }

  const files: Record<string, any> =
    parsed.files && typeof parsed.files === "object" ? { ...parsed.files } : {};
  const warnings: string[] = [];
  let restoredFormulas = 0;

  const elements = parsed.elements
    .filter((el: any) => el && !el.isDeleted)
    .map((rawEl: any) => {
      const el = { ...rawEl };
      const mathObj = readMathObjectFromCustomData(el.customData);
      if (mathObj) {
        restoredFormulas++;
        const upgradedObj =
          el.customData?.mathObjectV2 || createMathObject(mathObj.latex, { source: "import" });
        el.customData = writeMathObjectToCustomData(upgradedObj, el.customData);
        if (!el.fileId || !files[el.fileId]) {
          try {
            const rendered = renderFormulaSvg(upgradedObj.latex, upgradedObj.style);
            const img = createImageElement({
              svg: rendered.svg,
              width: el.width || rendered.width,
              height: el.height || rendered.height,
              x: el.x || 0,
              y: el.y || 0,
              metadata: el.customData,
            });
            el.fileId = img.fileId;
            files[img.fileId] = img.fileEntry;
          } catch {
            warnings.push(`导入公式 "${upgradedObj.latex.slice(0, 24)}" 矢量重建失败`);
          }
        }
      }
      return el;
    });

  return { elements, files, restoredFormulas, warnings };
}
