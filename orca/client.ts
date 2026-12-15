export type NetworkMode =
  | "same-origin"
  | "localhost"
  | "lan"
  | "tailscale"
  | "remote-https";

export interface NetworkConfig {
  mode: NetworkMode;
  baseUrl: string;
}

const NET_STORAGE_KEY = "mbs.orca.net.v1";
const TOKEN_SESSION_KEY = "mbs.orca.token.v1";

export function defaultBaseUrlForMode(mode: NetworkMode): string {
  const host = typeof location !== "undefined" ? location.hostname : "127.0.0.1";
  if (mode === "same-origin") return "/api/orca";
  if (mode === "localhost") return "http://127.0.0.1:5005";
  if (mode === "lan") {
    const lanHost =
      /^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(host)
        ? host
        : "192.168.100.82";
    return `https://${lanHost}:5447`;
  }
  if (mode === "tailscale") {
    const tsHost = host.endsWith(".ts.net") || /^100\./.test(host) ? host : "100.64.0.1";
    return `https://${tsHost}:5447`;
  }
  return "https://";
}

export function loadNetworkConfig(): NetworkConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(NET_STORAGE_KEY) || "null");
    if (
      raw &&
      typeof raw === "object" &&
      ["same-origin", "localhost", "lan", "tailscale", "remote-https"].includes(raw.mode) &&
      typeof raw.baseUrl === "string"
    ) {
      return { mode: raw.mode, baseUrl: raw.baseUrl };
    }
  } catch {}
  return { mode: "same-origin", baseUrl: "/api/orca" };
}

export function saveNetworkConfig(cfg: NetworkConfig) {
  try {
    localStorage.setItem(NET_STORAGE_KEY, JSON.stringify(cfg));
  } catch {}
}

export function loadSessionToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_SESSION_KEY) || "";
  } catch {
    return "";
  }
}

export function saveSessionToken(token: string) {
  try {
    if (token) sessionStorage.setItem(TOKEN_SESSION_KEY, token);
    else sessionStorage.removeItem(TOKEN_SESSION_KEY);
  } catch {}
}

export function validateBridgeEndpoint(mode: NetworkMode, rawUrl: string): string {
  const trimmed = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (mode === "same-origin" || trimmed === "/api/orca") {
    return "/api/orca";
  }
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    throw new Error("请输入完整的 Orca Bridge 地址（例如 http://127.0.0.1:5005 或 https://...）");
  }
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) {
    throw new Error("Bridge 地址必须为干净的 HTTP/HTTPS URL");
  }
  if (mode === "remote-https" && u.protocol !== "https:") {
    throw new Error("远程非局域网连接必须使用 HTTPS");
  }
  return u.origin + (u.pathname === "/" ? "" : u.pathname.replace(/\/+$/, ""));
}

