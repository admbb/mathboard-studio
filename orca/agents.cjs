const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;

function computeAuthStatus(agentId, accountResult) {
  if (!accountResult) return { authReady: false, authStatus: "unknown" };
  const rl = accountResult.rateLimits || {};
  if (agentId === "codex") {
    const ok =
      Boolean(accountResult.codex?.systemDefault?.hasAuth) ||
      Boolean(accountResult.codex?.activeAccountId) ||
      rl.codex?.status === "ok";
    return {
      authReady: ok,
      authStatus: ok ? "ready" : "unauthenticated",
    };
  }
  if (agentId === "antigravity") {
    const ok =
      Boolean(accountResult.antigravity?.currentAccount) &&
      !accountResult.antigravity?.chatAgySignedOut;
    return {
      authReady: ok || rl.antigravity?.status === "ok",
      authStatus: ok || rl.antigravity?.status === "ok" ? "ready" : "unauthenticated",
    };
  }
  if (agentId === "claude") {
    const ok =
      Boolean(accountResult.claude?.activeAccountId) ||
      accountResult.claude?.systemDefaultNeedsSignIn !== "missing" ||
      rl.claude?.status === "ok";
    return {
      authReady: ok,
      authStatus: ok ? "ready" : "unauthenticated",
    };
  }
  if (agentId === "copilot") {
    const ok = Boolean(rl.copilotAuthConfigured) || rl.copilot?.status === "ok";
    return { authReady: ok, authStatus: ok ? "ready" : "unknown" };
  }
  if (agentId === "dsh") {
    const ok = Boolean(rl.deepseekApiKeyConfigured) || rl.deepseek?.status === "ok";
    return { authReady: ok, authStatus: ok ? "ready" : "unauthenticated" };
  }
  if (agentId === "cursor") {
    const ok = Boolean(rl.cursorAuthConfigured) || rl.cursor?.status === "ok";
    return { authReady: ok, authStatus: ok ? "ready" : "unknown" };
  }
  return { authReady: false, authStatus: "unknown" };
}

function createAgentManager(cli) {
  const modelCache = new Map();

  async function discoverAgents({ environment } = {}) {
    const [installed, accountResult] = await Promise.all([
      cli.getInstalledAgents(environment).catch(() => []),
      cli.getAccountReadiness(environment).catch(() => null),
    ]);

    return installed.map((item) => {
      const id = String(item.id || "");
      const auth = computeAuthStatus(id, accountResult);
      const agentType = cli.helpers?.classifyAgentType
        ? cli.helpers.classifyAgentType({ ...item, environment })
        : id === "copilot"
          ? "terminal_cli"
          : environment && environment !== "local"
            ? "paired_remote"
            : "structured_chat";
      return {
        id,
        name: String(item.name || id),
        isDefault: Boolean(item.default),
        agentType,
        supportsOrchestration: agentType === "terminal_cli",
        authReady: auth.authReady,
        authStatus: auth.authStatus,
        surfaces: id === "dsh" ? ["chat"] : ["chat", "terminal"],
        modelsLoaded: modelCache.has(`${environment || "local"}:${id}`),
      };
    });
  }

  async function getModels(agentId, { worktree, environment, refresh = false } = {}) {
    const key = `${environment || "local"}:${agentId}:${worktree || ""}`;
    const cached = modelCache.get(key);
    if (!refresh && cached && Date.now() - cached.fetchedAt < MODEL_CACHE_TTL_MS) {
      return cached;
    }
    const data = await cli.getAgentModels(agentId, { worktree, environment });
    const entry = {
      agent: data.agent,
      fetchedAt: data.fetchedAt || Date.now(),
      models: (data.models || []).map((m) => ({
        id: String(m.id || ""),
        label: String(m.label || m.id || ""),
        description: String(m.description || ""),
        isDefault: Boolean(m.isDefault),
        defaultEffort: m.defaultEffort || "medium",
        efforts: Array.isArray(m.efforts)
          ? m.efforts.map((e) => ({
              value: String(e.value || ""),
              label: String(e.label || e.value || ""),
            }))
          : [],
      })),
    };
    modelCache.set(key, entry);
    return entry;
  }

  return {
    discoverAgents,
    getModels,
  };
}

module.exports = {
  createAgentManager,
  computeAuthStatus,
};
