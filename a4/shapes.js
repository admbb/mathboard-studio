import { uid } from "../notebook/model";

export const SHAPE_TYPES = [
  "line",
  "arrow",
  "rectangle",
  "ellipse",
  "diamond",
  "text",
];

export const isShape = (e) => SHAPE_TYPES.includes(e?.type);

const measureCtx = () => {
  const c = document.createElement("canvas");
  return c.getContext("2d");
};

export function makeShapeElement(type, x0, y0, x1, y1, opts = {}) {
  let tx1 = x1;
  let ty1 = y1;
  if (opts.constrain) {
    if (type === "line" || type === "arrow") {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len > 0) {
        const step = Math.PI / 12;
        const a = Math.round(Math.atan2(dy, dx) / step) * step;
        tx1 = x0 + Math.cos(a) * len;
        ty1 = y0 + Math.sin(a) * len;
      }
    } else {
      const s = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      tx1 = x0 + (x1 >= x0 ? s : -s);
      ty1 = y0 + (y1 >= y0 ? s : -s);
    }
  }
  const minX = Math.min(x0, tx1);
  const minY = Math.min(y0, ty1);
  const width = Math.abs(tx1 - x0);
  const height = Math.abs(ty1 - y0);

  const base = {
    id: uid(),
    type,
    x: minX,
    y: minY,
    width: type === "line" || type === "arrow" ? width : Math.max(4, width),
    height: type === "line" || type === "arrow" ? height : Math.max(4, height),
    angle: 0,
    strokeColor: opts.strokeColor || "#192534",
    backgroundColor: opts.backgroundColor || "transparent",
    fillStyle: "solid",
    strokeWidth: opts.strokeWidth || 2,
    strokeStyle: opts.strokeStyle || "solid",
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId: null,
    index: null,
    roundness: type === "rectangle" ? { type: 3 } : null,
    seed: Math.floor(Math.random() * 100000),
    version: 1,
    versionNonce: Math.floor(Math.random() * 1e9),
    isDeleted: false,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
  };

  if (type === "line" || type === "arrow") {
    return {
      ...base,
      points: [
        [x0 - minX, y0 - minY],
        [tx1 - minX, ty1 - minY],
      ],
      startArrowhead: null,
      endArrowhead: type === "arrow" ? "arrow" : null,
      startBinding: null,
      endBinding: null,
      lastCommittedPoint: null,
    };
  }
  return base;
}

export function measureTextBox(text, fontSize = 20, lineHeight = 1.35) {
  const ctx = measureCtx();
  const lines = String(text ?? "").split(/\r?\n/);
  ctx.font = `${fontSize}px "PingFang SC", "Microsoft YaHei", sans-serif`;
  let maxW = 24;
  for (const l of lines) {
    maxW = Math.max(maxW, ctx.measureText(l || " ").width);
  }
  return {
    width: Math.ceil(maxW + 8),
    height: Math.ceil(Math.max(1, lines.length) * fontSize * lineHeight + 4),
  };
}

export function makeTextElement(x, y, text, opts = {}) {
  const fontSize = Math.max(12, Math.min(96, Number(opts.fontSize) || 20));
  const lineHeight = 1.35;
  const clean = String(text ?? "").replace(/\r\n/g, "\n");
  const { width, height } = measureTextBox(clean, fontSize, lineHeight);
  return {
    id: uid(),
    type: "text",
    x,
    y,
    width,
    height,
    angle: 0,
    strokeColor: opts.strokeColor || "#192534",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId: null,
    index: null,
    roundness: null,
    seed: Math.floor(Math.random() * 100000),
    version: 1,
    versionNonce: Math.floor(Math.random() * 1e9),
    isDeleted: false,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
    text: clean,
    originalText: clean,
    fontSize,
    fontFamily: 3,
    textAlign: "left",
    verticalAlign: "top",
    containerId: null,
    autoResize: true,
    lineHeight,
  };
}

