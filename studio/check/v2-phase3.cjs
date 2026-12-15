const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const esbuild = require("esbuild");
const { createSyncServer } = require("../../services/sync-server/server.cjs");
const { page: openBoard, pw } = require("./view.cjs");

function loadPhase3Bundle() {
  const entry = `
    export * from ${JSON.stringify(path.resolve("core/db.ts"))};
    export * from ${JSON.stringify(path.resolve("core/assets.ts"))};
    export * from ${JSON.stringify(path.resolve("core/history.ts"))};
    export * from ${JSON.stringify(path.resolve("features/sync/conflicts.ts"))};
    export * from ${JSON.stringify(path.resolve("features/sync/engine.ts"))};
    export * from ${JSON.stringify(path.resolve("features/backup/zip.ts"))};
    export * from ${JSON.stringify(path.resolve("sdk/hash.ts"))};
  `;
  const tmpFile = path.join(os.tmpdir(), "mb-v2-phase3-test.cjs");
  const res = esbuild.buildSync({
    stdin: { contents: entry, resolveDir: process.cwd(), loader: "ts" },
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: tmpFile,
  });
  if (res.errors?.length) throw new Error(res.errors[0].text);
  delete require.cache[require.resolve(tmpFile)];
  return require(tmpFile);
}

async function httpReq(url, opts = {}) {
  const res = await fetch(url, {
    method: opts.method || "GET",
    headers: opts.headers || {},
    body: opts.body,
  });
  const ct = res.headers.get("content-type") || "";
  const body = ct.includes("application/json")
    ? await res.json()
    : Buffer.from(await res.arrayBuffer());
  return { status: res.status, body };
}

