const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const pw = require("./base.cjs");
const createA4Server = require("../../a4/server.cjs");
const { createOrcaProxy } = require("../orca-proxy.cjs");
const { createOrcaBridge } = require("../../orca/bridge.cjs");
const { createTaskManager, TASK_STATES } = require("../../orca/tasks.cjs");
const { BUILTIN_MATH_AGENTS } = require("../../orca/registry.cjs");

async function requestJson(urlStr, opts = {}) {
  const res = await fetch(urlStr, {
    method: opts.method || "GET",
    headers: opts.headers || {},
    body: opts.body,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, text, json };
}

function makeMockCliRunner() {
  const sessions = new Map();
  let reqCounter = 1;
  return {
    runner: async (_bin, args) => {
      const cmd = args[0];
      const sub = args[1];
      if (cmd === "--version") return { ok: true, exitCode: 0, stdout: "1.4.310\n", stderr: "" };
      if (cmd === "status") {
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: { app: { running: true }, runtime: { state: "ready", reachable: true } },
          }),
          stderr: "",
        };
      }
      if (cmd === "environment" && sub === "list") {
        return { ok: true, exitCode: 0, stdout: JSON.stringify({ ok: true, result: [] }), stderr: "" };
      }
      if (cmd === "agent" && sub === "list") {
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: [
              { id: "codex", name: "Codex", installed: true, authReady: true, isDefault: true, agentType: "structured_chat" },
              { id: "claude-code", name: "Claude Code", installed: true, authReady: true, agentType: "terminal_cli" },
            ],
          }),
          stderr: "",
        };
      }
      if (cmd === "agent" && sub === "models") {
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({ ok: true, result: [{ id: "gpt-5.4", label: "GPT-5.4", isDefault: true }] }),
          stderr: "",
        };
      }
      if (cmd === "session" && sub === "launch") {
        const sid = "sess:mock:" + reqCounter++;
        const prompt = args[args.indexOf("--prompt") + 1] || "";
        const ops = [
          {
            operationId: "aiop_" + reqCounter,
            tool: "insert_formula",
            args: { latex: "E = mc^2", label: "质能方程" },
          },
        ];
        sessions.set(sid, {
          id: sid,
          agentId: "codex",
          state: "done",
          messages: [
            { id: "u1", role: "user", text: prompt },
            {
              id: "a1",
              role: "assistant",
              text: "已生成公式预览。\n```excalidraw-actions\n" + JSON.stringify({ summary: "公式", operations: ops }) + "\n```",
            },
          ],
        });
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({ ok: true, result: { sessionId: sid, status: "done" } }),
          stderr: "",
        };
      }
      if (cmd === "session" && sub === "send") {
        const sid = args[args.indexOf("--session-id") + 1];
        const s = sessions.get(sid);
        if (s) s.messages.push({ id: "a_" + Date.now(), role: "assistant", text: "收到追问。" });
        return { ok: true, exitCode: 0, stdout: JSON.stringify({ ok: true, result: { status: "done" } }), stderr: "" };
      }
      if (cmd === "session" && sub === "get") {
        const sid = args[args.indexOf("--session-id") + 1];
        const s = sessions.get(sid) || { id: sid, state: "done", messages: [] };
        return { ok: true, exitCode: 0, stdout: JSON.stringify({ ok: true, result: s }), stderr: "" };
      }
      if (cmd === "session" && sub === "status") {
        return { ok: true, exitCode: 0, stdout: JSON.stringify({ ok: true, result: { status: "done" } }), stderr: "" };
      }
      if (cmd === "session" && sub === "list") {
        return { ok: true, exitCode: 0, stdout: JSON.stringify({ ok: true, result: [...sessions.values()] }), stderr: "" };
      }
      return { ok: true, exitCode: 0, stdout: "{}", stderr: "" };
    },
  };
}

