const { page, pw } = require("./view.cjs"),
  { PDFDocument, rgb, StandardFonts } = require("pdf-lib"),
  assert = require("node:assert/strict");
async function worksheet() {
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.TimesRomanItalic);
  for (let i = 0; i < 12; i++) {
    const p = doc.addPage([595, 842]);
    const text = (s, x, y, size, extra = {}) =>
      p.drawText(s, { x, y, size, color: rgb(0.12, 0.17, 0.25), ...extra });
    text("ALGEBRA    /    " + String(i + 1).padStart(2, "0"), 50, 783, 11);
    text("Quadratic functions", 50, 738, 30);
    text("Sketch the graph and label both roots.", 50, 697, 16);
    text("y = x² - " + (i + 2) + "x - " + (i + 3), 50, 650, 23, { font });
    for (let k = -10; k <= 10; k++) {
      const line = (x, y, a, b) =>
        p.drawLine({
          start: { x, y },
          end: { x: a, y: b },
          color: k ? rgb(0.85, 0.88, 0.91) : rgb(0.2, 0.3, 0.4),
          thickness: k ? 0.6 : 1.2,
        });
      line(297 + 21 * k, 168, 297 + 21 * k, 588);
      line(87, 378 + 21 * k, 507, 378 + 21 * k);
    }
    text("x", 513, 371, 16, { font });
    text("y", 291, 598, 16, { font });
    text("Axis of symmetry", 50, 96, 14);
    text("Vertex", 327, 96, 14);
  }
  return {
    name: "algebra.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await doc.save()),
  };
}
(async () => {
  const engine = process.argv[2] || "chromium",
    b = await pw[engine].launch(
      engine === "chromium" ? { channel: "chrome" } : {},
    );
  try {
    const p = await page(b, 1194, 834, true);
    const click = async (n) => {
      await p.locator('.nb-write [aria-label="' + n + '"]').tap();
      await p.waitForTimeout(300);
    };
    if (process.argv.includes("night")) {
      await p.btn("设置");
      await p.btn("深色");
      await p.btn("关闭面板");
    }
    await p.btn("笔记");
    await p
      .locator(".notebook input[multiple]")
      .setInputFiles(await worksheet());
    await p.waitForTimeout(1200);
    p.once("dialog", (d) => d.accept("二次函数 · 课堂练习"));
    await p.getByText("重命名笔记", { exact: true }).click();
    await p.getByText("沉浸书写", { exact: true }).click();
    await p.waitForTimeout(640);
    await click("添加书签");
    await click("下一页");
    await click("页面导航");
    await p.locator(".nw-pages img").first().waitFor();
    await click("只看书签");
    assert.equal(await p.locator(".nw-pages .page-hit").count(), 1);
    await p.locator(".nw-pages .page-hit").first().tap();
    await p.waitForTimeout(450);
    assert.equal(
      await p.locator("[aria-label=跳转页码]").textContent(),
      "1 / 12",
    );
    await click("全部页面");
    await click("笔色2");
    await p.waitForTimeout(600);
    const coords = await p.evaluate(() => {
      let a = __mathBoard,
        s = a.getAppState(),
        e = a.getSceneElements().find((v) => v.customData?.nbPage?.order === 0);
      return [
        s.offsetLeft + (e.x + s.scrollX) * s.zoom.value,
        s.offsetTop + (e.y + s.scrollY) * s.zoom.value,
        (e.width * s.zoom.value) / 595,
      ];
    });
    const [left, top, z] = coords;
    const bounds = await p.locator(".nw-pages").boundingBox();
    assert.ok(left > bounds.x + bounds.width);
    for (let i = 0; i <= 90; i++) {
      const x = -2.65 + (i * 7.3) / 90;
      await p.mouse.move(
        left + z * (297 + 21 * x),
        top + z * (464 - 21 * (x * x - 2 * x - 3)),
      );
      if (!i) await p.mouse.down();
      await p.waitForTimeout(14);
    }
    await p.mouse.up();
    await p.waitForTimeout(700);
    assert.ok(
      await p.evaluate(() =>
        __mathBoard.getSceneElements().some((e) => e.type === "freedraw"),
      ),
    );
    await p.snap(process.argv.includes("night") ? "desk-night" : "desk-paper");
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(380);
    await p.locator(".nw-pages .page-hit").nth(1).tap();
    await p.waitForTimeout(500);
    assert.equal(await p.locator(".nw-pages").count(), 0);
    assert.equal(
      await p.locator("[aria-label=跳转页码]").textContent(),
      "2 / 12",
    );
    console.log("desk PASS", engine);
  } finally {
    await b.close();
  }
})();
