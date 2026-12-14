const { page, pw } = require("./view.cjs"),
  assert = require("node:assert/strict");
(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  try {
    const p = await page(b, 1600, 920);
    const rect = p
      .locator("label:has(input[data-testid=toolbar-rectangle])")
      .first();
    await rect.click();
    await p.waitForTimeout(350);
    await p.mouse.move(560, 380);
    await p.mouse.down();
    await p.mouse.move(634, 449, { steps: 4 });
    await p.mouse.up();
    const n = () => p.evaluate(() => __mathBoard.getSceneElements().length);
    assert.equal(await n(), 1);
    await p.keyboard.press("Control+z");
    await p.waitForTimeout(250);
    assert.equal(await n(), 0);
    await p.keyboard.press("Control+Shift+z");
    await p.waitForTimeout(250);
    assert.equal(await n(), 1);
    await p.keyboard.press("Escape");
    await p.waitForTimeout(350);
    const q = await rect.boundingBox();
    await p.mouse.move(q.x + 10, q.y + 10);
    await p.mouse.down();
    await p.waitForTimeout(650);
    await p.mouse.up();
    await p.waitForSelector(".mb-pane[aria-label=工具]");
    await p.btn("固定图片");
    await p.btn("前移图片");
    const grip = await p.locator(".grip.left").boundingBox();
    await p.mouse.move(grip.x + 3, 390);
    await p.mouse.down();
    await p.mouse.move(grip.x + 70, 390, { steps: 4 });
    await p.mouse.up();
    await p.waitForTimeout(350);
    const size = await p.locator(".mb-pane").evaluate((e) => e.clientWidth);
    assert.ok(size > 400);
    await p.btn("设置");
    await p.btn("深色");
    await p.waitForTimeout(1200);
    await p.reload();
    await p.waitForSelector(".mb-pane[aria-label=设置]");
    assert.equal(
      await p.locator(".mb-pane").evaluate((e) => e.clientWidth),
      size,
    );
    assert.equal(
      await p.evaluate(() => __mathBoard.getAppState().theme),
      "dark",
    );
    assert.equal(await n(), 1);
    console.log("undo redo long press resize reload theme OK", size);
    await p.btn("系统");
    await p.emulateMedia({ colorScheme: "light" });
    await p.waitForFunction(() => __mathBoard.getAppState().theme === "light");
    await p.btn("关闭面板");
    console.log(
      await p.evaluate(async () => {
        const a = __mathBoard,
          r = a.getSceneElements()[0];
        const els = Array.from({ length: 1000 }, (_, i) => ({
          ...r,
          id: "example" + i,
          index: null,
          x: (i % 40) * 34,
          y: Math.floor(i / 40) * 32,
          width: 18,
          height: 16,
        }));
        const start = performance.now();
        a.updateScene({ elements: els, appState: { selectedElementIds: {} } });
        const frame = () => new Promise(requestAnimationFrame);
        await frame();
        await frame();
        const paint = performance.now() - start;
        const times = [];
        for (let i = 0; i < 40; i++) {
          let t = performance.now();
          a.updateScene({ appState: { scrollX: i * 3 } });
          await frame();
          times.push(performance.now() - t);
        }
        times.sort((a, b) => a - b);
        return {
          count: a.getSceneElements().length,
          paint,
          median: times[20],
          p95: times[37],
        };
      }),
    );
    await p.btn("素材");
    await p.waitForSelector(".ml .tile");
    console.log("tiles", await p.locator(".ml .tile").count());
    await p.locator(".ml .item").first().click();
    await p.waitForTimeout(400);
    assert.ok((await n()) > 1000);
    console.log("insert PASS");
  } finally {
    await b.close();
  }
})();
