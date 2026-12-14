const pw = require("./base.cjs"),
  assert = require("node:assert/strict");
(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage({ locale: "zh-CN", serviceWorkers: "block" });
    p.setDefaultTimeout(8500);
    const url = "http://127.0.0.1:5000/";
    await p.route(url, (r) =>
      r.fulfill({ path: "../before-studio-20261215/index.html" }),
    );
    await p.route("**/index-CAT-yvBO.js*", (r) =>
      r.fulfill({ path: "../before-studio-20261215/index-CAT-yvBO.js" }),
    );
    await p.goto(url);
    await p.locator("#excalimath button").first().click();
    await p.locator("#excalimath textarea").first().fill("x^2+y^2=25");
    await p.getByText("插入", { exact: true }).first().click();
    await p.waitForFunction(() => __mathBoard.getSceneElements().length === 1);
    const stored = await p.evaluate(() => ({
      type: "excalidraw",
      version: 2,
      source: location.origin,
      elements: __mathBoard.getSceneElements(),
      appState: { viewBackgroundColor: "#ffffff" },
      files: __mathBoard.getFiles(),
    }));
    await p.close();
    const q = await b.newPage({ locale: "zh-CN" });
    q.setDefaultTimeout(8000);
    await q.goto(url);
    await q.waitForSelector(".mb-head");
    await q.evaluate(async (data) => {
      const dt = new DataTransfer();
      dt.items.add(
        new File([JSON.stringify(data)], "legacy.excalidraw", {
          type: "application/vnd.excalidraw+json",
        }),
      );
      document
        .querySelector(
          "canvas.interactive,canvas.excalidraw__canvas.interactive",
        )
        ?.dispatchEvent(
          new DragEvent("drop", {
            bubbles: true,
            cancelable: true,
            dataTransfer: dt,
          }),
        );
    }, stored);
    await q.waitForFunction(() => __mathBoard.getSceneElements().length === 1);
    await q.evaluate(() => {
      const a = __mathBoard;
      a.updateScene({
        appState: {
          selectedElementIds: { [a.getSceneElements()[0].id]: true },
        },
      });
    });
    await q.locator(".mb-rail [aria-label=公式]").click();
    const field = q.locator(".mb-pane textarea");
    await q.waitForFunction(
      () => document.querySelector(".mb-pane textarea")?.value === "x^2+y^2=25",
    );
    await field.fill("x^2+y^2=36");
    await q.locator(".mb-pane").getByText("更新", { exact: true }).click();
    await q.waitForTimeout(1600);
    await q.reload();
    await q.waitForSelector(".mb-head");
    const el = await q.evaluate(() =>
      __mathBoard
        .getSceneElements()
        .map((e) => [
          e.id,
          e.customData.excalimath_latex,
          !!__mathBoard.getFiles()[e.fileId],
        ]),
    );
    assert.deepEqual(el, [[stored.elements[0].id, "x^2+y^2=36", true]]);
    console.log("legacy load edit reload PASS");
  } finally {
    await b.close();
  }
})();
