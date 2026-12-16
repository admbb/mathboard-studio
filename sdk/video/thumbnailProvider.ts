import { getV2Db } from "../../core/db";
import { putAsset, getAssetBytes } from "../../core/assets";
import type { VideoMeta } from "./types";

export interface VideoCoverAssetMeta {
  originalCoverUrl?: string; coverAssetId?: string; coverDataUrl?: string;
  coverWidth?: number; coverHeight?: number; coverMimeType?: string; coverSha256?: string;
  coverFetchedAt?: string; coverExpiresAt?: string;
  coverCacheState?: "cached" | "remote_only" | "custom" | "failed" | "none";
  coverSource?: "oembed" | "og:image" | "twitter:image" | "platform_api" | "embed_fallback" | "custom_upload" | "frame_capture" | "none";
}
const MAX_SIZE = 650 * 1024;
const DATA_RE = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/i;
class CoverStorageError extends Error {}
function decode(dataUrl: string) {
  const m = DATA_RE.exec(dataUrl);
  if (!m) throw Error("封面图片格式无效");
  const raw = atob(m[2]);
  if (!raw.length || raw.length > MAX_SIZE) throw Error("封面图片大小超过 650 KB");
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  const mime = "image/" + (m[1].toLowerCase() === "jpg" ? "jpeg" : m[1].toLowerCase());
  const png = bytes.length >= 24 && [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v);
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const webp = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === "RIFF" && String.fromCharCode(...bytes.slice(8,12)) === "WEBP";
  if (!(mime === "image/png" && png || mime === "image/jpeg" && jpeg || mime === "image/webp" && webp)) throw Error("封面图片内容与格式不符");
  return { bytes, mime, png };
}
function toDataUrl(bytes: Uint8Array, mime: string) {
  let raw = ""; for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(raw)}`;
}
async function dimensions(dataUrl: string, bytes: Uint8Array, png: boolean) {
  if (png) { const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); return { coverWidth: v.getUint32(16), coverHeight: v.getUint32(20) }; }
  if (typeof Image === "undefined") return {};
  return new Promise<{coverWidth?: number; coverHeight?: number}>(resolve => { const image = new Image(); image.onload = () => resolve({ coverWidth: image.naturalWidth, coverHeight: image.naturalHeight }); image.onerror = () => resolve({}); image.src = dataUrl; });
}
export async function persistCoverDataUrl(dataUrl: string, meta: VideoCoverAssetMeta = {}): Promise<VideoCoverAssetMeta> {
  const { bytes, mime, png } = decode(dataUrl);
  const size = await dimensions(dataUrl, bytes, png);
  let record: Awaited<ReturnType<typeof putAsset>>;
  try { record = await putAsset(getV2Db(), bytes, mime); } catch { throw new CoverStorageError("封面缓存失败"); }
  return { ...meta, ...size, coverAssetId: record.assetId, coverSha256: record.assetId, coverMimeType: record.mimeType, coverFetchedAt: new Date().toISOString(), coverCacheState: "cached", coverDataUrl: toDataUrl(bytes, mime) };
}
export async function loadCoverFromAsset(assetId: string): Promise<string | undefined> {
  if (!/^[a-f0-9]{64}$/.test(assetId)) return undefined;
  try { const entry = await getAssetBytes(getV2Db(), assetId); if (!entry || !/^image\/(jpeg|png|webp)$/.test(entry.record.mimeType) || entry.bytes.length > MAX_SIZE) return undefined; const data = toDataUrl(entry.bytes, entry.record.mimeType); decode(data); return data; } catch { return undefined; }
}
export async function fetchAndCacheCover(opts: { originalCoverUrl?: string; serverThumbnail?: any; coverSource?: string; signal?: AbortSignal }): Promise<VideoCoverAssetMeta> {
  const originalCoverUrl = opts.originalCoverUrl;
  const validSources = ["oembed", "og:image", "twitter:image", "platform_api", "embed_fallback", "custom_upload", "frame_capture", "none"];
  const source = (validSources.includes(String(opts.coverSource)) ? opts.coverSource : "none") as VideoCoverAssetMeta["coverSource"];
  try {
    let data = opts.serverThumbnail?.dataUrl;
    if (!data) {
      const url = new URL(originalCoverUrl || "");
      if (url.protocol !== "https:" || url.username || url.password) throw Error("无效封面地址");
      const endpoint = "/api/video/cover?url=" + encodeURIComponent(url.href);
      let response = await fetch(endpoint + "&format=json", { signal: opts.signal });
      if (!response.ok) throw Error("封面获取失败");
      if ((response.headers.get("content-type") || "").includes("json")) {
        const j = await response.json(); data = j.dataUrl || j.thumbnail?.dataUrl;
      } else { const blob = await response.blob(); if (blob.size > MAX_SIZE || !/^image\/(jpeg|png|webp)$/.test(blob.type)) throw Error("封面格式或大小无效"); data = toDataUrl(new Uint8Array(await blob.arrayBuffer()), blob.type); }
      if (!data) { response = await fetch(endpoint, { signal: opts.signal }); if (!response.ok) throw Error("封面获取失败"); const blob = await response.blob(); if (blob.size > MAX_SIZE || !/^image\/(jpeg|png|webp)$/.test(blob.type)) throw Error("封面格式或大小无效"); data = toDataUrl(new Uint8Array(await blob.arrayBuffer()), blob.type); }
    }
    try {
      return await persistCoverDataUrl(data, { originalCoverUrl, coverSource: source, coverExpiresAt: opts.serverThumbnail?.expiresAt });
    } catch (error) {
      if (!(error instanceof CoverStorageError)) throw error;
      const { bytes, png } = decode(data);
      const size = await dimensions(data, bytes, png);
      return { originalCoverUrl, coverSource: source, coverExpiresAt: opts.serverThumbnail?.expiresAt, coverCacheState: "remote_only", coverDataUrl: data, ...size };
    }
  } catch { return { originalCoverUrl, coverCacheState: "failed", coverSource: "none" }; }
}
async function compressCover(dataUrl: string): Promise<string> {
  const match = DATA_RE.exec(dataUrl);
  if (!match) throw Error("封面图片格式无效");
  const rawLength = Math.floor(match[2].length * 3 / 4) - (match[2].endsWith("==") ? 2 : match[2].endsWith("=") ? 1 : 0);
  if (rawLength <= MAX_SIZE) return dataUrl;
  if (typeof document === "undefined" || typeof Image === "undefined") throw Error("图片过大，当前环境无法压缩");
  const image = new Image();
  await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(Error("图片无法读取")); image.src = dataUrl; });
  if (!image.naturalWidth || !image.naturalHeight) throw Error("图片尺寸无效");
  const canvas = document.createElement("canvas");
  let scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
  for (let i = 0; i < 12; i++) {
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d"); if (!context) throw Error("无法创建图片压缩画布");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL("image/jpeg", Math.max(0.4, 0.88 - i * 0.06));
    try { decode(result); return result; } catch { scale *= 0.75; }
  }
  throw Error("无法将图片压缩至 650 KB 以内");
}
export async function createCustomCoverFromDataUrl(dataUrl: string, source: "frame_capture" | "custom_upload") {
  const compressed = await compressCover(dataUrl);
  return { ...await persistCoverDataUrl(compressed, { coverSource: source }), coverCacheState: "custom" as const };
}
export async function createCustomCoverFromFile(file: File | Blob) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw Error("请选择 JPEG、PNG 或 WebP 图片");
  return createCustomCoverFromDataUrl(toDataUrl(new Uint8Array(await file.arrayBuffer()), file.type), "custom_upload");
}
export async function refreshVideoCover(spec: VideoMeta, signal?: AbortSignal): Promise<VideoCoverAssetMeta> {
  if (spec.originalCoverUrl || spec.coverUrl || spec.thumbnailUrl) return fetchAndCacheCover({ originalCoverUrl: spec.originalCoverUrl || spec.coverUrl || spec.thumbnailUrl, coverSource: spec.coverSource, signal });
  try { const response = await fetch("/api/video/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: spec.originalUrl || spec.canonicalUrl }), signal }); const j = await response.json(); return fetchAndCacheCover({ originalCoverUrl: j.thumbnail?.originalCoverUrl || j.metadata?.coverUrl || j.meta?.thumbnailUrl, serverThumbnail: j.thumbnail, coverSource: j.thumbnail?.source, signal }); } catch { return { coverCacheState: "failed", coverSource: "none" }; }
}
