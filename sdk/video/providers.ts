import { fetchAndCacheCover } from "./thumbnailProvider";
import type { ObjectData } from "../core";
import type {
  ParsedVideoInput,
  VideoCapabilities,
  VideoMeta,
  VideoProviderId,
  VideoResolveResult,
} from "./types";
import {
  extractUrlFromShareText,
  validateEmbedUrl,
  validateVideoUrl,
} from "./security";

type PlatformConfig = { id: VideoProviderId; hosts?: readonly string[]; extension?: RegExp; rules: readonly { host?: RegExp; path?: RegExp; type: import("./types").VideoUrlType }[] };
export const PLATFORM_CONFIGS: readonly PlatformConfig[] = [
  { id: "hls", extension: /\.m3u8?$/i, rules: [{ type: "VIDEO_URL" }] },
  { id: "webm", extension: /\.webm$/i, rules: [{ type: "VIDEO_URL" }] },
  { id: "mp4", extension: /\.(mp4|m4v|mov|ogv)$/i, rules: [{ type: "VIDEO_URL" }] },
  { id: "douyin", hosts: ["douyin.com", "iesdouyin.com"], rules: [{ host: /^(v\.douyin\.com|(?:www\.)?iesdouyin\.com)$/i, type: "SHORT_URL" }, { path: /\/note\//i, type: "NOTE_URL" }, { path: /\/live(?:\/|$)/i, type: "LIVE_URL" }, { host: /^open\.douyin\.com$/i, type: "EMBED_URL" }, { path: /\/(?:video|share\/video)\//i, type: "VIDEO_URL" }] },
  { id: "bilibili", hosts: ["bilibili.com", "b23.tv"], rules: [{ host: /^b23\.tv$/i, type: "SHORT_URL" }, { host: /^player\.bilibili\.com$/i, type: "EMBED_URL" }, { host: /^live\.bilibili\.com$/i, type: "LIVE_URL" }, { path: /\/(?:video\/)?(?:BV[\w]+|av\d+)/i, type: "VIDEO_URL" }] },
  { id: "kuaishou", hosts: ["kuaishou.com"], rules: [{ host: /^(?:v|c)\.kuaishou\.com$/i, type: "SHORT_URL" }, { path: /\/live(?:\/|$)/i, type: "LIVE_URL" }, { path: /\/(?:short-video|photo|f|video)\//i, type: "VIDEO_URL" }] },
  { id: "xiaohongshu", hosts: ["xiaohongshu.com", "xhslink.com"], rules: [{ host: /^(?:[^.]+\.)?xhslink\.com$/i, type: "SHORT_URL" }, { path: /\/live(?:\/|$)/i, type: "LIVE_URL" }, { path: /\/(?:explore|discovery\/item|note)\//i, type: "NOTE_URL" }] },
  { id: "youtube", hosts: ["youtube.com", "youtube-nocookie.com", "youtu.be"], rules: [{ path: /^\/embed\//i, type: "EMBED_URL" }, { path: /^\/live\//i, type: "LIVE_URL" }, { path: /./, type: "VIDEO_URL" }] },
  { id: "tiktok", hosts: ["tiktok.com"], rules: [{ host: /^(?:vm|vt|m)\.tiktok\.com$/i, type: "SHORT_URL" }, { path: /^\/(?:embed|player)\//i, type: "EMBED_URL" }, { path: /\/live(?:\/|$)/i, type: "LIVE_URL" }, { path: /\/video\//i, type: "VIDEO_URL" }] },
  { id: "vimeo", hosts: ["vimeo.com"], rules: [{ host: /^player\.vimeo\.com$/i, type: "EMBED_URL" }, { path: /\/\d+/, type: "VIDEO_URL" }] },
  { id: "wechat_channels", hosts: ["weixin.qq.com"], rules: [{ path: /\/live(?:\/|$)/i, type: "LIVE_URL" }, { path: /\/(?:s|channel|video)\//i, type: "VIDEO_URL" }] },
];
function platformFor(u: URL) { const host = u.hostname.toLowerCase(); return PLATFORM_CONFIGS.find(c => c.extension?.test(u.pathname) || c.hosts?.some(h => host === h || host.endsWith("." + h))); }
function urlTypeFor(u: URL, config: PlatformConfig) { return config.rules.find(r => (!r.host || r.host.test(u.hostname)) && (!r.path || r.path.test(u.pathname)))?.type || "UNKNOWN_URL"; }
const PROVIDER_LABELS: Record<VideoProviderId, string> = {
  kuaishou: "快手", xiaohongshu: "小红书", wechat_channels: "微信视频号",
  douyin: "抖音",
  bilibili: "哔哩哔哩",
  youtube: "YouTube",
  tiktok: "TikTok",
  vimeo: "Vimeo",
  mp4: "MP4 视频",
  webm: "WebM 视频",
  hls: "HLS 直播/点播",
  local: "本机视频",
};

export function providerLabel(id?: VideoProviderId): string {
  return (id && PROVIDER_LABELS[id]) || "视频";
}

function parseStartSeconds(raw: string | null): number {
  if (!raw) return 0;
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Math.max(0, Number(raw));
  const m = /(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/.exec(raw);
  if (m && (m[1] || m[2] || m[3])) {
    return (
      Number(m[1] || 0) * 3600 +
      Number(m[2] || 0) * 60 +
      Number(m[3] || 0)
    );
  }
  return 0;
}

export function parseVideoInput(raw: string): ParsedVideoInput | null {
  const extracted = extractUrlFromShareText(raw);
  let url: URL;
  try { url = new URL(extracted.url); } catch { return null; }
  const config = platformFor(url);
  if (!config) return null;
  const parsed: ParsedVideoInput = parseKnownVideoInput(raw) || { provider: config.id, canonicalUrl: url.href, rawUrl: url.href, hintTitle: extracted.hintTitle };
  const urlType = urlTypeFor(url, config);
  return { ...parsed, originalUrl: url.href, urls: extracted.urls, urlType, isShortUrl: parsed.isShortUrl || urlType === "SHORT_URL" };
}
function parseKnownVideoInput(raw: string): ParsedVideoInput | null {
  const { url, hintTitle } = extractUrlFromShareText(raw);
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(u.protocol)) return null;
  const host = u.hostname.toLowerCase();
  const pathLower = u.pathname.toLowerCase();

  // Direct streams
  if (/\.m3u8?$/.test(pathLower)) {
    return {
      provider: "hls",
      canonicalUrl: u.href,
      rawUrl: u.href,
      hintTitle,
    };
  }
  if (/\.webm$/.test(pathLower)) {
    return {
      provider: "webm",
      canonicalUrl: u.href,
      rawUrl: u.href,
      hintTitle,
    };
  }
  if (/\.(mp4|m4v|mov|ogv)$/.test(pathLower)) {
    return {
      provider: "mp4",
      canonicalUrl: u.href,
      rawUrl: u.href,
      hintTitle,
    };
  }

  // Douyin
  if (platformFor(u)?.id === "douyin") {
    const idMatch =
      /\/(?:video|note)\/(\d{10,24})/.exec(u.pathname) ||
      /\/share\/video\/(\d{10,24})/.exec(u.pathname);
    const qpId = u.searchParams.get("modal_id") || u.searchParams.get("vid") || "";
    const videoId = idMatch?.[1] || (/^\d{10,24}$/.test(qpId) ? qpId : "");
    return {
      provider: "douyin",
      videoId: videoId || undefined,
      canonicalUrl: videoId
        ? "https://www.douyin.com/video/" + videoId
        : u.href,
      rawUrl: u.href,
      hintTitle,
      isShortUrl: !videoId && (host === "v.douyin.com" || host.endsWith("iesdouyin.com")),
      isPortraitHint: true,
    };
  }

  // Bilibili
  if (platformFor(u)?.id === "bilibili" && host === "b23.tv") {
    return {
      provider: "bilibili",
      canonicalUrl: u.href,
      rawUrl: u.href,
      hintTitle,
      isShortUrl: true,
    };
  }
  if (platformFor(u)?.id === "bilibili") {
    const bvid =
      /\/(BV[0-9A-Za-z]{10})\b/.exec(u.pathname)?.[1] ||
      u.searchParams.get("bvid") ||
      "";
    const aid =
      /\/av(\d+)\b/i.exec(u.pathname)?.[1] || u.searchParams.get("aid") || "";
    const validBv = /^BV[0-9A-Za-z]{10}$/.test(bvid) ? bvid : "";
    const validAv = /^\d+$/.test(aid) ? aid : "";
    const videoId = validBv || (validAv ? "av" + validAv : "");
    if (videoId) {
      const page = Math.max(1, parseInt(u.searchParams.get("p") || "1", 10) || 1);
      const startSeconds = parseStartSeconds(u.searchParams.get("t"));
      return {
        provider: "bilibili",
        videoId,
        canonicalUrl:
          "https://www.bilibili.com/video/" +
          videoId +
          (page > 1 ? "?p=" + page : ""),
        rawUrl: u.href,
        hintTitle,
        page,
        startSeconds: startSeconds || undefined,
      };
    }
  }

  // YouTube
  if (platformFor(u)?.id === "youtube") {
    let videoId = "";
    let isPortraitHint = false;
    if (host === "youtu.be") {
      const seg = u.pathname.slice(1).split("/")[0];
      if (/^[A-Za-z0-9_-]{11}$/.test(seg)) videoId = seg;
    } else {
      const pm = /^\/(shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/.exec(u.pathname);
      const vq = u.searchParams.get("v") || "";
      if (pm) {
        videoId = pm[2];
        isPortraitHint = pm[1] === "shorts";
      } else if (/^[A-Za-z0-9_-]{11}$/.test(vq)) {
        videoId = vq;
      }
    }
    if (videoId) {
      const startSeconds = parseStartSeconds(
        u.searchParams.get("t") || u.searchParams.get("start"),
      );
      return {
        provider: "youtube",
        videoId,
        canonicalUrl: isPortraitHint
          ? "https://www.youtube.com/shorts/" + videoId
          : "https://www.youtube.com/watch?v=" + videoId,
        rawUrl: u.href,
        hintTitle,
        isPortraitHint,
        startSeconds: startSeconds || undefined,
      };
    }
  }

  // TikTok
  if (platformFor(u)?.id === "tiktok") {
    const m =
      /\/@[^/]+\/video\/(\d{10,24})/.exec(u.pathname) ||
      /\/(?:v|embed\/v2|player\/v1)\/(\d{10,24})/.exec(u.pathname);
    const videoId = m?.[1] || "";
    return {
      provider: "tiktok",
      videoId: videoId || undefined,
      canonicalUrl: videoId
        ? /\/@[^/]+\/video\/\d+/.test(u.pathname)
          ? "https://www.tiktok.com" + u.pathname.split("?")[0]
          : "https://www.tiktok.com/embed/v2/" + videoId
        : u.href,
      rawUrl: u.href,
      hintTitle,
      isShortUrl: !videoId,
      isPortraitHint: true,
    };
  }

  // Vimeo
  if (platformFor(u)?.id === "vimeo") {
    const m =
      /\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d{4,15})(?:\/([0-9a-f]{6,32}))?/.exec(
        u.pathname,
      );
    if (m) {
      const hash = u.searchParams.get("h") || m[2] || "";
      const validHash = /^[0-9a-f]{6,32}$/i.test(hash) ? hash : "";
      return {
        provider: "vimeo",
        videoId: m[1],
        vimeoHash: validHash || undefined,
        canonicalUrl:
          "https://vimeo.com/" + m[1] + (validHash ? "/" + validHash : ""),
        rawUrl: u.href,
        hintTitle,
      };
    }
  }

  return null;
}

export function isShortVideoUrl(raw: string): boolean {
  return !!parseVideoInput(raw)?.isShortUrl;
}

export function capabilitiesFor(
  target?: Partial<ObjectData> | { video?: VideoMeta; asset?: string } | VideoProviderId,
): VideoCapabilities {
  let provider: VideoProviderId = "local";
  if (typeof target === "string") {
    provider = target;
  } else if (target) {
    const d = target as Partial<ObjectData>;
    if (d.asset) {
      provider = "local";
    } else if (d.video?.provider) {
      provider = d.video.provider;
    } else if (d.url) {
      provider = parseVideoInput(d.url)?.provider || "mp4";
    }
  }

  if (["kuaishou", "xiaohongshu", "wechat_channels"].includes(provider) || (typeof target === "object" && target?.video?.playbackType === "external")) return { canPlayInline: false, canCapture: false, canReadProgress: false, canSeek: false, canControlPlayback: false, canFullscreen: false, canTimelineAnnotate: true };
  if (["local", "mp4", "webm", "hls"].includes(provider)) {
    return {
      canPlayInline: true,
      canCapture: true,
      canReadProgress: true,
      canSeek: true,
      canControlPlayback: true,
      canFullscreen: true,
      canTimelineAnnotate: true,
    };
  }
  if (provider === "youtube" || provider === "vimeo") {
    return {
      canPlayInline: true,
      canCapture: false,
      canReadProgress: true,
      canSeek: true,
      canControlPlayback: true,
      canFullscreen: true,
      canTimelineAnnotate: true,
    };
  }
  // Douyin, Bilibili, TikTok
  return {
    canPlayInline: true,
    canCapture: false,
    canReadProgress: false,
    canSeek: false,
    canControlPlayback: false,
    canFullscreen: true,
    canTimelineAnnotate: true,
  };
}

export function buildTimeLink(metaOrUrl: VideoMeta | string, seconds: number): string {
  const t = Math.max(0, Math.floor(seconds));
  if (typeof metaOrUrl === "string") {
    const u = new URL(metaOrUrl);
    u.hash = "t=" + seconds.toFixed(2);
    return u.href;
  }
  const base = metaOrUrl.canonicalUrl || "";
  if (!base) return "";
  const u = new URL(base);
  if (metaOrUrl.provider === "youtube") {
    u.searchParams.set("t", String(t));
    return u.href;
  }
  if (metaOrUrl.provider === "vimeo") {
    u.hash = "t=" + t + "s";
    return u.href;
  }
  if (metaOrUrl.provider === "bilibili") {
    u.searchParams.set("t", String(t));
    return u.href;
  }
  u.hash = "t=" + seconds.toFixed(2);
  return u.href;
}

function buildFallbackMeta(parsed: ParsedVideoInput): VideoMeta {
  const aspectRatio = parsed.isPortraitHint ? 9 / 16 : 16 / 9;
  const width = parsed.isPortraitHint ? 720 : 1280;
  const height = parsed.isPortraitHint ? 1280 : 720;

  if (parsed.provider === "bilibili" && parsed.videoId) {
    const qs = new URLSearchParams();
    if (parsed.videoId.startsWith("BV")) qs.set("bvid", parsed.videoId);
    else qs.set("aid", parsed.videoId.replace(/^av/i, ""));
    qs.set("page", String(parsed.page || 1));
    qs.set("high_quality", "1");
    qs.set("danmaku", "0");
    qs.set("autoplay", "0");
    if (parsed.startSeconds) qs.set("t", String(Math.floor(parsed.startSeconds)));
    return {
      provider: "bilibili",
      videoId: parsed.videoId,
      title: parsed.hintTitle || "哔哩哔哩 " + parsed.videoId,
      embedUrl: "https://player.bilibili.com/player.html?" + qs.toString(),
      canonicalUrl: parsed.canonicalUrl,
      width,
      height,
      aspectRatio,
      startSeconds: parsed.startSeconds,
    };
  }

  if (parsed.provider === "youtube" && parsed.videoId) {
    return {
      provider: "youtube",
      thumbnailUrl: "https://i.ytimg.com/vi/" + parsed.videoId + "/hqdefault.jpg",
      videoId: parsed.videoId,
      title: parsed.hintTitle || "YouTube " + parsed.videoId,
      embedUrl:
        "https://www.youtube.com/embed/" +
        parsed.videoId +
        "?enablejsapi=1&rel=0&modestbranding=1&playsinline=1" +
        (parsed.startSeconds ? "&start=" + Math.floor(parsed.startSeconds) : ""),
      canonicalUrl: parsed.canonicalUrl,
      width,
      height,
      aspectRatio,
      startSeconds: parsed.startSeconds,
    };
  }

  if (parsed.provider === "tiktok" && parsed.videoId) {
    return {
      provider: "tiktok",
      videoId: parsed.videoId,
      title: parsed.hintTitle || "TikTok " + parsed.videoId,
      embedUrl: "https://www.tiktok.com/player/v1/" + parsed.videoId + "?rel=0",
      canonicalUrl: parsed.canonicalUrl,
      width: 720,
      height: 1280,
      aspectRatio: 9 / 16,
    };
  }

  if (parsed.provider === "vimeo" && parsed.videoId) {
    return {
      provider: "vimeo",
      videoId: parsed.videoId,
      title: parsed.hintTitle || "Vimeo " + parsed.videoId,
      embedUrl:
        "https://player.vimeo.com/video/" +
        parsed.videoId +
        "?api=1&dnt=1" +
        (parsed.vimeoHash ? "&h=" + encodeURIComponent(parsed.vimeoHash) : ""),
      canonicalUrl: parsed.canonicalUrl,
      width,
      height,
      aspectRatio,
    };
  }

  return {
    provider: parsed.provider,
    title:
      parsed.hintTitle ||
      decodeURIComponent(new URL(parsed.canonicalUrl).pathname.split("/").pop() || "") ||
      new URL(parsed.canonicalUrl).hostname,
    canonicalUrl: parsed.canonicalUrl,
    width: 16,
    height: 9,
    aspectRatio: 16 / 9,
  };
}

export async function resolveVideoSource(raw: string, preferredPlatform = "auto"): Promise<VideoResolveResult> {
  const parsed = parseVideoInput(raw);
  if (!parsed) return { ok: false, success: false, errorCode: "INVALID_URL", error: "无法识别有效的视频链接" };
  validateVideoUrl(parsed.rawUrl);
  const fallback: VideoMeta = { ...buildFallbackMeta(parsed), originalUrl: parsed.rawUrl, platform: parsed.provider, urlType: parsed.urlType || (parsed.isShortUrl ? "SHORT_URL" : "VIDEO_URL") };
  if (["mp4", "webm", "hls"].includes(parsed.provider)) return { ok: true, success: true, meta: { ...fallback, playbackType: "direct", resolveStatus: "resolved" } };
  try {
    const res = await fetch("/api/video/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: raw, preferredPlatform }) });
    const j: any = await res.json();
    const success = j.success ?? j.ok;
    const provider = j.platform && j.platform !== "unknown" ? j.platform : j.meta?.provider || parsed.provider;
    const md = j.metadata || {};
    const legacyMeta = Object.fromEntries(Object.entries(j.meta || {}).filter(([, value]) => value !== null));
    const meta: VideoMeta = { ...fallback, ...legacyMeta, provider, platform: provider, originalUrl: j.originalUrl || parsed.rawUrl, resolvedUrl: j.resolvedUrl || undefined, canonicalUrl: j.canonicalUrl || j.meta?.canonicalUrl || fallback.canonicalUrl, videoId: j.videoId || j.meta?.videoId || fallback.videoId, title: md.title || j.meta?.title || fallback.title, coverUrl: md.coverUrl || j.meta?.coverUrl || j.meta?.thumbnailUrl, thumbnailUrl: md.coverUrl || j.meta?.thumbnailUrl, author: md.author || undefined, authorAvatar: md.authorAvatar || undefined, publishedAt: md.publishedAt || undefined, duration: md.duration ?? j.meta?.duration ?? undefined, embedUrl: j.playback?.embedUrl || j.meta?.embedUrl || undefined, playbackType: j.playback?.type || (j.meta?.embedUrl ? "iframe" : "external"), resolveStatus: j.status || (success ? "resolved" : "failed"), resolvedAt: j.resolvedAt ?? undefined, urlType: j.urlType || fallback.urlType, errorCode: j.errorCode || undefined };
    for (const key of Object.keys(meta)) {
      if ((meta as any)[key] === null) (meta as any)[key] = undefined;
    }
    if (meta.embedUrl) meta.embedUrl = validateEmbedUrl(provider, meta.embedUrl);
    if (success) {
      const cover = await fetchAndCacheCover({ originalCoverUrl: j.thumbnail?.originalCoverUrl || meta.coverUrl || meta.thumbnailUrl, serverThumbnail: j.thumbnail || (j.coverDataUrl ? { dataUrl: j.coverDataUrl } : undefined), coverSource: j.thumbnail?.source });
      Object.assign(meta, Object.fromEntries(Object.entries(cover).filter(([, value]) => value !== null)));
      if (meta.coverWidth && meta.coverHeight) meta.aspectRatio = meta.coverWidth / meta.coverHeight;
      return { ...j, ok: true, success: true, meta, coverDataUrl: cover.coverDataUrl || j.coverDataUrl };
    }
    return { ...j, ok: false, success: false, errorCode: j.errorCode || "METADATA_UNAVAILABLE", error: j.error || "视频信息获取失败", originalUrl: meta.originalUrl, userAction: "请在浏览器打开原链接后重试，或使用原始链接插入", meta: { ...meta, playbackType: "external" } };
  } catch {
    if (!parsed.isShortUrl && fallback.embedUrl) return { ok: true, success: true, meta: { ...fallback, playbackType: "iframe", resolveStatus: "partial" } };
    return { ok: false, success: false, errorCode: "NETWORK_TIMEOUT", error: "无法连接视频解析服务或解析响应无效", originalUrl: parsed.rawUrl, userAction: "请检查服务连接，或在浏览器打开原链接后重试", meta: { ...fallback, playbackType: "external", resolveStatus: "failed", errorCode: "NETWORK_TIMEOUT" } };
  }
}

export async function fetchVideoCoverDataUrl(thumbnailUrl: string): Promise<string | undefined> {
  try {
    const url = new URL(thumbnailUrl);
    if (url.protocol !== "https:" || url.username || url.password) return undefined;
    const response = await fetch("/api/video/cover?url=" + encodeURIComponent(url.href));
    if (!response.ok) return undefined;
    const result = await response.json();
    return result.ok && typeof result.dataUrl === "string" && /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(result.dataUrl) ? result.dataUrl : undefined;
  } catch { return undefined; }
}
