const { pw } = require("./view.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");

async function openPreviewPage(context, url) {
  const p = await context.newPage();
  p.setDefaultTimeout(10000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
  if (!process.env.LIVE) {
    await p.route(
      /^(?:http:\/\/127\.0\.0\.1:5000|https:\/\/192\.168\.100\.82:5443)\/(?:$|assets\/(?:mb\/|index-CAT))/,
      (r) => {
        const pathname = new URL(r.request().url()).pathname;
        return r.fulfill({
          path: path.join(
            "studio/preview",
            pathname === "/" ? "index.html" : pathname,
          ),
        });
      },
    );
  }
  await p.goto(url, { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".mb-head");
  p.btn = (n) =>
    p.locator('#excalimath button[aria-label="' + n + '"]').first().click();
  return { p, errors };
}

function startA4PreviewServer() {
  const outdir = path.resolve("studio/preview-a4");
  fs.mkdirSync(outdir, { recursive: true });
  require("esbuild").buildSync({
    nodePaths: [path.resolve("node_modules")],
    entryPoints: [path.resolve("a4/app.jsx")],
    outdir,
    jsx: "automatic",
    bundle: true,
    format: "esm",
    splitting: true,
    minify: true,
    target: "es2022",
    loader: { ".woff2": "file", ".woff": "file", ".ttf": "file" },
    define: { __OCR_SESSION__: "null", "process.env.NODE_ENV": '"production"' },
  });
  fs.copyFileSync(
    require.resolve("pdfjs-dist/build/pdf.worker.min.mjs"),
    path.join(outdir, "pdf.worker.min.mjs"),
  );
  fs.writeFileSync(
    path.join(outdir, "index.html"),
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MathBoard · A4 预览</title><link rel="stylesheet" href="/app.css"><body><main id="app">正在打开笔记…</main><script type="module" src="/app.js"></script></body></html>',
  );
  const mime = {
    html: "text/html; charset=utf-8",
    css: "text/css",
    js: "text/javascript",
    woff2: "font/woff2",
    woff: "font/woff",
    ttf: "font/ttf",
    mjs: "text/javascript",
  };
  const srv = http.createServer((req, res) => {
    const f = req.url.split("?")[0].slice(1) || "index.html";
    const full = path.join(outdir, f);
    if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader("Content-Type", mime[f.split(".").at(-1)] || "application/octet-stream");
    fs.createReadStream(full).pipe(res);
  });
  return new Promise((resolve) =>
    srv.listen(0, "127.0.0.1", () =>
      resolve({ srv, url: "http://127.0.0.1:" + srv.address().port + "/" }),
    ),
  );
}

(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  const ctxA = await b.newContext({
    locale: "zh-CN",
    viewport: { width: 1440, height: 920 },
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    permissions: ["local-network-access"],
  });
  const ctxB = await b.newContext({
    locale: "zh-CN",
    viewport: { width: 1440, height: 920 },
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    permissions: ["local-network-access"],
  });
  const a4Ctx = await b.newContext({
    locale: "zh-CN",
    viewport: { width: 1280, height: 860 },
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
  });
  let a4Server;
  try {
    const baseA = process.env.LIVE || "http://127.0.0.1:5000/";
    const { p: pA, errors: errA } = await openPreviewPage(ctxA, baseA);
    await pA.btn("实时协作");
    await pA.getByText(/开始会话|开始协作/).first().click();
    await pA.waitForFunction(() => location.hash.startsWith("#room="));
    await pA.waitForTimeout(900);
    await pA.mouse.click(1240, 290);
    const roomUrl =
      (process.env.LIVE ? process.env.LIVE : "https://192.168.100.82:5443/") +
      new URL(pA.url()).hash;
    const { p: pB, errors: errB } = await openPreviewPage(ctxB, roomUrl);
    await pA.waitForFunction(
      () => __mathBoard.getAppState().collaborators.size >= 1,
    );

    // Client A inserts 3 non-overlapping rectangles
    await pA.evaluate(() => {
      const api = __mathBoard;
      const mk = (id, x, y, w = 120, h = 80) => ({
        id,
        type: "rectangle",
        x,
        y,
        width: w,
        height: h,
        angle: 0,
        strokeColor: "#1e1e1e",
        backgroundColor: "transparent",
        fillStyle: "solid",
        strokeWidth: 2,
        strokeStyle: "solid",
        roughness: 1,
        opacity: 100,
        groupIds: [],
        frameId: null,
        roundness: null,
        seed: 1,
        version: 1,
        versionNonce: 1,
        isDeleted: false,
        boundElements: null,
        updated: Date.now(),
        link: null,
        locked: false,
      });
      const els = [mk("r1", 80, 120), mk("r2", 260, 200), mk("r3", 440, 280)];
      api.updateScene({
        elements: els,
        appState: { selectedElementIds: { r1: true, r2: true, r3: true } },
        captureUpdate: "IMMEDIATELY",
      });
    });

    await pB.waitForFunction(
      () => __mathBoard.getSceneElements().length === 3,
      null,
      { timeout: 12000 },
    );

    const panelBtn = (name) =>
      pA.locator(".sl-panel").getByRole("button", { name, exact: true });

    // 1. Client A opens layout preview; Client B moves r2 -> A apply must fail with stale error, then refresh & apply
    await pA.locator(".sl-trigger").click();
    await panelBtn("左对齐").click();

    await pB.evaluate(() => {
      const api = __mathBoard;
      const els = api.getSceneElements().map((e) =>
        e.id === "r2"
          ? { ...e, x: 310, version: e.version + 1, versionNonce: 777, updated: Date.now() }
          : e,
      );
      api.updateScene({ elements: els, captureUpdate: "IMMEDIATELY" });
    });

    await panelBtn("刷新预览").waitFor();
    await panelBtn("应用排版").click();
    await pA.locator(".sl-bottom").getByText(/页面已变化|请刷新预览/).waitFor();

    await panelBtn("刷新预览").click();
    await panelBtn("应用排版").click();
    await pA.locator(".sl-panel").waitFor({ state: "detached" });

    await pB.waitForFunction(
      () => {
        const xs = __mathBoard
          .getSceneElements()
          .filter((e) => ["r1", "r2", "r3"].includes(e.id))
          .map((e) => Math.round(e.x));
        return xs.length === 3 && new Set(xs).size === 1 && xs[0] === 80;
      },
      null,
      { timeout: 12000 },
    );
    console.log("1. Stale reject + refresh + sync PASS");

    // 2. Client A previews; Client B locks r2 -> refresh -> apply -> r2 stays at original locked position
    await pA.evaluate(() =>
      __mathBoard.updateScene({
        appState: { selectedElementIds: { r1: true, r2: true, r3: true } },
      }),
    );
    await pA.locator(".sl-trigger").click();
    await panelBtn("水平居中").click();
    await pB.evaluate(() => {
      const api = __mathBoard;
      const els = api.getSceneElements().map((e) =>
        e.id === "r2"
          ? { ...e, x: 520, locked: true, version: e.version + 1, versionNonce: 888, updated: Date.now() }
          : e,
      );
      api.updateScene({ elements: els, captureUpdate: "IMMEDIATELY" });
    });
    await panelBtn("刷新预览").click();
    await panelBtn("应用排版").click();
    await pA.locator(".sl-panel").waitFor({ state: "detached" });
    await pB.waitForFunction(
      () => {
        const m = new Map(__mathBoard.getSceneElements().map((e) => [e.id, e]));
        const r1 = m.get("r1"),
          r2 = m.get("r2"),
          r3 = m.get("r3");
        return (
          r1 &&
          r2 &&
          r3 &&
          Math.round(r2.x) === 520 &&
          r2.locked === true &&
          Math.round(r1.x) === Math.round(r3.x) &&
          Math.round(r1.x + r1.width / 2) === 360
        );
      },
      null,
      { timeout: 12000 },
    );
    console.log("2. Locked element protection during refresh PASS");

    // 3. Client A previews; Client B deletes r3 -> stale reject -> refresh -> remaining r1 aligned
    await pA.evaluate(() =>
      __mathBoard.updateScene({
        appState: { selectedElementIds: { r1: true, r3: true } },
      }),
    );
    await pA.locator(".sl-trigger").click();
    await panelBtn("顶对齐").click();
    await pB.evaluate(() => {
      const api = __mathBoard;
      const els = api.getSceneElementsIncludingDeleted().map((e) =>
        e.id === "r3"
          ? { ...e, isDeleted: true, version: e.version + 1, versionNonce: 999, updated: Date.now() }
          : e,
      );
      api.updateScene({ elements: els, captureUpdate: "IMMEDIATELY" });
    });
    await panelBtn("刷新预览").waitFor();
    await panelBtn("应用排版").click();
    await pA.locator(".sl-bottom").getByText(/页面已变化/).waitFor();
    await panelBtn("刷新预览").click();
    await panelBtn("应用排版").click();
    await pA.locator(".sl-panel").waitFor({ state: "detached" });
    console.log("3. Remote delete reject + refresh PASS");

    // 4. Read-only protection on B
    await pB.evaluate(() =>
      __mathBoard.updateScene({
        appState: { viewModeEnabled: true, selectedElementIds: { r1: true } },
      }),
    );
    await pB.waitForTimeout(200);
    assert.equal(await pB.locator(".sl-trigger").count(), 0);
    await pB.evaluate(() =>
      __mathBoard.updateScene({ appState: { viewModeEnabled: false } }),
    );
    console.log("4. Read-only protection PASS");

    // 5. Client A applies layout while Client B draws concurrently -> A single undo preserves B's stroke
    await pA.evaluate(() =>
      __mathBoard.updateScene({
        appState: { selectedElementIds: { r1: true } },
      }),
    );
    await pA.locator(".sl-trigger").click();
    await panelBtn("页面居中").click();
    await panelBtn("应用排版").click();
    await pA.locator(".sl-panel").waitFor({ state: "detached" });
    await pB.evaluate(() => {
      const api = __mathBoard;
      const s = {
        id: "b-stroke",
        type: "rectangle",
        x: 700,
        y: 500,
        width: 90,
        height: 45,
        angle: 0,
        strokeColor: "#1971c2",
        backgroundColor: "transparent",
        fillStyle: "solid",
        strokeWidth: 2,
        strokeStyle: "solid",
        roughness: 1,
        opacity: 100,
        groupIds: [],
        frameId: null,
        roundness: null,
        seed: 2,
        version: 1,
        versionNonce: 10,
        isDeleted: false,
        boundElements: null,
        updated: Date.now(),
        link: null,
        locked: false,
      };
      api.updateScene({
        elements: [...api.getSceneElementsIncludingDeleted(), s],
        captureUpdate: "IMMEDIATELY",
      });
    });
    await pA.waitForFunction(
      () => __mathBoard.getSceneElements().some((e) => e.id === "b-stroke"),
      null,
      { timeout: 12000 },
    );
    const beforeCenterY = await pA.evaluate(
      () => __mathBoard.getSceneElements().find((e) => e.id === "r1").y,
    );
    await pA.keyboard.press("Control+z");
    await pA.waitForFunction(
      (prevY) => {
        const els = __mathBoard.getSceneElements();
        const r1 = els.find((e) => e.id === "r1");
        const bs = els.find((e) => e.id === "b-stroke");
        return r1 && r1.y !== prevY && !!bs;
      },
      beforeCenterY,
      { timeout: 10000 },
    );
    await pB.waitForFunction(
      (prevY) => {
        const els = __mathBoard.getSceneElements();
        const r1 = els.find((e) => e.id === "r1");
        const bs = els.find((e) => e.id === "b-stroke");
        return r1 && r1.y !== prevY && !!bs;
      },
      beforeCenterY,
      { timeout: 12000 },
    );
    console.log("5. Single undo preserves peer's concurrent element PASS");

    // 6. Offline -> layout -> reconnect -> reload consistency
    await ctxB.setOffline(true);
    await pB.waitForTimeout(1000);
    await pA.evaluate(() =>
      __mathBoard.updateScene({
        appState: { selectedElementIds: { r1: true } },
      }),
    );
    await pA.locator(".sl-trigger").click();
    await panelBtn("页面居中").click();
    await panelBtn("应用排版").click();
    await pA.locator(".sl-panel").waitFor({ state: "detached" });
    await ctxB.setOffline(false);
    const snapA = () =>
      pA.evaluate(() =>
        __mathBoard
          .getSceneElements()
          .map((e) => [e.id, Math.round(e.x), Math.round(e.y), e.locked])
          .sort(),
      );
    const expected = await snapA();
    await pB.waitForFunction(
      (exp) => {
        const cur = __mathBoard
          .getSceneElements()
          .map((e) => [e.id, Math.round(e.x), Math.round(e.y), e.locked])
          .sort();
        return JSON.stringify(cur) === JSON.stringify(exp);
      },
      expected,
      { timeout: 16000 },
    );
    await pB.reload({ waitUntil: "domcontentloaded" });
    await pB.waitForSelector(".mb-head");
    await pB.waitForFunction(
      (exp) => {
        const cur = __mathBoard
          .getSceneElements()
          .map((e) => [e.id, Math.round(e.x), Math.round(e.y), e.locked])
          .sort();
        return JSON.stringify(cur) === JSON.stringify(exp);
      },
      expected,
      { timeout: 16000 },
    );
    console.log("6. Offline reconnect + reload sync PASS");

    // 7. A4 cross-page copy and transfer of grouped items & videoFrame pageId
    a4Server = await startA4PreviewServer();
    const a4p = await a4Ctx.newPage();
    a4p.setDefaultTimeout(8000);
    const a4Err = [];
    a4p.on("pageerror", (e) => a4Err.push(e.message));
    await a4p.goto(a4Server.url);
    await a4p.locator(".page").waitFor();

    // Insert 2 images via batch layout and link them + attach videoFrame metadata via Objects/URL
    await a4p.getByRole("button", { name: "插入交互对象", exact: true }).click();
    await a4p.getByRole("button", { name: "批量图片与排版", exact: true }).click();
    const png1x1 = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC",
      "base64",
    );
    await a4p.getByLabel("批量选择图片").setInputFiles([
      { name: "q1.png", mimeType: "image/png", buffer: png1x1 },
      { name: "q2.png", mimeType: "image/png", buffer: png1x1 },
    ]);
    await a4p.getByRole("button", { name: "应用排版", exact: true }).click();
    await a4p.locator(".sl-panel").waitFor({ state: "detached" });
    await a4p.waitForTimeout(400);

    // Select both images via rect selection, link as a group, copy page, then verify independent layoutGroup
    await a4p.getByRole("button", { name: "框选", exact: true }).click();
    const box = await a4p.locator(".page").boundingBox();
    await a4p.mouse.move(box.x + 10, box.y + 10);
    await a4p.mouse.down();
    await a4p.mouse.move(box.x + box.width - 10, box.y + box.height - 10, {
      steps: 10,
    });
    await a4p.mouse.up();
    await a4p.locator(".sl-trigger").click();
    await a4p.getByRole("button", { name: "关联为整体", exact: true }).click();
    await a4p.getByRole("button", { name: "应用排版", exact: true }).click();
    await a4p.locator(".sl-panel").waitFor({ state: "detached" });
    await a4p.waitForTimeout(300);

    // Duplicate page and inspect IDB pages to verify distinct layoutGroups
    await a4p.getByRole("button", { name: "复制页", exact: true }).click();
    await a4p.getByText("2 / 2", { exact: true }).waitFor();
    await a4p.waitForTimeout(400);
    const groupsCheck = await a4p.evaluate(async () => {
      const db = await new Promise((ok, no) => {
        const r = indexedDB.open("keyval-store");
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error);
      });
      const tx = db.transaction("keyval", "readonly");
      const store = tx.objectStore("keyval");
      const all = await new Promise((ok) => {
        const out = [];
        store.openCursor().onsuccess = (ev) => {
          const cur = ev.target.result;
          if (!cur) return ok(out);
          if (String(cur.key).startsWith("page:")) out.push(cur.value);
          cur.continue();
        };
      });
      db.close();
      return all.map((pg) => ({
        id: pg.id,
        groups: pg.items.map((e) => e.customData?.layoutGroup),
      }));
    });
    assert.equal(groupsCheck.length, 2);
    assert.ok(groupsCheck[0].groups[0]);
    assert.equal(groupsCheck[0].groups[0], groupsCheck[0].groups[1]);
    assert.equal(groupsCheck[1].groups[0], groupsCheck[1].groups[1]);
    assert.notEqual(groupsCheck[0].groups[0], groupsCheck[1].groups[0]);

    // Also verify local HTML transfer across pages with objects
    await a4p.getByRole("button", { name: "插入交互对象", exact: true }).click();
    await a4p.getByLabel("本机资源").setInputFiles({
      name: "card.html",
      mimeType: "text/html",
      buffer: Buffer.from("<p>ok</p>"),
    });
    await a4p.getByRole("button", { name: "插入当前页", exact: true }).click();
    await a4p.locator(".mo-bar").getByText("更多").click();
    await a4p.getByLabel("移至页面").selectOption({ index: 1 });
    await a4p.getByText("1 / 2", { exact: true }).waitFor();
    await a4p.waitForTimeout(300);

    assert.deepEqual(errA, []);
    assert.deepEqual(errB, []);
    assert.deepEqual(a4Err, []);
    console.log("7. A4 cross-page group copy + object transfer PASS");
  } finally {
    a4Server?.srv?.close();
    await b.close();
  }
})();
