const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");

const bridgeUrl = process.env.ORCA_BRIDGE_URL || "http://127.0.0.1:5005";
const defaultDataDir = path.resolve(
  process.env.ORCA_BRIDGE_DATA_DIR || path.join(__dirname, "../.orca-bridge"),
);

function resolveBridgeToken() {
  if (process.env.ORCA_BRIDGE_TOKEN) return process.env.ORCA_BRIDGE_TOKEN.trim();
  const secretPath = path.join(defaultDataDir, "bridge.secret");
  if (fs.existsSync(secretPath)) {
    return fs.readFileSync(secretPath, "utf8").trim();
  }
  return "";
}

function forwardRpcToBridge(payload) {
  return new Promise((resolve) => {
    let target;
    try {
      target = new URL("/mcp", bridgeUrl);
    } catch {
      return resolve({
        jsonrpc: "2.0",
        id: payload?.id ?? null,
        error: { code: -32603, message: "Invalid ORCA_BRIDGE_URL" },
      });
    }
    const token = resolveBridgeToken();
    const mod = target.protocol === "https:" ? https : http;
    const body = Buffer.from(JSON.stringify(payload), "utf8");
    const req = mod.request(
      target,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Length": String(body.length),
          "X-MathBoard-Role": "teacher",
          "X-MathBoard-Room-Mode": "local",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        timeout: 15000,
      },
      (res) => {
        const chunks = [];
        res.on("data", (d) => chunks.push(d));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8").trim();
          if (!text) return resolve(null);
          try {
            const parsed = JSON.parse(text);
            if (res.statusCode >= 400 && !parsed.jsonrpc) {
              return resolve({
                jsonrpc: "2.0",
                id: payload?.id ?? null,
                error: {
                  code: -32000,
                  message: parsed.error || `Bridge HTTP ${res.statusCode}`,
                },
              });
            }
            resolve(parsed);
          } catch {
            resolve({
              jsonrpc: "2.0",
              id: payload?.id ?? null,
              error: { code: -32603, message: `Invalid bridge response (${res.statusCode})` },
            });
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("Bridge MCP timeout")));
    req.on("error", (err) => {
      resolve({
        jsonrpc: "2.0",
        id: payload?.id ?? null,
        error: {
          code: -32001,
          message: `无法连接本地 Orca Bridge (${bridgeUrl}): ${err.message}`,
        },
      });
    });
    req.end(body);
  });
}

let buf = Buffer.alloc(0);
let useContentLength = false;

function writeMessage(obj) {
  if (!obj) return;
  const json = JSON.stringify(obj);
  if (useContentLength) {
    const body = Buffer.from(json, "utf8");
    process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
    process.stdout.write(body);
  } else {
    process.stdout.write(json + "\n");
  }
}

let queue = Promise.resolve();
function handleRawMessage(raw) {
  const s = raw.trim();
  if (!s) return;
  let parsed;
  try {
    parsed = JSON.parse(s);
  } catch {
    writeMessage({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
    return;
  }
  queue = queue.then(async () => {
    const res = await forwardRpcToBridge(parsed);
    if (res && parsed.id !== undefined && parsed.id !== null) {
      writeMessage(res);
    }
  });
}

function drainBuffer() {
  while (buf.length > 0) {
    const str = buf.toString("utf8");
    if (/^\s*Content-Length:/i.test(str)) {
      const headerEnd = buf.indexOf("\r\n\r\n");
      const altEnd = headerEnd >= 0 ? headerEnd : buf.indexOf("\n\n");
      const sepLen = headerEnd >= 0 ? 4 : 2;
      if (altEnd < 0) break;
      const headers = buf.subarray(0, altEnd).toString("utf8");
      const m = /Content-Length:\s*(\d+)/i.exec(headers);
      if (!m) {
        buf = buf.subarray(altEnd + sepLen);
        continue;
      }
      const len = Number(m[1]);
      if (buf.length < altEnd + sepLen + len) break;
      useContentLength = true;
      const body = buf.subarray(altEnd + sepLen, altEnd + sepLen + len).toString("utf8");
      buf = buf.subarray(altEnd + sepLen + len);
      handleRawMessage(body);
      continue;
    }

    const nl = buf.indexOf("\n");
    if (nl < 0) break;
    const line = buf.subarray(0, nl).toString("utf8");
    buf = buf.subarray(nl + 1);
    if (line.trim()) handleRawMessage(line);
  }
}

process.stdin.on("data", (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  drainBuffer();
});

process.stdin.on("end", () => {
  if (buf.length > 0) handleRawMessage(buf.toString("utf8"));
  queue.finally(() => process.exit(0));
});
