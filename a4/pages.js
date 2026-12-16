import { get, set, setMany, del, delMany } from "idb-keyval";
import { getStroke } from "perfect-freehand";
import { uid, mm, formats, paperSVG } from "../notebook/model";
import { svgToDataUrl } from "../src/core/elementFactory";
import { sha256Hex } from "../sdk/hash";
import { drawShapeCanvas, isShape } from "./shapes";
import { getFlags } from "../core/flags";
import { getV2Db } from "../core/db";
import { mirrorA4DocumentToV2 } from "../core/migrate";
import { createRevision, listRevisions, moveToTrash } from "../core/history";
import { setSaveSyncStatus } from "../core/status";

export const W = 210 * mm,
  H = 297 * mm;

export function pageSize(p) {
  if (!p) return { w: W, h: H, label: "A4" };
  let baseW = 210,
    baseH = 297;
  const fmt = p.format || "A4";
  if (fmt === "自定义" && Number.isFinite(p.wMm) && Number.isFinite(p.hMm)) {
    baseW = Math.max(40, Math.min(1200, p.wMm));
    baseH = Math.max(40, Math.min(1600, p.hMm));
  } else if (formats[fmt]) {
    [baseW, baseH] = formats[fmt];
  } else if (
    Number.isFinite(p.width) &&
    Number.isFinite(p.height) &&
    p.width >= 30 &&
    p.height >= 30
  ) {
    const rot = (((p.rotation || 0) % 360) + 360) % 360;
    return {
      w: rot % 180 ? p.height : p.width,
      h: rot % 180 ? p.width : p.height,
      label: fmt,
    };
  }
  const land = !!p.landscape;
  const rot = (((p.rotation || 0) % 360) + 360) % 360;
  const rawW = (land ? baseH : baseW) * mm;
  const rawH = (land ? baseW : baseH) * mm;
  return {
    w: rot % 180 ? rawH : rawW,
    h: rot % 180 ? rawW : rawH,
    label: fmt + (land ? " 横向" : ""),
  };
}

export const sheet = (paper = "空白", opt = {}) => ({
  id: uid(),
  paper,
  items: [],
  ...(opt.format && opt.format !== "A4" ? { format: opt.format } : {}),
  ...(opt.landscape ? { landscape: true } : {}),
  ...(opt.format === "自定义"
    ? { wMm: opt.wMm || 210, hMm: opt.hMm || 297 }
    : {}),
  ...(opt.rotation ? { rotation: opt.rotation } : {}),
  ...(opt.name ? { name: opt.name } : {}),
});

export function book(title = "课堂笔记", pages = [sheet()], meta = {}) {
  return {
    id: uid(),
    title,
    pages,
    active: pages[0].id,
    ...(meta.subject ? { subject: meta.subject } : {}),
    ...(meta.pinned ? { pinned: true } : {}),
  };
}

let catalogCache = null;

