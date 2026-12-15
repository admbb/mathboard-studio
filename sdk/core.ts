import { createImageElement } from "../src/core/elementFactory";
import { modify, tx } from "../notebook/model";
import type { VideoMeta } from "./video/types";
import { providerLabel } from "./video/providers";

export type { VideoMeta };
export type Mode = "object" | "interactive" | "write";
export type Resource = {
  title: string;
  url: string;
  type: string;
  asset?: string;
  bridge?: boolean;
  category?: string;
  video?: VideoMeta;
  cover?: string;
};
export type ObjectData = Resource & {
  schemaVersion: 1;
  pluginVersion: number;
  ink: string[];
  state?: unknown;
  initial?: unknown;
  hasCover?: boolean;
  cover?: string;
};
export interface Instance {
  dispose(): void;
  resize?(width: number, height: number): void;
  setMode?(mode: Mode): void;
  pause?(): void;
  resume?(): void;
  reset?(): void;
  getState?(): unknown;
  setState?(s: unknown): void;
  snapshot?(): Promise<string>;
}
export interface Context {
  id: string;
  data: ObjectData;
  root: HTMLElement;
  source: string;
  save: (value: unknown) => void;
  error: (msg: string) => void;
  ready: () => void;
  onForceStop?: () => void;
}
export interface Plugin {
  type: string;
  label: string;
  version: number;
  capabilities: string[];
  mount: (c: Context) => Instance;
  migrate?: (data: ObjectData) => ObjectData;
}
export const plugins = new Map<string, Plugin>();
export function register(plugin: Plugin) {
  if (
    !/^[a-z][a-z0-9-]{0,32}$/.test(plugin.type) ||
    plugins.has(plugin.type) ||
    plugin.version < 1
  )
    throw Error("插件名称或版本无效");
  plugins.set(plugin.type, plugin);
}
export function validate(raw: string) {
  if (!raw || raw.length > 4096 || /[\u0000-\u001f]/.test(raw))
    throw Error("请输入完整链接");
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw Error("请输入包含 https:// 或 http:// 的地址");
  }
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.origin === location.origin ||
    (["192.168.100.82", "127.0.0.1", "localhost"].includes(u.hostname) &&
      ["5443", "5080", "5000", "5001", "5002", "5003", "5004", "5444", "5445", "5446"].includes(
        u.port,
      ))
  )
    throw Error("不能嵌入工作台自身、含凭据或非网页链接");
  if (location.protocol === "https:" && u.protocol === "http:")
    throw Error("当前是安全页面，请使用 HTTPS 资源");
  return u.href;
}

function validVideoMeta(v: unknown): boolean {
  if (v === undefined) return true;
  if (!v || typeof v !== "object") return false;
  const m = v as Record<string, unknown>;
  if (typeof m.provider !== "string" || m.provider.length > 24) return false;
  for (const field of ["canonicalUrl", "originalUrl", "resolvedUrl", "embedUrl", "thumbnailUrl", "title", "videoId", "apiSource"]) {
    if (m[field] !== undefined && m[field] !== null && (typeof m[field] !== "string" || String(m[field]).length > 4096)) {
      return false;
    }
  }
  return true;
}

export function dataOf(e: any): ObjectData | undefined {
  const d = e?.customData?.mathObject;
  if (
    d?.schemaVersion !== 1 ||
    !plugins.has(d.type) ||
    typeof d.title !== "string" ||
    typeof d.url !== "string" ||
    !validVideoMeta(d.video) ||
    !Array.isArray(d.ink) ||
    d.ink.length > 2000 ||
    d.ink.some(
      (v: unknown) =>
        typeof v !== "string" ||
        v.length > 80000 ||
        !/^[MLQZ0-9., -]+$/.test(v),
    )
  )
    return;
  const plugin = plugins.get(d.type)!;
  return d.pluginVersion === plugin.version ? d : plugin.migrate?.(d);
}
const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const VW = 960,
  VH = 540;

