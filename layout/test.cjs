const assert = require("node:assert/strict");
const code = require("esbuild").buildSync({
  stdin: {
    contents:
      'export * from "./layout/engine";export * from "./layout/snap";export {insertFrames} from "./sdk/capture";export {clones} from "./notebook/model"',
    resolveDir: process.cwd(),
  },
  platform: "node",
  bundle: true,
  write: false,
  format: "cjs",
}).outputFiles[0].text;
const m = { exports: {} };
new Function("module", "exports", "require", code)(m, m.exports, require);
const {
  plan,
  bounds,
  groups,
  defaults,
  paper,
  SpatialIndex,
  hits,
  DragSnap,
  insertFrames,
  applyPlan,
  clones,
} = m.exports;
function make(i, x, y, width = 100, height = 60) {
  return {
    id: String(i),
    version: 1,
    type: "image",
    angle: 0,
    x,
    y,
    width,
    height,
  };
}
const a = make(1, 30, 50),
  b = make(2, 240, 80, 120, 100),
  c = make(3, 490, 230),
  els = [a, b, c],
  ids = els.map((e) => e.id);
function calc(op, scene = els, opt = {}, key = "1") {
  return plan(scene, ids, op, { ...defaults, ...opt }, paper, true, key);
}
for (const op of ["left", "top", "right", "bottom", "cx", "cy"]) {
  const r = calc(op);
  assert.equal(
    new Set(
      [...r.changes.values()].map(
        (e) =>
          ({
            left: e.x,
            right: e.x + e.width,
            top: e.y,
            bottom: e.y + e.height,
            cx: e.x + e.width / 2,
            cy: e.y + e.height / 2,
          })[op],
      ),
    ).size,
    1,
  );
}
assert.equal(calc("dx").changes.get("2").x, 250);
assert.equal(calc("left", els, { anchor: "key" }, "2").changes.get("1").x, 240);
assert.equal(calc("top", els, { anchor: "safe" }).changes.get("2").y, 36);
assert.equal(calc("width").changes.get("2").width, 100);
assert.ok(
  Math.abs(calc("width").changes.get("2").height - (100 * 100) / 120) < 1e-6,
);
assert.ok(
  Math.abs(bounds({ ...a, angle: Math.PI / 2 }).width - a.height) < 1e-6,
);
assert.equal(
  calc("left", [a, { ...b, locked: true }, c]).changes.has("2"),
  false,
);
assert.throws(() => calc("width", [a, { ...b, type: "freedraw" }, c]));
const lock = { ...b, locked: true, groupIds: ["g"] };
assert.equal(
  calc("left", [{ ...a, groupIds: ["g"] }, lock, c]).changes.size,
  1,
);
const annotated = [
  { ...a, customData: { layoutGroup: "g" } },
  { ...b, type: "freedraw", customData: { layoutGroup: "g" } },
  c,
];
const moved = calc("column", annotated).changes;
assert.equal(moved.get("2").x - moved.get("1").x, b.x - a.x);
const other = make(5, 40, 40, 600, 112);
for (const op of [
  "column",
  "double",
  "triple",
  "grid",
  "masonry",
  "story",
  "leftNotes",
  "notes",
  "single",
]) {
  const r = calc(op, [...els, other]);
  for (const [id, e] of r.changes) {
    const original = els.find((o) => o.id === id);
    assert.ok(
      Math.abs(e.width / e.height - original.width / original.height) < 1e-5,
    );
    assert.ok(
      e.x >= 35.99 && e.y >= 35.99 && e.y + e.height <= paper.height - 35.99,
    );
    if (!r.pages.get(id)) assert.ok(!hits(other, e));
    for (const [k, v] of r.changes)
      if (k !== id && r.pages.get(k) === r.pages.get(id))
        assert.ok(!hits(e, v));
  }
}
assert.equal(calc("single").pages.get("3"), 2);
const s = new DragSnap([], [], defaults);
assert.equal(s.move(a, 9, 0, 2).delta[0], 6);
assert.equal(s.move(a, 11, 0, 2).delta[0], 6);
assert.equal(s.move(a, 13, 0, 2).delta[0], 13);
assert.equal(s.move(a, 8, 0, 2, true).delta[0], 8);
const one = {
  id: "p",
  items: [{ ...a, type: "freedraw", strokeWidth: 3, width: 720, height: 1000 }],
};
const api = {
  getAppState: () => ({ selectedElementIds: {} }),
  getSceneElements: () => one.items,
};
let after,
  commits = 0;