async function testStdioMcpServer(bridgeUrl, token, dataDir) {
  const child = spawn(process.execPath, [path.resolve("orca/mcp-server.cjs")], {
    env: {
      ...process.env,
      ORCA_BRIDGE_URL: bridgeUrl,
      ORCA_BRIDGE_TOKEN: token,
      ORCA_BRIDGE_DATA_DIR: dataDir,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });

  const pending = new Map();
  let buf = "";
  child.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id != null && pending.has(msg.id)) {
          pending.get(msg.id)(msg);
          pending.delete(msg.id);
        }
      } catch {}
    }
  });

  function rpc(id, method, params = {}) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`MCP stdio timeout for ${method}`)), 5000);
      pending.set(id, (msg) => {
        clearTimeout(t);
        resolve(msg);
      });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }

  try {
    const init = await rpc(1, "initialize", {});
    assert.equal(init.result?.serverInfo?.version, "2.0.0");

    const list = await rpc(2, "tools/list", {});
    const toolNames = (list.result?.tools || []).map((t) => t.name);
    for (const expected of [
      "list_notebooks",
      "get_current_page",
      "get_selected_elements",
      "capture_canvas",
      "read_formula",
      "insert_formula",
      "insert_geometry",
      "insert_graph",
      "insert_image",
      "insert_interactive",
      "create_page",
      "propose_canvas_changes",
      "get_task_status",
      "get_canvas_context",
      "draw_geometry",
      "modify_object",
      "insert_courseware",
      "export_canvas",
    ]) {
      assert(toolNames.includes(expected), `Missing MCP tool ${expected}`);
    }
    assert.equal(toolNames.length, 18);

    const callPage = await rpc(3, "tools/call", { name: "get_current_page", arguments: {} });
    assert.equal(callPage.result?.isError, undefined);
    const callGraph = await rpc(4, "tools/call", {
      name: "insert_graph",
      arguments: { expression: "sin(x)", title: "正弦图像" },
    });
    assert(!callGraph.result?.isError);
    const callPropose = await rpc(5, "tools/call", {
      name: "propose_canvas_changes",
      arguments: {
        summary: "批量教学修改",
        operations: [{ tool: "insert_formula", args: { latex: "a^2+b^2=c^2" } }],
      },
    });
    assert(!callPropose.result?.isError);
    const callTask = await rpc(6, "tools/call", {
      name: "get_task_status",
      arguments: {},
    });
    assert(!callTask.result?.isError);
    console.log("Phase 4 MCP stdio V2 (13 tools + 5 V1 aliases) PASS");
  } finally {
    child.kill();
  }
}