export function card(d: ObjectData) {
  const label = d.type === "video" && d.video ? providerLabel(d.video.provider) : plugins.get(d.type)!.label;
  const mode = d.video?.coverAspectMode || "auto";
  const natural = d.video?.coverWidth && d.video?.coverHeight ? d.video.coverWidth / d.video.coverHeight : d.video?.width && d.video?.height ? d.video.width / d.video.height : Number(d.video?.aspectRatio) || 16 / 9;
  const ratio = mode === "16:9" ? 16 / 9 : mode === "9:16" ? 9 / 16 : mode === "1:1" ? 1 : natural;
  const portrait = d.type === "video" && ratio < 0.9;
  const square = d.type === "video" && ratio >= 0.9 && ratio <= 1.1;
  const cw = portrait ? 540 : square ? 720 : 960;
  const ch = portrait ? 960 : square ? 720 : 540;
  const displayUrl = d.video?.canonicalUrl || d.video?.originalUrl || d.url || "本机文件";
  const cover = d.cover || d.video?.coverDataUrl;
  const hasCover = !!(cover && cover.length <= 900000 && /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(cover));
  const inkPaths = d.ink
    .map((path) => '<path fill="#c92a47" d="' + path + '"/>')
    .join("");
  const inkLayer = portrait
    ? '<svg x="0" y="0" width="540" height="960" viewBox="0 0 960 540" preserveAspectRatio="none">' +
      inkPaths +
      "</svg>"
    : inkPaths;

  if (hasCover) {
    const title = escape((d.title || d.video?.title || displayUrl).slice(0, portrait ? 14 : 24));
    const platform = escape(label);
    const showTitle = d.video?.coverDisplayMode !== "minimal" && !d.video?.hideTitle;
    const fit = Math.abs(natural / (cw / ch) - 1) < 0.08 ? "slice" : "meet";
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + cw + '" height="' + ch + '" viewBox="0 0 ' + cw + ' ' + ch + '">' +
      '<rect width="100%" height="100%" fill="#0f172a"/><defs><linearGradient id="cover-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0f172a" stop-opacity="0"/><stop offset="1" stop-color="#0f172a" stop-opacity="0.85"/></linearGradient></defs>' +
      '<image width="' + cw + '" height="' + ch + '" preserveAspectRatio="xMidYMid ' + fit + '" href="' + cover + '"/>' +
      (showTitle ? '<rect x="0" y="' + Math.round(ch * 0.50) + '" width="' + cw + '" height="' + Math.round(ch * 0.50) + '" fill="url(#cover-shade)"/>' : '') +
      '<circle cx="' + cw/2 + '" cy="' + ch/2 + '" r="45" fill="rgba(15,23,42,0.55)"/><path d="M' + (cw/2-12) + ' ' + (ch/2-22) + 'v44l36 -22Z" fill="white"/>' +
      (showTitle ? '<g font-family="sans-serif" fill="white"><text x="40" y="' + (ch-120) + '" font-size="22">' + platform + '</text><text x="40" y="' + (ch-75) + '" font-size="32" font-weight="600">' + title + '</text><text x="40" y="' + (ch-30) + '" font-size="19">' + escape(d.video?.duration ? Math.round(d.video.duration) + ' 秒' : displayUrl.slice(0, 45)) + '</text></g>' : '') + inkLayer + '</svg>';
  }
  if (square) return '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="720" viewBox="0 0 720 720"><rect width="720" height="720" fill="#f1f5fb"/><text x="40" y="80" font-family="sans-serif" fill="#2163bf">' + escape(label) + '</text><circle cx="360" cy="360" r="45" fill="#2163bf"/><path d="M350 338v44l36 -22Z" fill="white"/><text x="40" y="600" font-family="sans-serif">' + escape((d.title || displayUrl).slice(0, 24)) + '</text></svg>';
  if (portrait) {
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" width="540" height="960" viewBox="0 0 540 960" preserveAspectRatio="none"><rect width="540" height="960" rx="22" fill="#f1f5fb"/><g font-family="sans-serif" fill="#2163bf"><text x="40" y="76" font-size="24">' +
      escape(label) +
      ' · 竖屏视频</text><path d="M44 150v60l52 -30Z"/><text x="40" y="290" fill="#162d4d" font-weight="600" font-size="34">' +
      escape(d.title.slice(0, 14)) +
      '</text><text x="40" y="346" font-size="20">' +
      escape(displayUrl.slice(0, 38)) +
      '</text><text x="40" y="896" fill="#526884" font-size="21">' + (d.video?.embedUrl ? '点击加载官方播放器' : '静态封面 · 选中后点「交互」播放') + '</text></g>' +
      (hasCover ? '<image width="540" height="960" preserveAspectRatio="xMidYMid slice" href="' + d.cover + '"/>' : "") +
      inkLayer +
      "</svg>"
    );
  }

  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540" preserveAspectRatio="none"><rect width="960" height="540" rx="22" fill="#f1f5fb"/><g font-family="sans-serif" fill="#2163bf"><text x="56" y="82" font-size="26">' +
    escape(label) +
    (d.type === "video" && d.video ? " · 视频对象" : " · 交互对象") +
    '</text><path d="M58 160v64l56 -32Z"/><text x="56" y="310" fill="#162d4d" font-weight="600" font-size="40">' +
    escape(d.title.slice(0, 20)) +
    '</text><text x="56" y="376" font-size="23">' +
    escape(displayUrl.slice(0, 60)) +
    '</text><text x="56" y="484" fill="#526884" font-size="23">静态封面 · 选中后点「交互」打开</text></g>' +
    (hasCover ? '<image width="960" height="540" href="' + d.cover + '"/>' : "") +
    inkLayer +
    "</svg>"
  );
}

