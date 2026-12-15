export type VideoProviderId =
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

export interface VideoMeta {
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
