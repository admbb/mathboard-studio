const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { SecurityError } = require("./security.cjs");

const ALLOWED_OPS = new Set([
  "insert_formula",
  "draw_geometry",
  "insert_geometry",
  "insert_graph",
  "insert_image",
  "insert_interactive",
  "create_page",
  "modify_object",
  "insert_courseware",
  "export_canvas",
  "propose_canvas_changes",
]);

function validateOperation(op) {
  if (!op || typeof op !== "object") return null;
  let tool = String(op.tool || op.type || op.action || "").trim();
  if (!ALLOWED_OPS.has(tool)) return null;
  if (tool === "insert_geometry") tool = "draw_geometry";
  const args = op.args && typeof op.args === "object" ? op.args : op.payload && typeof op.payload === "object" ? op.payload : op;
  const metaV2 = {
    operationId:
      typeof op.operationId === "string" && op.operationId
        ? op.operationId
        : "op_" + crypto.randomBytes(8).toString("hex"),
    ...(op.taskId ? { taskId: String(op.taskId) } : {}),
    ...(op.documentId ? { documentId: String(op.documentId) } : {}),
    ...(op.pageId ? { pageId: String(op.pageId) } : {}),
    ...(Number.isInteger(op.baseRevision) ? { baseRevision: op.baseRevision } : {}),
    ...(op.expectedElementVersions && typeof op.expectedElementVersions === "object"
      ? { expectedElementVersions: op.expectedElementVersions }
      : {}),
  };
  if (tool === "insert_formula") {
    const latex = String(args.latex || "").trim();
    if (!latex || latex.length > 20000) return null;
    return {
      ...metaV2,
      tool,
      args: {
        latex,
        x: Number.isFinite(Number(args.x)) ? Number(args.x) : undefined,
        y: Number.isFinite(Number(args.y)) ? Number(args.y) : undefined,
        label: args.label ? String(args.label).slice(0, 80) : undefined,
      },
    };
  }
  if (tool === "draw_geometry") {
    const primitives = Array.isArray(args.primitives) ? args.primitives : [];
    if (!primitives.length || primitives.length > 200) return null;
    return {
      ...metaV2,
      tool,
      args: {
        title: args.title ? String(args.title).slice(0, 80) : "几何构造",
        primitives,
      },
    };
  }
  if (tool === "insert_graph") {
    const expr = String(args.expression || args.expr || args.fn || "x^2").slice(0, 400);
    return {
      ...metaV2,
      tool,
      args: {
        expression: expr,
        title: String(args.title || `函数图像 ${expr}`).slice(0, 80),
        domain: Array.isArray(args.domain) ? args.domain.slice(0, 2) : [-10, 10],
        primitives: Array.isArray(args.primitives) ? args.primitives : undefined,
      },
    };
  }
  if (tool === "insert_image") {
    return {
      ...metaV2,
      tool: "insert_courseware",
      args: {
        title: String(args.title || "AI 图像").slice(0, 80),
        kind: String(args.kind || "png") === "svg" ? "svg" : "png",
        artifactId: args.artifactId ? String(args.artifactId).slice(0, 64) : undefined,
        url: args.url ? String(args.url).slice(0, 4096) : undefined,
        width: Number.isFinite(Number(args.width)) ? Number(args.width) : undefined,
        height: Number.isFinite(Number(args.height)) ? Number(args.height) : undefined,
      },
    };
  }
  if (tool === "insert_interactive") {
    const kind = ["html", "video", "geogebra", "web"].includes(args.kind)
      ? args.kind === "geogebra"
        ? "html"
        : args.kind
      : "html";
    return {
      ...metaV2,
      tool: "insert_courseware",
      args: {
        title: String(args.title || "交互教学实验").slice(0, 80),
        kind,
        artifactId: args.artifactId ? String(args.artifactId).slice(0, 64) : undefined,
        url: args.url ? String(args.url).slice(0, 4096) : undefined,
        html: typeof args.html === "string" ? args.html.slice(0, 2 * 1024 * 1024) : undefined,
        width: Number.isFinite(Number(args.width)) ? Number(args.width) : undefined,
        height: Number.isFinite(Number(args.height)) ? Number(args.height) : undefined,
      },
    };
  }
  if (tool === "create_page") {
    return {
      ...metaV2,
      tool,
      args: {
        title: args.title ? String(args.title).slice(0, 80) : "AI 新增页面",
        paper: ["空白", "横线", "方格", "点阵"].includes(args.paper)
          ? args.paper
          : "空白",
        format: args.format ? String(args.format).slice(0, 24) : "A4",
        landscape: Boolean(args.landscape),
      },
    };
  }
  if (tool === "modify_object") {
    const targetId = String(args.targetId || args.id || "").trim();
    if (!targetId || targetId.length > 128) return null;
    const patch = args.patch && typeof args.patch === "object" ? args.patch : {};
    return {
      ...metaV2,
      tool,
      args: { targetId, patch },
    };
  }
  if (tool === "insert_courseware") {
    const title = String(args.title || "教学课件").slice(0, 80);
    const kind = ["html", "video", "svg", "png", "pdf", "web"].includes(args.kind)
      ? args.kind
      : "html";
    return {
      ...metaV2,
      tool,
      args: {
        title,
        kind,
        artifactId: args.artifactId ? String(args.artifactId).slice(0, 64) : undefined,
        url: args.url ? String(args.url).slice(0, 4096) : undefined,
        html: typeof args.html === "string" ? args.html.slice(0, 2 * 1024 * 1024) : undefined,
        width: Number.isFinite(Number(args.width)) ? Number(args.width) : undefined,
        height: Number.isFinite(Number(args.height)) ? Number(args.height) : undefined,
      },
    };
  }
  if (tool === "export_canvas") {
    const format = ["png", "svg", "json", "pdf"].includes(args.format)
      ? args.format
      : "png";
    return {
      ...metaV2,
      tool,
      args: {
        format,
        saveArtifact: args.saveArtifact !== false,
      },
    };
  }
  if (tool === "propose_canvas_changes") {
    const inner = Array.isArray(args.operations) ? args.operations : [];
    const ops = inner.map(validateOperation).filter(Boolean);
    if (!ops.length) return null;
    return {
      ...metaV2,
      tool: ops[0].tool,
      args: ops[0].args,
      batchOperations: ops,
    };
  }
  return null;
}

