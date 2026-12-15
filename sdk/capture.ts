import {
  SpatialIndex,
  findSpace,
  hits,
  inset,
  union,
  bounds,
  paper,
  prefs,
} from "../layout/engine";
import { freePosition } from "../studio/position";
import { get, set, update, del } from "idb-keyval";
import { uid, tx, modify } from "../notebook/model";
import { createImageElement } from "../src/core/elementFactory";
import { download } from "./portable";
import { geometry, validate, Resource, VideoMeta } from "./core";
import { buildTimeLink, providerLabel } from "./video/providers";
export type Clip = Resource & {
  objectId: string;
  time: number;
  resume?: boolean;
  video?: VideoMeta;
};
export type Rect = { x: number; y: number; w: number; h: number };
export type Frame = {
  id: string;
  clip: Clip;
  resourceId: string;
  time: number;
  timebase: string;
  width: number;
  height: number;
  crop: Rect;
  created: number;
  annotations: string[];
  bookmark?: boolean;
  manual?: boolean;
};
export const stamp = (t: number) => {
  const ms = Math.round(t * 1000);
  return (
    [
      Math.floor(ms / 3600000),
      Math.floor(ms / 60000) % 60,
      Math.floor(ms / 1000) % 60,
    ]
      .map((n) => String(n).padStart(2, "0"))
      .join(":") +
    "." +
    String(ms % 1000).padStart(3, "0")
  );
};
export const full = { x: 0, y: 0, w: 1, h: 1 };
export const recordKey = (clip: Clip) =>
  "capture:v1:" + clip.objectId + ":" + (clip.asset || clip.url);
export const blobKey = (id: string) => "frame:v1:" + id;
export const encode = (c: HTMLCanvasElement, type = "image/png") =>
  new Promise<Blob>((ok, no) =>
    c.toBlob(
      (b) => (b ? ok(b) : no(Error("编码失败，请缩小区域"))),
      type,
      0.94,
    ),
  );
