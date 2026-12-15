const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { SecurityError } = require("./security.cjs");

const DEFAULT_TIMEOUT_MS = 20000;

function resolveOrcaBin(explicitBin) {
  if (explicitBin) return explicitBin;
  if (process.env.ORCA_CLI_COMMAND) return process.env.ORCA_CLI_COMMAND;
  if (process.platform === "win32") {
    const installed = path.join(
      process.env.LOCALAPPDATA || "C:\\Users\\csnad\\AppData\\Local",
      "Programs",
      "orca",
      "resources",
      "bin",
      "orca.exe",
    );
    if (fs.existsSync(installed)) return installed;
  }
  return "orca";
}

function assertNoControlChars(val, label) {
  const s = String(val ?? "");
  if (!s || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s)) {
    throw new SecurityError(`${label} 包含非法控制字符`, 400, "INVALID_ARG");
  }
  return s;
}

function assertSafeAgentId(id) {
  const s = String(id || "").trim();
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(s)) {
    throw new SecurityError("Agent ID 格式无效", 400, "INVALID_AGENT");
  }
  return s;
}

function bareSessionId(sessionId) {
  let s = String(sessionId || "").trim();
  s = s.replace(/^orca_session_id:/, "");
  s = s.replace(/^structured-agent-session-/, "");
  if (/^[0-9a-f-]{36}:[0-9a-f-]{36}$/i.test(s)) {
    s = s.split(":")[0];
  }
  return s;
}

function toOrcaSessionArg(sessionId) {
  const s = bareSessionId(sessionId);
  if (!/^[a-zA-Z0-9:_-]{4,128}$/.test(s) || s.startsWith("-")) {
    throw new SecurityError("Orca Session ID 格式无效", 400, "INVALID_SESSION");
  }
  return "orca_session_id:" + s;
}

function assertSafeEnvSelector(env) {
  if (!env) return "";
  const s = String(env).trim();
  if (!/^(?:local|relayed-wsl:[a-zA-Z0-9._:-]+|[a-zA-Z0-9._:-]{1,80})$/.test(s) || s.startsWith("-")) {
    throw new SecurityError("环境选择器格式无效", 400, "INVALID_ENVIRONMENT");
  }
  return s;
}

function assertSafeWorktreeSelector(sel) {
  if (!sel) return "";
  const s = assertNoControlChars(String(sel).trim(), "Worktree");
  if (s.length > 320 || s.startsWith("-") || /[\r\n]/.test(s)) {
    throw new SecurityError("Worktree 选择器格式无效", 400, "INVALID_WORKTREE");
  }
  return s;
}

function assertSafeModelId(model) {
  if (!model) return "";
  const s = String(model).trim();
  if (!/^[a-zA-Z0-9._:/-]{1,120}$/.test(s) || s.startsWith("-")) {
    throw new SecurityError("Model ID 格式无效", 400, "INVALID_MODEL");
  }
  return s;
}

const ALLOWED_EFFORTS = new Set([
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
  "off",
  "minimal",
]);

function assertSafeEffort(effort) {
  if (!effort) return "";
  const s = String(effort).trim().toLowerCase();
  if (!ALLOWED_EFFORTS.has(s)) {
    throw new SecurityError("Effort 级别不受支持", 400, "INVALID_EFFORT");
  }
  return s;
}

function assertSafeRequestId(requestId) {
  const s = String(requestId || "").trim();
  if (!/^[a-zA-Z0-9._:-]{4,128}$/.test(s) || s.startsWith("-")) {
    throw new SecurityError("Request ID 格式无效", 400, "INVALID_REQUEST_ID");
  }
  return s;
}

const WHITELIST_PATTERNS = [
  ["--version"],
  ["status", "--json"],
  ["agent", "--help"],
  ["agent", "installed", "--json"],
  ["agent", "models"],
  ["agent", "list"],
  ["agent", "show"],
  ["agent", "read"],
  ["agent", "launch"],
  ["agent", "send"],
  ["agent", "wait"],
  ["account", "list"],
  ["worktree", "list"],
  ["worktree", "ps"],
  ["worktree", "current"],
  ["mcp", "list"],
  ["host", "list"],
  ["environment", "list"],
  ["search"],
  ["artifacts", "list"],
  ["orchestration", "send"],
  ["orchestration", "status"],
];