export async function shelf(refresh = false) {
  if (!refresh && catalogCache) return catalogCache.slice();
  const docs = (await get("catalog")) || [];
  docs.sort(
    (a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated,
  );
  catalogCache = docs;
  return docs.slice();
}

export async function load(id) {
  const manifest = await get("book:" + id);
  if (!manifest) throw Error("笔记不存在");
  const pages = await Promise.all(
    manifest.ids.map((k) => get("page:" + id + ":" + k)),
  );
  if (pages.some((p) => !p)) throw Error("页面读取失败");
  return { ...manifest, pages };
}

export async function duplicateBook(id) {
  const original = await load(id);
  const pages = original.pages.map(p => ({ ...p, id: uid() }));
  const index = original.pages.findIndex(p => p.id === original.active);
  const cloned = { ...original, id: uid(), title: (original.title || "笔记") + " (副本)", pages, active: pages[Math.max(0, index)].id, pinned: false };
  delete cloned.ids;
  await save(cloned, null);
  return cloned;
}

let chain = Promise.resolve();
const lastAutoCheckpointAt = new Map();

export function save(doc, previous) {
  const { pages, ...info } = doc,
    updated = Date.now();
  const old = new Set(previous?.pages || []);
  const writes = pages
    .filter((p) => !old.has(p))
    .map((p) => ["page:" + doc.id + ":" + p.id, p]);
  const ids = pages.map((p) => p.id);
  writes.push(["book:" + doc.id, { ...info, ids }]);
  const work = chain.then(async () => {
    const others = (await shelf()).filter((b) => b.id !== doc.id);
    const nextCatalog = [
      {
        id: doc.id,
        title: doc.title,
        count: pages.length,
        updated,
        ...(doc.subject ? { subject: doc.subject } : {}),
        ...(doc.pinned ? { pinned: true } : {}),
      },
      ...others,
    ].sort(
      (a, b) =>
        Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated,
    );
    catalogCache = nextCatalog;
    writes.push(["catalog", nextCatalog], ["recent", doc.id]);
    await setMany(writes);
    if (getFlags().offlineSyncV2) {
      try {
        const db = getV2Db();
        await mirrorA4DocumentToV2(db, { ...doc, updatedAt: updated });
        const now = Date.now();
        const lastCp = lastAutoCheckpointAt.get(doc.id) || 0;
        if (!lastCp || now - lastCp > 120000) {
          const revs = await listRevisions(db, doc.id);
          if (!revs.length || now - lastCp > 120000) {
            lastAutoCheckpointAt.set(doc.id, now);
            await createRevision(db, {
              documentId: doc.id,
              trigger: "autosave",
              actor: "teacher",
              summary: `自动检查点（${pages.length} 页）`,
              snapshot: doc,
            });
          }
        }
      } catch {
        // Non-fatal V2 mirror failure must never break legacy save
      }
    }
  });
  chain = work.catch(() => {});
  return work;
}

export async function updateCatalogMeta(id, patch) {
  const work = chain.then(async () => {
    const docs = await shelf(true);
    const nextCatalog = docs
      .map((b) => (b.id === id ? { ...b, ...patch } : b))
      .sort(
        (a, b) =>
          Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated,
      );
    catalogCache = nextCatalog;
    const writes = [["catalog", nextCatalog]];
    const manifest = await get("book:" + id);
    if (manifest) {
      writes.push(["book:" + id, { ...manifest, ...patch }]);
    }
    await setMany(writes);
  });
  chain = work.catch(() => {});
  return work;
}

export async function deleteBook(id) {
  const work = chain.then(async () => {
    const manifest = await get("book:" + id);
    const docs = (await shelf(true)).filter((b) => b.id !== id);
    const keysToDelete = ["book:" + id];
    const candidateSources = new Set();
    let trashPages = [];
    if (manifest?.ids) {
      const removedPages = await Promise.all(
        manifest.ids.map((pid) => get("page:" + id + ":" + pid)),
      );
      trashPages = removedPages.filter(Boolean);
      for (let i = 0; i < manifest.ids.length; i++) {
        keysToDelete.push("page:" + id + ":" + manifest.ids[i]);
        if (removedPages[i]?.source) candidateSources.add(removedPages[i].source);
      }
    }
    if (getFlags().offlineSyncV2 && manifest) {
      try {
        const db = getV2Db();
        await moveToTrash(db, {
          kind: "notebook",
          documentId: id,
          title: manifest.title || "已删除笔记",
          payload: { ...manifest, pages: trashPages },
        });
        const existingNb = await db.get("notebooks", id);
        if (existingNb) {
          await db.put("notebooks", { ...existingNb, deletedAt: Date.now() });
        }
      } catch {
        // Non-fatal trash backup error
      }
    }
    if (candidateSources.size) {
      const stillUsed = new Set();
      for (const b of docs) {
        const m = await get("book:" + b.id);
        if (!m?.ids) continue;
        const ps = await Promise.all(
          m.ids.map((pid) => get("page:" + b.id + ":" + pid)),
        );
        for (const p of ps) if (p?.source) stillUsed.add(p.source);
      }
      for (const sid of candidateSources) {
        if (!stillUsed.has(sid)) {
          keysToDelete.push("source:" + sid);
          evictSourceCaches(sid);
        }
      }
    }
    await delMany(keysToDelete);
    catalogCache = docs;
    await set("catalog", docs);
    const recent = await get("recent");
    if (recent === id) {
      if (docs[0]) await set("recent", docs[0].id);
      else await del("recent");
    }
  });
  chain = work.catch(() => {});
  return work;
}

export function outline(e) {
  return getStroke(
    e.points.map(([x, y], i) => [x, y, e.pressures[i] ?? 0.5]),
    {
      size: e.strokeWidth * 2,
      thinning: e.opacity < 100 ? 0 : 0.45,
      simulatePressure: e.simulatePressure,
      smoothing: 0.55,
      streamline: 0.32,
      last: true,
    },
  );
}

export function pathOf(e) {
  const pts = outline(e);
  return pts.length ? "M" + pts.map((p) => p.join(" ")).join("L") + "Z" : "";
}

export function stroke(pts, settings) {
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return {
    id: uid(),
    type: "freedraw",
    frameId: null,
    groupIds: [],
    x,
    y,
    width: Math.max(0.1, Math.max(...xs) - x),
    height: Math.max(0.1, Math.max(...ys) - y),
    angle: 0,
    version: 1,
    versionNonce: 1,
    points: pts.map((p) => [p[0] - x, p[1] - y]),
    pressures: pts.map((p) => p[2]),
    ...settings,
  };
}

let writingActive = false;
export function setWriting(flag) {
  writingActive = !!flag;
}
export function isWriting() {
  return writingActive;
}
async function idle() {
  while (writingActive) await new Promise((r) => setTimeout(r, 80));
}

const pageCache = new Map();
const thumbCache = new Map();
const paperSvgCache = new Map();
const inflight = new Map();
const pdfDocs = new Map();
let thumbQueue = Promise.resolve();

function lruSet(map, key, value, max) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > max) map.delete(map.keys().next().value);
}

