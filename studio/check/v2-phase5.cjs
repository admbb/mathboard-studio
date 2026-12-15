const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const esbuild = require('esbuild');
const { chromium } = require('./base.cjs');
const { createSyncServer } = require('../../services/sync-server/server.cjs');
const { createOrcaBridge } = require('../../orca/bridge.cjs');
const { createOrcaProxy } = require('../orca-proxy.cjs');
const { createSyncProxy } = require('../sync-proxy.cjs');
const LATEX = '\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}';
const EDITED = 'x^2 + y^2 = r^2';
const SYNC_TOKEN = 'phase5-test-token';

function makeMockCliRunner() {
  const sessions = new Map();
  let reqCounter = 1;
  return {
    sessions,
    runner: async (_bin, args) => {
      const cmd = args[0];
      const sub = args[1];
      if (cmd === "--version") {
        return { ok: true, exitCode: 0, stdout: "1.4.310\n", stderr: "" };
      }
      if (cmd === "status") {
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: {
              app: { running: true },
              runtime: { state: "ready", reachable: true, capabilities: ["agent.launch.v2"] },
            },
          }),
          stderr: "",
        };
      }
      if (cmd === "environment" && sub === "list") {
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: { environments: [{ id: "env-1", name: "ubuntu", lastUsedAt: 1000 }] },
          }),
          stderr: "",
        };
      }
      if (cmd === "account" && sub === "list") {
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: {
              codex: { systemDefault: { hasAuth: true, email: "secret-teacher@example.com" } },
              rateLimits: { codex: { status: "ok" } },
            },
          }),
          stderr: "",
        };
      }
      if (cmd === "agent" && sub === "--help") {
        return {
          ok: true,
          exitCode: 0,
          stdout: "Commands:\n  launch\n  installed\n  models\n  list\n  show\n  read\n  send\n  wait\n",
          stderr: "",
        };
      }
      if (cmd === "agent" && sub === "installed") {
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: {
              agents: [
                { id: "codex", name: "Codex", default: true },
                { id: "claude", name: "Claude Code", default: false },
                { id: "antigravity", name: "Antigravity", default: false },
              ],
            },
          }),
          stderr: "",
        };
      }
      if (cmd === "agent" && sub === "models") {
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: {
              agent: "codex",
              models: [
                {
                  id: "gpt-6-luna",
                  label: "GPT-6 Luna",
                  isDefault: true,
                  efforts: [{ value: "medium", label: "Medium" }],
                },
              ],
            },
          }),
          stderr: "",
        };
      }
      if (cmd === "agent" && sub === "launch") {
        const agentIdx = args.indexOf("--agent");
        const promptIdx = args.indexOf("--prompt");
        const agentId = agentIdx >= 0 ? args[agentIdx + 1] : "codex";
        const promptText = promptIdx >= 0 ? args[promptIdx + 1] : "";
        const sid = "11111111-2222-3333-4444-" + String(reqCounter++).padStart(12, "0");
        const actionReply = "已生成公式预览。\n```excalidraw-actions\n" + JSON.stringify({ summary: "公式", operations: [{ tool: "insert_formula", args: { latex: LATEX, label: "求根公式" } }] }) + "\n```";
        sessions.set(sid, {
          orcaSessionId: sid,
          kind: "chat",
          agent: agentId,
          state: "done",
          title: promptText.slice(0, 32) || "Mock Chat",
          entries: [
            { kind: "message", role: "user", text: promptText },
            { kind: "message", role: "assistant", text: actionReply },
          ],
        });
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: {
              launch: {
                outcome: {
                  kind: "structured",
                  handle: "orca_session_id:" + sid,
                },
              },
            },
          }),
          stderr: "",
        };
      }
      if (cmd === "agent" && sub === "send") {
        const idIdx = args.indexOf("--id");
        const txtIdx = args.indexOf("--text");
        const sid = String(args[idIdx + 1] || "").replace(/^orca_session_id:/, "");
        const txt = txtIdx >= 0 ? args[txtIdx + 1] : "";
        const rec = sessions.get(sid);
        if (!rec) {
          return {
            ok: false,
            exitCode: 1,
            stdout: JSON.stringify({ ok: false, error: { message: "Session not found" } }),
            stderr: "",
          };
        }
        rec.entries.push({ kind: "message", role: "user", text: txt });
        rec.entries.push({
          kind: "message",
          role: "assistant",
          text:
            "收到追问，建议补充判别式说明：\n```excalidraw-actions\n" +
            JSON.stringify({
              summary: "补充判别式公式",
              operations: [{ tool: "insert_formula", args: { latex: "\\Delta = b^2 - 4ac \\ge 0" } }],
            }) +
            "\n```",
        });
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: { requestId: "req_" + reqCounter++ },
          }),
          stderr: "",
        };
      }
      if (cmd === "agent" && sub === "wait") {
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({ ok: true, result: { outcome: "done" } }),
          stderr: "",
        };
      }
      if (cmd === "agent" && sub === "read") {
        const idIdx = args.indexOf("--id");
        const sid = String(args[idIdx + 1] || "").replace(/^orca_session_id:/, "");
        const rec = sessions.get(sid);
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: {
              orcaSessionId: sid,
              kind: "chat",
              agent: rec?.agent || "codex",
              entries: rec?.entries || [],
              state: rec?.state || "done",
            },
          }),
          stderr: "",
        };
      }
      if (cmd === "agent" && sub === "show") {
        return { ok: true, exitCode: 0, stdout: JSON.stringify({ ok: true, result: { state: "done" } }), stderr: "" };
      }
      if (cmd === "agent" && sub === "list") {
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: {
              agents: [...sessions.values()].map((s) => ({
                orcaSessionId: s.orcaSessionId,
                kind: "chat",
                agent: s.agent,
                state: s.state,
                title: s.title,
                lastAssistantMessage: s.entries.at(-1)?.text || "",
                updatedAt: Date.now(),
              })),
            },
          }),
          stderr: "",
        };
      }
      return { ok: true, exitCode: 0, stdout: JSON.stringify({ ok: true, result: {} }), stderr: "" };
    },
  };
}

