const { page, pw } = require("./view.cjs"),
  assert = require("node:assert/strict");
(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  try {
    process.env.LIVE = "http://127.0.0.1:5000/";
    const a = await page(b);
    await a.btn("实时协作");
    await a
      .getByText(/开始会话|开始协作/)
      .first()
      .click();
    await a.waitForFunction(() => location.hash.startsWith("#room="));
    await a.waitForTimeout(1200);
    await a.mouse.click(1150, 330);
    process.env.LIVE = "https://192.168.100.82:5443/" + new URL(a.url()).hash;
    const peers = await Promise.all(
      Array.from({ length: 3 }, () => page(b, 1024, 768, true)),
    );
    await a.waitForFunction(
      () => __mathBoard.getAppState().collaborators.size >= 3,
      null,
      { timeout: 15000 },
    );
    await a.btn("公式");
    await a.locator(".mb-pane textarea").fill("y=x^2+1");
    const start = Date.now();
    await a.locator(".mb-pane").getByText("插入", { exact: true }).click();
    const ms = await Promise.all(
      peers.map(async (p) => {
        await p.waitForFunction(
          () =>
            __mathBoard
              .getSceneElements()
              .some(
                (e) =>
                  e.customData?.excalimath_latex === "y=x^2+1" &&
                  __mathBoard.getFiles()[e.fileId],
              ),
          null,
          { timeout: 18000 },
        );
        return Date.now() - start;
      }),
    );
    console.log("3 peers received formula+file in ms", ms);
    const p = peers[0],
      client = await p.context().newCDPSession(p);
    const zoom = () => p.evaluate(() => __mathBoard.getAppState().zoom.value);
    const before = await zoom();
    for (const d of [50, 55, 60, 65, 70, 75, 80, 90, 100]) {
      await client.send("Input.dispatchTouchEvent", {
        type: d === 50 ? "touchStart" : "touchMove",
        touchPoints: [
          { x: 490 - d, y: 290, id: 1 },
          { x: 490 + d, y: 290, id: 2 },
        ],
      });
      await p.waitForTimeout(35);
    }
    await client.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await p.waitForTimeout(400);
    console.log("zoom", before, await zoom());
    assert.ok((await zoom()) > before);
    await p
      .locator("label:has(input[data-testid=toolbar-freedraw])")
      .first()
      .tap();
    for (let i = 0; i <= 14; i++)
      await client.send("Input.dispatchMouseEvent", {
        type:
          i === 0 ? "mousePressed" : i === 14 ? "mouseReleased" : "mouseMoved",
        button: "left",
        buttons: i === 14 ? 0 : 1,
        x: 350 + 10 * i,
        y: 240 + 2 * i,
        force: 0.5,
        pointerType: "pen",
        clickCount: 1,
      });
    await a.waitForFunction(() =>
      __mathBoard.getSceneElements().some((e) => e.type === "freedraw"),
    );
    console.log("pen back to host PASS");
  } finally {
    await b.close();
  }
})();
