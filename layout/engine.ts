import { modify, tx, uid } from "../notebook/model";
import { cells } from "../notebook/ink";
export type Box = { x: number; y: number; width: number; height: number };
export type Element = Box & {
  id: string;
  type: string;
  version: number;
  angle?: number;
  locked?: boolean;
  customData?: any;
  groupIds?: string[];
  [key: string]: any;
};
export const defaults = {
  margin: 36,
  gap: 20,
  rowGap: 24,
  space: 100,
  columns: 2,
  rows: 0,
  maxW: 700,
  maxH: 560,
  sort: "position",
  anchor: "selection",
  align: "center",
  paginate: true,
  snap: true,
  grid: false,
  threshold: 8,
  step: 20,
  structure: false,
  pushDown: false,
  reflow: false,
};
export type Settings = typeof defaults;
export const paper = {
  x: 0,
  y: 0,
  width: (210 * 96) / 25.4,
  height: (297 * 96) / 25.4,
};
export function normalize(raw: any): Settings {
  const c = { ...defaults };
  for (const [k, v] of Object.entries(defaults)) {
    const n = raw?.[k];
    if (typeof n !== typeof v) continue;
    if (typeof n === "number") {
      const [min, max] = {
        margin: [0, 200],
        gap: [0, 200],
        rowGap: [0, 200],
        space: [0, 600],
        columns: [1, 10],
        rows: [0, 20],
        maxW: [20, 4000],
        maxH: [20, 4000],
        threshold: [2, 24],
        step: [5, 200],
      }[k] || [0, 1000];
      if (Number.isFinite(n))
        c[k] = Math.min(max, Math.max(min, Math.round(n)));
    } else if (
      typeof n === "boolean" ||
      [
        v,
        "selection",
        "page",
        "safe",
        "key",
        "position",
        "stack",
        "time",
        "left",
        "center",
        "right",
      ].includes(n)
    )
      c[k] = n;
  }
  return c;
}
export function prefs() {
  try {
    return normalize(JSON.parse(localStorage.getItem("smart.layout") || "{}"));
  } catch {
    return { ...defaults };
  }
}
export const right = (b: Box) => b.x + b.width,
  bottom = (b: Box) => b.y + b.height;
export function bounds(e: Element): Box {
  const a = e.angle || 0,
    c = Math.abs(Math.cos(a)),
    s = Math.abs(Math.sin(a));
  const w = Math.max(0.01, c * e.width + s * e.height),
    h = Math.max(0.01, s * e.width + c * e.height);
  return {
    x: e.x + (e.width - w) / 2,
    y: e.y + (e.height - h) / 2,
    width: w,
    height: h,
  };
}
export function union(boxes: Box[]): Box {
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity;
  for (const a of boxes) {
    x = Math.min(x, a.x);
    y = Math.min(y, a.y);
    r = Math.max(r, right(a));
    b = Math.max(b, bottom(a));
  }
  return { x, y, width: r - x, height: b - y };
}
export const inset = (b: Box, m: number) => ({
  x: b.x + m,
  y: b.y + m,
  width: b.width - 2 * m,
  height: b.height - 2 * m,
});
export const hits = (a: Box, b: Box) =>
  a.x < right(b) - 0.01 &&
  a.y < bottom(b) - 0.01 &&
  right(a) > b.x + 0.01 &&
  bottom(a) > b.y + 0.01;
