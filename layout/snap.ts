import { SpatialIndex, Box, bounds, inset, Settings, paper } from "./engine";

export type ManualGuide = { id?: string; axis: "x" | "y"; pos: number };

export function snapAngle(rad: number, stepDeg = 15) {
  const step = (stepDeg * Math.PI) / 180;
  const tol = (4 * Math.PI) / 180;
  const nearest = Math.round(rad / step) * step;
  return Math.abs(rad - nearest) <= tol ? nearest : rad;
}

export class DragSnap {
  index: SpatialIndex;
  held: [any, any] = [null, null];
  constructor(
    scene,
    ids,
    public config: Settings,
    public pageBox: Box = paper,
    public manualGuides: ManualGuide[] = [],
  ) {
    const selected = new Set(ids);
    this.index = new SpatialIndex(
      scene
        .filter((e) => !selected.has(e.id) && e.type !== "freedraw")
        .map(bounds),
    );
  }

  move(rect: Box, dx: number, dy: number, scale: number, off = false) {
    const raw = { ...rect, x: rect.x + dx, y: rect.y + dy },
      delta = [dx, dy],
      guides = [];
    const c = this.config;
    if (!c.snap || off) {
      this.held = [null, null];
      return { delta, guides };
    }
    const near = this.index.query(inset(raw, -120 / scale));
    for (let i = 0; i < 2; i++) {
      const axis = i ? "y" : "x",
        size = i ? "height" : "width",
        limitMin = this.pageBox[axis],
        limitMax = limitMin + this.pageBox[size],
        span = rect[size],
        pos = raw[axis],
        t = c.threshold / scale;
      let best = t,
        win = null;
      const test = (target, offset, label) => {
        const shift = target - (pos + offset);
        if (
          pos + shift < limitMin - 0.01 ||
          pos + shift + span > limitMax + 0.01
        )
          return;
        const same =
          this.held[i]?.target === target && this.held[i]?.offset === offset;
        const score = Math.abs(shift) - (same ? t * 0.5 : 0);
        if (score < best) {
          best = score;
          win = { axis, target, offset, shift, label };
        }
      };
      for (const a of [this.pageBox, inset(this.pageBox, c.margin), ...near]) {
        for (const f of [0, 0.5, 1])
          for (const g of [0, 0.5, 1])
            test(
              a[axis] + a[size] * f,
              span * g,
              f === 0.5 && g === 0.5 ? "中心" : "",
            );
      }
      for (const g of this.manualGuides) {
        if (g.axis !== axis) continue;
        for (const frac of [0, 0.5, 1])
          test(g.pos, span * frac, "参考线 " + Math.round(g.pos));
      }
      const before = near
        .filter((b) => b[axis] + b[size] <= pos + t)
        .reduce((n, b) => Math.max(n, b[axis] + b[size]), -Infinity);
      const after = near
        .filter((b) => b[axis] >= pos + span - t)
        .reduce((n, b) => Math.min(n, b[axis]), Infinity);
      const gap = (after - before - span) / 2;
      if (gap > 0 && Number.isFinite(gap))
        test(before + gap, 0, "等距 " + Math.round(gap));
      if (c.grid)
        test(
          limitMin + Math.round((pos - limitMin) / c.step) * c.step,
          0,
          "网格",
        );
      this.held[i] = win;
      if (win) {
        delta[i] += win.shift;
        guides.push(win);
      }
    }
    return { delta, guides };
  }

  snapResize(
    orig: Box,
    rawW: number,
    rawH: number,
    scale: number,
    corner = "se",
    off = false,
  ) {
    const ratio = orig.width / Math.max(1, orig.height);
    const ax = corner.includes("w") ? orig.x + orig.width : orig.x;
    const ay = corner.includes("n") ? orig.y + orig.height : orig.y;
    const maxW = corner.includes("w") ? ax - this.pageBox.x : this.pageBox.x + this.pageBox.width - ax;
    const maxH = corner.includes("n") ? ay - this.pageBox.y : this.pageBox.y + this.pageBox.height - ay;
    const clampW = (w) => Math.max(16, Math.min(w, maxW, maxH * ratio));
    const baseW = clampW(rawW);

    if (!this.config.snap || off) {
      const width = baseW,
        height = width / ratio;
      return {
        x: corner.includes("w") ? ax - width : ax,
        y: corner.includes("n") ? ay - height : ay,
        width,
        height,
        guides: [],
      };
    }

    const t = this.config.threshold / scale;
    const safe = inset(this.pageBox, this.config.margin);
    let bestDiff = t;
    let bestW = baseW;
    let bestGuides: any[] = [];

    const consider = (candW: number, guides: any[]) => {
      const clamped = clampW(candW);
      if (Math.abs(clamped - candW) > 0.5) return;
      const diff = Math.abs(candW - baseW);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestW = candW;
        bestGuides = guides;
      }
    };

