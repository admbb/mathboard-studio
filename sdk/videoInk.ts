import polygons from "polygon-clipping";
import { capsule } from "../notebook/ink";
type Point = [number, number];
function rings(d: string): Point[][] {
  return d
    .split("M")
    .slice(1)
    .map((r) =>
      r
        .split("Z")[0]
        .split("L")
        .map((p) => p.split(",").map(Number) as Point),
    );
}
function path(loops: Point[][]) {
  return loops
    .map(
      (loop) =>
        "M" +
        loop.map(([x, y]) => x.toFixed(3) + "," + y.toFixed(3)).join("L") +
        "Z",
    )
    .join("");
}
export function cutInk(lines, visible, points) {
  const steps = points.filter(
    (p, i) =>
      i === 0 ||
      i === points.length - 1 ||
      Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 1 ||
      i % 4 === 0,
  );
  const regions = steps.map((p, i) => capsule(steps[i - 1] || p, p, 12));
  const mask = polygons.union(regions[0], ...regions.slice(1));
  return lines.flatMap((l) => {
    if (!visible.includes(l)) return [l];
    const input = l.geometry || [rings(l.d)];
    if (!polygons.intersection(input, mask).length) return [l];
    const geometry = polygons.difference(input, mask);
    return geometry.length
      ? [{ ...l, geometry, d: path(geometry.flat()) }]
      : [];
  });
}
export function lasso(visible, points) {
  if (points.length < 3) return [];
  const ring = points.map(([x, y]) => [x, y] as Point);
  return visible
    .filter(
      (l) => polygons.intersection(l.geometry || [rings(l.d)], [ring]).length,
    )
    .map((l) => l.id);
}
export function shiftInk(lines, ids, points) {
  const [x, y] = points[0],
    [a, b] = points.at(-1);
  return lines.map((l) => {
    if (!ids.includes(l.id)) return l;
    const geometry = (l.geometry || [rings(l.d)]).map((poly) =>
      poly.map((loop) => loop.map(([u, v]) => [u + a - x, v + b - y])),
    );
    return { ...l, geometry, d: path(geometry.flat()) };
  });
}
