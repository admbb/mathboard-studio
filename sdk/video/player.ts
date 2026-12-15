import type { ObjectData } from "../core";
import type { VideoMeta, VideoPlayerHandle, VideoProviderId } from "./types";
import { parseVideoInput, providerLabel } from "./providers";
import { iframeSecurityPolicy, validateEmbedUrl, validateVideoUrl } from "./security";
import { notifyPlay, registerPlayer } from "./playbackManager";

export interface MountVideoOptions {
  root: HTMLElement;
  id: string;
  source: string;
  data: Partial<ObjectData> & { state?: unknown };
  onTimeUpdate?: (time: number, duration?: number) => void;
  onSaveProgress?: (time: number) => void;
  onReady?: (info: { duration?: number; width?: number; height?: number }) => void;
  onError?: (msg: string) => void;
  onForceStop?: () => void;
}

function captureElementFrame(el: HTMLVideoElement): string {
  const w = el.videoWidth;
  const h = el.videoHeight;
  if (!w || !h) throw Error("资源未就绪");
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 540;
  const g = canvas.getContext("2d")!;
  const k = Math.min(960 / w, 540 / h);
  g.fillStyle = "white";
  g.fillRect(0, 0, 960, 540);
  g.drawImage(el, (960 - w * k) / 2, (540 - h * k) / 2, w * k, h * k);
  return canvas.toDataURL("image/jpeg", 0.8);
}

function resolveEffectiveMeta(opts: MountVideoOptions): {
  provider: VideoProviderId;
  meta?: VideoMeta;
  src: string;
} {
  if (opts.data.asset || opts.source.startsWith("blob:")) {
    return { provider: "local", src: opts.source };
  }
  const meta = opts.data.video;
  if (meta) {
    if (["douyin", "bilibili", "youtube", "tiktok", "vimeo"].includes(meta.provider)) {
      if (!meta.embedUrl) {
        throw Error("缺少官方播放器地址，请点击「外部打开原视频」查看");
      }
      return {
        provider: meta.provider,
        meta,
        src: validateEmbedUrl(meta.provider, meta.embedUrl),
      };
    }
    return {
      provider: meta.provider,
      meta,
      src: validateVideoUrl(meta.canonicalUrl || opts.source),
    };
  }
  const parsed = parseVideoInput(opts.source);
  if (parsed && parsed.provider !== "mp4" && parsed.provider !== "webm" && parsed.provider !== "hls") {
    throw Error("该平台链接尚未完成解析，请先解析或使用外部打开");
  }
  return {
    provider: parsed?.provider || "mp4",
    src: validateVideoUrl(opts.source),
  };
}