export function dataURL(b: Blob) {
  return new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(Error("图片读取失败"));
    r.readAsDataURL(b);
  });
}
export async function drawBlob(b: Blob, fn: (img: HTMLImageElement) => any) {
  const u = URL.createObjectURL(b),
    im = new Image();
  try {
    im.src = u;
    await im.decode();
    return await fn(im);
  } finally {
    URL.revokeObjectURL(u);
  }
}
export async function bitmap(id: string) {
  const b = await get(blobKey(id));
  if (!(b instanceof Blob)) throw Error("没有找到截图原件");
  return b;
}
async function thumbLuma(src: HTMLCanvasElement | Blob): Promise<Uint8Array> {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 18;
  try {
    const g = c.getContext("2d")!;
    if (src instanceof HTMLCanvasElement) {
      g.drawImage(src, 0, 0, 32, 18);
    } else {
      await drawBlob(src, (im) => {
        g.drawImage(im, 0, 0, 32, 18);
      });
    }
    const data = g.getImageData(0, 0, 32, 18).data;
    const out = new Uint8Array(32 * 18);
    for (let i = 0; i < out.length; i++) {
      const o = i * 4;
      out[i] = Math.round(
        0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2],
      );
    }
    return out;
  } finally {
    c.width = c.height = 0;
  }
}
export async function capture(
  video: HTMLVideoElement | null,
  clip: Clip,
  region: Rect,
  lines: any[],
  bookmark = false,
  manual?: HTMLImageElement,
  previous?: Frame,
  timeOverride?: number,
) {
  if (!manual && !bookmark && (!video || video.readyState < 2 || video.seeking))
    throw Error("画面尚未就绪，请稍后重试");
  const width =
      manual?.naturalWidth || video?.videoWidth || clip.video?.width || 1280,
    height =
      manual?.naturalHeight || video?.videoHeight || clip.video?.height || 720;
  const x = Math.round(region.x * width),
    y = Math.round(region.y * height);
  const w = Math.min(width - x, Math.round(region.w * width)),
    h = Math.min(height - y, Math.round(region.h * height));
  const time = Number.isFinite(timeOverride) ? Number(timeOverride) : video?.currentTime || 0;
  const rec: Frame = {
    id: uid(),
    clip: { ...clip, time, resume: false },
    resourceId: clip.asset || clip.url,
    time,
    timebase: video ? "HTMLMediaElement.currentTime / s" : "player.currentTime / s",
    width,
    height,
    crop: { x, y, w, h },
    created: Date.now(),
    annotations: lines.map((l) => l.id),
    bookmark,
    manual: !!manual,
  };
  if (!bookmark) {
    if (w < 1 || h < 1 || w * h > 24000000)
      throw Error("截图区域为空或超过 2400 万像素，请重新选择");
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    try {
      const g = c.getContext("2d")!;
      g.drawImage(manual || video, x, y, w, h, 0, 0, w, h);
      g.translate(-x, -y);
      g.scale(width / 960, height / 540);
      for (const l of lines) {
        g.fillStyle = l.color;
        g.fill(new Path2D(l.d));
      }
      const b = await encode(c);
      if (previous) {
        const old = await bitmap(previous.id);
        if (old.size === b.size) {
          const [a, z] = await Promise.all([
            old.arrayBuffer(),
            b.arrayBuffer(),
          ]);
          const v = new Uint8Array(z);
          if (new Uint8Array(a).every((x, i) => x === v[i])) return null;
        }
        const [la, lb] = await Promise.all([thumbLuma(c), thumbLuma(old)]);
        let sum = 0;
        for (let i = 0; i < la.length; i++) sum += Math.abs(la[i] - lb[i]);
        if (sum / la.length < 1.8) return null;
      }
      await set(blobKey(rec.id), b);
    } finally {
      c.width = c.height = 0;
    }
  }
  try {
    await update(recordKey(clip), (v: Frame[] = []) =>
      [...v, rec].sort((a, b) => a.time - b.time),
    );
  } catch (e) {
    await del(blobKey(rec.id));
    throw e;
  }
  return rec;
}
export async function cropFrame(rec: Frame, norm: Rect): Promise<Frame> {
  const b = await bitmap(rec.id);
  return drawBlob(b, async (im) => {
    const cx = Math.max(
      0,
      Math.min(im.width - 1, Math.round(norm.x * im.width)),
    );
    const cy = Math.max(
      0,
      Math.min(im.height - 1, Math.round(norm.y * im.height)),
    );
    const cw = Math.min(im.width - cx, Math.round(norm.w * im.width));
    const ch = Math.min(im.height - cy, Math.round(norm.h * im.height));
    if (cw < 4 || ch < 4) throw Error("裁剪区域过小，请重新框选");
    const c = document.createElement("canvas");
    c.width = cw;
    c.height = ch;
    try {
      c.getContext("2d")!.drawImage(im, cx, cy, cw, ch, 0, 0, cw, ch);
      const nextBlob = await encode(c);
      const next: Frame = {
        ...rec,
        id: uid(),
        crop: { x: rec.crop.x + cx, y: rec.crop.y + cy, w: cw, h: ch },
        created: Date.now(),
        bookmark: false,
      };
      await set(blobKey(next.id), nextBlob);
      try {
        await update(recordKey(rec.clip), (v: Frame[] = []) =>
          [...v, next].sort((a, b) => a.time - b.time),
        );
      } catch (err) {
        await del(blobKey(next.id));
        throw err;
      }
      return next;
    } finally {
      c.width = c.height = 0;
    }
  });
}
export async function downloadFrame(rec: Frame, jpeg = false) {
  let b = await bitmap(rec.id);
  if (jpeg)
    b = await drawBlob(b, (im) => {
      const c = document.createElement("canvas");
      c.width = im.width;
      c.height = im.height;
      c.getContext("2d")!.drawImage(im, 0, 0);
      return encode(c, "image/jpeg");
    });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(b);
  a.download =
    "frame-" + stamp(rec.time).replaceAll(":", "-") + (jpeg ? ".jpg" : ".png");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
export async function prepare(rec: Frame) {
  const b = await bitmap(rec.id);
  // Keep the original clean frame in history; add a separate caption band only to the notebook copy.
  return drawBlob(b, async (im) => {
    const c = document.createElement("canvas"),
      h = Math.max(24, Math.ceil(im.width * 0.04));
    c.width = im.width;
    c.height = im.height + h;
    const g = c.getContext("2d")!;
    g.fillStyle = "#f1f5fa";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(im, 0, 0);
    g.fillStyle = "#184271";
    g.font = Math.floor(h * 0.62) + "px monospace";
    g.fillText(stamp(rec.time), h * 0.4, im.height + h * 0.73, c.width - h);
    const url = await dataURL(await encode(c));
    return { rec, url, ratio: c.width / c.height };
  });
}
export function insertFrames(
  host: any,
  rows: any[],
  layout: string,
  linkPdf = false,
) {
  const { api, book } = host;
  if (api.getAppState().viewModeEnabled) throw Error("白板只读");
  const pages: any[] = [],
    added: any[] = [],
    files: any[] = [];
  let fresh = book && ["new", "pairs", "story"].includes(layout);
  const per =
    layout === "pairs" ? 2 : layout === "story" ? 4 : fresh ? 1 : rows.length;
  const cols = layout === "pairs" || (!fresh && per > 1) ? 2 : 1;
  const count = Math.ceil(per / cols);
  const geo = book ? null : geometry(api);
  const cw =
    (book ? 720 : Math.min(780, (api.getAppState().width * 0.85) / geo.k)) /
    cols;
  const ch = book
    ? layout === "current" && per === 1
      ? 460
      : 1030 / count
    : Math.min(480, (api.getAppState().height * 0.75) / geo.k);
  const layoutCfg = prefs();
  const minClear = layoutCfg.margin + Math.max(6, layoutCfg.rowGap) + 2;
  const bottom = book
    ? Math.max(0, ...host.page.items.map((e) => e.y + e.height))
    : 0;
  const first = book ? Math.min(1100, ...host.page.items.map((e) => e.y)) : 0;
  const space = book && bottom > 400 && first > minClear + 40 ? first - minClear : 0;
  const start = space ? 30 : bottom > 940 ? 35 : Math.max(36, bottom + 18);
  const selected = api
    .getSceneElements()
    .filter((e) => api.getAppState().selectedElementIds[e.id]);
  const replace = layout === "replace" ? selected[0] : null;
  if (
    layout === "replace" &&
    (rows.length !== 1 ||
      selected.length !== 1 ||
      replace.locked ||
      replace.type !== "image" ||
      replace.customData?.mathObject ||
      replace.customData?.nbPage)
  )
    throw Error("请选中一张未锁定的普通图片，并选择一张截图");
  const area =
    layout === "area" && selected.length
      ? {
          x: Math.min(...selected.map((e) => e.x)),
          y: Math.min(...selected.map((e) => e.y)),
          r: Math.max(...selected.map((e) => e.x + e.width)),
          b: Math.max(...selected.map((e) => e.y + e.height)),
        }
      : null;
  if (layout === "area" && (!area || rows.length !== 1))
    throw Error("请先在笔记中选定对象作为区域，并选择一张截图");
  for (const [i, { rec, url, ratio }] of rows.entries()) {
    const n = i % per;
    if (fresh && !n) pages.push(host.sheet(host.page.paper));
    const p = fresh ? pages.at(-1) : host.page;
    const newW = replace?.width ?? (area ? area.r - area.x : cw - 12),
      newH =
        replace?.height ??
        (area
          ? area.b - area.y
          : book && layout === "current" && per === 1
            ? Math.min(ch - 14, space || 1090 - start)
            : ch - 14);
    const width = Math.min(
        newW,
        newH * ratio,
        layout === "left" ? 350 : Infinity,
      ),
      height = width / ratio;
    if (width < 1 || height < 1) throw Error("选区或显示区域过小");
    const x =
      replace || area
        ? (replace || area).x + (newW - width) / 2
        : (book ? 37 : geo.cx - 360 * ((cw * cols) / 720)) +
          (n % cols) * cw +
          (layout === "left" ? 0 : (cw - width) / 2);
    const y =
      replace || area
        ? (replace || area).y + (newH - height) / 2
        : (book
            ? layout === "current" && per === 1
              ? start
              : 44
            : geo.cy - ch / 2) +
          Math.floor(n / cols) * ch +
          (layout === "background" ? (ch - height) / 2 : 0);
    const { element, fileEntry } = createImageElement({
      svg: "",
      metadata: {} as any,
      x,
      y,
      width,
      height,
    });
    const shot = {
      ...rec,
      linkPdf: linkPdf && !!rec.clip.url,
      imageId: fileEntry.id,
      notebookId: book?.id || api.getAppState().name || null,
      pageId: p?.id || null,
    };
    const e = {
      ...element,
      customData: { videoFrame: shot },
      locked: layout === "background",
      ...(book ? { url } : {}),
    };
    files.push({ ...fileEntry, mimeType: "image/png", dataURL: url });
    added.push(
      replace
        ? modify(replace, {
            x,
            y,
            width,
            height,
            fileId: e.fileId,
            customData: e.customData,
            crop: null,
            ...(book ? { url } : {}),
          })
        : e,
    );
    if (fresh) p.items.push(e);
  }
  if (!fresh && !area && !replace && layout !== "background") {
    const cfg = layoutCfg,
      region = union(added),
      items = api.getSceneElements().filter((e) => !e.customData?.nbPage);
    const obstacles = new SpatialIndex(
      items.map((e) =>
        inset(bounds(e), e.type === "freedraw" ? -2 * e.strokeWidth : 0),
      ),
    );
    const translate = (x, y) => {
      const dx = x - region.x,
        dy = y - region.y;
      for (const e of added) {
        e.x += dx;
        e.y += dy;
      }
    };
    if (book) {
      const safe = inset(paper, cfg.margin);
      const available = safe.height - (cfg.structure ? cfg.space : 0);
      if (available < 24) throw Error("请减小排版留白");
      const factor = Math.min(
        1,
        safe.width / region.width,
        available / region.height,
      );
      for (const e of added) {
        e.x = region.x + (e.x - region.x) * factor;
        e.y = region.y + (e.y - region.y) * factor;
        e.width *= factor;
        e.height *= factor;
      }
      region.width *= factor;
      region.height *= factor;
      const target = {
        ...region,
        height: region.height + (cfg.structure ? cfg.space : 0),
      };
      const fit = findSpace(
        obstacles,
        target,
        layout === "left" ? { ...safe, width: target.width } : safe,
        Math.max(6, cfg.rowGap),
      );
      if (!fit) {
        if (!cfg.paginate) throw Error("本页空间不足，请选新页或开启自动分页");
        fresh = true;
        const next = host.sheet(host.page.paper);
        pages.push(next);
        for (const e of added) {
          e.customData.videoFrame.pageId = next.id;
          next.items.push(e);
        }
      }
      translate(
        layout === "left" ? safe.x : safe.x + (safe.width - region.width) / 2,
        fit?.y ?? safe.y,
      );
      if (
        layout === "left" &&
        fit &&
        obstacles.query(inset(union(added), -5)).length
      )
        translate(fit.x, fit.y);
    } else {
      const free = freePosition(
        api,
        region.x,
        region.y,
        region.width,
        region.height,
      );
      const fit = findSpace(
        obstacles,
        region,
        { ...region, x: free.x, y: free.y, height: Infinity },
        12,
      );
      if (fit) translate(fit.x, fit.y);
    }
  }
  if (
    (area || replace) &&
    api
      .getSceneElements()
      .some(
        (e) =>
          e.id !== replace?.id &&
          (e.locked || e.type === "freedraw" || e.customData?.nbInk) &&
          hits(bounds(e), union(added)),
      )
  )
    throw Error("选区含有笔迹或锁定对象，请改用当前页自动避让");
  if (book) {
    const next = book.pages.slice();
    if (fresh) next.splice(next.indexOf(host.page) + 1, 0, ...pages);
    else
      next[next.indexOf(host.page)] = {
        ...host.page,
        items: replace
          ? host.page.items.map((e) => (e.id === replace.id ? added[0] : e))
          : layout === "background"
            ? [...added, ...host.page.items]
            : [...host.page.items, ...added],
      };
    host.select("pen");
    host.commit({ ...book, pages: next, active: pages[0]?.id || book.active });
  } else {
    api.addFiles(files);
    api.setActiveTool({ type: "selection" });
    if (replace) tx(api, new Map([[replace.id, added[0]]]), [], added);
    else {
      tx(api, new Map(), added, added, layout === "background");
      if (!area) api.scrollToContent(added);
    }
  }
}

export function mediaLink(clip: Clip, t: number) {
  if (clip.video?.canonicalUrl) {
    return buildTimeLink(clip.video, t);
  }
  const url = new URL(validate(clip.url));
  url.hash = "t=" + t.toFixed(3);
  return url.href;
}

export async function insertTimestampNote(host: any, clip: Clip, t: number) {
  const rec = await capture(null, clip, full, [], true, undefined, undefined, t);
  if (!rec) return null;
  const { api, book } = host;
  if (api.getAppState().viewModeEnabled) throw Error("白板只读");
  const label = providerLabel(clip.video?.provider);
  const timeText = stamp(t);
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="84" viewBox="0 0 360 84"><rect width="360" height="84" rx="14" fill="#eef4fe" stroke="#b9d0f6" stroke-width="2"/><text x="16" y="34" font-family="sans-serif" font-size="18" font-weight="600" fill="#1d4ed8">' +
    esc(label + " · " + timeText) +
    '</text><text x="16" y="62" font-family="sans-serif" font-size="14" fill="#475569">' +
    esc((clip.title || "").slice(0, 24)) +
    "</text></svg>";
  const w = 320,
    h = 74;
  const pos = book
    ? {
        x: 42,
        y: Math.min(980, Math.max(42, ...host.page.items.map((e: any) => e.y + e.height + 14))),
      }
    : freePosition(api, 0, 0, w, h);
  const { element, fileEntry } = createImageElement({
    svg,
    width: w,
    height: h,
    x: pos.x,
    y: pos.y,
    metadata: {} as any,
  });
  let safeLink: string | null = null;
  try {
    safeLink = clip.url ? mediaLink(clip, t) : null;
  } catch {
    safeLink = null;
  }
  const shot = {
    ...rec,
    linkPdf: !!safeLink,
    imageId: fileEntry.id,
    notebookId: book?.id || api.getAppState().name || null,
    pageId: host.page?.id || null,
  };
  const item = {
    ...element,
    link: safeLink,
    customData: { videoFrame: shot },
    ...(book ? { url: fileEntry.dataURL } : {}),
  };
  if (book) {
    const next = book.pages.slice();
    next[next.indexOf(host.page)] = {
      ...host.page,
      items: [...host.page.items, item],
    };
    host.select("pen");
    host.commit({ ...book, pages: next, active: host.page.id });
  } else {
    api.addFiles([fileEntry]);
    api.setActiveTool({ type: "selection" });
    tx(api, new Map(), [item], [item]);
    api.scrollToContent([item]);
  }
  return rec;
}
export async function exportTimeline(clip: Clip, list: Frame[]) {
  const doc = document.implementation.createHTMLDocument(clip.title);
  const head = doc.createElement("meta");
  head.charset = "utf-8";
  doc.head.prepend(head);
  const style = doc.createElement("style");
  style.textContent =
    "body{max-width:960px;margin:auto;padding:20px;font:16px system-ui}video{width:100%;position:sticky;top:0;max-height:50vh;background:#111}button{display:block;padding:12px;margin:10px 0;background:#eef3fc;border:none;border-radius:10px;cursor:pointer}img{width:100%;display:block}";
  doc.head.append(style);
  const video = doc.createElement("video");
  video.controls = true;
  video.setAttribute("playsinline", "");
  if (clip.url) video.src = validate(clip.url);
  else {
    const input = doc.createElement("input");
    input.type = "file";
    input.accept = "video/*";
    doc.body.append("请选择原视频 ", input);
  }
  doc.body.append(video);
  const selected = list.slice(0, 100);
  if (selected.length < list.length)
    throw Error("每次最多导出 100 项，请勾选后导出");
  let size = 0;
  for (const r of selected) {
    const btn = doc.createElement("button");
    btn.dataset.time = String(r.time);
    btn.textContent = stamp(r.time);
    doc.body.append(btn);
    if (!r.bookmark) {
      const b = await bitmap(r.id);
      size += b.size;
      if (size > 48000000) throw Error("请分批导出，每批截图小于 48 MB");
      const img = doc.createElement("img");
      img.src = await dataURL(b);
      btn.append(img);
    }
  }
  const script = doc.createElement("script");
  script.textContent =
    'const v=document.querySelector("video"),f=document.querySelector("input");let url;if(f)f.onchange=()=>{if(f.files.length){if(url)URL.revokeObjectURL(url);v.src=url=URL.createObjectURL(f.files[0])}};document.querySelectorAll("button").forEach(b=>b.onclick=()=>{if(!v.src){f.click();return} v.pause();v.currentTime=Number(b.dataset.time)})';
  doc.body.append(script);
  download(
    "<!doctype html>" + doc.documentElement.outerHTML,
    "text/html",
    "Video-notes.html",
  );
}