(async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mb-v2-p4-"));
  const dataDir = path.join(tmpRoot, "bridge");
  const mockCli = makeMockCliRunner();
  const bridge = createOrcaBridge({
    host: "127.0.0.1",
    httpPort: 0,
    httpsPort: 0,
    dataDir,
    cliRunner: mockCli.runner,
  });
  await bridge.start();
  const baseHttp = `http://127.0.0.1:${bridge.ports.httpPort}`;

  const a4Proxy = createOrcaProxy({ port: bridge.ports.httpPort });
  const a4Server = createA4Server({
    roomsDir: path.join(tmpRoot, "rooms"),
    distDir: path.resolve("a4/dist"),
    orcaProxy: a4Proxy,
  });
  await new Promise((r) => a4Server.listen(0, "127.0.0.1", r));
  const a4Url = `http://127.0.0.1:${a4Server.address().port}/`;

  const deployRoot = path.resolve(__dirname, "../../../usr/share/nginx/html");
  const previewRoot = path.resolve(__dirname, "../preview");
  const infProxy = createOrcaProxy({ port: bridge.ports.httpPort });
  const mimeMap = {
    html: "text/html",
    js: "text/javascript",
    css: "text/css",
    woff2: "font/woff2",
    png: "image/png",
    svg: "image/svg+xml",
    json: "application/json",
  };
  const infServer = http.createServer((req, res) => {
    const f = (req.url || "/").split("?")[0].slice(1) || "index.html";
    if (f.startsWith("api/orca/")) {
      infProxy(req, res).catch(() => res.destroy());
      return;
    }
    const p1 = path.join(previewRoot, f);
    const p2 = path.join(deployRoot, f);
    const targetFile = fs.existsSync(p1) && fs.statSync(p1).isFile() ? p1 : p2;
    if (!fs.existsSync(targetFile) || !fs.statSync(targetFile).isFile()) {
      res.writeHead(404).end();
      return;
    }
    const ext = path.extname(f).slice(1);
    res.setHeader("Content-Type", mimeMap[ext] || "application/octet-stream");
    fs.createReadStream(targetFile).pipe(res);
  });
  await new Promise((r) => infServer.listen(0, "127.0.0.1", r));
  const infUrl = `http://127.0.0.1:${infServer.address().port}/`;

  let browser;
  try {
    const tokRes = await requestJson(baseHttp + "/v1/auth/local-token", {
      method: "POST",
      headers: { "X-MathBoard-Role": "teacher", "X-MathBoard-Room-Mode": "local" },
    });
    assert.equal(tokRes.status, 200);
    const token = tokRes.json.token;
    const authHdr = {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      "X-MathBoard-Role": "teacher",
    };

    // 1. Sync sample V2 context, verify stdio MCP V2
    await requestJson(baseHttp + "/v1/canvas/context", {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({
        mode: "a4",
        scope: "selection",
        documentId: "doc_v2_test",
        baseRevision: 3,
        page: { id: "p1", documentId: "doc_v2_test", title: "测试笔记" },
        selection: [{ id: "el_f1", kind: "formula", latex: "x^2+y^2=1", version: 2 }],
        formulas: [{ id: "el_f1", latex: "x^2+y^2=1", x: 100, y: 100, version: 2 }],
        texts: [],
        inkCount: 0,
      }),
    });
    await testStdioMcpServer(baseHttp, token, dataDir);

    // 2. Multi-Node CRUD & real offline probe + Providers + 10 Presets + Export/Import + Artifacts
    assert.equal(BUILTIN_MATH_AGENTS.length, 10);
    const presetsRes = await requestJson(baseHttp + "/v1/math-agents", { headers: authHdr });
    assert.equal(presetsRes.json.agents.length, 10);

    await requestJson(baseHttp + "/v1/math-agents", {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({ id: "CustomCalc", name: "自定义求导助教", systemPrompt: "求导并分步展示" }),
    });
    const expRes = await requestJson(baseHttp + "/v1/registry/export", { headers: authHdr });
    assert(expRes.json.json.includes("CustomCalc"));
    await requestJson(baseHttp + "/v1/math-agents/CustomCalc", { method: "DELETE", headers: authHdr });
    const impRes = await requestJson(baseHttp + "/v1/registry/import", {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({ json: expRes.json.json }),
    });
    assert.equal(impRes.json.imported, 1);

    const upNode = await requestJson(baseHttp + "/v1/nodes", {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({ name: "离线测试机", hostUrl: "http://127.0.0.1:59997", transport: "lan" }),
    });
    assert.equal(upNode.status, 200);
    const remoteId = upNode.json.node.id;
    const probeOffline = await requestJson(baseHttp + `/v1/nodes/${remoteId}/probe`, {
      method: "POST",
      headers: authHdr,
    });
    assert.equal(probeOffline.json.node.status, "offline");
    await requestJson(baseHttp + `/v1/nodes/${remoteId}/activate`, { method: "POST", headers: authHdr });
    await requestJson(baseHttp + "/v1/nodes/local/activate", { method: "POST", headers: authHdr });
    const delLocal = await requestJson(baseHttp + "/v1/nodes/local", { method: "DELETE", headers: authHdr });
    assert.equal(delLocal.status, 400);
    await requestJson(baseHttp + `/v1/nodes/${remoteId}`, { method: "DELETE", headers: authHdr });

    const provRes = await requestJson(baseHttp + "/v1/providers", { headers: authHdr });
    assert(provRes.json.providers.some((p) => p.id === "orca"));

    for (const art of [
      { name: "note.md", type: "markdown", text: "# 导数结论\n$$f'(x)=2x$$" },
      { name: "expr.json", type: "mathjson", text: '["Add","x",1]' },
      { name: "board.excalidraw", type: "excalidraw", text: '{"type":"excalidraw","version":2,"elements":[]}' },
      { name: "tri.ggb", type: "geogebra", dataBase64: Buffer.from("PKmockggb").toString("base64") },
    ]) {
      const u = await requestJson(baseHttp + "/v1/artifacts", {
        method: "POST",
        headers: authHdr,
        body: JSON.stringify(art),
      });
      assert.equal(u.status, 201);
    }

    // 3. Task lifecycle (9 persisted states) + audit log + Token issue/revoke
    assert.equal(TASK_STATES.size, 9);
    const taskMgr = createTaskManager(dataDir);
    const createdT = taskMgr.createTask({ agentId: "codex", roleId: "MathText", prompt: "测试任务状态" });
    taskMgr.transition(createdT.taskId, "running");
    taskMgr.markUnknown(createdT.taskId, "断线测试");
    const taskMgrReload = createTaskManager(dataDir);
    assert.equal(taskMgrReload.getTask(createdT.taskId).status, "unknown");

    const issued = await requestJson(baseHttp + "/v1/tokens/issue", {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({ label: "ipad-tmp", ttlMs: 60000, scopes: ["read"] }),
    });
    assert.equal(issued.status, 201);
    const issuedOk = await requestJson(baseHttp + "/v1/tasks", {
      headers: { Authorization: "Bearer " + issued.json.token, "X-MathBoard-Role": "teacher" },
    });
    assert.equal(issuedOk.status, 200);
    await requestJson(baseHttp + "/v1/tokens/revoke", {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({ id: issued.json.record.id }),
    });
    const issuedRevoked = await requestJson(baseHttp + "/v1/tasks", {
      headers: { Authorization: "Bearer " + issued.json.token, "X-MathBoard-Role": "teacher" },
    });
    assert.equal(issuedRevoked.status, 401);

    const auditRes = await requestJson(baseHttp + "/v1/audit?limit=30", { headers: authHdr });
    assert(auditRes.json.entries.length >= 2);
    console.log("Phase 4 Bridge V2 API, Nodes, Providers, 10 Presets, Tasks & Tokens PASS");

    // 4. Playwright E2E on A4
    browser = await pw.chromium.launch({ channel: "chrome" });
    const a4 = await browser.newPage({ viewport: { width: 1366, height: 860 }, locale: "zh-CN" });
    a4.setDefaultTimeout(10000);
    const a4Errors = [];
    a4.on("pageerror", (e) => a4Errors.push("a4:" + e.message));

    await a4.goto(a4Url);
    await a4.locator(".page").waitFor();
    await a4.getByRole("button", { name: "Orca AI", exact: true }).click();
    const dock = a4.locator('aside[aria-label="Orca AI 工作台"]');
    await dock.waitFor();
    await dock.locator('select[aria-label="Orca Agent"]').waitFor();
    await a4.waitForTimeout(350);

    // Verify 5 tabs & dock position switcher
    for (const tabLabel of ["对话", "待确认", "任务", "产物", "连接/MCP"]) {
      await dock.getByRole("tab", { name: new RegExp("^" + tabLabel.replace("/", "\\/")) }).waitFor();
    }
    await dock.getByRole("button", { name: "左", exact: true }).click();
    assert.equal(await dock.getAttribute("data-orca-dock"), "left");
    await dock.getByRole("button", { name: "分屏", exact: true }).click();
    assert.equal(await dock.getAttribute("data-orca-dock"), "split");
    await dock.getByRole("button", { name: "右", exact: true }).click();
    assert.equal(await dock.getAttribute("data-orca-dock"), "right");

    // Clear stale pending batches from earlier MCP tests before clean UI test
    const curActs = await requestJson(baseHttp + "/v1/actions", { headers: authHdr });
    for (const b of (curActs.json.actions || []).filter((x) => x.status === "pending")) {
      await requestJson(baseHttp + `/v1/actions/${b.id}/decision`, {
        method: "POST",
        headers: authHdr,
        body: JSON.stringify({ decision: "rejected" }),
      });
    }

    await dock.getByRole("tab", { name: /^任务/ }).click();
    await dock.getByText("Orca 任务队列").waitFor();
    await dock.getByText("Bridge 审计日志").waitFor();

    await dock.getByRole("tab", { name: "连接/MCP" }).click();
    await dock.getByText(/Multi-Node · 多 Orca 主机/).waitFor();
    await dock.getByText(/Agent Providers/).waitFor();
    await dock.getByText(/18 工具/).waitFor();

    // Send AI prompt -> verify 任务 updates + formula insertion creates MathObjectV2 editable on double-click
    await dock.getByRole("tab", { name: "对话" }).click();
    await requestJson(baseHttp + "/v1/actions/enqueue", {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({
        summary: "V2 幂等公式",
        operations: [
          {
            operationId: "op_idemp_v2_a4",
            tool: "insert_formula",
            args: { latex: "\\int_0^1 x^2\\,dx = \\frac{1}{3}" },
          },
        ],
      }),
    });
    await dock.getByRole("tab", { name: /^待确认/ }).click();
    await dock.getByText("V2 幂等公式").waitFor();
    const baseImgCount = await a4.locator(".stage .sheet image").count();
    await dock.getByRole("button", { name: "确认应用" }).first().click();
    await a4.waitForFunction(
      (expected) => document.querySelectorAll(".stage .sheet image").length === expected,
      baseImgCount + 1,
    );

    // Verify MathObjectV2 metadata written in IndexedDB / double-click opens MathLive FormulaModal
    const box = await a4.locator(".stage .sheet image").last().boundingBox();
    assert(box);
    await a4.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await a4.locator(".a4-formula-modal").waitFor();
    await a4.locator(".a4-formula-modal").getByRole("button", { name: "取消" }).click();
    await a4.locator(".a4-formula-modal").waitFor({ state: "detached" });

    // Verify AI-vs-human version conflict protection blocks overwrite!
    await dock.getByRole("tab", { name: "对话" }).click();
    await a4.waitForTimeout(200);
    await dock.getByRole("button", { name: "整页" }).click();
    const firstElId = await dock.locator(".orca-ctx-chips button").first().getAttribute("aria-label");
    const targetId = firstElId.replace("移除上下文 ", "");

    await requestJson(baseHttp + "/v1/actions/enqueue", {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({
        summary: "过期版本冲突测试",
        operations: [
          {
            operationId: "op_conflict_test_1",
            expectedElementVersions: { [targetId]: 0 },
            tool: "modify_object",
            args: { targetId, patch: { latex: "0 = 1" } },
          },
        ],
      }),
    });
    await dock.getByRole("tab", { name: /^待确认/ }).click();
    await dock.getByText("过期版本冲突测试").waitFor();
    await dock.getByRole("button", { name: "确认应用" }).first().click();
    await dock.locator('[role="alert"]').getByText(/已拦截 AI 覆盖/).waitFor();
    await dock.getByRole("button", { name: "拒绝" }).first().click();

    // Verify idempotent replay skips duplicate apply
    await requestJson(baseHttp + "/v1/actions/enqueue", {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({
        summary: "重复幂等投递",
        operations: [
          {
            operationId: "op_idemp_v2_a4",
            tool: "insert_formula",
            args: { latex: "\\int_0^1 x^2\\,dx = \\frac{1}{3}" },
          },
        ],
      }),
    });
    await dock.getByText("重复幂等投递").waitFor();
    await dock.getByRole("button", { name: "确认应用" }).first().click();
    await dock.locator('[role="status"]').getByText(/已幂等应用过/).waitFor();
    assert.equal(await a4.locator(".stage .sheet image").count(), baseImgCount + 1);
    assert.equal(await a4.locator("input[type=file]").count(), 1);

    // Reload A4 -> verify IDB agentTasks preserved across reload
    await a4.reload({ waitUntil: "domcontentloaded" });
    await a4.locator(".page").waitFor();
    await a4.getByRole("button", { name: "Orca AI", exact: true }).click();
    await a4.locator('aside[aria-label="Orca AI 工作台"]').getByRole("tab", { name: /^任务/ }).click();
    await a4.locator('aside[aria-label="Orca AI 工作台"]').getByText("测试任务状态").waitFor();
    await a4.close();
    assert.deepEqual(a4Errors, []);
    console.log("Phase 4 Playwright A4 (5 tabs, dock, MathObjectV2 AI edit, conflict guard, idempotency, reload persistence) PASS");

    // 5. Playwright E2E on Infinite Canvas
    const pInf = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      locale: "zh-CN",
      serviceWorkers: "block",
    });
    pInf.setDefaultTimeout(10000);
    const infErrors = [];
    pInf.on("pageerror", (e) => infErrors.push("inf:" + e.message));

    await pInf.goto(infUrl, { waitUntil: "domcontentloaded" });
    await pInf.waitForFunction(() => Boolean(window.__mathBoard));
    await pInf.locator('#excalimath button[aria-label="Orca AI"]').click();
    await pInf.locator(".orca-dock").waitFor();
    await pInf.locator(".orca-dock").getByRole("button", { name: "左", exact: true }).click();
    assert.equal(await pInf.evaluate(() => document.body.dataset.orcaDock), "left");

    await requestJson(baseHttp + "/v1/actions/enqueue", {
      method: "POST",
      headers: authHdr,
      body: JSON.stringify({
        summary: "无限画布 MathObjectV2 + 函数图像",
        operations: [
          { operationId: "op_inf_1", tool: "insert_formula", args: { latex: "e^{i\\pi}+1=0" } },
          { operationId: "op_inf_2", tool: "insert_graph", args: { expression: "y=sin(x)", title: "正弦函数" } },
        ],
      }),
    });
    await pInf.locator('div[aria-label="画布操作预览确认"]').waitFor();
    await pInf.locator('div[aria-label="画布操作预览确认"]').getByRole("button", { name: "确认应用" }).click();
    await pInf.waitForFunction(() => window.__mathBoard.getSceneElements().length >= 2);
    const createdMeta = await pInf.evaluate(() =>
      window.__mathBoard.getSceneElements().map((el) => ({
        v2: el.customData?.mathObjectV2?.latex,
        src: el.customData?.mathObjectV2?.source,
        type: el.customData?.excalimath_type,
      })),
    );
    assert(createdMeta.some((m) => m.v2 === "e^{i\\pi}+1=0" && m.src === "ai"));
    assert(createdMeta.some((m) => m.type === "graph"));
    await pInf.getByRole("button", { name: /撤销上次 AI 修改/ }).click();
    await pInf.waitForFunction(() => window.__mathBoard.getSceneElements().length === 0);
    await pInf.close();
    assert.deepEqual(infErrors, []);
    console.log("Phase 4 Playwright Infinite Canvas (dock, MathObjectV2 AI formula + graph, undo) PASS");
  } finally {
    await browser?.close().catch(() => {});
    infServer.closeAllConnections?.();
    await new Promise((r) => infServer.close(r));
    a4Server.closeAllConnections?.();
    await new Promise((r) => a4Server.close(r));
    await bridge.stop().catch(() => {});
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
