const { page, pw } = require("./view.cjs"),
  { init, file } = require("./notes.cjs"),
  assert = require("node:assert/strict");
(async () => {
  process.env.LIVE = "http://127.0.0.1:5000/";
  const b = await pw.chromium.launch({ channel: "chrome" });
  const p = await init(b);
  try {
    await p.btn("关闭面板");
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
    await p.btn("笔记");
    await p.locator(".notebook input[multiple]").setInputFiles(await file(5));
    const wait = async (a, n) =>
      a.waitForFunction((n) => __mathBoard.getSceneElements().length === n, n, {
        timeout: 16000,
      });
    await wait(peer, 5);
    await peer.btn("笔记");
    await peer.getByPlaceholder("搜索 PDF 文本").fill("Worksheet 4");
    await peer.getByText("搜索", { exact: true }).click();
    await peer
      .getByText("第 4 页", { exact: true })
      .waitFor({ timeout: 15000 });
    console.log("peer fetched original");
    await p.waitForTimeout(900);
    await p.note("插页");
    await wait(peer, 6);
    await p.waitForTimeout(400);
    await p.evaluate(() => __mathBoard.setActiveTool({ type: "freedraw" }));
    await p.waitForTimeout(400);
    async function line(x, y, u, v) {
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(u, v, { steps: 20 });
      await p.mouse.up();
      await p.waitForTimeout(350);
    }
    await line(870, 460, 1180, 460);
    await wait(peer, 7);
    await p.note("局部擦");
    await line(970, 380, 970, 590);
    await peer.waitForFunction(
      () =>
        __mathBoard
          .getSceneElements()
          .some((e) => e.customData?.nbInk && __mathBoard.getFiles()[e.fileId]),
      null,
      { timeout: 16000 },
    );
    console.log("peer erase PASS");
    await p.note("局部擦");
    await p.note("上移");
    await p.waitForTimeout(900);
    const state = (a) =>
      a.evaluate(() =>
        __mathBoard
          .getSceneElements()
          .map((e) => [
            e.id,
            e.x,
            e.y,
            e.customData?.nbPage?.order,
            e.customData?.nbInk?.paths.length,
          ])
          .sort(),
      );
    assert.deepEqual(await state(p), await state(peer));
    console.log("move sync PASS");
    await peer.context().setOffline(true);
    await peer.waitForTimeout(1400);
    await p.note("插页");
    await p.waitForTimeout(1300);
    await peer.context().setOffline(false);
    await wait(peer, 8);
    console.log("reconnect PASS");
  } catch (e) {
    console.log(
      "FAILED",
      String(e).slice(0, 220),
      await p.locator(".notebook [role=status]").allTextContents(),
    );
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