function mountHtmlVideo(
  opts: MountVideoOptions,
  provider: VideoProviderId,
  src: string,
): VideoPlayerHandle {
  const el = document.createElement("video");
  el.controls = true;
  el.preload = "metadata";
  try {
    const poster = new URL(opts.data.video?.thumbnailUrl || "");
    if (poster.protocol === "https:" && !poster.username && !poster.password) el.poster = poster.href;
  } catch {}
  el.setAttribute("playsinline", "");
  if (!src.startsWith("blob:")) el.crossOrigin = "anonymous";

  let hlsInstance: any = null;
  let disposed = false;
  let lastSaved = Number(opts.data.state) || 0;

  function restore(value: unknown) {
    if (
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0 &&
      (!Number.isFinite(el.duration) || value < el.duration)
    ) {
      el.currentTime = value;
    }
  }

  const unregister = registerPlayer(opts.id, () => {
    if (!el.paused) el.pause();
  });

  el.onplay = () => notifyPlay(opts.id);
  el.onloadedmetadata = () => {
    restore(opts.data.state);
    opts.onReady?.({
      duration: Number.isFinite(el.duration) ? el.duration : 0,
      width: el.videoWidth || undefined,
      height: el.videoHeight || undefined,
    });
  };
  el.ontimeupdate = () => {
    opts.onTimeUpdate?.(
      el.currentTime,
      Number.isFinite(el.duration) ? el.duration : 0,
    );
  };
  const saveProgress = () => {
    if (
      Number.isFinite(el.currentTime) &&
      Math.abs(el.currentTime - lastSaved) > 0.1
    ) {
      lastSaved = el.currentTime;
      opts.onSaveProgress?.(el.currentTime);
    }
  };
  el.onpause = el.onseeked = () => {
    opts.onTimeUpdate?.(
      el.currentTime,
      Number.isFinite(el.duration) ? el.duration : 0,
    );
    saveProgress();
  };

  if (provider === "hls") {
    if (el.canPlayType("application/vnd.apple.mpegurl")) {
      el.onerror = () => opts.onError?.("无法加载 HLS 视频流，请核对地址或尝试外部打开");
      el.src = src;
    } else {
      import("hls.js")
        .then((mod) => {
          if (disposed) return;
          const Hls = mod.default || mod;
          if (!Hls?.isSupported?.()) {
            opts.onError?.("当前浏览器不支持 HLS 播放");
            return;
          }
          hlsInstance = new Hls({ enableWorker: false });
          hlsInstance.on(Hls.Events.ERROR, (_ev: unknown, errData: any) => {
            if (!errData?.fatal || disposed) return;
            if (errData.type === Hls.ErrorTypes.MEDIA_ERROR) {
              hlsInstance.recoverMediaError();
              return;
            }
            hlsInstance.destroy();
            hlsInstance = null;
            opts.onError?.("HLS 流加载失败（" + (errData.details || "网络或跨域限制") + "）");
          });
          hlsInstance.loadSource(src);
          hlsInstance.attachMedia(el);
        })
        .catch(() => {
          if (!disposed) opts.onError?.("HLS 解码器加载失败");
        });
    }
  } else {
    el.onerror = () => {
      if (el.crossOrigin && !src.startsWith("blob:")) {
        el.removeAttribute("crossorigin");
        el.src = src;
      } else {
        opts.onError?.("无法播放，请核对地址、格式或跨域权限");
      }
    };
    el.src = src;
  }

  opts.root.append(el);

  return {
    play() {
      notifyPlay(opts.id);
      el.play().catch(() => {});
    },
    pause() {
      el.pause();
    },
    seek(seconds: number) {
      if (Number.isFinite(seconds) && seconds >= 0) el.currentTime = seconds;
    },
    getCurrentTime() {
      return Number.isFinite(el.currentTime) ? el.currentTime : 0;
    },
    getDuration() {
      return Number.isFinite(el.duration) ? el.duration : 0;
    },
    setMode(mode) {
      el.inert = mode === "write";
      if (el.inert) el.pause();
    },
    async snapshot() {
      return captureElementFrame(el);
    },
    getMediaElement() {
      return el;
    },
    dispose() {
      disposed = true;
      unregister();
      saveProgress();
      el.onplay = el.onloadedmetadata = el.ontimeupdate = el.onpause = el.onseeked = el.onerror = null;
      if (hlsInstance) {
        try {
          hlsInstance.destroy();
        } catch {}
        hlsInstance = null;
      }
      el.pause();
      el.removeAttribute("src");
      el.remove();
    },
  };
}

