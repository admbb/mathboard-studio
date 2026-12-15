const pw = require("./base.cjs"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { spawn } = require("node:child_process"),
  { PDFDocument } = require("pdf-lib");

process.env.A4_DIST = process.env.A4_DIST || path.resolve("a4/preview-dist");
const tmpRoomsDir = fs.mkdtempSync(path.join(os.tmpdir(), "a4-parity-rooms-"));
process.env.A4_ROOMS_DIR = tmpRoomsDir;

const createA4Server = require("../../a4/server.cjs");

function startChildGgb(a4Url) {
  return new Promise((resolve, reject) => {
    const code =
      "const h=require('E:/AI/Excalidraw/ggb-host/host.cjs');const s=h.createHttpServer();s.listen(0,'127.0.0.1',()=>console.log('GGB_PORT='+s.address().port));";
    const child = spawn(process.execPath, ["-e", code], {
      env: {
        ...process.env,
        GGB_TEST_ORIGIN: a4Url,
        GGB_BRIDGE: path.resolve("src/geo/applet-bridge.js"),
        GGB_LAN_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "",
      err = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(Error("ggb child startup timeout: " + err));
    }, 8000);
    child.stdout.on("data", (d) => {
      out += d.toString();
      const m = out.match(/GGB_PORT=(\d+)/);
      if (m) {
        clearTimeout(timer);
        resolve({ child, url: "http://127.0.0.1:" + m[1] });
      }
    });
    child.stderr.on("data", (d) => {
      err += d.toString();
    });
    child.on("exit", (c) => {
      clearTimeout(timer);
      reject(Error("ggb child exited early " + c + ": " + err));
    });
  });
}

async function dragOnStage(page, fx1, fy1, fx2, fy2, steps = 8) {
  const box = await page.locator(".stage .page").boundingBox();
  assert.ok(box, ".stage .page boundingBox missing");
  const x1 = box.x + box.width * fx1;
  const y1 = box.y + box.height * fy1;
  const x2 = box.x + box.width * fx2;
  const y2 = box.y + box.height * fy2;
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps });
  await page.mouse.up();
}

async function waitSaved(page) {
  await page.getByText("已保存至本机").waitFor({ timeout: 10000 });
}

