const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { SecurityError, resolveConfinedPath, sanitizeSvg } = require("./security.cjs");

const TYPE_SPECS = {
  png: {
    ext: "png",
    mimeType: "image/png",
    maxBytes: 8 * 1024 * 1024,
  },
  svg: {
    ext: "svg",
    mimeType: "image/svg+xml; charset=utf-8",
    maxBytes: 8 * 1024 * 1024,
  },
  html: {
    ext: "html",
    mimeType: "text/html; charset=utf-8",
    maxBytes: 8 * 1024 * 1024,
    csp: "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:;",
  },
  pdf: {
    ext: "pdf",
    mimeType: "application/pdf",
    maxBytes: 32 * 1024 * 1024,
  },
  mp4: {
    ext: "mp4",
    mimeType: "video/mp4",
    maxBytes: 64 * 1024 * 1024,
  },
  latex: {
    ext: "tex",
    mimeType: "text/plain; charset=utf-8",
    maxBytes: 256 * 1024,
  },
  geogebra: {
    ext: "ggb.json",
    mimeType: "application/json; charset=utf-8",
    maxBytes: 8 * 1024 * 1024,
  },
  excalidraw: {
    ext: "excalidraw",
    mimeType: "application/json; charset=utf-8",
    maxBytes: 16 * 1024 * 1024,
  },
  markdown: {
    ext: "md",
    mimeType: "text/markdown; charset=utf-8",
    maxBytes: 2 * 1024 * 1024,
  },
  mathjson: {
    ext: "math.json",
    mimeType: "application/json; charset=utf-8",
    maxBytes: 2 * 1024 * 1024,
  },
};

function inferType({ type, name, mimeType }) {
  const t = String(type || "").trim().toLowerCase();
  if (TYPE_SPECS[t]) return t;
  const m = String(mimeType || "").toLowerCase();
  if (m.includes("png")) return "png";
  if (m.includes("svg")) return "svg";
  if (m.includes("html")) return "html";
  if (m.includes("pdf")) return "pdf";
  if (m.includes("mp4")) return "mp4";
  if (m.includes("markdown")) return "markdown";
  if (m.includes("tex") || m.includes("latex")) return "latex";
  const ext = path.extname(String(name || "")).toLowerCase().replace(/^\./, "");
  if (ext === "tex") return "latex";
  if (ext === "md") return "markdown";
  if (ext === "ggb") return "geogebra";
  if (ext === "excalidraw") return "excalidraw";
  if (TYPE_SPECS[ext]) return ext;
  return "";
}

function decodeInputBuffer({ buffer, dataBase64, dataUrl, text }) {
  if (Buffer.isBuffer(buffer)) return buffer;
  if (typeof text === "string") return Buffer.from(text, "utf8");
  if (typeof dataBase64 === "string" && dataBase64.trim()) {
    return Buffer.from(dataBase64.trim(), "base64");
  }
  if (typeof dataUrl === "string" && dataUrl.startsWith("data:")) {
    const idx = dataUrl.indexOf(",");
    if (idx > 0) {
      const head = dataUrl.slice(5, idx);
      const body = dataUrl.slice(idx + 1);
      if (head.includes(";base64")) {
        return Buffer.from(body, "base64");
      }
      return Buffer.from(decodeURIComponent(body), "utf8");
    }
  }
  throw new SecurityError("缺少有效的产物二进制或文本内容", 400, "INVALID_ARTIFACT_DATA");
}

function validateAndNormalizeBuffer(kind, buf) {
  const spec = TYPE_SPECS[kind];
  if (!spec) {
    throw new SecurityError("不支持的产物类型", 400, "UNSUPPORTED_ARTIFACT_TYPE");
  }
  if (!buf.length || buf.length > spec.maxBytes) {
    throw new SecurityError(
      `产物大小超限 (${kind} 上限 ${(spec.maxBytes / (1024 * 1024)).toFixed(0)} MB)`,
      413,
      "ARTIFACT_TOO_LARGE",
    );
  }
  if (kind === "png") {
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (buf.length < 8 || !buf.subarray(0, 8).equals(sig)) {
      throw new SecurityError("PNG 文件头校验失败", 400, "INVALID_PNG");
    }
    return buf;
  }
  if (kind === "pdf") {
    if (buf.subarray(0, 5).toString("ascii") !== "%PDF-") {
      throw new SecurityError("PDF 文件头校验失败", 400, "INVALID_PDF");
    }
    return buf;
  }
  if (kind === "mp4") {
    if (buf.length < 12 || buf.subarray(4, 8).toString("ascii") !== "ftyp") {
      throw new SecurityError("MP4 容器魔数校验失败", 400, "INVALID_MP4");
    }
    return buf;
  }
  if (kind === "svg") {
    const clean = sanitizeSvg(buf.toString("utf8"));
    return Buffer.from(clean, "utf8");
  }
  if (kind === "html") {
    const text = buf.toString("utf8").trim();
    if (!text || !/[<][a-z!]/i.test(text)) {
      throw new SecurityError("HTML 内容格式无效", 400, "INVALID_HTML");
    }
    return Buffer.from(text, "utf8");
  }
  if (kind === "latex" || kind === "markdown") {
    const text = buf.toString("utf8").trim();
    if (!text) {
      throw new SecurityError(`${kind} 内容不能为空`, 400, "INVALID_TEXT_ARTIFACT");
    }
    return Buffer.from(text, "utf8");
  }
  if (kind === "excalidraw" || kind === "mathjson" || kind === "geogebra") {
    const rawText = buf.toString("utf8").trim();
    if (!rawText) throw new SecurityError(`${kind} 内容不能为空`, 400, "INVALID_ARTIFACT");
    if (kind !== "geogebra" || rawText.startsWith("{") || rawText.startsWith("[")) {
      try {
        JSON.parse(rawText);
      } catch {
        throw new SecurityError(`${kind} JSON 解析失败`, 400, "INVALID_JSON_ARTIFACT");
      }
    }
    return buf;
  }
  return buf;
}