function extractCanvasActionBlocks(text) {
  const blocks = [];
  const raw = String(text || "");
  const re = /```excalidraw-actions\s*([\s\S]*?)```/gi;
  let m;
  while ((m = re.exec(raw)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const opsRaw = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.operations)
          ? parsed.operations
          : [parsed];
      const operations = opsRaw.map(validateOperation).filter(Boolean);
      if (operations.length) {
        // Strip randomly generated operationIds when computing dedup hash so
        // repeated session reads don't re-enqueue the exact same assistant reply.
        const stablePayload = operations.map(({ operationId: _genId, ...rest }) => rest);
        blocks.push({
          summary: String(parsed?.summary || `AI 建议执行 ${operations.length} 项画布操作`).slice(0, 140),
          operations,
          hash: crypto
            .createHash("sha256")
            .update(JSON.stringify(stablePayload))
            .digest("hex"),
        });
      }
    } catch {}
  }
  return blocks;
}

function formatCanvasSummary(ctx) {
  if (!ctx || typeof ctx !== "object") return "无画布上下文。";
  const parts = [];
  const page = ctx.page || {};
  parts.push(
    `- 模式: ${ctx.mode === "a4" ? "独立 A4 笔记" : "无限画布"}` +
      (page.title ? ` | 标题: ${page.title}` : "") +
      (page.pageNumber ? ` | 第 ${page.pageNumber}/${page.totalPages || "?"} 页` : ""),
  );
  if (Array.isArray(ctx.selection) && ctx.selection.length) {
    parts.push(
      `- 当前选中(${ctx.selection.length}): ` +
        ctx.selection
          .slice(0, 10)
          .map((s) => `[${s.id}] ${s.kind}${s.latex ? ` LaTeX="${s.latex}"` : ""}${s.text ? ` Text="${s.text}"` : ""}`)
          .join("; "),
    );
  }
  if (Array.isArray(ctx.formulas) && ctx.formulas.length) {
    parts.push(
      `- 页面公式(${ctx.formulas.length}): ` +
        ctx.formulas
          .slice(0, 12)
          .map((f) => `[${f.id}] ${f.latex}`)
          .join(" | "),
    );
  }
  if (Array.isArray(ctx.texts) && ctx.texts.length) {
    parts.push(
      `- 页面文本(${ctx.texts.length}): ` +
        ctx.texts
          .slice(0, 12)
          .map((t) => `[${t.id}] ${t.text}`)
          .join(" | "),
    );
  }
  parts.push(
    `- 元素统计: 手写笔迹 ${ctx.inkCount || 0} 笔, 图形 ${(ctx.shapes || []).length}, 图片 ${(ctx.images || []).length}, 交互对象 ${(ctx.interactiveObjects || []).length}`,
  );
  return parts.join("\n");
}

