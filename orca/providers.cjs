function createProviderRegistry({ cli, agentMgr, sessionMgr }) {
  const orcaProvider = {
    id: "orca",
    name: "Orca Local / Relay Agent Provider",
    kind: "cli_bridge",
    configured: true,
    async probe() {
      const caps = await cli.probeCapabilities();
      return {
        ok: Boolean(caps.available),
        version: caps.cliVersion,
        runtimeState: caps.runtimeState,
        capabilities: caps.commands,
      };
    },
    async listAgents({ environment } = {}) {
      return agentMgr.discoverAgents({ environment });
    },
    async dispatchTask(opts) {
      if (opts.sessionId) {
        return sessionMgr.sendMessage(opts.sessionId, opts);
      }
      return sessionMgr.createSession(opts);
    },
    async getTaskStatus(sessionId, opts = {}) {
      return sessionMgr.getSessionStatus(sessionId, opts);
    },
  };

  function descriptor(id, name, kind, envVar) {
    const isConfigured = Boolean(envVar && process.env[envVar]);
    return {
      id,
      name,
      kind,
      configured: isConfigured,
      status: isConfigured ? "configured" : "not_configured",
      capabilities: ["chat", "math_prompts"],
      envHint: envVar,
    };
  }

  async function listProviders() {
    const orcaProbe = await orcaProvider.probe().catch(() => ({
      ok: false,
      version: null,
      runtimeState: "unreachable",
    }));
    return [
      {
        id: orcaProvider.id,
        name: orcaProvider.name,
        kind: orcaProvider.kind,
        configured: true,
        status: orcaProbe.ok ? "online" : "degraded",
        version: orcaProbe.version,
        runtimeState: orcaProbe.runtimeState,
      },
      descriptor("codex-cli", "Codex CLI (Direct)", "cli", "CODEX_CLI_BIN"),
      descriptor("claude-code", "Claude Code CLI", "cli", "CLAUDE_CLI_BIN"),
      descriptor("gemini-cli", "Gemini CLI", "cli", "GEMINI_CLI_BIN"),
      descriptor("ollama", "Ollama Local LLM", "http_api", "OLLAMA_HOST"),
      descriptor("openai-compat", "OpenAI-Compatible API", "http_api", "OPENAI_BASE_URL"),
    ];
  }

  return {
    orcaProvider,
    listProviders,
  };
}

module.exports = {
  createProviderRegistry,
};
