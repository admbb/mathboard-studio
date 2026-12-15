const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

function assertSafeAssetId(id) {
  const clean = String(id || "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    throw new Error("assetId 必须是有效的 64 位 SHA-256 十六进制摘要");
  }
  return clean;
}

class LocalFsObjectStore {
  constructor(rootDir) {
    this.kind = "local_fs";
    this.assetsDir = path.resolve(rootDir, "assets");
    fs.mkdirSync(this.assetsDir, { recursive: true });
  }

  _pathFor(assetId) {
    const clean = assertSafeAssetId(assetId);
    const prefix = clean.slice(0, 2);
    const subDir = path.join(this.assetsDir, prefix);
    fs.mkdirSync(subDir, { recursive: true });
    return path.join(subDir, clean + ".bin");
  }

  _metaPathFor(assetId) {
    return this._pathFor(assetId) + ".json";
  }

  async exists(assetId) {
    return fs.existsSync(this._pathFor(assetId));
  }

  async put(assetId, buf, mimeType = "application/octet-stream") {
    const clean = assertSafeAssetId(assetId);
    const actual = crypto.createHash("sha256").update(buf).digest("hex");
    if (actual !== clean) {
      const err = new Error("上传资源 SHA-256 校验失败");
      err.statusCode = 400;
      throw err;
    }
    const target = this._pathFor(clean);
    const tmp = target + ".tmp." + process.pid + "." + Date.now();
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, target);
    const meta = {
      assetId: clean,
      mimeType,
      size: buf.length,
      verified: true,
      updatedAt: Date.now(),
    };
    fs.writeFileSync(this._metaPathFor(clean), JSON.stringify(meta, null, 2));
    return meta;
  }

  async get(assetId) {
    const clean = assertSafeAssetId(assetId);
    const p = this._pathFor(clean);
    if (!fs.existsSync(p)) return null;
    const mp = this._metaPathFor(clean);
    const meta = fs.existsSync(mp)
      ? JSON.parse(fs.readFileSync(mp, "utf8"))
      : { assetId: clean, mimeType: "application/octet-stream" };
    return { meta, stream: fs.createReadStream(p), filePath: p };
  }
}

/**
 * S3 / Cloudflare R2 / MinIO Object Store Configuration Adapter.
 * Uses AWS Signature V4 descriptor when SYNC_S3_* environment variables are configured.
 */
class S3CompatibleObjectStore {
  constructor(opts = {}) {
    this.kind = "s3_compatible";
    this.endpoint = opts.endpoint || process.env.SYNC_S3_ENDPOINT || "";
    this.bucket = opts.bucket || process.env.SYNC_S3_BUCKET || "";
    this.region = opts.region || process.env.SYNC_S3_REGION || "auto";
    this.accessKey = opts.accessKey || process.env.SYNC_S3_ACCESS_KEY || "";
    this.secretKey = opts.secretKey || process.env.SYNC_S3_SECRET_KEY || "";
    if (!this.endpoint || !this.bucket) {
      throw new Error("S3/R2 存储未配置 SYNC_S3_ENDPOINT 或 SYNC_S3_BUCKET");
    }
  }

  objectKey(assetId) {
    const clean = assertSafeAssetId(assetId);
    return `assets/${clean.slice(0, 2)}/${clean}`;
  }

  getUploadConfig(assetId) {
    return {
      backend: "s3_compatible",
      endpoint: this.endpoint,
      bucket: this.bucket,
      region: this.region,
      objectKey: this.objectKey(assetId),
      configured: !!(this.accessKey && this.secretKey),
    };
  }
}

function createObjectStore(dataDir) {
  if (
    process.env.SYNC_OBJECT_STORE === "s3" &&
    process.env.SYNC_S3_ENDPOINT &&
    process.env.SYNC_S3_BUCKET
  ) {
    return {
      local: new LocalFsObjectStore(dataDir),
      remote: new S3CompatibleObjectStore(),
    };
  }
  return {
    local: new LocalFsObjectStore(dataDir),
    remote: null,
  };
}

module.exports = {
  assertSafeAssetId,
  LocalFsObjectStore,
  S3CompatibleObjectStore,
  createObjectStore,
};
