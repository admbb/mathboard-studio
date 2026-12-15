const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");

const {
  corsHeaders,
  detectNetworkInterfaces,
  loadTlsCredentials,
} = require("./network.cjs");
const {
  SecurityError,
  initBridgeToken,
  createTokenStore,
  enforceAccess,
  sanitizePublicPayload,
  extractRoleContext,
} = require("./security.cjs");
const { createOrcaCli } = require("./cli.cjs");
const { createAgentManager } = require("./agents.cjs");
const { createMathAgentRegistry } = require("./registry.cjs");
const { createArtifactManager } = require("./artifacts.cjs");
const { createSessionManager, validateOperation } = require("./sessions.cjs");
const { createMcpToolExecutor } = require("./mcp-tools.cjs");
const { createTaskManager } = require("./tasks.cjs");
const { createNodeManager } = require("./nodes.cjs");
const { createProviderRegistry } = require("./providers.cjs");

const MAX_JSON_BYTES = 16 * 1024 * 1024;

function readJsonBody(req, maxBytes = MAX_JSON_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new SecurityError("请求体超过限制", 413, "PAYLOAD_TOO_LARGE"));
        return;
      }
      chunks.push(c);
    });
    req.on("error", reject);
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new SecurityError("JSON 请求格式错误", 400, "INVALID_JSON"));
      }
    });
  });
}

function sendJson(res, status, data, extraHeaders = {}) {
  if (res.writableEnded || res.destroyed) return;
  const safe = sanitizePublicPayload(data);
  const body = Buffer.from(JSON.stringify(safe), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Length": String(body.length),
    ...extraHeaders,
  });
  res.end(body);
}

