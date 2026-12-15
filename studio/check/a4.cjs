const pw = require("playwright"),
  assert = require("node:assert/strict"),
  { PDFDocument } = require("pdf-lib"),
  fs = require("node:fs");
(async () => {
  const engine = process.argv[2] || "chromium";
  const b = await pw[engine].launch(
    engine === "chromium" ? { channel: "chrome" } : {},
  );
  const p = await b.newPage({
    viewport: { width: 1180, height: 820 },
    hasTouch: true,
    isMobile: true,
    locale: "zh-CN",
  });
  const errors = [],
    requests = [];
  p.on("pageerror", (e) => {
    console.log(e.message.slice(0, 150));
    errors.push(e.message);
  });
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 140));
  });
  p.on("request", (r) => {
    if (r.method() === "POST") requests.push(r.url());
  });
  p.setDefaultTimeout(6500);
  try {
    const addr = process.env.A4_URL || "http://192.168.100.82:5080/";
    await p.goto(addr);
    await p.locator(".page").waitFor();
    await p.waitForTimeout(550);
    assert.equal(await p.evaluate(() => !!window.__mathBoard), false);
    const btn = (t) => p.getByRole("button", { name: t, exact: true }).tap();
    const marks = () => p.locator(".stage .sheet path").count();
    const imgs = () => p.locator(".stage .sheet image").count();
    const r = await p.locator(".page").boundingBox();
    console.log(engine, r);
    assert.ok(Math.abs(r.width / r.height - 210 / 297) < 0.001);
    const x = r.x + r.width / 2,
      y = r.y + r.height / 2;
    async function line(a, b, c, d) {
      await p.mouse.move(x + a, y + b);
      await p.mouse.down();
      await p.mouse.move(x + c, y + d, { steps: 16 });
      await p.mouse.up();
      await p.waitForTimeout(120);
    }
    await line(-95, -24, -50, 24);
    await line(-50, -24, -95, 24);
    await line(-20, -10, 22, -10);
    await line(-20, 10, 22, 10);
    await line(65, -24, 65, 24);
    assert.equal(await marks(), 5);
    await btn("框选");
    await line(-134, -65, 99, 60);
    await btn("转公式");
    await p.waitForFunction(
      () =>
        document.querySelector("#mer textarea")?.value ||
        document.querySelector("#mer .bad")?.innerText,
      null,
      { timeout: 45000 },
    );
    const result = await p.locator("#mer textarea").first().inputValue();
    console.log(
      "model",
      result,
      requests,
      await p.locator("#mer .bad").innerText(),
    );
    assert.ok(result);
    assert.deepEqual(requests, [addr + "api/ocr/recognize"]);
    await p.locator("#mer textarea").last().fill("x=1");
    await btn("替换原笔迹");
    await p.waitForTimeout(450);
    assert.equal(await marks(), 0);
    assert.equal(await imgs(), 2);
    await btn("撤销");
    assert.equal(await marks(), 5);
    await btn("重做");
    assert.equal(await imgs(), 2);
    await btn("插页");
    assert.equal(await imgs(), 1);
    await btn("钢笔");
    await btn("颜色2");
    await line(-110, -100, 110, -100);
    assert.equal(await marks(), 1);
    await btn("局部擦");
    await line(0, -140, 0, -60);
    assert.equal(await imgs(), 2);
    await btn("撤销");
    assert.equal(await marks(), 1);
    await btn("上一页");
    await p.waitForTimeout(500);
    await p.screenshot({ path: "studio/check/a4-" + engine + ".png" });
    await p.reload();
    await p.locator(".page").waitFor();
    await p.waitForTimeout(350);
    assert.equal(await imgs(), 2);
    const download = p.waitForEvent("download", { timeout: 18000 });
    await btn("导出 PDF");
    const data = await download;
    const pdf = await PDFDocument.load(fs.readFileSync(await data.path()));
    assert.equal(pdf.getPageCount(), 2);
    console.log(pdf.getPage(0).getSize());
    const src = await PDFDocument.create();
    for (let i = 0; i < 10; i++) {
      const page = src.addPage();
      page.drawText("Page " + (i + 1));
    }
    await p.locator("input[type=file]").setInputFiles({
      name: "sample.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await src.save()),
    });
    await p.getByText("1 / 10", { exact: true }).waitFor();
    await p.locator(".stage image[href^='data:image/jpeg']").waitFor();
    await btn("笔记书架");
    await p.locator(".shelf button").filter({ hasText: "课堂笔记" }).tap();
    await p.waitForTimeout(350);
    assert.equal(await imgs(), 2);
    for (const [width, height] of [
      [820, 1180],
      [390, 844],
    ]) {
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(420);
      assert.equal(
        await p.evaluate(() => document.body.scrollWidth > innerWidth + 1),
        false,
      );
      await p.screenshot({ path: "studio/check/a4-" + width + ".png" });
    }
    assert.deepEqual(errors, []);
    console.log("A4 PASS");
  } catch (e) {
    await p.screenshot({ path: "studio/check/a4-fail.png" });
    console.log((await p.locator("body").innerText()).slice(-320));
    throw e;
  } finally {
    await b.close();
  }
})();
