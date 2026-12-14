import { ink } from "./ink";
import * as pdf from "pdfjs-dist/build/pdf.mjs";
import workerText from "./worker.inline";
import { PDFDocument, degrees } from "pdf-lib";
import { get, set } from "idb-keyval";
import {
  meta,
  pt,
  members,
  range,
  makePage,
  modify,
  tx,
  paperSVG,
} from "./model";
import { svgToDataUrl, createFileEntry } from "../src/core/elementFactory";
const workerURL = URL.createObjectURL(
  new Blob([workerText], { type: "text/javascript" }),
);
pdf.GlobalWorkerOptions.workerSrc = workerURL;
const docs = new Map(),
  seen = new Set();
window.addEventListener("pagehide", (e) => {
  if (!e.persisted) {
    URL.revokeObjectURL(workerURL);
    docs.forEach((d) => d.then((v) => v.destroy()).catch(() => {}));
  }
});
const yieldUI = () => new Promise((r) => setTimeout(r, 0));
export async function idle() {
  while (window.mbWriting) await new Promise((r) => setTimeout(r, 100));
  await yieldUI();
}
const sha = async (data) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
const chunk = 6 * 1024 * 1024;
function room() {
  const m = location.hash.match(/^#room=([\w-]{20}),([\w-]+)$/);
  if (!m) return null;
  const server =
    location.protocol === "https:" ? location.origin : "http://127.0.0.1:5001";
  return { url: server + "/files/rooms/" + m[1] + "/nb_", secret: m[2] };
}
async function roomKey(r) {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("mathnote-v1/" + r.secret),
  );
  return crypto.subtle.importKey("raw", buf, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
export async function share(hash, bytes) {
  const r = room();
  if (!r || seen.has(r.url + hash)) return;
  const key = await roomKey(r);
  bytes = bytes || (await get("nb-pdf:" + hash));
  if (!bytes) return;
  for (let i = 0; i < bytes.length; i += chunk) {
    const iv = crypto.getRandomValues(new Uint8Array(12)),
      encrypted = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        bytes.subarray(i, i + chunk),
      );
    if (
      !(
        await fetch(r.url + hash + "_" + i / chunk, {
          method: "PUT",
          body: new Blob([iv, encrypted]),
        })
      ).ok
    )
      throw Error("PDF 房间同步失败");
  }
  seen.add(r.url + hash);
}
export async function original(s) {
  if (
    !/^[a-f0-9]{64}$/.test(s.hash) ||
    !(s.size > 0 && s.size <= 160 * 1024 * 1024)
  )
    throw Error("无效的 PDF 引用");
  let bytes = await get("nb-pdf:" + s.hash);
  if (bytes) return bytes;
  const r = room();
  if (!r) throw Error("本机缺少 PDF 原件，请重新关联同一原文件");
  const key = await roomKey(r),
    data = new Uint8Array(s.size);
  for (let i = 0; i < s.size; i += chunk) {
    const res = await fetch(r.url + s.hash + "_" + i / chunk);
    if (!res.ok) throw Error("原件尚未同步，请稍后重试");
    const raw = new Uint8Array(await res.arrayBuffer());
    data.set(
      new Uint8Array(
        await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: raw.slice(0, 12) },
          key,
          raw.slice(12),
        ),
      ),
      i,
    );
  }
  if ((await sha(data)) !== s.hash) throw Error("原件校验失败");
  await set("nb-pdf:" + s.hash, data);
  seen.add(r.url + s.hash);
  return data;
}
async function doc(s) {
  if (!docs.has(s.hash)) {
    if (docs.size >= 4) {
      const id = docs.keys().next().value;
      docs
        .get(id)
        .then((d) => d.destroy())
        .catch(() => {});
      docs.delete(id);
    }
    const promise = original(s).then(
      (bytes) =>
        pdf.getDocument({
          data: bytes.slice(),
          isEvalSupported: false,
          useSystemFonts: true,
          disableAutoFetch: true,
        }).promise,
    );
    docs.set(s.hash, promise);
    promise.catch(() => docs.delete(s.hash));
  }
  return docs.get(s.hash);
}
export async function importPdfs(files, spec, pick, report, relink = false) {
  const items = [];
  for (const file of files) {
    if (!file.size || file.size > 160 * 1024 * 1024)
      throw Error("单个 PDF 限制为 160 MB");
    const bytes = new Uint8Array(await file.arrayBuffer()),
      hash = await sha(bytes);
    const source = { hash, size: file.size };
    await set("nb-pdf:" + hash, bytes);
    const d = await doc(source);
    await share(hash, bytes);
    if (relink) continue;
    if (d.numPages > 2000 && !pick)
      throw Error("请按页码分批导入，每批最多 2000 页");
    const nums = range(pick, d.numPages);
    if (nums.length > 2000) throw Error("每批最多 2000 页");
    for (const n of nums) {
      await idle();
      const page = await d.getPage(n),
        v = page.getViewport({ scale: pt });
      items.push(
        makePage(
          {
            ...spec,
            paper: "空白",
            pdf: { ...source, n },
            name: file.name.replace(/\.pdf$/i, "") + " · " + n,
          },
          v.width,
          v.height,
        ),
      );
      if (items.length % 10 === 0) report("正在读取第 " + items.length + " 页");
      page.cleanup();
    }
  }
  return items;
}
async function pageOf(p) {
  const s = meta(p).pdf;
  return (await doc(s)).getPage(s.n);
}
export async function raster(p, scale = 1.6) {
  const page = await pageOf(p),
    rotation = (page.rotate + meta(p).rotation) % 360,
    v = page.getViewport({
      scale: pt * Math.min(scale, 3500 / Math.max(p.width, p.height)),
      rotation,
    });
  const c = document.createElement("canvas");
  c.width = Math.ceil(v.width);
  c.height = Math.ceil(v.height);
  const task = page.render({ canvasContext: c.getContext("2d"), viewport: v });
  task.onContinue = (cont) => idle().then(cont);
  await task.promise;
  page.cleanup();
  return c;
}
export async function background(api, p) {
  await idle();
  const s = meta(p);
  const canvas = s.pdf ? await raster(p) : null;
  const url = canvas
    ? canvas.toDataURL("image/jpeg", 0.93)
    : svgToDataUrl(paperSVG(p.width, p.height, s));
  if (canvas) canvas.width = canvas.height = 1;
  await idle();
  const current = api.getSceneElementsMapIncludingDeleted().get(p.id);
  if (
    !current ||
    current.isDeleted ||
    meta(current).rotation !== s.rotation ||
    meta(current).rendered
  )
    return;
  const { fileEntry } = createFileEntry(url);
  if (canvas) fileEntry.mimeType = "image/jpeg";
  api.addFiles([fileEntry]);
  tx(
    api,
    new Map([
      [
        p.id,
        modify(current, {
          fileId: fileEntry.id,
          status: "pending",
          customData: {
            ...current.customData,
            nbPage: { ...meta(current), rendered: true },
          },
        }),
      ],
    ]),
    [],
    undefined,
    false,
    "NEVER",
  );
}
export async function findText(pages, query, progress) {
  const hits = [];
  for (const p of pages) {
    if (!meta(p).pdf) continue;
    await idle();
    const page = await pageOf(p),
      content = await page.getTextContent();
    const text = content.items.map((t) => t.str).join(" ");
    if (text.toLowerCase().includes(query.toLowerCase())) hits.push(p);
    progress(hits.length);
    page.cleanup();
  }
  return hits;
}
export async function textLayer(p, root, scale) {
  const page = await pageOf(p);
  if (!root.isConnected) return;
  const viewport = page.getViewport({
    scale: pt * scale,
    rotation: (page.rotate + meta(p).rotation) % 360,
  });
  root.style.setProperty("--scale-factor", viewport.scale);
  const layer = new pdf.TextLayer({
    textContentSource: page.streamTextContent(),
    container: root,
    viewport,
  });
  await layer.render();
}
export function save(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export async function canvasFor(api, p, items, scale, white = false) {
  const frame = p
    ? { ...p, type: "frame", fileId: null, name: null, locked: false }
    : undefined;
  return window.__mbNative.canvas({
    elements: items,
    files: api.getFiles(),
    exportPadding: p ? 0 : 8,
    appState: {
      exportBackground: white,
      viewBackgroundColor: "#ffffff",
      exportWithDarkMode: false,
      frameRendering: {
        enabled: true,
        name: false,
        outline: false,
        clip: true,
      },
    },
    exportingFrame: frame,
    getDimensions: (w, h) => ({
      width: Math.round(w * scale),
      height: Math.round(h * scale),
      scale,
    }),
  });
}
const png = (canvas) =>
  new Promise((resolve, reject) =>
    canvas.toBlob((blob) =>
      blob ? resolve(blob) : reject(Error("无法生成图片")),
    ),
  );
export async function output(api, list, kind, report, selection) {
  const docOut = await PDFDocument.create(),
    cache = new Map();
  let index = 0;
  for (const p of list) {
    await idle();
    report("处理第 " + ++index + " / " + list.length + " 页");
    const s = meta(p),
      objects = selection || members(api, p),
      els = kind === "hand" ? objects.filter(ink) : objects,
      hidePaper = kind === "hand" || kind === "ink",
      scale = p ? Math.min(2.5, 5600 / Math.max(p.width, p.height)) : 2;
    if (kind === "svg") {
      const svg = await window.__mbNative.svg({
        elements: els,
        files: api.getFiles(),
        appState: { exportBackground: false },
        exportPadding: 6,
      });
      save(
        new Blob([new XMLSerializer().serializeToString(svg)], {
          type: "image/svg+xml",
        }),
        "选区.svg",
      );
      return;
    }
    if (kind === "png") {
      if (p && s?.pdf && !s.rendered) await background(api, p);
      const live = p
        ? api.getSceneElementsMapIncludingDeleted().get(p.id)
        : null;
      const canvas = await canvasFor(api, p, p ? [live, ...els] : els, scale);
      save(await png(canvas), "数学笔记-" + index + ".png");
      canvas.width = 1;
      continue;
    }
    let page,
      rot = 0,
      base = !hidePaper && s?.pdf;
    if (base) {
      if (!cache.has(s.pdf.hash))
        cache.set(s.pdf.hash, await PDFDocument.load(await original(s.pdf)));
      [page] = await docOut.copyPages(cache.get(s.pdf.hash), [s.pdf.n - 1]);
      rot = (page.getRotation().angle + s.rotation) % 360;
      page.setRotation(degrees(rot));
      docOut.addPage(page);
    }
    let canvas;
    if (
      (els.length && kind !== "original") ||
      (!base && s && !hidePaper) ||
      selection
    ) {
      const contents =
        !base && s && !hidePaper
          ? [p, ...(kind === "original" ? [] : els)]
          : els;
      canvas = await canvasFor(api, p, contents, scale);
    }
    if (!page)
      page = docOut.addPage(
        p
          ? [p.width / pt, p.height / pt]
          : [canvas.width / scale / pt, canvas.height / scale / pt],
      );
    if (canvas) {
      const im = await docOut.embedPng(await (await png(canvas)).arrayBuffer());
      const { x, y, width: w, height: h } = page.getCropBox();
      page.drawImage(im, {
        x: x + ([90, 180].includes(rot) ? w : 0),
        y: y + ([180, 270].includes(rot) ? h : 0),
        width: rot % 180 ? h : w,
        height: rot % 180 ? w : h,
        rotate: degrees(rot),
      });
      canvas.width = 1;
    }
  }
  if (kind !== "png")
    save(
      new Blob([await docOut.save()], { type: "application/pdf" }),
      "数学笔记-" + kind + ".pdf",
    );
}
