const { page, pw } = require("./view.cjs"),
  assert = require("node:assert/strict");
(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  try {
    const p = await page(b, 820, 1180, true);
    await p.locator(".mb-rail button[aria-label=公式]").tap();
    await p.locator(".mb-pane textarea").fill("y=\\dfrac{1}{2}x^2+3");
    await p.snap("tablet");
    for (const [width, height] of [
      [1180, 820],
      [1280, 800],
      [390, 844],
      [844, 390],
      [360, 740],
    ]) {
      await p.setViewportSize({ width, height });
      await p.snap("touch" + width);
      const results = await p.evaluate(() =>
        [
          ...document.querySelectorAll(
            ".mb-pane,.mb-head,.mb-rail,.mb-pane [role=tabpanel]",
          ),
        ].map((e) => [e.clientWidth, e.scrollWidth, e.offsetHeight]),
      );
      console.log(width, results);
      assert.ok(results.every(([client, scroll]) => scroll <= client + 1));
    }
    await p.locator(".mb-pane").getByText("LaTeX 源码").tap();
    await p.snap("mobile");
    await p.locator(".mb-pane").getByText("插入", { exact: true }).tap();
    await p.waitForFunction(() => __mathBoard.getSceneElements().length === 1);
    await p.btn("关闭面板");
    await p.btn("设置");
    await p.btn("左手书写");
    await p.btn("关闭面板");
    await p.btn("实时协作");
    await p.waitForSelector(".Modal");
    console.log("TOUCH PASS");
  } finally {
    await b.close();
  }
})();
