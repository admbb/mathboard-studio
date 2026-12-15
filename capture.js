import { captureTarget } from "./replaceInk";
export function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  const g = c.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  return c;
}
export async function fromFile(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const s = Math.min(1, 3200 / Math.max(img.width, img.height)),
    c = canvas(img.width * s, img.height * s);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c;
}
export async function snapshot(api, page) {
  const state = api.getAppState(),
    files = api.getFiles(),
    els = api
      .getSceneElements()
      .filter((e) => !e.isDeleted && (page || state.selectedElementIds[e.id]));
  if (!els.length) throw Error(page ? "白板为空" : "请先选中笔迹或图片");
  const ink = els.filter((e) =>
    ["freedraw", "line", "arrow", "image", "text"].includes(e.type),
  );
  if (!ink.length) throw Error("请选中笔迹、文字或图片");
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const e of ink) {
    const a = Math.abs(Math.cos(e.angle)),
      b = Math.abs(Math.sin(e.angle)),
      cx = e.x + e.width / 2,
      cy = e.y + e.height / 2;
    const w = (a * e.width + b * e.height) / 2 + 6,
      h = (b * e.width + a * e.height) / 2 + 6;
    left = Math.min(left, cx - w);
    right = Math.max(right, cx + w);
    top = Math.min(top, cy - h);
    bottom = Math.max(bottom, cy + h);
  }
  const target = page
    ? null
    : captureTarget(els, {
        left: left + 6,
        right: right - 6,
        top: top + 6,
        bottom: bottom - 6,
      });
  const scale = Math.min(3, 3200 / Math.max(right - left, bottom - top));
  const c = canvas((right - left) * scale, (bottom - top) * scale),
    g = c.getContext("2d");
  g.scale(scale, scale);
  g.translate(-left, -top);
  for (const e of ink) {
    g.save();
    g.translate(e.x + e.width / 2, e.y + e.height / 2);
    g.rotate(e.angle);
    if (e.type === "image") g.scale(...(e.scale || [1, 1]));
    g.translate(-e.width / 2, -e.height / 2);
    g.fillStyle = "#111";
    g.strokeStyle = "#111";
    if (e.type === "image") {
      const url = files[e.fileId]?.dataURL;
      if (!url) throw Error("图片还未加载，请稍后重试");
      const img = new Image();
      img.src = url;
      await img.decode();
      const r = e.crop;
      if (r)
        g.drawImage(img, r.x, r.y, r.width, r.height, 0, 0, e.width, e.height);
      else g.drawImage(img, 0, 0, e.width, e.height);
    } else if (e.type === "text") {
      g.textBaseline = "top";
      g.font = e.fontSize + "px serif";
      e.text
        .split("\n")
        .forEach((line, i) =>
          g.fillText(line, 0, i * e.fontSize * e.lineHeight),
        );
    } else {
      g.lineWidth = Math.max(
        1,
        e.strokeWidth * (e.type === "freedraw" ? 2 : 1),
      );
      g.lineCap = g.lineJoin = "round";
      g.beginPath();
      for (const [x, y] of e.points) g.lineTo(x, y);
      if (e.points.length === 1) g.lineTo(e.points[0][0] + 0.1, e.points[0][1]);
      g.stroke();
    }
    g.restore();
  }
  return { c, target };
}
export function split(c) {
  const w = c.width,
    h = c.height,
    p = c.getContext("2d").getImageData(0, 0, w, h).data;
  const runs = [];
  for (let y = 0; y < h; y++) {
    let count = 0;
    for (let x = 0; x < w; x++) if (p[4 * (y * w + x) + 1] < 190) count++;
    if (count < Math.max(2, w * 0.0015)) continue;
    const last = runs.at(-1);
    if (last && last.b + 2 >= y) last.b = y;
    else runs.push({ a: y, b: y });
  }
  const heights = runs.map((r) => r.b - r.a + 1).sort((a, b) => a - b);
  const typical = heights[Math.floor(heights.length * 0.75)] || 10;
  const cuts = [];
  for (let i = 1; i < runs.length; i++) {
    const r = runs[i],
      l = runs[i - 1];
    if (r.a - l.b > Math.max(5, typical * 0.32))
      cuts.push(Math.round((r.a + l.b) / 2));
  }
  return cuts.slice(0, 23);
}