function composeMathPrompt({
  userPrompt,
  mathAgent,
  canvasContext,
  screenshotArtifact,
}) {
  const sections = [];
  if (mathAgent?.systemPrompt) {
    sections.push(`[教学角色: ${mathAgent.name}]\n${mathAgent.systemPrompt}`);
  }
  if (canvasContext) {
    sections.push(`[当前画布上下文]\n${formatCanvasSummary(canvasContext)}`);
  }
  if (screenshotArtifact) {
    sections.push(
      `[页面截图产物]\n已捕获当前页面 PNG 截图 (artifactId=${screenshotArtifact.id}, sha256=${screenshotArtifact.sha256.slice(0, 12)})，可结合画布元素编号完成定位与批注。`,
    );
  }
  sections.push(
    `[画布操作约定]\n如果需要向白板插入公式、几何图、页面、修改对象或交互课件，请优先调用已连接的 Excalidraw MCP Server 工具，或在回复末尾输出 \`\`\`excalidraw-actions\`\`\` JSON 代码块（格式 {"summary":"...","operations":[{"tool":"insert_formula","args":{"latex":"..."}}]}），系统会在教师确认预览后再应用到画布。`,
  );
  sections.push(`[教师请求]\n${userPrompt}`);
  return sections.join("\n\n");
}

