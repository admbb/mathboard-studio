const { pw } = require("./view.cjs"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  const p = await b.newPage({
    ignoreHTTPSErrors: true,
    viewport: { width: 1440, height: 960 },
  });
  p.setDefaultTimeout(7000);
  const btn = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
  try {
    await p.goto("http://192.168.100.82:5080/");
    await btn("插页");
    await btn("插入交互对象");
    const body =
      '<input type="range"><script>' +
      fs
        .readFileSync("sdk/bridge.js", "utf8")
        .replace("export function", "function") +
      '\nconst el=document.querySelector("input"),bridge=connectMathObject({restore(v){el.value=v}});el.oninput=()=>bridge.changed(el.value)</script>';
    await p
      .getByLabel("本机资源")
      .setInputFiles({
        name: "mini.html",
        mimeType: "text/html",
        buffer: Buffer.from(body),
      });
    await p.locator(".mo-dialog input[type=checkbox]").check();
    await btn("插入当前页");
    await btn("交互");
    const input = p.frameLocator(".mo-host iframe").locator("input");
    await input.press("ArrowRight");
    await p.waitForTimeout(600);
    await btn("对象");
    await btn("交互");
    await p.waitForTimeout(500);
    assert.equal(await input.inputValue(), "51");
    await btn("对象");
    await p.locator(".mo-bar").getByText("更多").click();
    await p.getByLabel("移至页面").selectOption({ index: 1 });
    await p.getByText("1 / 2", { exact: true }).waitFor();
    await btn("撤销");
    await p.getByText("2 / 2", { exact: true }).waitFor();
    await btn("重做");
    await p.getByText("1 / 2", { exact: true }).waitFor();
    await btn("无限画布");
    await p.waitForSelector(".mb-head");
    await p.screenshot({ path: "studio/check/sdk-board.png" });
    await btn("插入交互对象");
    await p
      .getByLabel("本机资源")
      .setInputFiles({
        name: "mini.svg",
        mimeType: "image/svg+xml",
        buffer: Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="24" fill="blue"/></svg>',
        ),
      });
    await btn("插入当前页");
    await btn("交互");
    await p.locator(".mo-host img").waitFor();
    await p.locator(".mo-bar").getByText("更多").click();
    await btn("保存当前画面");
    await p.waitForFunction(
      () => __mathBoard.getSceneElements()[0].customData.mathObject.hasCover,
    );
    await btn("对象");
    await p.waitForTimeout(2000);
    await btn("A4 笔记");
    await p.getByText("1 / 2", { exact: true }).waitFor();
    assert.equal(p.context().pages().length, 1);
    await p.setViewportSize({ width: 390, height: 844 });
    await p.locator(".ms-switch select").waitFor();
    await p.screenshot({ path: "studio/check/sdk-phone.png" });
    await p.locator(".ms-switch select").selectOption("0");
    await p.waitForFunction(
      () => window.__mathBoard?.getSceneElements()?.length === 1,
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS one tab A4 -> board -> A4 -> board, bridge restore, cross-page undo/redo, local image snapshot",
    );
  } catch (e) {
    console.error(String(e).slice(0, 550), errors);
    await p.screenshot({ path: "studio/check/switch-fail.png" });
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
