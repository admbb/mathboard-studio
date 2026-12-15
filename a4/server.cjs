const fs = require("node:fs"),
  http = require("node:http"),
  path = require("node:path");
const proxy = require("../studio/ocr-proxy.cjs");
const calcProxy = require("../studio/calc-proxy.cjs");
const dir = process.env.A4_DIST
  ? path.resolve(process.env.A4_DIST)
  : path.join(__dirname, "dist");
const host = process.env.A4_HOST || "192.168.100.82",
  port = Number(process.env.A4_PORT || 5080);
const mime = {
  html: "text/html; charset=utf-8",
  css: "text/css",
  js: "text/javascript",
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
  mjs: "text/javascript",
  svg: "image/svg+xml",
  json: "application/json",
};
async function handler(req, res) {
  const end = (code) => res.writeHead(code).end();
  const local = req.socket.localAddress === "127.0.0.1";
  const authority = local
    ? "127.0.0.1:" + req.socket.localPort
    : host + ":" + port;
  if (
    req.headers.host !== authority ||
    !(local
      ? req.socket.remoteAddress === "127.0.0.1"
      : req.socket.remoteAddress.startsWith("192.168.100.")) ||
    (req.headers.origin && req.headers.origin !== "http://" + authority)
  )
    return end(403);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "DENY");
  const file = req.url.split("?")[0].slice(1) || "index.html";
  if (file === "a4-health") {
    res.setHeader("X-MathBoard-A4", "2");
    return res.end("MathBoard A4");
  }
  if (file === "api/geo-health" && req.method === "GET") {
    const qPort = Number(
      new URL(req.url, "http://127.0.0.1").searchParams.get("port") || 5003,
    );
    const probePort =
      local && Number.isInteger(qPort) && qPort >= 1024 && qPort <= 65535
        ? qPort
        : 5003;
    const expectedAncestor = local
      ? "http://" + authority
      : "http://192.168.100.82:5080";
    const up = http.request(
      {
        hostname: "127.0.0.1",
        port: probePort,
        method: "HEAD",
        path: "/frame.html",
        headers: { host: "127.0.0.1:" + probePort },
        timeout: 2000,
      },
      (r) => {
        r.resume();
        const csp = String(r.headers["content-security-policy"] || "");
        const ok = r.statusCode === 200 && csp.includes(expectedAncestor);
        if (!res.writableEnded) {
          res.writeHead(200, {
            "Content-Type": "application/json; charset=utf-8",
          });
          res.end(JSON.stringify({ ok }));
        }
      },
    );
    up.on("timeout", () => up.destroy());
    up.on("error", () => {
      if (!res.writableEnded) {
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        res.end(JSON.stringify({ ok: false }));
      }
    });
    up.end();
    return;
  }
  if (file.startsWith("api/ocr/")) return proxy(req, res, authority);
  if (file.startsWith("api/calc/")) return calcProxy(req, res, authority);
  if (!["GET", "HEAD"].includes(req.method)) return end(405);
  if (!/^[\w.-]+$/.test(file) || !Object.hasOwn(mime, file.split(".").at(-1)))
    return end(404);
  const stream = fs.createReadStream(path.join(dir, file));
  stream.on("error", () => (res.headersSent ? res.destroy() : end(404)));
  res.setHeader("Content-Type", mime[file.split(".").at(-1)]);
  stream.pipe(res);
}
function createServer() {
  return http.createServer((req, res) =>
    handler(req, res).catch(() => res.destroy()),
  );
}
module.exports = createServer;
if (require.main === module) createServer().listen(port, host);
