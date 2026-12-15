const pw = require("./base.cjs"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { spawn } = require("node:child_process"),
  { PDFDocument } = require("pdf-lib");

process.env.A4_DIST = path.resolve("a4/preview-dist");
const createA4Server = require("../../a4/server.cjs");

function startChildGgb(a4Url) {
  return new Promise((resolve, reject) => {
    const code =
      "const h=require('E:/AI/Excalidraw/ggb-host/host.cjs');const s=h.createHttpServer();s.listen(0,'127.0.0.1',()=>console.log('GGB_PORT='+s.address().port));";
    const child = spawn(process.execPath, ["-e", code], {
      env: {
        ...process.env,
        GGB_TEST_ORIGIN: a4Url,
        GGB_BRIDGE: path.resolve("src/geo/applet-bridge.js"),
        GGB_LAN_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "",
      err = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(Error("ggb child startup timeout: " + err));
    }, 8000);
    child.stdout.on("data", (d) => {
      out += d.toString();
      const m = out.match(/GGB_PORT=(\d+)/);
      if (m) {
        clearTimeout(timer);
        resolve({ child, url: "http://127.0.0.1:" + m[1] });
      }
    });
    child.stderr.on("data", (d) => {
      err += d.toString();
    });
    child.on("exit", (c) => {
      clearTimeout(timer);
      reject(Error("ggb child exited early " + c + ": " + err));
    });
  });
}

(async () => {
  const a4Server = createA4Server();
  await new Promise((r) => a4Server.listen(0, "127.0.0.1", r));
  const a4Url = "http://127.0.0.1:" + a4Server.address().port;
  const ggb = await startChildGgb(a4Url);
  const browser = await pw.chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    permissions: ["local-network-access"],
    ignoreHTTPSErrors: true,
    locale: "zh-CN",
  });
  const p = await context.newPage();
  p.setDefaultTimeout(10000);

  const errors = [];
  const dialogs = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", async (d) => {
    dialogs.push(d.message());
    await d.dismiss();
  });

  const frameOf = () => p.frames().find((f) => f.url().includes("/frame.html"));

  async function waitEditorReady() {
    await p
      .getByRole("button", { name: "使用本机运行包", exact: true })
      .click({ timeout: 2000 })
      .catch(() => {});
    await p
      .locator(".gg-foot span")
      .filter({ hasText: /运行包|官方 CDN/ })
      .waitFor({ timeout: 45000 });
    return frameOf();
  }

  try {
    await p.goto(a4Url + "/?ggb=" + encodeURIComponent(ggb.url));
    await p.locator(".page").waitFor();

    // 1. At-rest file input & probed health buttons
    assert.equal(await p.locator("input[type=file]").count(), 1);
    await p.getByRole("button", { name: "SymPy 计算", exact: true }).waitFor();
    await p.getByRole("button", { name: "GeoGebra", exact: true }).waitFor();

    // 2. FormulaModal -> SymPy handoff -> factor -> insert -> reload persistence
    await p.getByRole("button", { name: "插入公式", exact: true }).click();
    await p.getByLabel("公式 LaTeX").fill("x^2-1");
    await p.getByRole("button", { name: "发送至 SymPy", exact: true }).click();
    const calcDlg = p.locator("[role=dialog][aria-label='SymPy 符号计算']");
    await calcDlg.waitFor();
    await calcDlg.locator("select").first().selectOption("factor");
    await calcDlg.getByRole("button", { name: "计算结果", exact: true }).click();
    await calcDlg.getByRole("button", { name: "插入白板", exact: true }).waitFor();
    await calcDlg.getByRole("button", { name: "插入白板", exact: true }).click();
    await calcDlg.waitFor({ state: "detached" });
    await p.locator(".stage svg image[x]").waitFor();
    await p.getByText("已保存至本机").waitFor();
    await p.reload();
    await p.locator(".stage svg image[x]").waitFor();
    assert.equal(await p.locator(".stage svg image[x]").count(), 1);
    console.log("1. A4 Formula->SymPy->Insert->Reload PASS");

    // 3. SymPy simplify sqrt(x^2+1) -> Send to GeoGebra plot -> quiet close
    await p.getByRole("button", { name: "SymPy 计算", exact: true }).click();
    await calcDlg.waitFor();
    await calcDlg.locator("select").first().selectOption("simplify");
    await calcDlg.locator("textarea").fill("sqrt(x^2+1)");
    await calcDlg.getByRole("button", { name: "计算结果", exact: true }).click();
    const plotBtn = calcDlg.getByRole("button", { name: /发送至 GeoGebra/ });
    await plotBtn.waitFor();
    await plotBtn.click();
    await p.locator(".gg-layer").waitFor();
    let f = await waitEditorReady();
    await p.waitForFunction(
      () =>
        !!Array.from(document.querySelectorAll("iframe"))
          .find((el) => el.src.includes("/frame.html")),
    );
    await p.waitForTimeout(500);
    assert.ok(await f.evaluate(() => mathGgb.exists("f")));
    await p.locator(".gg-bar").getByRole("button", { name: "关闭", exact: true }).click();
    await p.locator(".gg-layer").waitFor({ state: "detached" });
    assert.equal(dialogs.length, 0);
    console.log("2. A4 SymPy->GeoGebra plot & quiet close PASS");

    // 4. GeoGebra dynamic object insert -> interact -> save -> reload -> restore -> reset -> export PDF
    await p.getByRole("button", { name: "GeoGebra", exact: true }).click();
    await p.locator(".gg-layer").waitFor();
    f = await waitEditorReady();
    await p.locator("select[aria-label='实验模板']").selectOption("parabola");
    await f.waitForFunction(() => mathGgb.exists("a") && mathGgb.exists("f"));
    await p.getByRole("button", { name: "嵌入动态对象", exact: true }).click();
    await p.locator(".gg-layer").waitFor({ state: "detached" });
    await p.locator(".a4-geo-mini").waitFor();

    // Activate dynamic frame inside A4
    const waitDynamicReady = async () => {
      await p.locator("iframe[title='A4 页内数学实验']").waitFor({ state: "attached", timeout: 15000 });
      await p
        .locator(".a4-geo-mini")
        .getByRole("button", { name: "本机重试", exact: true })
        .click({ timeout: 2000 })
        .catch(() => {});
      await p.waitForFunction(
        () => {
          const btn = [...document.querySelectorAll(".a4-geo-mini button")].find(
            (b) => b.textContent === "保存并返回",
          );
          return !!btn && !btn.disabled;
        },
        undefined,
        { timeout: 45000 },
      );
      const fr = p.frames().find((x) => x.url().includes("/frame.html"));
      assert.ok(fr, "dynamic GeoGebra iframe missing");
      return fr;
    };

    await p.locator(".a4-geo-mini").getByRole("button", { name: "实验", exact: true }).click();
    const saveBtn = p.locator(".a4-geo-mini").getByRole("button", { name: "保存并返回", exact: true });
    f = await waitDynamicReady();
    assert.equal(await f.evaluate(() => mathGgb.getValue("a")), 1);
    await f.evaluate(() => mathGgb.setValue("a", 3));
    await p.waitForTimeout(300);
    assert.equal(await f.evaluate(() => mathGgb.getValue("a")), 3);
    await saveBtn.click();
    await p.locator(".a4-geo-mini").getByRole("button", { name: "实验", exact: true }).waitFor({ timeout: 15000 });
    await p.getByText("已保存至本机").waitFor();

    // Reload and verify slider state restored from page/IDB
    await p.reload();
    await p.locator(".page").waitFor();
    await p.getByRole("button", { name: "框选", exact: true }).click();
    const geoImg = await p.locator(".stage svg image[x]").last().boundingBox();
    await p.mouse.click(geoImg.x + geoImg.width / 2, geoImg.y + geoImg.height / 2);
    await p.locator(".a4-geo-mini").getByRole("button", { name: "实验", exact: true }).click();
    f = await waitDynamicReady();
    assert.equal(await f.evaluate(() => mathGgb.getValue("a")), 3);

    // Reset back to initial state (a = 1)
    await p.locator(".a4-geo-mini").getByRole("button", { name: "重置", exact: true }).click();
    await p.waitForTimeout(300);
    f = await waitDynamicReady();
    assert.equal(await f.evaluate(() => mathGgb.getValue("a")), 1);
    await p.locator(".a4-geo-mini").getByRole("button", { name: "退出实验", exact: true }).click();

    // Export PDF with formula + GeoGebra figure
    const dl = p.waitForEvent("download");
    await p.getByRole("button", { name: "导出 PDF", exact: true }).click();
    const pdfBytes = fs.readFileSync(await (await dl).path());
    const pdf = await PDFDocument.load(pdfBytes);
    assert.equal(pdf.getPageCount(), 1);
    assert.ok(pdfBytes.length > 2000);
    assert.deepEqual(errors, []);
    assert.deepEqual(dialogs, []);
    console.log("3. A4 GeoGebra Dynamic->Save->Reload->Reset->PDF PASS", pdfBytes.length);
  } finally {
    await browser.close();
    a4Server.close();
    ggb.child.kill();
  }
})();
