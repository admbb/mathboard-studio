const { page, pw } = require("./view.cjs"),
  assert = require("node:assert/strict");
const { open, click, closed } = require("../../../ggb-check/run.cjs");
async function mount(p) {
  await p.locator(".geo-mini").getByText("实验", { exact: true }).click();
  const frame = p.frameLocator("iframe[title=画布内数学实验]");
  await frame
    .locator("canvas")
    .first()
    .waitFor({ state: "attached", timeout: 45000 });
  const f = p.frames().find((f) => f.url().endsWith("/frame.html"));
  await f.waitForFunction(() => window.mathGgb?.exists?.("a"), null, {
    timeout: 40000,
  });
  return f;
}
(async () => {
  process.env.LIVE = "http://127.0.0.1:5000/";
  const b = await pw.chromium.launch({ channel: "chrome" });
  try {
    const p = await page(b, 1550, 980);
    p.on("dialog", (d) => d.accept());
    await p.btn("实时协作");
    await p
      .getByText(/开始会话|开始协作/)
      .first()
      .click();
    await p.waitForFunction(() => location.hash.startsWith("#room="));
    await p.waitForTimeout(950);
    await p.mouse.click(1240, 290);
    process.env.LIVE = "https://192.168.100.82:5443/" + new URL(p.url()).hash;
    const peer = await page(b, 1360, 920);
    await p.waitForFunction(
      () => __mathBoard.getAppState().collaborators.size >= 1,
    );
    await open(p);
    await p.locator("select[aria-label=实验模板]").selectOption("parabola");
    await p.waitForTimeout(600);
    await click(p, "嵌入动态对象");
    await closed(p);
    const f = await mount(p);
    await p.getByText("广播", { exact: true }).click();
    await p.waitForTimeout(1800);
    await f.evaluate(() => mathGgb.setValue("a", 3));
    await p.waitForTimeout(3500);
    await peer.evaluate(() => {
      const a = __mathBoard,
        e = a.getSceneElements().find((t) => t.customData?.geogebra);
      a.updateScene({ appState: { selectedElementIds: { [e.id]: true } } });
    });
    const second = await mount(peer);
    const a = await second.evaluate(() => mathGgb.getValue("a"));
    console.log("received", a);
    assert.equal(a, 3);
    await peer.getByText("退出实验", { exact: true }).click();
    const dl = peer.waitForEvent("download");
    await peer.getByText("导出 HTML", { exact: true }).click();
    const html = require("fs").readFileSync(await (await dl).path(), "utf8");
    assert.ok(html.includes("ggbBase64") && html.includes("deployggb.js"));
    console.log("broadcast + HTML PASS");
    const out = await b.newPage();
    const path = require("node:path"),
      fs = require("node:fs");
    const name = path.join(
      fs.mkdtempSync(path.join(require("node:os").tmpdir(), "MathBoard-")),
      "lesson.html",
    );
    fs.writeFileSync(name, html);
    out.on("pageerror", (e) => console.log(e.message.slice(0, 120)));
    await out.goto(require("node:url").pathToFileURL(name).href);
    await out.waitForFunction(
      () => window.lesson?.getValue?.("a") === 3,
      null,
      { timeout: 45000 },
    );
    await out.evaluate(() => lesson.setValue("a", 4));
    assert.equal(await out.evaluate(() => lesson.getValue("a")), 4);
    console.log("standalone HTML PASS");
  } finally {
    await b.close();
  }
})();
