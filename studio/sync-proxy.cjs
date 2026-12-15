const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const STUDENT_ROLES = new Set(["student", "guest", "readonly", "view-only"]);

function readLocalSyncToken() {
  if (process.env.SYNC_AUTH_TOKEN) return process.env.SYNC_AUTH_TOKEN.trim();
  const authPath = path.resolve(
    process.env.SYNC_DATA_DIR || path.resolve(__dirname, "../.sync-data"),
    "auth.json",
  );
  if (!fs.existsSync(authPath)) return "";
  try {
    return String(JSON.parse(fs.readFileSync(authPath, "utf8")).token || "");
  } catch {
    return "";
  }
}

function createSyncProxy(opts = {}) {
  const targetPort = Number(opts.port || process.env.SYNC_PORT || 5006);

  return async function syncProxy(req, res, lanAuthority) {
    const reply = (code, error) => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(code, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({ ok: false, error }));
    };

    const role = String(req.headers["x-mathboard-role"] || "").trim().toLowerCase();
    const roomMode = String(req.headers["x-mathboard-room-mode"] || "")
      .trim()
      .toLowerCase();
    if (STUDENT_ROLES.has(role) || STUDENT_ROLES.has(roomMode)) {
      return reply(403, "只读/学生分享端禁止推送同步请求");
    }

    const reqUrl = String(req.url || "/");
    if (!reqUrl.startsWith("/api/sync/")) {
      return reply(404, "无效的同步代理路径");
    }

    const isLocalHost = req.socket?.remoteAddress === "127.0.0.1";
    const isLan =
      lanAuthority &&
      req.headers.host === lanAuthority &&
      (String(req.socket?.remoteAddress || "").startsWith("192.168.100.") ||
        isLocalHost);
    if (
      !req.socket?.encrypted &&
      !isLan &&
      !isLocalHost &&
      req.headers.host !== "127.0.0.1:5000" &&
      req.headers.host !== "127.0.0.1:5001"
    ) {
      return reply(403, "同步代理访问来源未授权");
    }

    const bodyChunks = [];
    let bodyLen = 0;
    const maxBytes = 96 * 1024 * 1024;
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method || "")) {
      for await (const c of req) {
        bodyLen += c.length;
        if (bodyLen > maxBytes) return reply(413, "请求体过大");
        bodyChunks.push(c);
      }
    }
    const body = bodyChunks.length ? Buffer.concat(bodyChunks) : null;

    const fwdHeaders = {
      host: "127.0.0.1:" + targetPort,
    };
    for (const h of ["authorization", "content-type", "accept"]) {
      if (req.headers[h]) fwdHeaders[h] = req.headers[h];
    }
    if (!fwdHeaders.authorization) {
      const localToken = readLocalSyncToken();
      if (localToken) fwdHeaders.authorization = "Bearer " + localToken;
    }
    if (body) fwdHeaders["content-length"] = String(body.length);

    const up = http.request(
      {
        hostname: "127.0.0.1",
        port: targetPort,
        method: req.method,
        path: reqUrl,
        headers: fwdHeaders,
      },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode || 502, {
          "Content-Type":
            upstreamRes.headers["content-type"] || "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        upstreamRes.on("error", () => res.destroy());
        upstreamRes.pipe(res);
      },
    );
    up.on("error", () => reply(502, "本地 Sync Server 未启动，请点击或运行 Sync Server"));
    if (body) up.write(body);
    up.end();
  };
}

const defaultProxy = createSyncProxy();
module.exports = Object.assign(defaultProxy, { createSyncProxy });