async function listen(server) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return `http://127.0.0.1:${server.address().port}`;
}
async function closeServer(server) {
  if (!server?.listening) return;
  server.closeAllConnections?.();
  await new Promise((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
}
function loadModules(tmpRoot) {
  const files = ['core/db.ts', 'core/history.ts', 'features/sync/engine.ts', 'features/backup/zip.ts', 'features/math/excalidrawExport.ts'];
  const contents = files.map(f => `export * from ${JSON.stringify(path.resolve(f))};`).join('\n');
  const outfile = path.join(tmpRoot, 'phase5-bundle.cjs');
  esbuild.buildSync({ stdin: { contents, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', outfile });
  return require(outfile);
}
async function json(url, opts = {}) {
  const response = await fetch(url, opts);
  const body = await response.json();
  assert.ok(response.ok, `${response.status} ${url}: ${JSON.stringify(body)}`);
  return body;
}
async function readIdb(page, store) {
  return page.evaluate(name => new Promise((resolve, reject) => {
    const open = indexedDB.open('mathboard-v2');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(name, 'readonly');
      const req = tx.objectStore(name).getAll();
      req.onsuccess = () => { resolve(req.result); db.close(); };
      req.onerror = () => { reject(req.error); db.close(); };
    };
  }), store);
}
async function waitForIdb(page, store, predicate, description) {
  const deadline = Date.now() + 15000;
  do {
    const rows = await readIdb(page, store);
    if (predicate(rows)) return rows;
    await page.waitForTimeout(150);
  } while (Date.now() < deadline);
  throw new Error(`IndexedDB did not contain ${description}`);
}
async function testA4(browser, baseUrl) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, locale: 'zh-CN', serviceWorkers: 'block' });
  const errors = [];
  const syncPosts = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', req => { if (req.method() === 'POST' && new URL(req.url()).pathname.startsWith('/api/sync/')) syncPosts.push(req.url()); });
  page.setDefaultTimeout(15000);
  try {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.locator('.page').waitFor();
    assert.equal(await page.locator('input[type=file]').count(), 1);
    const startup = JSON.parse(await page.evaluate(() => localStorage.getItem('mb_v2_sync_config')) || '{}');
    assert.notEqual(startup.enabled, true, 'sync must be disabled by default');
    assert.deepEqual(syncPosts, [], 'page load must not initiate a sync POST');
    await page.getByRole('button', { name: 'Orca AI', exact: true }).click();
    const dock = page.locator('aside[aria-label="Orca AI 工作台"]');
    await dock.locator('select[aria-label="Orca Agent"]').waitFor();
    const before = await page.locator('.stage .sheet image').count();
    await dock.getByLabel('向 Orca Agent 发送教学指令').fill('请插入一元二次方程求根公式');
    await dock.getByRole('button', { name: '发送任务' }).click();
    await dock.getByRole('tab', { name: /^待确认/ }).click();
    await dock.getByText('公式', { exact: false }).first().waitFor();
    await dock.getByRole('button', { name: '确认应用' }).first().click();
    await page.waitForFunction(n => document.querySelectorAll('.stage .sheet image').length === n + 1, before);
    const image = page.locator('.stage .sheet image').last();
    const href = await image.getAttribute('href') || await image.getAttribute('xlink:href');
    assert.match(href || '', /^data:image\/svg\+xml/i, 'formula should render as SVG');
    const initial = await waitForIdb(page, 'pages', rows => rows.some(p => p.items?.some(i => i.customData?.mathObjectV2?.latex === LATEX)), 'AI MathObjectV2');
    const revs = await waitForIdb(page, 'revisions', rows => rows.some(r => r.trigger === 'pre-ai') && rows.some(r => r.trigger === 'post-ai'), 'pre-ai and post-ai revisions');
    assert.ok((revs.find(r => r.trigger === 'post-ai').snapshot.elements || []).some(i => i.customData?.mathObjectV2?.latex === LATEX));
    const pageRec = initial.find(p => p.items?.some(i => i.customData?.mathObjectV2?.latex === LATEX));
    const original = pageRec.items.find(i => i.customData?.mathObjectV2?.latex === LATEX);
    const box = await image.boundingBox();
    assert.ok(box);
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    const modal = page.locator('.a4-formula-modal');
    await modal.locator('math-field').waitFor();
    await modal.getByLabel('公式 LaTeX').fill(EDITED);
    await modal.getByRole('button', { name: '更新公式', exact: true }).click();
    await modal.waitFor({ state: 'detached' });
    const updatedPages = await waitForIdb(page, 'pages', rows => rows.some(p => p.items?.some(i => i.customData?.mathObjectV2?.latex === EDITED)), 'edited MathObjectV2');
    const updatedPage = updatedPages.find(p => p.items?.some(i => i.customData?.mathObjectV2?.latex === EDITED));
    const updated = updatedPage.items.find(i => i.customData?.mathObjectV2?.latex === EDITED);
    assert.equal(updated.customData.mathObjectV2.id, original.customData.mathObjectV2.id);
    assert.ok(updated.customData.mathObjectV2.revision > original.customData.mathObjectV2.revision);

    await page.getByRole('button', { name: '书写设置', exact: true }).click();
    await page.getByRole('button', { name: '高级设置（公式 / AI / 同步）', exact: true }).click();
    const settings = page.locator('.mb-v2-hub-modal').filter({ has: page.getByRole('tab', { name: '数学公式', exact: true }) });
    await settings.waitFor();
    assert.equal(await page.locator('input[type=file]').count(), 1);
    const cases = [['数学公式', '启用 MathLive V2', 'mathliveV2'], ['Orca 与 AI', '启用 Orca V2', 'orcaV2'], ['存储与同步', '启用离线同步 V2', 'offlineSyncV2']];
    for (const [tab, label, key] of cases) {
      await settings.getByRole('tab', { name: tab, exact: true }).click();
      const check = settings.getByLabel(label, { exact: true });
      const was = await check.isChecked();
      await check.setChecked(!was);
      assert.equal(await page.evaluate(k => JSON.parse(localStorage.getItem('mb_v2_flags'))[k], key), !was);
      await check.setChecked(was);
      assert.equal(await page.evaluate(k => JSON.parse(localStorage.getItem('mb_v2_flags'))[k], key), was);
    }
    const enabled = settings.getByLabel('启用多设备同步', { exact: true });
    assert.equal(await enabled.isChecked(), false);
    await settings.getByRole('button', { name: '关闭', exact: true }).click();
    await settings.waitFor({ state: 'detached' });
    assert.equal(await page.locator('input[type=file]').count(), 1);
    assert.notEqual((JSON.parse(await page.evaluate(() => localStorage.getItem('mb_v2_sync_config')) || '{}')).enabled, true);

    await page.locator('.mb-v2-status').click();
    const hub = page.locator('.mb-v2-hub-modal');
    await hub.getByText(/AI 修改前/).first().waitFor();
    await hub.getByText(/AI 修改后/).first().waitFor();
    await hub.getByRole('tab', { name: /离线存储与 .mathpack/ }).click();
    await hub.getByRole('button', { name: '导出 .mathpack 备份包' }).waitFor();
    await hub.getByRole('button', { name: '关闭', exact: true }).click();
    assert.deepEqual(syncPosts, [], 'disabled sync must not initiate a sync POST');
    assert.deepEqual(errors, [], `A4 page errors: ${errors.join('; ')}`);
    console.log('Phase 5 A4 AI, MathLive, revisions and settings PASS');
    return { page: updatedPage, element: updated };
  } finally { await page.close(); }
}
async function testNode(mod, baseUrl, sample) {
  const originalStorage = global.localStorage;
  const store = new Map();
  global.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  try {
    const dbA = mod.createMemoryDbAdapter();
    const dbB = mod.createMemoryDbAdapter();
    const element = sample.element;
    const page = sample.page;
    const doc = { id: page.documentId, title: 'Phase 5 联调笔记', active: page.id, pages: [{ ...page, items: [element] }] };
    await dbA.put('pages', doc.pages[0]);
    await mod.createRevision(dbA, { documentId: doc.id, trigger: 'manual', snapshot: doc });
    const pack = await mod.exportMathPackZip({ db: dbA, doc });
    assert.equal(Buffer.from(pack.bytes).subarray(0, 2).toString(), 'PK');
    const entries = await mod.parseZipBytes(pack.bytes);
    assert.ok(entries.has('manifest.json') && entries.has('notebook.json'));
    const restored = await mod.importMathPackZip({ db: mod.createMemoryDbAdapter(), zipBytes: pack.bytes });
    assert.equal(restored.notebook.pages[0].items[0].customData.mathObjectV2.latex, EDITED);
    const excal = mod.exportOfficialExcalidraw({ title: doc.title, elements: [element] });
    assert.equal(excal.scene.type, 'excalidraw');
    assert.equal(excal.scene.version, 2);
    assert.equal(excal.report.formulaCount, 1);
    assert.equal(mod.importOfficialExcalidraw(excal.json).elements[0].customData.mathObjectV2.latex, EDITED);
    console.log('Phase 5 .mathpack ZIP and .excalidraw v2 round-trip PASS');

    const operation = { schemaVersion: 2, operationId: 'phase5-ai-edited-formula', documentId: doc.id, pageId: page.id, baseRevision: 0, action: 'insert_formula', source: 'user', createdAt: Date.now(), payload: { title: doc.title, element } };
    mod.setSyncConfig({ enabled: true, endpointUrl: baseUrl + '/api/sync', deviceId: 'phase5-device-A', deviceName: 'A', autoPush: false });
    await mod.enqueueOutboxOperation(dbA, operation);
    const opts = { endpointUrl: baseUrl + '/api/sync', authToken: SYNC_TOKEN, force: true };
    const resultA = await mod.runSyncCycle(dbA, opts);
    assert.equal(resultA.pushed, 1);
    assert.equal((await dbA.getAll('outbox'))[0].status, 'acknowledged');
    const headers = { Authorization: `Bearer ${SYNC_TOKEN}`, 'Content-Type': 'application/json' };
    const duplicate = await json(baseUrl + '/api/sync/push', { method: 'POST', headers, body: JSON.stringify({ deviceId: 'phase5-device-A', operations: [operation] }) });
    assert.equal(duplicate.results[0].idempotentHit, true);
    assert.equal(duplicate.serverSeq, resultA.serverSeq);
    const pulled = await json(baseUrl + '/api/sync/pull?sinceSeq=0&deviceId=phase5-device-B', { headers });
    assert.equal(pulled.operations.length, 1);
    assert.equal(pulled.operations[0].operationId, operation.operationId);
    mod.setSyncConfig({ deviceId: 'phase5-device-B', deviceName: 'B' });
    const resultB = await mod.runSyncCycle(dbB, opts);
    assert.equal(resultB.pulledOps, 1);
    assert.equal((await mod.runSyncCycle(dbB, opts)).pulledOps, 0);
    const pages = await dbB.getAll('pages');
    assert.ok(pages.some(p => p.items?.some(i => i.customData?.mathObjectV2?.latex === EDITED)), 'device B must actually restore the pulled formula in its local database');
    console.log('Phase 5 device A push / B pull and restore PASS');
  } finally { if (originalStorage === undefined) delete global.localStorage; else global.localStorage = originalStorage; }
}
async function testInfinite(browser, baseUrl) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(15000);
  try {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.locator('.mb-head').waitFor();
    await page.locator('#excalimath button[aria-label="设置"]').first().click();
    const root = page.locator('#excalimath');
    for (const label of ['浅色', '深色', '系统']) {
      const button = root.getByRole('button', { name: label, exact: true });
      assert.ok(await button.isVisible());
      assert.ok(await button.isEnabled());
      await button.click();
    }
    const settings = root.locator('.mb-settings');
    for (const tab of ['数学公式', 'Orca 与 AI', '存储与同步']) {
      const button = settings.getByRole('tab', { name: tab, exact: true });
      await button.click();
      assert.equal(await button.getAttribute('aria-selected'), 'true');
      await settings.getByRole('tabpanel').waitFor();
    }
    assert.deepEqual(errors, [], `Infinite canvas page errors: ${errors.join('; ')}`);
    console.log('Phase 5 infinite canvas appearance and settings PASS');
  } finally { await page.close(); }
}
function makePreviewServer() {
  const roots = [path.resolve('studio/preview'), path.resolve('../usr/share/nginx/html')];
  const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', svg: 'image/svg+xml', json: 'application/json', png: 'image/png' };
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let rel;
    try { rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'; } catch { res.writeHead(400).end(); return; }
    for (const root of roots) {
      const file = path.resolve(root, rel);
      if (!file.startsWith(root + path.sep)) continue;
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        res.setHeader('Content-Type', types[path.extname(file).slice(1)] || 'application/octet-stream');
        fs.createReadStream(file).pipe(res); return;
      }
    }
    res.writeHead(404).end();
  });
}
(async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-v2-phase5-'));
  let sync, bridge, a4, preview, browser;
  const failures = [];
  try {
    sync = createSyncServer({ dataDir: path.join(tmpRoot, 'sync'), authToken: SYNC_TOKEN });
    const syncUrl = await listen(sync);
    bridge = createOrcaBridge({ host: '127.0.0.1', httpPort: 0, httpsPort: 0, dataDir: path.join(tmpRoot, 'bridge'), cliRunner: makeMockCliRunner().runner });
    await bridge.start();
    // A4 currently captures its Sync proxy at module load rather than accepting an option.
    // Substitute only this isolated require; no project file or production server is modified.
    const proxyPath = require.resolve('../sync-proxy.cjs');
    const proxyModule = require.cache[proxyPath];
    const savedProxy = proxyModule.exports;
    let createA4Server;
    try {
      proxyModule.exports = createSyncProxy({ port: sync.address().port });
      delete require.cache[require.resolve('../../a4/server.cjs')];
      createA4Server = require('../../a4/server.cjs');
    } finally { proxyModule.exports = savedProxy; }
    a4 = createA4Server({ roomsDir: path.join(tmpRoot, 'rooms'), distDir: path.resolve('a4/dist'), orcaProxy: createOrcaProxy({ port: bridge.ports.httpPort }) });
    const a4Url = await listen(a4);
    assert.equal((await json(a4Url + '/api/sync/health')).ok, true, 'A4 Sync proxy must reach the temporary server');
    preview = makePreviewServer();
    const previewUrl = await listen(preview);
    browser = await chromium.launch({ channel: 'chrome' });
    let sample;
    try { sample = await testA4(browser, a4Url); } catch (e) { failures.push(['A4', e]); }
    try { await testInfinite(browser, previewUrl); } catch (e) { failures.push(['infinite', e]); }
    if (sample) {
      try { await testNode(loadModules(tmpRoot), syncUrl, sample); } catch (e) { failures.push(['sync/round-trip', e]); }
    } else failures.push(['sync/round-trip', new Error('A4 formula sample unavailable; dependent round-trip was not run')]);
  } catch (e) { failures.push(['setup', e]); }
  finally {
    await browser?.close().catch(e => failures.push(['browser cleanup', e]));
    for (const server of [preview, a4, sync]) {
      try { await closeServer(server); } catch (e) { failures.push(['server cleanup', e]); }
    }
    try { await bridge?.stop(); } catch (e) { failures.push(['bridge cleanup', e]); }
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) { failures.push(['temporary files cleanup', e]); }
  }
  for (const [section, error] of failures) console.error(`Phase 5 ${section} FAIL:`, error);
  if (failures.length) process.exit(1);
  console.log('Phase 5 E2E PASS');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
