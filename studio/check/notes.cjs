const { page, pw } = require("./view.cjs"),
  assert = require("node:assert/strict");
const { PDFDocument } = require("pdf-lib");
async function file(n) {
  const d = await PDFDocument.create();
  for (let i = 1; i <= n; i++) {
    const t = d.addPage([595.28, 841.89]);
    t.drawText("Worksheet " + i + " - test", { x: 50, y: 730, size: 20 });
    t.drawRectangle({ x: 55, y: 600, width: 100, height: 50, borderWidth: 2 });
  }
  return {
    name: "paper-" + n + ".pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await d.save()),
  };
}
const init = async (b) => {
  const p = await page(b, 1580, 1000);
  p.setDefaultTimeout(11000);
  p.on("dialog", (d) => d.accept());
  p.note = (t) =>
    p
      .locator(".notebook")
      .getByRole("button", { name: t, exact: true })
      .click();
  p.scene = () =>
    p.evaluate(() =>
      __mathBoard
        .getSceneElements()
        .map((e) => [
          e.type,
          e.id,
          e.customData?.nbPage?.order,
          e.customData?.nbPage?.rendered,
          e.customData?.nbInk?.paths?.length,
          e.locked,
          e.version,
        ]),
    );
  await p.btn("笔记");
  return p;
};
async function ink(b) {
  const p = await init(b);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error" && /TypeError|ReferenceError/.test(m.text()))
      errors.push(m.text().slice(0, 150));
  });
  try {
    await p.note("新建笔记");
    await p.waitForTimeout(1000);
    console.log(await p.scene());
    await p.snap("notes");
    const box = await p.evaluate(() => {
      let a = __mathBoard,
        s = a.getAppState(),
        e = a.getSceneElements()[0];
      return [
        (e.x + e.width / 2 + s.scrollX) * s.zoom.value + s.offsetLeft,
        (e.y + e.height / 2 + s.scrollY) * s.zoom.value + s.offsetTop,
      ];
    });
    let [x, y] = box;
    console.log("page center", box);
    const draw = async (x, y, u, v) => {
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(u, v, { steps: 16 });
      await p.mouse.up();
      await p.waitForTimeout(400);
    };
    await p.evaluate(() => __mathBoard.setActiveTool({ type: "freedraw" }));
    await p.waitForTimeout(450);
    await draw(x - 145, y, x + 145, y);
    console.log("draw", await p.scene());
    await p.note("局部擦");
    await p.waitForTimeout(350);
    await draw(x, y - 60, x, y + 60);
    console.log(
      "erase",
      await p.scene(),
      await p.locator(".notebook [role=status]").allTextContents(),
    );
    await p.snap("erase");
    assert.ok((await p.scene()).some((e) => e[4] >= 2));
    await p.keyboard.press("Control+z");
    await p.waitForTimeout(450);
    console.log("undo", await p.scene());
    assert.ok((await p.scene()).some((e) => e[0] === "freedraw"));
    await p.keyboard.press("Control+Shift+z");
    await p.waitForTimeout(350);
    assert.ok((await p.scene()).some((e) => e[4] >= 2));
    await p.note("矩形套索");
    await draw(x - 180, y - 80, x + 180, y + 80);
    await p.note("放大");
    await p.note("复制");
    await p.waitForTimeout(170);
    await p.note("插页");
    await p.waitForTimeout(400);
    await p.note("粘贴至本页");
    await p.waitForTimeout(430);
    console.log("paste", await p.scene());
    assert.equal((await p.scene()).length, 4);
    await p.note("上移");
    await p.waitForTimeout(300);
    await p.note("旋转页");
    await p.waitForTimeout(600);
    await p.note("总览");
    await p.snap("overview");
    await p.getByText("关闭总览").click();
    await p.waitForTimeout(1600);
    await p.reload();
    await p.waitForSelector(".mb-head");
    console.log("reload", await p.scene());
    assert.equal((await p.scene()).length, 4);
    assert.deepEqual(errors, []);
    console.log("ink PASS");
  } catch (e) {
    await p.snap("notes-error");
    throw e;
  }
}
async function docs(b, n) {
  const p = await init(b);
  try {
    const input = p.locator(".notebook input[multiple]"),
      fileData = await file(n);
    const start = Date.now();
    await input.setInputFiles(fileData);
    await p.waitForFunction(
      (n) => __mathBoard.getSceneElements().length === n,
      n,
      { timeout: 30000 },
    );
    console.log("count", n, Date.now() - start, "ms");
    await p.waitForFunction(
      () =>
        __mathBoard
          .getSceneElements()
          .some((e) => e.customData?.nbPage?.rendered),
      null,
      { timeout: 18000 },
    );
    await p.waitForTimeout(800);
    console.log(
      "rendered",
      (await p.scene()).filter((e) => e[3]).length,
      "thumbs",
      await p.locator(".nb-row").count(),
    );
    if (n === 10) {
      await p.snap("pdf");
      await p.getByPlaceholder("搜索 PDF 文本").fill("Worksheet 8");
      await p.note("搜索");
      await p.note("第 8 页");
      await p.waitForTimeout(700);
      await p.note("文本层");
      await p.waitForSelector(".nb-text span");
      console.log("text", await p.locator(".nb-text").innerText());
      await p.note("文本层");
      await p.note("旋转页");
      await p.waitForTimeout(900);
      await p.getByText("纸张与导入设置").click();
      await p.getByPlaceholder("全部，或 1,3-5").fill("8,10");
      const dl = p.waitForEvent("download", { timeout: 17000 });
      await p.note("导出");
      const f = await dl;
      const out = await PDFDocument.load(
        require("fs").readFileSync(await f.path()),
      );
      console.log(
        "export",
        out.getPageCount(),
        out.getPage(0).getSize(),
        out.getPage(0).getRotation(),
      );
      assert.equal(out.getPageCount(), 2);
      assert.equal(out.getPage(0).getRotation().angle, 90);
    }
    console.log("pdf PASS", n);
  } catch (e) {
    console.log(
      "error",
      await p.locator(".notebook [role=status]").allTextContents(),
    );
    await p.snap("pdf-error");
    throw e;
  } finally {
    await p.close();
  }
}
module.exports = { init, file };
if (require.main === module)
  (async () => {
    const b = await pw.chromium.launch({ channel: "chrome" });
    try {
      for (const n of process.argv.slice(2))
        try {
          await (n === "ink" ? ink(b) : docs(b, +n));
        } catch (e) {
          console.log(String(e).slice(0, 300));
          process.exitCode = 1;
        }
    } finally {
      await b.close();
    }
  })();
