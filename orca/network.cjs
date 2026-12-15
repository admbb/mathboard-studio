const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function normalizeIp(addr) {
  let raw = String(addr || "").trim();
  if (!raw) return "";
  const pct = raw.indexOf("%");
  if (pct >= 0) raw = raw.slice(0, pct);
  if (raw.startsWith("::ffff:")) raw = raw.slice(7);
  if (raw.startsWith("[") && raw.endsWith("]")) raw = raw.slice(1, -1);
  return raw;
}

function parseIpv4(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const nums = m.slice(1).map(Number);
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return (
    ((nums[0] << 24) | (nums[1] << 16) | (nums[2] << 8) | nums[3]) >>> 0
  );
}

function inCidr4(ip, base, prefix) {
  const v = parseIpv4(ip);
  const b = parseIpv4(base);
  if (v === null || b === null) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (v & mask) === (b & mask);
}

function classifyIp(addr) {
  const ip = normalizeIp(addr);
  if (!ip) return "unknown";
  const lower = ip.toLowerCase();
  if (lower === "::1" || lower === "localhost" || inCidr4(ip, "127.0.0.0", 8)) {
    return "localhost";
  }
  if (
    inCidr4(ip, "100.64.0.0", 10) ||
    lower.startsWith("fd7a:115c:a1e0:")
  ) {
    return "tailscale";
  }
  if (
    inCidr4(ip, "192.168.0.0", 16) ||
    inCidr4(ip, "10.0.0.0", 8) ||
    inCidr4(ip, "172.16.0.0", 12) ||
    lower.startsWith("fe80:") ||
    lower.startsWith("fc") ||
    lower.startsWith("fd")
  ) {
    return "lan";
  }
  return "remote";
}

