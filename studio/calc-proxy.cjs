const http = require("node:http");

// Same-origin proxy from MathBoard A4 / local Studio to local SymPy service on 127.0.0.1:5004.
module.exports = async function calcProxy(req, res, lanAuthority) {
  const reply = (code, note) => {
    if (res.writableEnded || res.destroyed) return;
    res
      .writeHead(code, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      })
      .end(JSON.stringify({ status: "invalid", note }));
  };

  const health = req.url === "/api/calc/health" && req.method === "GET";
  const upstreamPath = health
    ? "/health"
    : req.method === "POST" && req.url === "/api/calc/v1/calculate"
      ? "/v1/calculate"
      : req.method === "POST" && req.url === "/api/calc/v1/steps"
        ? "/v1/steps"
        : "";
  if (!upstreamPath) return reply(405, "计算请求格式错误");

  if (
    (!req.socket.encrypted &&
      !(
        lanAuthority === "192.168.100.82:5080" &&
        req.headers.host === lanAuthority &&
        req.socket.remoteAddress?.startsWith("192.168.100.")
      ) &&
      !(
        lanAuthority === "127.0.0.1:" + req.socket.localPort &&
        req.headers.host === lanAuthority &&
        req.socket.remoteAddress === "127.0.0.1"
      ) &&
      (req.headers.host !== "127.0.0.1:5000" ||
        req.socket.remoteAddress !== "127.0.0.1")) ||
    (!health &&
      req.headers.origin !==
        (req.socket.encrypted ? "https://" : "http://") + req.headers.host)
  )
    return reply(403, "请从白板页面发起计算");

  let body;
  const headers = {
    host: "127.0.0.1:5004",
    origin: "http://127.0.0.1:5000",
  };

  if (!health) {
    const ctype = (req.headers["content-type"] || "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (ctype !== "application/json") return reply(415, "仅支持 JSON 计算请求");
    const size = Number(req.headers["content-length"]);
    if (!Number.isInteger(size) || size <= 0 || size > 8192)
      return reply(413, "表达式请求过长或为空");
    const parts = [];
    let n = 0;
    for await (const part of req) {
      n += part.length;
      if (n > 8192 || n > size) return reply(413, "表达式请求过长");
      parts.push(part);
    }
    if (n !== size) return reply(400, "请求传输不完整");
    body = Buffer.concat(parts);
    headers["content-type"] = "application/json";
    headers["content-length"] = String(body.length);
  }

  const up = http.request(
    {
      hostname: "127.0.0.1",
      port: 5004,
      method: req.method,
      path: upstreamPath,
      headers,
    },
    (response) => {
      if (!response.headers["content-type"]?.startsWith("application/json")) {
        response.resume();
        return reply(502, "计算服务响应异常，请检查主机服务");
      }
      res.writeHead(response.statusCode, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.on("error", () => res.destroy());
      response.pipe(res);
    },
  );
  up.setTimeout(health ? 4000 : 15000, () => {
    reply(504, "计算超时，请简化表达式");
    up.destroy();
  });
  up.on("error", () =>
    reply(503, "白板主机上的 SymPy 计算服务尚未就绪"),
  );
  res.on("close", () => up.destroy());
  up.end(body);
};
