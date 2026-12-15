const { pw } = require("./view.cjs"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  const p = await b.newPage({ viewport: { width: 820, height: 1180 } });
  p.setDefaultTimeout(8000);
  const a4 = require("../../a4/server.cjs")();
  const filename =
    process.env.MB_VIDEO || "D:/downloads/lesson_integer_solution_voiced.mp4";
  const server = require("node:http").createServer((req, res) => {
    if (req.url !== "/lesson.mp4") return res.writeHead(404).end();
    const start = Number(/bytes=(\d+)/.exec(req.headers.range)?.[1] || 0);
    const size = fs.statSync(filename).size;
    res.writeHead(206, {
      "Content-Type": "video/mp4",
      "Accept-Ranges": "bytes",
      "Content-Length": size - start,
      "Content-Range": "bytes " + start + "-" + (size - 1) + "/" + size,
    });
    fs.createReadStream(filename, { start }).pipe(res);
  });
  try {
    for (const s of [server, a4])
      await new Promise((r) => s.listen(0, "127.0.0.1", r));
    const url = "http://127.0.0.1:" + server.address().port + "/lesson.mp4";
    await p.goto("http://127.0.0.1:" + a4.address().port + "/");
    const click = (n) =>
      p.getByRole("button", { name: n, exact: true }).first().click();
    await click("插入交互对象");
    await p.getByLabel("资源链接").fill(url);
    await click("插入当前页");
    await click("视频笔记");
    await p.waitForFunction(
      () => document.querySelector(".vc video")?.readyState >= 2,
    );
    await click("暂停截图");
    await p
      .locator(".vc [role=alert]")
      .getByText(/禁止读取/)
      .or(p.locator(".vc [role=alert]").filter({ hasText: "禁止读取" }))
      .first()
      .waitFor();
    await p
      .locator(".vc")
      .getByRole("button", { name: "书签", exact: true })
      .click();
    await click("历史 1");
    assert.equal(await p.locator(".vc-panel img").count(), 0);
    console.log("PASS CORS refused read, retained bookmark");
    await click("分镜与布局");
    await p.getByLabel(/为之后插入/).check();
    const picture = fs.readFileSync("studio/check/sdk-board.png");
    await p
      .locator(".vc input[type=file]")
      .setInputFiles({
        name: "manual.png",
        mimeType: "image/png",
        buffer: picture,
      });
    await click("历史 2");
    await p
      .locator(".vc-panel")
      .getByRole("button", { name: "插入", exact: true })
      .click();
    await p.getByText("已插入 1 张").waitFor();
    await click("关闭视频笔记");
    const wait = p.waitForEvent("download", { timeout: 30000 });
    await click("导出 PDF");
    const pdf = await require("pdf-lib").PDFDocument.load(
      fs.readFileSync(await (await wait).path()),
    );
    assert.equal(pdf.getPage(0).node.Annots().size(), 1);
    console.log("PASS manual import + PDF timestamp link");
  } catch (e) {
    console.error(
      String(e).slice(0, 300),
      (await p.locator("body").innerText()).slice(-260),
    );
    process.exitCode = 1;
  } finally {
    await b.close();
    server.close();
    a4.close();
  }
})();
