import type { VideoProviderId } from "./types";

export const WORKBENCH_HOSTS = new Set(["192.168.100.82", "127.0.0.1", "localhost"]);

export const WORKBENCH_PORTS = new Set([
  "5000",
  "5001",
  "5002",
  "5003",
  "5004",
  "5080",
  "5443",
  "5444",
  "5445",
  "5446",
]);

export const EMBED_HOST_WHITELIST: Record<string, Set<string>> = {
  douyin: new Set(["open.douyin.com"]),
  bilibili: new Set(["player.bilibili.com"]),
  youtube: new Set(["www.youtube.com", "www.youtube-nocookie.com"]),
  tiktok: new Set(["www.tiktok.com"]),
  vimeo: new Set(["player.vimeo.com"]),
};

export const SHORT_LINK_HOSTS = new Set([
  "v.kuaishou.com", "c.kuaishou.com", "xhslink.com",
  "v.douyin.com",
  "iesdouyin.com",
  "www.iesdouyin.com",
  "b23.tv",
  "vm.tiktok.com",
  "vt.tiktok.com",
  "m.tiktok.com",
]);

export function extractUrlFromShareText(raw: string): {
  url: string;
  hintTitle: string;
  urls: string[];
} {
  const text = String(raw || "").trim();
  if (!text) return { url: "", hintTitle: "", urls: [] };
  const match = /https?:\/\/[^\s<>"'`\u3000-\u303f\uff00-\uffef()[\]{}]+/i.exec(text);
  const url = match
    ? match[0].replace(/[.,;:!?'"\])}>，。！？；：”’】》]+$/g, "")
    : text;
  const bracket = /【([^】]{2,80})】/.exec(text)?.[1]?.trim() || "";
  const prefix = match
    ? text
        .slice(0, match.index)
        .replace(/^\s*[\d.]+\s+[A-Za-z0-9@/_:-]+\s+/, "")
        .replace(/复制此链接.*$/s, "")
        .replace(/长按复制.*$/s, "")
        .trim()
    : "";
  const hintTitle = (bracket || prefix)
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 96);
  const urls = Array.from(text.matchAll(/https?:\/\/[^\s<>"'`\u3000-\u303f\uff00-\uffef()\[\]{}]+/gi), m => m[0].replace(/[.,;:!?'"\])}>，。！？；：”’】》]+$/g, "")).filter(value => { try { const u = new URL(value); return u.hostname.includes(".") && !u.username && !u.password; } catch { return false; } });
  return { url: urls[0] || "", urls, hintTitle };
}

export function validateVideoUrl(raw: string, allowBlob = false): string {
  if (!raw || raw.length > 4096 || /[\u0000-\u001f]/.test(raw)) {
    throw Error("请输入完整链接");
  }
  if (allowBlob && raw.startsWith("blob:")) return raw;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw Error("请输入包含 https:// 或 http:// 的地址");
  }
  const host = u.hostname.toLowerCase();
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    (typeof location !== "undefined" && u.origin === location.origin) ||
    (WORKBENCH_HOSTS.has(host) && WORKBENCH_PORTS.has(u.port))
  ) {
    throw Error("不能嵌入工作台自身、含凭据或非网页链接");
  }
  if (typeof location !== "undefined" && location.protocol === "https:" && u.protocol === "http:") {
    throw Error("当前是安全页面，请使用 HTTPS 资源");
  }
  return u.href;
}

export function validateEmbedUrl(provider: VideoProviderId, raw: string): string {
  if (["mp4", "webm", "hls", "local"].includes(provider)) {
    return validateVideoUrl(raw, provider === "local");
  }
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw Error("无效的嵌入播放器地址");
  }
  const host = u.hostname.toLowerCase();
  const whitelist = EMBED_HOST_WHITELIST[provider];
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    !whitelist?.has(host)
  ) {
    throw Error("播放器地址不在安全白名单内：" + host);
  }
  if (provider === "douyin" && u.pathname !== "/player/video") {
    throw Error("抖音官方播放器路径无效");
  }
  if (provider === "bilibili" && u.pathname !== "/player.html") {
    throw Error("B站官方播放器路径无效");
  }
  if (provider === "youtube" && !u.pathname.startsWith("/embed/")) {
    throw Error("YouTube 官方播放器路径无效");
  }
  if (provider === "vimeo" && !u.pathname.startsWith("/video/")) {
    throw Error("Vimeo 官方播放器路径无效");
  }
  if (
    provider === "tiktok" &&
    !u.pathname.startsWith("/player/v1/") &&
    !u.pathname.startsWith("/embed/v2/")
  ) {
    throw Error("TikTok 官方播放器路径无效");
  }
  return u.href;
}

export function iframeSecurityPolicy(provider: VideoProviderId) {
  return {
    sandbox: "allow-scripts allow-same-origin allow-presentation",
    allow:
      "autoplay; encrypted-media; fullscreen; picture-in-picture; camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; display-capture 'none'; clipboard-read 'none'; clipboard-write 'none'",
    referrerPolicy:
      provider === "douyin" || provider === "bilibili"
        ? ("strict-origin-when-cross-origin" as ReferrerPolicy)
        : ("strict-origin-when-cross-origin" as ReferrerPolicy),
  };
}