export class SpatialIndex {
  bins = new Map<string, Set<Box>>();
  wide = new Set<Box>();
  all: Box[] = [];
  constructor(boxes: Box[] = []) {
    for (const b of boxes) this.add(b);
  }
  add(b: Box) {
    this.all.push(b);
    if (
      !cells([b.x, b.y, right(b), bottom(b)], 0, (key) => {
        if (!this.bins.has(key)) this.bins.set(key, new Set());
        this.bins.get(key).add(b);
      })
    )
      this.wide.add(b);
  }
  query(b: Box) {
    const result = new Set(this.wide);
    const ok = cells([b.x, b.y, right(b), bottom(b)], 0, (k) =>
      this.bins.get(k)?.forEach((v) => result.add(v)),
    );
    return (ok ? [...result] : this.all).filter((a) => hits(a, b));
  }
}
export function findSpace(index: SpatialIndex, b: Box, limits: Box, gap = 12) {
  if (b.width > limits.width + 0.01 || b.height > limits.height + 0.01)
    return null;
  let y = limits.y;
  while (y + b.height <= bottom(limits) + 0.01) {
    const test = { ...b, x: limits.x + (limits.width - b.width) / 2, y };
    const overlap = index.query(inset(test, -gap));
    if (!overlap.length) return test;
    const next = Math.max(...overlap.map(bottom)) + gap;
    if (next <= y) return null;
    y = next;
  }
  return null;
}
export function blockId(e: Element) {
  return e.groupIds?.at(-1) || e.customData?.layoutGroup || e.id;
}
export function groups(scene: Element[], ids: string[]) {
  const selected = new Set(ids),
    keys = new Set(scene.filter((e) => selected.has(e.id)).map(blockId));
  const map = new Map<string, Element[]>();
  for (const e of scene) {
    const k = blockId(e);
    if (!keys.has(k)) continue;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(e);
  }
  return [...map.values()].map((items) => ({
    items,
    b: union(items.map(bounds)),
    fixed: items.some(
      (e) =>
        e.locked ||
        e.customData?.nbPage ||
        e.frameId ||
        e.type === "frame" ||
        e.containerId ||
        e.boundElements?.length ||
        e.startBinding ||
        e.endBinding,
    ),
    resize: items.length === 1 && items[0].type === "image",
  }));
}
export const operations = {
  left: "左对齐",
  cx: "水平居中",
  right: "右对齐",
  top: "顶对齐",
  cy: "垂直居中",
  bottom: "底对齐",
  center: "页面居中",
  dx: "水平等距",
  dy: "垂直等距",
  width: "统一宽度",
  height: "统一高度",
  fitW: "适应页宽",
  fitH: "适应页高",
  fit: "适应页面",
  original: "恢复尺寸",
  column: "单列",
  row: "单行",
  double: "双列",
  triple: "三列",
  grid: "网格",
  masonry: "瀑布流",
  notes: "上图下文",
  leftNotes: "左图右解",
  story: "分镜",
  single: "每页一图",
  eqAlign: "公式等号对齐",
  link: "关联为整体",
  unlink: "解除关联",
};
export const flowOps = [
  "column",
  "row",
  "double",
  "triple",
  "grid",
  "masonry",
  "notes",
  "leftNotes",
  "story",
  "single",
];
export const sizeOps = ["width", "height", "fitW", "fitH", "fit", "original"];
export type Result = {
  changes: Map<string, Element>;
  pages: Map<string, number>;
  skipped: number;
  blocks: Box[];
  warnings: number;
  reflow?: boolean;
  margin?: number;
  rowGap?: number;
};

