import { createImageElement } from "./src/core/elementFactory";
import { modify } from "./notebook/model";

const layer = (e) => e.customData?.nbLayer || "student";
const writable = (e) =>
  !e.locked &&
  !e.isDeleted &&
  !e.customData?.nbPage &&
  !e.boundElements?.length &&
  !e.startBinding &&
  !e.endBinding &&
  (e.type === "freedraw" ||
    e.type === "line" ||
    (e.type === "image" && e.customData?.nbInk));

export function captureTarget(elements, bounds) {
  const first = elements[0];
  if (
    !first ||
    !elements.every(
      (e) =>
        writable(e) && layer(e) === layer(first) && e.frameId === first.frameId,
    )
  )
    return null;
  return {
    ...bounds,
    sources: elements.map(({ id, version, versionNonce }) => ({
      id,
      version,
      versionNonce,
    })),
  };
}

export function replaceInk(api, target, tex, svg, width, height) {
  if (api.getAppState().viewModeEnabled) throw Error("当前白板只读");
  const scene = api.getSceneElementsIncludingDeleted(),
    byId = new Map(scene.map((e) => [e.id, e]));
  const originals = target.sources.map(({ id, version, versionNonce }) => {
    const e = byId.get(id);
    if (
      !e ||
      !writable(e) ||
      e.version !== version ||
      e.versionNonce !== versionNonce
    )
      throw Error("原笔迹已被修改，请重新选择并识别");
    return e;
  });
  const ids = new Set(originals.map((e) => e.id)),
    first = originals[0];
  const { left, right, top, bottom } = target;
  const factor = Math.min(
    Math.max(right - left, 16) / width,
    Math.max(bottom - top, 16) / height,
  );
  if (!(factor > 0 && Number.isFinite(factor))) throw Error("无法确定公式尺寸");
  const w = width * factor,
    h = height * factor;
  const { element, fileEntry } = createImageElement({
    svg,
    width: w,
    height: h,
    x: (left + right - w) / 2,
    y: (top + bottom - h) / 2,
    metadata: {
      excalimath_type: "equation",
      excalimath_source: "equation-panel",
      excalimath_latex: tex,
      nbLayer: layer(first),
    },
  });
  element.frameId = first.frameId;
  element.groupIds = (first.groupIds || []).filter((g) =>
    originals.every((e) => e.groupIds?.includes(g)),
  );
  // Keep the top stroke's stacking position. One native history item restores all strokes.
  const anchor = originals.at(-1).id;
  const elements = scene.flatMap((e) =>
    !ids.has(e.id)
      ? e
      : e.id === anchor
        ? [modify(e, { isDeleted: true }), element]
        : modify(e, { isDeleted: true }),
  );
  api.addFiles([fileEntry]);
  api.updateScene({
    elements,
    appState: {
      selectedElementIds: { [element.id]: true },
      selectedGroupIds: {},
    },
    captureUpdate: "IMMEDIATELY",
  });
}
