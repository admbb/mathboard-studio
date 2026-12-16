const http = require("node:http");
const modelManager = require("../services/ocr/model-manager.cjs");
const online = require("../services/ocr/online.cjs");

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
  const configGet = req.url === "/api/ocr/config" && req.method === "GET";
  const configPost = req.url === "/api/ocr/config" && req.method === "POST";
  const modelRoute = ({"GET /api/ocr/model/status":"getStatus", "POST /api/ocr/model/download":"startDownload", "POST /api/ocr/model/cancel":"cancelDownload", "POST /api/ocr/model/delete":"deleteModel", "POST /api/ocr/model/start":"startService"})[req.method + " " + req.url];
  const envRoute = ({"GET /api/ocr/env/status":"getEnvStatus", "POST /api/ocr/env/install":"startEnvInstall", "POST /api/ocr/env/cancel":"cancelEnvInstall", "POST /api/ocr/env/delete":"deleteEnv"})[req.method + " " + req.url];
  const modelGet = modelRoute === "getStatus" || envRoute === "getEnvStatus";
  if (!health && !configGet && !configPost && !modelRoute && !envRoute && (req.url !== "/api/ocr/recognize" || req.method !== "POST"))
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
      req.headers.origin !== (req.socket.encrypted ? "https://" : "http://") + req.headers.host &&
      !((configGet || modelGet) && !req.headers.origin && (req.headers["sec-fetch-site"] === "same-origin" || req.headers.referer === (req.socket.encrypted ? "https://" : "http://") + req.headers.host || (req.headers.referer || "").startsWith((req.socket.encrypted ? "https://" : "http://") + req.headers.host + "/"))))
  )
    return reply(403, "请从白板页面发起识别");
  const send = (status, data) => { if (!res.writableEnded && !res.destroyed) res.writeHead(status, {"Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store"}).end(JSON.stringify(data)); };
  if (envRoute) { try {
    if (envRoute === 'startEnvInstall') {
      let size = 0, parts = []; for await (const chunk of req) { size += chunk.length; if (size > 1024) return reply(413, '请求过长'); parts.push(chunk); }
      let value; try { value = size ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {}; } catch { return reply(400, 'JSON 格式错误'); }
      const variant = value && Object.prototype.hasOwnProperty.call(value, 'variant') ? value.variant : undefined;
      if (variant !== undefined && !['cuda', 'cpu', 'mps'].includes(variant)) return reply(400, '运行环境类型仅支持 cuda、cpu 或 mps');
      return send(200, await modelManager.startEnvInstall(variant));
    }
    return send(200, await modelManager[envRoute]());
  } catch (e) { return reply(e.status || 500, e.message); } }
  if (modelRoute) { try { return send(200, await modelManager[modelRoute]()); } catch (e) { return reply(e.status || 500, e.message); } }
  if (configGet) return send(200, online.getPublicConfig());
  if (configPost) {
    if (String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase() !== "application/json") return reply(415, "仅支持 JSON 请求");
    let size = 0, parts = [];
    try { for await (const chunk of req) { size += chunk.length; if (size > 8192) return reply(413, "请求过长"); parts.push(chunk); } const value = JSON.parse(Buffer.concat(parts).toString("utf8")); return send(200, online.saveConfig(value)); } catch (e) { return reply(e.status || 400, e.status ? e.message : "JSON 格式错误"); }
  }
  if (health) {
    const config = online.getPublicConfig();
    const localReady = await new Promise(resolve => { const up = http.get({hostname:"127.0.0.1",port:5002,path:"/health"}, r => { r.resume(); resolve(r.statusCode >= 200 && r.statusCode < 300); }); up.setTimeout(1500, () => up.destroy()); up.on("error", () => resolve(false)); });
    return send(200, {ok:true, mode:config.mode, provider:config.provider, localModelInstalled:(await modelManager.getStatus()).installed, localReady, onlineReady:config[config.provider].configured, config});
  }
  const current = online.getPublicConfig();
  const mode = req.headers["x-ocr-mode"] || current.mode, provider = req.headers["x-ocr-provider"] || current.provider;
  if (!["local", "online"].includes(mode) || !["doubao", "gemini"].includes(provider)) return reply(400, "识别配置无效");
  if (mode === "local" && !(await modelManager.getStatus()).installed) return reply(503, "本地 OCR 模型尚未下载，请前往「设置 → 数学公式」下载模型，或切换为「在线 OCR」");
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
  if (mode === "online") { try { return send(200, await online.recognizeOnline({imageBuffer:body, provider})); } catch (e) { return reply(e.status || 502, e.status ? e.message : "在线识别服务不可用"); } }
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