function evictSourceCaches(sourceId) {
  for (const map of [pageCache, thumbCache]) {
    for (const key of [...map.keys()]) {
      if (key.startsWith(sourceId + ":")) map.delete(key);
    }
  }
  const existing = pdfDocs.get(sourceId);
  if (existing) {
    pdfDocs.delete(sourceId);
    existing.then((d) => d.destroy()).catch(() => {});
  }
}

async function pdfDoc(id) {
  if (pdfDocs.has(id)) {
    const p = pdfDocs.get(id);
    pdfDocs.delete(id);
    pdfDocs.set(id, p);
    return p;
  }
  while (pdfDocs.size >= 4) {
    const oldest = pdfDocs.keys().next().value;
    const oldPromise = pdfDocs.get(oldest);
    pdfDocs.delete(oldest);
    oldPromise.then((d) => d.destroy()).catch(() => {});
  }
  const promise = (async () => {
    const raw = await get("source:" + id);
    if (!raw) {
      const err = Error("本机缺少 PDF 原件，请重新关联原文件");
      err.code = "MISSING_PDF";
      err.sourceId = id;
      throw err;
    }
    const pdf = await import("pdfjs-dist/build/pdf.mjs");
    pdf.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    return pdf.getDocument({
      data: new Uint8Array(raw),
      isEvalSupported: false,
      useSystemFonts: true,
      disableAutoFetch: true,
    }).promise;
  })();
  pdfDocs.set(id, promise);
  promise.catch(() => pdfDocs.delete(id));
  return promise;
}

export async function background(p, scale = 1, priority = "high") {
  const { w, h } = pageSize(p);
  if (!p.source) {
    const pKey = Math.round(w) + ":" + Math.round(h) + ":" + (p.paper || "空白");
    if (paperSvgCache.has(pKey)) return paperSvgCache.get(pKey);
    const url = svgToDataUrl(
      paperSVG(w, h, { paper: p.paper || "空白", margin: 0 }),
    );
    lruSet(paperSvgCache, pKey, url, 24);
    return url;
  }
  const rot = (((p.rotation || 0) % 360) + 360) % 360;
  const cache = priority === "low" ? thumbCache : pageCache;
  const maxEntries = priority === "low" ? 48 : 8;
  const key =
    p.source +
    ":" +
    p.n +
    ":" +
    rot +
    ":" +
    Math.round(w) +
    "x" +
    Math.round(h) +
    ":" +
    scale;
  if (cache.has(key)) {
    const hit = cache.get(key);
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  if (inflight.has(key)) return inflight.get(key);

  const renderTask = async () => {
    if (priority === "low") await idle();
    const pdf = await pdfDoc(p.source),
      page = await pdf.getPage(p.n),
      finalRot = ((page.rotate || 0) + rot) % 360,
      v = page.getViewport({ scale: 1, rotation: finalRot });
    const size = Math.min(w / v.width, h / v.height) * scale,
      viewport = page.getViewport({ scale: size, rotation: finalRot });
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.ceil(viewport.width));
    c.height = Math.max(1, Math.ceil(viewport.height));
    try {
      const task = page.render({ canvasContext: c.getContext("2d"), viewport });
      if (priority === "low") {
        task.onContinue = (cont) => idle().then(cont);
      }
      await task.promise;
      const url = c.toDataURL("image/jpeg", priority === "low" ? 0.82 : 0.93);
      lruSet(cache, key, url, maxEntries);
      return url;
    } finally {
      c.width = c.height = 0;
      page.cleanup();
    }
  };

  const promise =
    priority === "low"
      ? (thumbQueue = thumbQueue.catch(() => {}).then(renderTask))
      : renderTask();

  inflight.set(key, promise);
  try {
    return await promise;
  } finally {
    inflight.delete(key);
  }
}

