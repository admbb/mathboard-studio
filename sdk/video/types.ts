import type { VideoCoverAssetMeta } from "./thumbnailProvider";
export type VideoUrlType = "SHORT_URL" | "VIDEO_URL" | "NOTE_URL" | "LIVE_URL" | "EMBED_URL" | "UNKNOWN_URL";
export type VideoPlaybackType = "iframe" | "direct" | "external";
export type VideoResolveStatus = "resolved" | "partial" | "restricted" | "failed";
export type VideoResolveErrorCode = "INVALID_URL" | "UNSUPPORTED_PLATFORM" | "SHORT_URL_EXPIRED" | "REDIRECT_LIMIT_EXCEEDED" | "REDIRECT_BLOCKED" | "NETWORK_TIMEOUT" | "PLATFORM_ACCESS_DENIED" | "CAPTCHA_REQUIRED" | "LOGIN_REQUIRED" | "VIDEO_NOT_FOUND" | "METADATA_UNAVAILABLE" | "EMBED_NOT_SUPPORTED";
export type VideoProviderId =
  | "kuaishou" | "xiaohongshu" | "wechat_channels"
  | "douyin"
  | "bilibili"
  | "youtube"
  | "tiktok"
  | "vimeo"
  | "mp4"
  | "webm"
  | "hls"
  | "local";

export interface VideoCapabilities {
  canPlayInline: boolean;
  canCapture: boolean;
  canReadProgress: boolean;
  canSeek: boolean;
  canControlPlayback: boolean;
  canFullscreen: boolean;
  canTimelineAnnotate: boolean;
}

export interface VideoMeta extends VideoCoverAssetMeta {
  coverAspectMode?: "auto" | "16:9" | "9:16" | "1:1"; coverDisplayMode?: "full" | "minimal" | "custom"; hideTitle?: boolean;
  originalUrl?: string; resolvedUrl?: string; platform?: VideoProviderId; coverUrl?: string; author?: string; authorAvatar?: string; publishedAt?: string; playbackType?: VideoPlaybackType; resolveStatus?: VideoResolveStatus; resolvedAt?: number; urlType?: VideoUrlType; errorCode?: VideoResolveErrorCode;
  provider: VideoProviderId;
  videoId?: string;
  title?: string;
  embedUrl?: string;
  canonicalUrl?: string;
  thumbnailUrl?: string;
  width?: number;
  height?: number;
  aspectRatio?: number;
  duration?: number;
  startSeconds?: number;
  apiSource?: string;
}

export interface ParsedVideoInput {
  urlType?: VideoUrlType; urls?: string[]; originalUrl?: string;
  provider: VideoProviderId;
  videoId?: string;
  canonicalUrl: string;
  rawUrl: string;
  hintTitle?: string;
  isShortUrl?: boolean;
  isPortraitHint?: boolean;
  startSeconds?: number;
  page?: number;
  vimeoHash?: string;
}

export interface VideoResolveResult {
  success?: boolean; status?: VideoResolveStatus; errorCode?: VideoResolveErrorCode | null; playback?: { type: VideoPlaybackType; embedUrl: string | null; playable: boolean }; originalUrl?: string; resolvedUrl?: string | null; hops?: any[]; userAction?: string;
  ok: boolean;
  coverDataUrl?: string;
  meta?: VideoMeta;
  error?: string;
}

export interface VideoPlayerHandle {
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  setMode(mode: "object" | "interactive" | "write"): void;
  snapshot?(): Promise<string>;
  getMediaElement?(): HTMLVideoElement | null;
  dispose(): void;
}

export type VideoObjectSpec = VideoMeta;