function createSessionManager({ dataDir, cli, registry, artifacts, actionQueue, taskMgr, onEvent }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const sessionsFile = path.join(dataDir, "sessions.json");
  const seenActionHashes = new Set();

  function loadSessions() {
    try {
      if (!fs.existsSync(sessionsFile)) return [];
      const arr = JSON.parse(fs.readFileSync(sessionsFile, "utf8"));
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function saveSessions(rows) {
    const tmp = sessionsFile + ".tmp." + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(rows, null, 2));
    fs.renameSync(tmp, sessionsFile);
  }

  function upsertSession(rec) {
    const rows = loadSessions();
    const cleanId = cli.helpers.bareSessionId(rec.id);
    const idx = rows.findIndex((r) => cli.helpers.bareSessionId(r.id) === cleanId);
    if (idx >= 0) {
      rows[idx] = { ...rows[idx], ...rec, updatedAt: Date.now() };
    } else {
      rows.unshift({ ...rec, createdAt: rec.createdAt || Date.now(), updatedAt: Date.now() });
    }
    if (rows.length > 100) rows.length = 100;
    saveSessions(rows);
    return rows[idx >= 0 ? idx : 0];
  }

  function ingestAssistantMessages(sessionId, entries) {
    const createdBatches = [];
    for (const entry of entries || []) {
      if (entry?.role !== "assistant" || !entry?.text) continue;
      const blocks = extractCanvasActionBlocks(entry.text);
      for (const blk of blocks) {
        const dedupKey = `${cli.helpers.bareSessionId(sessionId)}:${blk.hash}`;
        if (seenActionHashes.has(dedupKey)) continue;
        seenActionHashes.add(dedupKey);
        const batch = actionQueue.enqueue({
          sessionId: cli.helpers.bareSessionId(sessionId),
          source: "assistant-reply",
          summary: blk.summary,
          operations: blk.operations,
        });
        createdBatches.push(batch);
      }
    }
    return createdBatches;
  }

  function captureContextScreenshot(canvasContext, sessionId) {
    const shot = canvasContext?.screenshot;
    if (!shot || typeof shot !== "string" || !shot.startsWith("data:image/png")) {
      return null;
    }
    try {
      const entry = artifacts.saveFromInput({
        name: "canvas-context.png",
        type: "png",
        dataUrl: shot,
        sessionId: sessionId || "",
        source: "canvas-context",
      });
      return entry;
    } catch {
      return null;
    }
  }

  async function listSessions({ environment } = {}) {
    const localRows = loadSessions();
    const liveAgents = await cli.listAgents(environment).catch(() => []);
    const byId = new Map();

    for (const r of localRows) {
      const cleanId = cli.helpers.bareSessionId(r.id);
      byId.set(cleanId, { ...r, id: cleanId, orcaSessionId: cleanId });
    }
    for (const live of liveAgents) {
      const id = cli.helpers.bareSessionId(live.orcaSessionId);
      if (!id) continue;
      const prev = byId.get(id);
      byId.set(id, {
        ...(prev || {}),
        id,
        orcaSessionId: live.orcaSessionId,
        agentId: live.agent || prev?.agentId || "codex",
        mathAgentId: prev?.mathAgentId || "MathText",
        kind: live.kind || prev?.kind || "chat",
        state: live.state || prev?.state || "done",
        title: live.title || prev?.title || live.workspace || "Orca 会话",
        workspace: live.workspace || prev?.workspace || "",
        environment: environment || prev?.environment || "local",
        lastAssistantMessage:
          live.lastAssistantMessage || prev?.lastAssistantMessage || "",
        updatedAt: Math.max(Number(live.updatedAt || 0), Number(prev?.updatedAt || 0)),
        canContinue: (live.kind || prev?.kind || "chat") === "chat",
      });
    }

    return [...byId.values()].sort(
      (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
    );
  }

  async function createSession(payload = {}) {
    const mathAgent = registry.get(payload.mathAgentId) || registry.get("MathText");
    const agentId = String(
      payload.agentId || mathAgent?.defaultOrcaAgent || "codex",
    ).trim();
    const userPrompt = String(payload.prompt || "").trim();
    if (!userPrompt) {
      throw new SecurityError("请输入数学任务内容或选择快捷任务", 400, "EMPTY_PROMPT");
    }
    const environment = payload.environment || "local";
    const task = taskMgr?.createTask({
      nodeId: payload.nodeId || "local",
      agentId,
      roleId: mathAgent?.id || "MathText",
      prompt: userPrompt,
      documentId: payload.canvasContext?.documentId || "",
      pageId: payload.canvasContext?.page?.id || "",
      baseRevision: Number(payload.canvasContext?.baseRevision || 0),
      status: "queued",
    });
    const screenshotArtifact = captureContextScreenshot(payload.canvasContext, "");
    const composed = composeMathPrompt({
      userPrompt,
      mathAgent,
      canvasContext: payload.canvasContext,
      screenshotArtifact,
    });

    taskMgr?.transition(task?.taskId, "dispatched");
    let launchRes;
    try {
      launchRes = await cli.launchAgent({
        agent: agentId,
        worktree: payload.worktree,
        prompt: composed,
        model: payload.model,
        effort: payload.effort,
        surface: "chat",
        environment,
      });
    } catch (err) {
      if (task?.taskId) {
        taskMgr?.markUnknown(task.taskId, err?.message || "Agent 分发响应未知");
      }
      throw err;
    }

    const outcome = launchRes.launch?.outcome || launchRes.outcome || {};
    const rawHandle =
      launchRes.orcaSessionId ||
      launchRes.launch?.orcaSessionId ||
      outcome.orcaSessionId ||
      outcome.sessionId ||
      outcome.handle ||
      launchRes.sessionId ||
      launchRes.id ||
      launchRes.agentTerminalHandle ||
      "pending_" + crypto.randomBytes(6).toString("hex");

    const sessionId = cli.helpers.bareSessionId(rawHandle);
    const kind =
      outcome.kind === "terminal" || String(rawHandle).startsWith("term_")
        ? "terminal"
        : "chat";
    if (task?.taskId) {
      taskMgr?.transition(task.taskId, "running", { sessionId });
    }

    const session = upsertSession({
      id: sessionId,
      orcaSessionId: sessionId,
      taskId: task?.taskId || null,
      agentId,
      mathAgentId: mathAgent?.id || "MathText",
      kind,
      model: payload.model || "",
      effort: payload.effort || "",
      environment,
      title: userPrompt.slice(0, 48),
      state: "working",
      canContinue: kind === "chat",
      localMessages: [
        {
          kind: "message",
          role: "user",
          text: userPrompt,
          createdAt: Date.now(),
        },
      ],
    });

    onEvent?.("session:status", {
      sessionId,
      taskId: task?.taskId || null,
      state: session.state,
    });

    if (kind === "chat" && payload.waitAsync !== false && !sessionId.startsWith("pending_")) {
      watchSessionUntilSettled(sessionId, environment, task?.taskId || null);
    }

    return {
      session,
      task: task ? taskMgr.getTask(task.taskId) : null,
      launch: launchRes,
      screenshotArtifactId: screenshotArtifact?.id || null,
    };
  }

  function watchSessionUntilSettled(sessionId, environment, taskId) {
    let attempts = 0;
    const maxAttempts = 60;
    const step = async () => {
      attempts += 1;
      try {
        const readRes = await cli.readAgent(sessionId, { limit: 40, environment }).catch(() => null);
        const entries = Array.isArray(readRes?.entries) ? readRes.entries : [];
        const hasAssistant = entries.some((e) => e?.role === "assistant" && String(e?.text || "").trim());
        const rawState = String(readRes?.state || "");
        const stillBusy = ["working", "running", "in_progress", "queued"].includes(rawState);
        if (hasAssistant || (!stillBusy && rawState && rawState !== "unknown")) {
          const newBatches = ingestAssistantMessages(sessionId, entries);
          const finalState =
            newBatches.length > 0
              ? "waiting_confirm"
              : rawState || (hasAssistant ? "done" : "working");
          const lastAssistant = [...entries]
            .reverse()
            .find((e) => e.role === "assistant")?.text;
          upsertSession({
            id: sessionId,
            orcaSessionId: readRes?.orcaSessionId || sessionId,
            state: finalState,
            lastAssistantMessage: lastAssistant || "",
          });
          if (taskId && taskMgr) {
            if (finalState === "waiting_confirm") {
              taskMgr.transition(taskId, "waiting_approval", {
                operations: newBatches.flatMap((b) => b.operations || []),
              });
            } else if (finalState === "done" || hasAssistant) {
              taskMgr.transition(taskId, "succeeded");
            }
          }
          onEvent?.("session:status", { sessionId, taskId, state: finalState });
          for (const b of newBatches) onEvent?.("action:pending", b);
          if (!stillBusy) return;
        }
      } catch {}
      if (attempts < maxAttempts) {
        const t = setTimeout(step, 1500);
        if (typeof t.unref === "function") t.unref();
      }
    };
    const t0 = setTimeout(step, 1200);
    if (typeof t0.unref === "function") t0.unref();
  }

  async function pollWaitAndSync(sessionId, requestId, environment) {
    try {
      const waitRes = await cli.waitAgent(requestId, {
        timeoutSec: 180,
        environment,
      });
      const readRes = await cli.readAgent(sessionId, { limit: 40, environment }).catch(() => null);
      const entries = Array.isArray(readRes?.entries) ? readRes.entries : [];
      const newBatches = ingestAssistantMessages(sessionId, entries);
      const lastAssistant = [...entries]
        .reverse()
        .find((e) => e.role === "assistant")?.text;

      const finalState =
        newBatches.length > 0
          ? "waiting_confirm"
          : waitRes.ok
            ? readRes?.state || "done"
            : waitRes.exitCode === 2
              ? "timed_out"
              : "error";

      const curSession = loadSessions().find(
        (r) => cli.helpers.bareSessionId(r.id) === cli.helpers.bareSessionId(sessionId),
      );
      if (curSession?.taskId && taskMgr) {
        if (finalState === "waiting_confirm") {
          taskMgr.transition(curSession.taskId, "waiting_approval", {
            operations: newBatches.flatMap((b) => b.operations || []),
          });
        } else if (finalState === "timed_out") {
          taskMgr.markUnknown(curSession.taskId, "等待 Agent 响应超时，请核实后再试，切勿重复发送");
        } else if (finalState === "error") {
          taskMgr.transition(curSession.taskId, "failed", {
            error: waitRes.error?.message || "Agent 执行失败",
          });
        } else {
          taskMgr.transition(curSession.taskId, "succeeded");
        }
      }

      upsertSession({
        id: sessionId,
        state: finalState,
        lastAssistantMessage: lastAssistant || "",
        lastError: waitRes.ok ? null : waitRes.error?.message || "等待回复超时或失败",
      });
      onEvent?.("session:status", { sessionId, state: finalState });
      for (const batch of newBatches) {
        onEvent?.("action:pending", batch);
      }
    } catch (err) {
      upsertSession({
        id: sessionId,
        state: "error",
        lastError: err.message || "任务执行异常",
      });
      onEvent?.("session:status", { sessionId, state: "error" });
    }
  }

  async function sendMessage(rawSessionId, payload = {}) {
    const sessionId = cli.helpers.bareSessionId(rawSessionId);
    if (!sessionId) {
      throw new SecurityError("Session ID 不能为空", 400, "INVALID_SESSION");
    }
    const existing = loadSessions().find(
      (r) => cli.helpers.bareSessionId(r.id) === sessionId,
    );
    const environment = payload.environment || existing?.environment || "local";
    const mathAgent =
      registry.get(payload.mathAgentId || existing?.mathAgentId) ||
      registry.get("MathText");

    const userPrompt = String(payload.prompt || payload.text || "").trim();
    if (!userPrompt) {
      throw new SecurityError("消息内容不能为空", 400, "EMPTY_PROMPT");
    }
    const screenshotArtifact = captureContextScreenshot(
      payload.canvasContext,
      sessionId,
    );
    const composed = payload.canvasContext
      ? composeMathPrompt({
          userPrompt,
          mathAgent,
          canvasContext: payload.canvasContext,
          screenshotArtifact,
        })
      : userPrompt;

    const sendRes =
      existing?.kind === "terminal" && typeof cli.sendOrchestration === "function"
        ? await cli.sendOrchestration(sessionId, composed)
        : await cli.sendAgent(sessionId, composed, {
            now: Boolean(payload.now),
            retryRequestId: payload.retryRequestId,
            environment,
          });
    const requestId = sendRes.requestId || sendRes.id || null;

    const prevLocal = existing?.localMessages || [];
    const session = upsertSession({
      id: sessionId,
      orcaSessionId: sessionId,
      agentId: payload.agentId || existing?.agentId || "codex",
      mathAgentId: mathAgent?.id || "MathText",
      kind: "chat",
      environment,
      title: existing?.title || userPrompt.slice(0, 48),
      state: "working",
      lastRequestId: requestId,
      canContinue: true,
      localMessages: [
        ...prevLocal.slice(-30),
        {
          kind: "message",
          role: "user",
          text: userPrompt,
          createdAt: Date.now(),
        },
      ],
    });

    onEvent?.("session:status", { sessionId, state: "working", requestId });
    if (requestId && payload.waitAsync !== false) {
      pollWaitAndSync(sessionId, requestId, environment);
    }

    return {
      session,
      requestId,
      send: sendRes,
      screenshotArtifactId: screenshotArtifact?.id || null,
    };
  }

  async function getSessionDetail(rawSessionId, { environment, limit = 40 } = {}) {
    const sessionId = cli.helpers.bareSessionId(rawSessionId);
    const stored = loadSessions().find(
      (r) => cli.helpers.bareSessionId(r.id) === sessionId,
    );
    const env = environment || stored?.environment || "local";
    const [readRes, showRes] = await Promise.all([
      cli.readAgent(sessionId, { limit, environment: env }).catch(() => null),
      cli.showAgent(sessionId, env).catch(() => null),
    ]);

    const entries = Array.isArray(readRes?.entries) ? readRes.entries : [];
    const newBatches = ingestAssistantMessages(sessionId, entries);
    for (const b of newBatches) onEvent?.("action:pending", b);

    const pending = actionQueue
      .list({ sessionId })
      .filter((b) => b.status === "pending");

    const liveState =
      pending.length > 0
        ? "waiting_confirm"
        : readRes?.state || showRes?.state || stored?.state || "unknown";

    const updated = upsertSession({
      id: sessionId,
      orcaSessionId: cli.helpers.bareSessionId(readRes?.orcaSessionId || sessionId),
      agentId: readRes?.agent || stored?.agentId || "codex",
      kind: readRes?.kind || stored?.kind || "chat",
      state: liveState,
      environment: env,
    });

    if (stored?.taskId && taskMgr && (liveState === "done" || liveState === "waiting_confirm")) {
      const curTask = taskMgr.getTask(stored.taskId);
      if (curTask && ["created", "queued", "dispatched", "running"].includes(curTask.status)) {
        taskMgr.transition(
          stored.taskId,
          liveState === "waiting_confirm" ? "waiting_approval" : "succeeded",
        );
      }
    }

    const messages = entries.length
      ? entries.map((e, i) => ({
          id: `${sessionId}_${i}`,
          role: e.role || "assistant",
          kind: e.kind || "message",
          text: String(e.text || ""),
        }))
      : (stored?.localMessages || []).map((e, i) => ({
          id: `${sessionId}_local_${i}`,
          role: e.role || "user",
          kind: "message",
          text: String(e.text || ""),
        }));

    return {
      session: updated,
      status: liveState,
      location: showRes,
      messages,
      pendingActions: pending,
      artifacts: artifacts.list({ sessionId }),
    };
  }

  async function getSessionStatus(rawSessionId, { environment } = {}) {
    const detail = await getSessionDetail(rawSessionId, {
      environment,
      limit: 12,
    });
    const last = [...detail.messages].reverse()[0];
    return {
      sessionId: detail.session.id,
      state: detail.status,
      updatedAt: detail.session.updatedAt,
      pendingActionCount: detail.pendingActions.length,
      lastMessagePreview: last ? String(last.text || "").slice(0, 140) : "",
    };
  }

  return {
    listSessions,
    createSession,
    sendMessage,
    getSessionDetail,
    getSessionStatus,
    extractCanvasActionBlocks,
    composeMathPrompt,
  };
}

module.exports = {
  createSessionManager,
  extractCanvasActionBlocks,
  composeMathPrompt,
  validateOperation,
};
