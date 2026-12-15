const http = require("node:http");

const STUDENT_HEADER_VALUES = new Set(["student", "guest", "readonly", "view-only"]);

function createOrcaProxy(opts = {}) {
  const targetPort = Number(opts.port || process.env.ORCA_BRIDGE_PORT || 5005);

  return async function orcaProxy(req, res, lanAuthority) {
    const reply = (code, error, extra = {}) => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(code, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({ ok: false, error, ...extra }));
    };

    const role = String(req.headers["x-mathboard-role"] || "").trim().toLowerCase();
    const roomMode = String(req.headers["x-mathboard-room-mode"] || "")
      .trim()
      .toLowerCase();
    if (STUDENT_HEADER_VALUES.has(role) || STUDENT_HEADER_VALUES.has(roomMode)) {
      return reply(403, "学生/只读分享端禁止通过白板代理访问 Orca Agent", {
        code: "STUDENT_ISOLATED",
      });
    }

    const reqUrl = String(req.url || "/");
    const qIdx = reqUrl.indexOf("?");
    const pathname = qIdx >= 0 ? reqUrl.slice(0, qIdx) : reqUrl;
    const query = qIdx >= 0 ? reqUrl.slice(qIdx) : "";
    if (!pathname.startsWith("/api/orca/")) {
      return reply(404, "无效的 Orca 代理路径");
    }
    const upstreamPath = pathname.slice("/api/orca".length) + query;
    const isHealth = upstreamPath === "/health" && req.method === "GET";

    if (
      !isHealth &&
      !req.socket?.encrypted &&
      !(
        lanAuthority &&
        req.headers.host === lanAuthority &&
        (String(req.socket?.remoteAddress || "").startsWith("192.168.100.") ||
          req.socket?.remoteAddress === "127.0.0.1")
      ) &&
      req.headers.host !== "127.0.0.1:5000" &&
      req.headers.host !== "127.0.0.1:5001"
    ) {
      // Also allow loopback dynamically when authority matches
      const localAuth = "127.0.0.1:" + req.socket?.localPort;
      if (
        !(req.socket?.remoteAddress === "127.0.0.1" && req.headers.host === localAuth)
      ) {
        return reply(403, "请求来源未通过白板代理校验");
      }
    }

    if (
      req.headers.origin &&
      req.headers.origin !==
        (req.socket?.encrypted ? "https://" : "http://") + req.headers.host
    ) {
      return reply(403, "跨域请求已被代理拦截");
    }

    const bodyChunks = [];
    let bodyLen = 0;
    const maxBytes = 64 * 1024 * 1024;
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
      "x-orca-proxy-remote": String(req.socket?.remoteAddress || ""),
    };
    for (const h of [
      "authorization",
      "content-type",
      "accept",
      "x-mathboard-role",
      "x-mathboard-room-mode",
    ]) {
      if (req.headers[h]) fwdHeaders[h] = req.headers[h];
    }
    if (body) fwdHeaders["content-length"] = String(body.length);

    const up = http.request(
      {
        hostname: "127.0.0.1",
        port: targetPort,
        method: req.method,
        path: upstreamPath,
        headers: fwdHeaders,
      },
      (upstreamRes) => {
        const passHeaders = {
          "Content-Type":
            upstreamRes.headers["content-type"] || "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        };
        if (upstreamRes.headers["content-security-policy"]) {
          passHeaders["Content-Security-Policy"] =
            upstreamRes.headers["content-security-policy"];
        }
        if (upstreamRes.headers["x-content-type-options"]) {
          passHeaders["X-Content-Type-Options"] =
            upstreamRes.headers["x-content-type-options"];
        }
        res.writeHead(upstreamRes.statusCode || 502, passHeaders);
        upstreamRes.on("error", () => res.destroy());
        upstreamRes.pipe(res);
      },
    );

    const isEventStream = upstreamPath.startsWith("/v1/events") && req.method === "GET";
    if (!isEventStream) {
      up.setTimeout(40000, () => {
        reply(504, "Orca Bridge 请求超时");
        up.destroy();
      });
    }
    up.on("error", () =>
      reply(503, "Orca Bridge 服务尚未启动 (端口 " + targetPort + ")"),
    );
    up.end(body || undefined);
  };
}

const defaultProxy = createOrcaProxy();
defaultProxy.createOrcaProxy = createOrcaProxy;
module.exports = defaultProxy;
