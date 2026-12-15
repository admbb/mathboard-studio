import clip from "polygon-clipping";
import { createImageElement } from "../src/core/elementFactory";
import { modify, tx, meta } from "./model";
const rotate = (p, e) => {
  const c = Math.cos(e.angle),
    s = Math.sin(e.angle),
    x = p[0] - e.width / 2,
    y = p[1] - e.height / 2;
  return [
    e.x + e.width / 2 + c * x - s * y,
    e.y + e.height / 2 + s * x + c * y,
  ];
};
const bounds = (e) =>
  [
    [0, 0],
    [e.width, 0],
    [e.width, e.height],
    [0, e.height],
  ].map((p) => rotate(p, e));
export const ink = (e) => e.type === "freedraw" || !!e.customData?.nbInk;
function shape(e, outline) {
  if (e.customData?.nbInk)
    return e.customData.nbInk.paths.map((poly) =>
      poly.map((r) =>
        r.map(([u, v]) => rotate([u * e.width, v * e.height], e)),
      ),
    );
  if (e.type === "freedraw") {
    const p = (outline || window.__mbNative.outline)(e);
    if (!p.length) return [];
    // Flatten native quadratic outline at quarter intervals.
    const line = [p[0]];
    for (let i = 0; i < p.length; i++) {
      const a = line.at(-1),
        b = p[i],
        d = p[(i + 1) % p.length],
        c = [(b[0] + d[0]) / 2, (b[1] + d[1]) / 2];
      for (let j = 1; j <= 4; j++) {
        const t = j / 4;
        line.push(
          [0, 1].map(
            (k) => a[k] * (1 - t) ** 2 + 2 * b[k] * t * (1 - t) + c[k] * t * t,
          ),
        );
      }
    }
    return [[line.map((a) => rotate(a, e))]];
  }
  if (e.type === "ellipse")
    return [
      [
        Array.from({ length: 48 }, (_, i) =>
          rotate(
            [
              (e.width * (1 + Math.cos((i * Math.PI) / 24))) / 2,
              (e.height * (1 + Math.sin((i * Math.PI) / 24))) / 2,
            ],
            e,
          ),
        ),
      ],
    ];
  if (e.type === "line" || e.type === "arrow")
    return e.points
      .slice(1)
      .map((p, i) =>
        capsule(
          rotate(e.points[i], e),
          rotate(p, e),
          Math.max(1, e.strokeWidth / 2),
        ),
      );
  return [[bounds(e)]];
}
export function capsule(a, b, r) {
  const theta = Math.atan2(b[1] - a[1], b[0] - a[0]),
    arr = [];
  for (const [p, k] of [
    [b, -1],
    [a, 1],
  ])
    for (let i = 0; i <= 12; i++) {
      const t = theta + (k * Math.PI) / 2 + (i * Math.PI) / 12;
      arr.push([p[0] + r * Math.cos(t), p[1] + r * Math.sin(t)]);
    }
  return [arr];
}
function area(polys) {
  return polys.reduce(
    (s, p) =>
      s +
      p.reduce(
        (t, r, i) =>
          t +
          (i ? -1 : 1) *
            Math.abs(
              r.reduce((n, [x, y], j) => {
                const a = r[(j + 1) % r.length];
                return n + x * a[1] - y * a[0];
              }, 0),
            ),
        0,
      ),
    0,
  );
}
function box(points) {
  let l = Infinity,
    t = Infinity,
    r = -Infinity,
    b = -Infinity;
  for (const [x, y] of points) {
    l = Math.min(l, x);
    t = Math.min(t, y);
    r = Math.max(r, x);
    b = Math.max(b, y);
  }
  return [l, t, r, b];
}
function vector(api, e, polys, color = e.strokeColor) {
  const [x, y, r, b] = box(polys.flat(2)),
    width = Math.max(0.01, r - x),
    height = Math.max(0.01, b - y);
  const paths = polys.map((p) =>
    p.map((r) => r.map(([a, c]) => [(a - x) / width, (c - y) / height])),
  );
  const data = e.customData?.nbInk || {
    points: e.points,
    pressures: e.pressures,
    simulatePressure: e.simulatePressure,
    strokeWidth: e.strokeWidth,
    originalColor: e.strokeColor,
  };
  const fill = /^#[0-9a-f]{3,8}$/i.test(color) ? color : "#1b1b1f";
  const d = polys
    .map((p) =>
      p
        .map(
          (r) =>
            "M" +
            r
              .map(([u, v]) => (u - x).toFixed(4) + " " + (v - y).toFixed(4))
              .join("L") +
            "Z",
        )
        .join(""),
    )
    .join("");
  if (d.length > 950000) throw Error("矢量片段过多，请分段处理");
  const { element, fileEntry } = createImageElement({
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      width +
      '" height="' +
      height +
      '" viewBox="0 0 ' +
      width +
      " " +
      height +
      '"><path fill="' +
      fill +
      '" fill-rule="evenodd" d="' +
      d +
      '"/></svg>',
    x,
    y,
    width,
    height,
    metadata: { ...e.customData, nbInk: { ...data, paths } },
  });
  api.addFiles([fileEntry]);
  return modify(e, {
    ...element,
    id: e.id,
    index: e.index,
    opacity: e.opacity,
    strokeWidth: e.strokeWidth,
    strokeColor: fill,
    groupIds: e.groupIds,
    frameId: e.frameId,
    version: e.version + 1,
  });
}
export function recolor(api, e, color) {
  return e.customData?.nbInk
    ? vector(api, e, shape(e), color)
    : modify(e, { strokeColor: color });
}
export function cells([l, t, r, b], pad, visit) {
  const i = Math.floor((l - pad) / 192),
    j = Math.floor((t - pad) / 192),
    u = Math.floor((r + pad) / 192),
    v = Math.floor((b + pad) / 192);
  if ((u - i + 1) * (v - j + 1) > 5000) return false;
  for (let x = i; x <= u; x++) for (let y = j; y <= v; y++) visit(x + ":" + y);
  return true;
}
function candidates(api, rect, filter, layer) {
  const bins = new Map(),
    wide = new Set(),
    list = [];
  for (const e of api.getSceneElements()) {
    if (
      meta(e) ||
      e.locked ||
      (layer !== "all" && (e.customData?.nbLayer || "student") !== layer) ||
      (filter === "ink" && !ink(e)) ||
      (filter === "math" &&
        !e.customData?.excalimath_latex &&
        !e.customData?.geogebra)
    )
      continue;
    list.push(e);
    if (
      !cells(box(bounds(e)), e.strokeWidth * 6, (k) => {
        if (!bins.has(k)) bins.set(k, []);
        bins.get(k).push(e);
      })
    )
      wide.add(e);
  }
  if (!cells(rect, 0, (k) => bins.get(k)?.forEach((e) => wide.add(e))))
    return list;
  return [...wide];
}
export function applyTool(api, points, opt) {
  const { mode, radius, filter, layer, contain } = opt;
  if (!points.length) return;
  const erase = mode === "pixel" || mode === "stroke";
  const [x, y, r, b] = box(points);
  const targets = candidates(
    api,
    [x - radius, y - radius, r + radius, b + radius],
    mode === "pixel" ? "ink" : filter,
    layer,
  );
  const hits = [],
    updates = new Map();
  let regions;
  if (erase) {
    const cuts =
      points.length === 1
        ? [capsule(points[0], points[0], radius)]
        : points.slice(1).map((p, i) => capsule(points[i], p, radius));
    regions = cuts.length === 1 ? [cuts[0]] : clip.union(...cuts);
  } else {
    if (points.length < 2) return;
    regions = [
      [
        mode === "rect"
          ? [
              [x, y],
              [r, y],
              [r, b],
              [x, b],
            ]
          : points,
      ],
    ];
  }
  for (const e of targets) {
    const paths = shape(e, api.outline);
    if (!paths.length) continue;
    const common = clip.intersection(paths, regions);
    if (!common.length || area(common) < 1e-7) continue;
    const remain =
      mode === "pixel" || contain ? clip.difference(paths, regions) : [];
    if (!erase) {
      if (!contain || !remain.length) hits.push(e);
      continue;
    }
    updates.set(
      e.id,
      remain.length && area(remain) > 0.001
        ? vector(api, e, remain)
        : modify(e, { isDeleted: true }),
    );
  }
  if (!erase)
    api.updateScene({
      appState: {
        selectedElementIds: Object.fromEntries(hits.map((e) => [e.id, true])),
        selectedGroupIds: {},
      },
      captureUpdate: "NEVER",
    });
  else if (updates.size) tx(api, updates, [], []);
  return erase ? updates.size : hits.length;
}
export function bindInk(api, opt, finish, error) {
  let active,
    points = [],
    overlay,
    ctx;
  const scene = (e) => {
    const s = api.getAppState();
    return [
      (e.clientX - s.offsetLeft) / s.zoom.value - s.scrollX,
      (e.clientY - s.offsetTop) / s.zoom.value - s.scrollY,
    ];
  };
  function cleanup() {
    overlay?.remove();
    active = null;
    points = [];
  }
  function down(e) {
    if (e.target.closest?.("#root .App-toolbar")) {
      cleanup();
      return;
    }
    if (
      e.target.closest?.("#root canvas") &&
      e.pointerType === "touch" &&
      active != null
    ) {
      cleanup();
      return;
    }
    if (
      !e.target.closest?.("#root canvas") ||
      e.button !== 0 ||
      active != null ||
      (e.pointerType === "touch" && opt.penOnly)
    )
      return;
    document.activeElement?.blur?.();
    e.preventDefault();
    e.stopImmediatePropagation();
    active = e.pointerId;
    points = [scene(e)];
    overlay = document.createElement("canvas");
    overlay.width = innerWidth;
    overlay.height = innerHeight;
    overlay.style = "position:fixed;inset:0;pointer-events:none;z-index:4";
    document.body.append(overlay);
    ctx = overlay.getContext("2d");
    ctx.strokeStyle = "#25787188";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = ["pixel", "stroke"].includes(opt.mode) ? opt.size : 2;
    ctx.beginPath();
    ctx.moveTo(e.clientX, e.clientY);
  }
  function move(e) {
    if (active !== e.pointerId) return;
    e.stopImmediatePropagation();
    const p = scene(e),
      last = points.at(-1),
      s = api.getAppState();
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) * s.zoom.value < 1.6) return;
    points.push(p);
    if (opt.mode === "rect") {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      const x = (points[0][0] + s.scrollX) * s.zoom.value + s.offsetLeft,
        y = (points[0][1] + s.scrollY) * s.zoom.value + s.offsetTop;
      ctx.strokeRect(x, y, e.clientX - x, e.clientY - y);
    } else {
      ctx.lineTo(e.clientX, e.clientY);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(e.clientX, e.clientY);
    }
  }
  function up(e) {
    if (active !== e.pointerId) return;
    move(e);
    e.stopImmediatePropagation();
    try {
      const n = applyTool(api, points, {
        ...opt,
        radius: opt.size / 2 / api.getAppState().zoom.value,
      });
      finish(n);
    } catch (ex) {
      error(ex.message);
    } finally {
      cleanup();
    }
  }
  const handlers = {
    pointerdown: down,
    pointermove: move,
    pointerup: up,
    pointercancel: cleanup,
    blur: cleanup,
  };
  for (const [k, f] of Object.entries(handlers))
    window.addEventListener(k, f, true);
  return () => {
    cleanup();
    for (const [k, f] of Object.entries(handlers))
      window.removeEventListener(k, f, true);
  };
}
