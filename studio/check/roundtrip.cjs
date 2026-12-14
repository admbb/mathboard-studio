const { pw, page } = require("./view.cjs"),
  { init, file } = require("./notes.cjs"),
  assert = require("node:assert/strict");
(async () => {
  process.env.LIVE = "http://127.0.0.1:5000/";
  const b = await pw.chromium.launch({ channel: "chrome" });
  const p = await init(b);
  try {
    const wait = (n) =>
      p.waitForFunction((n) => __mathBoard.getSceneElements().length === n, n);
    const input = p.locator(".notebook input[type=file][multiple]");
    await input.setInputFiles(await file(3));
    await wait(3);
    await p.waitForTimeout(900);
    await p.locator("select[aria-label=书写层]").selectOption("teacher");
    await p.evaluate(() => __mathBoard.setActiveTool({ type: "freedraw" }));
    await p.waitForTimeout(450);
    const client = await p.context().newCDPSession(p);
    const line = async (x, y, dx, dy) => {
      for (let i = 0; i <= 16; i++)
        await client.send("Input.dispatchMouseEvent", {
          type:
            i === 0
              ? "mousePressed"
              : i === 16
                ? "mouseReleased"
                : "mouseMoved",
          button: "left",
          buttons: i === 16 ? 0 : 1,
          x: x + (dx * i) / 16,
          y: y + (dy * i) / 16,
          force: 0.18 + 0.04 * i,
          pointerType: "pen",
          clickCount: 1,
        });
      await p.waitForTimeout(450);
    };
    await line(860, 530, 320, 0);
    const before = await p.evaluate(() => {
      let e = __mathBoard.getSceneElements().at(-1);
      return [e.pressures, e.strokeWidth, e.customData?.nbLayer, e.strokeColor];
    });
    console.log("teacher", before[0]?.length, before.slice(1));
    assert.ok(before[0]?.length > 1);
    assert.equal(before[2], "teacher");
    await p.locator("select[aria-label=筛选层]").selectOption("student");
    await p.note("局部擦");
    await line(960, 440, 0, 190);
    assert.equal((await p.scene()).at(-1)[0], "freedraw");
    await p.locator("select[aria-label=筛选层]").selectOption("teacher");
    await line(980, 440, 0, 190);
    const after = await p.evaluate(() => {
      let e = __mathBoard.getSceneElements().at(-1);
      return [
        e.customData?.nbInk?.pressures,
        e.strokeWidth,
        e.customData?.nbLayer,
        e.strokeColor,
      ];
    });
    assert.deepEqual(before, after);
    console.log("pressure PASS");
    await p.note("局部擦");
    const grab = async (label) => {
      const dl = p.waitForEvent("download");
      await p.note(label);
      return (await dl).path();
    };
    const format = p.locator("select[aria-label=导出格式]");
    await format.selectOption("hand");
    const images = async () => {
      const bytes = require("fs").readFileSync(await grab("导出"));
      const { PDFDocument, PDFName, PDFRawStream } = require("pdf-lib");
      const doc = await PDFDocument.load(bytes);
      assert.equal(doc.getPageCount(), 3);
      return doc.context
        .enumerateIndirectObjects()
        .map(([, v]) => v)
        .filter(
          (v) =>
            v instanceof PDFRawStream &&
            v.dict.get(PDFName.of("Subtype"))?.toString() === "/Image",
        )
        .map((v) =>
          require("crypto")
            .createHash("sha256")
            .update(v.contents)
            .digest("hex"),
        );
    };
    const justInk = await images();
    assert.ok(justInk.length);
    await p.evaluate(() => __mathBoard.setActiveTool({ type: "rectangle" }));
    await p.waitForTimeout(250);
    await line(840, 320, 130, 90);
    await wait(5);
    assert.equal((await p.scene()).at(-1)[0], "rectangle");
    assert.deepEqual(await images(), justInk);
    await format.selectOption("ink");
    assert.notDeepEqual(await images(), justInk);
    await format.selectOption("annotated");
    await p.keyboard.press("Control+z");
    await wait(4);
    console.log("hand only PASS");
    const archive = await grab("保存笔记包");
    await p.locator('input[accept=".mathnote"]').setInputFiles({
      name: "test.mathnote",
      mimeType: "application/octet-stream",
      buffer: require("fs").readFileSync(archive),
    });
    await wait(8);
    console.log("archive loaded", (await p.scene()).length);
    await p.waitForTimeout(450);
    await p.note("整笔擦");
    await line(920, 470, 0, 160);
    await wait(7);
    assert.equal((await p.scene()).filter((e) => e[5]).length, 6);
    await p.keyboard.press("Control+z");
    await wait(8);
    await p.note("整笔擦");
    const pdf = await grab("导出");
    const raw = require("fs").readFileSync(pdf);
    console.log("annotated bytes", raw.length);
    await p.locator(".notebook input[multiple]").setInputFiles({
      name: "export.pdf",
      mimeType: "application/pdf",
      buffer: raw,
    });
    await wait(11);
    await p.waitForTimeout(1250);
    const sample = await p.evaluate(async () => {
      const a = __mathBoard,
        files = a.getFiles(),
        pages = a
          .getSceneElements()
          .filter((t) => t.customData?.nbPage?.name?.startsWith("export"));
      const img = new Image();
      img.src =
        files[
          pages.find((e) => e.customData.nbPage.order === 1).fileId
        ].dataURL;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const dark = (u, v) =>
        ctx.getImageData(
          Math.round(u * c.width),
          Math.round(v * c.height),
          1,
          1,
        ).data[0];
      let found = [];
      for (let i = 450; i < 550; i++)
        if (dark(0.42, i / 1000) < 160) found.push(i);
      return [c.width, c.height, found];
    });
    console.log("stamp normalized y permille", sample);
    assert.ok(sample[2].some((n) => Math.abs(n - 484) < 10));
    console.log("roundtrip PASS");
  } catch (e) {
    console.log(
      String(e).slice(0, 350),
      await p.locator(".notebook [role=status]").allTextContents(),
    );
    await p.snap("roundtrip-error");
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