function classifyAgentType(item = {}) {
  const id = String(item.id || item.agentId || "").toLowerCase();
  const kind = String(item.kind || item.surface || "").toLowerCase();
  if (kind.includes("bot") || id.endsWith("-bot") || id === "bot") return "bot";
  if (item.remote || item.paired || String(item.environment || "").startsWith("relayed-")) {
    return "paired_remote";
  }
  if (kind.includes("terminal") || ["copilot"].includes(id)) {
    return "terminal_cli";
  }
  return "structured_chat";
}

function validateCommandArgs(args) {
  if (!Array.isArray(args) || args.length === 0) {
    throw new SecurityError("Orca CLI 命令参数不能为空", 403, "COMMAND_NOT_ALLOWED");
  }
  const clean = args.map((a) => String(a));
  const matched = WHITELIST_PATTERNS.some((prefix) =>
    prefix.every((token, idx) => clean[idx] === token),
  );
  if (!matched) {
    throw new SecurityError(
      `命令不在 Orca Bridge 安全白名单中: ${clean.slice(0, 3).join(" ")}`,
      403,
      "COMMAND_NOT_ALLOWED",
    );
  }
  return clean;
}

function defaultRunner(bin, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(
      bin,
      args,
      {
        shell: false,
        windowsHide: true,
        timeout: opts.timeoutMs || DEFAULT_TIMEOUT_MS,
        maxBuffer: 8 * 1024 * 1024,
        cwd: opts.cwd || process.cwd(),
      },
      (err, stdout, stderr) => {
        const code =
          err && typeof err.code === "number"
            ? err.code
            : err
              ? 1
              : 0;
        resolve({
          ok: !err,
          exitCode: code,
          stdout: String(stdout || ""),
          stderr: String(stderr || (err?.message || "")),
        });
      },
    );
  });
}

