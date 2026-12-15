const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { classifyIp, isRequestTransportAllowed, normalizeIp } = require("./network.cjs");

class SecurityError extends Error {
  constructor(message, status = 403, code = "SECURITY_ERROR") {
    super(message);
    this.name = "SecurityError";
    this.status = status;
    this.code = code;
  }
}

const SENSITIVE_KEY_RE =
  /^(?:email|emails|token|accesstoken|refreshtoken|idtoken|apikey|secret|clientsecret|cookie|cookies|password|passwd|provideraccountid|credentialsource|authprovenance|pairingcode|pairing_code|authorization|privatekey|bearer)$/i;

const STUDENT_ROLES = new Set(["student", "guest", "readonly", "view-only"]);
const STUDENT_MODES = new Set(["student", "guest", "view-only", "readonly"]);

function initBridgeToken(dataDir, envToken = process.env.ORCA_BRIDGE_TOKEN) {
  if (typeof envToken === "string" && envToken.trim().length >= 8) {
    return { token: envToken.trim(), tokenFile: null, source: "env" };
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const tokenFile = path.join(dataDir, "bridge.secret");
  try {
    if (fs.existsSync(tokenFile)) {
      const existing = fs.readFileSync(tokenFile, "utf8").trim();
      if (existing.length >= 16) {
        return { token: existing, tokenFile, source: "file" };
      }
    }
  } catch {}
  const token = crypto.randomBytes(32).toString("hex");
  const tmp = tokenFile + ".tmp." + process.pid;
  fs.writeFileSync(tmp, token + "\n", { mode: 0o600 });
  fs.renameSync(tmp, tokenFile);
  return { token, tokenFile, source: "generated" };
}

function extractBearerToken(req) {
  const raw = String(req?.headers?.authorization || "").trim();
  const m = /^Bearer\s+(\S+)$/i.exec(raw);
  return m ? m[1] : "";
}

function verifyBearerToken(req, expectedToken) {
  if (!expectedToken) return false;
  const actual = extractBearerToken(req);
  if (!actual) return false;
  const aBuf = Buffer.from(actual, "utf8");
  const eBuf = Buffer.from(String(expectedToken), "utf8");
  if (aBuf.length !== eBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, eBuf);
}

function extractRoleContext(req) {
  const role = String(req?.headers?.["x-mathboard-role"] || "")
    .trim()
    .toLowerCase();
  const roomMode = String(req?.headers?.["x-mathboard-room-mode"] || "")
    .trim()
    .toLowerCase();
  const proxyRemote = normalizeIp(req?.headers?.["x-orca-proxy-remote"] || "");
  const isStudent =
    STUDENT_ROLES.has(role) || STUDENT_MODES.has(roomMode);
  return { role, roomMode, proxyRemote, isStudent };
}

function canIssueLocalToken(req) {
  const directPeer = normalizeIp(req?.socket?.remoteAddress || "");
  if (classifyIp(directPeer) !== "localhost") {
    return { ok: false, reason: "仅允许本机回环请求获取临时教师凭据" };
  }
  const { role, roomMode, proxyRemote, isStudent } = extractRoleContext(req);
  if (isStudent) {
    return { ok: false, reason: "学生/只读分享端禁止获取教师凭据" };
  }
  if (proxyRemote && classifyIp(proxyRemote) !== "localhost") {
    return { ok: false, reason: "经由局域网代理的客户端必须手动输入教师 Token" };
  }
  if (req?.headers?.["x-forwarded-for"]) {
    return { ok: false, reason: "转发链路禁止自动签发本机教师 Token" };
  }
  if (role !== "teacher" || !["local", "host"].includes(roomMode)) {
    return { ok: false, reason: "缺少有效的教师本地工作台角色声明" };
  }
  return { ok: true };
}

function createTokenStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const filePath = path.join(dataDir, "tokens.json");

  function load() {
    try {
      if (!fs.existsSync(filePath)) return [];
      const arr = JSON.parse(fs.readFileSync(filePath, "utf8"));
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function save(rows) {
    const tmp = filePath + ".tmp." + process.pid + "." + Date.now();
    fs.writeFileSync(tmp, JSON.stringify(rows, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, filePath);
  }

  function hashToken(raw) {
    return crypto.createHash("sha256").update(String(raw)).digest("hex");
  }

  function issue({ label = "scoped-token", ttlMs = 3600000, scopes = ["read", "propose"] } = {}) {
    const raw = "mbk_" + crypto.randomBytes(24).toString("hex");
    const now = Date.now();
    const record = {
      id: "tok_" + crypto.randomBytes(6).toString("hex"),
      label: String(label || "token").slice(0, 64),
      tokenHash: hashToken(raw),
      scopes: Array.isArray(scopes) && scopes.length ? scopes.map(String) : ["read"],
      createdAt: now,
      expiresAt: ttlMs > 0 ? now + Number(ttlMs) : null,
      revokedAt: null,
    };
    const rows = load();
    rows.unshift(record);
    save(rows.slice(0, 100));
    return { token: raw, record: sanitizePublicPayload(record) };
  }

  function revoke(idOrToken) {
    const target = String(idOrToken || "").trim();
    const targetHash = hashToken(target);
    const rows = load();
    let changed = false;
    for (const r of rows) {
      if (r.id === target || r.tokenHash === targetHash) {
        r.revokedAt = Date.now();
        changed = true;
      }
    }
    if (changed) save(rows);
    return changed;
  }

  function verify(rawToken, requiredScope) {
    if (!rawToken) return { ok: false, reason: "empty" };
    const h = hashToken(rawToken);
    const rows = load();
    const rec = rows.find((r) => r.tokenHash === h);
    if (!rec) return { ok: false, reason: "not_found" };
    if (rec.revokedAt) return { ok: false, reason: "revoked" };
    if (rec.expiresAt && rec.expiresAt <= Date.now()) {
      return { ok: false, reason: "expired" };
    }
    if (requiredScope && !(rec.scopes || []).includes(requiredScope) && !(rec.scopes || []).includes("admin")) {
      return { ok: false, reason: "insufficient_scope" };
    }
    return { ok: true, record: sanitizePublicPayload(rec) };
  }

  function list() {
    return load().map(({ tokenHash, ...rest }) => rest);
  }

  return { issue, revoke, verify, list };
}

function verifyAccessToken(req, expectedOrOpts, requiredScope) {
  if (typeof expectedOrOpts === "string") {
    return verifyBearerToken(req, expectedOrOpts);
  }
  const actual = extractBearerToken(req);
  if (!actual) return false;
  if (expectedOrOpts?.primaryToken && verifyBearerToken(req, expectedOrOpts.primaryToken)) {
    return true;
  }
  if (expectedOrOpts?.tokenStore) {
    return expectedOrOpts.tokenStore.verify(actual, requiredScope).ok;
  }
  return false;
}

function enforceAccess(req, routePath, expectedToken, networkOpts = {}) {
  const roleCtx = extractRoleContext(req);
  if (roleCtx.isStudent) {
    return {
      ok: false,
      status: 403,
      code: "STUDENT_ISOLATED",
      error: "学生/只读分享端禁止访问教师本地 Orca Agent",
    };
  }

  const net = isRequestTransportAllowed(req, networkOpts);
  if (!net.ok) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN_NETWORK",
      error: net.reason || "网络来源不在允许范围内",
    };
  }

  if (routePath === "/health") {
    return { ok: true, network: net, role: roleCtx };
  }

  if (routePath === "/v1/auth/local-token" && req.method === "POST") {
    const localCheck = canIssueLocalToken(req);
    if (!localCheck.ok) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN_LOCAL_AUTH",
        error: localCheck.reason,
      };
    }
    return { ok: true, network: net, role: roleCtx };
  }

  if (!verifyAccessToken(req, expectedToken, networkOpts.requiredScope)) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "需要有效的教师 Orca Bridge Token",
    };
  }

  return { ok: true, network: net, role: roleCtx };
}