function createActionQueue(dataDir, onEvent) {
  fs.mkdirSync(dataDir, { recursive: true });
  const filePath = path.join(dataDir, "actions.json");

  function load() {
    try {
      if (!fs.existsSync(filePath)) return [];
      const arr = JSON.parse(fs.readFileSync(filePath, "utf8"));
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function save(rows) {
    const tmp = filePath + ".tmp." + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(rows, null, 2));
    fs.renameSync(tmp, filePath);
  }

  function list({ sessionId, status } = {}) {
    return load()
      .filter((r) => (!sessionId || r.sessionId === sessionId) && (!status || r.status === status))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  function enqueue({ sessionId = "", source = "manual", summary = "", operations = [] }) {
    const validOps = [];
    for (const raw of operations || []) {
      const v = validateOperation(raw);
      if (!v) continue;
      if (Array.isArray(v.batchOperations) && v.batchOperations.length) {
        validOps.push(...v.batchOperations);
      } else {
        validOps.push(v);
      }
    }
    if (!validOps.length) {
      throw new SecurityError("没有有效的画布操作", 400, "EMPTY_OPERATIONS");
    }
    const batch = {
      id: "act_" + crypto.randomBytes(8).toString("hex"),
      sessionId: String(sessionId || ""),
      source: String(source || "mcp"),
      summary: String(summary || `待确认操作 (${validOps.length} 项)`).slice(0, 160),
      operations: validOps,
      status: "pending",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const rows = load();
    rows.unshift(batch);
    if (rows.length > 150) rows.length = 150;
    save(rows);
    onEvent?.("action:pending", batch);
    return batch;
  }

  function decide(id, decision, meta = {}) {
    if (!["applied", "rejected", "undone"].includes(decision)) {
      throw new SecurityError("无效的操作确认决策", 400, "INVALID_DECISION");
    }
    const rows = load();
    const idx = rows.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    rows[idx] = {
      ...rows[idx],
      status: decision,
      updatedAt: Date.now(),
      decisionNote: meta.note ? String(meta.note).slice(0, 200) : undefined,
    };
    save(rows);
    onEvent?.("action:updated", rows[idx]);
    return rows[idx];
  }

  return { list, enqueue, decide };
}

function createOrcaBridge(opts = {}) {
  const dataDir = path.resolve(
    opts.dataDir ||
      process.env.ORCA_BRIDGE_DATA_DIR ||
      path.join(__dirname, "../.orca-bridge"),
  );
  fs.mkdirSync(dataDir, { recursive: true });

  const tokenInfo = initBridgeToken(dataDir, opts.token);
  const tokenStore = createTokenStore(dataDir);
  const sseClients = new Set();
  const sseTickets = new Map();

  function emitEvent(eventName, payload) {
    const safe = sanitizePublicPayload(payload);
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(safe)}\n\n`;
    for (const client of sseClients) {
      try {
        if (!client.writableEnded && !client.destroyed) client.write(frame);
      } catch {}
    }
  }

  const cli = createOrcaCli({
    bin: opts.orcaBin,
    runner: opts.cliRunner,
    timeoutMs: opts.cliTimeoutMs,
  });
  const taskMgr = createTaskManager(dataDir, emitEvent);
  const agentMgr = createAgentManager(cli);
  const mathRegistry = createMathAgentRegistry(dataDir);
  const artifactMgr = createArtifactManager(dataDir);
  const actionQueue = createActionQueue(dataDir, emitEvent);
  const sessionMgr = createSessionManager({
    dataDir,
    cli,
    registry: mathRegistry,
    artifacts: artifactMgr,
    actionQueue,
    taskMgr,
    onEvent: emitEvent,
  });
  const nodeMgr = createNodeManager(dataDir, {
    httpPort: opts.httpPort ?? process.env.ORCA_BRIDGE_PORT ?? 5005,
  });
  const providerReg = createProviderRegistry({ cli, agentMgr, sessionMgr });

  let latestCanvasContext = null;
  let latestExportResult = null;

  const mcpExecutor = createMcpToolExecutor({
    getCanvasContext: () => latestCanvasContext,
    actionQueue,
    artifacts: artifactMgr,
    taskMgr,
  });

  const networkOpts = {
    allowedOrigins: opts.allowedOrigins,
  };
  const tlsCreds = opts.tls === false ? null : loadTlsCredentials(opts);

  let httpPort = Number(opts.httpPort ?? process.env.ORCA_BRIDGE_PORT ?? 5005);
  let httpsPort =
    opts.tls === false || opts.disableHttps || opts.httpsPort === null || opts.httpsPort === false
      ? -1
      : Number(opts.httpsPort ?? process.env.ORCA_BRIDGE_HTTPS_PORT ?? 5447);

  let capCache = null;

  async function handleRequest(req, res) {
    const cors = corsHeaders(req, networkOpts);
    if (req.method === "OPTIONS") {
      if (Object.keys(cors).length === 0 && req.headers.origin) {
        return sendJson(res, 403, { ok: false, error: "Origin not allowed" });
      }
      res.writeHead(204, { ...cors, "Cache-Control": "no-store" });
      return res.end();
    }

    const urlObj = new URL(req.url || "/", "http://127.0.0.1");
    let routePath;
    try {
      routePath = decodeURIComponent(urlObj.pathname);
    } catch {
      return sendJson(res, 400, { ok: false, error: "请求路径编码无效" }, cors);
    }

    // Allow SSE ticket authentication only for GET /v1/events
    let sseTicketValid = false;
    if (routePath === "/v1/events" && req.method === "GET") {
      const ticket = urlObj.searchParams.get("ticket") || "";
      const exp = sseTickets.get(ticket);
      if (exp && exp > Date.now()) {
        sseTickets.delete(ticket);
        sseTicketValid = true;
      }
    }

    const access = sseTicketValid
      ? extractRoleContext(req).isStudent
        ? {
            ok: false,
            status: 403,
            code: "STUDENT_ISOLATED",
            error: "学生/只读分享端禁止访问教师本地 Orca Agent",
          }
        : { ok: true }
      : enforceAccess(
          req,
          routePath,
          { primaryToken: tokenInfo.token, tokenStore },
          networkOpts,
        );

    if (!access.ok) {
      return sendJson(
        res,
        access.status,
        { ok: false, code: access.code, error: access.error },
        cors,
      );
    }

    try {
      if (routePath === "/health" && req.method === "GET") {
        return sendJson(
          res,
          200,
          {
            ok: true,
            service: "orca-bridge",
            version: "2.0.0",
            authRequired: true,
          },
          cors,
        );
      }

      if (routePath === "/v1/auth/local-token" && req.method === "POST") {
        // NOTE: This specific local-only handshake endpoint returns the loopback teacher token
        // ONLY after canIssueLocalToken() verified direct loopback + teacher + local/host mode.
        const body = Buffer.from(
          JSON.stringify({ ok: true, token: tokenInfo.token }),
          "utf8",
        );
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Length": String(body.length),
          ...cors,
        });
        return res.end(body);
      }

      if (routePath === "/v1/events/ticket" && req.method === "POST") {
        const ticket = crypto.randomBytes(16).toString("hex");
        sseTickets.set(ticket, Date.now() + 30000);
        for (const [k, exp] of sseTickets) {
          if (exp < Date.now()) sseTickets.delete(k);
        }
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          ...cors,
        });
        return res.end(JSON.stringify({ ok: true, ticket }));
      }

      if (routePath === "/v1/events" && req.method === "GET") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-store",
          Connection: "keep-alive",
          ...cors,
        });
        res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);
        sseClients.add(res);
        req.on("close", () => sseClients.delete(res));
        return;
      }

      if (routePath === "/v1/capabilities" && req.method === "GET") {
        const refresh = urlObj.searchParams.get("refresh") === "1";
        if (refresh || !capCache || Date.now() - capCache.checkedAt > 30000) {
          capCache = await cli.probeCapabilities();
        }
        return sendJson(res, 200, { ok: true, capabilities: capCache }, cors);
      }

      if (routePath === "/v1/network/diagnostics" && req.method === "GET") {
        const net = detectNetworkInterfaces({
          httpPort,
          httpsPort,
          hasTls: Boolean(tlsCreds && httpsPort > 0),
          allowedOrigins: opts.allowedOrigins,
        });
        return sendJson(
          res,
          200,
          {
            ok: true,
            network: {
              ...net,
              tlsEnabled: Boolean(tlsCreds && httpsPort > 0),
              currentConnection: {
                encrypted: Boolean(req.socket?.encrypted),
              },
            },
          },
          cors,
        );
      }

      if (routePath === "/v1/agents" && req.method === "GET") {
        const env = urlObj.searchParams.get("environment") || undefined;
        const agents = await agentMgr.discoverAgents({ environment: env });
        return sendJson(res, 200, { ok: true, agents }, cors);
      }

      const modelsMatch = /^\/v1\/agents\/([a-z0-9_-]{1,32})\/models$/.exec(routePath);
      if (modelsMatch && req.method === "GET") {
        const data = await agentMgr.getModels(modelsMatch[1], {
          worktree: urlObj.searchParams.get("worktree") || undefined,
          environment: urlObj.searchParams.get("environment") || undefined,
          refresh: urlObj.searchParams.get("refresh") === "1",
        });
        return sendJson(res, 200, { ok: true, ...data }, cors);
      }

      if (routePath === "/v1/math-agents" && req.method === "GET") {
        return sendJson(res, 200, { ok: true, agents: mathRegistry.list() }, cors);
      }
      if (routePath === "/v1/math-agents" && req.method === "POST") {
        const body = await readJsonBody(req);
        const created = mathRegistry.register(body);
        return sendJson(res, 201, { ok: true, agent: created }, cors);
      }
      const delMathMatch = /^\/v1\/math-agents\/([A-Za-z0-9_-]{2,32})$/.exec(routePath);
      if (delMathMatch && req.method === "DELETE") {
        const removed = mathRegistry.remove(delMathMatch[1]);
        if (!removed) return sendJson(res, 404, { ok: false, error: "未找到该教学 Agent" }, cors);
        return sendJson(res, 200, { ok: true }, cors);
      }

      if (routePath === "/v1/registry/export" && req.method === "GET") {
        const includeBuiltin = urlObj.searchParams.get("all") === "1";
        return sendJson(
          res,
          200,
          { ok: true, json: mathRegistry.exportPresetsJson(includeBuiltin) },
          cors,
        );
      }
      if (routePath === "/v1/registry/import" && req.method === "POST") {
        const body = await readJsonBody(req);
        const imported = mathRegistry.importPresetsJson(
          typeof body.json === "string" ? body.json : JSON.stringify(body),
        );
        taskMgr.appendAudit({
          type: "registry:import",
          imported: imported.imported,
        });
        return sendJson(res, 200, { ok: true, ...imported }, cors);
      }

      if (routePath === "/v1/nodes" && req.method === "GET") {
        return sendJson(res, 200, { ok: true, nodes: nodeMgr.list() }, cors);
      }
      if (routePath === "/v1/nodes" && req.method === "POST") {
        const body = await readJsonBody(req);
        const node = nodeMgr.upsert(body);
        taskMgr.appendAudit({ type: "node:upsert", nodeId: node.id, name: node.name });
        return sendJson(res, 200, { ok: true, node }, cors);
      }
      const nodeDelMatch = /^\/v1\/nodes\/([a-zA-Z0-9_-]{2,48})$/.exec(routePath);
      if (nodeDelMatch && req.method === "DELETE") {
        const ok = nodeMgr.remove(nodeDelMatch[1]);
        if (!ok) return sendJson(res, 404, { ok: false, error: "节点不存在" }, cors);
        taskMgr.appendAudit({ type: "node:delete", nodeId: nodeDelMatch[1] });
        return sendJson(res, 200, { ok: true }, cors);
      }
      const nodeProbeMatch = /^\/v1\/nodes\/([a-zA-Z0-9_-]{2,48})\/probe$/.exec(routePath);
      if (nodeProbeMatch && req.method === "POST") {
        const id = nodeProbeMatch[1];
        let localSnap = null;
        if (id === "local") {
          const [caps, ags] = await Promise.all([
            cli.probeCapabilities().catch(() => ({ available: false })),
            agentMgr.discoverAgents().catch(() => []),
          ]);
          localSnap = {
            available: Boolean(caps.available),
            orcaVersion: caps.cliVersion || null,
            agents: ags.map((a) => ({ id: a.id, name: a.name, agentType: a.agentType })),
            capabilities: Object.entries(caps.commands || {})
              .filter(([, v]) => Boolean(v))
              .map(([k]) => k),
          };
        }
        const node = await nodeMgr.probe(id, localSnap);
        if (!node) return sendJson(res, 404, { ok: false, error: "节点不存在" }, cors);
        return sendJson(res, 200, { ok: true, node }, cors);
      }
      const nodeActMatch = /^\/v1\/nodes\/([a-zA-Z0-9_-]{2,48})\/activate$/.exec(routePath);
      if (nodeActMatch && req.method === "POST") {
        const node = nodeMgr.setActive(nodeActMatch[1]);
        if (!node) return sendJson(res, 404, { ok: false, error: "节点不存在" }, cors);
        taskMgr.appendAudit({ type: "node:activate", nodeId: node.id });
        return sendJson(res, 200, { ok: true, node }, cors);
      }

      if (routePath === "/v1/providers" && req.method === "GET") {
        const providers = await providerReg.listProviders();
        return sendJson(res, 200, { ok: true, providers }, cors);
      }

      if (routePath === "/v1/tasks" && req.method === "GET") {
        const tasks = taskMgr.listTasks({
          status: urlObj.searchParams.get("status") || undefined,
          sessionId: urlObj.searchParams.get("sessionId") || undefined,
          nodeId: urlObj.searchParams.get("nodeId") || undefined,
        });
        return sendJson(res, 200, { ok: true, tasks }, cors);
      }
      const taskGetMatch = /^\/v1\/tasks\/(task_[a-f0-9]{16})$/.exec(routePath);
      if (taskGetMatch && req.method === "GET") {
        const task = taskMgr.getTask(taskGetMatch[1]);
        if (!task) return sendJson(res, 404, { ok: false, error: "任务不存在" }, cors);
        return sendJson(res, 200, { ok: true, task }, cors);
      }
      const taskCancelMatch = /^\/v1\/tasks\/(task_[a-f0-9]{16})\/cancel$/.exec(routePath);
      if (taskCancelMatch && req.method === "POST") {
        const body = await readJsonBody(req);
        const task = taskMgr.cancelTask(taskCancelMatch[1], body.reason);
        if (!task) return sendJson(res, 404, { ok: false, error: "任务不存在" }, cors);
        return sendJson(res, 200, { ok: true, task }, cors);
      }

      if (routePath === "/v1/audit" && req.method === "GET") {
        const limit = Number(urlObj.searchParams.get("limit") || 100);
        return sendJson(res, 200, { ok: true, entries: taskMgr.listAudit(limit) }, cors);
      }

      if (routePath === "/v1/tokens" && req.method === "GET") {
        return sendJson(res, 200, { ok: true, tokens: tokenStore.list() }, cors);
      }
      if (routePath === "/v1/tokens/issue" && req.method === "POST") {
        const body = await readJsonBody(req);
        const issued = tokenStore.issue({
          label: body.label,
          ttlMs: body.ttlMs,
          scopes: body.scopes,
        });
        taskMgr.appendAudit({
          type: "token:issued",
          tokenId: issued.record.id,
          label: issued.record.label,
        });
        // Return the one-time raw scoped token directly (record is already sanitized; tokenHash is excluded in list()).
        const outBuf = Buffer.from(
          JSON.stringify({ ok: true, token: issued.token, record: issued.record }),
          "utf8",
        );
        res.writeHead(201, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Length": String(outBuf.length),
          ...cors,
        });
        return res.end(outBuf);
      }
      if (routePath === "/v1/tokens/revoke" && req.method === "POST") {
        const body = await readJsonBody(req);
        const ok = tokenStore.revoke(body.id || body.token);
        taskMgr.appendAudit({ type: "token:revoked", target: body.id || "token", ok });
        return sendJson(res, 200, { ok }, cors);
      }

      if (routePath === "/v1/sessions" && req.method === "GET") {
        const env = urlObj.searchParams.get("environment") || undefined;
        const sessions = await sessionMgr.listSessions({ environment: env });
        return sendJson(res, 200, { ok: true, sessions }, cors);
      }
      if (routePath === "/v1/sessions" && req.method === "POST") {
        const body = await readJsonBody(req);
        if (body.canvasContext) {
          latestCanvasContext = { ...body.canvasContext, updatedAt: Date.now() };
          delete latestCanvasContext.screenshot;
        }
        const created = await sessionMgr.createSession(body);
        return sendJson(res, 201, { ok: true, ...created }, cors);
      }
      const sessMsgMatch = /^\/v1\/sessions\/([a-zA-Z0-9:_-]{4,128})\/messages$/.exec(routePath);
      if (sessMsgMatch && req.method === "POST") {
        const body = await readJsonBody(req);
        if (body.canvasContext) {
          latestCanvasContext = { ...body.canvasContext, updatedAt: Date.now() };
          delete latestCanvasContext.screenshot;
        }
        const result = await sessionMgr.sendMessage(
          decodeURIComponent(sessMsgMatch[1]),
          body,
        );
        return sendJson(res, 200, { ok: true, ...result }, cors);
      }
      const sessStatusMatch = /^\/v1\/sessions\/([a-zA-Z0-9:_-]{4,128})\/status$/.exec(routePath);
      if (sessStatusMatch && req.method === "GET") {
        const st = await sessionMgr.getSessionStatus(
          decodeURIComponent(sessStatusMatch[1]),
          { environment: urlObj.searchParams.get("environment") || undefined },
        );
        return sendJson(res, 200, { ok: true, status: st }, cors);
      }
      const sessDetailMatch = /^\/v1\/sessions\/([a-zA-Z0-9:_-]{4,128})$/.exec(routePath);
      if (sessDetailMatch && req.method === "GET") {
        const detail = await sessionMgr.getSessionDetail(
          decodeURIComponent(sessDetailMatch[1]),
          {
            environment: urlObj.searchParams.get("environment") || undefined,
            limit: urlObj.searchParams.get("limit") || 40,
          },
        );
        return sendJson(res, 200, { ok: true, ...detail }, cors);
      }

      if (routePath === "/v1/canvas/context" && req.method === "POST") {
        const body = await readJsonBody(req);
        let screenshotArtifactId = latestCanvasContext?.screenshotArtifactId || null;
        if (typeof body.screenshot === "string" && body.screenshot.startsWith("data:image/png")) {
          try {
            const art = artifactMgr.saveFromInput({
              name: "canvas-snapshot.png",
              type: "png",
              dataUrl: body.screenshot,
              sessionId: body.sessionId || "",
              source: "canvas-context",
            });
            screenshotArtifactId = art.id;
          } catch {}
        }
        latestCanvasContext = {
          ...body,
          screenshot: undefined,
          screenshotArtifactId,
          updatedAt: Date.now(),
        };
        return sendJson(
          res,
          200,
          { ok: true, screenshotArtifactId, updatedAt: latestCanvasContext.updatedAt },
          cors,
        );
      }
      if (routePath === "/v1/canvas/context" && req.method === "GET") {
        return sendJson(res, 200, { ok: true, context: latestCanvasContext }, cors);
      }
      if (routePath === "/v1/canvas/export-result" && req.method === "POST") {
        const body = await readJsonBody(req);
        let artifact = null;
        if (body.saveArtifact !== false && (body.dataBase64 || body.text || body.dataUrl)) {
          artifact = artifactMgr.saveFromInput({
            name: body.filename || `canvas-export.${body.format || "png"}`,
            type: body.format === "json" ? "latex" : body.format,
            mimeType: body.mimeType,
            dataBase64: body.dataBase64,
            dataUrl: body.dataUrl,
            text: body.text,
            sessionId: body.sessionId || "",
            source: "canvas-export",
          });
          emitEvent("artifact:added", artifact);
        }
        latestExportResult = {
          format: body.format || "png",
          filename: body.filename || "",
          artifactId: artifact?.id || null,
          updatedAt: Date.now(),
        };
        return sendJson(res, 200, { ok: true, artifact, exportResult: latestExportResult }, cors);
      }

      if (routePath === "/v1/actions" && req.method === "GET") {
        const items = actionQueue.list({
          sessionId: urlObj.searchParams.get("sessionId") || undefined,
          status: urlObj.searchParams.get("status") || undefined,
        });
        return sendJson(res, 200, { ok: true, actions: items }, cors);
      }
      if (routePath === "/v1/actions/enqueue" && req.method === "POST") {
        const body = await readJsonBody(req);
        const batch = actionQueue.enqueue(body);
        return sendJson(res, 201, { ok: true, action: batch }, cors);
      }
      const actDecMatch = /^\/v1\/actions\/(act_[a-f0-9]{16})\/decision$/.exec(routePath);
      if (actDecMatch && req.method === "POST") {
        const body = await readJsonBody(req);
        const updated = actionQueue.decide(actDecMatch[1], body.decision, body);
        if (!updated) return sendJson(res, 404, { ok: false, error: "未找到待确认操作" }, cors);
        taskMgr.appendAudit({
          type: `action:${body.decision}`,
          batchId: updated.id,
          sessionId: updated.sessionId,
          summary: updated.summary,
          note: body.note,
        });
        if (updated.sessionId) {
          const linked = taskMgr.listTasks({ sessionId: updated.sessionId })[0];
          if (linked) {
            taskMgr.transition(
              linked.taskId,
              body.decision === "rejected" ? "cancelled" : "succeeded",
              { note: body.note },
            );
          }
        }
        return sendJson(res, 200, { ok: true, action: updated }, cors);
      }

      if (routePath === "/v1/artifacts" && req.method === "GET") {
        const list = artifactMgr.list({
          sessionId: urlObj.searchParams.get("sessionId") || undefined,
          type: urlObj.searchParams.get("type") || undefined,
        });
        return sendJson(res, 200, { ok: true, artifacts: list }, cors);
      }
      if (routePath === "/v1/artifacts" && req.method === "POST") {
        const body = await readJsonBody(req, 70 * 1024 * 1024);
        const entry = body.importPath
          ? artifactMgr.importFromConfinedPath(body.importPath, body)
          : artifactMgr.saveFromInput(body);
        emitEvent("artifact:added", entry);
        return sendJson(res, 201, { ok: true, artifact: entry }, cors);
      }
      const artContentMatch = /^\/v1\/artifacts\/(art_[a-f0-9]{16})\/content$/.exec(routePath);
      if (artContentMatch && req.method === "GET") {
        const data = artifactMgr.readContent(artContentMatch[1]);
        if (!data) return sendJson(res, 404, { ok: false, error: "产物不存在" }, cors);
        res.writeHead(200, {
          "Content-Type": data.mimeType,
          "Cache-Control": "no-store",
          "Content-Length": String(data.buffer.length),
          ...data.extraHeaders,
          ...cors,
        });
        return res.end(data.buffer);
      }
      const artDelMatch = /^\/v1\/artifacts\/(art_[a-f0-9]{16})$/.exec(routePath);
      if (artDelMatch && req.method === "DELETE") {
        const ok = artifactMgr.remove(artDelMatch[1]);
        if (!ok) return sendJson(res, 404, { ok: false, error: "产物不存在" }, cors);
        return sendJson(res, 200, { ok: true }, cors);
      }

      if (routePath === "/v1/mcp/tools" && req.method === "GET") {
        return sendJson(res, 200, { ok: true, tools: mcpExecutor.MCP_TOOLS }, cors);
      }
      if (routePath === "/v1/mcp/config" && req.method === "GET") {
        return sendJson(
          res,
          200,
          {
            ok: true,
            stdioConfig: {
              name: "excalidraw-mathboard",
              command: "node",
              args: [path.resolve(__dirname, "mcp-server.cjs")],
              env: {
                ORCA_BRIDGE_URL: `http://127.0.0.1:${httpPort}`,
                ORCA_BRIDGE_DATA_DIR: dataDir,
              },
            },
          },
          cors,
        );
      }
      if (routePath === "/mcp" && req.method === "POST") {
        const body = await readJsonBody(req);
        const rpcRes = await mcpExecutor.handleJsonRpc(body, {
          sessionId: urlObj.searchParams.get("sessionId") || "",
          source: "mcp-server",
        });
        if (!rpcRes) {
          res.writeHead(204, { ...cors });
          return res.end();
        }
        return sendJson(res, 200, rpcRes, cors);
      }

      return sendJson(res, 404, { ok: false, error: "未知 Orca Bridge 接口" }, cors);
    } catch (err) {
      const status = err instanceof SecurityError ? err.status : Number(err.status) || 500;
      return sendJson(
        res,
        status,
        {
          ok: false,
          code: err.code || "INTERNAL_ERROR",
          error: err.message || "服务处理失败",
        },
        cors,
      );
    }
  }

  let httpServer = null;
  let httpsServer = null;

  async function start() {
    httpServer = http.createServer((req, res) => {
      handleRequest(req, res).catch(() => {
        if (!res.writableEnded) res.destroy();
      });
    });
    const httpHost = opts.httpHost ?? process.env.ORCA_BRIDGE_HOST ?? "127.0.0.1";
    await new Promise((resolve, reject) => {
      httpServer.once("error", reject);
      httpServer.listen(httpPort, httpHost, () => {
        httpPort = httpServer.address().port;
        resolve();
      });
    });

    if (tlsCreds && httpsPort >= 0 && opts.tls !== false && !opts.disableHttps) {
      httpsServer = https.createServer(
        { key: tlsCreds.key, cert: tlsCreds.cert },
        (req, res) => {
          handleRequest(req, res).catch(() => {
            if (!res.writableEnded) res.destroy();
          });
        },
      );
      const httpsHost =
        opts.httpsHost ?? process.env.ORCA_BRIDGE_HTTPS_HOST ?? "0.0.0.0";
      await new Promise((resolve, reject) => {
        httpsServer.once("error", reject);
        httpsServer.listen(httpsPort, httpsHost, () => {
          httpsPort = httpsServer.address().port;
          resolve();
        });
      });
    }

    return {
      httpPort,
      httpsPort: httpsServer ? httpsPort : 0,
      dataDir,
      token: tokenInfo.token,
    };
  }

  async function stop() {
    for (const c of sseClients) {
      try {
        c.end();
      } catch {}
    }
    sseClients.clear();
    await Promise.all([
      httpServer ? new Promise((r) => httpServer.close(r)) : Promise.resolve(),
      httpsServer ? new Promise((r) => httpsServer.close(r)) : Promise.resolve(),
    ]);
  }

  return {
    start,
    stop,
    dataDir,
    get token() {
      return tokenInfo.token;
    },
    get ports() {
      return {
        httpPort,
        httpsPort: httpsServer ? httpsPort : 0,
      };
    },
    cli,
    taskMgr,
    nodeMgr,
    providerReg,
    tokenStore,
    agentMgr,
    mathRegistry,
    artifactMgr,
    actionQueue,
    sessionMgr,
    mcpExecutor,
  };
}

module.exports = {
  createOrcaBridge,
};

if (require.main === module) {
  const bridge = createOrcaBridge();
  bridge
    .start()
    .then(({ httpPort, httpsPort }) => {
      console.log(
        `[orca-bridge] HTTP http://127.0.0.1:${httpPort}` +
          (httpsPort ? ` | HTTPS https://0.0.0.0:${httpsPort}` : ""),
      );
    })
    .catch((err) => {
      console.error("[orca-bridge] failed to start:", err);
      process.exit(1);
    });
}