function parseAllowedOrigins(raw) {
  const list = Array.isArray(raw)
    ? raw
    : String(raw || process.env.ORCA_ALLOWED_ORIGINS || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
  const out = [];
  for (const item of list) {
    try {
      const u = new URL(item);
      if (u.protocol === "https:") out.push(u.origin);
    } catch {}
  }
  return out;
}

function classifyOrigin(origin, allowedRemoteOrigins = []) {
  if (!origin) return { ok: true, mode: "none", normalizedOrigin: "" };
  let u;
  try {
    u = new URL(String(origin));
  } catch {
    return { ok: false, mode: "invalid", reason: "Origin 格式无效" };
  }
  if (!["http:", "https:"].includes(u.protocol)) {
    return { ok: false, mode: "invalid", reason: "仅允许 HTTP/HTTPS Origin" };
  }
  const host = normalizeIp(u.hostname.toLowerCase());
  const isHttps = u.protocol === "https:";
  const hostIpClass = classifyIp(host);
  if (host === "localhost" || hostIpClass === "localhost") {
    return { ok: true, mode: "localhost", normalizedOrigin: u.origin };
  }
  if (host.endsWith(".ts.net") || hostIpClass === "tailscale") {
    return {
      ok: true,
      mode: "tailscale",
      normalizedOrigin: u.origin,
      encryptedOrigin: isHttps,
    };
  }
  if (hostIpClass === "lan") {
    return {
      ok: true,
      mode: "lan",
      normalizedOrigin: u.origin,
      encryptedOrigin: isHttps,
    };
  }
  const allowSet = new Set(parseAllowedOrigins(allowedRemoteOrigins));
  if (!isHttps) {
    return {
      ok: false,
      mode: "remote-http-blocked",
      reason: "禁止通过非加密 HTTP 远程访问 Orca Bridge",
    };
  }
  if (allowSet.has(u.origin)) {
    return { ok: true, mode: "remote-https", normalizedOrigin: u.origin };
  }
  return {
    ok: false,
    mode: "remote-unlisted",
    reason: "远程 HTTPS Origin 未列入 ORCA_ALLOWED_ORIGINS 白名单",
  };
}

function isRequestTransportAllowed(req, opts = {}) {
  const encrypted = Boolean(req?.socket?.encrypted);
  const directPeer = normalizeIp(req?.socket?.remoteAddress || "127.0.0.1");
  const proxyRemote = normalizeIp(req?.headers?.["x-orca-proxy-remote"] || "");
  const effectivePeer = proxyRemote || directPeer;
  const peerClass = classifyIp(effectivePeer);

  if (!encrypted && peerClass === "remote") {
    return {
      ok: false,
      mode: "remote-http-blocked",
      peerClass,
      reason: "非本机/局域网/Tailscale 来源禁止通过明文 HTTP 访问",
    };
  }

  const origin = req?.headers?.origin ? String(req.headers.origin) : "";
  const originInfo = classifyOrigin(origin, opts.allowedOrigins);
  if (!originInfo.ok) {
    return {
      ok: false,
      mode: originInfo.mode,
      peerClass,
      reason: originInfo.reason,
    };
  }

  // Even over LAN/Tailscale TCP, a browser page from a disallowed remote origin is rejected above.
  const effectiveMode = encrypted
    ? originInfo.mode !== "none"
      ? originInfo.mode
      : peerClass === "remote"
        ? "remote-https"
        : peerClass
    : originInfo.mode !== "none"
      ? originInfo.mode
      : peerClass;

  return {
    ok: true,
    mode: effectiveMode,
    peerClass,
    encrypted,
    origin: originInfo.normalizedOrigin || "",
  };
}

function corsHeaders(req, opts = {}) {
  const origin = req?.headers?.origin ? String(req.headers.origin) : "";
  if (!origin) return {};
  const info = isRequestTransportAllowed(req, opts);
  if (!info.ok || !info.origin) return {};
  return {
    "Access-Control-Allow-Origin": info.origin,
    ...(req?.headers?.["access-control-request-private-network"] === "true"
      ? { "Access-Control-Allow-Private-Network": "true" }
      : {}),
    Vary: "Origin",
    "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
    "Access-Control-Allow-Headers":
      "Authorization,Content-Type,X-MathBoard-Role,X-MathBoard-Room-Mode",
    "Access-Control-Max-Age": "600",
  };
}

function detectNetworkInterfaces(opts = {}) {
  const ifaces =
    typeof opts.networkInterfaces === "function"
      ? opts.networkInterfaces()
      : os.networkInterfaces();
  const localhost = ["127.0.0.1"];
  const lan = [];
  const tailscale = [];
  for (const [name, addrs] of Object.entries(ifaces || {})) {
    for (const item of addrs || []) {
      if (!item || item.internal) continue;
      if (item.family !== "IPv4" && item.family !== 4) continue;
      const ip = normalizeIp(item.address);
      const cls = classifyIp(ip);
      const isTsIface = /tailscale/i.test(name);
      if (cls === "tailscale" || isTsIface) {
        tailscale.push({ interface: name, ip });
      } else if (cls === "lan") {
        lan.push({ interface: name, ip });
      }
    }
  }
  const httpPort = Number(opts.httpPort || process.env.ORCA_BRIDGE_PORT || 5005);
  const httpsPort = Number(
    opts.httpsPort || process.env.ORCA_BRIDGE_HTTPS_PORT || 5447,
  );
  const hasTls = Boolean(opts.hasTls);
  return {
    localhost,
    lan,
    tailscale,
    endpoints: {
      localHttp: `http://127.0.0.1:${httpPort}`,
      lanHttps:
        hasTls && lan[0] ? `https://${lan[0].ip}:${httpsPort}` : null,
      tailscaleHttps:
        hasTls && tailscale[0]
          ? `https://${tailscale[0].ip}:${httpsPort}`
          : null,
      allowedRemoteOrigins: parseAllowedOrigins(opts.allowedOrigins),
    },
  };
}

function loadTlsCredentials(opts = {}) {
  const explicitCert = opts.tlsCert || process.env.ORCA_TLS_CERT || "";
  const explicitKey = opts.tlsKey || process.env.ORCA_TLS_KEY || "";
  const candidates = [];
  if (explicitCert && explicitKey) {
    candidates.push([explicitCert, explicitKey]);
  } else {
    candidates.push([
      path.resolve(__dirname, "../../lan.crt"),
      path.resolve(__dirname, "../../lan.key"),
    ]);
  }
  for (const [certPath, keyPath] of candidates) {
    try {
      if (fs.existsSync(certPath) && fs.existsSync(keyPath)) {
        return {
          certPath,
          keyPath,
          cert: fs.readFileSync(certPath),
          key: fs.readFileSync(keyPath),
        };
      }
    } catch {}
  }
  return null;
}

module.exports = {
  normalizeIp,
  classifyIp,
  parseAllowedOrigins,
  classifyOrigin,
  isRequestTransportAllowed,
  corsHeaders,
  detectNetworkInterfaces,
  loadTlsCredentials,
};
