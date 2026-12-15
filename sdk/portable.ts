import { plugins, Resource, ObjectData, validate } from "./core";
export function download(body: string, mime: string, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([body], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function backup(list: Resource[]) {
  const urls = list
    .filter((r) => !r.asset)
    .map(({ url, title, type, bridge }) => ({ url, title, type, bridge }));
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
export async function restore(file: File): Promise<Resource[]> {
  if (!file.size || file.size > 1048576)
    throw Error("仅支持 1 MB 以内的链接清单");
  const v = JSON.parse(await file.text());
  if (
    v?.format !== "mathobject-links" ||
    v.schemaVersion !== 1 ||
    !Array.isArray(v.urls) ||
    v.urls.length > 500
  )
    throw Error("清单格式无效或超过 500 个链接");
  return v.urls.map((r) => {
    if (
      typeof r?.url !== "string" ||
      !plugins.has(r.type) ||
      typeof r.title !== "string" ||
      r.title.length > 96 ||
      r.asset
    )
      throw Error("清单包含不支持的资源");
    return {
      title: r.title,
      url: validate(r.url),
      type: r.type,
      bridge: r.bridge === true,
    };
  });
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
