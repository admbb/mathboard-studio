const { page, pw } = require("./view.cjs"),
  assert = require("assert");
(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  try {
    const p = await page(b);
    console.log(await p.evaluate(() => Object.keys(__mbNative)));
    if (!process.env.LIVE)
      await p.context().grantPermissions(["local-network-access"]);
    await p.btn("计算");
    await p.locator(".calc textarea").fill("x^2-1");
    await p.locator(".calc select").first().selectOption("factor");
    const click = (t) =>
      p.locator(".calc").getByText(t, { exact: true }).click();
    await click("计算结果");
    await p.waitForTimeout(1650);
    console.log((await p.locator(".calc").innerText()).slice(-210));
    await click("插入白板");
    await p.snap("calculator");
    const el = await p.evaluate(() => {
      const a = __mathBoard,
        e = a.getSceneElements()[0],
        s = a.getAppState();
      return [
        (e.x + e.width / 2 + s.scrollX) * s.zoom.value + s.offsetLeft,
        (e.y + e.height / 2 + s.scrollY) * s.zoom.value + s.offsetTop,
      ];
    });
    await p.mouse.click(...el, { button: "right" });
    await p.waitForSelector(".calc-menu");
    await p.mouse.click(800, 630);
    await click("MathLive");
    await p.waitForSelector("math-field");
    await p.waitForTimeout(600);
    assert.ok(await p.locator("math-field").evaluate((m) => !!m.value));
    console.log("calc PASS");
  } finally {
    await b.close();
  }
})();