function parseJsonOutput(res) {
  const raw = String(res.stdout || "").trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function createOrcaCli(opts = {}) {
  const bin = resolveOrcaBin(opts.bin);
  const runner = typeof opts.runner === "function" ? opts.runner : defaultRunner;
  const timeoutMs = Number(opts.timeoutMs || DEFAULT_TIMEOUT_MS);

  async function runWhitelisted(args, runOpts = {}) {
    const clean = validateCommandArgs(args);
    return runner(bin, clean, {
      timeoutMs: runOpts.timeoutMs || timeoutMs,
      cwd: runOpts.cwd,
    });
  }

  async function runJson(args, runOpts = {}) {
    const res = await runWhitelisted(args, runOpts);
    const json = parseJsonOutput(res);
    if (json && json.ok === false) {
      const msg =
        json.error?.message ||
        json.message ||
        res.stderr ||
        "Orca CLI 返回错误";
      const e = new Error(msg);
      e.code = json.error?.code || "ORCA_CLI_ERROR";
      e.exitCode = res.exitCode;
      e.raw = json;
      throw e;
    }
    if (!res.ok && !json) {
      const e = new Error(res.stderr.trim() || `Orca CLI 执行失败 (${res.exitCode})`);
      e.exitCode = res.exitCode;
      throw e;
    }
    return { res, json };
  }

  function appendEnvFlag(args, environment) {
    const env = assertSafeEnvSelector(environment);
    if (env && env !== "local") args.push("--environment", env);
  }

  async function resolveDefaultWorktree(environment) {
    if (process.env.ORCA_DEFAULT_WORKTREE?.trim()) return assertSafeWorktreeSelector(process.env.ORCA_DEFAULT_WORKTREE);
    for (const command of ["ps", "list"]) {
      try {
        const args = ["worktree", command, "--json"]; appendEnvFlag(args, environment);
        let items = parseJsonOutput(await runWhitelisted(args))?.result?.worktrees;
        if (!Array.isArray(items)) continue;
        items = items.filter(w => !w.isArchived);
        const bot = w => w.bot || w.botHome || String(w.worktreeId || w.id || "").startsWith("folder:");
        if (items.some(w => !bot(w))) items = items.filter(w => !bot(w));
        const norm = v => String(v || "").replace(/\\/g, "/").replace(/\/$/, "").toLowerCase();
        const cwd = norm(process.cwd());
        const score = w => { const p = norm(w.path); return p && (cwd === p || cwd.startsWith(p + "/")) ? 3 : w.isActive ? 2 : /excalidraw/i.test(String(w.repo || "") + " " + String(w.path || "")) ? 1 : 0; };
        items.sort((a,b) => score(b)-score(a) || (Date.parse(b.lastActivityAt) || 0)-(Date.parse(a.lastActivityAt) || 0));
        const id = items[0]?.worktreeId || items[0]?.id;
        if (id) return assertSafeWorktreeSelector(String(id).startsWith("id:") ? id : "id:" + id);
      } catch {}
    }
    return "";
  }

  async function probeCapabilities() {
    const out = {
      available: false,
      bin: path.basename(bin),
      cliVersion: null,
      runtimeReady: false,
      runtimeState: "unreachable",
      appRunning: false,
      commands: {
        status: false,
        agentInstalled: false,
        agentModels: false,
        agentList: false,
        agentShow: false,
        agentRead: false,
        agentLaunch: false,
        agentSend: false,
        agentWait: false,
        worktreeList: false,
        mcpList: false,
        environmentList: false,
        search: false,
        artifactsList: false,
        orchestration: false,
      },
      runtimeCapabilitiesCount: 0,
      remoteEnvironments: [],
      checkedAt: Date.now(),
    };

    const ver = await runWhitelisted(["--version"], { timeoutMs: 6000 });
    const verMatch = /(\d+\.\d+\.\d+)/.exec(ver.stdout || "");
    if (ver.ok || verMatch) {
      out.available = true;
      out.cliVersion = verMatch ? verMatch[1] : ver.stdout.trim();
    } else {
      return out;
    }

    const [statusRes, helpRes, envRes, searchHelpRes] = await Promise.all([
      runWhitelisted(["status", "--json"], { timeoutMs: 8000 }),
      runWhitelisted(["agent", "--help"], { timeoutMs: 6000 }),
      runWhitelisted(["environment", "list", "--json"], { timeoutMs: 8000 }),
      runWhitelisted(["artifacts", "list", "--json"], { timeoutMs: 6000 }).catch(() => ({ ok: false })),
    ]);

    const statusJson = parseJsonOutput(statusRes);
    if (statusJson?.ok && statusJson.result) {
      out.commands.status = true;
      out.appRunning = Boolean(statusJson.result.app?.running);
      out.runtimeState = String(statusJson.result.runtime?.state || "unknown");
      out.runtimeReady =
        out.runtimeState === "ready" ||
        Boolean(statusJson.result.runtime?.reachable);
      out.runtimeCapabilitiesCount = Array.isArray(
        statusJson.result.runtime?.capabilities,
      )
        ? statusJson.result.runtime.capabilities.length
        : 0;
    }

    const helpText = String(helpRes.stdout || "");
    if (helpText) {
      out.commands.agentInstalled = /\binstalled\b/.test(helpText);
      out.commands.agentModels = /\bmodels\b/.test(helpText);
      out.commands.agentList = /\blist\b/.test(helpText);
      out.commands.agentShow = /\bshow\b/.test(helpText);
      out.commands.agentRead = /\bread\b/.test(helpText);
      out.commands.agentLaunch = /\blaunch\b/.test(helpText);
      out.commands.agentSend = /\bsend\b/.test(helpText);
      out.commands.agentWait = /\bwait\b/.test(helpText);
    }

    out.commands.worktreeList = out.available;
    out.commands.mcpList = out.available;
    out.commands.search = out.available;
    out.commands.artifactsList = Boolean(searchHelpRes?.ok || parseJsonOutput(searchHelpRes));
    out.commands.orchestration = out.available;

    const envJson = parseJsonOutput(envRes);
    if (envJson?.ok && Array.isArray(envJson.result?.environments)) {
      out.commands.environmentList = true;
      out.remoteEnvironments = envJson.result.environments.map((e) => ({
        id: String(e.id || ""),
        name: String(e.name || e.id || ""),
        lastUsedAt: Number(e.lastUsedAt || 0),
      }));
    }

    return out;
  }

  async function getInstalledAgents(environment) {
    const args = ["agent", "installed"];
    appendEnvFlag(args, environment);
    args.push("--json");
    const { json } = await runJson(args);
    return Array.isArray(json?.result?.agents) ? json.result.agents : [];
  }

  async function getAccountReadiness(environment) {
    const args = ["account", "list"];
    appendEnvFlag(args, environment);
    args.push("--json");
    try {
      const { json } = await runJson(args);
      return json?.result || null;
    } catch {
      return null;
    }
  }

  async function getAgentModels(agentId, { worktree, environment } = {}) {
    const args = ["agent", "models", "--agent", assertSafeAgentId(agentId)];
    let wt = assertSafeWorktreeSelector(worktree);
    if (!wt) wt = await resolveDefaultWorktree(environment);
    if (wt) args.push("--worktree", wt);
    appendEnvFlag(args, environment);
    args.push("--json");
    const { json } = await runJson(args, { timeoutMs: 30000 });
    return {
      agent: json?.result?.agent || agentId,
      models: Array.isArray(json?.result?.models) ? json.result.models : [],
      fetchedAt: json?.result?.fetchedAt || Date.now(),
    };
  }

  async function listAgents(environment) {
    const args = ["agent", "list"];
    appendEnvFlag(args, environment);
    args.push("--json");
    const { json } = await runJson(args);
    return Array.isArray(json?.result?.agents) ? json.result.agents : [];
  }

  async function showAgent(sessionId, environment) {
    const args = ["agent", "show", "--id", toOrcaSessionArg(sessionId)];
    appendEnvFlag(args, environment);
    args.push("--json");
    const { json } = await runJson(args);
    return json?.result || null;
  }

  async function readAgent(sessionId, { limit = 30, environment } = {}) {
    const lim = Math.max(1, Math.min(100, Math.floor(Number(limit) || 30)));
    const args = [
      "agent",
      "read",
      "--id",
      toOrcaSessionArg(sessionId),
      "--limit",
      String(lim),
    ];
    appendEnvFlag(args, environment);
    args.push("--json");
    const { json } = await runJson(args);
    return json?.result || null;
  }

  async function launchAgent({
    agent,
    worktree,
    prompt,
    model,
    effort,
    surface = "chat",
    environment,
  }) {
    const safeAgent = assertSafeAgentId(agent);
    const args = ["agent", "launch", "--agent", safeAgent];
    let wt = assertSafeWorktreeSelector(worktree);
    if (!wt) wt = await resolveDefaultWorktree(environment);
    if (wt) args.push("--worktree", wt);
    const m = assertSafeModelId(model);
    if (m) {
      args.push("--model", m);
      const eff = assertSafeEffort(effort);
      if (eff) args.push("--effort", eff);
    }
    if (prompt !== undefined && prompt !== null && String(prompt).trim()) {
      const cleanPrompt = assertNoControlChars(String(prompt), "Prompt");
      if (cleanPrompt.length > 16000) {
        throw new SecurityError("Prompt 长度超过 16KB 限制", 400, "PROMPT_TOO_LONG");
      }
      args.push("--prompt", cleanPrompt);
    }
    if (surface === "chat" || surface === "terminal") {
      args.push("--surface", surface);
    }
    appendEnvFlag(args, environment);
    args.push("--json");
    let result;
    try { result = await runJson(args, { timeoutMs: 35000 }); }
    catch (error) {
      if (worktree || !/No Orca workspace contains/i.test(String(error.message) + JSON.stringify(error.raw || {}))) throw error;
      const retry = args.slice(); const index = retry.indexOf("--worktree");
      if (index >= 0) retry.splice(index, 2);
      retry.push("--worktree", "active");
      try { result = await runJson(retry, { timeoutMs: 35000 }); } catch { throw error; }
    }
    return result.json?.result || {};
  }

  async function sendAgent(
    sessionId,
    text,
    { now = false, retryRequestId, environment } = {},
  ) {
    const cleanText = assertNoControlChars(String(text || ""), "消息内容").trim();
    if (!cleanText || cleanText.length > 16000) {
      throw new SecurityError("消息内容不能为空且不超过 16KB", 400, "INVALID_MESSAGE");
    }
    const args = [
      "agent",
      "send",
      "--id",
      toOrcaSessionArg(sessionId),
      "--text",
      cleanText,
    ];
    if (now) args.push("--now");
    if (retryRequestId) {
      args.push("--retry-request", assertSafeRequestId(retryRequestId));
    }
    appendEnvFlag(args, environment);
    args.push("--json");
    const { json } = await runJson(args, { timeoutMs: 25000 });
    return json?.result || {};
  }

  async function waitAgent(
    requestId,
    { timeoutSec = 120, environment } = {},
  ) {
    const sec = Math.max(1, Math.min(600, Math.floor(Number(timeoutSec) || 120)));
    const args = [
      "agent",
      "wait",
      "--request-id",
      assertSafeRequestId(requestId),
      "--timeout",
      String(sec),
    ];
    appendEnvFlag(args, environment);
    args.push("--json");
    const res = await runWhitelisted(args, { timeoutMs: (sec + 10) * 1000 });
    const json = parseJsonOutput(res);
    return {
      exitCode: res.exitCode,
      ok: Boolean(json?.ok),
      result: json?.result || null,
      error: json?.error || null,
    };
  }

  async function listWorktrees(limit = 20, environment) {
    const lim = Math.max(1, Math.min(100, Math.floor(Number(limit) || 20)));
    const args = ["worktree", "list", "--limit", String(lim)];
    appendEnvFlag(args, environment);
    args.push("--json");
    const { json } = await runJson(args);
    return Array.isArray(json?.result?.worktrees) ? json.result.worktrees : [];
  }

  async function listMcpServers(environment) {
    const args = ["mcp", "list"];
    appendEnvFlag(args, environment);
    args.push("--json");
    const { json } = await runJson(args);
    return Array.isArray(json?.result?.servers) ? json.result.servers : [];
  }

  async function searchSessions(query, { limit = 10, agent, environment } = {}) {
    const q = assertNoControlChars(String(query || "").trim(), "搜索词");
    if (!q || q.length > 240) {
      throw new SecurityError("搜索关键词无效", 400, "INVALID_QUERY");
    }
    const lim = Math.max(1, Math.min(50, Math.floor(Number(limit) || 10)));
    const args = ["search", q, "--scope", "conversation", "--limit", String(lim)];
    if (agent) args.push("--agent", assertSafeAgentId(agent));
    appendEnvFlag(args, environment);
    args.push("--json");
    const { json } = await runJson(args);
    return json?.result || { results: [] };
  }

  async function listArtifacts() {
    const { json } = await runJson(["artifacts", "list", "--json"]);
    return json?.result || { artifacts: [] };
  }

  async function sendOrchestration(target, text, { timeoutMs: t = 30000 } = {}) {
    const cleanTarget = assertNoControlChars(String(target || "").trim(), "编排目标");
    const msg = assertNoControlChars(String(text || ""), "提示词");
    const { json, res } = await runJson(
      ["orchestration", "send", "--to", cleanTarget, "--prompt", msg, "--json"],
      { timeoutMs: t },
    ).catch((e) => ({ json: null, res: { ok: false, stderr: e.message } }));
    return json?.result || res;
  }

  return {
    bin,
    runWhitelisted,
    resolveDefaultWorktree,
    probeCapabilities,
    getInstalledAgents,
    getAccountReadiness,
    getAgentModels,
    listAgents,
    showAgent,
    readAgent,
    launchAgent,
    sendAgent,
    waitAgent,
    listWorktrees,
    listMcpServers,
    searchSessions,
    listArtifacts,
    sendOrchestration,
    helpers: {
      assertSafeAgentId,
      toOrcaSessionArg,
      bareSessionId,
      assertSafeEnvSelector,
      assertSafeWorktreeSelector,
      classifyAgentType,
    },
  };
}

module.exports = {
  createOrcaCli,
  resolveOrcaBin,
  validateCommandArgs,
  toOrcaSessionArg,
  bareSessionId,
  classifyAgentType,
};