const host = {
  api,
  book: { id: "d", pages: [one], active: "p" },
  sheet: () => ({ id: "next", items: [] }),
  page: one,
  commit: (next) => {
    commits++;
    after = next;
  },
  select: () => {},
};
insertFrames(host, [{ rec: { time: 2 }, url: "", ratio: 1.5 }], "current");
assert.equal(commits, 1);
assert.equal(after.pages.length, 2);
assert.equal(after.pages[0], one);
assert.equal(after.pages[1].items[0].customData.videoFrame.pageId, "next");
// Native transactions must preserve unrelated and deleted elements, even in a shared scene.
const stale = { ...make(7, 0, 0), isDeleted: true },
  otherUser = { ...make(9, 50, 200), locked: true };
const updates = [];
const shared = {
  getAppState: () => ({}),
  getSceneElementsIncludingDeleted: () => [a, stale, b, c, otherUser],
  updateScene: (v) => updates.push(v),
};
const centered = calc("center");
assert.equal(
  centered.changes.get("2").x - centered.changes.get("1").x,
  b.x - a.x,
);
applyPlan(shared, null, centered);
assert.equal(updates.length, 1);
assert.equal(updates[0].captureUpdate, "IMMEDIATELY");
assert.equal(updates[0].elements[1], stale);
assert.equal(updates[0].elements.at(-1), otherUser);
assert.equal(updates[0].elements[0].version, 2);
assert.throws(() =>
  applyPlan(
    { ...shared, getAppState: () => ({ viewModeEnabled: true }) },
    null,
    centered,
  ),
);
assert.equal(updates.length, 1);
const linkedShot = {
  ...b,
  customData: { videoFrame: { time: 8, pageId: "p" } },
};
const page = { id: "p", paper: "空白", items: [a, linkedShot, c] };
let order = 0;
applyPlan(
  api,
  {
    ...host,
    page,
    book: { active: "p", pages: [page] },
    sheet: () => ({ id: "new" + ++order, items: [] }),
  },
  calc("single", page.items),
);
assert.equal(after.pages.length, 3);
assert.equal(after.pages[1].items[0].customData.videoFrame.pageId, "new1");
assert.equal(after.pages[1].items[0].customData.videoFrame.time, 8);
assert.equal(linkedShot.customData.videoFrame.pageId, "p");
assert.equal(commits, 2);
const big = Array.from({ length: 10000 }, (_, i) =>
  make(i, (i % 100) * 200, Math.floor(i / 100) * 160),
);
let start = performance.now();
const index = new SpatialIndex(big);
const build = performance.now() - start;
start = performance.now();
for (let i = 0; i < 10000; i++) assert.equal(index.query(big[i]).length, 1);
const query = performance.now() - start;
start = performance.now();
const result = plan(
  big,
  big.map((e) => e.id),
  "grid",
  defaults,
  paper,
  true,
);
assert.equal(result.changes.size, 10000);
// Stage 1 additions: non-origin page bounds & clones layoutGroup remapping
const offsetPage = { x: 1000, y: 200, width: paper.width, height: paper.height };
const offsetEls = [make(1, 1060, 260), make(2, 1300, 340, 120, 80)];
const offsetLeft = plan(offsetEls, ["1", "2"], "left", defaults, offsetPage, true, "1");
assert.equal(offsetLeft.changes.get("1").x, 1060);
assert.equal(offsetLeft.changes.get("2").x, 1060);
const offsetGrid = plan(offsetEls, ["1", "2"], "grid", defaults, offsetPage, true);
assert.ok(offsetGrid.changes.get("1").x >= 1035.99 && offsetGrid.changes.get("1").y >= 235.99);
const cloned = clones(
  [
    {
      ...a,
      groupIds: ["g1"],
      customData: { layoutGroup: "g1", videoFrame: { time: 3, pageId: "p1" } },
    },
    {
      ...b,
      groupIds: ["g1"],
      customData: { layoutGroup: "g1" },
    },
  ],
  10,
  20,
);
assert.notEqual(cloned[0].id, a.id);
assert.notEqual(cloned[0].groupIds[0], "g1");
assert.equal(cloned[0].groupIds[0], cloned[1].groupIds[0]);
assert.equal(cloned[0].customData.layoutGroup, cloned[0].groupIds[0]);
assert.equal(cloned[1].customData.layoutGroup, cloned[1].groupIds[0]);

