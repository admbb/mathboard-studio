import { createImageElement } from "../src/core/elementFactory";
export const mm = 96 / 25.4,
  pt = 96 / 72;
export const formats = {
  A3: [297, 420],
  A4: [210, 297],
  A5: [148, 210],
  B5: [176, 250],
  Letter: [215.9, 279.4],
  自定义: [210, 297],
};
export const papers = [
  "空白",
  "横线",
  "方格",
  "点阵",
  "坐标",
  "等轴测",
  "康奈尔",
  "数学作业",
];
export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
export const meta = (e) => e?.customData?.nbPage;
export const pages = (api) =>
  api
    .getSceneElements()
    .filter((e) => meta(e)?.schema === 1)
    .sort((a, b) => meta(a).order - meta(b).order || a.id.localeCompare(b.id));
export const selected = (api) =>
  api
    .getSceneElements()
    .filter((e) => !meta(e) && api.getAppState().selectedElementIds[e.id]);
export function modify(e, patch) {
  return {
    ...e,
    ...patch,
    version: e.version + 1,
    versionNonce: Math.floor(Math.random() * 2e9),
    updated: Date.now(),
  };
}
export function tx(
  api,
  updates,
  added = [],
  select,
  background = false,
  capture = "IMMEDIATELY",
) {
  if (api.getAppState().viewModeEnabled) throw Error("当前白板为只读");
  let rows = api.getSceneElementsIncludingDeleted().flatMap((e) => {
    const next = updates.get(e.id);
    // A freedraw and its clipped SVG have different history schemas.
    // Keep the tombstone and place the replacement at the same stack position.
    if (
      e.type === "freedraw" &&
      next?.type === "image" &&
      next.customData?.nbInk
    ) {
      return [
        modify(e, { isDeleted: true }),
        { ...next, id: uid(), index: null, version: 1 },
      ];
    }
    return next || e;
  });
  if (added.length)
    rows = background ? [...added, ...rows] : [...rows, ...added];
  const appState = select
    ? {
        selectedElementIds: Object.fromEntries(select.map((e) => [e.id, true])),
        selectedGroupIds: {},
      }
    : undefined;
  api.updateScene({ elements: rows, appState, captureUpdate: capture });
}
export function belongs(e, p) {
  const x = e.x + e.width / 2,
    y = e.y + e.height / 2;
  return (
    !meta(e) &&
    x >= p.x &&
    x <= p.x + p.width &&
    y >= p.y &&
    y <= p.y + p.height
  );
}
export const members = (api, p) =>
  api.getSceneElements().filter((e) => belongs(e, p));