function sanitizePublicPayload(value, depth = 0) {
  if (depth > 12 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((v) => sanitizePublicPayload(v, depth + 1));
  }
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_RE.test(k)) continue;
      out[k] = sanitizePublicPayload(v, depth + 1);
    }
    return out;
  }
  return value;
}

function resolveConfinedPath(rootDir, targetPath) {
  if (typeof targetPath !== "string" || !targetPath.trim()) {
    throw new SecurityError("文件路径不能为空", 400, "INVALID_PATH");
  }
  if (targetPath.includes("\0")) {
    throw new SecurityError("非法空字节路径", 400, "INVALID_PATH");
  }
  fs.mkdirSync(rootDir, { recursive: true });
  const rootReal = fs.realpathSync(rootDir);
  const candidate = path.isAbsolute(targetPath)
    ? path.resolve(targetPath)
    : path.resolve(rootReal, targetPath);

  const normalizedRel = path.relative(rootReal, candidate);
  if (
    normalizedRel.startsWith("..") ||
    path.isAbsolute(normalizedRel)
  ) {
    throw new SecurityError("禁止访问授权目录之外的文件", 403, "PATH_ESCAPE");
  }

  if (fs.existsSync(candidate)) {
    const targetReal = fs.realpathSync(candidate);
    const realRel = path.relative(rootReal, targetReal);
    if (realRel.startsWith("..") || path.isAbsolute(realRel)) {
      throw new SecurityError("禁止通过符号链接越界访问", 403, "PATH_ESCAPE");
    }
    return targetReal;
  }

  const parent = path.dirname(candidate);
  if (fs.existsSync(parent)) {
    const parentReal = fs.realpathSync(parent);
    const parentRel = path.relative(rootReal, parentReal);
    if (parentRel.startsWith("..") || path.isAbsolute(parentRel)) {
      throw new SecurityError("禁止越界写入文件", 403, "PATH_ESCAPE");
    }
    return path.join(parentReal, path.basename(candidate));
  }
  return candidate;
}

function sanitizeSvg(svgText) {
  const raw = String(svgText || "");
  if (!/<svg[\s>]/i.test(raw)) {
    throw new SecurityError("无效的 SVG 内容", 400, "INVALID_SVG");
  }
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<script\b[^>]*\/?>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(
      /\s(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi,
      "",
    );
}

module.exports = {
  SecurityError,
  initBridgeToken,
  createTokenStore,
  extractBearerToken,
  verifyBearerToken,
  verifyAccessToken,
  extractRoleContext,
  canIssueLocalToken,
  enforceAccess,
  sanitizePublicPayload,
  resolveConfinedPath,
  sanitizeSvg,
};
