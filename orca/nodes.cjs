const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");
const { SecurityError } = require("./security.cjs");

function writeAtomic(filePath, data) {
  const tmp = filePath + ".tmp." + process.pid + "." + Date.now();
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, filePath);
}

function sanitizeNodePublic(node) {
  if (!node) return null;
  const { token, authToken, ...rest } = node;
  return {
    ...rest,
    hasToken: Boolean(token || authToken),
  };
}

function httpProbeHealth(hostUrl, timeoutMs = 2500) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL("/health", hostUrl);
    } catch {
      return resolve({ ok: false, error: "地址格式无效" });
    }
    const mod = parsed.protocol === "https:" ? https : http;
    const req = mod.request(
      parsed,
      { method: "GET", timeout: timeoutMs, rejectUnauthorized: false },
      (res) => {
        const chunks = [];
        res.on("data", (d) => chunks.push(d));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            statusCode: res.statusCode,
            json,
          });
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("探活超时")));
    req.on("error", (err) => resolve({ ok: false, error: err.message }));
    req.end();
  });
}

function createNodeManager(dataDir, opts = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const filePath = path.join(dataDir, "nodes.json");
  const localDefaultUrl =
    opts.localUrl ||
    `http://127.0.0.1:${Number(opts.httpPort || process.env.ORCA_BRIDGE_PORT || 5005)}`;

  function defaultLocalNode() {
    return {
      id: "local",
      name: `本机教师工作站 (${os.hostname()})`,
      hostUrl: localDefaultUrl,
      transport: "localhost",
      os: `${os.platform()} ${os.release()}`,
      orcaVersion: null,
      agents: [],
      capabilities: ["mcp-v2", "canvas-action-sdk"],
      status: "online",
      authState: "ready",
      builtin: true,
      active: true,
      lastSeen: Date.now(),
    };
  }

  function loadRaw() {
    try {
      if (!fs.existsSync(filePath)) return [defaultLocalNode()];
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      const arr = Array.isArray(parsed) ? parsed : [];
      if (!arr.some((n) => n.id === "local")) {
        arr.unshift(defaultLocalNode());
      }
      return arr;
    } catch {
      return [defaultLocalNode()];
    }
  }

  function saveRaw(nodes) {
    writeAtomic(filePath, nodes);
  }

  function list() {
    const rows = loadRaw();
    if (!rows.some((n) => n.active)) rows[0].active = true;
    return rows.map(sanitizeNodePublic);
  }

  function getActive() {
    const rows = loadRaw();
    return sanitizeNodePublic(rows.find((n) => n.active) || rows[0]);
  }

  function upsert(spec) {
    const rawUrl = String(spec?.hostUrl || "").trim().replace(/\/+$/, "");
    let u;
    try {
      u = new URL(rawUrl);
    } catch {
      throw new SecurityError("节点地址必须是有效 HTTP/HTTPS URL", 400, "INVALID_NODE_URL");
    }
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) {
      throw new SecurityError("节点地址协议或格式受限", 400, "INVALID_NODE_URL");
    }
    const id = String(spec?.id || "").trim() || "node_" + crypto.randomBytes(5).toString("hex");
    const rows = loadRaw();
    const idx = rows.findIndex((n) => n.id === id);
    const nextNode = {
      ...(idx >= 0 ? rows[idx] : {}),
      id,
      name: String(spec?.name || u.host).trim().slice(0, 64),
      hostUrl: u.origin + (u.pathname === "/" ? "" : u.pathname),
      transport: spec?.transport || (u.hostname === "127.0.0.1" || u.hostname === "localhost" ? "localhost" : "remote"),
      os: spec?.os ? String(spec.os).slice(0, 48) : rows[idx]?.os || "unknown",
      orcaVersion: rows[idx]?.orcaVersion || null,
      agents: rows[idx]?.agents || [],
      capabilities: rows[idx]?.capabilities || [],
      status: "unknown",
      authState: spec?.token ? "configured" : rows[idx]?.authState || "unconfigured",
      ...(spec?.token ? { token: String(spec.token).trim() } : {}),
      builtin: idx >= 0 ? Boolean(rows[idx].builtin) : false,
      active: idx >= 0 ? Boolean(rows[idx].active) : false,
      lastSeen: rows[idx]?.lastSeen || Date.now(),
    };
    if (idx >= 0) rows[idx] = nextNode;
    else rows.push(nextNode);
    saveRaw(rows);
    return sanitizeNodePublic(nextNode);
  }

  function remove(id) {
    if (id === "local") {
      throw new SecurityError("默认本机 Orca 节点不可删除", 400, "CANNOT_DELETE_LOCAL_NODE");
    }
    const rows = loadRaw();
    const next = rows.filter((n) => n.id !== id);
    if (next.length === rows.length) return false;
    if (!next.some((n) => n.active) && next[0]) next[0].active = true;
    saveRaw(next);
    return true;
  }

  function setActive(id) {
    const rows = loadRaw();
    if (!rows.some((n) => n.id === id)) return null;
    for (const n of rows) n.active = n.id === id;
    saveRaw(rows);
    return sanitizeNodePublic(rows.find((n) => n.id === id));
  }

  async function probe(id, localSnapshot = null) {
    const rows = loadRaw();
    const idx = rows.findIndex((n) => n.id === id);
    if (idx < 0) return null;
    const node = rows[idx];

    if (node.id === "local" && localSnapshot) {
      rows[idx] = {
        ...node,
        os: `${os.platform()} ${os.release()}`,
        orcaVersion: localSnapshot.orcaVersion || node.orcaVersion,
        agents: Array.isArray(localSnapshot.agents) ? localSnapshot.agents : node.agents,
        capabilities: Array.isArray(localSnapshot.capabilities)
          ? localSnapshot.capabilities
          : node.capabilities,
        status: localSnapshot.available ? "online" : "degraded",
        authState: "ready",
        lastSeen: Date.now(),
        lastError: null,
      };
      saveRaw(rows);
      return sanitizeNodePublic(rows[idx]);
    }

    const res = await httpProbeHealth(node.hostUrl, 2500);
    rows[idx] = {
      ...node,
      status: res.ok ? "online" : "offline",
      orcaVersion: res.json?.orcaVersion || res.json?.version || node.orcaVersion,
      lastSeen: res.ok ? Date.now() : node.lastSeen,
      lastError: res.ok ? null : res.error || `HTTP ${res.statusCode || 0}`,
    };
    saveRaw(rows);
    return sanitizeNodePublic(rows[idx]);
  }

  return {
    list,
    getActive,
    upsert,
    remove,
    setActive,
    probe,
  };
}

module.exports = {
  createNodeManager,
};