export function paperSVG(w, h, s) {
  const step = mm * 6,
    m = Math.min(w / 3, h / 3, mm * s.margin),
    i = papers.indexOf(s.paper);
  const pat = [
    "",
    "M0 0H60",
    "M0 0H60M0 0V60",
    "",
    "M0 0H60M0 0V60",
    "M0 0L26 45M26 0L0 45M0 0V45",
    "M0 0H60",
    "M0 0H60",
  ][i];
  const lines =
    i === 4
      ? '<path d="M0 ' +
        h / 2 +
        "h" +
        w +
        "M" +
        w / 2 +
        " 0v" +
        h +
        '" stroke="#789097"/>'
      : i === 6
        ? '<path d="M' +
          w * 0.27 +
          " " +
          m +
          "V" +
          h * 0.78 +
          "M" +
          m +
          " " +
          h * 0.78 +
          "H" +
          (w - m) +
          '" stroke="#9aaeb4"/>'
        : i === 7
          ? '<path d="M' +
            m +
            " " +
            m +
            "H" +
            (w - m) +
            "M" +
            m +
            " " +
            (m + 52) +
            "H" +
            (w - m) +
            "M" +
            w / 2 +
            " " +
            (m + 52) +
            "V" +
            (h - m) +
            '" stroke="#9aaeb4"/>'
          : "";
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    w +
    '" height="' +
    h +
    '" viewBox="0 0 ' +
    w +
    " " +
    h +
    '"><defs><pattern id="p" patternUnits="userSpaceOnUse" width="' +
    (i === 5 ? 26 : step) +
    '" height="' +
    (i === 5 ? 45 : i === 7 ? step * 2 : step) +
    '">' +
    (i === 3
      ? '<circle cx="2" cy="2" r="1.3" fill="#c3d2d6"/>'
      : '<path d="' +
        pat +
        '" stroke="#d6e1e4" fill="none" stroke-width="1.5"/>') +
    '</pattern></defs><rect x="1" y="1" width="' +
    (w - 2) +
    '" height="' +
    (h - 2) +
    '" fill="white" stroke="#bcc9cc" stroke-width="2"/><rect x="' +
    m +
    '" y="' +
    m +
    '" width="' +
    (w - 2 * m) +
    '" height="' +
    (h - 2 * m) +
    '" fill="url(#p)"/>' +
    lines +
    "</svg>"
  );
}
export function makePage(spec, width, height) {
  if (
    ![width, height].every((n) => Number.isFinite(n) && n >= 30 && n <= 12000)
  )
    throw Error("页面尺寸超出范围");
  const { element, fileEntry } = createImageElement({
    svg: paperSVG(width, height, spec),
    width,
    height,
    x: 0,
    y: 0,
    metadata: { nbPage: { ...spec, schema: 1 } },
  });
  return [{ ...element, locked: true }, fileEntry];
}
export function clones(items, dx, dy) {
  const ids = new Map(items.map((e) => [e.id, uid()])),
    groups = new Map(),
    remap = (g) => {
      if (!groups.has(g)) groups.set(g, uid());
      return groups.get(g);
    };
  return items.map((e) => ({
    ...e,
    x: e.x + dx,
    y: e.y + dy,
    id: ids.get(e.id),
    index: null,
    version: 1,
    updated: Date.now(),
    versionNonce: Math.floor(Math.random() * 2e9),
    groupIds: (e.groupIds || []).map(remap),
    ...(e.customData
      ? {
          customData: {
            ...e.customData,
            ...(e.customData.layoutGroup
              ? { layoutGroup: remap(e.customData.layoutGroup) }
              : {}),
          },
        }
      : {}),
    frameId: ids.get(e.frameId) || null,
    containerId: ids.get(e.containerId) || null,
    boundElements:
      e.boundElements
        ?.filter((t) => ids.has(t.id))
        .map((t) => ({ ...t, id: ids.get(t.id) })) || null,
    ...(e.type === "arrow" ? { startBinding: null, endBinding: null } : {}),
  }));
}
// A document occupies its own vertical strip. Positions are projections of page-local coordinates.
export function arrange(
  api,
  old,
  next,
  extra = [],
  removed = [],
  spread = false,
  rotate = [],
  capture = "IMMEDIATELY",
  transfer = new Map(),
) {
  const updates = new Map(transfer),
    added = [],
    all = api.getSceneElements(),
    known = new Map(old.map((p) => [p.id, p]));
  const start = old[0] || next[0];
  let x = start?.x || 0,
    y = start?.y || 0,
    rowH = 0;
  for (const p of removed)
    for (const e of [p, ...all.filter((o) => belongs(o, p))])
      updates.set(e.id, modify(e, { isDeleted: true }));
  next.forEach((p, i) => {
    const prev = known.get(p.id),
      turn = rotate.includes(p.id);
    const w = turn ? p.height : p.width,
      h = turn ? p.width : p.height;
    const patch = {
      x,
      y,
      width: w,
      height: h,
      customData: {
        ...p.customData,
        nbPage: {
          ...meta(p),
          order: i,
          spread,
          rotation: ((meta(p).rotation || 0) + (turn ? 90 : 0)) % 360,
        },
      },
    };
    if (!prev) added.push({ ...p, ...patch });
    else if (
      prev !== p ||
      turn ||
      prev.x !== x ||
      prev.y !== y ||
      meta(prev).order !== i ||
      meta(prev).spread !== spread
    )
      updates.set(p.id, modify(p, patch));
    if (prev && (turn || prev.x !== x || prev.y !== y)) {
      for (const e of all)
        if (belongs(e, prev)) {
          const dx = e.x + e.width / 2 - prev.x,
            dy = e.y + e.height / 2 - prev.y;
          updates.set(
            e.id,
            modify(e, {
              x: x + (turn ? prev.height - dy : dx) - e.width / 2,
              y: y + (turn ? dx : dy) - e.height / 2,
              angle: (e.angle + (turn ? Math.PI / 2 : 0)) % (2 * Math.PI),
            }),
          );
        }
    }
    for (const [id, contents] of extra)
      if (id === p.id) added.push(...clones(contents, x - p.x, y - p.y));
    rowH = Math.max(rowH, h);
    if (spread && i % 2 === 0) x += w + 38;
    else {
      x = start.x;
      y += rowH + 56;
      rowH = 0;
    }
  });
  tx(api, updates, added, [], true, capture);
}
export function focusPage(api, p, fit = "page") {
  const writing = document.body.dataset.writing === "true";
  if (!p) return;
  const s = api.getAppState(),
    z = Math.min(
      10,
      Math.max(
        0.1,
        typeof fit === "number"
          ? fit
          : Math.min(
              (s.width - 40) / p.width,
              fit === "width"
                ? 10
                : (s.height - (writing ? 28 : 154)) / p.height,
            ),
      ),
    );
  api.updateScene({
    appState: {
      scrollX: s.width / 2 / z - p.x - p.width / 2,
      scrollY:
        fit === "width"
          ? (writing ? 14 : 92) / z - p.y
          : s.height / 2 / z - p.y - p.height / 2 + (writing ? 0 : 28) / z,
      zoom: { value: z },
    },
    captureUpdate: "NEVER",
  });
}
export function range(t, len) {
  if (!t.trim()) return Array.from({ length: len }, (_, i) => i + 1);
  const list = [];
  for (const s of t.split(/[,，]/)) {
    const m = s.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m || +m[1] < 1 || +(m[2] || m[1]) > len || +m[1] > +(m[2] || m[1]))
      throw Error("页码超出范围，请使用 1,3-5 格式");
    for (let i = +m[1]; i <= +(m[2] || m[1]); i++) list.push(i);
  }
  return [...new Set(list)];
}