function mountEmbedIframe(
  opts: MountVideoOptions,
  provider: VideoProviderId,
  src: string,
  meta?: VideoMeta,
): VideoPlayerHandle {
  const iframe = document.createElement("iframe");
  iframe.title = meta?.title || opts.data.title || "在线视频播放器";
  const policy = iframeSecurityPolicy(provider);
  iframe.sandbox.value = policy.sandbox;
  iframe.allow = policy.allow;
  iframe.referrerPolicy = policy.referrerPolicy;
  iframe.setAttribute("allowfullscreen", "");

  let currentTime = Number(opts.data.state) || Number(meta?.startSeconds) || 0;
  let duration = Number(meta?.duration) || 0;
  let lastSaved = currentTime;
  let targetOrigin = "";
  try {
    targetOrigin = new URL(src).origin;
  } catch {}

  let effectiveSrc = src;
  if (provider === "youtube") {
    try {
      const u = new URL(src);
      u.searchParams.set("origin", window.location.origin);
      if (currentTime > 0 && !u.searchParams.get("start")) {
        u.searchParams.set("start", String(Math.floor(currentTime)));
      }
      effectiveSrc = u.href;
    } catch {}
  }

  const hasBridge = provider === "youtube" || provider === "vimeo";

  const sendCommand = (cmd: string, args: unknown = undefined) => {
    const win = iframe.contentWindow;
    if (!win || !targetOrigin) return;
    if (provider === "youtube") {
      win.postMessage(
        JSON.stringify({ event: "command", func: cmd, args: Array.isArray(args) ? args : args !== undefined ? [args] : [] }),
        targetOrigin,
      );
    } else if (provider === "vimeo") {
      win.postMessage(
        JSON.stringify({ method: cmd, value: args }),
        targetOrigin,
      );
    }
  };

  const pauseForOtherPlayer = () => {
    if (hasBridge) {
      sendCommand(provider === "youtube" ? "pauseVideo" : "pause");
    } else {
      opts.onForceStop?.();
    }
  };

  const unregister = registerPlayer(opts.id, pauseForOtherPlayer);
  if (!hasBridge) {
    // Non-controllable platform embeds play inside iframe when active; reserve active slot immediately.
    notifyPlay(opts.id);
  }

  let settled = false;
  let external: VideoPlayerHandle | undefined;
  const loadTimer = window.setTimeout(() => {
    if (!settled) {
      opts.onError?.("官方播放器响应较慢，可能是网络或平台防盗链限制");
    }
  }, 15000);

  const onMessage = (ev: MessageEvent) => {
    if (!hasBridge || ev.source !== iframe.contentWindow) return;
    let msg: any = ev.data;
    if (typeof msg === "string") {
      try {
        msg = JSON.parse(msg);
      } catch {
        return;
      }
    }
    if (!msg || typeof msg !== "object") return;

    if (provider === "youtube") {
      if (msg.event === "onReady") {
        settled = true;
        clearTimeout(loadTimer);
        opts.onReady?.({ duration });
      } else if (msg.event === "infoDelivery" && msg.info) {
        if (typeof msg.info.duration === "number" && msg.info.duration > 0) {
          duration = msg.info.duration;
        }
        if (typeof msg.info.currentTime === "number" && Number.isFinite(msg.info.currentTime)) {
          currentTime = msg.info.currentTime;
          opts.onTimeUpdate?.(currentTime, duration);
          if (Math.abs(currentTime - lastSaved) > 1.0) {
            lastSaved = currentTime;
            opts.onSaveProgress?.(currentTime);
          }
        }
        if (msg.info.playerState === 1) notifyPlay(opts.id);
        if (msg.info.playerState === 2) {
          lastSaved = currentTime;
          opts.onSaveProgress?.(currentTime);
        }
      } else if (msg.event === "onStateChange" && msg.info === 1) {
        notifyPlay(opts.id);
      }
    } else if (provider === "vimeo") {
      if (msg.event === "ready") {
        settled = true;
        clearTimeout(loadTimer);
        sendCommand("addEventListener", "timeupdate");
        sendCommand("addEventListener", "play");
        sendCommand("addEventListener", "pause");
        sendCommand("getDuration");
        if (currentTime > 0) sendCommand("setCurrentTime", currentTime);
        opts.onReady?.({ duration });
      } else if (msg.method === "getDuration" && typeof msg.value === "number") {
        duration = msg.value;
      } else if (msg.event === "play") {
        notifyPlay(opts.id);
      } else if (msg.event === "pause") {
        lastSaved = currentTime;
        opts.onSaveProgress?.(currentTime);
      } else if (msg.event === "timeupdate" && msg.data) {
        if (typeof msg.data.duration === "number") duration = msg.data.duration;
        if (typeof msg.data.seconds === "number") {
          currentTime = msg.data.seconds;
          opts.onTimeUpdate?.(currentTime, duration);
          if (Math.abs(currentTime - lastSaved) > 1.0) {
            lastSaved = currentTime;
            opts.onSaveProgress?.(currentTime);
          }
        }
      }
    }
  };
  if (hasBridge) window.addEventListener("message", onMessage);

  iframe.onload = () => {
    settled = true;
    clearTimeout(loadTimer);
    if (provider === "youtube") {
      iframe.contentWindow?.postMessage(
        JSON.stringify({ event: "listening", id: opts.id }),
        targetOrigin || "*",
      );
    }
    opts.onReady?.({
      duration,
      width: meta?.width,
      height: meta?.height,
    });
  };
  iframe.onerror = () => {
    settled = true;
    clearTimeout(loadTimer);
    iframe.onload = iframe.onerror = null;
    iframe.remove();
    external = mountExternal(opts);
  };

  iframe.src = effectiveSrc;
  opts.root.append(iframe);

  return {
    play() {
      notifyPlay(opts.id);
      if (hasBridge) {
        sendCommand(provider === "youtube" ? "playVideo" : "play");
      }
    },
    pause() {
      if (hasBridge) {
        sendCommand(provider === "youtube" ? "pauseVideo" : "pause");
      } else {
        iframe.blur();
      }
    },
    seek(seconds: number) {
      if (!Number.isFinite(seconds) || seconds < 0) return;
      currentTime = seconds;
      if (provider === "youtube") sendCommand("seekTo", [seconds, true]);
      else if (provider === "vimeo") sendCommand("setCurrentTime", seconds);
    },
    getCurrentTime() {
      return currentTime;
    },
    getDuration() {
      return duration;
    },
    setMode(mode) {
      iframe.inert = mode === "write";
      iframe.style.pointerEvents = mode === "write" ? "none" : "auto";
      if (iframe.inert) iframe.blur();
    },
    dispose() {
      settled = true;
      clearTimeout(loadTimer);
      unregister();
      if (hasBridge) {
        window.removeEventListener("message", onMessage);
        if (Math.abs(currentTime - lastSaved) > 0.2) {
          opts.onSaveProgress?.(currentTime);
        }
      }
      external?.dispose();
      iframe.onload = iframe.onerror = null;
      iframe.src = "about:blank";
      iframe.remove();
    },
  };
}

