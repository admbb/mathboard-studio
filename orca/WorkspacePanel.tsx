import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Check,
  X,
  Undo2,
  Send,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  FileUp,
  Trash2,
  PlugZap,
  Plus,
  Copy,
  Eye,
} from "lucide-react";
import {
  OrcaBridgeClient,
  defaultBaseUrlForMode,
  type NetworkMode,
} from "./client";
import {
  captureCanvasContext,
  type AppliedBatchRollback,
  type CanvasAdapter,
  type CanvasContextSnapshot,
} from "./context";
import { buildOperationPreview, renderFormulaPreviewSvg } from "./actions";
import "./workspace.css";

interface Props {
  open: boolean;
  onClose: () => void;
  adapter: CanvasAdapter;
  isDark?: boolean;
  initialBridgeUrl?: string;
}

type TabId = "chat" | "actions" | "artifacts" | "network";

function sanitizeDisplayText(text: string): string {
  return String(text || "").replace(/```excalidraw-actions[\s\S]*?```/gi, "\n[已生成画布预览操作]").trim();
}

export default function WorkspacePanel({
  open,
  onClose,
  adapter,
  initialBridgeUrl,
}: Props) {
  const clientRef = useRef<OrcaBridgeClient | null>(null);
  if (!clientRef.current) {
    clientRef.current = new OrcaBridgeClient({
      baseUrl: initialBridgeUrl,
      isStudentIsolated: () => adapter.isStudentIsolated(),
      getRoomMode: () => adapter.getRoomMode(),
    });
  }
  const client = clientRef.current;

  const isolated = adapter.isStudentIsolated();
  const [tab, setTab] = useState<TabId>("chat");
  const [connected, setConnected] = useState(false);
  const [authNeeded, setAuthNeeded] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [errMsg, setErrMsg] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const [capabilities, setCapabilities] = useState<any>(null);
  const [diagnostics, setDiagnostics] = useState<any>(null);
  const [orcaAgents, setOrcaAgents] = useState<any[]>([]);
  const [mathAgents, setMathAgents] = useState<any[]>([]);
  const [modelsByAgent, setModelsByAgent] = useState<Record<string, any[]>>({});

  const [selectedMathAgentId, setSelectedMathAgentId] = useState("MathText");
  const [selectedOrcaAgent, setSelectedOrcaAgent] = useState("codex");
  const [selectedModel, setSelectedModel] = useState("");
  const [selectedEnv, setSelectedEnv] = useState("local");

  const [sessions, setSessions] = useState<any[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>("");
  const [messages, setMessages] = useState<any[]>([]);
  const [sessionState, setSessionState] = useState<string>("idle");

  const [includeContext, setIncludeContext] = useState(true);
  const [includeScreenshot, setIncludeScreenshot] = useState(false);
  const [contextPreview, setContextPreview] = useState<CanvasContextSnapshot | null>(null);

  const [promptInput, setPromptInput] = useState("");
  const [pendingActions, setPendingActions] = useState<any[]>([]);
  const [actionHistory, setActionHistory] = useState<any[]>([]);
  const [lastRollback, setLastRollback] = useState<{
    batchId: string;
    rollback: AppliedBatchRollback;
  } | null>(null);

  const [artifacts, setArtifacts] = useState<any[]>([]);
  const [previewArtifact, setPreviewArtifact] = useState<{
    entry: any;
    url?: string;
    text?: string;
    svg?: string;
  } | null>(null);

  const [mcpTools, setMcpTools] = useState<any[]>([]);
  const [mcpConfig, setMcpConfig] = useState<any>(null);
  const [netMode, setNetMode] = useState<NetworkMode>(() => client.getEndpoint().mode);
  const [netUrl, setNetUrl] = useState<string>(() => client.getEndpoint().baseUrl);
  const [netLatency, setNetLatency] = useState<number | null>(null);

  const [showRegisterAgent, setShowRegisterAgent] = useState(false);
  const [regId, setRegId] = useState("");
  const [regName, setRegName] = useState("");
  const [regPrompt, setRegPrompt] = useState("");
  const [copiedMcp, setCopiedMcp] = useState(false);

  const activeSessionRef = useRef(activeSessionId);
  const selectedEnvRef = useRef(selectedEnv);
  activeSessionRef.current = activeSessionId;
  selectedEnvRef.current = selectedEnv;

  const currentMathAgent = useMemo(
    () => mathAgents.find((a) => a.id === selectedMathAgentId) || mathAgents[0] || null,
    [mathAgents, selectedMathAgentId],
  );

  async function syncCanvasSnapshot(withShot = false) {
    if (isolated) return null;
    try {
      const ctx = await captureCanvasContext(adapter, { includeScreenshot: withShot });
      setContextPreview(ctx);
      if (connected && client.hasToken()) {
        await client.syncCanvasContext({ ...ctx, sessionId: activeSessionId }).catch(() => {});
      }
      return ctx;
    } catch {
      return null;
    }
  }

  async function refreshActionsAndArtifacts() {
    if (isolated) return;
    const [actRes, artRes] = await Promise.all([
      client.listActions().catch(() => null),
      client.listArtifacts().catch(() => null),
    ]);
    if (actRes?.actions) {
      setPendingActions(actRes.actions.filter((a: any) => a.status === "pending"));
      setActionHistory(actRes.actions.slice(0, 15));
    }
    if (artRes?.artifacts) {
      setArtifacts(artRes.artifacts);
    }
  }

  async function loadModels(agentId: string, env = selectedEnv) {
    if (!agentId || isolated || modelsByAgent[env + ":" + agentId]) return;
    try {
      const res = await client.getAgentModels(agentId, env === "local" ? undefined : env);
      if (Array.isArray(res?.models)) {
        setModelsByAgent((m) => ({ ...m, [env + ":" + agentId]: res.models }));
        const def = res.models.find((x: any) => x.isDefault) || res.models[0];
        if (def && !selectedModel) setSelectedModel(def.id);
      }
    } catch {}
  }

  async function loadSession(id: string) {
    if (!id || isolated) return;
    try {
      const res = await client.getSessionDetail(
        id,
        selectedEnv === "local" ? undefined : selectedEnv,
      );
      setMessages(res.messages || []);
      setSessionState(res.status || res.session?.state || "done");
      await refreshActionsAndArtifacts();
    } catch (err: any) {
      setErrMsg(err?.message || "读取会话详情失败");
    }
  }

  async function bootstrap() {
    if (!open || isolated) return;
    setErrMsg("");
    try {
      const health = await client.checkHealth();
      setNetLatency(health.latencyMs ?? null);
      if (!client.hasToken()) {
        const autoOk = await client.tryAutoLocalToken();
        if (!autoOk) {
          setConnected(false);
          setAuthNeeded(true);
          return;
        }
      }
      setAuthNeeded(false);
      setConnected(true);
      const [capRes, agRes, mathRes, sessRes, toolsRes, cfgRes, diagRes] =
        await Promise.all([
          client.getCapabilities().catch(() => null),
          client.listAgents(selectedEnv === "local" ? undefined : selectedEnv).catch(() => null),
          client.listMathAgents().catch(() => null),
          client.listSessions(selectedEnv === "local" ? undefined : selectedEnv).catch(() => null),
          client.getMcpTools().catch(() => null),
          client.getMcpConfig().catch(() => null),
          client.getNetworkDiagnostics().catch(() => null),
        ]);

      if (capRes?.capabilities) setCapabilities(capRes.capabilities);
      if (diagRes?.network) setDiagnostics(diagRes.network);
      if (agRes?.agents?.length) {
        setOrcaAgents(agRes.agents);
        const preferred =
          agRes.agents.find((a: any) => a.id === selectedOrcaAgent) ||
          agRes.agents.find((a: any) => a.isDefault) ||
          agRes.agents[0];
        if (preferred) {
          setSelectedOrcaAgent(preferred.id);
          loadModels(preferred.id);
        }
      }
      if (mathRes?.agents?.length) setMathAgents(mathRes.agents);
      if (sessRes?.sessions) setSessions(sessRes.sessions);
      if (toolsRes?.tools) setMcpTools(toolsRes.tools);
      if (cfgRes?.stdioConfig) setMcpConfig(cfgRes.stdioConfig);
      await refreshActionsAndArtifacts();
      await syncCanvasSnapshot(false);
    } catch (err: any) {
      if (err?.status === 401 || err?.code === "UNAUTHORIZED") {
        setAuthNeeded(true);
        setConnected(false);
      } else {
        setConnected(false);
      }
      setErrMsg(err?.message || "无法连接 Orca Bridge");
    }
  }

  useEffect(() => {
    if (!open || isolated) return;
    bootstrap();
    let offSse: (() => void) | null = null;
    let alive = true;
    const setupSse = async () => {
      if (!client.hasToken()) await client.tryAutoLocalToken();
      if (!alive || !client.hasToken()) return;
      offSse = await client.subscribeEvents((ev, payload) => {
        if (!alive) return;
        if (ev === "action:pending" || ev === "action:updated" || ev === "artifact:added") {
          refreshActionsAndArtifacts();
        }
        if (ev === "session:status" && payload?.sessionId) {
          const curSid = activeSessionRef.current;
          if (payload.sessionId === curSid || !curSid) {
            setSessionState(payload.state || "done");
            loadSession(payload.sessionId);
          }
          const curEnv = selectedEnvRef.current;
          client.listSessions(curEnv === "local" ? undefined : curEnv).then((r) => {
            if (r?.sessions) setSessions(r.sessions);
          }).catch(() => {});
        }
      });
    };
    setupSse();
    return () => {
      alive = false;
      offSse?.();
    };
  }, [open, isolated]);

  useEffect(() => {
    if (!open || isolated || !activeSessionId || sessionState !== "working") return;
    const timer = setInterval(() => {
      loadSession(activeSessionId);
    }, 1800);
    return () => clearInterval(timer);
  }, [open, isolated, activeSessionId, sessionState]);

  useEffect(() => {
    return () => {
      if (previewArtifact?.url?.startsWith("blob:")) {
        URL.revokeObjectURL(previewArtifact.url);
      }
    };
  }, [previewArtifact]);

  if (!open) return null;

  async function handleSend(overridePrompt?: string) {
    const text = String(overridePrompt ?? promptInput).trim();
    if (!text || busy || isolated) return;
    setBusy(true);
    setErrMsg("");
    setStatusMsg("正在向 Orca Agent 发送任务…");
    try {
      const ctx = includeContext
        ? await captureCanvasContext(adapter, { includeScreenshot: includeScreenshot })
        : null;
      if (ctx) {
        setContextPreview(ctx);
        await client.syncCanvasContext({ ...ctx, sessionId: activeSessionId }).catch(() => {});
      }

      if (!overridePrompt) setPromptInput("");
      setMessages((prev) => [
        ...prev,
        { id: "local_" + Date.now(), role: "user", text },
      ]);

      if (!activeSessionId) {
        const res = await client.createSession({
          agentId: selectedOrcaAgent,
          mathAgentId: selectedMathAgentId,
          model: selectedModel || undefined,
          environment: selectedEnv,
          prompt: text,
          canvasContext: ctx,
        });
        const sid = res.session?.id;
        if (sid) {
          setActiveSessionId(sid);
          setSessionState(res.session?.state || "working");
          setSessions((prev) => [res.session, ...prev.filter((s) => s.id !== sid)]);
          await loadSession(sid);
        }
      } else {
        await client.sendMessage(activeSessionId, {
          agentId: selectedOrcaAgent,
          mathAgentId: selectedMathAgentId,
          environment: selectedEnv,
          prompt: text,
          canvasContext: ctx,
        });
        setSessionState("working");
        await loadSession(activeSessionId);
      }
      setStatusMsg("");
    } catch (err: any) {
      setErrMsg(err?.message || "发送任务失败");
      setStatusMsg("");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmBatch(batch: any) {
    setBusy(true);
    setErrMsg("");
    try {
      const rollback = await adapter.applyOperations(
        batch.operations || [],
        (id) => client.fetchArtifactBlob(id),
        (p) => client.uploadExportResult({ ...p, sessionId: activeSessionId }),
      );
      await client.decideAction(batch.id, "applied");
      setLastRollback({ batchId: batch.id, rollback });
      setStatusMsg(`已应用：${rollback.description}`);
      await refreshActionsAndArtifacts();
      await syncCanvasSnapshot(false);
    } catch (err: any) {
      setErrMsg(err?.message || "应用画布操作失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleRejectBatch(batch: any) {
    try {
      await client.decideAction(batch.id, "rejected");
      await refreshActionsAndArtifacts();
      setStatusMsg("已拒绝该操作提案");
    } catch (err: any) {
      setErrMsg(err?.message || "拒绝操作失败");
    }
  }

  async function handleUndoLast() {
    if (!lastRollback) return;
    setBusy(true);
    setErrMsg("");
    try {
      await lastRollback.rollback.restore();
      await client.decideAction(lastRollback.batchId, "undone").catch(() => {});
      setStatusMsg(`已撤销：${lastRollback.rollback.description}`);
      setLastRollback(null);
      await refreshActionsAndArtifacts();
    } catch (err: any) {
      setErrMsg(err?.message || "撤销 AI 修改失败");
    } finally {
      setBusy(false);
    }
  }

  async function handlePreviewArtifact(entry: any) {
    setErrMsg("");
    try {
      if (previewArtifact?.url?.startsWith("blob:")) {
        URL.revokeObjectURL(previewArtifact.url);
      }
      const { blob } = await client.fetchArtifactBlob(entry.id);
      if (entry.type === "latex") {
        const text = await blob.text();
        let svg = "";
        try {
          svg = renderFormulaPreviewSvg(text).svg;
        } catch {}
        setPreviewArtifact({ entry, text, svg });
      } else {
        const url = URL.createObjectURL(blob);
        setPreviewArtifact({ entry, url });
      }
    } catch (err: any) {
      setErrMsg(err?.message || "加载产物预览失败");
    }
  }

  async function handleStageArtifactImport(entry: any) {
    setErrMsg("");
    try {
      if (entry.type === "latex") {
        const { blob } = await client.fetchArtifactBlob(entry.id);
        const tex = (await blob.text()).trim();
        await client.enqueueAction({
          sessionId: activeSessionId,
          source: "artifact-import",
          summary: `从产物插入公式 · ${entry.name}`,
          operations: [{ tool: "insert_formula", args: { latex: tex, label: entry.name } }],
        });
      } else {
        await client.enqueueAction({
          sessionId: activeSessionId,
          source: "artifact-import",
          summary: `导入产物到画布 · ${entry.name}`,
          operations: [
            {
              tool: "insert_courseware",
              args: {
                title: entry.name,
                kind: entry.type,
                artifactId: entry.id,
              },
            },
          ],
        });
      }
      await refreshActionsAndArtifacts();
      setTab("actions");
      setStatusMsg("已加入画布确认队列，请预览后点击「确认应用」");
    } catch (err: any) {
      setErrMsg(err?.message || "生成导入预览失败");
    }
  }

  function handleUploadLocalArtifact() {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = ".png,.svg,.html,.htm,.pdf,.mp4,.tex,image/png,image/svg+xml,text/html,application/pdf,video/mp4";
    picker.onchange = async () => {
      const f = picker.files?.[0];
      if (!f) return;
      try {
        const ext = f.name.split(".").pop()?.toLowerCase() || "";
        const type = ext === "tex" ? "latex" : ext === "htm" ? "html" : ext;
        const buf = new Uint8Array(await f.arrayBuffer());
        let binary = "";
        for (let i = 0; i < buf.length; i += 8192) {
          binary += String.fromCharCode(...buf.subarray(i, i + 8192));
        }
        await client.uploadArtifact({
          name: f.name,
          type,
          mimeType: f.type,
          dataBase64: btoa(binary),
          sessionId: activeSessionId,
          source: "teacher-upload",
        });
        await refreshActionsAndArtifacts();
        setStatusMsg(`已上传产物：${f.name}`);
      } catch (err: any) {
        setErrMsg(err?.message || "上传产物失败");
      }
    };
    picker.click();
  }

  const activeModels =
    modelsByAgent[selectedEnv + ":" + selectedOrcaAgent] || [];

  return (
    <section className="orca-ws" aria-label="Orca AI 工作台">
      <div className="orca-ws-head">
        <div className="orca-ws-brand">
          <Bot size={17} />
          <strong>Orca AI</strong>
          {isolated ? (
            <span className="orca-badge err">分享端隔离</span>
          ) : connected ? (
            <span className="orca-badge ok">
              {capabilities?.cliVersion ? `v${capabilities.cliVersion}` : "已连接"}
            </span>
          ) : (
            <span className="orca-badge warn">未连接</span>
          )}
        </div>
        <div className="orca-row">
          {!isolated && (
            <button
              type="button"
              className="orca-icon-btn"
              title="刷新状态"
              aria-label="刷新 Orca 状态"
              onClick={bootstrap}
            >
              <RefreshCw size={15} />
            </button>
          )}
          <button
            type="button"
            className="orca-icon-btn"
            title="关闭 AI 面板"
            aria-label="关闭 Orca AI"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {isolated ? (
        <div className="orca-isolation" role="alert">
          <div className="orca-row">
            <ShieldAlert size={18} />
            <strong>学生/只读分享视图已隔离</strong>
          </div>
          <p style={{ margin: 0 }}>
            出于课堂安全策略，学生端、只读模式与协作访客端禁止访问教师本地 Orca Agent，无法下发 AI 任务、读取本地文件系统或调用本地服务。
          </p>
        </div>
      ) : (
        <>
          <div className="orca-ws-tabs" role="tablist" aria-label="Orca 工作台标签">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "chat"}
              onClick={() => setTab("chat")}
            >
              对话
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "actions"}
              onClick={() => setTab("actions")}
            >
              待确认{pendingActions.length ? `(${pendingActions.length})` : ""}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "artifacts"}
              onClick={() => setTab("artifacts")}
            >
              产物{artifacts.length ? `(${artifacts.length})` : ""}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "network"}
              onClick={() => setTab("network")}
            >
              连接/MCP
            </button>
          </div>

          {authNeeded && (
            <div className="orca-card" style={{ margin: "8px 12px 0" }}>
              <strong>需要教师 Bridge Token</strong>
              <p style={{ margin: 0, fontSize: 12 }}>
                远程、局域网或 Tailscale 访问需粘贴教师端 `.orca-bridge/bridge.secret` 中的令牌：
              </p>
              <div className="orca-row">
                <input
                  type="password"
                  aria-label="教师 Orca Bridge Token"
                  placeholder="粘贴教师 Bearer Token"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                />
                <button
                  type="button"
                  className="orca-btn primary"
                  onClick={() => {
                    client.setToken(tokenInput);
                    setTokenInput("");
                    bootstrap();
                  }}
                >
                  解锁连接
                </button>
              </div>
            </div>
          )}

          {errMsg && (
            <div
              className="orca-badge err"
              role="alert"
              style={{ margin: "8px 12px 0", borderRadius: 8, padding: "6px 10px" }}
            >
              {errMsg}
            </div>
          )}
          {statusMsg && (
            <div
              className="orca-badge ok"
              role="status"
              style={{ margin: "6px 12px 0", borderRadius: 8, padding: "5px 10px" }}
            >
              {statusMsg}
            </div>
          )}

          {tab === "chat" && (
            <>
              <div className="orca-ws-body">
                <div className="orca-card">
                  <div className="orca-row">
                    <div className="orca-field">
                      <label htmlFor="orca-math-agent">教学 Agent</label>
                      <select
                        id="orca-math-agent"
                        aria-label="教学 Agent"
                        value={selectedMathAgentId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setSelectedMathAgentId(nextId);
                          const m = mathAgents.find((x) => x.id === nextId);
                          if (m?.defaultOrcaAgent && orcaAgents.some((a) => a.id === m.defaultOrcaAgent)) {
                            setSelectedOrcaAgent(m.defaultOrcaAgent);
                            loadModels(m.defaultOrcaAgent);
                          }
                        }}
                      >
                        {mathAgents.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      className="orca-btn"
                      style={{ marginTop: 15 }}
                      onClick={() => setShowRegisterAgent((v) => !v)}
                    >
                      <Plus size={13} /> 注册
                    </button>
                  </div>

                  {showRegisterAgent && (
                    <div className="orca-card" style={{ background: "transparent" }}>
                      <input
                        type="text"
                        placeholder="Agent ID（如 MathGeoCustom）"
                        aria-label="新教学 Agent ID"
                        value={regId}
                        onChange={(e) => setRegId(e.target.value)}
                      />
                      <input
                        type="text"
                        placeholder="显示名称（如 立体几何助教）"
                        aria-label="新教学 Agent 名称"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                      />
                      <textarea
                        rows={2}
                        placeholder="教学角色提示词"
                        aria-label="新教学 Agent 提示词"
                        value={regPrompt}
                        onChange={(e) => setRegPrompt(e.target.value)}
                      />
                      <div className="orca-row">
                        <button
                          type="button"
                          className="orca-btn primary"
                          onClick={async () => {
                            try {
                              const res = await client.registerMathAgent({
                                id: regId,
                                name: regName,
                                defaultOrcaAgent: selectedOrcaAgent,
                                systemPrompt: regPrompt,
                              });
                              setMathAgents((prev) => [
                                ...prev.filter((x) => x.id !== res.agent.id),
                                res.agent,
                              ]);
                              setSelectedMathAgentId(res.agent.id);
                              setShowRegisterAgent(false);
                              setRegId("");
                              setRegName("");
                              setRegPrompt("");
                            } catch (err: any) {
                              setErrMsg(err?.message || "注册失败");
                            }
                          }}
                        >
                          保存助教
                        </button>
                        {currentMathAgent && !currentMathAgent.builtin && (
                          <button
                            type="button"
                            className="orca-btn danger"
                            onClick={async () => {
                              await client.deleteMathAgent(currentMathAgent.id);
                              setMathAgents((prev) =>
                                prev.filter((x) => x.id !== currentMathAgent.id),
                              );
                              setSelectedMathAgentId("MathText");
                            }}
                          >
                            删除当前自定义助教
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="orca-row">
                    <div className="orca-field">
                      <label htmlFor="orca-cli-agent">Orca Agent</label>
                      <select
                        id="orca-cli-agent"
                        aria-label="Orca Agent"
                        value={selectedOrcaAgent}
                        onChange={(e) => {
                          setSelectedOrcaAgent(e.target.value);
                          setSelectedModel("");
                          loadModels(e.target.value);
                        }}
                      >
                        {orcaAgents.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} {a.authReady ? "●" : ""}
                          </option>
                        ))}
                        {!orcaAgents.length && <option value="codex">Codex</option>}
                      </select>
                    </div>
                    <div className="orca-field">
                      <label htmlFor="orca-model">模型</label>
                      <select
                        id="orca-model"
                        aria-label="模型"
                        value={selectedModel}
                        onChange={(e) => setSelectedModel(e.target.value)}
                      >
                        <option value="">默认模型</option>
                        {activeModels.map((m: any) => (
                          <option key={m.id} value={m.id}>
                            {m.label || m.id}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="orca-row">
                    <div className="orca-field">
                      <label htmlFor="orca-session">会话 ({sessionState})</label>
                      <select
                        id="orca-session"
                        aria-label="当前会话"
                        value={activeSessionId}
                        onChange={(e) => {
                          const sid = e.target.value;
                          setActiveSessionId(sid);
                          if (!sid) {
                            setMessages([]);
                            setSessionState("idle");
                          } else {
                            loadSession(sid);
                          }
                        }}
                      >
                        <option value="">＋ 新建教学会话</option>
                        {sessions.map((s) => (
                          <option key={s.id} value={s.id}>
                            [{s.agentId}] {s.title || s.id.slice(0, 8)} ({s.state})
                          </option>
                        ))}
                      </select>
                    </div>
                    {capabilities?.remoteEnvironments?.length > 0 && (
                      <div className="orca-field" style={{ maxWidth: 112 }}>
                        <label htmlFor="orca-env">运行主机</label>
                        <select
                          id="orca-env"
                          aria-label="运行主机"
                          value={selectedEnv}
                          onChange={(e) => setSelectedEnv(e.target.value)}
                        >
                          <option value="local">本机</option>
                          {capabilities.remoteEnvironments.map((env: any) => (
                            <option key={env.id} value={env.name || env.id}>
                              {env.name || env.id}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </div>

                {currentMathAgent?.quickPrompts?.length > 0 && (
                  <div className="orca-row">
                    {currentMathAgent.quickPrompts.map((q: any) => (
                      <button
                        key={q.id}
                        type="button"
                        className="orca-btn chip"
                        disabled={busy}
                        onClick={() => handleSend(q.prompt)}
                      >
                        <Sparkles size={12} /> {q.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="orca-row between" style={{ fontSize: 11.5 }}>
                  <div className="orca-row">
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <input
                        type="checkbox"
                        checked={includeContext}
                        onChange={(e) => setIncludeContext(e.target.checked)}
                      />
                      附带画布上下文
                    </label>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <input
                        type="checkbox"
                        checked={includeScreenshot}
                        onChange={(e) => setIncludeScreenshot(e.target.checked)}
                      />
                      页面截图
                    </label>
                  </div>
                  <button
                    type="button"
                    className="orca-icon-btn"
                    onClick={() => syncCanvasSnapshot(includeScreenshot)}
                  >
                    {contextPreview
                      ? `${contextPreview.formulas.length}公式·${contextPreview.inkCount}笔迹`
                      : "同步画布"}
                  </button>
                </div>

                <div className="orca-chat-log" aria-live="polite">
                  {!messages.length ? (
                    <div className="orca-card">
                      <span style={{ color: "var(--mute, #5e6f87)" }}>
                        选择快捷任务或输入数学教学指令。AI 提出的画布修改将先以预览卡片形式等待您确认，并支持一键撤销。
                      </span>
                    </div>
                  ) : (
                    messages.map((m) => (
                      <div key={m.id} className={`orca-msg ${m.role === "user" ? "user" : "assistant"}`}>
                        {sanitizeDisplayText(m.text)}
                      </div>
                    ))
                  )}
                </div>

                {pendingActions.length > 0 && (
                  <div className="orca-preview-card" role="region" aria-label="画布操作预览确认">
                    <div className="orca-row between">
                      <strong>待确认画布修改 · {pendingActions[0].summary}</strong>
                      <span className="orca-badge">需确认</span>
                    </div>
                    {(pendingActions[0].operations || []).map((op: any, i: number) => {
                      const prev = buildOperationPreview(op);
                      return (
                        <div key={i} style={{ display: "grid", gap: 4 }}>
                          <div style={{ fontWeight: 600 }}>{prev.title}</div>
                          {prev.previewSvg && (
                            <div
                              className="orca-svg-box"
                              dangerouslySetInnerHTML={{ __html: prev.previewSvg }}
                            />
                          )}
                          <div style={{ fontSize: 11.5, opacity: 0.85 }}>{prev.detail}</div>
                        </div>
                      );
                    })}
                    <div className="orca-row">
                      <button
                        type="button"
                        className="orca-btn primary"
                        disabled={busy}
                        onClick={() => handleConfirmBatch(pendingActions[0])}
                      >
                        <Check size={14} /> 确认应用
                      </button>
                      <button
                        type="button"
                        className="orca-btn danger"
                        disabled={busy}
                        onClick={() => handleRejectBatch(pendingActions[0])}
                      >
                        <X size={14} /> 拒绝
                      </button>
                    </div>
                  </div>
                )}

                {lastRollback && (
                  <div className="orca-row between orca-card">
                    <span style={{ fontSize: 12 }}>上次 AI 修改：{lastRollback.rollback.description}</span>
                    <button
                      type="button"
                      className="orca-btn"
                      disabled={busy}
                      onClick={handleUndoLast}
                    >
                      <Undo2 size={13} /> 撤销上次 AI 修改
                    </button>
                  </div>
                )}
              </div>

              <form
                className="orca-composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSend();
                }}
              >
                <textarea
                  rows={2}
                  aria-label="向 Orca Agent 发送教学指令"
                  placeholder="输入题目推导、几何构造或课件制作指令…（Enter 发送）"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                />
                <div className="orca-row between">
                  <span style={{ fontSize: 11, color: "var(--mute, #5e6f87)" }}>
                    {sessionState === "working" ? "Agent 正在思考中…" : "就绪"}
                  </span>
                  <button
                    type="submit"
                    className="orca-btn primary"
                    disabled={busy || !promptInput.trim()}
                  >
                    <Send size={13} /> 发送任务
                  </button>
                </div>
              </form>
            </>
          )}

          {tab === "actions" && (
            <div className="orca-ws-body">
              <div className="orca-row between">
                <strong>画布操作确认队列</strong>
                {lastRollback && (
                  <button
                    type="button"
                    className="orca-btn"
                    onClick={handleUndoLast}
                  >
                    <Undo2 size={13} /> 撤销上次 AI 修改
                  </button>
                )}
              </div>
              {pendingActions.length === 0 && actionHistory.length === 0 && (
                <div className="orca-card">暂无待确认或历史画布操作。</div>
              )}
              {actionHistory.map((batch) => (
                <div
                  key={batch.id}
                  className={batch.status === "pending" ? "orca-preview-card" : "orca-card"}
                >
                  <div className="orca-row between">
                    <strong>{batch.summary}</strong>
                    <span
                      className={
                        "orca-badge " +
                        (batch.status === "applied"
                          ? "ok"
                          : batch.status === "rejected"
                            ? "err"
                            : "")
                      }
                    >
                      {batch.status === "pending"
                        ? "待确认"
                        : batch.status === "applied"
                          ? "已应用"
                          : batch.status === "undone"
                            ? "已撤销"
                            : "已拒绝"}
                    </span>
                  </div>
                  {(batch.operations || []).map((op: any, i: number) => {
                    const prev = buildOperationPreview(op);
                    return (
                      <div key={i} style={{ display: "grid", gap: 4 }}>
                        <div>{prev.title}</div>
                        {batch.status === "pending" && prev.previewSvg && (
                          <div
                            className="orca-svg-box"
                            dangerouslySetInnerHTML={{ __html: prev.previewSvg }}
                          />
                        )}
                      </div>
                    );
                  })}
                  {batch.status === "pending" && (
                    <div className="orca-row">
                      <button
                        type="button"
                        className="orca-btn primary"
                        disabled={busy}
                        onClick={() => handleConfirmBatch(batch)}
                      >
                        <Check size={14} /> 确认应用
                      </button>
                      <button
                        type="button"
                        className="orca-btn danger"
                        disabled={busy}
                        onClick={() => handleRejectBatch(batch)}
                      >
                        <X size={14} /> 拒绝
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === "artifacts" && (
            <div className="orca-ws-body">
              <div className="orca-row between">
                <strong>教学产物 ({artifacts.length})</strong>
                <div className="orca-row">
                  <button
                    type="button"
                    className="orca-btn"
                    onClick={handleUploadLocalArtifact}
                  >
                    <FileUp size={13} /> 上传产物
                  </button>
                  <button
                    type="button"
                    className="orca-btn"
                    onClick={refreshActionsAndArtifacts}
                  >
                    <RefreshCw size={13} />
                  </button>
                </div>
              </div>

              {previewArtifact && (
                <div className="orca-card">
                  <div className="orca-row between">
                    <strong>预览：{previewArtifact.entry.name}</strong>
                    <button
                      type="button"
                      className="orca-icon-btn"
                      onClick={() => setPreviewArtifact(null)}
                    >
                      <X size={14} />
                    </button>
                  </div>
                  {["png", "svg"].includes(previewArtifact.entry.type) && previewArtifact.url && (
                    <img
                      src={previewArtifact.url}
                      alt={previewArtifact.entry.name}
                      style={{ maxWidth: "100%", maxHeight: 200, objectFit: "contain", borderRadius: 8 }}
                    />
                  )}
                  {previewArtifact.entry.type === "html" && previewArtifact.url && (
                    <iframe
                      title={previewArtifact.entry.name}
                      className="orca-artifact-frame"
                      sandbox="allow-scripts"
                      src={previewArtifact.url}
                    />
                  )}
                  {previewArtifact.entry.type === "mp4" && previewArtifact.url && (
                    <video
                      controls
                      src={previewArtifact.url}
                      style={{ width: "100%", maxHeight: 190, borderRadius: 8 }}
                    />
                  )}
                  {previewArtifact.entry.type === "latex" && (
                    <>
                      {previewArtifact.svg && (
                        <div
                          className="orca-svg-box"
                          dangerouslySetInnerHTML={{ __html: previewArtifact.svg }}
                        />
                      )}
                      <pre className="orca-code">{previewArtifact.text}</pre>
                    </>
                  )}
                  {previewArtifact.entry.type === "pdf" && (
                    <span style={{ fontSize: 12 }}>
                      PDF 文件 ({Math.ceil((previewArtifact.entry.bytes || 0) / 1024)} KB) — 点击下方「导入画布」后经确认即可转为笔记页。
                    </span>
                  )}
                </div>
              )}

              {artifacts.map((art) => (
                <div key={art.id} className="orca-card">
                  <div className="orca-row between">
                    <strong style={{ wordBreak: "break-all" }}>{art.name}</strong>
                    <span className="orca-badge">{art.type.toUpperCase()}</span>
                  </div>
                  <div className="orca-row between" style={{ fontSize: 11.5, color: "var(--mute, #5e6f87)" }}>
                    <span>{Math.max(1, Math.ceil((art.bytes || 0) / 1024))} KB</span>
                    <span>{art.source}</span>
                  </div>
                  <div className="orca-row">
                    <button
                      type="button"
                      className="orca-btn"
                      onClick={() => handlePreviewArtifact(art)}
                    >
                      <Eye size={13} /> 预览
                    </button>
                    <button
                      type="button"
                      className="orca-btn primary"
                      onClick={() => handleStageArtifactImport(art)}
                    >
                      预览并导入画布
                    </button>
                    <button
                      type="button"
                      className="orca-icon-btn"
                      aria-label={`删除产物 ${art.name}`}
                      onClick={async () => {
                        await client.deleteArtifact(art.id);
                        refreshActionsAndArtifacts();
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === "network" && (
            <div className="orca-ws-body">
              <div className="orca-card">
                <strong>Network Adapter · Bridge 连接模式</strong>
                <div className="orca-field">
                  <label htmlFor="orca-net-mode">网络模式</label>
                  <select
                    id="orca-net-mode"
                    aria-label="Bridge 网络模式"
                    value={netMode}
                    onChange={(e) => {
                      const next = e.target.value as NetworkMode;
                      setNetMode(next);
                      setNetUrl(defaultBaseUrlForMode(next));
                    }}
                  >
                    <option value="same-origin">同源白板代理 (/api/orca)</option>
                    <option value="localhost">本机直连 (localhost HTTP)</option>
                    <option value="lan">局域网 LAN (HTTPS)</option>
                    <option value="tailscale">Tailscale 专网 (HTTPS)</option>
                    <option value="remote-https">认证远程访问 (HTTPS)</option>
                  </select>
                </div>
                <div className="orca-field">
                  <label htmlFor="orca-net-url">Bridge 地址</label>
                  <input
                    id="orca-net-url"
                    type="text"
                    aria-label="Bridge 服务地址"
                    value={netUrl}
                    onChange={(e) => setNetUrl(e.target.value)}
                  />
                </div>
                <div className="orca-row">
                  <button
                    type="button"
                    className="orca-btn primary"
                    onClick={() => {
                      try {
                        client.setEndpoint(netMode, netUrl);
                        bootstrap();
                      } catch (err: any) {
                        setErrMsg(err?.message || "地址无效");
                      }
                    }}
                  >
                    <PlugZap size={13} /> 应用并测试连接
                  </button>
                  {netLatency !== null && (
                    <span className="orca-badge ok">{netLatency} ms</span>
                  )}
                </div>
              </div>

              {capabilities && (
                <div className="orca-card">
                  <strong>Orca CLI 能力探测</strong>
                  <div>
                    版本：{capabilities.cliVersion || "未检测到"} · 运行时：{capabilities.runtimeState}
                  </div>
                  <div className="orca-row" style={{ gap: 4 }}>
                    {Object.entries(capabilities.commands || {}).map(([k, ok]) => (
                      <span
                        key={k}
                        className={"orca-badge " + (ok ? "ok" : "warn")}
                      >
                        {k}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {diagnostics && (
                <div className="orca-card">
                  <strong>本机网络端点</strong>
                  <div style={{ fontSize: 12 }}>
                    Local: {diagnostics.endpoints?.localHttp || "-"}
                    <br />
                    LAN HTTPS: {diagnostics.endpoints?.lanHttps || "未启用"}
                    <br />
                    Tailscale: {diagnostics.endpoints?.tailscaleHttps || "未检测到 Tailscale 网卡"}
                  </div>
                </div>
              )}

              <div className="orca-card">
                <div className="orca-row between">
                  <strong>Excalidraw MCP Server ({mcpTools.length} 工具)</strong>
                  {mcpConfig && (
                    <button
                      type="button"
                      className="orca-btn"
                      onClick={async () => {
                        const raw = JSON.stringify(mcpConfig, null, 2);
                        try {
                          await navigator.clipboard.writeText(raw);
                        } catch {}
                        setCopiedMcp(true);
                        setTimeout(() => setCopiedMcp(false), 1800);
                      }}
                    >
                      <Copy size={12} /> {copiedMcp ? "已复制" : "复制配置"}
                    </button>
                  )}
                </div>
                <div className="orca-row">
                  {mcpTools.map((t) => (
                    <span key={t.name} className="orca-badge">
                      {t.name}
                    </span>
                  ))}
                </div>
                {mcpConfig && (
                  <pre className="orca-code">{JSON.stringify(mcpConfig, null, 2)}</pre>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