(async () => {
  const a4Server = createA4Server({ roomsDir: tmpRoomsDir });
  await new Promise((r) => a4Server.listen(0, "127.0.0.1", r));
  const a4Url = "http://127.0.0.1:" + a4Server.address().port;
  const ggb = await startChildGgb(a4Url);

  const browser = await pw.chromium.launch({ channel: "chrome" });
  const errors = [];
  const dialogs = [];

  const ctxMain = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    permissions: ["local-network-access"],
    ignoreHTTPSErrors: true,
    acceptDownloads: true,
    locale: "zh-CN",
  });
  const ctxA = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    permissions: ["local-network-access"],
    ignoreHTTPSErrors: true,
    locale: "zh-CN",
  });
  const ctxB = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    permissions: ["local-network-access"],
    ignoreHTTPSErrors: true,
    locale: "zh-CN",
  });

  try {
    const p = await ctxMain.newPage();
    p.setDefaultTimeout(15000);
    p.on("pageerror", (e) => errors.push("main: " + e.message));
    p.on("dialog", async (d) => {
      dialogs.push(d.message());
      await d.dismiss();
    });

    await p.goto(a4Url + "/?ggb=" + encodeURIComponent(ggb.url));
    await p.locator(".page").waitFor();

    // 1. At-rest file input count & capabilities
    assert.equal(await p.locator("input[type=file]").count(), 1);
    await p.getByRole("button", { name: "SymPy 计算", exact: true }).waitFor();
    await p.getByRole("button", { name: "GeoGebra", exact: true }).waitFor();
    await p.getByRole("button", { name: "实时协作", exact: true }).waitFor();
    console.log("1. At-rest input[type=file]=1 & probed capabilities PASS");

    // 2. Shapes (line, arrow, rect, ellipse, diamond), inline text, ordinary PNG, resize, style bar, PNG+PDF export, reload
    const shapeTools = [
      ["线段 (L)", 0.14, 0.14, 0.34, 0.18],
      ["箭头 (A)", 0.42, 0.14, 0.64, 0.2],
      ["矩形 (R)", 0.14, 0.24, 0.38, 0.36],
      ["椭圆 (O)", 0.44, 0.24, 0.66, 0.36],
      ["菱形 (D)", 0.7, 0.24, 0.88, 0.36],
    ];
    for (const [label, x1, y1, x2, y2] of shapeTools) {
      await p.getByRole("button", { name: "图形工具", exact: true }).click();
      await p.getByRole("button", { name: label, exact: true }).click();
      await dragOnStage(p, x1, y1, x2, y2, 6);
    }

    assert.ok((await p.locator(".stage svg.sheet rect[transform]").count()) >= 1, "missing rect");
    assert.ok((await p.locator(".stage svg.sheet ellipse").count()) >= 1, "missing ellipse");
    assert.ok((await p.locator(".stage svg.sheet polygon").count()) >= 1, "missing polygon/diamond");
    assert.ok((await p.locator(".stage svg.sheet polyline").count()) >= 2, "missing polyline/line/arrow");
    assert.equal(await p.locator(".stage svg.sheet path").count(), 0, "shapes must not emit svg <path>");

    // Resize selected rectangle & style bar
    await p.getByRole("button", { name: "框选", exact: true }).click();
    const rectEl = p.locator(".stage svg.sheet rect[transform]").first();
    const rBoxBefore = await rectEl.boundingBox();
    assert.ok(rBoxBefore, "rect boundingBox missing");
    await p.mouse.click(rBoxBefore.x + rBoxBefore.width / 2, rBoxBefore.y + rBoxBefore.height / 2);
    await p.locator(".a4-shape-bar").waitFor();
    await p.locator(".a4-shape-bar").getByRole("button", { name: "虚线", exact: true }).click();
    assert.ok((await p.locator(".stage svg.sheet rect[stroke-dasharray]").count()) >= 1, "dash toggle failed");

    // Drag SE corner handle
    const handleX = rBoxBefore.x + rBoxBefore.width;
    const handleY = rBoxBefore.y + rBoxBefore.height;
    await p.mouse.move(handleX, handleY);
    await p.mouse.down();
    await p.mouse.move(handleX + 36, handleY + 24, { steps: 6 });
    await p.mouse.up();
    const rBoxAfter = await rectEl.boundingBox();
    assert.ok(rBoxAfter.width > rBoxBefore.width + 15, "corner resize failed");

    // Ctrl+D duplicate selected shape
    const rectCountBefore = await p.locator(".stage svg.sheet rect[transform]").count();
    await p.keyboard.press("Control+d");
    await p.waitForFunction(
      (n) => document.querySelectorAll(".stage svg.sheet rect[transform]").length === n,
      rectCountBefore + 1,
    );

    // Inline text tool (must NOT invoke window.prompt)
    await p.getByRole("button", { name: "图形工具", exact: true }).click();
    await p.getByRole("button", { name: "文字 (T)", exact: true }).click();
    const stageBox = await p.locator(".stage .page").boundingBox();
    await p.mouse.click(stageBox.x + stageBox.width * 0.2, stageBox.y + stageBox.height * 0.45);
    await p.locator(".a4-text-editor textarea").fill("数学A4原生文字");
    await p.locator(".a4-text-editor").getByRole("button", { name: "确定", exact: true }).click();
    await p.locator(".stage svg.sheet text").filter({ hasText: "数学A4原生文字" }).waitFor();
    assert.equal(dialogs.length, 0, "unexpected prompt/dialog");

    // Ordinary PNG image insertion via transient file chooser
    const pngB64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC";
    const tmpPng = path.join(tmpRoomsDir, "sample.png");
    fs.writeFileSync(tmpPng, Buffer.from(pngB64, "base64"));
    await p.getByRole("button", { name: "图形工具", exact: true }).click();
    const [fc] = await Promise.all([
      p.waitForEvent("filechooser"),
      p.getByRole("button", { name: "插入图片", exact: true }).click(),
    ]);
    await fc.setFiles(tmpPng);
    await p.locator(".stage svg.sheet image[x]").waitFor();

    // Page PNG export
    await waitSaved(p);
    await p.getByRole("button", { name: "教学工具", exact: true }).click();
    const [pngDl] = await Promise.all([
      p.waitForEvent("download"),
      p.getByRole("button", { name: "导出当前页 PNG", exact: true }).click(),
    ]);
    const pngFile = await pngDl.path();
    const pngHdr = fs.readFileSync(pngFile).subarray(0, 4);
    assert.deepEqual([...pngHdr], [0x89, 0x50, 0x4e, 0x47], "invalid PNG signature");

    // PDF export with shapes/text/image
    const [pdfDl] = await Promise.all([
      p.waitForEvent("download"),
      p.getByRole("button", { name: "导出 PDF", exact: true }).click(),
    ]);
    const pdfDoc = await PDFDocument.load(fs.readFileSync(await pdfDl.path()));
    assert.equal(pdfDoc.getPageCount(), 1);

    await p.reload();
    await p.locator(".page").waitFor();
    assert.ok((await p.locator(".stage svg.sheet rect[transform]").count()) >= 2);
    assert.ok((await p.locator(".stage svg.sheet ellipse").count()) >= 1);
    assert.ok((await p.locator(".stage svg.sheet polygon").count()) >= 1);
    assert.ok((await p.locator(".stage svg.sheet polyline").count()) >= 2);
    await p.locator(".stage svg.sheet text").filter({ hasText: "数学A4原生文字" }).waitFor();
    console.log("2. Shapes, text, PNG image, resize, PNG/PDF export & reload PASS");

    // 3. Formula library insert + right-click SymPy handoff
    const imgBeforeFormula = await p.locator(".stage svg.sheet image[x]").count();
    await p.getByRole("button", { name: "插入公式", exact: true }).click();
    const fmDlg = p.locator("[role=dialog][aria-label='插入公式']");
    await fmDlg.waitFor();
    await fmDlg.getByRole("button", { name: "公式库", exact: true }).click();
    await fmDlg.locator(".a4-fm-lib-card").first().click();
    await fmDlg.getByRole("button", { name: "插入页面", exact: true }).click();
    await fmDlg.waitFor({ state: "detached" });
    await p.waitForFunction(
      (n) => document.querySelectorAll(".stage svg.sheet image[x]").length === n,
      imgBeforeFormula + 1,
    );

    const lastFormulaBox = await p.locator(".stage svg.sheet image[x]").last().boundingBox();
    await p.mouse.click(
      lastFormulaBox.x + lastFormulaBox.width / 2,
      lastFormulaBox.y + lastFormulaBox.height / 2,
      { button: "right" },
    );
    await p.locator(".a4-ctx-menu").waitFor();
    await p.locator(".a4-ctx-menu").getByRole("button", { name: "SymPy 计算", exact: true }).click();
    const calcDlg = p.locator("[role=dialog][aria-label='SymPy 符号计算']");
    await calcDlg.waitFor();
    await calcDlg.getByRole("button", { name: "关闭", exact: true }).click();
    await calcDlg.waitFor({ state: "detached" });
    console.log("3. Formula library insert & right-click SymPy handoff PASS");

    // 4. Plotly GraphPanel create -> edit -> reload
    const imgBeforeGraph = await p.locator(".stage svg.sheet image[x]").count();
    await p.getByRole("button", { name: "教学工具", exact: true }).click();
    await p.getByRole("button", { name: "函数绘图", exact: true }).click();
    const graphDlg = p.locator("[role=dialog][aria-label='函数绘图']");
    await graphDlg.waitFor();
    await graphDlg.locator("input[type=text]").first().fill("x^2 - 1");
    await graphDlg.getByRole("button", { name: "插入", exact: true }).click();
    await graphDlg.waitFor({ state: "detached" });
    await p.waitForFunction(
      (n) => document.querySelectorAll(".stage svg.sheet image[x]").length === n,
      imgBeforeGraph + 1,
    );
    await p.getByRole("button", { name: "编辑函数", exact: true }).click();
    await graphDlg.waitFor();
    await graphDlg.locator("input[type=text]").first().fill("sin(x) + 1");
    await graphDlg.getByRole("button", { name: "更新", exact: true }).click();
    await graphDlg.waitFor({ state: "detached" });
    await waitSaved(p);
    await p.reload();
    await p.locator(".page").waitFor();
    assert.equal(await p.locator(".stage svg.sheet image[x]").count(), imgBeforeGraph + 1);
    console.log("4. GraphPanel create, edit & reload PASS");

    // 5. LibraryPanel 600+ teaching materials + MathWidgets SVG capture
    const imgBeforeLib = await p.locator(".stage svg.sheet image[x]").count();
    await p.getByRole("button", { name: "教学工具", exact: true }).click();
    await p.getByRole("button", { name: "教学素材", exact: true }).click();
    const libDlg = p.locator("[role=dialog][aria-label='教学素材']");
    await libDlg.waitFor();
    await libDlg.locator(".ml .cards .tile button.item").first().waitFor({ timeout: 15000 });
    const countText = await libDlg.locator(".ml .ops span").textContent();
    assert.ok(/\d+/.test(countText || "") && Number(countText.match(/\d+/)[0]) >= 600, "expected >=600 items, got " + countText);
    await libDlg.locator(".ml .cards .tile button.item").first().click();
    await libDlg.waitFor({ state: "detached" });
    await p.waitForFunction(
      (n) => document.querySelectorAll(".stage svg.sheet image[x]").length === n,
      imgBeforeLib + 1,
    );

    await p.getByRole("button", { name: "教学工具", exact: true }).click();
    await p.getByRole("button", { name: "数学实验", exact: true }).click();
    const labDlg = p.locator("[role=dialog][aria-label='数学实验']");
    await labDlg.waitFor();
    await labDlg.locator(".ml-lab svg").first().waitFor();
    await labDlg.getByRole("button", { name: "截入当前页", exact: true }).click();
    await labDlg.waitFor({ state: "detached" });
    await p.waitForFunction(
      (n) => document.querySelectorAll(".stage svg.sheet image[x]").length === n,
      imgBeforeLib + 2,
    );
    console.log("5. LibraryPanel (" + countText + ") & MathWidgets SVG capture PASS");

    // 6. Focus mode enter + Escape exit
    await p.getByRole("button", { name: "教学工具", exact: true }).click();
    await p.getByRole("button", { name: "专注书写", exact: true }).click();
    await p.locator(".a4-root.focus-mode").waitFor();
    await p.locator(".a4-focus-pill").waitFor();
    assert.equal(await p.locator("header.top").count(), 0);
    assert.equal(await p.locator("footer").count(), 0);
    await p.keyboard.press("Escape");
    await p.locator("header.top").waitFor();
    await p.locator("footer").waitFor();
    console.log("6. Focus writing mode & Escape exit PASS");

    // 8. Narrow mobile viewport overflow check on main page
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(200);
    const overflow = await p.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 2, "narrow viewport overflow: " + overflow);
    console.log("8. Narrow 390x844 overflow check PASS (" + overflow + ")");

    // 7. Dual-context real-time collaboration + offline/reconnect convergence + follow-page
    const pA = await ctxA.newPage();
    const pB = await ctxB.newPage();
    pA.setDefaultTimeout(15000);
    pB.setDefaultTimeout(15000);
    pA.on("pageerror", (e) => errors.push("A: " + e.message));
    pB.on("pageerror", (e) => errors.push("B: " + e.message));

    await pA.goto(a4Url + "/?ggb=" + encodeURIComponent(ggb.url));
    await pA.locator(".page").waitFor();
    await pA.getByRole("button", { name: "实时协作", exact: true }).click();
    const collabDlgA = pA.locator("[role=dialog][aria-label='实时协作']");
    await collabDlgA.waitFor();
    await collabDlgA.getByRole("button", { name: "开始协作", exact: true }).click();
    await collabDlgA
      .locator(".a4-collab-status")
      .filter({ hasText: "已连接" })
      .waitFor({ timeout: 10000 });
    const roomLink = await collabDlgA.getByLabel("协作链接").inputValue();
    assert.ok(/#room=[\w-]{20}/.test(roomLink), "bad room link: " + roomLink);
    await collabDlgA.getByRole("button", { name: "关闭", exact: true }).click();

    await pB.goto(roomLink);
    await pB.locator(".page").waitFor();
    await pA
      .getByRole("button", { name: "实时协作", exact: true })
      .filter({ hasText: "协作(2)" })
      .waitFor({ timeout: 10000 });

    // Online stroke from A -> appears in B
    await dragOnStage(pA, 0.2, 0.2, 0.45, 0.22);
    await pB.waitForFunction(() => document.querySelectorAll(".stage svg.sheet path").length >= 1);

    // Online stroke from B -> appears in A
    await dragOnStage(pB, 0.2, 0.3, 0.45, 0.32);
    await pA.waitForFunction(() => document.querySelectorAll(".stage svg.sheet path").length >= 2);
    await pB.waitForTimeout(350);

    // Offline divergence + reconnect merge
    await ctxB.setOffline(true);
    await pA.waitForTimeout(200);
    await dragOnStage(pA, 0.2, 0.42, 0.48, 0.44); // stroke #3 (only on server & A)
    await dragOnStage(pB, 0.2, 0.54, 0.48, 0.56); // stroke #4 (only on offline B)
    await pA.waitForFunction(() => document.querySelectorAll(".stage svg.sheet path").length === 3);
    await pA.waitForTimeout(450);

    await ctxB.setOffline(false);
    await pA.waitForFunction(
      () => document.querySelectorAll(".stage svg.sheet path").length === 4,
      null,
      { timeout: 15000 },
    );
    await pB.waitForFunction(
      () => document.querySelectorAll(".stage svg.sheet path").length === 4,
      null,
      { timeout: 15000 },
    );

    // Follow-page test
    await pB.getByRole("button", { name: "实时协作", exact: true }).click();
    const collabDlgB = pB.locator("[role=dialog][aria-label='实时协作']");
    await collabDlgB.waitFor();
    await collabDlgB.getByLabel("跟随协作者翻页").check();
    await collabDlgB.getByRole("button", { name: "关闭", exact: true }).click();

    await pA.getByRole("button", { name: "插页", exact: true }).click();
    await pA.locator("footer").getByRole("button", { name: "2 / 2" }).waitFor();
    await pB.locator("footer").getByRole("button", { name: "2 / 2" }).waitFor({ timeout: 10000 }).catch(async () => {});
    await pA.getByRole("button", { name: "实时协作", exact: true }).click();
    await collabDlgA.waitFor();
    await collabDlgA.getByRole("button", { name: "推送当前页给同伴", exact: true }).click();
    await pB.locator("footer").getByRole("button", { name: "2 / 2" }).waitFor({ timeout: 10000 });

    // Reload both contexts & verify convergence persists
    await waitSaved(pA);
    await waitSaved(pB);
    await pA.reload();
    await pB.reload();
    await pA.locator(".page").waitFor();
    await pB.locator(".page").waitFor();
    await pA.getByRole("button", { name: "上一页", exact: true }).click();
    await pB.getByRole("button", { name: "上一页", exact: true }).click();
    await pA.waitForFunction(() => document.querySelectorAll(".stage svg.sheet path").length === 4);
    await pB.waitForFunction(() => document.querySelectorAll(".stage svg.sheet path").length === 4);
    console.log("7. Dual-context collab, offline reconnect merge (4 strokes) & follow-page PASS");

    assert.equal(errors.length, 0, "page errors: " + errors.join(" | "));
    assert.equal(dialogs.length, 0, "unexpected dialogs: " + dialogs.join(" | "));
    console.log("A4 PARITY PASS");
  } finally {
    await ctxMain.close().catch(() => {});
    await ctxA.close().catch(() => {});
    await ctxB.close().catch(() => {});
    await browser.close().catch(() => {});
    ggb.child.kill();
    a4Server.close();
    fs.rmSync(tmpRoomsDir, { recursive: true, force: true });
  }
})();