function mountExternal(opts: MountVideoOptions): VideoPlayerHandle {
  const meta = opts.data.video;
  const root = document.createElement("div"); root.style.cssText = "display:flex;flex-direction:column;gap:12px;padding:20px;align-items:center;overflow:auto";
  const cover = meta?.coverUrl || meta?.thumbnailUrl;
  if (cover) { try { const img = document.createElement("img"); img.src = validateVideoUrl(cover); img.alt = "视频封面"; img.style.cssText = "max-width:100%;max-height:240px;object-fit:contain"; root.append(img); } catch {} }
  const title = document.createElement("strong"); title.textContent = meta?.title || opts.data.title || "视频"; root.append(title);
  const author = document.createElement("span"); author.textContent = [meta?.provider ? providerLabel(meta.provider) : "视频", meta?.author].filter(Boolean).join(" · "); root.append(author);
  try { const link = document.createElement("a"); link.href = validateVideoUrl(meta?.canonicalUrl || meta?.resolvedUrl || meta?.originalUrl || opts.source); link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = "外部打开原视频"; root.append(link); } catch {}
  if (meta?.originalUrl) { const text = document.createElement("small"); text.textContent = "原始链接：" + meta.originalUrl; text.style.overflowWrap = "anywhere"; root.append(text); }
  opts.root.append(root);
  return { play() {}, pause() {}, seek() {}, getCurrentTime: () => 0, getDuration: () => 0, setMode() {}, dispose() { root.remove(); } };
}

export function mountVideoProvider(opts: MountVideoOptions): VideoPlayerHandle {
  const v = opts.data.video;
  if (v && (v.playbackType === "external" || (!["local", "mp4", "webm", "hls"].includes(v.provider) && !v.embedUrl))) return mountExternal(opts);
  const { provider, meta, src } = resolveEffectiveMeta(opts);
  if (["local", "mp4", "webm", "hls"].includes(provider)) {
    return mountHtmlVideo(opts, provider, src);
  }
  return mountEmbedIframe(opts, provider, src, meta);
}
