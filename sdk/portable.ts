import { loadCoverFromAsset } from "./video/thumbnailProvider";
import { get, set } from "idb-keyval";
import { createFileEntry, svgToDataUrl } from "../src/core/elementFactory";
import { card, plugins, Resource, ObjectData, VideoMeta, validate } from "./core";
import { sha256Hex } from "./hash";
import { iframeSecurityPolicy, validateEmbedUrl, validateVideoUrl } from "./video/security";
import type { VideoProviderId } from "./video/types";

export function download(body: string, mime: string, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([body], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export function sanitizeVideoMeta(v: unknown): VideoMeta | undefined {
  if (!v || typeof v !== "object") return undefined;
  const raw = v as Record<string, unknown>;
  const provider = String(raw.provider || "") as VideoProviderId;
  if (
    !["kuaishou", "xiaohongshu", "wechat_channels", "douyin", "bilibili", "youtube", "tiktok", "vimeo", "mp4", "webm", "hls", "local"].includes(
      provider,
    )
  ) {
    return undefined;
  }
  let canonicalUrl: string | undefined;
  if (typeof raw.canonicalUrl === "string" && raw.canonicalUrl) {
    canonicalUrl = validateVideoUrl(raw.canonicalUrl);
  }
  let embedUrl: string | undefined;
  if (typeof raw.embedUrl === "string" && raw.embedUrl) {
    embedUrl = validateEmbedUrl(provider, raw.embedUrl);
  }
  let thumbnailUrl: string | undefined;
  if (typeof raw.thumbnailUrl === "string" && /^https:\/\//i.test(raw.thumbnailUrl)) {
    thumbnailUrl = validateVideoUrl(raw.thumbnailUrl);
  }
  const width = Number(raw.width);
  const height = Number(raw.height);
  const aspectRatio = Number(raw.aspectRatio);
  const duration = Number(raw.duration);
  const startSeconds = Number(raw.startSeconds);
  return {
    provider, platform: provider,
    ...Object.fromEntries(["coverAssetId", "coverSha256"].flatMap(k => typeof raw[k] === "string" && /^[a-f0-9]{64}$/.test(raw[k] as string) ? [[k, raw[k]]] : [])),
    ...Object.fromEntries(["coverWidth", "coverHeight"].flatMap(k => Number.isFinite(Number(raw[k])) && Number(raw[k]) > 0 && Number(raw[k]) <= 100000 ? [[k, Number(raw[k])]] : [])),
    ...Object.fromEntries(["coverFetchedAt", "coverExpiresAt"].flatMap(k => typeof raw[k] === "string" && !isNaN(Date.parse(raw[k] as string)) ? [[k, raw[k]]] : [])),
    ...(typeof raw.originalCoverUrl === "string" && /^https:\/\//i.test(raw.originalCoverUrl) ? { originalCoverUrl: validateVideoUrl(raw.originalCoverUrl) } : {}),
    ...(typeof raw.coverDataUrl === "string" && raw.coverDataUrl.length <= 900000 && /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(raw.coverDataUrl) ? { coverDataUrl: raw.coverDataUrl } : {}),
    ...(["image/jpeg", "image/png", "image/webp"].includes(String(raw.coverMimeType)) ? { coverMimeType: raw.coverMimeType as string } : {}),
    ...(["cached", "remote_only", "custom", "failed", "none"].includes(String(raw.coverCacheState)) ? { coverCacheState: raw.coverCacheState as VideoMeta["coverCacheState"] } : {}),
    ...(["oembed", "og:image", "twitter:image", "platform_api", "embed_fallback", "custom_upload", "frame_capture", "none"].includes(String(raw.coverSource)) ? { coverSource: raw.coverSource as VideoMeta["coverSource"] } : {}),
    ...(["auto", "16:9", "9:16", "1:1"].includes(String(raw.coverAspectMode)) ? { coverAspectMode: raw.coverAspectMode as VideoMeta["coverAspectMode"] } : {}),
    ...(["full", "minimal", "custom"].includes(String(raw.coverDisplayMode)) ? { coverDisplayMode: raw.coverDisplayMode as VideoMeta["coverDisplayMode"] } : {}),
    ...(typeof raw.hideTitle === "boolean" ? { hideTitle: raw.hideTitle } : {}),
    ...Object.fromEntries(["originalUrl", "resolvedUrl", "coverUrl", "authorAvatar"].flatMap(k => { if (typeof raw[k] !== "string" || !raw[k]) return []; try { return [[k, validateVideoUrl(raw[k] as string)]]; } catch { return []; } })),
    ...Object.fromEntries(["author", "publishedAt"].flatMap(k => typeof raw[k] === "string" ? [[k, (raw[k] as string).slice(0, 256)]] : [])),
    ...(["iframe", "direct", "external"].includes(String(raw.playbackType)) ? { playbackType: raw.playbackType as VideoMeta["playbackType"] } : {}),
    ...(["resolved", "partial", "restricted", "failed"].includes(String(raw.resolveStatus)) ? { resolveStatus: raw.resolveStatus as VideoMeta["resolveStatus"] } : {}),
    ...(["SHORT_URL", "VIDEO_URL", "NOTE_URL", "LIVE_URL", "EMBED_URL", "UNKNOWN_URL"].includes(String(raw.urlType)) ? { urlType: raw.urlType as VideoMeta["urlType"] } : {}),
    ...(["INVALID_URL", "UNSUPPORTED_PLATFORM", "SHORT_URL_EXPIRED", "REDIRECT_LIMIT_EXCEEDED", "REDIRECT_BLOCKED", "NETWORK_TIMEOUT", "PLATFORM_ACCESS_DENIED", "CAPTCHA_REQUIRED", "LOGIN_REQUIRED", "VIDEO_NOT_FOUND", "METADATA_UNAVAILABLE", "EMBED_NOT_SUPPORTED"].includes(String(raw.errorCode)) ? { errorCode: raw.errorCode as VideoMeta["errorCode"] } : {}),
    ...(Number.isFinite(Number(raw.resolvedAt)) && Number(raw.resolvedAt) > 0 ? { resolvedAt: Number(raw.resolvedAt) } : {}),
    ...(typeof raw.videoId === "string" && raw.videoId ? { videoId: raw.videoId.slice(0, 64) } : {}),
    ...(typeof raw.title === "string" && raw.title ? { title: raw.title.slice(0, 96) } : {}),
    ...(canonicalUrl ? { canonicalUrl } : {}),
    ...(embedUrl ? { embedUrl } : {}),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    ...(Number.isFinite(width) && width > 0 ? { width } : {}),
    ...(Number.isFinite(height) && height > 0 ? { height } : {}),
    ...(Number.isFinite(aspectRatio) && aspectRatio > 0 ? { aspectRatio } : {}),
    ...(Number.isFinite(duration) && duration > 0 ? { duration } : {}),
    ...(Number.isFinite(startSeconds) && startSeconds >= 0 ? { startSeconds } : {}),
    ...(typeof raw.apiSource === "string" ? { apiSource: raw.apiSource.slice(0, 32) } : {}),
  };
}

function serializeResource(r: Resource) {
  return {
    url: r.url,
    title: r.title,
    type: r.type,
    bridge: r.bridge,
    ...(r.category ? { category: r.category } : {}),
    ...(r.video ? { video: r.video } : {}),
  };
}

export function backup(list: Resource[]) {
  const urls = list.filter((r) => !r.asset).map(serializeResource);
  download(
    JSON.stringify(
      { format: "mathobject-links", schemaVersion: 1, urls },
      null,
      2,
    ),
    "application/json",
    "MathBoard-links.json",
  );
}

export function exportLib(list: Resource[]) {
  const items = list.filter((r) => !r.asset).map(serializeResource);
  download(
    JSON.stringify(
      {
        format: "mathobjectlib",
        schemaVersion: 1,
        exportedAt: Date.now(),
        items,
      },
      null,
      2,
    ),
    "application/json",
    "MathBoard-library.mathobjectlib",
  );
}

export async function restore(file: File): Promise<Resource[]> {
  if (!file.size || file.size > 1048576)
    throw Error("仅支持 1 MB 以内的链接清单或资源库");
  const v = JSON.parse(await file.text());
  const rows =
    v?.format === "mathobject-links" && v.schemaVersion === 1
      ? v.urls
      : v?.format === "mathobjectlib" && v.schemaVersion === 1
        ? v.items
        : null;
  if (!Array.isArray(rows) || rows.length > 500)
    throw Error("清单格式无效或超过 500 个资源");
  return Promise.all(rows.map(async (r) => {
    if (
      typeof r?.url !== "string" ||
      !plugins.has(r.type) ||
      typeof r.title !== "string" ||
      r.title.length > 96 ||
      r.asset
    )
      throw Error("清单包含不支持的资源");
    const category =
      typeof r.category === "string" && r.category.trim()
        ? r.category.trim().slice(0, 32)
        : undefined;
    const video = r.video ? sanitizeVideoMeta(r.video) : undefined;
    if (video?.coverAssetId && !video.coverDataUrl) video.coverDataUrl = await loadCoverFromAsset(video.coverAssetId);
    return {
      title: r.title,
      url: validate(r.url),
      type: r.type,
      bridge: r.bridge === true,
      ...(category ? { category } : {}),
      ...(video ? { video } : {}),
    };
  }));
}

function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  }
  return btoa(parts.join(""));
}

function base64ToBytes(b64: string): Uint8Array {
  const raw = atob(b64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export async function exportMathObject(
  item: { width: number; height: number },
  d: ObjectData,
) {
  let filePayload:
    | { name: string; mimeType: string; sha256: string; base64: string }
    | undefined;
  if (d.asset) {
    const blob = await get("mo:file:" + d.asset);
    if (!(blob instanceof Blob)) {
      throw Error("缺少本机原文件，请先重新关联后再导出");
    }
    if (blob.size > 32 * 1024 * 1024) {
      throw Error("本机文件超过 32 MB，无法打包为单文件 .mathobject");
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    filePayload = {
      name: d.title || "asset",
      mimeType: blob.type || "application/octet-stream",
      sha256: await sha256Hex(bytes),
      base64: bytesToBase64(bytes),
    };
  }
  const { hasCover: _hc, ...cleanData } = d;
  if (cleanData.video?.coverAssetId && !cleanData.video.coverDataUrl) cleanData.video = { ...cleanData.video, coverDataUrl: await loadCoverFromAsset(cleanData.video.coverAssetId) };
  const payload = {
    format: "mathobject",
    schemaVersion: 1,
    width: Math.round(item.width),
    height: Math.round(item.height),
    data: cleanData,
    ...(filePayload ? { file: filePayload } : {}),
  };
  const safeName =
    (d.title || "MathObject").replace(/[\\/:*?"<>|]/g, "_").slice(0, 48) ||
    "MathObject";
  download(JSON.stringify(payload), "application/json", safeName + ".mathobject");
}

export async function importMathObject(
  file: File,
): Promise<{ data: ObjectData; width: number; height: number }> {
  if (!file.size || file.size > 48 * 1024 * 1024) {
    throw Error("资源包大小必须在 48 MB 以内且不能为空");
  }
  const v = JSON.parse(await file.text());
  const d = v?.data;
  if (
    v?.format !== "mathobject" ||
    v.schemaVersion !== 1 ||
    !d ||
    typeof d !== "object" ||
    d.schemaVersion !== 1 ||
    !plugins.has(d.type) ||
    typeof d.title !== "string" ||
    d.title.length > 96 ||
    !Array.isArray(d.ink) ||
    d.ink.length > 2000 ||
    d.ink.some(
      (p: unknown) =>
        typeof p !== "string" || p.length > 80000 || !/^[MLQZ0-9., -]+$/.test(p),
    )
  ) {
    throw Error("无效的 .mathobject 资源包");
  }

  let assetId: string | undefined;
  let url = "";
  if (d.asset) {
    const f = v.file;
    if (
      typeof d.asset !== "string" ||
      !/^[A-Za-z0-9_-]{4,128}$/.test(d.asset) ||
      !f ||
      typeof f.base64 !== "string" ||
      typeof f.sha256 !== "string"
    ) {
      throw Error("交互对象包缺少嵌入的原文件数据");
    }
    const bytes = base64ToBytes(f.base64);
    const digest = await sha256Hex(bytes);
    if (digest !== f.sha256) {
      throw Error("资源包校验失败，文件可能已损坏");
    }
    assetId = d.asset;
    await set(
      "mo:file:" + assetId,
      new Blob([bytes], { type: f.mimeType || "application/octet-stream" }),
    );
  } else {
    url = validate(String(d.url || ""));
  }

  const category =
    typeof d.category === "string" && d.category.trim()
      ? d.category.trim().slice(0, 32)
      : undefined;
  const video = d.video ? sanitizeVideoMeta(d.video) : undefined;
  if (video?.coverAssetId && !video.coverDataUrl) video.coverDataUrl = await loadCoverFromAsset(video.coverAssetId);

  const data: ObjectData = {
    schemaVersion: 1,
    pluginVersion: Number(d.pluginVersion) || plugins.get(d.type)!.version,
    type: d.type,
    title: d.title,
    url,
    bridge: d.bridge === true,
    ink: d.ink,
    ...(assetId ? { asset: assetId } : {}),
    ...(category ? { category } : {}),
    ...(video ? { video } : {}),
    ...(video?.coverDataUrl ? { cover: video.coverDataUrl } : {}),
    ...(d.state !== undefined ? { state: d.state } : {}),
    ...(d.initial !== undefined ? { initial: d.initial } : {}),
  };

  return {
    data,
    width: Math.max(80, Math.min(2000, Number(v.width) || 560)),
    height: Math.max(60, Math.min(2000, Number(v.height) || 315)),
  };
}

// Build nodes with DOM APIs in a detached document. Never use imported markup.
export function exportLink(d: ObjectData) {
  const doc = document.implementation.createHTMLDocument(d.title);
  const meta = doc.createElement("meta");
  meta.setAttribute("charset", "utf-8");
  doc.head.prepend(meta);
  const ratio =
    d.type === "video" && Number.isFinite(d.video?.aspectRatio) && d.video!.aspectRatio! > 0
      ? d.video!.aspectRatio!
      : 16 / 9;
  const style = doc.createElement("style");
  style.textContent =
    "body{font:16px system-ui;margin:2vw auto;width:min(96vw,150vh)}section{position:relative;aspect-ratio:" +
    ratio.toFixed(4) +
    "}iframe,svg,img,video,audio{position:absolute;inset:0;border:none;width:100%;height:100%;object-fit:contain}svg{pointer-events:none}";
  doc.head.append(style);
  const a = doc.createElement("a");
  a.href = validate(d.video?.canonicalUrl || d.url);
  a.referrerPolicy = "no-referrer";
  a.textContent = d.title + " · 外部打开";
  const view = doc.createElement("section");
  const iframeEmbed =
    d.type === "video" &&
    d.video &&
    ["douyin", "bilibili", "youtube", "tiktok", "vimeo"].includes(d.video.provider) &&
    !!d.video.embedUrl;
  const el = doc.createElement(
    iframeEmbed
      ? "iframe"
      : (
          { image: "img", video: "video", audio: "audio" } as Record<string, string>
        )[d.type] || "iframe",
  );
  if (iframeEmbed && d.video?.embedUrl) {
    const policy = iframeSecurityPolicy(d.video.provider);
    el.setAttribute("sandbox", policy.sandbox);
    el.setAttribute("allow", policy.allow);
    el.setAttribute("referrerpolicy", policy.referrerPolicy);
    el.setAttribute("src", validateEmbedUrl(d.video.provider, d.video.embedUrl));
  } else {
    el.setAttribute("sandbox", "allow-scripts");
    el.setAttribute(
      "allow",
      "microphone 'none'; camera 'none'; geolocation 'none'; clipboard-read 'none'; payment 'none'",
    );
    el.setAttribute("referrerpolicy", "no-referrer");
    el.setAttribute("credentialless", "");
    el.setAttribute("src", a.href);
    el.setAttribute("controls", "");
  }
  view.append(el);
  const ns = "http://www.w3.org/2000/svg",
    svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 960 540");
  svg.setAttribute("preserveAspectRatio", "none");
  for (const ink of d.ink) {
    const path = doc.createElementNS(ns, "path");
    path.setAttribute("d", ink);
    path.setAttribute("fill", "#c92a47");
    svg.append(path);
  }
  view.append(svg);
  doc.body.append(a, view);
  download(
    "<!doctype html>" + doc.documentElement.outerHTML,
    "text/html",
    "MathBoard.html",
  );
}

export function exportExcalidrawFile(item: any, d: ObjectData, api: any) {
  const safeLink = !d.asset ? validate(d.video?.canonicalUrl || d.url) : null;
  const { cover: _c, hasCover: _hc, ...cleanData } = d;
  const existing = api?.getFiles?.()?.[item.fileId];
  const fileEntry =
    existing && existing.dataURL
      ? {
          id: existing.id || item.fileId,
          mimeType: existing.mimeType || "image/svg+xml",
          dataURL: existing.dataURL,
          created: existing.created || Date.now(),
          lastRetrieved: existing.lastRetrieved || Date.now(),
        }
      : createFileEntry(svgToDataUrl(card(d)), item.fileId).fileEntry;
  const { url: _unusedUrl, ...cleanEl } = item;
  const exportedElement = {
    ...cleanEl,
    fileId: fileEntry.id,
    link: safeLink,
    customData: {
      ...(item.customData || {}),
      mathObject: cleanData,
    },
  };
  const payload = {
    type: "excalidraw",
    version: 2,
    source: location.origin,
    elements: [exportedElement],
    appState: {
      gridSize: null,
      viewBackgroundColor: "#ffffff",
    },
    files: {
      [fileEntry.id]: fileEntry,
    },
  };
  const safeName =
    (d.title || "MathBoard").replace(/[\\/:*?"<>|]/g, "_").slice(0, 48) ||
    "MathBoard";
  download(
    JSON.stringify(payload, null, 2),
    "application/vnd.excalidraw+json",
    safeName + ".excalidraw",
  );
}
