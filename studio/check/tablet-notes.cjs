const { pw, page } = require("./view.cjs"),
  { file } = require("./notes.cjs"),
  assert = require("assert");
(async () => {
  process.env.LIVE = "http://127.0.0.1:5000/";
  const browser = process.argv[2] || "webkit";
  const b = await pw[browser].launch(
    browser === "chromium" ? { channel: "chrome" } : {},
  );
  try {
    const p = await page(b, 820, 1180, true);
    p.setDefaultTimeout(24000);
    const note = (t) =>
      p.locator(".notebook").getByText(t, { exact: true }).tap();
    await p.btn("笔记");
    await note("新建笔记");
    await p.waitForTimeout(600);
    await p.snap(browser + "-portrait");
    await p.setViewportSize({ width: 1180, height: 820 });
    await note("插页");
    await p.waitForTimeout(450);
    await p.locator("select[aria-label=视图]").selectOption("双页");
    await p.waitForTimeout(350);
    console.log(
      "double",
      await p.evaluate(() =>
        __mathBoard.getSceneElements().map((e) => [e.x, e.y]),
      ),
    );
    await p.snap(browser + "-landscape");
    await p.locator(".notebook input[multiple]").setInputFiles(await file(10));
    await p.waitForFunction(
      () =>
        __mathBoard
          .getSceneElements()
          .some(
            (e) => e.customData?.nbPage?.pdf && e.customData.nbPage.rendered,
          ),
      null,
      { timeout: 14000 },
    );
    await note("适页");
    await p.btn("关闭面板");
    await p.snap(browser + "-pdf");
    await p.btn("计算");
    await p.locator(".calc textarea").fill("1/3+1/6");
    await p.getByText("计算结果", { exact: true }).tap();
    await p.locator(".calc-tex").waitFor();
    await p.snap(browser + "-calc");
    console.log(browser, "PASS");
  } finally {
    await b.close();
  }
})();
