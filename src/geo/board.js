import { set } from "idb-keyval";
import { createImageElement, svgToDataUrl } from "../core/elementFactory";
export const modes = {
  classic: "经典",
  geometry: "几何",
  graphing: "函数绘图",
  "3d": "三维",
};
export const origin =
  location.protocol === "https:"
    ? "https://192.168.100.82:5445"
    : "http://127.0.0.1:5003";
export function selected(board) {
  const ids = board.getAppState().selectedElementIds;
  const keys = Object.keys(ids).filter((id) => ids[id]);
  if (keys.length !== 1) return;
  const picked = [
    board.getSceneElementsMapIncludingDeleted().get(keys[0]),
  ].filter((e) => e && !e.isDeleted);
  if (
    picked.length === 1 &&
    picked[0].type === "image" &&
    picked[0].customData?.geogebra?.schema === 1
  )
    return picked[0];
}
export function validate(b64) {
  if (typeof b64 !== "string" || !/^UEsDB[A-Za-z0-9+/]+=*$/.test(b64))
    throw Error("构造文件不完整，请重新打开 .ggb。");
  if (b64.length > 2000000)
    throw Error("构造超过白板内嵌上限，请下载 .ggb 并精简素材后再插入。");
  return b64;
}
export function download(b64) {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([bytes], { type: "application/vnd.geogebra.file" }),
  );
  a.download = "GeoGebra-" + Date.now() + ".ggb";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export async function commit(board, target, mode, data) {
  const { b64, format, png, svg } = data;
  validate(b64);
  if (
    !["svg", "png"].includes(format) ||
    !(format === "svg" ? svg?.includes("<svg") : png?.startsWith("iVBOR"))
  )
    throw Error("未取得有效图像，请切换到绘图区重试。");
  const url =
    format === "svg" ? svgToDataUrl(svg) : "data:image/png;base64," + png;
  if (url.length > 5100000) throw Error("导出图过大，请缩小绘图区或更换格式。");
  const img = new Image();
  img.src = url;
  await img.decode();
  const s = board.getAppState(),
    els = board.getSceneElementsIncludingDeleted();
  const prev = target && els.find((e) => e.id === target.id && !e.isDeleted);
  if (
    target &&
    (!prev ||
      prev.fileId !== target.fileId ||
      prev.locked ||
      prev.customData?.geogebra?.b64 !== target.customData?.geogebra?.b64)
  )
    throw Error("原图已被更新、锁定或删除。请另存为新图。");
  if (s.viewModeEnabled) throw Error("白板处于只读模式。");
  const scale =
    Math.min(
      ((data.placement?.w || Infinity) * s.zoom.value) / img.width,
      ((data.placement?.h || Infinity) * s.zoom.value) / img.height,
      620 / img.width,
      440 / img.height,
      (s.width * 0.76) / img.width,
      (s.height * 0.72) / img.height,
    ) / s.zoom.value;
  const width = img.width * scale,
    height = img.height * scale;
  const metadata = {
    ...prev?.customData,
    geogebra: {
      schema: 1,
      mode,
      b64,
      format,
      viewport: data.viewport,
      credit: "Made with GeoGebra® https://www.geogebra.org",
    },
  };
  if (data.dynamic || prev?.customData?.geogebra?.dynamic) {
    const old = prev?.customData?.geogebra;
    const initial = old?.initial || crypto.randomUUID();
    const initialData = old?.initialData || old?.b64 || b64;
    Object.assign(metadata.geogebra, { dynamic: true, initial, initialData });
    await set("gg-initial:" + initial, initialData);
    await set("gg-state:" + initial, b64);
  }
  const { element, fileEntry } = createImageElement({
    svg: svg || "",
    width,
    height,
    x:
      (data.placement?.x ?? s.width / 2 / s.zoom.value - s.scrollX) - width / 2,
    y:
      (data.placement?.y ?? s.height / 2 / s.zoom.value - s.scrollY) -
      height / 2,
    metadata,
  });
  fileEntry.mimeType = format === "svg" ? "image/svg+xml" : "image/png";
  fileEntry.dataURL = url;
  const live = board.getSceneElementsIncludingDeleted();
  if (prev && live.find((e) => e.id === prev.id)?.fileId !== prev.fileId)
    throw Error("构造已变更，请重新打开");
  const updated = prev
    ? {
        ...prev,
        fileId: fileEntry.id,
        status: "pending",
        version: prev.version + 1,
        versionNonce: element.versionNonce,
        updated: Date.now(),
        customData: metadata,
      }
    : element;
  board.addFiles([fileEntry]);
  board.updateScene({
    elements: prev
      ? live.map((e) => (e.id === prev.id ? updated : e))
      : [...live, updated],
    appState: {
      selectedElementIds: { [updated.id]: true },
      selectedGroupIds: {},
    },
    captureUpdate: "IMMEDIATELY",
  });
  return updated;
}
