/** Prefer the nearest free area of the viewport. Never move existing objects. */
export function freePosition(api, x, y, width, height) {
  const { zoom } = api.getAppState();
  const boxes = api.getSceneElements().filter((e) => !e.customData?.nbPage);
  const d = 24 / zoom.value;
  const fits = (a, b) =>
    !boxes.some(
      (e) =>
        a < e.x + e.width + d &&
        a + width + d > e.x &&
        b < e.y + e.height + d &&
        b + height + d > e.y,
    );
  if (fits(x, y)) return { x, y };
  const state = api.getAppState();
  const dx = (state.width / zoom.value - width) / 2 - d;
  const dy = (state.height / zoom.value - height) / 2 - 3 * d;
  if (dx < 0 || dy < 0) return { x, y };
  const points = [];
  for (let i = -4; i <= 4; i++)
    for (let j = -4; j <= 4; j++) points.push([(dx * i) / 4, (dy * j) / 4]);
  for (const [a, b] of points.sort(
    ([a, b], [c, d]) => a * a + b * b - c * c - d * d,
  ))
    if (fits(x + a, y + b)) return { x: x + a, y: y + b };
  return { x, y };
}
