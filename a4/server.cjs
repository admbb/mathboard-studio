const crypto = require("node:crypto"),
  fs = require("node:fs"),
  http = require("node:http"),
  path = require("node:path");
const { Server: SocketIOServer } = require("socket.io");
const proxy = require("../studio/ocr-proxy.cjs");
const calcProxy = require("../studio/calc-proxy.cjs");
const videoProxy = require("../studio/video-proxy.cjs");
const { createVideoProxy } = videoProxy;
const orcaProxy = require("../studio/orca-proxy.cjs");
const syncProxy = require("../studio/sync-proxy.cjs");
const { classifyIp } = require("../orca/network.cjs");
const dir = process.env.A4_DIST
  ? path.resolve(process.env.A4_DIST)
  : path.join(__dirname, "dist");
const defaultRoomsDir = process.env.A4_ROOMS_DIR
  ? path.resolve(process.env.A4_ROOMS_DIR)
  : path.resolve(__dirname, "../../rooms");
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
function allowedRequest(req) {
  const local = req.socket.localAddress === "127.0.0.1";
  const authority = local
    ? "127.0.0.1:" + req.socket.localPort
    : host + ":" + port;
  const remoteIp = String(req.socket.remoteAddress || "");
  const lanOrTailscale =
    remoteIp.startsWith("192.168.100.") || classifyIp(remoteIp) === "tailscale";
  const ok =
    req.headers.host === authority &&
    (local ? remoteIp === "127.0.0.1" : lanOrTailscale) &&
    (!req.headers.origin || req.headers.origin === "http://" + authority);
  return { ok, local, authority };
}
async function readBody(req, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const b of req) {
    size += b.length;
    if (size > maxBytes) return null;
    chunks.push(b);
  }
  return Buffer.concat(chunks);
}
function fileEtag(filePath) {
  if (!fs.existsSync(filePath)) return '"0"';
  return (
    '"' +
    crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex") +
    '"'
  );
}
function writeAtomic(filePath, buf) {
  const tmp = filePath + ".tmp." + process.pid + "." + Date.now();
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, filePath);
}
async function handler(
  req,
  res,
  roomsDir,
  onScenePut,
  activeVideoProxy = videoProxy,
  activeOrcaProxy = orcaProxy,
) {
  const end = (code) => res.writeHead(code).end();
  const { ok, local, authority } = allowedRequest(req);
  if (!ok) return end(403);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "DENY");
  const file = req.url.split("?")[0].slice(1) || "index.html";
  if (file === "ggb" || file.startsWith("ggb/")) {
    if (req.method !== "GET" && req.method !== "HEAD") return end(405);
    let subpath;
    try { subpath = decodeURIComponent(file.slice(3).replace(/^\//, "")); }
    catch { return end(400); }
    if (subpath.includes("\\") || subpath.split("/").some((part) => part === "." || part === "..") || /[\x00-\x1f\x7f]/.test(subpath)) return end(400);
    const query = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
    res.removeHeader("X-Frame-Options");
    res.setHeader("Content-Security-Policy", "frame-ancestors 'self'");
    res.setHeader("Referrer-Policy", "no-referrer");
    const passGzip = subpath.startsWith("runtime/") && subpath !== "runtime/fonts.css";
    const headers = {};
    if (req.headers["if-none-match"]) headers["if-none-match"] = req.headers["if-none-match"];
    if (passGzip && String(req.headers["accept-encoding"] || "").includes("gzip")) headers["accept-encoding"] = "gzip";
    const upstream = http.request({ headers, hostname: "127.0.0.1", port: 5003, method: req.method, path: "/" + subpath.split("/").map(encodeURIComponent).join("/") + query, timeout: 10000 }, (up) => {
      if (up.headers["content-type"]) res.setHeader("Content-Type", up.headers["content-type"]);
      if (up.headers["cache-control"]) res.setHeader("Cache-Control", up.headers["cache-control"]);
      for (const name of ["etag", "vary", "content-encoding"]) if (up.headers[name]) res.setHeader(name, up.headers[name]);
      if (passGzip && up.headers["content-length"]) res.setHeader("Content-Length", up.headers["content-length"]);
      res.statusCode = up.statusCode || 502;
      if (subpath === "frame.html" && req.method === "GET") {
        const chunks = [];
        up.on("data", (chunk) => chunks.push(chunk));
        up.on("end", () => res.end(Buffer.concat(chunks).toString("utf8").replaceAll('href="/runtime/fonts.css"', 'href="/ggb/runtime/fonts.css"').replaceAll('src="/bridge.js"', 'src="/ggb/bridge.js"')));
        up.on("error", () => res.destroy());
      } else up.pipe(res);
    });
    upstream.on("timeout", () => upstream.destroy());
    upstream.on("error", () => { if (!res.headersSent) res.writeHead(502).end(); else res.destroy(); });
    upstream.end();
    return;
  }
  if (file === "a4-socket.io" || file.startsWith("a4-socket.io/")) return;
  if (file === "a4-health") {
    res.setHeader("X-MathBoard-A4", "2");
    res.setHeader("X-MathBoard-A4-Features", "calc,geo,collab,video,orca");
    return res.end("MathBoard A4");
  }
  const sceneMatch = /^api\/a4-room\/scenes\/([\w-]{20})$/.exec(file);
  if (sceneMatch) {
    const p = path.join(roomsDir, "a4_scenes_" + sceneMatch[1] + ".json");
    if (req.method === "GET") {
      if (!fs.existsSync(p)) return end(404);
      const data = fs.readFileSync(p);
      res.setHeader(
        "ETag",
        '"' + crypto.createHash("sha256").update(data).digest("hex") + '"',
      );
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.end(data);
    }
    if (req.method !== "PUT") return end(405);
    const body = await readBody(req, 24 * 1024 * 1024);
    if (!body) return end(413);
    let parsed;
    try {
      parsed = JSON.parse(body.toString("utf8"));
    } catch {
      return end(400);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return end(400);
    }
    const curTag = fileEtag(p);
    const ifMatch = req.headers["if-match"];
    const match =
      curTag === '"0"' ? ifMatch === "0" || ifMatch === '"0"' : ifMatch === curTag;
    if (!match) {
      res.setHeader("ETag", curTag);
      return end(412);
    }
    writeAtomic(p, body);
    const nextTag =
      '"' + crypto.createHash("sha256").update(body).digest("hex") + '"';
    res.setHeader("ETag", nextTag);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    onScenePut?.(sceneMatch[1], nextTag);
    return res.end(JSON.stringify({ ok: true, etag: nextTag }));
  }
  const sourceMatch = /^api\/a4-room\/sources\/([0-9a-f]{64})$/.exec(file);
  if (sourceMatch) {
    const hash = sourceMatch[1];
    const p = path.join(roomsDir, "a4_pdf_" + hash + ".bin");
    if (req.method === "GET") {
      if (!fs.existsSync(p)) return end(404);
      res.setHeader("Content-Type", "application/pdf");
      return fs
        .createReadStream(p)
        .on("error", () => (res.headersSent ? res.destroy() : end(404)))
        .pipe(res);
    }
    if (req.method !== "PUT") return end(405);
    const body = await readBody(req, 64 * 1024 * 1024);
    if (!body) return end(413);
    const actual = crypto.createHash("sha256").update(body).digest("hex");
    if (actual !== hash) return end(400);
    if (!fs.existsSync(p)) writeAtomic(p, body);
    return end(204);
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
  if (file.startsWith("api/video/")) return activeVideoProxy(req, res, authority);
  if (file.startsWith("api/orca/")) return activeOrcaProxy(req, res, authority);
  if (file.startsWith("api/sync/")) return syncProxy(req, res, authority);
  if (!["GET", "HEAD"].includes(req.method)) return end(405);
  const safeRootFile = /^[\w.-]+$/.test(file);
  const safeFontFile = /^mathlive-fonts\/[\w.-]+\.woff2$/.test(file);
  if (
    (!safeRootFile && !safeFontFile) ||
    !Object.hasOwn(mime, file.split(".").at(-1))
  ) {
    return end(404);
  }
  const absPath = path.resolve(dir, file);
  const baseDir = path.resolve(dir);
  if (!absPath.startsWith(baseDir + path.sep)) return end(403);
  if (file === "sw.js") {
    res.setHeader("Service-Worker-Allowed", "/");
  }
  const stream = fs.createReadStream(absPath);
  stream.on("error", () => (res.headersSent ? res.destroy() : end(404)));
  res.setHeader("Content-Type", mime[file.split(".").at(-1)]);
  stream.pipe(res);
}
function createServer(opts = {}) {
  const activeRoomsDir = opts.roomsDir
    ? path.resolve(opts.roomsDir)
    : defaultRoomsDir;
  const activeVideoProxy = opts.videoFetch
    ? createVideoProxy({ fetchImpl: opts.videoFetch })
    : videoProxy;
  const activeOrcaProxy = opts.orcaProxy || orcaProxy;
  fs.mkdirSync(activeRoomsDir, { recursive: true });
  let io = null;
  const server = http.createServer((req, res) => {
    const p = (req.url || "").split("?")[0];
    if (p === "/a4-socket.io" || p.startsWith("/a4-socket.io/")) return;
    handler(
      req,
      res,
      activeRoomsDir,
      (roomId, tag) => io?.to(roomId).emit("scene-updated", { etag: tag }),
      activeVideoProxy,
      activeOrcaProxy,
    ).catch(() => res.destroy());
  });
  io = new SocketIOServer(server, {
    path: "/a4-socket.io",
    maxHttpBufferSize: 16 * 1024 * 1024,
    pingInterval: 5000,
    pingTimeout: 4000,
    allowRequest: (req, cb) => cb(null, allowedRequest(req).ok),
  });
  io.on("connection", (socket) => {
    let room = null;
    socket.on("join-room", async (id) => {
      if (room || typeof id !== "string" || !/^[\w-]{20}$/.test(id)) return;
      room = id;
      await socket.join(id);
      const ids = [...(io.sockets.adapter.rooms.get(id) || [])];
      if (ids.length === 1) socket.emit("first-in-room");
      else socket.to(id).emit("new-user", socket.id);
      io.to(id).emit("room-user-change", ids);
    });
    socket.on("doc-sync", (id, payload) => {
      if (!room || id !== room || !payload || typeof payload !== "object") return;
      socket.to(id).emit("doc-sync", { from: socket.id, ...payload });
    });
    socket.on("follow-page", (id, info) => {
      if (!room || id !== room || !info || typeof info !== "object") return;
      socket.to(id).emit("follow-page", {
        from: socket.id,
        bookId: typeof info.bookId === "string" ? info.bookId : "",
        pageId: typeof info.pageId === "string" ? info.pageId : "",
        pageIndex: Number.isFinite(Number(info.pageIndex)) ? Number(info.pageIndex) : 0,
      });
    });
    socket.on("disconnecting", () => {
      if (!room) return;
      const ids = [...(io.sockets.adapter.rooms.get(room) || [])].filter(
        (id) => id !== socket.id,
      );
      socket.to(room).emit("room-user-change", ids);
    });
    socket.emit("init-room");
  });
  return server;
}
module.exports = createServer;
if (require.main === module) createServer().listen(port, host);
