const pw = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { PDFDocument } = require("pdf-lib");

// Test pure JS SHA-256 fallback against Node crypto + preview A4 server performance & features.
(async () => {
  process.env.A4_DIST = path.resolve("a4/preview-dist");
  const createServer = require("../../a4/server.cjs");
  const srv = createServer();
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const url = "http://127.0.0.1:" + srv.address().port + "/";

  // 1. Verify sdk/hash.ts JS fallback matches Node crypto sha256 exactly
  const hashBundle = require("esbuild").buildSync({
    entryPoints: [path.resolve("sdk/hash.ts")],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "neutral",
  }).outputFiles[0].text;
  const mod = { exports: {} };
  new Function("module", "exports", "globalThis", hashBundle)(mod, mod.exports, {
    crypto: undefined,
  });
  for (const sample of [
    Buffer.from(""),
    Buffer.from("abc"),
    Buffer.alloc(2048, 0x5a),
  ]) {
    const expected = crypto.createHash("sha256").update(sample).digest("hex");
    const actual = await mod.exports.sha256Hex(new Uint8Array(sample));
    assert.equal(actual, expected);
  }
  console.log("1. SHA-256 plain-HTTP fallback verified PASS");

  const b = await pw.chromium.launch({ channel: "chrome" });
  const errors = [];

  async function makePdf(n) {
    const d = await PDFDocument.create();
    for (let i = 1; i <= n; i++) {
      const page = d.addPage([595.28, 841.89]);
      page.drawText("MathBoard PDF Page " + i, { x: 60, y: 740, size: 18 });
    }
    return {
      name: "perf-" + n + ".pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await d.save()),
    };
  }

  try {
    // 2. Benchmark 10, 100, 200 page PDFs: import time, mounted thumbs <= 12, memory, stroke latency
    const metrics = [];
    for (const count of [10, 100, 200]) {
      const ctx = await b.newContext({
        viewport: { width: 1280, height: 860 },
        locale: "zh-CN",
      });
      const p = await ctx.newPage();
      p.setDefaultTimeout(20000);
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(url);
      await p.locator(".page").waitFor();

      const file = await makePdf(count);
      const t0 = Date.now();
      await p.locator("input[type=file]").setInputFiles(file);
      await p.getByText("1 / " + count, { exact: true }).waitFor();
      await p.locator(".stage image[href^='data:image/jpeg']").waitFor();
      const firstViewMs = Date.now() - t0;

      await p.waitForTimeout(350);
      const mountedThumbs = await p.locator("aside .pages button").count();
      assert.ok(
        mountedThumbs <= 12,
        `Expected <= 12 mounted thumbs for ${count}p PDF, got ${mountedThumbs}`,
      );

      // Measure 20 rapid strokes while page is active
      const box = await p.locator(".page").boundingBox();
      const strokeTimes = [];
      for (let i = 0; i < 20; i++) {
        const ts = performance.now();
        const y = box.y + 80 + (i % 10) * 32;
        await p.mouse.move(box.x + 80, y);
        await p.mouse.down();
        await p.mouse.move(box.x + 260, y + 6, { steps: 6 });
        await p.mouse.up();
        strokeTimes.push(performance.now() - ts);
      }
      await p.waitForTimeout(320);
      assert.equal(await p.locator(".stage .sheet path").count(), 20);
      const heapMb = await p.evaluate(() =>
        performance.memory
          ? Math.round(performance.memory.usedJSHeapSize / 1048576)
          : null,
      );
      metrics.push({
        pages: count,
        firstViewMs,
        mountedThumbs,
        medianStrokeMs: Math.round(
          strokeTimes.slice().sort((a, b) => a - b)[10],
        ),
        heapMb,
      });
      await ctx.close();
    }
    console.log("2. PDF scale benchmark PASS:", JSON.stringify(metrics));

    // 3. Mixed paper formats, FormulaModal (no prompt), search, pinch zoom guard, lefty, .mathnote roundtrip, relinkPdf
    const ctx1 = await b.newContext({
      viewport: { width: 1280, height: 860 },
      hasTouch: true,
      isMobile: true,
      locale: "zh-CN",
    });
    const p1 = await ctx1.newPage();
    p1.setDefaultTimeout(12000);
    p1.on("pageerror", (e) => errors.push(e.message));
    let sawDialog = false;
    p1.on("dialog", () => {
      sawDialog = true;
    });
    await p1.goto(url);
    await p1.locator(".page").waitFor();

    // Insert Formula via FormulaModal (no window.prompt!)
    await p1.getByRole("button", { name: "插入公式", exact: true }).click();
    await p1.getByLabel("公式 LaTeX").fill("x^2 + y^2 = 1");
    await p1.getByRole("button", { name: "插入页面", exact: true }).click();
    await p1.locator(".a4-formula-modal").waitFor({ state: "detached" });
    await p1.getByRole("button", { name: "编辑公式", exact: true }).click();
    await p1.getByLabel("公式 LaTeX").fill("x^2 + y^2 = 4");
    await p1.getByRole("button", { name: "更新公式", exact: true }).click();
    assert.equal(sawDialog, false);
    console.log("3a. FormulaModal insert/edit (no prompt) PASS");

    // Insert mixed paper A3 landscape page via Overview
    await p1.getByRole("button", { name: "页面总览", exact: true }).click();
    await p1.getByLabel("新页纸张尺寸").selectOption("A3");
    await p1.locator(".overview-insert input[type=checkbox]").check();
    await p1.getByRole("button", { name: "在当前页后插入", exact: true }).click();
    await p1.getByText("2 / 2", { exact: true }).waitFor();
    const rA3 = await p1.locator(".page").boundingBox();
    assert.ok(rA3.width > rA3.height, "Expected landscape A3 width > height");
    await p1.getByText("420 × 297 mm").waitFor();
    console.log("3b. Mixed paper A3 landscape PASS");

    // Verify pen simulation & two-finger touch does not commit spurious ink
    await p1.getByRole("button", { name: "钢笔", exact: true }).click();
    const cdp = await ctx1.newCDPSession(p1);
    for (let i = 0; i <= 6; i++) {
      await cdp.send("Input.dispatchMouseEvent", {
        type: i === 0 ? "mousePressed" : i === 6 ? "mouseReleased" : "mouseMoved",
        button: "left",
        buttons: i === 6 ? 0 : 1,
        x: rA3.x + 120 + i * 20,
        y: rA3.y + 120,
        force: 0.2 + i * 0.1,
        pointerType: "pen",
        clickCount: 1,
      });
    }
    await p1.waitForTimeout(150);
    assert.equal(await p1.locator(".stage .sheet path").count(), 1);
    // Two-finger pinch zoom should not add spurious strokes
    for (const d of [30, 50, 70]) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: d === 30 ? "touchStart" : "touchMove",
        touchPoints: [
          { x: rA3.x + 200 - d, y: rA3.y + 200, id: 1 },
          { x: rA3.x + 200 + d, y: rA3.y + 200, id: 2 },
        ],
      });
      await p1.waitForTimeout(30);
    }
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await p1.waitForTimeout(150);
    assert.equal(await p1.locator(".stage .sheet path").count(), 1);

    // Export .mathnote and re-import into a brand-new isolated context
    await p1.getByRole("button", { name: "书写设置", exact: true }).click();
    await p1.getByLabel("左手布局").check();
    assert.ok(await p1.locator(".a4-root.lefty").count());
    const mnDl = p1.waitForEvent("download");
    await p1.getByRole("button", { name: "导出 .mathnote 笔记包" }).click();
    const mnPath = await (await mnDl).path();
    const mnBytes = fs.readFileSync(mnPath);

    // Export mixed PDF & verify exact A4 + A3 landscape point sizes
    const pdfDl = p1.waitForEvent("download");
    await p1.getByRole("button", { name: "导出 PDF", exact: true }).click();
    const exportedPdf = await PDFDocument.load(fs.readFileSync(await (await pdfDl).path()));
    assert.equal(exportedPdf.getPageCount(), 2);
    const s0 = exportedPdf.getPage(0).getSize();
    const s1 = exportedPdf.getPage(1).getSize();
    assert.ok(Math.abs(s0.width - 595.28) < 1 && Math.abs(s0.height - 841.89) < 1);
    assert.ok(Math.abs(s1.width - 1190.55) < 2 && Math.abs(s1.height - 841.89) < 2);
    console.log("3c. Mixed page PDF export sizes PASS");

    // Re-import .mathnote into fresh context
    const ctx2 = await b.newContext({
      viewport: { width: 1280, height: 860 },
      locale: "zh-CN",
    });
    const p2 = await ctx2.newPage();
    p2.setDefaultTimeout(12000);
    p2.on("pageerror", (e) => errors.push(e.message));
    await p2.goto(url);
    await p2.locator(".page").waitFor();
    await p2.getByRole("button", { name: "笔记书架", exact: true }).click();
    await p2.locator(".shelf input[type=file]").setInputFiles({
      name: "backup.mathnote",
      mimeType: "application/octet-stream",
      buffer: mnBytes,
    });
    await p2.getByText("1 / 2", { exact: true }).waitFor();
    assert.equal(await p2.locator(".stage .sheet image").count(), 2);
    await p2.getByRole("button", { name: "下一页", exact: true }).click();
    await p2.getByText("2 / 2", { exact: true }).waitFor();
    assert.equal(await p2.locator(".stage .sheet path").count(), 1);
    await p2.getByText("420 × 297 mm").waitFor();
    console.log("3d. .mathnote cross-context export/import PASS");

    // 4. Test PDF import -> search -> vector-preserved export -> missing source -> relinkPdf recovery
    const pdf3 = await makePdf(4);
    await p2.locator("input[type=file]").setInputFiles(pdf3);
    await p2.getByText("1 / 4", { exact: true }).waitFor();
    await p2.locator(".stage image[href^='data:image/jpeg']").waitFor();

    await p2.getByPlaceholder("搜索 PDF 文本").fill("Page 3");
    await p2.getByRole("button", { name: "查找", exact: true }).click();
    await p2.getByText("3 / 4", { exact: true }).waitFor();

    // Draw on page 3 and export vector-preserving annotated PDF
    const rPdf = await p2.locator(".page").boundingBox();
    await p2.mouse.move(rPdf.x + 80, rPdf.y + 80);
    await p2.mouse.down();
    await p2.mouse.move(rPdf.x + 220, rPdf.y + 120, { steps: 6 });
    await p2.mouse.up();
    await p2.waitForTimeout(350);
    const vecDl = p2.waitForEvent("download");
    await p2.getByRole("button", { name: "导出 PDF", exact: true }).click();
    const vecPdf = await PDFDocument.load(fs.readFileSync(await (await vecDl).path()));
    assert.equal(vecPdf.getPageCount(), 4);

    // Delete source:<id> in IndexedDB, reload, observe relink prompt, relink PDF, verify recovery
    await p2.evaluate(async () => {
      const db = await new Promise((ok, no) => {
        const r = indexedDB.open("keyval-store");
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error);
      });
      const tx = db.transaction("keyval", "readwrite");
      const store = tx.objectStore("keyval");
      await new Promise((ok) => {
        store.openCursor().onsuccess = (ev) => {
          const cur = ev.target.result;
          if (!cur) return ok();
          if (String(cur.key).startsWith("source:")) store.delete(cur.key);
          cur.continue();
        };
      });
      db.close();
    });
    await p2.reload();
    await p2.locator(".missing-pdf-bar").waitFor();
    await p2.locator(".missing-pdf-bar input[type=file]").setInputFiles(pdf3);
    await p2.locator(".missing-pdf-bar").waitFor({ state: "detached" });
    await p2.locator(".stage image[href^='data:image/jpeg']").waitFor();
    console.log("4. PDF search + vector export + missing PDF relink recovery PASS");

    // 5. Check narrow viewports 820x1180 & 390x844 have no horizontal overflow
    for (const [w, h] of [
      [820, 1180],
      [390, 844],
    ]) {
      await p2.setViewportSize({ width: w, height: h });
      await p2.waitForTimeout(300);
      assert.equal(
        await p2.evaluate(() => document.body.scrollWidth > innerWidth + 1),
        false,
        `Overflow at ${w}x${h}`,
      );
    }
    console.log("5. Narrow viewport responsive check PASS");

    assert.deepEqual(errors, []);
    await ctx1.close();
    await ctx2.close();
  } finally {
    srv.close();
    await b.close();
  }
})();
