const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const esbuild = require("esbuild");
const { page: openBoard, pw } = require("./view.cjs");

function loadMathBundle() {
  const entry = `
    export * from ${JSON.stringify(path.resolve("features/math/service.ts"))};
    export * from ${JSON.stringify(path.resolve("features/math/latexDetect.ts"))};
    export * from ${JSON.stringify(path.resolve("features/math/excalidrawExport.ts"))};
    export { parseMultilineLatex, buildMultilineLatex } from ${JSON.stringify(path.resolve("features/math/MultilineEditor.tsx"))};
    export { MATH_KEYBOARD_CATEGORIES } from ${JSON.stringify(path.resolve("features/math/keyboard.tsx"))};
  `;
  const tmpFile = path.join(os.tmpdir(), "mb-v2-math-test.cjs");
  const res = esbuild.buildSync({
    stdin: { contents: entry, resolveDir: process.cwd(), loader: "ts" },
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: tmpFile,
  });
  if (res.errors?.length) throw new Error(res.errors[0].text);
  delete require.cache[require.resolve(tmpFile)];
  return require(tmpFile);
}

async function runUnitTests(mod) {
  // 1. Offline MathLive fonts check
  for (const dir of [
    "studio/preview/mathlive-fonts",
    "studio/preview/assets/mb/mathlive-fonts",
    "a4/dist/mathlive-fonts",
  ]) {
    const fonts = fs.readdirSync(dir).filter((f) => f.endsWith(".woff2"));
    assert.ok(fonts.length >= 20, `${dir} missing MathLive .woff2 fonts`);
  }

  // 2. 10 categories check
  assert.equal(mod.MATH_KEYBOARD_CATEGORIES.length, 10);
  const expectedCats = [
    "基础",
    "分数",
    "代数",
    "几何",
    "三角",
    "集合",
    "函数",
    "微积分",
    "统计",
    "自定义收藏",
  ];
  assert.deepEqual(
    mod.MATH_KEYBOARD_CATEGORIES.map((c) => c.name),
    expectedCats,
  );

  // 3. MathObject v2 + backward compatibility
  const obj = mod.createMathObject("x^2 + y^2 = r^2", {
    style: { color: "#205fc9", fontSize: 24, background: "#eef5ff", padding: 6 },
    renderMode: "display",
  });
  assert.equal(obj.schemaVersion, 2);
  assert.equal(obj.type, "math-formula");
  const cd = mod.writeMathObjectToCustomData(obj);
  assert.equal(cd.excalimath_latex, "x^2 + y^2 = r^2");
  assert.equal(cd.excalimath_type, "equation");
  const parsedV2 = mod.readMathObjectFromCustomData(cd);
  assert.equal(parsedV2.id, obj.id);

  const parsedLegacy = mod.readMathObjectFromCustomData({
    excalimath_latex: "a+b",
    excalimath_type: "equation",
  });
  assert.equal(parsedLegacy.latex, "a+b");

  // 4. Compatibility check (warnings never mutate/delete user raw source)
  const tikzSrc = "\\tikz \\draw (0,0) -- (1,1); x^2";
  const compatTikz = mod.checkLatexCompatibility(tikzSrc);
  assert.ok(compatTikz.warnings.some((w) => /TikZ/.test(w)));
  const badBraces = mod.checkLatexCompatibility("\\dfrac{1}{2");
  assert.equal(badBraces.valid, false);
  assert.ok(badBraces.errors.length >= 1);

  // 5. Pure vector MathJax SVG render (no foreignObject) + custom styles
  const rendered = mod.renderFormulaSvg("\\dfrac{1}{2}", {
    color: "#cb3547",
    fontSize: 28,
    background: "#fffbeb",
    padding: 8,
  });
  assert.ok(rendered.svg.includes("<svg"));
  assert.equal(rendered.svg.includes("<foreignObject"), false);
  assert.ok(rendered.svg.includes("#cb3547"));
  assert.ok(rendered.svg.includes("#fffbeb"));

  // 6. Multiline parser/builder
  const ml = mod.buildMultilineLatex(["x^2 - 4 = 0", "(x-2)(x+2) = 0"], true);
  assert.ok(ml.includes("\\begin{aligned}"));
  assert.ok(ml.includes("&="));
  const parsedMl = mod.parseMultilineLatex(ml);
  assert.equal(parsedMl.rows.length, 2);

  // 7. Paste LaTeX detector
  assert.equal(mod.detectPastedLatex("$$\\dfrac{1}{x}$$").latex, "\\dfrac{1}{x}");
  assert.equal(mod.detectPastedLatex("\\[a^2+b^2=c^2\\]").latex, "a^2+b^2=c^2");
  assert.equal(mod.detectPastedLatex("今天上课讲平面几何").matched, false);

  // 8. Favorites CRUD & JSON import/export
  const fav = mod.addFavorite({
    label: "韦达定理",
    category: "代数",
    latex: "x_1 + x_2 = -\\dfrac{b}{a}",
  });
  assert.ok(mod.searchFavorites("韦达").some((f) => f.id === fav.id));
  mod.updateFavorite(fav.id, { label: "韦达定理（和）" });
  const json = mod.exportFavoritesJson();
  assert.ok(json.includes("韦达定理（和）"));
  assert.equal(mod.deleteFavorite(fav.id), true);
  const imp = mod.importFavoritesJson(json, "merge");
  assert.equal(imp.imported, 1);

  // 9. Official .excalidraw export + secret stripping + round-trip import
  const exp = mod.exportOfficialExcalidraw({
    title: "测试导出",
    elements: [
      {
        id: "eq1",
        type: "image",
        x: 10,
        y: 20,
        width: 120,
        height: 40,
        customData: {
          ...cd,
          secretToken: "must-strip",
        },
      },
      {
        id: "vid1",
        type: "image",
        x: 10,
        y: 90,
        width: 320,
        height: 180,
        customData: {
          mathObject: {
            type: "video",
            title: "二次函数例题视频",
            video: {
              provider: "bilibili",
              canonicalUrl: "https://www.bilibili.com/video/BV1xx",
            },
          },
        },
      },
    ],
  });
  assert.equal(exp.scene.type, "excalidraw");
  assert.equal(exp.scene.version, 2);
  assert.equal(exp.json.includes("must-strip"), false);
  assert.equal(exp.report.formulaCount, 1);
  assert.equal(exp.report.videoDegradedCount, 1);
  assert.ok(exp.report.unsupportedNotes.length >= 1);

  const reimported = mod.importOfficialExcalidraw(exp.json);
  assert.equal(reimported.restoredFormulas, 1);
  assert.equal(
    reimported.elements[0].customData.mathObjectV2.latex,
    "x^2 + y^2 = r^2",
  );

  console.log("Phase 2 unit tests PASS");
}

