const http = require("node:http");

// Never forward an arbitrary target or browser cookies.
module.exports = async function ocr(req, res, lanAuthority) {
  const reply = (code, error) => {
    if (res.writableEnded || res.destroyed) return;
    res
      .writeHead(code, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      })
      .end(JSON.stringify({ error }));
  };
  const health = req.url === "/api/ocr/health" && req.method === "GET";
  if (!health && (req.url !== "/api/ocr/recognize" || req.method !== "POST"))
    return reply(405, "识别请求格式错误");
  if (
    (!req.socket.encrypted &&
      !(
        lanAuthority === "192.168.100.82:5080" &&
        req.headers.host === lanAuthority &&
        req.socket.remoteAddress.startsWith("192.168.100.")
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
    return reply(403, "请从白板页面发起识别");
  let body,
    headers = { origin: "http://127.0.0.1:5000" };
  if (!health) {
    const size = Number(req.headers["content-length"]);
    if (!Number.isInteger(size) || size <= 0 || size >= 16000000)
      return reply(413, "图片过大或为空，请重新选取");
    if (req.headers["content-type"] !== "image/png")
      return reply(415, "仅支持 PNG 图片");
    let cuts;
    try {
      cuts = JSON.parse(req.headers["x-cuts"] || "[]");
    } catch {}
    if (
      !Array.isArray(cuts) ||
      cuts.length > 23 ||
      !cuts.every((n) => Number.isInteger(n) && n > 0 && n < 12500000)
    )
      return reply(400, "请检查公式分行");
    headers = {
      ...headers,
      "content-type": "image/png",
      "x-cuts": JSON.stringify(cuts),
      "content-length": size,
    };
    const parts = [];
    let n = 0;
    for await (const part of req) {
      n += part.length;
      if (n > size) return reply(413, "图片过大");
      parts.push(part);
    }
    if (n !== size) return reply(400, "图片传输不完整");
    body = Buffer.concat(parts);
  }
  const up = http.request(
    {
      hostname: "127.0.0.1",
      port: 5002,
      method: req.method,
      path: health ? "/health" : "/recognize",
      headers,
    },
    (response) => {
      if (!response.headers["content-type"]?.startsWith("application/json")) {
        response.resume();
        return reply(502, "识别服务响应异常，请检查主机服务");
      }
      res.writeHead(response.statusCode, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.on("error", () => res.destroy());
      response.pipe(res);
    },
  );
  up.setTimeout(health ? 4000 : 150000, () => {
    reply(504, "识别超时，请减少分行或缩小选区");
    up.destroy();
  });
  up.on("error", () =>
    reply(503, "白板主机上的 UniMERNet 尚未就绪，请稍后重试"),
  );
  res.on("close", () => up.destroy());
  up.end(body);
};
