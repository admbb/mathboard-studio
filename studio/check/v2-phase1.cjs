const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const esbuild = require("esbuild");
const { page: openBoard, pw } = require("./view.cjs");

function loadCoreBundle() {
  const entry = `
    export * from ${JSON.stringify(path.resolve("core/flags.ts"))};
    export * from ${JSON.stringify(path.resolve("core/schemas.ts"))};
    export * from ${JSON.stringify(path.resolve("core/db.ts"))};
    export * from ${JSON.stringify(path.resolve("core/migrate.ts"))};
    export * from ${JSON.stringify(path.resolve("core/canvas-sdk.ts"))};
    export * from ${JSON.stringify(path.resolve("core/history.ts"))};
  `;
  const tmpFile = path.join(os.tmpdir(), "mb-v2-core-test.cjs");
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

async function runUnitTests(core) {
  // 1. Flags & IDs
  const flags = core.getFlags();
  assert.equal(flags.mathliveV2, true);
  assert.equal(flags.orcaV2, true);
  assert.equal(flags.offlineSyncV2, true);
  assert.equal(flags.syncAutoPush, false);
  const id1 = core.genId("op");
  const id2 = core.genId("op");
  assert.notEqual(id1, id2);
  assert.ok(id1.startsWith("op_"));

  // 2. Runtime Schema Validation
  const goodMath = core.validateMathObjectV2({
    id: "m1",
    schemaVersion: 2,
    type: "math-formula",
    latex: "\\dfrac{1}{2}",
    renderMode: "display",
    renderEngine: "mathjax",
    revision: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  assert.equal(goodMath.ok, true);

  const badMath = core.validateMathObjectV2({
    schemaVersion: 1,
    latex: "",
  });
  assert.equal(badMath.ok, false);
  assert.ok(badMath.errors.length >= 2);

  const badOp = core.validateCanvasOperation({
    schemaVersion: 2,
    operationId: "x",
    action: "evil_action",
  });
  assert.equal(badOp.ok, false);

  // 3. Non-destructive idb-keyval -> V2 migration + pre-migration backup
  const db = core.createMemoryDbAdapter();
  const legacyKv = new Map([
    [
      "catalog",
      [
        {
          id: "book_1",
          title: "高一数学笔记",
          count: 1,
          updated: 1700000000000,
        },
      ],
    ],
    [
      "book:book_1",
      { id: "book_1", title: "高一数学笔记", ids: ["p_1"], active: "p_1" },
    ],
    [
      "page:book_1:p_1",
      {
        id: "p_1",
        paper: "方格",
        source: "abcd".repeat(16),
        n: 1,
        items: [
          {
            id: "eq_1",
            type: "image",
            version: 2,
            customData: {
              excalimath_type: "equation",
              excalimath_latex: "a^2+b^2=c^2",
            },
          },
        ],
      },
    ],
    ["source:" + "abcd".repeat(16), new Uint8Array([37, 80, 68, 70]).buffer],
  ]);
  const legacyReader = {
    get: async (k) => legacyKv.get(k),
  };

  const mig1 = await core.migrateLegacyIdbKeyval(db, legacyReader);
  assert.equal(mig1.skipped, false);
  assert.equal(mig1.migratedNotebooks, 1);
  assert.equal(mig1.migratedPages, 1);
  assert.equal(mig1.indexedFormulas, 1);
  assert.equal(mig1.indexedAssets, 1);
  assert.ok(mig1.backupRevisionId);

  // Verify pre-migration backup revision exists & legacy keys untouched
  const backupRev = await db.get("revisions", mig1.backupRevisionId);
  assert.equal(backupRev.trigger, "pre-migration");
  assert.equal(backupRev.snapshot.books.length, 1);
  assert.equal(legacyKv.has("book:book_1"), true);
  assert.equal(legacyKv.has("page:book_1:p_1"), true);

  // Re-running migration is idempotent
  const mig2 = await core.migrateLegacyIdbKeyval(db, legacyReader);
  assert.equal(mig2.skipped, true);
  assert.equal(mig2.reason, "already_migrated");

  // 4. CanvasActionSDK: insert, idempotency, lock check, human edit conflict, rollback
  const sdk = new core.CanvasActionSDK(db);
  let state = {
    revision: 1,
    pages: [
      {
        id: "p_1",
        items: [
          { id: "el_human", type: "text", text: "旧文字", version: 1 },
          {
            id: "el_locked",
            type: "rectangle",
            locked: true,
            version: 1,
          },
        ],
      },
    ],
  };
  const adapter = {
    documentId: "book_1",
    pageId: "p_1",
    getRevision: () => state.revision,
    getElements: (pid = "p_1") =>
      state.pages.find((p) => p.id === pid)?.items || [],
    setElements: (next, opts) => {
      const pid = opts?.pageId || "p_1";
      state = {
        ...state,
        revision: state.revision + 1,
        pages: state.pages.map((p) =>
          p.id === pid ? { ...p, items: next } : p,
        ),
      };
    },
    getSnapshot: () => state,
    setSnapshot: (s) => {
      state = s;
    },
  };

  const opInsert = {
    schemaVersion: 2,
    operationId: "op_insert_1",
    documentId: "book_1",
    pageId: "p_1",
    baseRevision: 1,
    action: "insert_formula",
    source: "ai",
    createdAt: Date.now(),
    payload: {
      element: {
        id: "eq_ai_1",
        type: "image",
        customData: { excalimath_latex: "E=mc^2" },
      },
    },
  };
  const r1 = await sdk.execute(opInsert, adapter, { enqueueOutbox: true });
  assert.equal(r1.ok, true);
  assert.equal(r1.applied, true);
  assert.equal(state.pages[0].items.length, 3);
  assert.equal((await db.getAll("outbox")).length, 1);

  // Duplicate operationId must NOT duplicate elements
  const r1Dup = await sdk.execute(opInsert, adapter);
  assert.equal(r1Dup.ok, true);
  assert.equal(r1Dup.idempotentHit, true);
  assert.equal(r1Dup.applied, false);
  assert.equal(state.pages[0].items.length, 3);

  // Locked element check
  const rLock = await sdk.execute(
    {
      schemaVersion: 2,
      operationId: "op_lock_1",
      documentId: "book_1",
      pageId: "p_1",
      baseRevision: state.revision,
      action: "update_elements",
      source: "ai",
      createdAt: Date.now(),
      payload: { targetId: "el_locked", patch: { x: 99 } },
    },
    adapter,
  );
  assert.equal(rLock.ok, false);
  assert.equal(rLock.code, "ELEMENT_LOCKED");

  // Simulate human editing el_human to version 2 while AI expects version 1
  state.pages[0].items[0] = {
    ...state.pages[0].items[0],
    text: "老师现场修改",
    version: 2,
  };
  const rConflict = await sdk.execute(
    {
      schemaVersion: 2,
      operationId: "op_conflict_1",
      documentId: "book_1",
      pageId: "p_1",
      baseRevision: state.revision,
      expectedElementVersions: { el_human: 1 },
      action: "update_elements",
      source: "ai",
      createdAt: Date.now(),
      payload: { targetId: "el_human", patch: { text: "AI 覆盖" } },
    },
    adapter,
  );
  assert.equal(rConflict.ok, false);
  assert.equal(rConflict.code, "CONFLICT_HUMAN_EDIT");
  assert.equal(state.pages[0].items[0].text, "老师现场修改");
  assert.equal((await db.getAll("conflicts")).length, 1);

  // Atomic batch rollback on bad second sub-step
  const beforeRollback = JSON.stringify(state);
  const rBadBatch = await sdk.execute(
    {
      schemaVersion: 2,
      operationId: "op_bad_batch",
      documentId: "book_1",
      pageId: "p_1",
      baseRevision: state.revision,
      action: "batch",
      source: "ai",
      createdAt: Date.now(),
      payload: {
        steps: [
          {
            action: "insert_elements",
            payload: { elements: [{ id: "temp_1", type: "rectangle" }] },
          },
          {
            action: "delete_page",
            payload: {}, // throws
          },
        ],
      },
    },
    adapter,
  );
  assert.equal(rBadBatch.ok, false);
  assert.equal(rBadBatch.code, "EXECUTION_FAILED");
  assert.equal(JSON.stringify(state), beforeRollback);

  // Undo last AI op
  await r1.undo();
  assert.equal(state.pages[0].items.length, 2);

  // 5. History revisions, diff, restore & trash
  const revA = await core.createRevision(db, {
    documentId: "hist_doc",
    trigger: "manual",
    title: "第一版",
    snapshot: {
      id: "hist_doc",
      title: "几何课",
      active: "p1",
      pages: [{ id: "p1", paper: "空白", items: [{ id: "s1", type: "freedraw" }] }],
    },
  });
  const revB = await core.createRevision(db, {
    documentId: "hist_doc",
    trigger: "autosave",
    title: "第二版",
    snapshot: {
      id: "hist_doc",
      title: "几何课",
      active: "p1",
      pages: [
        {
          id: "p1",
          paper: "空白",
          items: [
            { id: "s1", type: "freedraw" },
            { id: "s2", type: "text", text: "新增定理" },
          ],
        },
      ],
    },
  });
  const diff = core.diffRevisions(revA, revB);
  assert.equal(diff.elementsAdded, 1);

  const restored = await core.restoreRevision(db, {
    revisionId: revA.id,
    currentSnapshot: revB.snapshot,
    scope: "notebook",
  });
  assert.equal(restored.restoredSnapshot.pages[0].items.length, 1);
  assert.ok(restored.backupRevision);
  assert.equal(restored.backupRevision.trigger, "pre-restore");
  const allRevs = await core.listRevisions(db, "hist_doc");
  assert.equal(allRevs.length, 4);

  const copyRes = await core.saveRevisionAsNewNotebook(
    db,
    revB.id,
    "另存测试本",
  );
  assert.equal(copyRes.notebook.title, "另存测试本");
  assert.notEqual(copyRes.notebook.id, "hist_doc");

  const tr = await core.moveToTrash(db, {
    kind: "notebook",
    documentId: copyRes.notebook.id,
    title: "另存测试本",
    payload: copyRes.snapshot,
  });
  assert.equal((await core.listTrash(db)).length, 1);
  await core.restoreFromTrash(db, tr.id);
  assert.equal((await core.listTrash(db)).length, 0);
  const tr2 = await core.moveToTrash(db, {
    kind: "notebook",
    documentId: copyRes.notebook.id,
    title: "过期条目",
    payload: copyRes.snapshot,
  });
  tr2.expiresAt = Date.now() - 1000;
  await db.put("trash", tr2);
  assert.equal(await core.pruneExpiredTrash(db), 1);

  console.log("Phase 1 unit tests PASS");
}

async function runBrowserChecks() {
  const b = await pw.chromium.launch({ channel: "chrome" });
  const errors = [];
  try {
    // Infinite Canvas StatusPill + IndexedDB mirror
    const p = await openBoard(b, 1440, 900);
    p.on("pageerror", (e) => errors.push("board:" + e.message));
    const pill = p.locator(".mb-v2-status");
    await pill.waitFor();
    await pill.click();
    await p.waitForFunction(() => {
      const el = document.querySelector(".mb-v2-status");
      return el && /检查点|已保存到本地/.test(el.getAttribute("title") || "");
    });
    const dbCheck = await p.evaluate(
      () =>
        new Promise((resolve) => {
          const req = indexedDB.open("mathboard-v2", 1);
          req.onsuccess = () => {
            const db = req.result;
            const stores = [...db.objectStoreNames];
            db.close();
            resolve(stores);
          };
          req.onerror = () => resolve([]);
        }),
    );
    assert.ok(dbCheck.includes("notebooks"));
    assert.ok(dbCheck.includes("revisions"));
    assert.ok(dbCheck.includes("trash"));
    await p.close();

    // A4 StatusPill + migration + 390px zero horizontal overflow
    const a4Url = process.env.A4_URL || "http://192.168.100.82:5080/";
    const a4 = await b.newPage({
      viewport: { width: 1280, height: 800 },
      locale: "zh-CN",
    });
    a4.on("pageerror", (e) => errors.push("a4:" + e.message));
    await a4.goto(a4Url, { waitUntil: "domcontentloaded" });
    await a4.locator(".page").waitFor();
    await a4.locator(".mb-v2-status").waitFor();
    await a4.locator(".mb-v2-status").click();
    await a4.waitForFunction(() => {
      const el = document.querySelector(".mb-v2-status");
      return /检查点/.test(el?.getAttribute("title") || "");
    });
    for (const [w, h] of [
      [820, 1180],
      [390, 844],
    ]) {
      await a4.setViewportSize({ width: w, height: h });
      await a4.waitForTimeout(300);
      const overflow = await a4.evaluate(
        () => document.body.scrollWidth > innerWidth + 1,
      );
      assert.equal(overflow, false, `A4 overflow at ${w}x${h}`);
    }
    await a4.close();
    assert.deepEqual(errors, []);
    console.log("Phase 1 browser smoke PASS");
  } finally {
    await b.close();
  }
}

(async () => {
  const core = loadCoreBundle();
  await runUnitTests(core);
  await runBrowserChecks();
})();