function createArtifactManager(dataDir) {
  const artifactsDir = path.join(dataDir, "artifacts");
  const inboxDir = path.join(dataDir, "inbox");
  fs.mkdirSync(artifactsDir, { recursive: true });
  fs.mkdirSync(inboxDir, { recursive: true });
  const indexFile = path.join(artifactsDir, "index.json");

  function loadIndex() {
    try {
      if (!fs.existsSync(indexFile)) return [];
      const arr = JSON.parse(fs.readFileSync(indexFile, "utf8"));
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function saveIndex(rows) {
    const tmp = indexFile + ".tmp." + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(rows, null, 2));
    fs.renameSync(tmp, indexFile);
  }

  function list({ sessionId, type } = {}) {
    return loadIndex()
      .filter((r) => (!sessionId || r.sessionId === sessionId) && (!type || r.type === type))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  function get(id) {
    const cleanId = String(id || "").trim();
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(cleanId)) return null;
    return loadIndex().find((r) => r.id === cleanId) || null;
  }

  function saveFromInput(payload = {}) {
    const kind = inferType(payload);
    if (!kind) {
      throw new SecurityError("不支持的产物类型，仅支持 PNG/SVG/HTML/PDF/MP4/LaTeX/GeoGebra/Excalidraw/Markdown/MathJSON", 400, "UNSUPPORTED_ARTIFACT_TYPE");
    }
    const rawBuf = decodeInputBuffer(payload);
    const normalizedBuf = validateAndNormalizeBuffer(kind, rawBuf);
    const id = "art_" + crypto.randomBytes(8).toString("hex");
    const spec = TYPE_SPECS[kind];
    const fileName = `${id}.${spec.ext}`;
    const targetPath = resolveConfinedPath(artifactsDir, fileName);
    const tmp = targetPath + ".tmp." + process.pid;
    fs.writeFileSync(tmp, normalizedBuf);
    fs.renameSync(tmp, targetPath);

    const safeName = String(payload.name || `artifact-${id}.${spec.ext}`)
      .replace(/[^\w.\-\u4e00-\u9fa5 ()]/g, "_")
      .slice(0, 96);
    const entry = {
      id,
      name: safeName || fileName,
      type: kind,
      mimeType: spec.mimeType,
      fileName,
      bytes: normalizedBuf.length,
      sha256: crypto.createHash("sha256").update(normalizedBuf).digest("hex"),
      sessionId: payload.sessionId ? String(payload.sessionId).slice(0, 128) : "",
      source: String(payload.source || "orca-agent").slice(0, 64),
      createdAt: Date.now(),
      metadata:
        payload.metadata && typeof payload.metadata === "object"
          ? payload.metadata
          : {},
    };
    const rows = loadIndex();
    rows.push(entry);
    if (rows.length > 500) rows.splice(0, rows.length - 500);
    saveIndex(rows);
    return entry;
  }

  function importFromConfinedPath(targetPath, opts = {}) {
    const cleanRel = String(targetPath || "").trim();
    let resolved;
    try {
      resolved = resolveConfinedPath(inboxDir, cleanRel);
    } catch {
      resolved = resolveConfinedPath(artifactsDir, cleanRel);
    }
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new SecurityError("授权目录内未找到目标产物文件", 404, "ARTIFACT_NOT_FOUND");
    }
    const buf = fs.readFileSync(resolved);
    return saveFromInput({
      name: opts.name || path.basename(resolved),
      type: opts.type,
      buffer: buf,
      sessionId: opts.sessionId,
      source: opts.source || "local-inbox",
    });
  }

  function readContent(id) {
    const entry = get(id);
    if (!entry) return null;
    const p = resolveConfinedPath(artifactsDir, entry.fileName);
    if (!fs.existsSync(p)) return null;
    const spec = TYPE_SPECS[entry.type] || {};
    const extraHeaders = {
      "X-Content-Type-Options": "nosniff",
    };
    if (spec.csp) extraHeaders["Content-Security-Policy"] = spec.csp;
    return {
      entry,
      buffer: fs.readFileSync(p),
      mimeType: entry.mimeType,
      extraHeaders,
    };
  }

  function remove(id) {
    const entry = get(id);
    if (!entry) return false;
    try {
      const p = resolveConfinedPath(artifactsDir, entry.fileName);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {}
    saveIndex(loadIndex().filter((r) => r.id !== entry.id));
    return true;
  }

  return {
    artifactsDir,
    inboxDir,
    TYPE_SPECS,
    list,
    get,
    saveFromInput,
    importFromConfinedPath,
    readContent,
    remove,
  };
}

module.exports = {
  createArtifactManager,
  TYPE_SPECS,
};
