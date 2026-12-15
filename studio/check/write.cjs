const { pw, page } = require("./view.cjs"),
  assert = require("node:assert/strict");
(async () => {
  const engine = process.argv[2] || "chromium";
  const b = await pw[engine].launch(
    engine === "chromium" ? { channel: "chrome" } : {},
  );
  try {
    const p = await page(b, 1280, 860, true);
    p.setDefaultTimeout(5000);
    const btn = (t) =>
      p.locator('.nb-write button[aria-label="' + t + '"]').tap();
    const note = (t) =>
      p
        .locator(".notebook")
        .getByRole("button", { name: t, exact: true })
        .tap();
    await p.btn("笔记");
    await note("新建笔记");
    await p.waitForTimeout(480);
    await note("沉浸书写");
    await p.waitForTimeout(650);
    const scene = () =>
      p.evaluate(() =>
        __mathBoard
          .getSceneElements()
          .map((e) => [e.type, e.strokeColor, e.opacity, e.strokeWidth]),
      );
    const line = async (y) => {
      await p.mouse.move(502, y);
      await p.mouse.down();
      await p.mouse.move(761, y, { steps: 18 });
      await p.mouse.up();
      await p.waitForTimeout(230);
    };
    console.log(
      "write",
      await p.locator(".nb-write").count(),
      await p.evaluate(() => [
        __mathBoard.getAppState().activeTool.type,
        __mathBoard.getAppState().width,
      ]),
    );
    await p.snap("write-desktop");
    await btn("书写设置");
    await p.getByText("仅用触控笔书写", { exact: true }).tap();
    await btn("书写设置");
    await p.touchscreen.tap(620, 380);
    await p.waitForTimeout(350);
    assert.equal((await scene()).length, 1);
    assert.equal(
      await p.evaluate(() => __mathBoard.getAppState().activeTool.type),
      "freedraw",
    );
    await btn("笔色2");
    await line(320);
    await btn("荧光笔");
    await btn("颜色与粗细");
    await btn("笔宽 14");
    await line(365);
    console.log(await scene());
    assert.deepEqual((await scene()).slice(1), [
      ["freedraw", "#2356b9", 100, 2],
      ["freedraw", "#ffda18", 36, 14],
    ]);
    await btn("撤销书写");
    await p.waitForTimeout(250);
    assert.equal((await scene()).length, 2);
    await btn("重做书写");
    await p.waitForTimeout(250);
    assert.equal((await scene()).length, 3);
    await btn("添加书签");
    await btn("在后面插页");
    await p.waitForTimeout(520);
    await btn("跳转页码");
    await p.getByText(/书签 · 第 1 页/).tap();
    await btn("钢笔");
    await btn("书写设置");
    await p.getByText("工具栏置底", { exact: true }).tap();
    await btn("书写设置");
    for (const [width, height] of [
      [820, 1180],
      [390, 844],
      [320, 670],
      [1180, 820],
    ]) {
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(350);
      await btn("整页显示");
      await p.snap("write-" + width);
      if (width === 390) {
        const n = (await scene()).length;
        await p.mouse.move(148, 350);
        await p.mouse.down();
        await p.mouse.move(235, 410, { steps: 12 });
        await p.mouse.up();
        await p.waitForTimeout(360);
        assert.equal((await scene()).length, n + 1);
        await btn("撤销书写");
        await p.waitForTimeout(360);
        assert.equal((await scene()).length, n);
        console.log("mobile undo PASS");
      }
      const hidden = await p.locator(".nb-write button").evaluateAll((all) =>
        all
          .filter((x) => {
            const r = x.getBoundingClientRect();
            return (
              r.left < 0 ||
              r.right > innerWidth ||
              r.bottom > innerHeight ||
              !x.contains(
                document.elementFromPoint(
                  r.x + r.width / 2,
                  r.y + r.height / 2,
                ),
              )
            );
          })
          .map((x) => x.title),
      );
      console.log(width, hidden);
      assert.equal(hidden.length, 0);
    }
    await btn("返回笔记");
    await p.waitForTimeout(450);
    await note("沉浸书写");
    await p.waitForTimeout(450);
    assert.equal(
      await p.locator(".nb-write").getAttribute("data-bottom"),
      "true",
    );
    await btn("荧光笔");
    assert.equal(
      await p.evaluate(() => __mathBoard.getAppState().currentItemStrokeWidth),
      14,
    );
    await btn("返回笔记");
    await p.waitForTimeout(450);
    assert.equal(
      await p.evaluate(() => __mathBoard.getAppState().currentItemOpacity),
      100,
    );
    console.log(engine, "writing PASS");
  } finally {
    await b.close();
  }
})();
