const { page, pw } = require("./view.cjs"),
  assert = require("assert");
const {
  ready,
  open,
  click,
  closed,
  select,
} = require("../../../ggb-check/run.cjs");
const frame = (p) => p.frames().find((f) => f.url().endsWith("/frame.html"));
async function mount(p) {
  await p.locator(".geo-mini").getByText("实验", { exact: true }).click();
  await p.locator("iframe[title=画布内数学实验]").waitFor({ timeout: 45000 });
  await p.waitForTimeout(1100);
  return frame(p);
}
(async () => {
  process.env.LIVE = "http://127.0.0.1:5000/";
  const b = await pw.chromium.launch({ channel: "chrome" });
  const p = await page(b, 1550, 980);
  p.on("dialog", (d) => d.accept());
  try {
    if (process.argv.includes("plot")) {
      await p.btn("计算");
      await p.locator(".calc textarea").fill("x^2-4");
      await p.getByText("计算结果", { exact: true }).click();
      await p.getByText(/发送至 GeoGebra/).click();
      const f = await ready(p);
      await p.waitForTimeout(400);
      assert.ok(await f.evaluate(() => mathGgb.exists("f")));
      console.log("SymPy plot PASS");
      return;
    }
    if (process.argv.includes("book")) {
      await p.btn("笔记");
      await p.getByText("新建笔记", { exact: true }).click();
      await p.waitForTimeout(600);
    }
    let f = await open(p);
    if (process.argv.includes("templates")) {
      for (const k of ["circle", "triangle", "area", "solid"]) {
        if (k === "solid") f = await select(p, "3d");
        await p.locator("select[aria-label=实验模板]").selectOption(k);
        await p.waitForTimeout(1150);
        const names = await f.evaluate(() => mathGgb.getAllObjectNames());
        console.log(k, names, await p.locator(".gg-error").allTextContents());
        assert.ok(names.length >= 3);
        if (k !== "solid") {
          await click(p, "新建");
          await p.waitForTimeout(600);
          f = await ready(p);
        }
      }
      await click(p, "嵌入动态对象");
      await closed(p);
      console.log("templates PASS");
      return;
    }
    await p.locator("select[aria-label=实验模板]").selectOption("parabola");
    await p.waitForTimeout(500);
    console.log(
      "initial",
      await f.evaluate(() => [
        mathGgb.getValue("a"),
        mathGgb.getValueString("f"),
      ]),
    );
    await click(p, "嵌入动态对象");
    await closed(p);
    await p.waitForTimeout(450);
    await p.snap("object");
    f = await mount(p);
    console.log(
      "embed",
      await f.evaluate(() => [
        mathGgb.getValue("a"),
        mathGgb.getXML("a").slice(0, 520),
        mathGgb.getValueString("f"),
      ]),
    );
    await p.snap("dynamic");
    const ib = await p.locator("iframe[title=画布内数学实验]").boundingBox();
    const sx = await f.evaluate(() => {
      const x = new DOMParser()
        .parseFromString(mathGgb.getXML("a"), "application/xml")
        .querySelector("slider");
      return ["x", "y", "width"].map((k) => +x.getAttribute(k));
    });
    console.log("slider", sx, ib);
    if (sx[0] && sx[1]) {
      const x = ib.x + sx[0] + (sx[2] * 5) / 8,
        y = ib.y + sx[1];
      console.log(
        "event",
        await p.evaluate(
          ([x, y]) => document.elementFromPoint(x, y)?.outerHTML.slice(0, 110),
          [x, y],
        ),
      );
      await p.mouse.move(x + 1, y + 2);
      await p.waitForTimeout(150);
      await p.mouse.down();
      await p.waitForTimeout(140);
      for (let j = 1; j <= 12; j++) {
        await p.mouse.move(x + j * 3, y + 2);
        await p.waitForTimeout(40);
      }
      await p.mouse.up();
      await p.waitForTimeout(350);
    }
    const changed = await f.evaluate(() => [
      mathGgb.getValue("a"),
      mathGgb.getValueString("f"),
    ]);
    console.log("drag", changed);
    assert.notEqual(changed[0], 1);
    await p.snap("slider");
    const a = await f.evaluate(() => mathGgb.getValue("a"));
    await p.getByText("保存并返回", { exact: true }).click();
    await p.locator(".geo-mini").getByText("实验", { exact: true }).waitFor();
    await p.waitForTimeout(2000);
    await p.reload();
    await p.waitForSelector(".mb-head");
    await p.waitForTimeout(600);
    await p.evaluate(() => {
      const api = __mathBoard,
        e = api.getSceneElements().find((e) => e.customData?.geogebra);
      api.updateScene({ appState: { selectedElementIds: { [e.id]: true } } });
    });
    f = await mount(p);
    console.log("recovered", await f.evaluate(() => mathGgb.getValue("a")));
    assert.equal(await f.evaluate(() => mathGgb.getValue("a")), a);
    console.log("restore PASS");
  } catch (e) {
    console.log(String(e).slice(0, 420));
    await p.snap("dynamic-error");
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
