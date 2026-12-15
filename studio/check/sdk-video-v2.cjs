const pw = require("./base.cjs"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");

process.env.A4_DIST = path.resolve("a4/preview-dist");
const createA4Server = require("../../a4/server.cjs");

const bridgeHtml = `<!doctype html><meta charset="utf-8">
<button id="b" onclick="cnt++;render();sendState()">val=0</button>
<script>
let cnt = 0, port = null, objectId = "";
function render(){ document.getElementById("b").textContent = "val=" + cnt; }
function sendState(){
  if (port) port.postMessage({ protocol: "mathobject", version: 1, objectId, type: "state:changed", payload: { cnt } });
}
window.addEventListener("message", (ev) => {
  const m = ev.data;
  if (m?.protocol === "mathobject" && m.type === "object:init" && ev.ports?.[0]) {
    port = ev.ports[0];
    objectId = m.objectId;
    port.onmessage = (e) => {
      if (e.data?.type === "state:set" && typeof e.data.payload?.cnt === "number") {
        cnt = e.data.payload.cnt;
        render();
      }
    };
    port.postMessage({ protocol: "mathobject", version: 1, objectId, type: "object:ready" });
  }
});
render();
</script>`;

(async () => {
  const a4Server = createA4Server();
  await new Promise((r) => a4Server.listen(0, "127.0.0.1", r));
  const a4Url = "http://127.0.0.1:" + a4Server.address().port;
  const browser = await pw.chromium.launch({ channel: "chrome" });

  try {
    // Context 1: missing asset relink, Bridge .mathobject export, .mathobjectlib, and video v2
    const ctx1 = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      locale: "zh-CN",
      ignoreHTTPSErrors: true,
    });
    const p = await ctx1.newPage();
    p.setDefaultTimeout(9000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));

    const btn = (name, scope = p) =>
      scope.getByRole("button", { name, exact: true }).first().click();

    await p.goto(a4Url + "/");
    await p.locator(".page").waitFor();

    // 1. Insert local Bridge HTML object -> interact -> draw ink -> export .mathobject
    await btn("插入交互对象");
    await p.getByLabel("本机资源").setInputFiles({
      name: "bridge-demo.html",
      mimeType: "text/html",
      buffer: Buffer.from(bridgeHtml, "utf8"),
    });
    await p.getByText(/文件仅存放/).waitFor();
    await p.getByLabel(/MathObject Bridge/).check();
    await p.getByLabel("资源分类").fill("函数");
    await btn("插入当前页");
    await p.locator(".mo-bar").waitFor();

    await btn("交互");
    await p.locator(".mo-alert").waitFor({ state: "hidden" });
    const ifr = p.frameLocator(".mo-host iframe");
    await ifr.locator("#b").click();
    await p.waitForTimeout(160);
    await ifr.locator("#b").click();
    assert.equal(await ifr.locator("#b").textContent(), "val=2");
    await p.waitForTimeout(250);

    await btn("书写");
    const inkBox = await p.locator(".mo-ink").boundingBox();
    await p.mouse.move(inkBox.x + 25, inkBox.y + 30);
    await p.mouse.down();
    await p.mouse.move(inkBox.x + 150, inkBox.y + 80, { steps: 10 });
    await p.mouse.up();
    await p.locator(".mo-ink path[data-index]").waitFor({ state: "attached" });

    await btn("对象");
    await p.locator(".mo-bar").getByText("更多", { exact: true }).click();
    const pkgDl = p.waitForEvent("download");
    await btn("导出 .mathobject");
    const pkgPath = await (await pkgDl).path();
    const pkgJson = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    assert.equal(pkgJson.format, "mathobject");
    assert.equal(pkgJson.data.state.cnt, 2);
    assert.equal(pkgJson.data.ink.length, 1);
    assert.ok(pkgJson.file?.sha256);
    console.log("1. Export .mathobject with Bridge state + ink + asset PASS");

    // 2. Delete local asset blob from IDB -> reload -> relink missing asset recovery
    await p.getByText("已保存至本机").waitFor();
    const removedCount = await p.evaluate(async () => {
      const db = await new Promise((ok, no) => {
        const r = indexedDB.open("keyval-store");
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error);
      });
      const tx = db.transaction("keyval", "readwrite");
      const store = tx.objectStore("keyval");
      const ks = await new Promise((ok) => {
        const q = store.getAllKeys();
        q.onsuccess = () => ok(q.result);
      });
      let n = 0;
      for (const k of ks) {
        if (String(k).startsWith("mo:file:")) {
          store.delete(k);
          n++;
        }
      }
      await new Promise((ok, no) => {
        tx.oncomplete = ok;
        tx.onerror = () => no(tx.error);
      });
      db.close();
      return n;
    });
    assert.ok(removedCount >= 1);

    await p.reload();
    await p.locator(".page").waitFor();
    await btn("框选");
    const pg = await p.locator(".page").boundingBox();
    await p.mouse.click(pg.x + pg.width / 2, pg.y + pg.height / 2);
    await btn("交互");
    await p.locator(".mo-alert").getByText("当前设备缺少原文件").waitFor();
    await p.locator(".mo-relink input[type=file]").setInputFiles({
      name: "bridge-demo.html",
      mimeType: "text/html",
      buffer: Buffer.from(bridgeHtml, "utf8"),
    });
    await p.locator(".mo-alert").waitFor({ state: "hidden" });
    assert.equal(
      await p.frameLocator(".mo-host iframe").locator("#b").textContent(),
      "val=2",
    );
    await btn("对象");
    console.log("2. Missing local asset relink recovery PASS");

    // 3. Open fresh isolated context -> import .mathobject offline package
    const ctx2 = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      locale: "zh-CN",
      ignoreHTTPSErrors: true,
    });
    const p2 = await ctx2.newPage();
    p2.setDefaultTimeout(9000);
    p2.on("pageerror", (e) => errors.push("ctx2:" + e.message));
    await p2.goto(a4Url + "/");
    await p2.locator(".page").waitFor();
    await p2.getByRole("button", { name: "插入交互对象", exact: true }).click();
    await p2.locator(".mo-dialog summary").click();
    await p2.getByLabel("导入交互对象包").setInputFiles(pkgPath);
    await p2.locator(".mo-dialog").waitFor({ state: "detached" });
    await p2.getByRole("button", { name: "交互", exact: true }).click();
    await p2.locator(".mo-alert").waitFor({ state: "hidden" });
    assert.equal(
      await p2.frameLocator(".mo-host iframe").locator("#b").textContent(),
      "val=2",
    );
    await p2.getByRole("button", { name: "书写", exact: true }).click();
    await p2.locator(".mo-ink path[data-index]").waitFor({ state: "attached" });
    await ctx2.close();
    console.log("3. Fresh-context .mathobject offline import PASS");

    // 4. Category + .mathobjectlib backup & restore in Resource Center
    await btn("插入交互对象");
    await p.getByLabel("资源链接").fill("https://example.invalid/func-graph");
    await p.getByLabel("资源标题").fill("函数图像实验室");
    await p.getByLabel("资源分类").fill("函数");
    await btn("收藏到资源中心");
    await p.locator(".mo-dialog").getByText("本机已缓存文件").waitFor();
    await p.locator(".mo-dialog summary").click();
    const libDl = p.waitForEvent("download");
    await btn("导出 .mathobjectlib");
    const libPath = await (await libDl).path();
    const libJson = JSON.parse(fs.readFileSync(libPath, "utf8"));
    assert.equal(libJson.format, "mathobjectlib");
    assert.equal(libJson.items[0].category, "函数");
    await btn("取消收藏");
    await p.locator(".mo-dialog").getByText("还没有收藏的资源").waitFor();
    await p.getByLabel("恢复链接清单").setInputFiles(libPath);
    await p.locator(".mo-chips").getByRole("button", { name: "函数", exact: true }).click();
    await p.locator(".mo-dialog").getByText(/函数图像实验室/).waitFor();
    await btn("关闭");
    console.log("4. Category filter & .mathobjectlib backup/restore PASS");

    // 5. Video capture v2: secondary crop + soft-delete undo + perceptual skip
    await btn("插入交互对象");
    await p
      .getByLabel("本机资源")
      .setInputFiles("D:/downloads/lesson_integer_solution_voiced.mp4");
    await p.getByText(/文件仅存放/).waitFor();
    await btn("插入当前页");
    await btn("视频笔记");
    const vc = p.locator(".vc");
    await p.waitForFunction(
      () => document.querySelector(".vc video")?.readyState >= 2,
    );
    const vbtn = (name) => vc.getByRole("button", { name, exact: true }).first().click();

    // Take 2 frames at 1.0s and 2.5s
    await vbtn("分镜与布局");
    await vc.locator("input[type=number]").first().fill("1.0");
    await vbtn("定点截图");
    await vc.getByText(/已截取/).waitFor();
    await vc.locator("input[type=number]").first().fill("2.5");
    await vbtn("定点截图");
    await vc.getByText(/已截取/).waitFor();

    // Secondary crop on first history frame
    await vbtn("历史 2");
    await vc.getByRole("button", { name: "裁剪", exact: true }).first().click();
    const cropBox = await vc.locator(".vc-subcrop-box").boundingBox();
    await p.mouse.move(cropBox.x + cropBox.width * 0.2, cropBox.y + cropBox.height * 0.2);
    await p.mouse.down();
    await p.mouse.move(cropBox.x + cropBox.width * 0.7, cropBox.y + cropBox.height * 0.7, { steps: 6 });
    await p.mouse.up();
    await vbtn("保存裁剪副本");
    await vc.getByRole("button", { name: "历史 3", exact: true }).waitFor();

    const dlOrig = p.waitForEvent("download");
    await vc.getByRole("button", { name: "PNG", exact: true }).first().click();
    const origBuf = fs.readFileSync(await (await dlOrig).path());
    const dlCrop = p.waitForEvent("download");
    await vc.getByRole("button", { name: "PNG", exact: true }).nth(1).click();
    const cropBuf = fs.readFileSync(await (await dlCrop).path());
    const w0 = origBuf.readUInt32BE(16),
      w1 = cropBuf.readUInt32BE(16);
    assert.notEqual(w0, w1);
    assert.ok(Math.min(w0, w1) < Math.max(w0, w1));
    console.log("5a. Video secondary crop copy PASS", { w0, w1 });

    // Soft-delete undo
    await vc.locator("input[type=checkbox]").first().check();
    await vbtn("删除所选历史");
    await vc.getByRole("button", { name: "历史 2", exact: true }).waitFor();
    await vbtn("撤销删除");
    await vc.getByRole("button", { name: "历史 3", exact: true }).waitFor();
    console.log("5b. Video soft-delete & undo restore PASS");

    // Perceptual dedup during batch capture on near-still 0.01s steps
    await vbtn("分镜与布局");
    await vc.getByLabel("跳过连续相同画面").check();
    await vc.locator("input[type=number]").nth(1).fill("0.01");
    await vc.locator("input[type=number]").nth(2).fill("3");
    await vbtn("从当前定时截取");
    await vc.getByText(/已|保留|进度/).waitFor({ timeout: 15000 });
    const histLabel = await vc
      .getByRole("button", { name: /^历史 \d+$/ })
      .textContent();
    const histNum = Number(histLabel.replace(/\D+/g, ""));
    assert.ok(histNum >= 4 && histNum < 6, "expected perceptual skip < 6, got " + histNum);
    console.log("5c. Video perceptual frame skip PASS, count =", histNum);

    assert.deepEqual(errors, []);
    await ctx1.close();
  } finally {
    await browser.close();
    a4Server.close();
  }
})();
