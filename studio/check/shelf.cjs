const { page, pw } = require("./view.cjs"),
  assert = require("node:assert/strict");
(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  try {
    const p = await page(b, 1450, 920);
    const click = async (t) => {
      await p.getByRole("button", { name: t, exact: true }).first().click();
      await p.waitForTimeout(350);
    };
    await p.btn("笔记");
    await click("新建笔记");
    const name = async (v) => {
      p.once("dialog", (d) => d.accept(v));
      await click("重命名笔记");
    };
    await name("七年级 · 有理数");
    await click("插页");
    await click("沉浸书写");
    await p.waitForTimeout(350);
    const count = async () =>
      await p.locator("[aria-label=跳转页码]").textContent();
    assert.equal(await count(), "2 / 2");
    await click("返回笔记");
    await click("新建笔记");
    await name("平面几何");
    await click("笔记书架");
    p.once("dialog", (d) => d.accept("代数"));
    await click("设置科目 七年级 · 有理数");
    await click("置顶 七年级 · 有理数");
    await p.locator(".nw-sample img").first().waitFor();
    await p.snap("shelf");
    const check = async () =>
      assert.ok(
        await p
          .locator(".nw-sample img")
          .evaluateAll(
            (images) =>
              images.length &&
              images.every(
                (img) =>
                  img.getBoundingClientRect().bottom <=
                  img.parentElement.getBoundingClientRect().bottom + 1,
              ),
          ),
      );
    await check();
    await click("列表视图");
    await check();
    await click("网格视图");
    await check();
    await p.locator("[aria-label=筛选科目]").selectOption("代数");
    assert.equal(await p.locator(".nw-cover").count(), 1);
    await p.locator(".nw-cover").first().click();
    await p.waitForTimeout(700);
    console.log("resume", await count());
    assert.equal(await count(), "2 / 2");
    await p.keyboard.press("PageUp");
    await p.waitForTimeout(500);
    assert.equal(await count(), "1 / 2");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(600);
    await p.reload();
    await p.waitForSelector(".mb-head");
    await p.waitForTimeout(900);
    console.log(
      "reload",
      await p.evaluate(() => [
        __mathBoard.getSceneElements().length,
        document.querySelector(".notebook") != null,
      ]),
    );
    if (!(await p.locator(".notebook").count())) await p.btn("笔记");
    await click("笔记书架");
    assert.ok(
      (await p.locator(".nw-cover").first().textContent()).includes("代数"),
    );
    await p.locator("[aria-label=查找笔记]").fill("几何");
    assert.equal(await p.locator(".nw-cover").count(), 1);
    console.log("shelf PASS");
  } finally {
    await b.close();
  }
})();
