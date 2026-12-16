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
  Ban,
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
import {
  buildOperationPreview,
  renderFormulaPreviewSvg,
  guardAndBeginAiBatch,
  recordAiBatchApplied,
} from "./actions";
import { getV2Db } from "../core/db";
import "./workspace.css";
import RichMessage from "./RichMessage";
import type { PastedLatexBlock } from "../features/math/latexDetect";

interface Props {
  open: boolean;
  onClose: () => void;
  adapter: CanvasAdapter;
  isDark?: boolean;
  initialBridgeUrl?: string;
  dock?: "right" | "left" | "split";
  onDockChange?: (dock: "right" | "left" | "split") => void;
}

type TabId = "chat" | "actions" | "tasks" | "artifacts" | "network";

const TASK_STATUS_LABEL: Record<string, string> = {
  created: "已创建",
  queued: "排队中",
  dispatched: "已下发",
  running: "运行中",
  waiting_approval: "待确认",
  succeeded: "已完成",
  failed: "失败",
  cancelled: "已取消",
  unknown: "状态未知",
};

function sanitizeDisplayText(text: string, role?: string): string {
  const raw = String(text || "");
  if (role === "user") {
    const marker = "[教师请求]\n";
    const idx = raw.lastIndexOf(marker);
    if (idx >= 0) {
      const clean = raw.slice(idx + marker.length).trim();
      if (clean) return clean;
    }
  }
  return raw.replace(/```excalidraw-actions[\s\S]*?```/gi, "\n[已生成画布预览操作]").trim();
}

