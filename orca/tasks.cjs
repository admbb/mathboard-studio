const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const TASK_STATES = new Set([
  "created",
  "queued",
  "dispatched",
  "running",
  "waiting_approval",
  "succeeded",
  "failed",
  "cancelled",
  "unknown",
]);

function writeAtomic(filePath, data) {
  const tmp = filePath + ".tmp." + process.pid + "." + Date.now();
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, filePath);
}

function createTaskManager(dataDir, onEvent) {
  fs.mkdirSync(dataDir, { recursive: true });
  const tasksFile = path.join(dataDir, "tasks.json");
  const auditFile = path.join(dataDir, "audit.jsonl");

  function loadTasks() {
    try {
      if (!fs.existsSync(tasksFile)) return [];
      const arr = JSON.parse(fs.readFileSync(tasksFile, "utf8"));
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function saveTasks(rows) {
    writeAtomic(tasksFile, rows.slice(0, 300));
  }

  function appendAudit(entry) {
    const rec = {
      id: "aud_" + crypto.randomBytes(6).toString("hex"),
      timestamp: Date.now(),
      ...entry,
    };
    try {
      fs.appendFileSync(auditFile, JSON.stringify(rec) + "\n", "utf8");
    } catch {
      // Ignore audit append failure
    }
    return rec;
  }

  function listAudit(limit = 100) {
    if (!fs.existsSync(auditFile)) return [];
    try {
      const lines = fs
        .readFileSync(auditFile, "utf8")
        .trim()
        .split(/\r?\n/)
        .filter(Boolean);
      return lines
        .slice(-Math.max(1, Math.min(500, Number(limit || 100))))
        .reverse()
        .map((l) => JSON.parse(l));
    } catch {
      return [];
    }
  }

  function createTask({
    nodeId = "local",
    agentId = "codex",
    roleId = "MathText",
    sessionId = "",
    prompt = "",
    documentId = "",
    pageId = "",
    baseRevision = 0,
    contextSummary = null,
    status = "created",
  } = {}) {
    const now = Date.now();
    const task = {
      taskId: "task_" + crypto.randomBytes(8).toString("hex"),
      nodeId,
      agentId,
      roleId,
      sessionId,
      prompt: String(prompt || "").slice(0, 2000),
      documentId,
      pageId,
      baseRevision: Number(baseRevision || 0),
      contextSummary,
      status: TASK_STATES.has(status) ? status : "created",
      operations: [],
      error: null,
      createdAt: now,
      updatedAt: now,
    };
    const rows = loadTasks();
    rows.unshift(task);
    saveTasks(rows);
    appendAudit({
      type: "task:created",
      taskId: task.taskId,
      agentId,
      roleId,
      nodeId,
      status: task.status,
    });
    onEvent?.("task:updated", task);
    return task;
  }

  function transition(taskId, nextStatus, patch = {}) {
    if (!TASK_STATES.has(nextStatus)) {
      throw new Error(`非法任务状态: ${nextStatus}`);
    }
    const rows = loadTasks();
    const idx = rows.findIndex((t) => t.taskId === taskId);
    if (idx < 0) return null;
    const prev = rows[idx];
    const updated = {
      ...prev,
      ...patch,
      status: nextStatus,
      updatedAt: Date.now(),
    };
    rows[idx] = updated;
    saveTasks(rows);
    appendAudit({
      type: "task:transition",
      taskId,
      from: prev.status,
      to: nextStatus,
      sessionId: updated.sessionId || undefined,
      note: patch.error || patch.summary || undefined,
    });
    onEvent?.("task:updated", updated);
    return updated;
  }

  function markUnknown(taskId, reason = "连接中断或等待超时，状态未知，未自动重发") {
    return transition(taskId, "unknown", {
      error: String(reason),
      unknownAt: Date.now(),
    });
  }

  function cancelTask(taskId, reason = "教师主动取消任务") {
    return transition(taskId, "cancelled", { error: String(reason) });
  }

  function getTask(taskId) {
    return loadTasks().find((t) => t.taskId === taskId) || null;
  }

  function listTasks({ status, sessionId, nodeId } = {}) {
    return loadTasks().filter(
      (t) =>
        (!status || t.status === status) &&
        (!sessionId || t.sessionId === sessionId) &&
        (!nodeId || t.nodeId === nodeId),
    );
  }

  return {
    TASK_STATES,
    createTask,
    transition,
    markUnknown,
    cancelTask,
    getTask,
    listTasks,
    appendAudit,
    listAudit,
  };
}

module.exports = {
  TASK_STATES,
  createTaskManager,
};