export function estimateEqualsRatio(tex: string): number {
  if (!tex || typeof tex !== "string") return 0.5;
  let depth = 0;
  let splitIdx = -1;
  let opLen = 1;
  const relCmds = ["\\leq", "\\geq", "\\neq", "\\approx", "\\equiv", "\\le", "\\ge", "\\ne"];
  for (let i = 0; i < tex.length; i++) {
    const ch = tex[i];
    if (ch === "{") depth++;
    else if (ch === "}") depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      if (ch === "=" || ch === "<" || ch === ">") {
        splitIdx = i;
        opLen = 1;
        break;
      }
      if (ch === "\\") {
        const hit = relCmds.find((cmd) => tex.startsWith(cmd, i));
        if (hit && !/[a-zA-Z]/.test(tex[i + hit.length] || "")) {
          splitIdx = i;
          opLen = hit.length;
          break;
        }
      }
    }
  }
  if (splitIdx < 0) return 0.5;
  const weight = (s: string) =>
    Math.max(
      1,
      s
        .replace(/\\(?:d|t)?frac\s*/g, "")
        .replace(/\\(?:left|right|sqrt|cdot|times|pm|mp|quad|qquad|,|;|!)/g, " ")
        .replace(/\\[a-zA-Z]+/g, "xx")
        .replace(/[{}^_\s\\]/g, "").length,
    );
  const leftW = weight(tex.slice(0, splitIdx));
  const rightW = weight(tex.slice(splitIdx + opLen));
  return Math.max(0.15, Math.min(0.85, (leftW + 0.5) / (leftW + rightW + 1)));
}
export function plan(
  scene: Element[],
  ids: string[],
  op: string,
  c: Settings,
  page: Box,
  paged: boolean,
  key?: string,
): Result {
  const all = groups(scene, ids);
  const moving = all.filter((g) => !g.fixed);
  if (!moving.length) throw Error("请选择可移动对象，锁定及绑定对象已保护");
  const changes = new Map<string, Element>(),
    pages = new Map<string, number>(),
    blocks: Box[] = [];
  const safe = inset(page, c.margin);
  if (safe.width < 1 || safe.height < 1) throw Error("请减小页边距");
  const selection = union(all.map((g) => g.b)),
    ref = all.find((g) => g.items.some((e) => e.id === key)) || all[0];
  const anchor =
    c.anchor === "page"
      ? page
      : c.anchor === "safe"
        ? safe
        : c.anchor === "key"
          ? ref.b
          : selection;
  const active = new Set(moving.flatMap((g) => g.items.map((e) => e.id)));
  const fixed = scene.filter((e) => !active.has(e.id) && !e.customData?.nbPage);
  const hardFixed = fixed.filter(
    (e) =>
      e.locked ||
      e.frameId ||
      e.boundElements?.length ||
      e.startBinding ||
      e.endBinding,
  );
  const softFixed = fixed.filter((e) => !hardFixed.includes(e));
  const flowObstacles = new SpatialIndex(
    (c.pushDown && flowOps.includes(op) ? hardFixed : fixed).map((e) =>
      inset(bounds(e), e.type === "freedraw" ? e.strokeWidth * -2 : 0),
    ),
  );
  const obstacles = new SpatialIndex(
    fixed.map((e) =>
      inset(bounds(e), e.type === "freedraw" ? e.strokeWidth * -2 : 0),
    ),
  );
  let warnings = 0;
  const placed = new Map<number, SpatialIndex>();
  function place(
    g: (typeof moving)[number],
    x: number,
    y: number,
    k = 1,
    p = 0,
  ) {
    const b = { x, y, width: g.b.width * k, height: g.b.height * k };
    if (![x, y, k].every(Number.isFinite) || k <= 0)
      throw Error("布局尺寸无效");
    if (
      paged &&
      (x < page.x - 0.01 ||
        y < page.y - 0.01 ||
        right(b) > right(page) + 0.01 ||
        bottom(b) > bottom(page) + 0.01)
    )
      throw Error("排版超出纸面，请缩小尺寸或开启分页");
    if (!p && obstacles.query(b).length) warnings++;
    if (!placed.has(p)) placed.set(p, new SpatialIndex());
    const occupied = placed.get(p)!;
    if (occupied.query(b).length) warnings++;
    occupied.add(b);
    for (const e of g.items) {
      const patch: any = { x: x + (e.x - g.b.x) * k, y: y + (e.y - g.b.y) * k };
      if (k !== 1) {
        patch.width = e.width * k;
        patch.height = e.height * k;
        patch.customData = {
          ...e.customData,
          layoutOriginal: e.customData?.layoutOriginal || [e.width, e.height],
        };
      }
      changes.set(e.id, modify(e, patch));
      pages.set(e.id, p);
    }
    blocks.push({ ...b, ...{ p } });
  }
  if (op === "link" || op === "unlink") {
    const id = uid();
    if (op === "link" && moving.length < 2) throw Error("请至少选择两个对象");
    if (
      moving.some((g) =>
        g.items.some(
          (e) =>
            e.groupIds?.length && e.groupIds[0] !== e.customData?.layoutGroup,
        ),
      )
    )
      throw Error("请先用白板原生工具解组");
    for (const g of moving)
      for (const e of g.items) {
        changes.set(
          e.id,
          modify(e, {
            customData: {
              ...e.customData,
              layoutGroup: op === "link" ? id : null,
            },
            ...(!paged ? { groupIds: op === "link" ? [id] : [] } : {}),
          }),
        );
        pages.set(e.id, 0);
        blocks.push(bounds(e));
      }
  } else if (op === "dx" || op === "dy") {
    const axis = op === "dx" ? "x" : "y",
      dim = axis === "x" ? "width" : "height";
    if (moving.length < 3) throw Error("等距分布至少需要三个可移动对象");
    moving.sort((a, b) => a.b[axis] - b.b[axis]);
    const frame =
      c.anchor === "selection" || c.anchor === "key"
        ? union(moving.map((g) => g.b))
        : anchor;
    const gap =
      (frame[dim] - moving.reduce((a, g) => a + g.b[dim], 0)) /
      (moving.length - 1);
    if (gap < -0.01) throw Error("空间不足，请扩大选择范围或使用自动排列");
    let cursor = frame[axis];
    for (const g of moving) {
      place(g, axis === "x" ? cursor : g.b.x, axis === "y" ? cursor : g.b.y);
      cursor += g.b[dim] + gap;
    }
  } else if (op === "eqAlign") {
    if (
      moving.length < 2 ||
      moving.some(
        (g) =>
          g.items.length !== 1 ||
          typeof g.items[0].customData?.excalimath_latex !== "string",
      )
    )
      throw Error("公式等号对齐仅适用于两个及以上独立公式");
    moving.sort((a, b) => a.b.y - b.b.y || a.b.x - b.b.x);
    const refRatio = estimateEqualsRatio(ref.items[0].customData.excalimath_latex);
    const firstRatio = estimateEqualsRatio(
      moving[0].items[0].customData.excalimath_latex,
    );
    let eqX =
      c.anchor === "key"
        ? ref.b.x + ref.b.width * refRatio
        : c.anchor === "page" || c.anchor === "safe"
          ? safe.x + safe.width * 0.45
          : moving[0].b.x + moving[0].b.width * firstRatio;
    if (paged) {
      const minEqX = Math.max(
        ...moving.map(
          (g) =>
            page.x +
            g.b.width * estimateEqualsRatio(g.items[0].customData.excalimath_latex),
        ),
      );
      const maxEqX = Math.min(
        ...moving.map(
          (g) =>
            right(page) -
            g.b.width *
              (1 - estimateEqualsRatio(g.items[0].customData.excalimath_latex)),
        ),
      );
      if (minEqX <= maxEqX) eqX = Math.max(minEqX, Math.min(maxEqX, eqX));
    }
    let cursorY = Math.max(safe.y, moving[0].b.y);
    const totalH =
      moving.reduce((s, g) => s + g.b.height, 0) +
      (moving.length - 1) * c.rowGap;
    if (paged && cursorY + totalH > bottom(safe) + 0.01) {
      cursorY = Math.max(safe.y, bottom(safe) - totalH);
    }
    for (const g of moving) {
      const r = estimateEqualsRatio(g.items[0].customData.excalimath_latex);
      let x = eqX - g.b.width * r;
      if (paged) {
        x = Math.max(page.x, Math.min(right(page) - g.b.width, x));
      }
      place(g, x, cursorY);
      cursorY += g.b.height + c.rowGap;
    }
  } else if (op === "center") {
    // Translate the selection as one block so relative positions survive centering.
    const box = union(moving.map((g) => g.b));
    const dx = page.x + (page.width - box.width) / 2 - box.x;
    const dy = page.y + (page.height - box.height) / 2 - box.y;
    for (const g of moving) place(g, g.b.x + dx, g.b.y + dy);
  } else if (sizeOps.includes(op)) {
    if (moving.length > 1 && op.startsWith("fit"))
      throw Error("适应页面请单选，批量布局请用自动排列");
    if (moving.some((g) => !g.resize))
      throw Error("仅支持独立图片、公式和交互对象等比缩放。请排除笔迹和组合。");
    for (const g of moving) {
      const e = g.items[0],
        b = g.b,
        old = e.customData?.layoutOriginal;
      const k =
        op === "original"
          ? old
            ? old[0] / e.width
            : 1
          : op === "width"
            ? ref.b.width / b.width
            : op === "height"
              ? ref.b.height / b.height
              : op === "fitW"
                ? safe.width / b.width
                : op === "fitH"
                  ? safe.height / b.height
                  : Math.min(safe.width / b.width, safe.height / b.height);
      const x = op.startsWith("fit")
        ? safe.x + (safe.width - b.width * k) / 2
        : b.x;
      const y = op.startsWith("fit")
        ? safe.y + (safe.height - b.height * k) / 2
        : b.y;
      const clamp = (v, low, high) => Math.max(low, Math.min(v, high));
      place(
        g,
        paged ? clamp(x, page.x, right(page) - b.width * k) : x,
        paged ? clamp(y, page.y, bottom(page) - b.height * k) : y,
        k,
      );
    }
  } else if (flowOps.includes(op)) {
    if (c.sort === "position")
      moving.sort((a, b) => a.b.y - b.b.y || a.b.x - b.b.x);
    if (c.sort === "time")
      moving.sort(
        (a, b) =>
          (a.items[0].customData?.videoFrame?.time ?? Infinity) -
          (b.items[0].customData?.videoFrame?.time ?? Infinity),
      );
    const cols =
      op === "row"
        ? moving.length
        : op === "double" || op === "story"
          ? 2
          : op === "triple"
            ? 3
            : ["grid", "masonry"].includes(op)
              ? c.columns
              : 1;
    const step =
      op === "leftNotes"
        ? safe.width / 2
        : (safe.width - (cols - 1) * c.gap) / cols;
    const reserve =
      ["notes", "leftNotes", "story"].includes(op) || c.structure ? c.space : 0;
    const limit = op === "single" ? 1 : op === "story" ? 2 : c.rows;
    const heightCap = paged
      ? Math.min(
          c.maxH,
          (limit
            ? (safe.height - (limit - 1) * c.rowGap) / limit
            : safe.height) - reserve,
        )
      : c.maxH;
    if (step < 1 || heightCap < 1) throw Error("间距或预留空间过大");
    let p = 0,
      heights = Array(cols).fill(safe.y),
      used = 0;
    const next = () => {
      if (!paged || (!c.paginate && op !== "single"))
        throw Error("当前页面空间不足，请启用自动分页");
      p++;
      heights.fill(safe.y);
      used = 0;
    };
    for (const g of moving) {
      let col =
        op === "masonry" ? heights.indexOf(Math.min(...heights)) : used % cols;
      if (paged && limit && used >= limit * cols) {
        next();
        col = 0;
      }
      if (col === 0 && op !== "masonry") heights.fill(Math.max(...heights));
      const k = g.resize
        ? Math.min(step / g.b.width, c.maxW / g.b.width, heightCap / g.b.height)
        : 1;
      const w = g.b.width * k,
        h = g.b.height * k;
      if (!Number.isFinite(w + h) || w > step + 0.01 || h > heightCap + 0.01)
        throw Error("组合或笔迹无法自动缩小，请减少列数或调整选区");
      let dest;
      for (;;) {
        const x =
          safe.x +
          col * (step + c.gap) +
          (c.align === "left"
            ? 0
            : c.align === "right"
              ? step - w
              : (step - w) / 2);
        const y = heights[col];
        dest = { x, y, width: w, height: h + reserve };
        if (!p && (c.structure || paged)) {
          for (;;) {
            const near = flowObstacles.query(inset(dest, -4));
            if (!near.length) break;
            const nextY = Math.max(...near.map(bottom)) + 5;
            if (!Number.isFinite(nextY) || nextY <= dest.y) break;
            dest.y = nextY;
          }
        }
        if (!paged || bottom(dest) <= bottom(safe) + 0.01) break;
        if (p > 0 && !used) throw Error("对象超出空白页，请调整尺寸");
        next();
        col = 0;
      }
      place(g, dest.x, dest.y, k, p);
      heights[col] = bottom(dest) + c.rowGap;
      used++;
    }
    if (c.pushDown && softFixed.length) {
      const p0Blocks = blocks.filter((b: any) => !b.p);
      if (p0Blocks.length) {
        const flowIdx = new SpatialIndex(p0Blocks);
        const softMap = new Map<string, Element[]>();
        for (const e of softFixed) {
          const k = blockId(e);
          if (!softMap.has(k)) softMap.set(k, []);
          softMap.get(k).push(e);
        }
        const softGroups = [...softMap.values()]
          .map((items) => ({ items, b: union(items.map(bounds)) }))
          .sort((a, b) => a.b.y - b.b.y);
        let minTriggerY = Infinity;
        let shiftDown = 0;
        for (const sg of softGroups) {
          const hitFlow = flowIdx.query(inset(sg.b, -4));
          if (hitFlow.length) {
            minTriggerY = Math.min(minTriggerY, sg.b.y);
            const needed = Math.max(...hitFlow.map(bottom)) + c.rowGap - sg.b.y;
            shiftDown = Math.max(shiftDown, needed);
          }
        }
        if (shiftDown > 0) {
          for (const sg of softGroups) {
            if (sg.b.y < minTriggerY - 0.01) continue;
            if (paged && bottom(sg.b) + shiftDown > bottom(page) + 0.01)
              throw Error("向下推移后超出当前页，请关闭推移或开启自动分页");
            for (const e of sg.items) {
              changes.set(e.id, modify(e, { y: e.y + shiftDown }));
              pages.set(e.id, 0);
            }
          }
        }
      }
    }
  } else {
    for (const g of moving) {
      const b = g.b,
        t = anchor;
      const x =
        op === "left"
          ? t.x
          : op === "right"
            ? right(t) - b.width
            : op === "cx"
              ? t.x + (t.width - b.width) / 2
              : b.x;
      const y =
        op === "top"
          ? t.y
          : op === "bottom"
            ? bottom(t) - b.height
            : op === "cy"
              ? t.y + (t.height - b.height) / 2
              : b.y;
      place(g, x, y);
    }
  }
  return {
    changes,
    pages,
    blocks,
    skipped: all.length - moving.length,
    warnings,
    reflow: !!c.reflow,
    margin: c.margin,
    rowGap: c.rowGap,
  };
}
export function applyPlan(api: any, bookHost: any, r: Result, batch?: any[]) {
  if (api.getAppState().viewModeEnabled) throw Error("只读文档不可修改");
  if (!bookHost) {
    if (batch) api.addFiles(batch.map((row) => row.fileEntry));
    return tx(api, r.changes, batch ? [...r.changes.values()] : [], [
      ...r.changes.values(),
    ]);
  }
  const { book, page, commit, sheet } = bookHost;
  const pageIdx = book.pages.indexOf(page);
  const buckets = new Map<number, Element[]>();
  const first = [];
  for (const e of batch
    ? [...page.items, ...batch.map((row) => row.element)]
    : page.items) {
    const n = r.pages.get(e.id) || 0,
      next = r.changes.get(e.id) || e;
    if (!n) {
      first.push(next);
      continue;
    }
    if (!buckets.has(n)) buckets.set(n, []);
    buckets.get(n)!.push(next);
  }

  const pages = book.pages.slice();
  pages[pageIdx] = { ...page, items: first };
  const extra = [];
  let cursorPageIdx = pageIdx + 1;
  const sortedBuckets = [...buckets.entries()].sort((a, b) => a[0] - b[0]);

  for (const [, bucketItems] of sortedBuckets) {
    let placedIntoExisting = false;
    if (r.reflow) {
      const m = r.margin ?? 36;
      const gap = Math.max(6, r.rowGap ?? 24);
      while (cursorPageIdx < pages.length) {
        const candidate = pages[cursorPageIdx];
        const box = candidate.width && candidate.height
          ? { x: 0, y: 0, width: candidate.width, height: candidate.height }
          : paper;
        const safeBox = inset(box, m);
        const idx = new SpatialIndex(candidate.items.map(bounds));
        const bGroup = union(bucketItems.map(bounds));
        const slot = findSpace(idx, bGroup, safeBox, gap);
        if (slot) {
          const dx = slot.x - bGroup.x,
            dy = slot.y - bGroup.y;
          const updatedItems = bucketItems.map((it) => {
            const shifted = { ...it, x: it.x + dx, y: it.y + dy };
            return shifted.customData?.videoFrame
              ? {
                  ...shifted,
                  customData: {
                    ...shifted.customData,
                    videoFrame: {
                      ...shifted.customData.videoFrame,
                      pageId: candidate.id,
                    },
                  },
                }
              : shifted;
          });
          pages[cursorPageIdx] = {
            ...candidate,
            items: [...candidate.items, ...updatedItems],
          };
          cursorPageIdx++;
          placedIntoExisting = true;
          break;
        }
        cursorPageIdx++;
      }
    }
    if (!placedIntoExisting) {
      const target = sheet(page.paper);
      for (const next of bucketItems) {
        target.items.push(
          next.customData?.videoFrame
            ? {
                ...next,
                customData: {
                  ...next.customData,
                  videoFrame: {
                    ...next.customData.videoFrame,
                    pageId: target.id,
                  },
                },
              }
            : next,
        );
      }
      extra.push(target);
    }
  }

  if (extra.length) {
    pages.splice(pageIdx + 1, 0, ...extra);
  }
  commit(
    {
      ...book,
      pages,
      active: first.some((e) => r.changes.has(e.id))
        ? page.id
        : extra[0]?.id || book.pages[pageIdx + 1]?.id || page.id,
    },
    first.filter((e) => r.changes.has(e.id)).map((e) => e.id),
  );
}