export async function relinkPdf(sourceId, f, maxPageNeeded = 1) {
  if (!f || f.size > 160 * 1024 ** 2) throw Error("PDF 超过 160 MB");
  const buf = await f.arrayBuffer();
  const pdf = await import("pdfjs-dist/build/pdf.mjs");
  pdf.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const parsed = await pdf.getDocument({
    data: new Uint8Array(buf.slice(0)),
    isEvalSupported: false,
    useSystemFonts: true,
    disableAutoFetch: true,
  }).promise;
  try {
    if (parsed.numPages < maxPageNeeded)
      throw Error("所选 PDF 页数少于当前笔记引用页数（需要至少 " + maxPageNeeded + " 页）");
  } finally {
    parsed.destroy().catch(() => {});
  }
  await set("source:" + sourceId, buf);
  evictSourceCaches(sourceId);
  return true;
}

export async function searchPdfText(doc, query, onProgress) {
  const needle = (query || "").trim().toLowerCase();
  if (!needle || !doc?.pages?.length) return [];
  const hits = [];
  for (let i = 0; i < doc.pages.length; i++) {
    const p = doc.pages[i];
    if (!p.source) continue;
    await idle();
    const d = await pdfDoc(p.source);
    const page = await d.getPage(p.n);
    try {
      const content = await page.getTextContent();
      const text = content.items.map((t) => t.str).join(" ");
      const pos = text.toLowerCase().indexOf(needle);
      if (pos >= 0) {
        const start = Math.max(0, pos - 16);
        hits.push({
          pageId: p.id,
          index: i,
          snippet: text.slice(start, start + 48).trim(),
        });
      }
      onProgress?.(i + 1, doc.pages.length, hits.length);
    } finally {
      page.cleanup();
    }
  }
  return hits;
}

export async function fromPdf(f) {
  if (f.size > 160 * 1024 ** 2) throw Error("PDF 超过 160 MB");
  const buf = await f.arrayBuffer();
  const id = await sha256Hex(new Uint8Array(buf));
  if (!(await get("source:" + id))) {
    await set("source:" + id, buf);
  }
  const doc = await pdfDoc(id);
  const title = f.name.replace(/\.pdf$/i, "");
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const v = p.getViewport({ scale: 1 });
    p.cleanup();
    pages.push({
      ...sheet("空白", {
        format: "A4",
        landscape: v.width > v.height,
        name: title + " · " + i,
      }),
      source: id,
      n: i,
    });
  }
  return book(title, pages);
}

