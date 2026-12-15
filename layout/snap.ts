import { SpatialIndex, Box, bounds, inset, Settings, paper } from "./engine";
export class DragSnap {
  index: SpatialIndex;
  held = [null, null];
  constructor(
    scene,
    ids,
    public config: Settings,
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
        limit = paper[size],
        span = rect[size],
        pos = raw[axis],
        t = c.threshold / scale;
      let best = t,
        win = null;
      const test = (target, offset, label) => {
        const shift = target - (pos + offset);
        if (pos + shift < -0.01 || pos + shift + span > limit + 0.01) return;
        const same =
          this.held[i]?.target === target && this.held[i]?.offset === offset;
        const score = Math.abs(shift) - (same ? t * 0.5 : 0);
        if (score < best) {
          best = score;
          win = { axis, target, offset, shift, label };
        }
      };
      for (const a of [paper, inset(paper, c.margin), ...near]) {
        for (const f of [0, 0.5, 1])
          for (const g of [0, 0.5, 1])
            test(
              a[axis] + a[size] * f,
              span * g,
              f === 0.5 && g === 0.5 ? "中心" : "",
            );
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
      if (c.grid) test(Math.round(pos / c.step) * c.step, 0, "网格");
      this.held[i] = win;
      if (win) {
        delta[i] += win.shift;
        guides.push(win);
      }
    }
    return { delta, guides };
  }
}
export function paintGuides(ctx, scale, result, b) {
  ctx.save();
  ctx.lineWidth = 1.2 / scale;
  ctx.strokeStyle = "#df3c87";
  ctx.fillStyle = "#bd2168";
  ctx.setLineDash([]);
  ctx.font = 12 / scale + "px system-ui";
  for (const { target, axis, label } of result.guides) {
    ctx.beginPath();
    if (axis === "x") {
      ctx.moveTo(target, 0);
      ctx.lineTo(target, paper.height);
    } else {
      ctx.moveTo(0, target);
      ctx.lineTo(paper.width, target);
    }
    ctx.stroke();
    ctx.fillText(
      label || Math.round(target) + "",
      axis === "x"
        ? Math.min(paper.width - 65 / scale, target + 5 / scale)
        : 8 / scale,
      axis === "x" ? 20 / scale : Math.max(15 / scale, target - 5 / scale),
    );
  }
  if (result.guides.length)
    ctx.fillText(
      Math.round(b.width) + " × " + Math.round(b.height),
      Math.min(paper.width - 90 / scale, b.x + result.delta[0]),
      Math.max(20 / scale, b.y + result.delta[1] - 8 / scale),
    );
  ctx.restore();
}
