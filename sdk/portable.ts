import { get, set } from "idb-keyval";
import { plugins, Resource, ObjectData, validate } from "./core";
import { sha256Hex } from "./hash";

export function download(body: string, mime: string, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([body], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function serializeResource(r: Resource) {
  return {
    url: r.url,
    title: r.title,
    type: r.type,
    bridge: r.bridge,
    ...(r.category ? { category: r.category } : {}),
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
  return rows.map((r) => {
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
    return {
      title: r.title,
      url: validate(r.url),
      type: r.type,
      bridge: r.bridge === true,
      ...(category ? { category } : {}),
    };
  });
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
  const { cover: _c, hasCover: _hc, ...cleanData } = d;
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
  const style = doc.createElement("style");
  style.textContent =
    "body{font:16px system-ui;margin:2vw auto;width:min(96vw,150vh)}section{position:relative;aspect-ratio:16/9}iframe,svg,img,video,audio{position:absolute;inset:0;border:none;width:100%;height:100%;object-fit:contain}svg{pointer-events:none}";
  doc.head.append(style);
  const a = doc.createElement("a");
  a.href = validate(d.url);
  a.referrerPolicy = "no-referrer";
  a.textContent = d.title + " · 外部打开";
  const view = doc.createElement("section");
  const el = doc.createElement(
    (
      { image: "img", video: "video", audio: "audio" } as Record<string, string>
    )[d.type] || "iframe",
  );
  el.setAttribute("sandbox", "allow-scripts");
  el.setAttribute(
    "allow",
    "microphone 'none'; camera 'none'; geolocation 'none'; clipboard-read 'none'; payment 'none'",
  );
  el.setAttribute("referrerpolicy", "no-referrer");
  el.setAttribute("credentialless", "");
  el.setAttribute("src", a.href);
  el.setAttribute("controls", "");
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
