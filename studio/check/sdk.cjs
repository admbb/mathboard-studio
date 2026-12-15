const { page, pw } = require("./view.cjs"),
  assert = require("node:assert/strict");
(async () => {
  const wk = process.argv.includes("webkit");
  const b = await (wk ? pw.webkit : pw.chromium).launch(
    wk ? {} : { channel: "chrome" },
  );
  let p;
  try {
    for (const paper of wk ? [true] : [true, false]) {
      p = paper
        ? await b.newPage({
            viewport: { width: 820, height: 1180 },
            hasTouch: true,
            isMobile: true,
            ignoreHTTPSErrors: true,
          })
        : await page(b);
      p.setDefaultTimeout(4500);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message.slice(0, 120)));
      if (paper) await p.goto("http://192.168.100.82:5080/");
      const button = (name) =>
        p.getByRole("button", { name, exact: true }).first().click();
      await p.route("https://test.invalid/controls", (r) =>
        r.fulfill({
          contentType: "text/html",
          body: '<button onclick="this.textContent=42">ok</button><input type=range><script>try{parent.document.title="bad"}catch{document.body.dataset.secure="yes"}</script>',
        }),
      );
      await button("插入交互对象");
      const input = p.getByLabel("资源链接");
      await input.fill("javascript:void(0)");
      await button("插入当前页");
      await p.locator(".mo-dialog [role=alert]").waitFor();
      await input.fill("https://test.invalid/controls");
      await button("收藏到资源中心");
      await p.locator(".mo-dialog").getByText("取消收藏").waitFor();
      await p.locator(".mo-dialog summary").click();
      const exported = p.waitForEvent("download");
      await button("导出链接清单");
      const manifest = require("fs").readFileSync(
        await (await exported).path(),
      );
      await button("取消收藏");
      await p.locator(".mo-dialog").getByText("还没有收藏的资源").waitFor();
      await p
        .getByLabel("恢复链接清单")
        .setInputFiles({
          name: "urls.json",
          mimeType: "application/json",
          buffer: manifest,
        });
      await p.locator(".mo-dialog").getByText("取消收藏").waitFor();
      await button("插入当前页");
      await button("交互");
      const fr = p.frameLocator(".mo-host iframe");
      await p.locator(".mo-alert").waitFor({ state: "hidden" });
      await fr.locator('body[data-secure="yes"]').waitFor();
      await fr.locator("button").click();
      assert.equal(await fr.locator("button").textContent(), "42");
      assert.equal(await fr.locator("body").getAttribute("data-secure"), "yes");
      await fr.locator("input").press("ArrowRight");
      assert.equal(await fr.locator("input").inputValue(), "51");
      await button("书写");
      const bounds = await p.locator(".mo-ink").boundingBox();
      await p.mouse.move(bounds.x + 30, bounds.y + 55);
      await p.mouse.down();
      await p.mouse.move(bounds.x + 190, bounds.y + 101, { steps: 16 });
      await p.mouse.up();
      await p.locator(".mo-ink [data-index]").waitFor({ state: "attached" });
      await button("交互");
      assert.equal(await fr.locator("button").textContent(), "42");
      await button("全屏");
      await button("退出");
      await button("对象");
      await p.locator(".mo-bar").getByText("更多").click();
      const dl = p.waitForEvent("download");
      await button("导出交互 HTML");
      const html = require("fs").readFileSync(await (await dl).path(), "utf8");
      assert.ok(
        html.includes('sandbox="allow-scripts"') &&
          html.includes("<path") &&
          html.includes("test.invalid/controls"),
      );
      await button("放大");
      await button("复制对象");
      await p.waitForTimeout(1600);
      if (!paper)
        assert.equal(
          await p.evaluate(
            () =>
              __mathBoard
                .getSceneElements()
                .filter((e) => e.customData?.mathObject.ink.length === 1)
                .length,
          ),
          2,
        );
      await p.reload();
      if (paper) {
        await button("框选");
        const r = await p.locator(".page").boundingBox();
        await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
      } else {
        await p.waitForSelector(".mb-head");
        await p.evaluate(() =>
          __mathBoard.updateScene({
            appState: {
              selectedElementIds: {
                [__mathBoard.getSceneElements()[0].id]: true,
              },
            },
          }),
        );
      }
      await button("书写");
      await p.locator(".mo-ink [data-index]").waitFor({ state: "attached" });
      assert.deepEqual(errors, []);
      console.log(
        "PASS",
        paper ? "A4" : "board",
        wk ? "WebKit" : "Chrome",
        bounds.width,
      );
      await p.close();
    }
  } catch (e) {
    console.error(String(e).slice(0, 600));
    if (p && !p.isClosed()) {
      console.log((await p.locator("body").innerText()).slice(-480));
      await p.screenshot({ path: "studio/check/sdk-error.png" });
    }
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
