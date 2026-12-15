import { register, Context, Mode } from "./core";
import { set } from "idb-keyval";
import { uid } from "../notebook/model";
import { sha256Hex } from "./hash";
import { parseVideoInput } from "./video/providers";
import { mountVideoProvider } from "./video/player";

export function detect(url: string) {
  if (parseVideoInput(url)) return "video";
  const path = url.split(/[?#]/)[0].toLowerCase();
  if (/\.(gif|apng|png|jpe?g|webp|avif|svg)$/.test(path)) return "image";
  if (/\.(mp4|m4v|webm|ogv|mov)$/.test(path)) return "video";
  if (/\.(mp3|wav|m4a|oga|ogg|aac|flac)$/.test(path)) return "audio";
  if (/\.html?$/.test(path)) return "html";
  return "web";
}
export async function storeFile(f: File) {
  const type = detect(f.name);
  if (
    type === "web" ||
    !f.size ||
    f.size > (type === "video" ? 1024 : 128) * 1024 * 1024
  )
    throw Error(
      "请选择支持的单文件 HTML、图片或音视频，视频最大 1 GB，其他最大 128 MB",
    );
  if (!f.type.startsWith(type === "html" ? "text/html" : type + "/"))
    throw Error("文件格式与扩展名不一致");
  let asset = uid();
  if (f.size <= 16 * 1024 * 1024)
    asset = await sha256Hex(new Uint8Array(await f.arrayBuffer()));
  await set("mo:file:" + asset, f);
  return { title: f.name, url: "", asset, type };
}
function media(c: Context) {
  if (c.data.type === "video") {
    return mountVideoProvider({
      root: c.root,
      id: c.id,
      source: c.source,
      data: c.data,
      onSaveProgress: (t) => c.save(t),
      onReady: () => c.ready(),
      onError: (msg) => c.error(msg),
      onForceStop: () => c.onForceStop?.(),
    });
  }
  const image = c.data.type === "image";
  const el = image
    ? new Image()
    : document.createElement(c.data.type === "audio" ? "audio" : "video");
  function restore(value: unknown) {
    if (
      el instanceof HTMLMediaElement &&
      typeof value === "number" &&
      value >= 0 &&
      value < el.duration
    )
      el.currentTime = value;
  }
  if (el instanceof HTMLVideoElement && !c.source.startsWith("blob:")) {
    el.crossOrigin = "anonymous";
    el.onerror = () => {
      if (el.crossOrigin) {
        el.removeAttribute("crossorigin");
        el.src = c.source;
      } else c.error("无法播放，请核对地址与权限");
    };
  } else
    el.onerror = () => c.error("不能播放此资源，请检查链接、格式与访问权限");
  if (el instanceof HTMLMediaElement) {
    el.controls = true;
    el.preload = "metadata";
    el.setAttribute("playsinline", "");
    el.onloadedmetadata = () => {
      restore(c.data.state);
      c.ready();
    };
    el.onpause = el.onseeked = () => {
      if (
        Number.isFinite(el.currentTime) &&
        Math.abs(el.currentTime - Number(c.data.state || 0)) > 0.1
      )
        c.save(el.currentTime);
    };
  } else {
    el.referrerPolicy = "no-referrer";
    el.onload = c.ready;
  }
  el.src = c.source;
  c.root.append(el);
  return {
    async snapshot() {
      const canvas = document.createElement("canvas");
      canvas.width = 960;
      canvas.height = 540;
      const g = canvas.getContext("2d")!;
      const w =
          el instanceof HTMLImageElement
            ? el.naturalWidth
            : (el as HTMLVideoElement).videoWidth,
        h =
          el instanceof HTMLImageElement
            ? el.naturalHeight
            : (el as HTMLVideoElement).videoHeight;
      if (!w || !h) throw Error("资源未就绪");
      const k = Math.min(960 / w, 540 / h);
      g.fillStyle = "white";
      g.fillRect(0, 0, 960, 540);
      g.drawImage(
        el as HTMLVideoElement | HTMLImageElement,
        (960 - w * k) / 2,
        (540 - h * k) / 2,
        w * k,
        h * k,
      );
      return canvas.toDataURL("image/jpeg", 0.8);
    },
    pause() {
      if (el instanceof HTMLMediaElement) el.pause();
    },
    setMode(m: Mode) {
      el.inert = m === "write";
      if (el.inert && el instanceof HTMLMediaElement) el.pause();
    },
    getState() {
      if (el instanceof HTMLMediaElement) return el.currentTime;
    },
    setState: restore,
    reset() {
      restore(0);
    },
    dispose() {
      if (el instanceof HTMLMediaElement) {
        if (
          Number.isFinite(el.currentTime) &&
          Math.abs(el.currentTime - Number(c.data.state || 0)) > 0.1
        )
          c.save(el.currentTime);
        el.onpause = el.onseeked = null;
        el.pause();
      }
      el.onerror = null;
      el.removeAttribute("src");
      el.remove();
    },
  };
}
for (const [type, label] of Object.entries({
  image: "图片 / GIF / APNG",
  video: "视频",
  audio: "音频",
}))
  register({
    type,
    label,
    version: 1,
    capabilities: ["annotation", ...(type === "image" ? [] : ["playback"])],
    mount: media,
  });