async function runBrowserChecks() {
  const b = await pw.chromium.launch({ channel: "chrome" });
  const errors = [];
  const externalCdnRequests = [];
  const fontFailed = [];
  try {
    // A. Independent A4 MathLive V2 + 10-category keyboard + multiline + double-click + zero CDN
    const a4Url = process.env.A4_URL || "http://192.168.100.82:5080/";
    const a4 = await b.newPage({
      viewport: { width: 1280, height: 840 },
      locale: "zh-CN",
    });
    a4.on("pageerror", (e) => errors.push("a4:" + e.message));
    a4.on("request", (req) => {
      const u = req.url();
      if (/unpkg|jsdelivr|cdnjs|googleapis\.com/i.test(u)) {
        externalCdnRequests.push(u);
      }
    });
    a4.on("response", (res) => {
      if (res.url().includes("mathlive-fonts") && res.status() >= 400) {
        fontFailed.push(`${res.status()} ${res.url()}`);
      }
    });

    await a4.goto(a4Url, { waitUntil: "domcontentloaded" });
    await a4.locator(".page").waitFor();
    assert.equal(await a4.locator("input[type=file]").count(), 1);

    await a4.getByRole("button", { name: "插入公式", exact: true }).click();
    const dlg = a4.locator(".a4-formula-modal");
    await dlg.waitFor();

    // MathLive custom element mounts offline
    await dlg.locator("math-field").waitFor({ timeout: 10000 });
    // Verify all 10 keyboard categories present
    assert.equal(await dlg.locator(".mb-v2-kbd-tabs button").count(), 10);
    await dlg.getByRole("tab", { name: "几何", exact: true }).click();
    await dlg.locator(".mb-v2-kbd-key").first().click();

    // Switch to Multiline derivation tab & insert 2-row derivation
    await dlg.getByRole("button", { name: "多行推导", exact: true }).click();
    await dlg.getByLabel("推导第 1 行").fill("a^2 + b^2 = c^2");
    await dlg.getByLabel("推导第 2 行").fill("c = \\sqrt{a^2 + b^2}");
    await dlg.getByRole("button", { name: "插入页面", exact: true }).click();
    await dlg.waitFor({ state: "detached" });

    // Confirm item has MathObjectV2 persisted in page
    await a4.locator(".stage svg image[x]").waitFor();
    // Double click inserted formula to re-open MathLive editor
    const box = await a4.locator(".stage svg image[x]").last().boundingBox();
    await a4.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await dlg.waitFor();
    const editedTex = await dlg.getByLabel("公式 LaTeX").inputValue();
    assert.ok(editedTex.includes("aligned"));
    assert.ok(editedTex.includes("a^2 + b^2"));
    await dlg.getByRole("button", { name: "取消", exact: true }).click();
    await dlg.waitFor({ state: "detached" });
    assert.equal(await a4.locator("input[type=file]").count(), 1);
    await a4.close();

    // B. Infinite Canvas MathLive V2 + 10-category keyboard + multiline + .excalidraw export button
    const board = await openBoard(b, 1440, 900);
    board.on("pageerror", (e) => errors.push("board:" + e.message));
    board.on("request", (req) => {
      const u = req.url();
      if (/unpkg|jsdelivr|cdnjs|googleapis\.com/i.test(u)) {
        externalCdnRequests.push(u);
      }
    });
    board.on("response", (res) => {
      if (res.url().includes("mathlive-fonts") && res.status() >= 400) {
        fontFailed.push(`${res.status()} ${res.url()}`);
      }
    });

    await board.btn("公式");
    await board.locator(".mb-pane math-field").waitFor({ timeout: 10000 });
    // Expand 10-category virtual keyboard and insert symbol without switching away from selection tool
    await board.locator(".mb-pane").getByRole("button", { name: "10 类数学键盘" }).click();
    assert.equal(await board.locator(".mb-pane .mb-v2-kbd-tabs button").count(), 10);
    await board.locator(".mb-pane .mb-v2-kbd-tabs").getByRole("tab", { name: "代数" }).click();
    await board.locator(".mb-pane .mb-v2-kbd-key").first().click();

    await board.locator(".mb-pane textarea").fill("y = x^2 + 1");
    await board.locator(".mb-pane").getByText("插入", { exact: true }).last().click();
    await board.waitForFunction(() => __mathBoard.getSceneElements().length >= 1);
    const insertedEl = await board.evaluate(() => __mathBoard.getSceneElements()[0]);
    assert.equal(insertedEl.customData?.excalimath_latex, "y = x^2 + 1");
    assert.equal(insertedEl.customData?.mathObjectV2?.schemaVersion, 2);

    // Check docs panel has Official .excalidraw compatibility export
    await board.btn("文档");
    await board.locator(".mb-pane").getByText("导出官方 .excalidraw (含报告)").waitFor();
    await board.close();

    assert.deepEqual(externalCdnRequests, [], `Unexpected CDN calls: ${externalCdnRequests}`);
    assert.deepEqual(fontFailed, [], `MathLive font 4xx: ${fontFailed}`);
    assert.deepEqual(errors, [], `Page errors: ${errors}`);
    console.log("Phase 2 browser checks PASS");
  } finally {
    await b.close();
  }
}

(async () => {
  const mod = loadMathBundle();
  await runUnitTests(mod);
  await runBrowserChecks();
})();
