import { set } from "idb-keyval";
import { members, meta, uid, clones, tx, pages } from "./model";
import { original, save, share } from "./pdf";
const header = "MathNotebook/1\n";
const encode = (s) => new TextEncoder().encode(s);
export async function pack(api, rows) {
  const files = {},
    pdfs = new Map(),
    content = [];
  for (const p of rows) {
    const info = meta(p),
      es = members(api, p);
    for (const e of [p, ...es])
      if (e.fileId) {
        const f = api.getFiles()[e.fileId];
        if (!f) throw Error("图片正在同步，请稍后重试");
        files[f.id] = f;
      }
    if (info.pdf && !pdfs.has(info.pdf.hash))
      pdfs.set(info.pdf.hash, await original(info.pdf));
    content.push({
      page: { ...p, x: 0, y: 0 },
      elements: es.map((e) => ({ ...e, x: e.x - p.x, y: e.y - p.y })),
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
  save(
    new Blob([head, manifest, ...pdfs.values()], {
      type: "application/octet-stream",
    }),
    "数学笔记.mathnote",
  );
}
export async function unpack(api, file) {
  const start = header.length + 11,
    line = await file.slice(0, start).text();
  if (!line.startsWith(header)) throw Error("不支持的笔记文件版本");
  const size = Number(line.slice(header.length));
  if (!Number.isSafeInteger(size) || size < 1 || size > 160 * 1024 * 1024)
    throw Error("索引无效");
  const { content, files, sources, schema } = JSON.parse(
    await file.slice(start, start + size).text(),
  );
  if (schema !== 1 || !content.length || content.length > 2000)
    throw Error("页数或版本不正确");
  let offset = start + size;
  for (const s of sources) {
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
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
      (n) => n.toString(16).padStart(2, "0"),
    ).join("");
    if (hash !== s.hash) throw Error("PDF 校验失败");
    await set("nb-pdf:" + hash, data);
    await share(hash, data);
  }
  const mapped = new Map(),
    assets = [];
  for (const [k, f] of Object.entries(files)) {
    if (!/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,/.test(f.dataURL))
      throw Error("不支持的图片");
    const id = uid();
    mapped.set(k, id);
    assets.push({ ...f, id, created: Date.now() });
  }
  const book = uid(),
    s = api.getAppState(),
    x = api
      .getSceneElements()
      .reduce((a, e) => Math.max(a, e.x + e.width + 160), -s.scrollX + 40);
  let y = -s.scrollY + 60;
  const backgrounds = [],
    notes = [];
  for (const [i, { page, elements }] of content.entries()) {
    if (
      page.type !== "image" ||
      meta(page)?.schema !== 1 ||
      ![page.width, page.height].every((v) => v >= 30 && v <= 12000)
    )
      throw Error("无效页");
    const all = clones([page, ...elements], x, y);
    for (const e of all) {
      if (
        ![e.width, e.height, e.x, e.y, e.angle].every(Number.isFinite) ||
        ["embeddable", "iframe"].includes(e.type)
      )
        throw Error("无效图元");
      if (e.fileId) {
        if (!mapped.has(e.fileId)) throw Error("文件不完整");
        e.fileId = mapped.get(e.fileId);
        e.status = "pending";
      }
    }
    const [p, ...es] = all;
    p.locked = true;
    p.customData = {
      nbPage: {
        ...meta(page),
        book,
        title: "导入笔记 " + book.slice(0, 4),
        order: i,
        spread: false,
      },
    };
    backgrounds.push(p);
    notes.push(...es);
    y += p.height + 56;
  }
  api.addFiles(assets);
  tx(
    api,
    new Map(),
    window.__mlRestore([...backgrounds, ...notes], null, {
      repairBindings: true,
    }),
    [],
    true,
  );
  return backgrounds[0].id;
}
