import { get, set } from "idb-keyval";
import { uid, mm, paperSVG, makePage } from "../notebook/model";
import { createFileEntry, svgToDataUrl } from "../src/core/elementFactory";
import { sha256Hex } from "../sdk/hash";
import { pageSize, book } from "./pages";

const header = "MathNotebook/1\n";
const encode = (s) => new TextEncoder().encode(s);

export async function exportA4MathNote(doc, indices) {
  const chosen =
    Array.isArray(indices) && indices.length
      ? indices.map((i) => doc.pages[i]).filter(Boolean)
      : doc.pages;
  if (!chosen.length) throw Error("没有可导出的页面");

  const files = {};
  const pdfs = new Map();
  const content = [];

  for (let order = 0; order < chosen.length; order++) {
    const p = chosen[order];
    const { w, h } = pageSize(p);
    let pdfRef = null;
    if (p.source) {
      const raw = await get("source:" + p.source);
      if (!raw) throw Error("导出笔记包失败：缺少 PDF 原件，请先重新关联");
      const bytes = new Uint8Array(raw);
      const hash = /^[a-f0-9]{64}$/.test(p.source)
        ? p.source
        : await sha256Hex(bytes);
      if (!pdfs.has(hash)) pdfs.set(hash, bytes);
      pdfRef = { hash, size: bytes.length, n: p.n };
    }
    const spec = {
      schema: 1,
      book: doc.id,
      title: doc.title,
      format: p.format || "A4",
      paper: p.paper || "空白",
      margin: 0,
      rotation: p.rotation || 0,
      landscape: !!p.landscape,
      w: p.wMm || w / mm,
      h: p.hMm || h / mm,
      order,
      star: !!p.star,
      ...(p.name ? { name: p.name } : {}),
      ...(pdfRef ? { pdf: pdfRef } : {}),
    };
    const [pageEl, pageFile] = makePage(spec, w, h);
    if (!pdfRef) files[pageFile.id] = pageFile;
    const elements = p.items.map((e) => {
      if (e.fileId && e.url) {
        const mimeMatch = e.url.match(/^data:([^;]+);base64,/);
        files[e.fileId] = {
          id: e.fileId,
          mimeType: mimeMatch ? mimeMatch[1] : "image/png",
          dataURL: e.url,
          created: e.updated || Date.now(),
        };
      }
      const { url, ...rest } = e;
      return rest;
    });
    content.push({
      page: { ...pageEl, x: 0, y: 0 },
      elements,
    });
  }

  const manifest = encode(
    JSON.stringify({
      schema: 1,
      content,
      files,
      sources: [...pdfs].map(([hash, b]) => ({ hash, size: b.length })),
    }),
  );
  if (manifest.length > 160 * 1024 * 1024)
    throw Error("笔迹及预览超过单包上限，请分批导出");
  const head = encode(
    header + String(manifest.length).padStart(10, "0") + "\n",
  );
  const blob = new Blob([head, manifest, ...pdfs.values()], {
    type: "application/octet-stream",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = (doc.title || "数学笔记") + ".mathnote";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function importA4MathNote(file) {
  const start = header.length + 11;
  const line = await file.slice(0, start).text();
  if (!line.startsWith(header)) throw Error("不支持的笔记文件版本");
  const size = Number(line.slice(header.length));
  if (!Number.isSafeInteger(size) || size < 1 || size > 160 * 1024 * 1024)
    throw Error("笔记包索引无效");
  const { content, files, sources, schema } = JSON.parse(
    await file.slice(start, start + size).text(),
  );
  if (schema !== 1 || !Array.isArray(content) || !content.length || content.length > 2000)
    throw Error("页数或版本不正确");

  let offset = start + size;
  for (const s of sources || []) {
    if (
      !Number.isSafeInteger(s.size) ||
      s.size < 1 ||
      s.size > 160 * 1024 * 1024 ||
      s.size + offset > file.size
    )
      throw Error("原卷长度无效");
    const data = new Uint8Array(
      await file.slice(offset, offset + s.size).arrayBuffer(),
    );
    offset += s.size;
    const hash = await sha256Hex(data);
    if (hash !== s.hash) throw Error("PDF 校验失败");
    if (!(await get("source:" + hash))) {
      await set("source:" + hash, data.buffer);
    }
  }

  const fileUrls = new Map();
  for (const [k, f] of Object.entries(files || {})) {
    if (!/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,/.test(f.dataURL || ""))
      throw Error("不支持的图片资源");
    fileUrls.set(k, f.dataURL);
  }

  let docTitle = "";
  const pages = content.map(({ page, elements }) => {
    const nb = page?.customData?.nbPage;
    if (!nb || nb.schema !== 1) throw Error("无效页数据");
    if (!docTitle && nb.title) docTitle = nb.title;
    const pageId = uid();
    const idMap = new Map();
    const groupMap = new Map();
    const remapGroup = (g) => {
      if (!groupMap.has(g)) groupMap.set(g, uid());
      return groupMap.get(g);
    };
    for (const e of elements || []) idMap.set(e.id, uid());
    const items = (elements || [])
      .filter((e) => !e.isDeleted && !["embeddable", "iframe"].includes(e.type))
      .map((e) => {
        const nextId = idMap.get(e.id);
        let url = e.url;
        if (e.fileId) {
          url = fileUrls.get(e.fileId) || url;
          if (!url) throw Error("笔记包内图片资源缺失");
        }
        return {
          ...e,
          id: nextId,
          groupIds: (e.groupIds || []).map(remapGroup),
          ...(url ? { url, fileId: uid() } : {}),
          ...(e.customData
            ? {
                customData: {
                  ...e.customData,
                  ...(e.customData.layoutGroup
                    ? { layoutGroup: remapGroup(e.customData.layoutGroup) }
                    : {}),
                  ...(e.customData.videoFrame
                    ? { videoFrame: { ...e.customData.videoFrame, pageId } }
                    : {}),
                },
              }
            : {}),
        };
      });

    const fmt = nb.format && nb.format !== "PDF" ? nb.format : "A4";
    return {
      id: pageId,
      paper: nb.paper || "空白",
      items,
      ...(fmt !== "A4" ? { format: fmt } : {}),
      ...(nb.landscape ? { landscape: true } : {}),
      ...(fmt === "自定义" ? { wMm: nb.w || 210, hMm: nb.h || 297 } : {}),
      ...(nb.rotation ? { rotation: nb.rotation } : {}),
      ...(nb.star ? { star: true } : {}),
      ...(nb.name ? { name: nb.name } : {}),
      ...(nb.pdf ? { source: nb.pdf.hash, n: nb.pdf.n } : {}),
    };
  });

  const cleanName = (docTitle || file.name.replace(/\.mathnote$/i, "") || "导入笔记").slice(0, 60);
  return book(cleanName, pages);
}
