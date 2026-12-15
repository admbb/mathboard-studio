const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");
const pw = require("./base.cjs");

const { createOrcaBridge } = require("../../orca/bridge.cjs");
const { createOrcaCli } = require("../../orca/cli.cjs");
const { classifyIp, classifyOrigin, isRequestTransportAllowed } = require("../../orca/network.cjs");
const createA4Server = require("../../a4/server.cjs");
const { createOrcaProxy } = require("../orca-proxy.cjs");

function requestJson(urlStr, opts = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(
      u,
      {
        method: opts.method || "GET",
        headers: opts.headers || {},
        rejectUnauthorized: opts.rejectUnauthorized ?? false,
        timeout: opts.timeout || 15000,
      },
      (res) => {
        const chunks = [];
        res.on("data", (d) => chunks.push(d));
        res.on("end", () => {
          const buf = Buffer.concat(chunks);
          const text = buf.toString("utf8");
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({
            status: res.statusCode,
            headers: res.headers,
            text,
            buffer: buf,
            json,
          });
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("Request timeout: " + urlStr)));
    req.on("error", reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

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
        const actionReply =
          "已完成数学推导：\n" +
          "```excalidraw-actions\n" +
          JSON.stringify({
            summary: "插入二次求根公式与示意图形",
            operations: [
              {
                tool: "insert_formula",
                args: { latex: "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}", label: "求根公式" },
              },
              {
                tool: "draw_geometry",
                args: {
                  title: "直角三角形 ABC",
                  primitives: [
                    { kind: "polygon", points: [[20, 120], [160, 120], [20, 20]] },
                    { kind: "point", x: 20, y: 20, label: "A" },
                    { kind: "point", x: 20, y: 120, label: "C" },
                    { kind: "point", x: 160, y: 120, label: "B" },
                  ],
                },
              },
            ],
          }) +
          "\n```";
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

function callMcpStdio(serverPath, bridgeUrl, token, requests) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [serverPath], {
      env: {
        ...process.env,
        ORCA_BRIDGE_URL: bridgeUrl,
        ORCA_BRIDGE_TOKEN: token,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    const responses = [];
    const expected = requests.filter((r) => r.id !== undefined).length;

    child.stdout.on("data", (chunk) => {
      out += chunk.toString("utf8");
      const lines = out.split(/\r?\n/);
      out = lines.pop() || "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          responses.push(JSON.parse(line));
        } catch {}
      }
      if (responses.length >= expected) {
        child.stdin.end();
      }
    });
    child.stderr.on("data", (d) => {
      err += d.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (responses.length < expected) {
        return reject(new Error(`MCP stdio closed early (${code}): ${err}`));
      }
      resolve(responses);
    });

    for (const r of requests) {
      child.stdin.write(JSON.stringify(r) + "\n");
    }
  });
}

(async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orca-ai-test-"));
  const realDataDir = path.join(tmpRoot, "real-bridge");
  const mockDataDir = path.join(tmpRoot, "mock-bridge");
  const roomsDir = path.join(tmpRoot, "a4-rooms");
  fs.mkdirSync(realDataDir, { recursive: true });
  fs.mkdirSync(mockDataDir, { recursive: true });
  fs.mkdirSync(roomsDir, { recursive: true });

  // ── Check 1: Real Orca 1.4.310 CLI Capability Detection & Credential Sanitization ──
  const realBridge = createOrcaBridge({
    dataDir: realDataDir,
    httpPort: 0,
    httpsPort: 0,
    tls: false,
    token: "real_test_token_1234567890",
  });
  await realBridge.start();
  try {
    const base = `http://127.0.0.1:${realBridge.ports.httpPort}`;
    const hdr = { Authorization: "Bearer real_test_token_1234567890" };

    const capRes = await requestJson(base + "/v1/capabilities", { headers: hdr });
    assert.equal(capRes.status, 200);
    assert.equal(capRes.json.capabilities.available, true);
    assert.match(capRes.json.capabilities.cliVersion, /^1\.4\./);
    assert.equal(capRes.json.capabilities.commands.agentInstalled, true);
    assert.equal(capRes.json.capabilities.commands.agentLaunch, true);
    assert.equal(capRes.json.capabilities.commands.agentSend, true);

    const agRes = await requestJson(base + "/v1/agents", { headers: hdr });
    assert.equal(agRes.status, 200);
    const ids = agRes.json.agents.map((a) => a.id);
    assert.ok(ids.includes("codex"), "Real CLI must discover codex agent");
    assert.ok(ids.includes("antigravity"), "Real CLI must discover antigravity agent");

    const leakedText = JSON.stringify({ cap: capRes.json, ag: agRes.json });
    for (const forbidden of [
      "providerAccountId",
      "credentialSource",
      "authProvenance",
      "pairingCode",
      "ryettev",
      "csnadmbb",
    ]) {
      assert.equal(
        leakedText.includes(forbidden),
        false,
        "Credential field leaked in public API: " + forbidden,
      );
    }
    console.log("CHECK 1 PASS: real Orca CLI v" + capRes.json.capabilities.cliVersion, ids);
  } finally {
    await realBridge.stop();
  }

  // ── Check 2–5 Setup: Ephemeral Bridge with Mock CLI + Real TLS + Security ──
  const mock = makeMockCliRunner();
  const mockToken = "mock_teacher_token_9876543210";
  const mockBridge = createOrcaBridge({
    dataDir: mockDataDir,
    httpPort: 0,
    httpsPort: 0,
    httpsHost: "192.168.100.82",
    token: mockToken,
    cliRunner: mock.runner,
    allowedOrigins: "https://remote-teacher.example.com",
  });
  await mockBridge.start();
  const baseHttp = `http://127.0.0.1:${mockBridge.ports.httpPort}`;
  const baseHttps = `https://192.168.100.82:${mockBridge.ports.httpsPort}`;
  const authHdr = {
    Authorization: "Bearer " + mockToken,
    "X-MathBoard-Role": "teacher",
    "X-MathBoard-Room-Mode": "local",
  };

  let a4Server = null;
  let browser = null;
  try {
    // ── Check 2: Security Layer, Command Whitelist & Network Adapter ──
    const noTok = await requestJson(baseHttp + "/v1/agents");
    assert.equal(noTok.status, 401);
    const badTok = await requestJson(baseHttp + "/v1/agents", {
      headers: { Authorization: "Bearer wrong_token" },
    });
    assert.equal(badTok.status, 401);

    const stuRes = await requestJson(baseHttp + "/v1/agents", {
      headers: {
        Authorization: "Bearer " + mockToken,
        "X-MathBoard-Role": "student",
      },
    });
    assert.equal(stuRes.status, 403);
    assert.equal(stuRes.json.code, "STUDENT_ISOLATED");

    const guestRes = await requestJson(baseHttp + "/v1/sessions", {
      headers: {
        Authorization: "Bearer " + mockToken,
        "X-MathBoard-Room-Mode": "guest",
      },
    });
    assert.equal(guestRes.status, 403);

    const lanAutoTok = await requestJson(baseHttp + "/v1/auth/local-token", {
      method: "POST",
      headers: {
        "X-MathBoard-Role": "teacher",
        "X-MathBoard-Room-Mode": "local",
        "X-Orca-Proxy-Remote": "192.168.100.99",
      },
    });
    assert.equal(lanAutoTok.status, 403, "Proxied LAN client must not auto-mint teacher token");

    const localAutoTok = await requestJson(baseHttp + "/v1/auth/local-token", {
      method: "POST",
      headers: {
        "X-MathBoard-Role": "teacher",
        "X-MathBoard-Room-Mode": "local",
      },
    });
    assert.equal(localAutoTok.status, 200);
    assert.equal(localAutoTok.json.token, mockToken);

    const whitelistCli = createOrcaCli({ runner: mock.runner });
    await assert.rejects(
      () => whitelistCli.runWhitelisted(["terminal", "create", "--command", "calc"]),
      /白名单/,
    );
    await assert.rejects(
      () => whitelistCli.launchAgent({ agent: "codex;calc" }),
      /Agent ID/,
    );

    // Network Adapter checks
    assert.equal(classifyIp("127.0.0.1"), "localhost");
    assert.equal(classifyIp("192.168.100.82"), "lan");
    assert.equal(classifyIp("100.64.12.34"), "tailscale");
    assert.equal(classifyOrigin("https://host.tail-abc.ts.net:5447").mode, "tailscale");
    assert.equal(classifyOrigin("http://remote-evil.example.com").ok, false);
    assert.equal(
      isRequestTransportAllowed({
        socket: { encrypted: false, remoteAddress: "203.0.113.5" },
        headers: {},
      }).ok,
      false,
    );

    const httpsRes = await requestJson(baseHttps + "/v1/capabilities", {
      headers: {
        ...authHdr,
        Origin: "https://remote-teacher.example.com",
      },
      rejectUnauthorized: false,
    });
    assert.equal(httpsRes.status, 200);
    assert.equal(httpsRes.json.ok, true);
    console.log("CHECK 2 PASS: Security, Whitelist & HTTPS/LAN/Tailscale Network Adapter");

    // ── Check 3: Session Manager & Math Agent Registry ──
    const regCustom = await requestJson(baseHttp + "/v1/math-agents", {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "MathTopology",
        name: "拓扑助教",
        defaultOrcaAgent: "codex",
        systemPrompt: "专注于代数拓扑示例",
      }),
    });
    assert.equal(regCustom.status, 201);
    const delBuiltin = await requestJson(baseHttp + "/v1/math-agents/MathText", {
      method: "DELETE",
      headers: authHdr,
    });
    assert.equal(delBuiltin.status, 400);
    const delCustom = await requestJson(baseHttp + "/v1/math-agents/MathTopology", {
      method: "DELETE",
      headers: authHdr,
    });
    assert.equal(delCustom.status, 200);

    const tinyPng =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const createSess = await requestJson(baseHttp + "/v1/sessions", {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({
        agentId: "codex",
        mathAgentId: "MathText",
        prompt: "解方程 ax^2 + bx + c = 0 并画直角三角形",
        canvasContext: {
          mode: "a4",
          page: { id: "p1", title: "测试笔记", pageNumber: 1, totalPages: 1 },
          selection: [],
          formulas: [{ id: "f1", latex: "x^2-1=0", x: 10, y: 10 }],
          texts: [{ id: "t1", text: "已知直角三角形", x: 10, y: 40 }],
          inkCount: 2,
          shapes: [],
          images: [],
          interactiveObjects: [],
          screenshot: tinyPng,
        },
      }),
    });
    assert.equal(createSess.status, 201);
    const sid = createSess.json.session.id;
    assert.ok(createSess.json.screenshotArtifactId, "Context screenshot saved as artifact");
    assert.ok(
      mock.sessions.get(sid).entries[0].text.includes("x^2-1=0"),
      "Prompt should carry canvas context",
    );

    const detail1 = await requestJson(baseHttp + `/v1/sessions/${sid}`, {
      headers: authHdr,
    });
    assert.equal(detail1.status, 200);
    assert.equal(detail1.json.pendingActions.length, 1);

    const sendRes = await requestJson(baseHttp + `/v1/sessions/${sid}/messages`, {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "请补充判别式公式" }),
    });
    assert.equal(sendRes.status, 200);
    await new Promise((r) => setTimeout(r, 250));
    const stRes = await requestJson(baseHttp + `/v1/sessions/${sid}/status`, {
      headers: authHdr,
    });
    assert.equal(stRes.status, 200);
    assert.equal(stRes.json.status.state, "waiting_confirm");
    assert.equal(stRes.json.status.pendingActionCount, 2);

    // Clear initial mock actions before browser tests
    for (const act of detail1.json.pendingActions) {
      await requestJson(baseHttp + `/v1/actions/${act.id}/decision`, {
        method: "POST",
        headers: { ...authHdr, "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "rejected" }),
      });
    }
    const afterReject = await requestJson(baseHttp + `/v1/actions?status=pending`, {
      headers: authHdr,
    });
    for (const act of afterReject.json.actions) {
      await requestJson(baseHttp + `/v1/actions/${act.id}/decision`, {
        method: "POST",
        headers: { ...authHdr, "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "rejected" }),
      });
    }
    console.log("CHECK 3 PASS: Session Lifecycle & Math Agent Registry");

    // ── Check 4: Excalidraw MCP Server (Stdio JSON-RPC 2.0) ──
    const mcpResponses = await callMcpStdio(
      path.resolve(__dirname, "../../orca/mcp-server.cjs"),
      baseHttp,
      mockToken,
      [
        {
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2024-11-05", clientInfo: { name: "test" }, capabilities: {} },
        },
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
        { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_canvas_context", arguments: {} } },
        {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "insert_formula", arguments: { latex: "E = mc^2", label: "质能方程" } },
        },
        {
          jsonrpc: "2.0",
          id: 5,
          method: "tools/call",
          params: {
            name: "insert_courseware",
            arguments: {
              title: "交互正弦实验",
              kind: "html",
              html: "<!doctype html><html><body><h2>Sin Wave</h2></body></html>",
            },
          },
        },
      ],
    );
    const listResp = mcpResponses.find((r) => r.id === 2);
    const toolNames = listResp.result.tools.map((t) => t.name);
    for (const reqTool of [
      "get_canvas_context",
      "insert_formula",
      "draw_geometry",
      "create_page",
      "modify_object",
      "insert_courseware",
      "export_canvas",
    ]) {
      assert.ok(toolNames.includes(reqTool), "Missing MCP tool: " + reqTool);
    }
    const call4 = JSON.parse(mcpResponses.find((r) => r.id === 4).result.content[0].text);
    assert.equal(call4.status, "pending_confirmation");
    const call5 = JSON.parse(mcpResponses.find((r) => r.id === 5).result.content[0].text);
    assert.equal(call5.status, "pending_confirmation");
    // Clear MCP pending actions before Playwright A4 test
    const mcpPending = await requestJson(baseHttp + "/v1/actions?status=pending", { headers: authHdr });
    for (const a of mcpPending.json.actions) {
      await requestJson(baseHttp + `/v1/actions/${a.id}/decision`, {
        method: "POST",
        headers: { ...authHdr, "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "rejected" }),
      });
    }
    console.log("CHECK 4 PASS: Excalidraw MCP Server stdio JSON-RPC 2.0");

    // ── Check 5: Artifact Manager (PNG/SVG/HTML/PDF/MP4/LaTeX + Security) ──
    const svgUpload = await requestJson(baseHttp + "/v1/artifacts", {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "unsafe.svg",
        type: "svg",
        text: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><script>alert(1)</script><rect width="80" height="80" onclick="hack()"/></svg>',
      }),
    });
    assert.equal(svgUpload.status, 201);
    const svgGet = await requestJson(baseHttp + `/v1/artifacts/${svgUpload.json.artifact.id}/content`, {
      headers: authHdr,
    });
    assert.equal(svgGet.text.includes("<script"), false);
    assert.equal(svgGet.text.includes("onclick"), false);

    const htmlUpload = await requestJson(baseHttp + "/v1/artifacts", {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "demo.html",
        type: "html",
        text: "<!doctype html><html><body><div>Math</div></body></html>",
      }),
    });
    const htmlGet = await requestJson(baseHttp + `/v1/artifacts/${htmlUpload.json.artifact.id}/content`, {
      headers: authHdr,
    });
    assert.ok(String(htmlGet.headers["content-security-policy"] || "").includes("default-src 'none'"));

    const pdfUpload = await requestJson(baseHttp + "/v1/artifacts", {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "sheet.pdf",
        type: "pdf",
        dataBase64: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n").toString("base64"),
      }),
    });
    assert.equal(pdfUpload.status, 201);

    const mp4Buf = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(16)]);
    const mp4Upload = await requestJson(baseHttp + "/v1/artifacts", {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "clip.mp4",
        type: "mp4",
        dataBase64: mp4Buf.toString("base64"),
      }),
    });
    assert.equal(mp4Upload.status, 201);

    const texUpload = await requestJson(baseHttp + "/v1/artifacts", {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "thm.tex",
        type: "latex",
        text: "a^2 + b^2 = c^2",
      }),
    });
    assert.equal(texUpload.status, 201);

    const badPng = await requestJson(baseHttp + "/v1/artifacts", {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "fake.png",
        type: "png",
        dataBase64: Buffer.from("not a png").toString("base64"),
      }),
    });
    assert.equal(badPng.status, 400);

    const escapeRes = await requestJson(baseHttp + "/v1/artifacts", {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({
        importPath: "../../bridge.secret",
      }),
    });
    assert.equal(escapeRes.status, 403);
    console.log("CHECK 5 PASS: Artifact Manager (PNG/SVG/HTML/PDF/MP4/LaTeX + Sanitization)");

    // ── Check 6: Playwright E2E on Independent A4 ──
    a4Server = createA4Server({
      roomsDir,
      orcaProxy: createOrcaProxy({ port: mockBridge.ports.httpPort }),
    });
    await new Promise((r) => a4Server.listen(0, "127.0.0.1", r));
    const a4Port = a4Server.address().port;
    const a4Url = `http://127.0.0.1:${a4Port}/`;

    browser = await pw.chromium.launch({ channel: "chrome" });
    const a4Errors = [];
    const p = await browser.newPage({
      viewport: { width: 1366, height: 840 },
      locale: "zh-CN",
    });
    p.setDefaultTimeout(8000);
    p.on("pageerror", (e) => a4Errors.push(e.message));

    await p.goto(a4Url);
    await p.locator(".page").waitFor();
    await p.waitForTimeout(400);

    // Critical A4 invariant: strictly 1 file input at rest
    assert.equal(await p.locator("input[type=file]").count(), 1);

    await p.getByRole("button", { name: "Orca AI", exact: true }).click();
    await p.locator('aside[aria-label="Orca AI 工作台"]').waitFor();
    await p.waitForFunction(() => {
      const sel = document.querySelector('select[aria-label="Orca Agent"]');
      return sel && sel.options.length >= 2;
    });

    // Send prompt -> preview appears BEFORE canvas changes
    const baseImgCount = await p.locator(".stage .sheet image").count();
    await p.locator('textarea[aria-label="向 Orca Agent 发送教学指令"]').fill("请生成二次函数公式和直角三角形");
    await p.getByRole("button", { name: "发送任务" }).click();
    await p.locator('div[aria-label="画布操作预览确认"]').waitFor();

    assert.equal(await p.locator(".stage .sheet image").count(), baseImgCount);
    assert.equal(await p.locator(".stage .sheet rect, .stage .sheet ellipse, .stage .sheet polyline").count(), 0);

    // Reject leaves canvas unmodified
    await p.locator('div[aria-label="画布操作预览确认"]').getByRole("button", { name: "拒绝" }).click();
    await p.waitForTimeout(250);
    assert.equal(await p.locator(".stage .sheet image").count(), baseImgCount);

    // Re-enqueue via MCP + Confirm Apply
    await requestJson(baseHttp + "/mcp", {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 101,
        method: "tools/call",
        params: {
          name: "insert_formula",
          arguments: { latex: "\\sum_{k=1}^n k = \\frac{n(n+1)}{2}", label: "高斯求和" },
        },
      }),
    });
    await p.locator('div[aria-label="画布操作预览确认"]').waitFor();
    await p.locator('div[aria-label="画布操作预览确认"]').getByRole("button", { name: "确认应用" }).click();
    await p.waitForFunction(
      (expected) => document.querySelectorAll(".stage .sheet image").length === expected,
      baseImgCount + 1,
    );

    // Undo AI change -> reverts cleanly
    await p.getByRole("button", { name: /撤销上次 AI 修改/ }).click();
    await p.waitForFunction(
      (expected) => document.querySelectorAll(".stage .sheet image").length === expected,
      baseImgCount,
    );

    // Test draw_geometry + insert_courseware (HTML) on A4
    await requestJson(baseHttp + "/mcp", {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 103,
        method: "tools/call",
        params: {
          name: "draw_geometry",
          arguments: {
            title: "直角三角形",
            primitives: [
              { kind: "polygon", points: [[0, 100], [120, 100], [0, 0]] },
              { kind: "point", x: 0, y: 0, label: "A" },
            ],
          },
        },
      }),
    });
    await p.locator('div[aria-label="画布操作预览确认"]').waitFor();
    await p.locator('div[aria-label="画布操作预览确认"]').getByRole("button", { name: "确认应用" }).click();
    await p.waitForFunction(
      () => document.querySelectorAll(".stage .sheet polyline, .stage .sheet ellipse").length >= 2,
    );
    await p.getByRole("button", { name: /撤销上次 AI 修改/ }).click();
    await p.waitForFunction(
      () => document.querySelectorAll(".stage .sheet polyline, .stage .sheet ellipse").length === 0,
    );

    await requestJson(baseHttp + "/mcp", {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 104,
        method: "tools/call",
        params: {
          name: "insert_courseware",
          arguments: {
            title: "微积分动态实验",
            kind: "html",
            html: "<!doctype html><html><body><h1>Interactive</h1></body></html>",
          },
        },
      }),
    });
    await p.locator('div[aria-label="画布操作预览确认"]').waitFor();
    await p.locator('div[aria-label="画布操作预览确认"]').getByRole("button", { name: "确认应用" }).click();
    await p.waitForFunction(
      (expected) => document.querySelectorAll(".stage .sheet image").length === expected,
      baseImgCount + 1,
    );
    await p.getByRole("button", { name: /撤销上次 AI 修改/ }).click();
    await p.waitForFunction(
      (expected) => document.querySelectorAll(".stage .sheet image").length === expected,
      baseImgCount,
    );

    // Create page via MCP -> Confirm -> Undo
    await requestJson(baseHttp + "/mcp", {
      method: "POST",
      headers: { ...authHdr, "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 102,
        method: "tools/call",
        params: { name: "create_page", arguments: { title: "AI 新增错题本", paper: "方格" } },
      }),
    });
    await p.locator('div[aria-label="画布操作预览确认"]').waitFor();
    await p.locator('div[aria-label="画布操作预览确认"]').getByRole("button", { name: "确认应用" }).click();
    await p.waitForFunction(() => {
      const txt = document.body.innerText;
      return txt.includes("2 / 2") || txt.includes("AI 新增错题本");
    });
    await p.getByRole("button", { name: /撤销上次 AI 修改/ }).click();
    await p.waitForFunction(() => document.body.innerText.includes("1 / 1"));

    // Student isolation in A4
    const pStudent = await browser.newPage({
      viewport: { width: 1180, height: 800 },
      locale: "zh-CN",
    });
    let studentBridgeCalls = 0;
    pStudent.on("request", (req) => {
      if (req.url().includes("/api/orca/")) studentBridgeCalls += 1;
    });
    await pStudent.goto(a4Url + "?role=student");
    await pStudent.locator(".page").waitFor();
    await pStudent.getByRole("button", { name: "Orca AI", exact: true }).click();
    await pStudent.locator(".orca-isolation").waitFor();
    assert.equal(studentBridgeCalls, 0);
    await pStudent.close();
    await p.close();
    assert.deepEqual(a4Errors, []);
    console.log("CHECK 6 PASS: Playwright E2E on Independent A4 (preview, confirm, undo, student isolation)");

    // ── Check 7: Playwright E2E on Infinite Canvas ──
    const deployRoot = path.resolve(__dirname, "../../../usr/share/nginx/html");
    const previewRoot = path.resolve(__dirname, "../preview");
    const infProxy = createOrcaProxy({ port: mockBridge.ports.httpPort });
    const mimeMap = {
      html: "text/html",
      js: "text/javascript",
      css: "text/css",
      woff2: "font/woff2",
      png: "image/png",
      svg: "image/svg+xml",
      jpg: "image/jpeg",
      ico: "image/x-icon",
      webmanifest: "application/manifest+json",
      txt: "text/plain",
      xml: "application/xml",
      map: "application/json",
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
    const infPort = infServer.address().port;
    const infUrl = `http://127.0.0.1:${infPort}/`;

    try {
      const pInf = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        locale: "zh-CN",
        serviceWorkers: "block",
      });
      pInf.setDefaultTimeout(8000);
      const infErrors = [];
      pInf.on("pageerror", (e) => infErrors.push(e.message));
      await pInf.goto(infUrl, { waitUntil: "domcontentloaded" });
      await pInf.waitForSelector(".mb-head");
      await pInf.waitForFunction(() => Boolean(window.__mathBoard));

      await pInf.locator('#excalimath button[aria-label="Orca AI"]').click();
      await pInf.locator(".orca-dock").waitFor();
      await pInf.waitForFunction(() => {
        const b = document.querySelector(".orca-dock .orca-badge.ok");
        return b && b.textContent && b.textContent.includes("v1.4");
      });

      // Enqueue draw_geometry + insert_formula for Infinite Canvas
      await requestJson(baseHttp + "/v1/actions/enqueue", {
        method: "POST",
        headers: { ...authHdr, "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: "无限画布公式与几何",
          operations: [
            { tool: "insert_formula", args: { latex: "y = x^2" } },
            {
              tool: "draw_geometry",
              args: {
                title: "三角形",
                primitives: [{ kind: "polygon", points: [[0, 100], [100, 100], [50, 10]] }],
              },
            },
          ],
        }),
      });

      await pInf.locator('div[aria-label="画布操作预览确认"]').waitFor();
      assert.equal(
        await pInf.evaluate(() => window.__mathBoard.getSceneElements().length),
        0,
      );
      await pInf.locator('div[aria-label="画布操作预览确认"]').getByRole("button", { name: "确认应用" }).click();
      await pInf.waitForFunction(() => window.__mathBoard.getSceneElements().length >= 2);
      await pInf.getByRole("button", { name: /撤销上次 AI 修改/ }).click();
      await pInf.waitForFunction(() => window.__mathBoard.getSceneElements().length === 0);

      // Infinite canvas student isolation check
      const pInfStu = await browser.newPage({
        viewport: { width: 1280, height: 800 },
        locale: "zh-CN",
        serviceWorkers: "block",
      });
      await pInfStu.goto(infUrl + "?role=student", { waitUntil: "domcontentloaded" });
      await pInfStu.waitForSelector(".mb-head");
      await pInfStu.locator('#excalimath button[aria-label="Orca AI"]').click();
      await pInfStu.locator(".orca-isolation").waitFor();

      await pInfStu.close();
      await pInf.close();
      assert.deepEqual(infErrors, []);
      console.log("CHECK 7 PASS: Playwright E2E on Infinite Canvas (preview, confirm, undo, student isolation)");
    } finally {
      await new Promise((r) => infServer.close(r));
    }
  } finally {
    await browser?.close().catch(() => {});
    if (a4Server) await new Promise((r) => a4Server.close(r));
    await mockBridge.stop().catch(() => {});
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
  console.log("ALL ORCA AI INTEGRATION CHECKS PASSED");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
