const { page, pw } = require("./view.cjs"),
  assert = require("node:assert/strict");
async function run(b) {
  const p = await page(b),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const scene = () =>
    p.evaluate(() =>
      __mathBoard
        .getSceneElements()
        .map((e) => [
          e.id,
          e.type,
          e.customData?.excalimath_latex,
          !!__mathBoard.getFiles()[e.fileId],
        ]),
    );
  const wait = (n) =>
    p.waitForFunction((n) => __mathBoard.getSceneElements().length >= n, n, {
      timeout: 16000,
    });
  try {
    await p.snap("desktop");
    console.log(
      "initial",
      await p.evaluate(() =>
        performance
          .getEntriesByType("resource")
          .filter((x) => x.name.includes("/mb/"))
          .map((x) => x.name.split("/").pop()),
      ),
    );
    await p.btn("自由落笔");
    await p.waitForTimeout(600);
    assert.equal(
      await p.evaluate(async () => {
        let s = new Set();
        for (let i = 0; i < 20; i++) {
          await new Promise(requestAnimationFrame);
          s.add(document.body.dataset.props);
        }
        return [...s].join();
      }),
      "true",
    );
    console.log(
      await p.evaluate(() =>
        document
          .querySelector("input[type=range]")
          ?.parentElement?.outerHTML.slice(0, 380),
      ),
    );
    await p.mouse.move(215, 220);
    await p.mouse.down();
    await p.mouse.move(265, 228, { steps: 10 });
    await p.mouse.up();
    await wait(1);
    await p.evaluate(() => __mathBoard.setActiveTool({ type: "selection" }));
    await p.btn("数学研究");
    await p.locator(".mb-pane textarea").fill("f(x)=x^2-4");
    await p.btn("课堂教学");
    await p.btn("作业批改");
    await p.btn("红笔订正");
    await p.waitForTimeout(250);
    console.log(
      "review",
      await p.evaluate(() => __mathBoard.getAppState().currentItemStrokeColor),
    );
    assert.equal((await scene()).length, 1);
    await p.keyboard.press("v");
    await p.btn("数学研究");
    await p.locator(".mb-pane textarea").fill("f(x)=x^2-4");
    const insert = () =>
      p.locator(".mb-pane").getByText("插入", { exact: true }).last().click();
    await insert();
    await wait(2);
    console.log(await scene());
    await p.btn("函数");
    await p.locator(".mb-pane input").first().fill("x^2-4");
    await p.waitForTimeout(1400);
    await p.snap("function");
    await insert();
    await wait(3);
    await p.evaluate(() =>
      __mathBoard.updateScene({
        elements: __mathBoard
          .getSceneElements()
          .map((e, i) =>
            i === 0
              ? { ...e, isDeleted: true, version: e.version + 1 }
              : i === 1
                ? { ...e, y: 130, version: e.version + 1 }
                : e,
          ),
      }),
    );
    await p.btn("公式");
    await p
      .locator(".mb-pane textarea")
      .fill("x_{1,2}=\\dfrac{-b\\pm\\sqrt{b^2-4ac}}{2a}");
    await p.snap("teaching");
    await p.btn("素材");
    await p.getByText("600 项", { exact: true }).waitFor();
    await p.snap("materials");
    await p.btn("实验");
    await p.waitForTimeout(450);
    console.log("lab", (await p.locator(".ml").innerText()).slice(0, 110));
    await p.btn("设置");
    await p.btn("深色");
    await p.snap("night");
    await p.btn("工具");
    await p.btn("固定图片");
    await p.btn("前移图片");
    await p.btn("关闭面板");
    await p.btn("专注画布");
    await p.keyboard.press("Escape");
    await p.waitForSelector(".mb-head");
    await p.keyboard.press("Control+Shift+m");
    await p.waitForSelector("#mer");
    await p.locator("#mer").getByText("关闭").click();
    await p.btn("文档");
    await p.btn("导出图片");
    await p.waitForSelector(".Modal");
    await p.snap("export");
    console.log("PASS", await scene(), errors);
    assert.deepEqual(errors, []);
  } catch (e) {
    await p.snap("fail");
    throw e;
  }
}
(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  try {
    await run(b);
  } finally {
    await b.close();
  }
})();
