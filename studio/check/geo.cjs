const {
  setup,
  open,
  ready,
  select,
  click,
  closed,
  scene,
  command,
  app,
  pw,
} = require("../../../ggb-check/run.cjs");
const assert = require("node:assert/strict");
(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  try {
    const p = await setup(b, {
      hasTouch: true,
      isMobile: true,
      viewport: { width: 820, height: 1180 },
    });
    await p.locator(".gg-entry").tap();
    await click(p, "使用本机运行包");
    let f = await ready(p);
    await click(p, "全屏");
    await p.waitForTimeout(450);
    assert.equal(
      await p.locator(".gg-shell").evaluate((e) => e.offsetWidth),
      820,
    );
    await click(p, "退出全屏");
    await p
      .locator(".gg-layer input[type=file]")
      .setInputFiles("ggb-check/test.ggb");
    await p.waitForTimeout(650);
    f = await ready(p);
    assert.ok(await f.evaluate(() => mathGgb.exists("A")));
    for (const [width, height] of [
      [820, 1180],
      [1180, 820],
      [768, 1024],
    ]) {
      await p.setViewportSize({ width, height });
      await click(p, "左右分屏");
      await p.waitForTimeout(650);
      let dims = await p.evaluate(() => [
        window.__mathBoard.getAppState().width,
        document.querySelector(".gg-shell").clientWidth,
        document.querySelector(".gg-shell").scrollWidth,
        document.querySelector(".gg-stage").clientHeight,
        innerWidth,
      ]);
      console.log("tablet", dims);
      assert.ok(
        dims[1] >= dims[2] - 1 && dims[0] < width * 0.51 && dims[3] > 300,
      );
      console.log(
        "bounds",
        await f.evaluate(() => mathGgb.getViewProperties(1)),
      );
      await p.screenshot({ path: "ggb-check/tablet" + width + ".png" });
      await click(p, "恢复弹窗");
      await p.waitForTimeout(650);
    }
    await click(p, "插入 PNG");
    await closed(p);
    const a = await setup(b);
    await a.locator(".mb-actions button[aria-label=实时协作]").click();
    await a
      .getByText(/开始会话|开始协作/)
      .first()
      .click();
    await a.waitForTimeout(1000);
    await a.mouse.click(1030, 310);
    const address = "https://192.168.100.82:5443/" + new URL(a.url()).hash;
    assert.ok(address.includes("#room="));
    const c = await setup(b, {}, address);
    await c.waitForTimeout(1200);
    f = await open(a);
    await command(f, "P=(2,3)");
    await command(f, "f(x)=x^2");
    await click(a, "插入 SVG");
    await closed(a);
    await c.waitForFunction(
      () =>
        window.__mathBoard
          .getSceneElements()
          .some(
            (e) =>
              e.customData?.geogebra && window.__mathBoard.getFiles()[e.fileId],
          ),
      null,
      { timeout: 18000 },
    );
    console.log("peer", await scene(c));
    await c.evaluate(() => {
      const a = window.__mathBoard;
      a.updateScene({
        appState: {
          selectedElementIds: { [a.getSceneElements()[0].id]: true },
        },
      });
    });
    f = await open(c, true);
    assert.ok(
      await f.evaluate(() => mathGgb.exists("P") && mathGgb.exists("f")),
    );
    await command(f, "Q=(1,1)");
    await click(c, "更新 PNG");
    await closed(c);
    await a.waitForFunction(
      () =>
        window.__mathBoard
          .getSceneElements()
          .some(
            (e) =>
              e.customData?.geogebra?.format === "png" &&
              window.__mathBoard.getFiles()[e.fileId],
          ),
      null,
      { timeout: 17000 },
    );
    console.log("host", await scene(a));
    console.log("PASS");
  } finally {
    await b.close();
  }
})();
