const { page, pw } = require("./view.cjs"),
  assert = require("node:assert/strict");
(async () => {
  process.env.LIVE = "https://192.168.100.82:5443/";
  const b = await pw.webkit.launch();
  try {
    const p = await page(b, 1180, 820, true);
    p.setDefaultTimeout(12000);
    const tap = (t) =>
      p.locator('.nb-write button[aria-label="' + t + '"]').tap();
    await p.btn("笔记");
    await p.getByText("新建笔记", { exact: true }).tap();
    await p.waitForTimeout(500);
    await p.getByText("沉浸书写", { exact: true }).tap();
    await p.waitForTimeout(600);
    async function draw(x, y, X, Y) {
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(X, Y, { steps: 12 });
      await p.mouse.up();
      await p.waitForTimeout(200);
    }
    await draw(515, 360, 550, 410);
    await draw(550, 360, 515, 410);
    await draw(680, 440, 720, 440);
    await tap("书写设置");
    await tap("矩形套索");
    await p.waitForTimeout(350);
    await draw(460, 320, 598, 450);
    await tap("转公式");
    await p.waitForFunction(
      () => document.querySelector("#mer textarea")?.value,
      null,
      { timeout: 45000 },
    );
    await p.locator("#mer textarea").last().fill("x");
    await p.getByText("替换原笔迹", { exact: true }).tap();
    await p.waitForTimeout(500);
    const types = () =>
      p.evaluate(() =>
        __mathBoard
          .getSceneElements()
          .map((e) =>
            e.customData?.nbPage
              ? "paper"
              : e.customData?.excalimath_latex || e.type,
          ),
      );
    console.log(await types());
    assert.deepEqual(await types(), ["paper", "x", "freedraw"]);
    await tap("撤销书写");
    await p.waitForTimeout(450);
    assert.deepEqual(await types(), [
      "paper",
      "freedraw",
      "freedraw",
      "freedraw",
    ]);
    console.log("A4 selection + untouched stroke + undo PASS");
  } finally {
    await b.close();
  }
})();