export function arrowHeadPoints(pts, strokeWidth = 2) {
  if (!Array.isArray(pts) || pts.length < 2) return null;
  const [x2, y2] = pts.at(-1);
  const [x1, y1] = pts.at(-2);
  const dist = Math.hypot(x2 - x1, y2 - y1);
  if (dist < 2) return null;
  const len = Math.min(dist * 0.45, Math.max(10, strokeWidth * 3.6 + 5));
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const spread = 0.42;
  return [
    [x2, y2],
    [x2 - len * Math.cos(ang - spread), y2 - len * Math.sin(ang - spread)],
    [x2 - len * Math.cos(ang + spread), y2 - len * Math.sin(ang + spread)],
  ];
}

export function scaleElementToBox(el, box) {
  const oldW = Math.max(1, el.width || 1);
  const oldH = Math.max(1, el.height || 1);
  if ((el.type === "line" || el.type === "arrow") && Array.isArray(el.points)) {
    const sx = box.width / oldW;
    const sy = box.height / oldH;
    return {
      ...box,
      points: el.points.map(([px, py]) => [px * sx, py * sy]),
    };
  }
  if (el.type === "text") {
    const nextFont = Math.max(
      10,
      Math.min(120, Math.round((el.fontSize || 20) * (box.height / oldH))),
    );
    return { ...box, fontSize: nextFont };
  }
  return box;
}

export function drawShapeCanvas(ctx, e) {
  if (!isShape(e)) return;
  const w = e.width || 0;
  const h = e.height || 0;
  ctx.save();
  ctx.globalAlpha *= (e.opacity ?? 100) / 100;
  ctx.translate(e.x + w / 2, e.y + h / 2);
  if (e.angle) ctx.rotate(e.angle);
  ctx.translate(-w / 2, -h / 2);

  ctx.strokeStyle = e.strokeColor || "#192534";
  ctx.lineWidth = e.strokeWidth || 2;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.setLineDash(e.strokeStyle === "dashed" ? [6, 5] : []);

  const hasFill =
    e.backgroundColor && e.backgroundColor !== "transparent";
  if (hasFill) ctx.fillStyle = e.backgroundColor;

  if (e.type === "rectangle") {
    ctx.beginPath();
    if (e.roundness && typeof ctx.roundRect === "function") {
      ctx.roundRect(0, 0, w, h, Math.min(8, w / 4, h / 4));
    } else {
      ctx.rect(0, 0, w, h);
    }
    if (hasFill) ctx.fill();
    ctx.stroke();
  } else if (e.type === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(w / 2, h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
    if (hasFill) ctx.fill();
    ctx.stroke();
  } else if (e.type === "diamond") {
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w, h / 2);
    ctx.lineTo(w / 2, h);
    ctx.lineTo(0, h / 2);
    ctx.closePath();
    if (hasFill) ctx.fill();
    ctx.stroke();
  } else if (e.type === "line" || e.type === "arrow") {
    const pts = e.points?.length >= 2 ? e.points : [[0, 0], [w, h]];
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
    if (e.type === "arrow" && e.endArrowhead !== null) {
      const head = arrowHeadPoints(pts, e.strokeWidth || 2);
      if (head) {
        ctx.setLineDash([]);
        ctx.fillStyle = e.strokeColor || "#192534";
        ctx.beginPath();
        ctx.moveTo(head[0][0], head[0][1]);
        ctx.lineTo(head[1][0], head[1][1]);
        ctx.lineTo(head[2][0], head[2][1]);
        ctx.closePath();
        ctx.fill();
      }
    }
  } else if (e.type === "text") {
    const fontSize = e.fontSize || 20;
    const lh = e.lineHeight || 1.35;
    ctx.fillStyle = e.strokeColor || "#192534";
    ctx.font = `${fontSize}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textBaseline = "top";
    const lines = String(e.text || "").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], 2, 2 + i * fontSize * lh);
    }
  }
  ctx.restore();
}
