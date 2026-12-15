import { get, set, setMany, entries } from "idb-keyval";
import { getStroke } from "perfect-freehand";
import { uid, mm, paperSVG } from "../notebook/model";
import { svgToDataUrl } from "../src/core/elementFactory";
export const W = 210 * mm,
  H = 297 * mm;
export const sheet = (paper = "空白") => ({ id: uid(), paper, items: [] });
export function book(title = "课堂笔记", pages = [sheet()]) {
  return { id: uid(), title, pages, active: pages[0].id };
}
export async function shelf() {
  const docs = (await get("catalog")) || [];
  return docs.sort((a, b) => b.updated - a.updated);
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
let chain = Promise.resolve();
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
    writes.push(
      [
        "catalog",
        [
          { id: doc.id, title: doc.title, count: pages.length, updated },
          ...others,
        ],
      ],
      ["recent", doc.id],
    );
    await setMany(writes);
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
const cache = new Map();
export async function background(p, scale = 1) {
  if (!p.source)
    return svgToDataUrl(paperSVG(W, H, { paper: p.paper, margin: 0 }));
  const key = p.source + ":" + p.n + ":" + scale;
  if (cache.has(key)) return cache.get(key);
  const pdf = await pdfDoc(p.source),
    page = await pdf.getPage(p.n),
    v = page.getViewport({ scale: 1 });
  const size = Math.min(W / v.width, H / v.height) * scale,
    viewport = page.getViewport({ scale: size });
  const c = document.createElement("canvas");
  c.width = Math.ceil(viewport.width);
  c.height = Math.ceil(viewport.height);
  await page.render({ canvasContext: c.getContext("2d"), viewport }).promise;
  const url = c.toDataURL("image/jpeg", 0.93);
  c.width = 1;
  page.cleanup();
  if (cache.size >= 16) cache.delete(cache.keys().next().value);
  cache.set(key, url);
  return url;
}
let current;
async function pdfDoc(id) {
  if (current?.id === id) return current.promise;
  const promise = (async () => {
    const pdf = await import("pdfjs-dist/build/pdf.mjs");
    pdf.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    return pdf.getDocument({
      data: new Uint8Array(await get("source:" + id)),
      isEvalSupported: false,
    }).promise;
  })();
  current = { id, promise };
  return promise;
}
export async function fromPdf(f) {
  if (f.size > 160 * 1024 ** 2) throw Error("PDF 超过 160 MB");
  const id = uid();
  await set("source:" + id, await f.arrayBuffer());
  const doc = await pdfDoc(id);
  return book(
    f.name.replace(/\.pdf$/i, ""),
    Array.from({ length: doc.numPages }, (_, i) => ({
      ...sheet(),
      source: id,
      n: i + 1,
    })),
  );
}
export async function exportPdf(doc, progress) {
  const { PDFDocument, PDFString } = await import("pdf-lib"),
    out = await PDFDocument.create();
  for (const [i, p] of doc.pages.entries()) {
    progress("正在生成 " + (i + 1) + " / " + doc.pages.length);
    const c = document.createElement("canvas");
    c.width = Math.round(W * 2);
    c.height = Math.round(H * 2);
    const g = c.getContext("2d");
    g.scale(2, 2);
    g.fillStyle = "white";
    g.fillRect(0, 0, W, H);
    const img = async (url) => {
      const im = new Image();
      im.src = url;
      await im.decode();
      return im;
    };
    const bg = await img(await background(p, 2)),
      z = Math.min(W / bg.width, H / bg.height);
    g.drawImage(
      bg,
      (W - bg.width * z) / 2,
      (H - bg.height * z) / 2,
      bg.width * z,
      bg.height * z,
    );
    for (const e of p.items) {
      g.save();
      g.translate(e.x, e.y);
      g.globalAlpha = e.opacity / 100;
      if (e.type === "freedraw") {
        g.fillStyle = e.strokeColor;
        g.fill(new Path2D(pathOf(e)));
      } else g.drawImage(await img(e.url), 0, 0, e.width, e.height);
      g.restore();
    }
    const png = await out.embedPng(
      await (await new Promise((r) => c.toBlob(r))).arrayBuffer(),
    );
    const outputPage = out.addPage([W * 0.75, H * 0.75]);
    outputPage.drawImage(png, {
      x: 0,
      y: 0,
      width: W * 0.75,
      height: H * 0.75,
    });
    for (const e of p.items) {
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
      const y = (H - e.y - e.height) * 0.75;
      const annotation = out.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: [
          e.x * 0.75,
          y,
          (e.x + e.width) * 0.75,
          y + Math.min(16, e.height * 0.75),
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
    c.width = 1;
  }
  const url = URL.createObjectURL(
    new Blob([await out.save()], { type: "application/pdf" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = doc.title + ".pdf";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