export function write(api: any, d: ObjectData, box: any, old?: any) {
  const { cover, ...metadata } = d;
  const coverCandidate = cover || metadata.video?.coverDataUrl;
  let preview = coverCandidate && /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(coverCandidate) && coverCandidate.length <= 900000 ? coverCandidate : undefined;
  // Keep the bitmap solely in the native file entry. Reuse it when redrawing ink.
  if (!preview && (old || box.source) && metadata.hasCover) {
    const url = api.getFiles()[(old || box.source).fileId]?.dataURL;
    if (url?.startsWith("data:image/svg+xml;base64,"))
      preview = atob(url.split(",")[1]).match(
        /href="(data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/]+=*)"/,
      )?.[1];
  }
  metadata.hasCover = !!preview;
  let safeLink: string | null = null;
  if (!metadata.asset) {
    try {
      safeLink = validate(metadata.video?.canonicalUrl || metadata.url || "");
    } catch {
      safeLink = null;
    }
  }
  const { element, fileEntry } = createImageElement({
    svg: card({ ...metadata, cover: preview }),
    ...box,
    metadata: { mathObject: metadata },
  });
  const baseElement = old
    ? modify(old, {
        fileId: fileEntry.id,
        link: safeLink,
        customData: { ...old.customData, mathObject: metadata },
      })
    : safeLink
      ? { ...element, link: safeLink }
      : element;
  api.addFiles([fileEntry]);
  tx(
    api,
    old ? new Map([[baseElement.id, baseElement]]) : new Map(),
    old ? [] : [baseElement],
    [baseElement],
  );
}

export function geometry(api: any, surface?: HTMLElement) {
  if (surface) {
    const r = surface.getBoundingClientRect(),
      pw = Number(surface.dataset.pw) || (210 * 96) / 25.4,
      k = r.width / pw;
    return {
      x: r.x,
      y: r.y,
      k,
      cx: r.width / k / 2,
      cy: r.height / k / 2,
      clip: surface.parentElement!.getBoundingClientRect(),
    };
  }
  const a = api.getAppState(),
    k = a.zoom.value;
  return {
    x: a.offsetLeft + a.scrollX * k,
    y: a.offsetTop + a.scrollY * k,
    k,
    cx: a.width / k / 2 - a.scrollX,
    cy: a.height / k / 2 - a.scrollY,
    clip: {
      left: a.offsetLeft,
      top: a.offsetTop,
      right: a.offsetLeft + a.width,
      bottom: a.offsetTop + a.height,
    },
  };
}