    for (const b of this.index.all) {
      consider(b.width, [{ type: "size", axis: "x", target: ax, label: "等宽 " + Math.round(b.width) }]);
      consider(b.height * ratio, [{ type: "size", axis: "y", target: ay, label: "等高 " + Math.round(b.height) }]);
    }

    const xTargets = [
      { pos: corner.includes("w") ? safe.x : safe.x + safe.width, label: "边距" },
      ...this.manualGuides
        .filter((g) => g.axis === "x")
        .map((g) => ({ pos: g.pos, label: "参考线" })),
    ];
    for (const xt of xTargets) {
      const w = corner.includes("w") ? ax - xt.pos : xt.pos - ax;
      if (w >= 16) consider(w, [{ axis: "x", target: xt.pos, label: xt.label }]);
    }

    const yTargets = [
      { pos: corner.includes("n") ? safe.y : safe.y + safe.height, label: "边距" },
      ...this.manualGuides
        .filter((g) => g.axis === "y")
        .map((g) => ({ pos: g.pos, label: "参考线" })),
    ];
    for (const yt of yTargets) {
      const h = corner.includes("n") ? ay - yt.pos : yt.pos - ay;
      if (h >= 16 / ratio)
        consider(h * ratio, [{ axis: "y", target: yt.pos, label: yt.label }]);
    }

    const width = bestW;
    const height = width / ratio;
    return {
      x: corner.includes("w") ? ax - width : ax,
      y: corner.includes("n") ? ay - height : ay,
      width,
      height,
      guides: bestGuides,
    };
  }
}

export function paintGuides(
  ctx,
  scale,
  result,
  b,
  pageBox: Box = paper,
  manualGuides: ManualGuide[] = [],
) {
  ctx.save();
  ctx.lineWidth = 1.2 / scale;
  ctx.font = 12 / scale + "px system-ui";

  if (manualGuides.length) {
    ctx.strokeStyle = "#0ca6a2";
    ctx.fillStyle = "#087f7c";
    ctx.setLineDash([6 / scale, 4 / scale]);
    for (const g of manualGuides) {
      ctx.beginPath();
      if (g.axis === "x") {
        ctx.moveTo(g.pos, pageBox.y);
        ctx.lineTo(g.pos, pageBox.y + pageBox.height);
      } else {
        ctx.moveTo(pageBox.x, g.pos);
        ctx.lineTo(pageBox.x + pageBox.width, g.pos);
      }
      ctx.stroke();
    }
  }

  ctx.strokeStyle = "#df3c87";
  ctx.fillStyle = "#bd2168";
  ctx.setLineDash([]);
  for (const { target, axis, label, type } of result.guides || []) {
    if (type !== "size") {
      ctx.beginPath();
      if (axis === "x") {
        ctx.moveTo(target, pageBox.y);
        ctx.lineTo(target, pageBox.y + pageBox.height);
      } else {
        ctx.moveTo(pageBox.x, target);
        ctx.lineTo(pageBox.x + pageBox.width, target);
      }
      ctx.stroke();
    }
    ctx.fillText(
      label || Math.round(target) + "",
      axis === "x"
        ? Math.min(pageBox.x + pageBox.width - 75 / scale, target + 5 / scale)
        : pageBox.x + 8 / scale,
      axis === "x"
        ? pageBox.y + 20 / scale
        : Math.max(pageBox.y + 15 / scale, target - 5 / scale),
    );
  }
  if (result.guides?.length && result.delta)
    ctx.fillText(
      Math.round(b.width) + " × " + Math.round(b.height),
      Math.min(pageBox.x + pageBox.width - 90 / scale, b.x + result.delta[0]),
      Math.max(pageBox.y + 20 / scale, b.y + result.delta[1] - 8 / scale),
    );
  ctx.restore();
}