export async function exportPdf(doc, progress, opt = {}) {
  const { PDFDocument, PDFString, degrees } = await import("pdf-lib"),
    out = await PDFDocument.create();
  const mode = opt.mode || "annotated";
  const indices =
    Array.isArray(opt.indices) && opt.indices.length
      ? opt.indices
      : doc.pages.map((_, i) => i);
  const srcCache = new Map();

  const img = async (url) => {
    const im = new Image();
    im.src = url;
    await im.decode();
    return im;
  };

  const renderOverlayItems = (g, items) => renderPageItemsCanvas(g, items, img);

  for (let step = 0; step < indices.length; step++) {
    const p = doc.pages[indices[step]];
    if (!p) continue;
    progress("正在生成 " + (step + 1) + " / " + indices.length);
    const { w: pw, h: ph } = pageSize(p);
    const items =
      mode === "original"
        ? []
        : mode === "hand"
          ? p.items.filter((e) => e.type === "freedraw" || e.customData?.nbInk)
          : p.items;

    let outputPage = null;
    let linkScaleX = 0.75,
      linkScaleY = 0.75,
      linkOffX = 0,
      linkOffY = 0,
      linkH = ph;
    const preserveVector = p.source && (mode === "annotated" || mode === "original");

    if (preserveVector) {
      if (!srcCache.has(p.source)) {
        const raw = await get("source:" + p.source);
        if (!raw) throw Error("导出失败：缺少 PDF 原件，请先重新关联原文件");
        srcCache.set(p.source, await PDFDocument.load(raw));
      }
      const srcDoc = srcCache.get(p.source);
      const [copied] = await out.copyPages(srcDoc, [p.n - 1]);
      const crop = copied.getCropBox();
      const totalRot = ((copied.getRotation().angle || 0) + (p.rotation || 0)) % 360;
      const effW = totalRot % 180 ? crop.height : crop.width;
      const effH = totalRot % 180 ? crop.width : crop.height;
      const sameAspect = Math.abs(effW / effH - pw / ph) < 0.03;

      if (sameAspect) {
        copied.setRotation(degrees(totalRot));
        outputPage = out.addPage(copied);
        if (items.length) {
          const c = document.createElement("canvas");
          c.width = Math.round(pw * 2);
          c.height = Math.round(ph * 2);
          const g = c.getContext("2d");
          g.scale(2, 2);
          await renderOverlayItems(g, items);
          const overlayPng = await out.embedPng(
            await (await new Promise((r) => c.toBlob(r))).arrayBuffer(),
          );
          outputPage.drawImage(overlayPng, {
            x: crop.x + ([90, 180].includes(totalRot) ? crop.width : 0),
            y: crop.y + ([180, 270].includes(totalRot) ? crop.height : 0),
            width: totalRot % 180 ? crop.height : crop.width,
            height: totalRot % 180 ? crop.width : crop.height,
            rotate: degrees(totalRot),
          });
          c.width = c.height = 0;
        }
        linkOffX = crop.x;
        linkOffY = crop.y;
        linkScaleX = effW / pw;
        linkScaleY = effH / ph;
      } else {
        // Aspect ratio differs (e.g. 16:9 slide inside A4): embed vector PDF page centered + overlay A4 ink
        outputPage = out.addPage([pw * 0.75, ph * 0.75]);
        const embedded = await out.embedPage(copied);
        const fit = Math.min((pw * 0.75) / effW, (ph * 0.75) / effH);
        const dw = effW * fit,
          dh = effH * fit;
        const dx = (pw * 0.75 - dw) / 2,
          dy = (ph * 0.75 - dh) / 2;
        outputPage.drawPage(embedded, {
          x: dx + ([90, 180].includes(totalRot) ? dw : 0),
          y: dy + ([180, 270].includes(totalRot) ? dh : 0),
          width: totalRot % 180 ? dh : dw,
          height: totalRot % 180 ? dw : dh,
          rotate: degrees(totalRot),
        });
        if (items.length) {
          const c = document.createElement("canvas");
          c.width = Math.round(pw * 2);
          c.height = Math.round(ph * 2);
          const g = c.getContext("2d");
          g.scale(2, 2);
          await renderOverlayItems(g, items);
          const overlayPng = await out.embedPng(
            await (await new Promise((r) => c.toBlob(r))).arrayBuffer(),
          );
          outputPage.drawImage(overlayPng, {
            x: 0,
            y: 0,
            width: pw * 0.75,
            height: ph * 0.75,
          });
          c.width = c.height = 0;
        }
      }
    } else {
      const c = document.createElement("canvas");
      c.width = Math.round(pw * 2);
      c.height = Math.round(ph * 2);
      const g = c.getContext("2d");
      g.scale(2, 2);
      if (mode !== "ink" && mode !== "hand") {
        g.fillStyle = "white";
        g.fillRect(0, 0, pw, ph);
        const bg = await img(await background(p, 2));
        const z = Math.min(pw / bg.width, ph / bg.height);
        g.drawImage(
          bg,
          (pw - bg.width * z) / 2,
          (ph - bg.height * z) / 2,
          bg.width * z,
          bg.height * z,
        );
      }
      await renderOverlayItems(g, items);
      const png = await out.embedPng(
        await (await new Promise((r) => c.toBlob(r))).arrayBuffer(),
      );
      outputPage = out.addPage([pw * 0.75, ph * 0.75]);
      outputPage.drawImage(png, {
        x: 0,
        y: 0,
        width: pw * 0.75,
        height: ph * 0.75,
      });
      c.width = c.height = 0;
    }

    if (mode !== "original") {
      for (const e of items) {
        const shot = e.customData?.videoFrame;
        if (!shot?.linkPdf || !Number.isFinite(shot.time)) continue;
        let link;
        try {
          link = new URL(shot.clip.url);
        } catch {
          continue;
        }
        if (
          !["http:", "https:"].includes(link.protocol) ||
          link.username ||
          link.password
        )
          continue;
        link.hash = "t=" + shot.time.toFixed(3);
        const y = linkOffY + (linkH - e.y - e.height) * linkScaleY;
        const annotation = out.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [
            linkOffX + e.x * linkScaleX,
            y,
            linkOffX + (e.x + e.width) * linkScaleX,
            y + Math.min(16, e.height * linkScaleY),
          ],
          Border: [0, 0, 0],
          A: {
            S: "URI",
            URI: PDFString.of(
              link.href.replaceAll("(", "%28").replaceAll(")", "%29"),
            ),
          },
        });
        outputPage.node.addAnnot(out.context.register(annotation));
      }
    }
  }

  const suffix = mode === "annotated" ? "" : "-" + mode;
  const url = URL.createObjectURL(
    new Blob([await out.save()], { type: "application/pdf" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = doc.title + suffix + ".pdf";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function renderPageItemsCanvas(g, items, imgLoad) {
  for (const e of items) {
    if (e.type === "freedraw") {
      g.save();
      g.translate(e.x, e.y);
      g.globalAlpha = (e.opacity ?? 100) / 100;
      g.fillStyle = e.strokeColor;
      g.fill(new Path2D(pathOf(e)));
      g.restore();
    } else if (e.type === "image" && e.url) {
      g.save();
      g.translate(e.x + e.width / 2, e.y + e.height / 2);
      if (e.angle) g.rotate(e.angle);
      g.globalAlpha = (e.opacity ?? 100) / 100;
      g.drawImage(
        await imgLoad(e.url),
        -e.width / 2,
        -e.height / 2,
        e.width,
        e.height,
      );
      g.restore();
    } else if (isShape(e)) {
      drawShapeCanvas(g, e);
    }
  }
}

export async function renderPageToPngDataUrl(page, maxEdge = 1200) {
  const { w: pw, h: ph } = pageSize(page);
  const scale = Math.min(2, maxEdge / Math.max(pw, ph, 1));
  const c = document.createElement("canvas");
  c.width = Math.max(240, Math.round(pw * scale));
  c.height = Math.max(240, Math.round(ph * scale));
  const g = c.getContext("2d");
  g.scale(scale, scale);
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, pw, ph);
  const imgLoad = async (u) => {
    const im = new Image();
    im.src = u;
    await im.decode();
    return im;
  };
  const bg = await imgLoad(await background(page, Math.max(1, scale)));
  const z = Math.min(pw / bg.width, ph / bg.height);
  g.drawImage(
    bg,
    (pw - bg.width * z) / 2,
    (ph - bg.height * z) / 2,
    bg.width * z,
    bg.height * z,
  );
  await renderPageItemsCanvas(g, page.items || [], imgLoad);
  const dataUrl = c.toDataURL("image/png");
  c.width = c.height = 0;
  return dataUrl;
}

export async function exportPagePng(doc, page) {
  const { w: pw, h: ph } = pageSize(page);
  const c = document.createElement("canvas");
  c.width = Math.round(pw * 2);
  c.height = Math.round(ph * 2);
  const g = c.getContext("2d");
  g.scale(2, 2);
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, pw, ph);
  const imgLoad = async (u) => {
    const im = new Image();
    im.src = u;
    await im.decode();
    return im;
  };
  const bg = await imgLoad(await background(page, 2));
  const z = Math.min(pw / bg.width, ph / bg.height);
  g.drawImage(
    bg,
    (pw - bg.width * z) / 2,
    (ph - bg.height * z) / 2,
    bg.width * z,
    bg.height * z,
  );
  await renderPageItemsCanvas(g, page.items || [], imgLoad);
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  c.width = c.height = 0;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const pageIdx = Math.max(1, doc.pages.indexOf(page) + 1);
  a.download = (doc.title || "数学笔记") + "-P" + pageIdx + ".png";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