export class OrcaClientError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 500, code = "ORCA_CLIENT_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export class OrcaBridgeClient {
  private baseUrl: string;
  private mode: NetworkMode;
  private token: string;
  private isStudentIsolatedFn: () => boolean;
  private getRoomModeFn: () => string;

  constructor(opts: {
    baseUrl?: string;
    mode?: NetworkMode;
    isStudentIsolated: () => boolean;
    getRoomMode: () => string;
  }) {
    const saved = loadNetworkConfig();
    this.mode = opts.mode || saved.mode;
    this.baseUrl = opts.baseUrl || saved.baseUrl;
    this.token = loadSessionToken();
    this.isStudentIsolatedFn = opts.isStudentIsolated;
    this.getRoomModeFn = opts.getRoomMode;
  }

  getEndpoint() {
    return { mode: this.mode, baseUrl: this.baseUrl };
  }

  setEndpoint(mode: NetworkMode, baseUrl: string) {
    const valid = validateBridgeEndpoint(mode, baseUrl);
    this.mode = mode;
    this.baseUrl = valid;
    saveNetworkConfig({ mode, baseUrl: valid });
  }

  hasToken() {
    return Boolean(this.token);
  }

  setToken(token: string) {
    this.token = token.trim();
    saveSessionToken(this.token);
  }

  private roleHeaders(): Record<string, string> {
    const student = this.isStudentIsolatedFn();
    return {
      "X-MathBoard-Role": student ? "student" : "teacher",
      "X-MathBoard-Room-Mode": this.getRoomModeFn() || "local",
    };
  }

  private assertNotStudent() {
    if (this.isStudentIsolatedFn()) {
      throw new OrcaClientError(
        "当前处于学生/只读分享视图，已禁止访问教师本地 Orca Agent。",
        403,
        "STUDENT_ISOLATED",
      );
    }
  }

  private resolveUrl(p: string) {
    const clean = p.startsWith("/") ? p : "/" + p;
    return this.baseUrl.replace(/\/+$/, "") + clean;
  }

  private async request(
    p: string,
    init: RequestInit & { requireAuth?: boolean; timeoutMs?: number } = {},
  ) {
    this.assertNotStudent();
    const requireAuth = init.requireAuth !== false;
    if (requireAuth && !this.token) {
      await this.tryAutoLocalToken();
    }

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), init.timeoutMs || 35000);
    try {
      const headers: Record<string, string> = {
        ...this.roleHeaders(),
        ...(this.token && requireAuth ? { Authorization: "Bearer " + this.token } : {}),
        ...(init.headers as Record<string, string> | undefined),
      };
      const res = await fetch(this.resolveUrl(p), {
        ...init,
        headers,
        signal: ctl.signal,
      });

      // Fallback to direct local bridge if running on 127.0.0.1:5000 without proxy
      if (
        res.status === 404 &&
        this.baseUrl === "/api/orca" &&
        typeof location !== "undefined" &&
        ["127.0.0.1", "localhost"].includes(location.hostname)
      ) {
        this.baseUrl = "http://127.0.0.1:5005";
        this.mode = "localhost";
        clearTimeout(timer);
        return this.request(p, init);
      }

      const ctype = res.headers.get("content-type") || "";
      const payload = ctype.includes("application/json")
        ? await res.json().catch(() => ({}))
        : await res.text();
      if (!res.ok) {
        const msg =
          typeof payload === "object" && payload?.error
            ? payload.error
            : `Orca Bridge 错误 (${res.status})`;
        const code =
          typeof payload === "object" && payload?.code
            ? payload.code
            : "HTTP_" + res.status;
        if (res.status === 401) {
          this.setToken("");
        }
        throw new OrcaClientError(msg, res.status, code);
      }
      return payload;
    } catch (err: any) {
      if (err instanceof OrcaClientError) throw err;
      if (err?.name === "AbortError") {
        throw new OrcaClientError("Orca Bridge 请求超时", 504, "TIMEOUT");
      }
      throw new OrcaClientError(
        err?.message || "无法连接本地 Orca Bridge 服务",
        503,
        "UNREACHABLE",
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async tryAutoLocalToken(): Promise<boolean> {
    if (this.isStudentIsolatedFn()) return false;
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 3000);
      const tryFetch = async (url: string) =>
        fetch(url, {
          method: "POST",
          headers: this.roleHeaders(),
          signal: ctl.signal,
        });
      let res = await tryFetch(this.resolveUrl("/v1/auth/local-token"));
      if (
        res.status === 404 &&
        this.baseUrl === "/api/orca" &&
        typeof location !== "undefined" &&
        ["127.0.0.1", "localhost"].includes(location.hostname)
      ) {
        this.baseUrl = "http://127.0.0.1:5005";
        this.mode = "localhost";
        res = await tryFetch(this.resolveUrl("/v1/auth/local-token"));
      }
      clearTimeout(t);
      if (!res.ok) return false;
      const data = await res.json();
      if (data?.ok && data.token) {
        this.setToken(data.token);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async checkHealth() {
    const t0 = performance.now();
    const res = await this.request("/health", { requireAuth: false, timeoutMs: 4000 });
    return { ...res, latencyMs: Math.round(performance.now() - t0) };
  }

  getCapabilities(refresh = false) {
    return this.request("/v1/capabilities" + (refresh ? "?refresh=1" : ""));
  }

  getNetworkDiagnostics() {
    return this.request("/v1/network/diagnostics");
  }

  listAgents(environment?: string) {
    const q = environment ? `?environment=${encodeURIComponent(environment)}` : "";
    return this.request("/v1/agents" + q);
  }

  getAgentModels(agentId: string, environment?: string) {
    const q = environment ? `?environment=${encodeURIComponent(environment)}` : "";
    return this.request(`/v1/agents/${encodeURIComponent(agentId)}/models${q}`);
  }

  listMathAgents() {
    return this.request("/v1/math-agents");
  }

  registerMathAgent(spec: Record<string, unknown>) {
    return this.request("/v1/math-agents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(spec),
    });
  }

  deleteMathAgent(id: string) {
    return this.request(`/v1/math-agents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  listSessions(environment?: string) {
    const q = environment ? `?environment=${encodeURIComponent(environment)}` : "";
    return this.request("/v1/sessions" + q);
  }

  createSession(payload: Record<string, unknown>) {
    return this.request("/v1/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  sendMessage(sessionId: string, payload: Record<string, unknown>) {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  getSessionDetail(sessionId: string, environment?: string) {
    const q = environment ? `?environment=${encodeURIComponent(environment)}` : "";
    return this.request(`/v1/sessions/${encodeURIComponent(sessionId)}${q}`);
  }

  getSessionStatus(sessionId: string, environment?: string) {
    const q = environment ? `?environment=${encodeURIComponent(environment)}` : "";
    return this.request(`/v1/sessions/${encodeURIComponent(sessionId)}/status${q}`);
  }

  syncCanvasContext(ctx: Record<string, unknown>) {
    return this.request("/v1/canvas/context", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(ctx),
    });
  }

  uploadExportResult(payload: Record<string, unknown>) {
    return this.request("/v1/canvas/export-result", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  listActions(sessionId?: string) {
    const q = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
    return this.request("/v1/actions" + q);
  }

  enqueueAction(payload: Record<string, unknown>) {
    return this.request("/v1/actions/enqueue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  decideAction(id: string, decision: "applied" | "rejected" | "undone", note?: string) {
    return this.request(`/v1/actions/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, note }),
    });
  }

  listArtifacts() {
    return this.request("/v1/artifacts");
  }

  uploadArtifact(payload: Record<string, unknown>) {
    return this.request("/v1/artifacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  deleteArtifact(id: string) {
    return this.request(`/v1/artifacts/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  async fetchArtifactBlob(id: string): Promise<{ blob: Blob; contentType: string }> {
    this.assertNotStudent();
    if (!this.token) await this.tryAutoLocalToken();
    const res = await fetch(this.resolveUrl(`/v1/artifacts/${encodeURIComponent(id)}/content`), {
      headers: {
        ...this.roleHeaders(),
        ...(this.token ? { Authorization: "Bearer " + this.token } : {}),
      },
    });
    if (!res.ok) throw new OrcaClientError("下载产物失败", res.status, "ARTIFACT_FETCH_FAILED");
    const contentType = res.headers.get("content-type") || "application/octet-stream";
    return { blob: await res.blob(), contentType };
  }

  getMcpTools() {
    return this.request("/v1/mcp/tools");
  }

  getMcpConfig() {
    return this.request("/v1/mcp/config");
  }

  listNodes() {
    return this.request("/v1/nodes");
  }

  upsertNode(spec: Record<string, unknown>) {
    return this.request("/v1/nodes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(spec),
    });
  }

  deleteNode(id: string) {
    return this.request(`/v1/nodes/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  probeNode(id: string) {
    return this.request(`/v1/nodes/${encodeURIComponent(id)}/probe`, {
      method: "POST",
    });
  }

  activateNode(id: string) {
    return this.request(`/v1/nodes/${encodeURIComponent(id)}/activate`, {
      method: "POST",
    });
  }

  listProviders() {
    return this.request("/v1/providers");
  }

  listTasks(params: { status?: string; sessionId?: string; nodeId?: string } = {}) {
    const q = new URLSearchParams();
    if (params.status) q.set("status", params.status);
    if (params.sessionId) q.set("sessionId", params.sessionId);
    if (params.nodeId) q.set("nodeId", params.nodeId);
    const qs = q.toString();
    return this.request("/v1/tasks" + (qs ? "?" + qs : ""));
  }

  getTask(taskId: string) {
    return this.request(`/v1/tasks/${encodeURIComponent(taskId)}`);
  }

  cancelTask(taskId: string, reason?: string) {
    return this.request(`/v1/tasks/${encodeURIComponent(taskId)}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
  }

  listAudit(limit = 60) {
    return this.request(`/v1/audit?limit=${encodeURIComponent(String(limit))}`);
  }

  exportMathAgents(all = false) {
    return this.request(`/v1/registry/export${all ? "?all=1" : ""}`);
  }

  importMathAgents(jsonText: string) {
    return this.request("/v1/registry/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ json: jsonText }),
    });
  }

  async subscribeEvents(
    onEvent: (name: string, data: any) => void,
  ): Promise<() => void> {
    this.assertNotStudent();
    let es: EventSource | null = null;
    let closed = false;
    try {
      const ticketRes = await this.request("/v1/events/ticket", { method: "POST" });
      if (closed || !ticketRes?.ticket) return () => {};
      const url = this.resolveUrl(`/v1/events?ticket=${encodeURIComponent(ticketRes.ticket)}`);
      es = new EventSource(url);
      for (const ev of ["ready", "session:status", "task:updated", "action:pending", "action:updated", "artifact:added"]) {
        es.addEventListener(ev, (e: MessageEvent) => {
          try {
            onEvent(ev, JSON.parse(e.data));
          } catch {}
        });
      }
    } catch {}
    return () => {
      closed = true;
      es?.close();
    };
  }
}
