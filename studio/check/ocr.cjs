const pw = require("playwright");
(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  try {
    async function page(url) {
      const p = await b.newPage({ ignoreHTTPSErrors: true, locale: "zh-CN" });
      p.setDefaultTimeout(5000);
      p.on("pageerror", (e) => console.log(e.message.slice(0, 120)));
      p.on("console", (m) => {
        if (m.type() === "error" && !m.text().includes("unload"))
          console.log(m.text().slice(0, 130));
      });
      p.on("websocket", (w) => console.log(w.url().split("?")[0]));
      p.on("response", (r) => {
        if (r.url().includes("/scenes/"))
          console.log(r.status(), r.url().split("/scenes/")[0]);
      });
      await p.goto(url);
      await p.waitForTimeout(900);
      return p;
    }
    let a = await page("http://127.0.0.1:5000/");
    const click = async (t) =>
      a.locator("#excalimath").getByText(t, { exact: true }).first().click();
    await a.locator(".mb-rail button[aria-label=识别]").click();
    await click("手写板");
    const r = await a.locator("#mer canvas").boundingBox();
    async function stroke(points) {
      for (let [i, [x, y]] of points.entries()) {
        await a.mouse.move(r.x + x, r.y + y, { steps: i ? 6 : 1 });
        if (!i) await a.mouse.down();
      }
      await a.mouse.up();
    }
    for (const line of [
      [
        [80, 75],
        [118, 118],
      ],
      [
        [118, 75],
        [80, 118],
      ],
      [
        [140, 95],
        [178, 95],
      ],
      [
        [160, 75],
        [160, 116],
      ],
      [
        [191, 88],
        [207, 74],
        [207, 117],
      ],
      [
        [232, 86],
        [267, 86],
      ],
      [
        [232, 102],
        [267, 102],
      ],
      [
        [283, 86],
        [299, 75],
        [314, 80],
        [316, 91],
        [284, 117],
        [319, 117],
      ],
    ])
      await stroke(line);
    await a.locator("#mer canvas").screenshot({ path: "studio/check/ink.png" });

    async function result(p) {
      await p.waitForFunction(
        () =>
          document.querySelector("#mer textarea")?.value ||
          document.querySelector("#mer .bad")?.innerText,
        null,
        { timeout: 90000 },
      );
      require("assert").ok(
        await p.locator("#mer textarea").first().inputValue(),
      );
      console.log(
        "result",
        await p.locator("#mer textarea").first().inputValue(),
        await p.locator("#mer .bad").innerText(),
      );
    }
    await click("识别 1 行");
    await result(a);
    await click("关闭");
    await a.evaluate(() => __mathBoard.setActiveTool({ type: "freedraw" }));
    await a.waitForTimeout(500);
    for (const l of [
      [
        [450, 270],
        [485, 310],
      ],
      [
        [485, 270],
        [450, 310],
      ],
      [
        [520, 282],
        [555, 282],
      ],
      [
        [520, 298],
        [555, 298],
      ],
      [
        [590, 279],
        [608, 270],
        [608, 310],
      ],
    ]) {
      for (let [i, [x, y]] of l.entries()) {
        await a.mouse.move(x, y, { steps: i ? 7 : 1 });
        if (!i) await a.mouse.down();
      }
      await a.mouse.up();
    }
    await a.keyboard.press("v");
    await a.keyboard.press("Control+a");
    console.log(
      "selection",
      await a.evaluate(() =>
        window.__mathBoard.getSceneElements().map((e) => e.type),
      ),
    );
    await click("转公式");
    await result(a);
    await click("关闭");
    await a.keyboard.press("Control+Shift+m");
    await result(a);
    await click("关闭");
    await a.mouse.click(860, 435);
    await a.locator(".mb-rail button[aria-label=识别]").click();
    await click("整页识别");
    await click("识别 1 行");
    await result(a);
    await click("关闭");
    let c = await page("https://192.168.100.82:5443/");
    await c.locator(".mb-rail button[aria-label=识别]").click();

    await c
      .locator("#mer input[type=file]")
      .setInputFiles("studio/check/ink.png");
    await c.waitForTimeout(400);
    await c.getByText("识别 1 行", { exact: true }).click();
    await result(c);
  } finally {
    await b.close();
  }
})();
