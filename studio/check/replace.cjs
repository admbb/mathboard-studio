const { page, pw } = require("./view.cjs"),
  assert = require("node:assert/strict");
(async () => {
  const engine = process.argv[2] || "chromium";
  const b = await pw[engine].launch(
    engine === "chromium" ? { channel: "chrome" } : {},
  );
  try {
    const p = await page(b, 1360, 920, true);
    let peer;
    if (process.argv.includes("room")) {
      await p.btn("实时协作");
      await p
        .getByText(/开始会话|开始协作/)
        .first()
        .click();
      await p.waitForFunction(() => location.hash.startsWith("#room="));
      await p.waitForTimeout(900);
      await p.mouse.click(1170, 330);
      process.env.LIVE = "http://127.0.0.1:5000/" + new URL(p.url()).hash;
      peer = await page(b, 1360, 920);
      await p.waitForFunction(
        () => __mathBoard.getAppState().collaborators.size >= 1,
      );
    }
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(12000);
    const urls = [];
    p.on("request", (r) => {
      if (r.url().includes("recognize") || r.url().includes(":5444"))
        urls.push(r.url());
    });
    await p.evaluate(() => __mathBoard.setActiveTool({ type: "freedraw" }));
    await p.waitForTimeout(350);
    for (const line of [
      [450, 270, 485, 310],
      [485, 270, 450, 310],
      [520, 282, 555, 282],
      [520, 298, 555, 298],
      [602, 270, 602, 310],
    ]) {
      await p.mouse.move(line[0], line[1]);
      await p.mouse.down();
      await p.mouse.move(line[2], line[3], { steps: 9 });
      await p.mouse.up();
    }
    await p.keyboard.press("v");
    await p.keyboard.press("Control+a");
    const scene = () =>
      p.evaluate(() =>
        __mathBoard
          .getSceneElements()
          .map((e) => [
            e.type,
            e.x + e.width / 2,
            e.y + e.height / 2,
            e.customData?.excalimath_latex,
            e.id,
          ]),
      );
    const center = await p.evaluate(() => {
      const es = __mathBoard.getSceneElements();
      return ["x", "y"].map(
        (k) =>
          (Math.min(...es.map((e) => e[k])) +
            Math.max(
              ...es.map((e) => e[k] + e[k === "x" ? "width" : "height"]),
            )) /
          2,
      );
    });
    p.on("websocket", (w) => console.log("transport", new URL(w.url()).origin));
    const before = await scene();
    assert.equal(before.length, 5);
    await p.keyboard.press("Control+Shift+m");
    const ready = async () => {
      await p.waitForFunction(
        () =>
          document.querySelector("#mer textarea")?.value ||
          document.querySelector("#mer .bad")?.innerText,
        null,
        { timeout: 80000 },
      );
      const txt = await p.locator("#mer textarea").first().inputValue();
      console.log("model", txt, urls);
      assert.ok(txt, await p.locator("#mer .bad").innerText());
    };
    await ready();
    if (p.url().startsWith("https:"))
      assert.ok(
        urls.every((u) => u === new URL("/api/ocr/recognize", p.url()).href),
      );
    const latex = p.locator("#mer textarea").last();
    await latex.fill("x=1");
    const button = p.getByRole("button", { name: "替换原笔迹", exact: true });
    if (!peer) await p.snap("ocr-replace");
    await button.click();
    await p.waitForSelector("#mer", { state: "detached" });
    await p.waitForTimeout(480);
    const after = await scene();
    console.log("after", after);
    assert.equal(after.length, 1);
    assert.equal(after[0][3], "x=1");
    assert.ok(
      Math.abs(after[0][1] - center[0]) < 2 &&
        Math.abs(after[0][2] - center[1]) < 2,
    );
    if (peer) {
      await peer.waitForFunction(() => {
        const els = __mathBoard.getSceneElements();
        return (
          els.length === 1 &&
          els[0].customData?.excalimath_latex === "x=1" &&
          !!__mathBoard.getFiles()[els[0].fileId]
        );
      });
      console.log("peer editable equation PASS");
    }
    await p.keyboard.press("Control+z");
    await p.waitForTimeout(460);
    assert.deepEqual(await scene(), before);
    if (peer) {
      await peer.waitForFunction(() => {
        const els = __mathBoard.getSceneElements();
        return els.length === 5 && els.every((e) => e.type === "freedraw");
      });
      console.log("peer restored strokes PASS");
      return;
    }
    await p.keyboard.press("Control+Shift+z");
    await p.waitForTimeout(450);
    assert.deepEqual(await scene(), after);
    await p.keyboard.press("Control+z");
    await p.waitForTimeout(400);
    await p.keyboard.press("Control+a");
    await p.keyboard.press("Control+Shift+m");
    await ready();
    await p.evaluate(() => {
      const api = __mathBoard;
      api.updateScene({
        elements: api
          .getSceneElementsIncludingDeleted()
          .map((e) =>
            e.isDeleted ? e : { ...e, version: e.version + 1, x: e.x + 1 },
          ),
        captureUpdate: "IMMEDIATELY",
      });
    });
    await button.click();
    await p.getByText(/原笔迹已被修改/).waitFor();
    assert.equal((await scene()).length, 5);
    assert.deepEqual(errors, []);
    console.log(engine, "replace undo redo stale guard PASS");
  } finally {
    await b.close();
  }
})();