async function runSyncServerTests(mod) {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), "mb-sync-srv-"));
  const srv = createSyncServer({
    dataDir: tmpData,
    authToken: "test-sync-token-123",
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const authHdr = {
    Authorization: "Bearer test-sync-token-123",
    "Content-Type": "application/json",
  };

  try {
    // 1. Health & 401 guard
    const h = await httpReq(`${base}/health`);
    assert.equal(h.status, 200);
    assert.equal(h.body.ok, true);

    const unauth = await httpReq(`${base}/api/sync/status`);
    assert.equal(unauth.status, 401);

    // 2. Push & Idempotency
    const op1 = {
      schemaVersion: 2,
      operationId: "sync_op_1",
      documentId: "doc_sync_1",
      pageId: "p1",
      baseRevision: 0,
      action: "insert_formula",
      source: "user",
      createdAt: Date.now(),
      payload: {
        title: "高二导数专题",
        element: {
          id: "eq_s1",
          type: "image",
          version: 1,
          customData: { excalimath_latex: "f'(x)=2x" },
        },
      },
    };
    const push1 = await httpReq(`${base}/api/sync/push`, {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({ deviceId: "devA", operations: [op1] }),
    });
    assert.equal(push1.status, 200);
    assert.equal(push1.body.results[0].ok, true);
    assert.equal(push1.body.results[0].idempotentHit, false);
    assert.equal(push1.body.serverSeq, 1);

    // Repeat same operationId -> idempotent hit, serverSeq stays 1
    const pushDup = await httpReq(`${base}/api/sync/push`, {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({ deviceId: "devA", operations: [op1] }),
    });
    assert.equal(pushDup.body.results[0].idempotentHit, true);
    assert.equal(pushDup.body.serverSeq, 1);

    // Pull & doc/revisions endpoints
    const pull = await httpReq(`${base}/api/sync/pull?sinceSeq=0&documentId=doc_sync_1`, {
      headers: authHdr,
    });
    assert.equal(pull.body.operations.length, 1);
    const docRes = await httpReq(`${base}/api/documents/doc_sync_1`, { headers: authHdr });
    assert.equal(docRes.body.document.title, "高二导数专题");
    const revRes = await httpReq(`${base}/api/documents/doc_sync_1/revisions`, {
      headers: authHdr,
    });
    assert.equal(revRes.body.revisions.length, 1);

    // Restore revision endpoint creates a new authoritative revision
    const revRestored = await httpReq(
      `${base}/api/revisions/${revRes.body.revisions[0].id}/restore`,
      { method: "POST", headers: authHdr, body: "{}" },
    );
    assert.equal(revRestored.status, 200);
    assert.equal(revRestored.body.document.revision, 2);

    // 3. Content-addressed asset upload + SHA-256 verification + dedupe
    const rawPdf = Buffer.from("%PDF-1.4 sample test content");
    const assetId = crypto.createHash("sha256").update(rawPdf).digest("hex");
    const init1 = await httpReq(`${base}/api/assets/upload-init`, {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({ assetId, mimeType: "application/pdf", size: rawPdf.length }),
    });
    assert.equal(init1.body.exists, false);

    // Mismatched hash must be rejected 400
    const badUp = await httpReq(`${base}/api/assets/upload/${assetId}`, {
      method: "PUT",
      headers: { Authorization: "Bearer test-sync-token-123", "Content-Type": "application/pdf" },
      body: Buffer.from("corrupted"),
    });
    assert.equal(badUp.status, 400);

    const goodUp = await httpReq(`${base}/api/assets/upload/${assetId}`, {
      method: "PUT",
      headers: { Authorization: "Bearer test-sync-token-123", "Content-Type": "application/pdf" },
      body: rawPdf,
    });
    assert.equal(goodUp.status, 200);

    // Second upload-init detects existing content (dedupe)
    const init2 = await httpReq(`${base}/api/assets/upload-init`, {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({ assetId }),
    });
    assert.equal(init2.body.exists, true);

    const comp = await httpReq(`${base}/api/assets/upload-complete`, {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({ assetId }),
    });
    assert.equal(comp.body.asset.verified, true);

    const dl = await httpReq(`${base}/api/assets/${assetId}`, {
      headers: { Authorization: "Bearer test-sync-token-123" },
    });
    assert.equal(dl.status, 200);
    assert.deepEqual(dl.body, rawPdf);

    // 4. Outbox sync engine end-to-end against real ephemeral Sync Server
    const clientDb = mod.createMemoryDbAdapter();
    await mod.enqueueOutboxOperation(clientDb, {
      ...op1,
      operationId: "sync_op_client_2",
      baseRevision: 2,
      action: "insert_elements",
      payload: {
        elements: [{ id: "el_box", type: "rectangle", version: 1, x: 20, y: 30 }],
      },
    });
    const cycle = await mod.runSyncCycle(clientDb, {
      endpointUrl: `${base}/api/sync`,
      authToken: "test-sync-token-123",
      force: true,
    });
    assert.equal(cycle.pushed, 1);
    assert.ok(cycle.pulledOps >= 1);

    console.log("Phase 3 Sync Server & Outbox PASS");
  } finally {
    await new Promise((r) => srv.close(r));
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
}

async function runConflictAssetZipTests(mod) {
  // All 7 Conflict Scenarios A-G
  const baseDoc = {
    id: "docA",
    revision: 1,
    pages: [
      {
        id: "p1",
        paper: "空白",
        items: [
          {
            id: "shared_box",
            type: "rectangle",
            x: 10,
            y: 20,
            strokeColor: "#000000",
            version: 1,
          },
          {
            id: "shared_eq",
            type: "image",
            x: 20,
            y: 100,
            width: 100,
            height: 40,
            customData: {
              excalimath_latex: "x^2=1",
              mathObjectV2: {
                id: "m1",
                schemaVersion: 2,
                type: "math-formula",
                latex: "x^2=1",
                renderMode: "display",
                renderEngine: "mathjax",
                revision: 1,
                createdAt: 1,
                updatedAt: 1,
              },
            },
            version: 1,
          },
          {
            id: "del_target",
            type: "text",
            text: "原文",
            version: 1,
          },
        ],
      },
      { id: "p2", paper: "横线", items: [] },
    ],
  };

  // Scenario A & B & C: different pages, diff objects on p1, independent style attrs on shared_box
  const localABC = structuredClone(baseDoc);
  localABC.pages[0].items.push({ id: "only_local", type: "text", text: "本地新增", version: 1 });
  localABC.pages[0].items[0].strokeColor = "#cb3547"; // local changed color

  const remoteABC = structuredClone(baseDoc);
  remoteABC.pages[0].items.push({ id: "only_remote", type: "text", text: "远端新增", version: 1 });
  remoteABC.pages[0].items[0].x = 250; // remote changed position
  remoteABC.pages[1].items.push({ id: "p2_remote", type: "text", text: "第二页修改", version: 1 });

  const resABC = mod.reconcileDocumentVersions({
    documentId: "docA",
    baseDoc,
    localDoc: localABC,
    remoteDoc: remoteABC,
  });
  assert.equal(resABC.conflicts.length, 0);
  const p1Merged = resABC.mergedDoc.pages[0];
  assert.ok(p1Merged.items.some((e) => e.id === "only_local"));
  assert.ok(p1Merged.items.some((e) => e.id === "only_remote"));
  const mergedBox = p1Merged.items.find((e) => e.id === "shared_box");
  assert.equal(mergedBox.strokeColor, "#cb3547");
  assert.equal(mergedBox.x, 250);
  assert.equal(resABC.mergedDoc.pages[1].items.length, 1);

  // Scenario D (same formula edited), E (delete vs edit), G (page reorder)
  const localDEG = structuredClone(baseDoc);
  localDEG.pages[0].items[1].customData.mathObjectV2.latex = "x=\\pm 1";
  localDEG.pages[0].items[1].customData.excalimath_latex = "x=\\pm 1";
  localDEG.pages[0].items[2].text = "被编辑的保留文本"; // edited locally
  localDEG.pages = [localDEG.pages[1], localDEG.pages[0]]; // swapped order [p2, p1]

  const remoteDEG = structuredClone(baseDoc);
  remoteDEG.pages[0].items[1].customData.mathObjectV2.latex = "x_{1,2}=\\pm 1";
  remoteDEG.pages[0].items[1].customData.excalimath_latex = "x_{1,2}=\\pm 1";
  remoteDEG.pages[0].items.splice(2, 1); // deleted remotely

  const resDEG = mod.reconcileDocumentVersions({
    documentId: "docA",
    baseDoc,
    localDoc: localDEG,
    remoteDoc: remoteDEG,
  });
  const scenarios = new Set(resDEG.conflicts.map((c) => c.scenario));
  assert.ok(scenarios.has("D"));
  assert.ok(scenarios.has("E"));
  assert.ok(scenarios.has("G"));

  // Scenario D keep_both resolution keeps both formulas shifted!
  const cflD = resDEG.conflicts.find((c) => c.scenario === "D");
  const resolvedBoth = mod.applyConflictResolution(resDEG.mergedDoc, cflD, "keep_both");
  const p1Resolved = resolvedBoth.pages.find((p) => p.id === "p1");
  const eqItems = p1Resolved.items.filter((e) => e.customData?.excalimath_latex);
  assert.equal(eqItems.length, 2);

  // Asset store + ref-counted GC safety
  const db1 = mod.createMemoryDbAdapter();
  const pdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
  const aPdf = await mod.putAsset(db1, pdfBytes, "application/pdf");
  const unusedBytes = new Uint8Array([1, 2, 3, 4, 5]);
  const aUnused = await mod.putAsset(db1, unusedBytes, "application/octet-stream");
  const docForZip = {
    id: "nb_zip",
    title: "期末总复习",
    active: "pg1",
    pages: [
      {
        id: "pg1",
        paper: "横线",
        source: aPdf.assetId,
        items: [
          {
            id: "eq_z1",
            type: "image",
            x: 10,
            y: 10,
            width: 100,
            height: 40,
            customData: {
              excalimath_latex: "\\int_0^1 x^2 dx = \\dfrac{1}{3}",
              mathObjectV2: {
                id: "mz1",
                schemaVersion: 2,
                type: "math-formula",
                latex: "\\int_0^1 x^2 dx = \\dfrac{1}{3}",
                renderMode: "display",
                renderEngine: "mathjax",
                revision: 1,
                createdAt: Date.now(),
                updatedAt: Date.now(),
              },
            },
          },
        ],
      },
    ],
  };
  await db1.put("pages", { ...docForZip.pages[0], documentId: "nb_zip" });
  await mod.createRevision(db1, {
    documentId: "nb_zip",
    trigger: "manual",
    title: "复习版 V1",
    snapshot: docForZip,
  });

  const gcRes = await mod.gcUnreferencedAssets(db1);
  assert.ok(gcRes.removed.includes(aUnused.assetId));
  assert.equal(gcRes.removed.includes(aPdf.assetId), false);

  // .mathpack ZIP Export + Security Guards + Clean Env Restore
  const pack = await mod.exportMathPackZip({ db: db1, doc: docForZip });
  assert.equal(pack.stats.pages, 1);
  assert.equal(pack.stats.formulas, 1);
  assert.equal(pack.stats.assets, 1);
  assert.equal(pack.stats.revisions, 1);

  // Zip-slip traversal guard
  assert.throws(() => mod.assertSafeZipPath("../../etc/passwd"));
  assert.throws(() => mod.assertSafeZipPath("C:/Windows/win.ini"));

  // Tamper checksum test
  const parsedEntries = await mod.parseZipBytes(pack.bytes);
  const tamperedEntries = [];
  for (const [name, data] of parsedEntries) {
    if (name === "notebook.json") {
      const nb = JSON.parse(new TextDecoder().decode(data));
      nb.title = "篡改名称";
      tamperedEntries.push({ name, data: new TextEncoder().encode(JSON.stringify(nb)) });
    } else {
      tamperedEntries.push({ name, data });
    }
  }
  const tamperedZip = mod.buildZipBytes(tamperedEntries);
  await assert.rejects(
    mod.importMathPackZip({ db: mod.createMemoryDbAdapter(), zipBytes: tamperedZip }),
    /SHA-256 校验不匹配/,
  );

  // Clean environment full restore
  const cleanDb = mod.createMemoryDbAdapter();
  const restored = await mod.importMathPackZip({
    db: cleanDb,
    zipBytes: pack.bytes,
  });
  assert.equal(restored.notebook.title, "期末总复习");
  assert.equal(restored.notebook.pages[0].items[0].customData.mathObjectV2.latex, "\\int_0^1 x^2 dx = \\dfrac{1}{3}");
  assert.equal(restored.assetsRestored, 1);
  assert.equal(restored.revisionsRestored, 1);
  assert.ok(await mod.getAssetBytes(cleanDb, aPdf.assetId));

  console.log("Phase 3 Conflicts A-G, Assets & .mathpack ZIP PASS");
}

async function runBrowserChecks() {
  // Check live local Sync Server health + 5080 proxy health
  const syncHealth = await httpReq("http://127.0.0.1:5006/health");
  assert.equal(syncHealth.status, 200);
  const a4ProxyHealth = await httpReq("http://192.168.100.82:5080/api/sync/health");
  assert.equal(a4ProxyHealth.status, 200);

  const b = await pw.chromium.launch({ channel: "chrome" });
  const errors = [];
  process.env.A4_DIST = path.resolve("a4/dist");
  const createA4Server = require("../../a4/server.cjs");
  const localA4Srv = createA4Server({ roomsDir: path.join(os.tmpdir(), "mb-v2-p3-rooms") });
  await new Promise((r) => localA4Srv.listen(0, "127.0.0.1", r));
  const localA4Url = `http://127.0.0.1:${localA4Srv.address().port}/`;
  try {
    // A. A4 Data Hub modal + Service Worker offline reload + BroadcastChannel + input[type=file]===1
    const ctx = await b.newContext({
      viewport: { width: 1280, height: 800 },
      serviceWorkers: "allow",
      locale: "zh-CN",
    });
    const a4 = await ctx.newPage();
    a4.on("pageerror", (e) => errors.push("a4:" + e.message));
    await a4.goto(localA4Url);
    await a4.locator(".page").waitFor();

    // Open Version History & Data Hub via StatusPill
    await a4.locator(".mb-v2-status").click();
    const hub = a4.locator(".mb-v2-hub-modal");
    await hub.waitFor();
    await hub.getByPlaceholder("输入版本备注（如：期中讲义定稿）").fill("课堂版本V3");
    await hub.getByRole("button", { name: "保存命名版本", exact: true }).click();
    await hub.getByText("课堂版本V3").first().waitFor();

    // Switch to Offline & .mathpack tab
    await hub.getByRole("tab", { name: /离线存储与 .mathpack/ }).click();
    await hub.getByRole("button", { name: "导出 .mathpack 备份包" }).waitFor();
    assert.equal(await a4.locator("input[type=file]").count(), 1);
    await hub.getByRole("button", { name: "关闭", exact: true }).click();
    await hub.waitFor({ state: "detached" });

    // Wait for SW registration & controller activation, then go offline and reload A4!
    await a4.waitForFunction(
      async () => {
        const reg = await navigator.serviceWorker?.getRegistration();
        return !!(reg?.active && navigator.serviceWorker.controller);
      },
      null,
      { timeout: 15000 },
    );
    await a4.waitForTimeout(400);
    await ctx.setOffline(true);
    await a4.reload({ waitUntil: "domcontentloaded" });
    await a4.locator(".page").waitFor();
    await ctx.setOffline(false);

    // Multi-tab BroadcastChannel test (open 2nd tab and broadcast doc_updated)
    const tab2 = await ctx.newPage();
    await tab2.goto(localA4Url);
    await tab2.locator(".page").waitFor();
    const receivedPromise = a4.evaluate(
      () =>
        new Promise((resolve) => {
          const ch = new BroadcastChannel("mathboard-v2-sync");
          ch.onmessage = (e) => resolve(e.data);
          setTimeout(() => resolve(null), 3000);
        }),
    );
    await tab2.evaluate(() => {
      const ch = new BroadcastChannel("mathboard-v2-sync");
      ch.postMessage({ type: "doc_updated", documentId: "ping", originTabId: "tab2", timestamp: Date.now() });
    });
    const bcMsg = await receivedPromise;
    assert.equal(bcMsg?.type, "doc_updated");
    await ctx.close();

    // B. Infinite Canvas Data Hub modal via StatusPill
    const board = await openBoard(b, 1440, 900);
    board.on("pageerror", (e) => errors.push("board:" + e.message));
    await board.locator(".mb-v2-status").click();
    const boardHub = board.locator(".mb-v2-hub-modal");
    await boardHub.waitFor();
    await boardHub.getByRole("tab", { name: /多设备同步与冲突/ }).click();
    await boardHub.getByLabel("Sync Server 地址").waitFor();
    await boardHub.getByRole("button", { name: "关闭", exact: true }).click();
    await board.close();

    assert.deepEqual(errors, [], `Browser errors: ${errors}`);
    console.log("Phase 3 browser offline SW + DataHub + multi-tab PASS");
  } finally {
    await b.close();
    localA4Srv.closeAllConnections?.();
    await new Promise((r) => localA4Srv.close(r));
    fs.rmSync(path.join(os.tmpdir(), "mb-v2-p3-rooms"), { recursive: true, force: true });
  }
}

(async () => {
  const mod = loadPhase3Bundle();
  await runSyncServerTests(mod);
  await runConflictAssetZipTests(mod);
  await runBrowserChecks();
  process.exit(0);
})();
