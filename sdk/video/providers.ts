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

const PROVIDER_LABELS: Record<VideoProviderId, string> = {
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
  if (/(^|\.)(douyin|iesdouyin)\.com$/.test(host)) {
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
  if (host === "b23.tv") {
    return {
      provider: "bilibili",
      canonicalUrl: u.href,
      rawUrl: u.href,
      hintTitle,
      isShortUrl: true,
    };
  }
  if (/(^|\.)bilibili\.com$/.test(host)) {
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
  if (host === "youtu.be" || /(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(host)) {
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
  if (/(^|\.)tiktok\.com$/.test(host)) {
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
  if (/(^|\.)vimeo\.com$/.test(host)) {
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

export async function resolveVideoSource(raw: string): Promise<VideoResolveResult> {
  const parsed = parseVideoInput(raw);
  if (!parsed) {
    throw Error("未能识别为支持的视频平台或直链格式（支持抖音/B站/YouTube/TikTok/Vimeo/MP4/WebM/HLS）");
  }
  validateVideoUrl(parsed.canonicalUrl);

  if (["mp4", "webm", "hls"].includes(parsed.provider)) {
    return { ok: true, meta: buildFallbackMeta(parsed) };
  }

  try {
    const res = await fetch("/api/video/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: raw }),
    });
    if (res.status === 200) {
      const json = (await res.json()) as VideoResolveResult;
      if (json.ok && json.meta) {
        if (json.meta.embedUrl) {
          json.meta.embedUrl = validateEmbedUrl(json.meta.provider, json.meta.embedUrl);
        }
        return json;
      }
      return json;
    }
    if (res.status === 400 || res.status === 413 || res.status === 415) {
      const json = (await res.json().catch(() => ({}))) as VideoResolveResult;
      return { ok: false, error: json.error || "链接解析失败" };
    }
  } catch {}

  if (parsed.isShortUrl) {
    return {
      ok: false,
      error: "当前服务不支持短链接解析，请粘贴完整视频页面链接",
      meta: {
        provider: parsed.provider,
        canonicalUrl: parsed.canonicalUrl,
        title: parsed.hintTitle || providerLabel(parsed.provider) + " 短链接",
      },
    };
  }

  if (parsed.provider === "douyin") {
    return {
      ok: false,
      error: "无法连接服务端抖音官方接口（get_iframe_by_video），可先外部打开观看",
      meta: {
        provider: "douyin",
        videoId: parsed.videoId,
        canonicalUrl: parsed.canonicalUrl,
        title: parsed.hintTitle || "抖音视频 " + (parsed.videoId || ""),
        width: 720,
        height: 1280,
        aspectRatio: 9 / 16,
      },
    };
  }

  const meta = buildFallbackMeta(parsed);
  if (parsed.provider === "vimeo" && parsed.canonicalUrl) {
    try {
      const o = await fetch(
        "https://vimeo.com/api/oembed.json?url=" + encodeURIComponent(parsed.canonicalUrl),
      );
      if (o.ok) {
        const j = await o.json();
        if (j.title) meta.title = String(j.title).slice(0, 96);
        if (j.width > 0 && j.height > 0) {
          meta.width = j.width;
          meta.height = j.height;
          meta.aspectRatio = j.width / j.height;
        }
        if (Number(j.duration) > 0) meta.duration = Number(j.duration);
        if (/^https:\/\//i.test(String(j.thumbnail_url || ""))) {
          meta.thumbnailUrl = j.thumbnail_url;
        }
      }
    } catch {}
  }

  if (meta.embedUrl) validateEmbedUrl(meta.provider, meta.embedUrl);
  return { ok: true, meta };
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