export default function WorkspacePanel({
  open,
  onClose,
  adapter,
  initialBridgeUrl,
  dock = "right",
  onDockChange,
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
  const [ctxScope, setCtxScope] = useState<"selection" | "page">("selection");
  const [excludedCtxIds, setExcludedCtxIds] = useState<string[]>([]);
  const [contextPreview, setContextPreview] = useState<CanvasContextSnapshot | null>(null);

  const [tasks, setTasks] = useState<any[]>([]);
  const [auditEntries, setAuditEntries] = useState<any[]>([]);
  const [nodes, setNodes] = useState<any[]>([]);
  const [providers, setProviders] = useState<any[]>([]);
  const [showAddNode, setShowAddNode] = useState(false);
  const [nodeName, setNodeName] = useState("");
  const [nodeUrl, setNodeUrl] = useState("https://");
  const [nodeTransport, setNodeTransport] = useState("lan");
  const [nodeToken, setNodeToken] = useState("");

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

  async function mirrorTasksToIdb(rows: any[]) {
    try {
      const db = getV2Db();
      for (const t of rows || []) {
        if (!t?.taskId) continue;
        await db.put("agentTasks", {
          taskId: String(t.taskId),
          sessionId: t.sessionId,
          nodeId: String(t.nodeId || "local"),
          agentId: String(t.agentId || "codex"),
          roleId: t.mathAgentId || t.roleId,
          status: t.status || "created",
          prompt: t.prompt,
          contextSummary: t.contextSummary,
          documentId: t.documentId,
          pageId: t.pageId,
          baseRevision: t.baseRevision,
          error: t.error,
          createdAt: Number(t.createdAt || Date.now()),
          updatedAt: Number(t.updatedAt || Date.now()),
        });
      }
    } catch {}
  }

  async function refreshTasksAndAudit() {
    if (isolated) return;
    const [taskRes, auditRes] = await Promise.all([
      client.listTasks().catch(() => null),
      client.listAudit(50).catch(() => null),
    ]);
    if (Array.isArray(taskRes?.tasks)) {
      setTasks(taskRes.tasks);
      mirrorTasksToIdb(taskRes.tasks);
    }
    if (Array.isArray(auditRes?.entries)) {
      setAuditEntries(auditRes.entries);
    }
  }

  async function refreshNodesAndProviders() {
    if (isolated) return;
    const [nodeRes, provRes] = await Promise.all([
      client.listNodes().catch(() => null),
      client.listProviders().catch(() => null),
    ]);
    if (Array.isArray(nodeRes?.nodes)) setNodes(nodeRes.nodes);
    if (Array.isArray(provRes?.providers)) setProviders(provRes.providers);
  }

  async function syncCanvasSnapshot(
    withShot = false,
    scopeOverride = ctxScope,
    excludedOverride = excludedCtxIds,
  ) {
    if (isolated) return null;
    try {
      const ctx = await captureCanvasContext(adapter, {
        includeScreenshot: withShot,
        scope: scopeOverride,
        excludedIds: excludedOverride,
      });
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
      await refreshTasksAndAudit();
      await refreshNodesAndProviders();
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
    getV2Db()
      .getAll<any>("agentTasks")
      .then((cached) => {
        if (cached?.length) {
          setTasks((prev) =>
            prev.length
              ? prev
              : [...cached].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
          );
        }
      })
      .catch(() => {});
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
        if (ev === "task:updated") {
          const taskObj = payload?.task || (payload?.taskId ? payload : null);
          if (taskObj?.taskId) {
            mirrorTasksToIdb([taskObj]);
          }
          refreshTasksAndAudit();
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
    const isActiveTurn = ["working", "running", "in_progress", "queued", "dispatched"].includes(
      sessionState,
    );
    if (!open || isolated || !activeSessionId || !isActiveTurn) return;
    const timer = setInterval(() => {
      loadSession(activeSessionId);
    }, 1500);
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
        ? await captureCanvasContext(adapter, {
            includeScreenshot: includeScreenshot,
            scope: ctxScope,
            excludedIds: excludedCtxIds,
          })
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
      refreshTasksAndAudit();
      setStatusMsg("");
    } catch (err: any) {
      setErrMsg(err?.message || "发送任务失败");
      setStatusMsg("");
    } finally {
      setBusy(false);
    }
  }

  async function handleInsertMessage(blocks: PastedLatexBlock[]) {
    setBusy(true);
    setErrMsg("");
    try {
      const baseX = adapter.mode === "a4" ? 64 : 120;
      let curY = adapter.mode === "a4" ? 80 : 120;
      const ops = blocks.map((block) => {
        if (block.kind === "math") {
          if (blocks.length === 1) return { tool: "insert_formula" as const, args: { latex: block.content } };
          let height = 48;
          try { height = renderFormulaPreviewSvg(block.content).height || 48; } catch { /* keep fallback spacing */ }
          const y = curY;
          curY += Math.max(36, Math.round(height)) + 18;
          return { tool: "insert_formula" as const, args: { latex: block.content, x: baseX, y } };
        }
        const y = curY;
        curY += Math.max(28, block.content.split(/\r?\n/).length * 26) + 14;
        return { tool: "draw_geometry" as const, args: { absolute: true, primitives: [{ kind: "text", x: baseX, y, text: block.content }] } };
      });
      const rollback = await adapter.applyOperations(ops, (id) => client.fetchArtifactBlob(id),
        (p) => client.uploadExportResult({ ...p, sessionId: activeSessionId }));
      setLastRollback({ batchId: "", rollback });
      setStatusMsg(`已插入 ${blocks.filter((block) => block.kind === "math").length} 个公式到画布`);
    } catch (err: any) { setErrMsg(err?.message || "插入画布失败"); }
    finally { setBusy(false); }
  }

  async function handleConfirmBatch(batch: any) {
    setBusy(true);
    setErrMsg("");
    try {
      const ops = batch.operations || [];
      const guard = await guardAndBeginAiBatch(ops, adapter);
      if (!guard.ok) {
        setErrMsg(guard.error || "画布冲突或对象已锁定，已阻止应用");
        return;
      }
      if (guard.idempotentSkip) {
        await client.decideAction(batch.id, "applied", "idempotent-skip");
        setStatusMsg("该批操作已幂等应用过，已跳过重复执行");
        await refreshActionsAndArtifacts();
        await refreshTasksAndAudit();
        return;
      }
      const rollback = await adapter.applyOperations(
        ops,
        (id) => client.fetchArtifactBlob(id),
        (p) => client.uploadExportResult({ ...p, sessionId: activeSessionId }),
      );
      await recordAiBatchApplied(ops, adapter, {
        documentId: guard.documentId,
        pageId: guard.pageId,
        summary: batch.summary || rollback.description,
      }).catch(() => {});
      await client.decideAction(batch.id, "applied");
      setLastRollback({ batchId: batch.id, rollback });
      setStatusMsg(`已应用：${rollback.description}`);
      await refreshActionsAndArtifacts();
      await refreshTasksAndAudit();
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
      if (lastRollback.batchId) await client.decideAction(lastRollback.batchId, "undone").catch(() => {});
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
      } else if (["markdown", "excalidraw", "mathjson"].includes(entry.type)) {
        const text = (await blob.text()).slice(0, 12000);
        setPreviewArtifact({ entry, text });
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
    picker.accept =
      ".png,.svg,.html,.htm,.pdf,.mp4,.tex,.ggb,.excalidraw,.md,.json,image/png,image/svg+xml,text/html,application/pdf,video/mp4,application/json,text/markdown";
    picker.onchange = async () => {
      const f = picker.files?.[0];
      if (!f) return;
      try {
        const ext = f.name.split(".").pop()?.toLowerCase() || "";
        const extMap: Record<string, string> = {
          tex: "latex",
          htm: "html",
          ggb: "geogebra",
          excalidraw: "excalidraw",
          md: "markdown",
          json: "mathjson",
        };
        const type = extMap[ext] || ext;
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
          {onDockChange && (
            <div className="orca-dock-group" role="group" aria-label="AI 面板停靠位置">
              {(
                [
                  ["left", "左"],
                  ["split", "分屏"],
                  ["right", "右"],
                ] as const
              ).map(([pos, label]) => (
                <button
                  key={pos}
                  type="button"
                  aria-pressed={dock === pos}
                  onClick={() => onDockChange(pos)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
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
              onClick={() => {
                setTab("actions");
                refreshActionsAndArtifacts();
              }}
            >
              待确认{pendingActions.length ? `(${pendingActions.length})` : ""}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "tasks"}
              onClick={() => {
                setTab("tasks");
                refreshTasksAndAudit();
              }}
            >
              任务{tasks.length ? `(${tasks.length})` : ""}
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
              onClick={() => {
                setTab("network");
                refreshNodesAndProviders();
              }}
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
              className="orca-badge err orca-banner"
              role="alert"
              style={{ margin: "8px 12px 0" }}
            >
              <span style={{ minWidth: 0, flex: 1 }}>{errMsg}</span>
              <button type="button" className="orca-banner-close" aria-label="关闭提示" onClick={() => setErrMsg("")}>×</button>
            </div>
          )}
          {statusMsg && (
            <div
              className="orca-badge ok orca-banner"
              role="status"
              style={{ margin: "6px 12px 0" }}
            >
              <span style={{ minWidth: 0, flex: 1 }}>{statusMsg}</span>
              <button type="button" className="orca-banner-close" aria-label="关闭提示" onClick={() => setStatusMsg("")}>×</button>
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
                      <div className="orca-row between">
                        <strong style={{ fontSize: 12 }}>自定义教学 Agent / 预设迁移</strong>
                        <div className="orca-row">
                          <button
                            type="button"
                            className="orca-btn"
                            onClick={async () => {
                              try {
                                const res = await client.exportMathAgents(false);
                                const url = URL.createObjectURL(
                                  new Blob([res.json || "[]"], { type: "application/json" }),
                                );
                                const a = document.createElement("a");
                                a.href = url;
                                a.download = "math-agents.json";
                                a.click();
                                URL.revokeObjectURL(url);
                                setStatusMsg("已导出教学 Agent 预设 JSON");
                              } catch (err: any) {
                                setErrMsg(err?.message || "导出预设失败");
                              }
                            }}
                          >
                            导出 JSON
                          </button>
                          <button
                            type="button"
                            className="orca-btn"
                            onClick={() => {
                              const picker = document.createElement("input");
                              picker.type = "file";
                              picker.accept = ".json,application/json";
                              picker.onchange = async () => {
                                const f = picker.files?.[0];
                                if (!f) return;
                                try {
                                  const text = await f.text();
                                  const imp = await client.importMathAgents(text);
                                  const res = await client.listMathAgents();
                                  if (res?.agents?.length) setMathAgents(res.agents);
                                  setStatusMsg(`已导入 ${imp?.imported || 0} 个教学 Agent`);
                                } catch (err: any) {
                                  setErrMsg(err?.message || "导入预设失败");
                                }
                              };
                              picker.click();
                            }}
                          >
                            导入 JSON
                          </button>
                        </div>
                      </div>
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
                        {orcaAgents.map((a) => {
                          const kindLabel =
                            a.agentType === "terminal_cli"
                              ? "终端CLI"
                              : a.agentType === "paired_remote"
                                ? "远端"
                                : "对话";
                          return (
                            <option key={a.id} value={a.id}>
                              {a.name} [{kindLabel}] {a.authReady ? "●" : ""}
                            </option>
                          );
                        })}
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

                <div style={{ display: "grid", gap: 6, fontSize: 11.5 }}>
                  <div className="orca-row between">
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
                    <div className="orca-dock-group" role="group" aria-label="上下文范围">
                      <button
                        type="button"
                        aria-pressed={ctxScope === "selection"}
                        onClick={() => {
                          setCtxScope("selection");
                          syncCanvasSnapshot(includeScreenshot, "selection", excludedCtxIds);
                        }}
                      >
                        选区优先
                      </button>
                      <button
                        type="button"
                        aria-pressed={ctxScope === "page"}
                        onClick={() => {
                          setCtxScope("page");
                          syncCanvasSnapshot(includeScreenshot, "page", excludedCtxIds);
                        }}
                      >
                        整页
                      </button>
                    </div>
                  </div>
                  <div className="orca-row between">
                    <button
                      type="button"
                      className="orca-icon-btn"
                      onClick={() => syncCanvasSnapshot(includeScreenshot)}
                    >
                      {contextPreview
                        ? `${contextPreview.scope === "selection" && contextPreview.selection.length ? "选区" : "本页"}·${contextPreview.formulas.length}公式·${contextPreview.inkCount}笔迹`
                        : "同步画布"}
                    </button>
                    {excludedCtxIds.length > 0 && (
                      <button
                        type="button"
                        className="orca-btn"
                        onClick={() => {
                          setExcludedCtxIds([]);
                          syncCanvasSnapshot(includeScreenshot, ctxScope, []);
                        }}
                      >
                        恢复排除项({excludedCtxIds.length})
                      </button>
                    )}
                  </div>
                  {includeContext && contextPreview && (
                    <div className="orca-ctx-chips" aria-label="已附带上下文元素">
                      {[
                        ...contextPreview.selection.map((s) => ({
                          id: s.id,
                          label: s.latex ? `选中公式: ${s.latex.slice(0, 18)}` : `选中 ${s.kind}`,
                        })),
                        ...contextPreview.formulas
                          .filter((f) => !contextPreview.selection.some((s) => s.id === f.id))
                          .map((f) => ({
                            id: f.id,
                            label: `公式: ${f.latex.slice(0, 18)}`,
                          })),
                        ...contextPreview.texts
                          .filter((t) => !contextPreview.selection.some((s) => s.id === t.id))
                          .map((t) => ({
                            id: t.id,
                            label: `文本: ${t.text.slice(0, 14)}`,
                          })),
                      ]
                        .slice(0, 12)
                        .map((chip) => (
                          <span key={chip.id} className="orca-ctx-chip">
                            <span>{chip.label}</span>
                            <button
                              type="button"
                              aria-label={`移除上下文 ${chip.id}`}
                              title="从本次发送上下文中移除"
                              onClick={() => {
                                const next = [...excludedCtxIds, chip.id];
                                setExcludedCtxIds(next);
                                syncCanvasSnapshot(includeScreenshot, ctxScope, next);
                              }}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                    </div>
                  )}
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
                        <RichMessage text={sanitizeDisplayText(m.text, m.role)} assistant={m.role === "assistant"} onInsert={handleInsertMessage} />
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

          {tab === "tasks" && (
            <div className="orca-ws-body">
              <div className="orca-row between">
                <strong>Orca 任务队列 ({tasks.length})</strong>
                <button
                  type="button"
                  className="orca-btn"
                  onClick={refreshTasksAndAudit}
                >
                  <RefreshCw size={13} /> 刷新
                </button>
              </div>
              {tasks.length === 0 ? (
                <div className="orca-card">暂无持久化的 Agent 任务记录。</div>
              ) : (
                tasks.map((t) => {
                  const st = String(t.status || "created");
                  const isTerminal = ["succeeded", "failed", "cancelled"].includes(st);
                  const badgeCls =
                    st === "succeeded"
                      ? "ok"
                      : st === "failed" || st === "cancelled"
                        ? "err"
                        : "warn";
                  return (
                    <div key={t.taskId} className="orca-task-row">
                      <div className="orca-row between">
                        <strong>{t.mathAgentId || t.roleId || t.agentId || "Agent"}</strong>
                        <span className={`orca-badge ${badgeCls}`}>
                          {TASK_STATUS_LABEL[st] || st}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: "var(--mute, #5e6f87)" }}>
                        节点 {t.nodeId || "local"} · {t.agentId} · {t.taskId}
                      </div>
                      {t.prompt && (
                        <div style={{ wordBreak: "break-word" }}>
                          {String(t.prompt).slice(0, 140)}
                        </div>
                      )}
                      {t.error && (
                        <div style={{ color: "#c23b3b", fontSize: 11 }}>{t.error}</div>
                      )}
                      {!isTerminal && (
                        <div className="orca-row">
                          <button
                            type="button"
                            className="orca-btn danger"
                            onClick={async () => {
                              await client.cancelTask(t.taskId, "用户手动取消").catch(() => {});
                              await refreshTasksAndAudit();
                            }}
                          >
                            <Ban size={12} /> 取消任务
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              <div className="orca-row between" style={{ marginTop: 6 }}>
                <strong>Bridge 审计日志 ({auditEntries.length})</strong>
              </div>
              {auditEntries.slice(0, 20).map((entry, idx) => (
                <div key={entry.id || idx} className="orca-audit-item">
                  <div className="orca-row between">
                    <strong>{entry.type}</strong>
                    <span style={{ fontSize: 10.5, color: "var(--mute, #5e6f87)" }}>
                      {entry.ts ? new Date(entry.ts).toLocaleTimeString() : ""}
                    </span>
                  </div>
                  <div style={{ fontSize: 11, opacity: 0.85, wordBreak: "break-all" }}>
                    {[entry.taskId, entry.status, entry.nodeId, entry.summary]
                      .filter(Boolean)
                      .join(" · ") || JSON.stringify(entry)}
                  </div>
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
                  {["markdown", "excalidraw", "mathjson"].includes(previewArtifact.entry.type) && (
                    <pre className="orca-code">{previewArtifact.text}</pre>
                  )}
                  {previewArtifact.entry.type === "geogebra" && (
                    <span style={{ fontSize: 12 }}>
                      GeoGebra 课件 (.ggb, {Math.ceil((previewArtifact.entry.bytes || 0) / 1024)} KB) — 可下载或通过 GeoGebra 面板导入。
                    </span>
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
                <div className="orca-row between">
                  <strong>Multi-Node · 多 Orca 主机 ({nodes.length})</strong>
                  <button
                    type="button"
                    className="orca-btn"
                    onClick={() => setShowAddNode((v) => !v)}
                  >
                    <Plus size={13} /> 添加主机
                  </button>
                </div>
                {showAddNode && (
                  <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
                    <input
                      type="text"
                      placeholder="主机名称（如 实验室台式机）"
                      aria-label="新 Orca 主机名称"
                      value={nodeName}
                      onChange={(e) => setNodeName(e.target.value)}
                    />
                    <input
                      type="text"
                      placeholder="Bridge URL（如 https://mac-studio.ts.net:5447）"
                      aria-label="新 Orca 主机地址"
                      value={nodeUrl}
                      onChange={(e) => setNodeUrl(e.target.value)}
                    />
                    <div className="orca-row">
                      <select
                        aria-label="主机传输方式"
                        value={nodeTransport}
                        onChange={(e) => setNodeTransport(e.target.value)}
                      >
                        <option value="lan">局域网 LAN</option>
                        <option value="tailscale">Tailscale</option>
                        <option value="remote-https">远程 HTTPS</option>
                      </select>
                      <input
                        type="password"
                        placeholder="远端 Token（可选）"
                        aria-label="远端主机 Token"
                        value={nodeToken}
                        onChange={(e) => setNodeToken(e.target.value)}
                      />
                    </div>
                    <button
                      type="button"
                      className="orca-btn primary"
                      onClick={async () => {
                        try {
                          const res = await client.upsertNode({
                            name: nodeName.trim() || "远端主机",
                            hostUrl: nodeUrl.trim(),
                            transport: nodeTransport,
                            token: nodeToken.trim() || undefined,
                          });
                          if (res?.node?.id) {
                            await client.probeNode(res.node.id).catch(() => {});
                          }
                          setShowAddNode(false);
                          setNodeName("");
                          setNodeToken("");
                          await refreshNodesAndProviders();
                        } catch (err: any) {
                          setErrMsg(err?.message || "添加主机失败");
                        }
                      }}
                    >
                      保存并探测主机
                    </button>
                  </div>
                )}
                {nodes.map((n) => (
                  <div key={n.id} className="orca-task-row">
                    <div className="orca-row between">
                      <strong>
                        {n.name} {n.active ? "★ 当前" : ""}
                      </strong>
                      <span
                        className={`orca-badge ${
                          n.status === "online"
                            ? "ok"
                            : n.status === "offline"
                              ? "err"
                              : "warn"
                        }`}
                      >
                        {n.status === "online"
                          ? "在线"
                          : n.status === "offline"
                            ? "离线"
                            : "未探测"}
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: "var(--mute, #5e6f87)" }}>
                      {n.hostUrl} · {n.transport}
                      {n.orcaVersion ? ` · Orca ${n.orcaVersion}` : ""}
                      {n.lastError ? ` · ${n.lastError}` : ""}
                    </div>
                    <div className="orca-row">
                      {!n.active && (
                        <button
                          type="button"
                          className="orca-btn"
                          onClick={async () => {
                            await client.activateNode(n.id);
                            await refreshNodesAndProviders();
                          }}
                        >
                          设为当前
                        </button>
                      )}
                      <button
                        type="button"
                        className="orca-btn"
                        onClick={async () => {
                          await client.probeNode(n.id);
                          await refreshNodesAndProviders();
                        }}
                      >
                        探测
                      </button>
                      {!n.builtin && n.id !== "local" && (
                        <button
                          type="button"
                          className="orca-icon-btn"
                          aria-label={`删除主机 ${n.name}`}
                          onClick={async () => {
                            await client.deleteNode(n.id);
                            await refreshNodesAndProviders();
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {providers.length > 0 && (
                <div className="orca-card">
                  <strong>Agent Providers ({providers.length})</strong>
                  {providers.map((p) => {
                    const isReady = p.status === "online" || p.status === "configured";
                    return (
                      <div key={p.id} className="orca-row between" style={{ fontSize: 12 }}>
                        <span>
                          <strong>{p.name}</strong> ({p.kind})
                        </span>
                        <span className={`orca-badge ${isReady ? "ok" : "warn"}`}>
                          {p.status === "online"
                            ? "在线"
                            : p.status === "configured"
                              ? "已配置"
                              : p.status === "degraded"
                                ? "降级"
                                : "未配置"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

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
