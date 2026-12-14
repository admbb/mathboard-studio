const { page, pw } = require("./view.cjs"),
  assert = require("node:assert/strict");
(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  try {
    const p = await page(b, 1280, 800);
    await p.btn("公式");
    await p.locator(".mb-pane button[title=分数]").click();
    await p.getByLabel("分子", { exact: true }).fill("x+1");
    await p.getByLabel("分母", { exact: true }).fill("x-1");
    const value = () => p.locator(".mb-pane textarea").inputValue();
    assert.equal(await value(), "\\dfrac{x+1}{x-1}");
    await p.btn("专注画布");
    await p.btn("退出专注");
    await p.locator(".mb-pane").getByText("LaTeX 源码").click();
    assert.equal(await value(), "\\dfrac{x+1}{x-1}");
    await p.locator(".mb-pane").getByText("手写识别").click();
    await p.locator("#mer").getByText("关闭", { exact: true }).click();
    assert.equal(await value(), "\\dfrac{x+1}{x-1}");
    console.log("formula PASS");
  } finally {
    await b.close();
  }
})();
