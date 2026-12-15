const assert = require("node:assert/strict");
const { page, pw } = require("./view.cjs");
const { open, command, closed, scene } = require("../../../ggb-check/run.cjs");
(async () => {
  const browser = await pw.chromium.launch({ channel: "chrome" });
  try {
    const p = await page(browser);
    const dialogs = [];
    p.on("dialog", async (d) => {
      dialogs.push(d.message());
      await d.accept();
    });
    const check = async () =>
      assert.equal(
        await p.locator(".encrypted-icon:visible,.help-icon:visible").count(),
        0,
      );
    await check();
    const frame = await open(p);
    await command(frame, "A=(1,2)");
    await p.locator(".gg-bar .grow").filter({ hasText: "关闭" }).click();
    await closed(p);
    assert.deepEqual(dialogs, []);
    assert.deepEqual(await scene(p), []);
    const next = await open(p);
    await command(next, "B=(2,3)");
    await p.getByRole("button", { name: "插入 SVG", exact: true }).click();
    await closed(p);
    const before = await scene(p);
    assert.equal(before.length, 1);
    const reopened = await open(p, true);
    assert.ok(await reopened.evaluate(() => mathGgb.exists("B")));
    await p.locator(".gg-bar .grow").filter({ hasText: "关闭" }).click();
    await closed(p);
    assert.deepEqual(dialogs, []);
    assert.deepEqual(await scene(p), before);
    for (const [width, height] of [
      [820, 1180],
      [390, 844],
    ]) {
      await p.setViewportSize({ width, height });
      await check();
    }
    console.log("PASS silent close, insert, reopen, footer");
  } finally {
    await browser.close();
  }
})();