// Stage 3: multi-paper DragSnap, manual guides, snapResize, snapAngle, eqAlign, pushDown, reflow
const a3Land = { x: 0, y: 0, width: (420 * 96) / 25.4, height: (297 * 96) / 25.4 };
const snapA3 = new DragSnap(
  [make(10, 400, 300, 180, 90)],
  [],
  defaults,
  a3Land,
  [{ axis: "x", pos: 620 }],
);
assert.equal(snapA3.move(make(11, 616, 100, 80, 50), 0, 0, 1).delta[0], 4);
const resized = snapA3.snapResize(make(11, 100, 100, 100, 50), 178, 89, 1, "se");
assert.equal(Math.round(resized.width), 180);
assert.ok(resized.guides.some((g) => g.label.includes("等宽")));
assert.equal(m.exports.snapAngle((14 * Math.PI) / 180), (15 * Math.PI) / 180);
assert.equal(m.exports.snapAngle((22 * Math.PI) / 180), (22 * Math.PI) / 180);

const eq1 = {
  ...make(21, 100, 60, 120, 40),
  customData: { excalimath_latex: "x=1" },
};
const eq2 = {
  ...make(22, 80, 140, 260, 45),
  customData: { excalimath_latex: "2x+3x-5=10" },
};
const eq3 = {
  ...make(23, 210, 230, 140, 55),
  customData: { excalimath_latex: "\\dfrac{x}{2}=7" },
};
const eqRes = plan([eq1, eq2, eq3], ["21", "22", "23"], "eqAlign", defaults, paper, true);
assert.equal(eqRes.changes.get("21").customData.excalimath_latex, "x=1");
assert.equal(eqRes.changes.get("22").customData.excalimath_latex, "2x+3x-5=10");
assert.equal(eqRes.changes.get("23").customData.excalimath_latex, "\\dfrac{x}{2}=7");
assert.ok(eqRes.changes.get("22").y > eqRes.changes.get("21").y);
assert.ok(eqRes.changes.get("23").y > eqRes.changes.get("22").y);
const ratio = m.exports.estimateEqualsRatio;
const eqPos = [eq1, eq2, eq3].map((e) => {
  const c = eqRes.changes.get(e.id);
  return c.x + c.width * ratio(c.customData.excalimath_latex);
});
assert.ok(Math.abs(eqPos[0] - eqPos[1]) < 1 && Math.abs(eqPos[1] - eqPos[2]) < 1);

// pushDown default false vs true
const belowUnlocked = make(31, 180, 140, 200, 80);
const belowLocked = { ...make(32, 620, 760, 100, 80), locked: true };
const topImg = make(30, 60, 40, 400, 220);
const noPush = plan([topImg, belowUnlocked, belowLocked], ["30"], "column", defaults, paper, true);
assert.equal(noPush.changes.has("31"), false);
const withPush = plan(
  [topImg, belowUnlocked, belowLocked],
  ["30"],
  "column",
  { ...defaults, pushDown: true },
  paper,
  true,
);
assert.ok(withPush.changes.has("31"));
assert.ok(withPush.changes.get("31").y > belowUnlocked.y);
assert.equal(withPush.changes.has("32"), false);

// reflow into existing second page
const p1Items = [
  make(41, 40, 40, 600, 500),
  { ...make(42, 40, 580, 600, 500), customData: { videoFrame: { time: 5, pageId: "pg1" } } },
];
const pg1 = { id: "pg1", paper: "空白", items: p1Items };
const pg2 = { id: "pg2", paper: "空白", items: [make(43, 40, 40, 200, 100)] };
let reflowResult;
applyPlan(
  api,
  {
    api,
    book: { id: "b1", pages: [pg1, pg2], active: "pg1" },
    page: pg1,
    sheet: () => ({ id: "pg3", items: [] }),
    commit: (next) => {
      reflowResult = next;
    },
  },
  plan(p1Items, ["41", "42"], "single", { ...defaults, reflow: true }, paper, true),
);
assert.equal(reflowResult.pages.length, 2);
assert.equal(reflowResult.pages[1].items.length, 2);
assert.equal(reflowResult.pages[1].items[1].customData.videoFrame.pageId, "pg2");

console.log(
  "PASS",
  JSON.stringify({
    build,
    query,
    plan: performance.now() - start,
    count: big.length,
  }),
);
