// Compatibility for an already running room server without the HTTP route.
// No strokes or keys are written to disk. Only the public key is published.
const { io } = require("socket.io-client");
const crypto = require("node:crypto"),
  fs = require("node:fs"),
  path = require("node:path");
const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const config = {
  room: crypto.randomBytes(10).toString("hex"),
  key: publicKey.export({ format: "jwk" }),
};
const output = path.join(__dirname, "ocr-session.json");
const socket = io("http://127.0.0.1:5001", {
  transports: ["websocket"],
  extraHeaders: { Origin: "http://127.0.0.1:5000" },
});
socket.on("init-room", () => socket.emit("join-room", config.room));
socket.on("room-user-change", () => {
  fs.writeFileSync(output, JSON.stringify(config));
});
let pending = false;
const seen = new Set();
socket.on("client-broadcast", async (data, wrapped) => {
  if (
    !Buffer.isBuffer(wrapped) ||
    wrapped.length !== 256 ||
    !Buffer.isBuffer(data) ||
    data.length < 34 ||
    data.length > 11900000
  )
    return;
  let key, nonce, id, png, cuts;
  try {
    key = crypto.privateDecrypt(
      { key: privateKey, oaepHash: "sha256" },
      wrapped,
    );
    if (key.length !== 32) return;
    id = crypto.createHash("sha256").update(key).digest();
    const token = id.toString("hex");
    if (seen.has(token)) return;
    nonce = data.subarray(0, 12);
    const dec = crypto.createDecipheriv("aes-256-gcm", key, nonce);
    dec.setAuthTag(data.subarray(-16));
    const plain = Buffer.concat([
      dec.update(data.subarray(12, -16)),
      dec.final(),
    ]);
    const n = plain.readUInt16BE();
    if (n > 256) return;
    cuts = JSON.parse(plain.subarray(2, 2 + n).toString());
    png = plain.subarray(2 + n);
    if (
      !Array.isArray(cuts) ||
      cuts.length > 23 ||
      !cuts.every((i) => Number.isSafeInteger(i) && i > 0) ||
      png.readUInt32BE() !== 0x89504e47
    )
      return;
    seen.add(token);
    if (seen.size > 512) seen.delete(seen.values().next().value);
  } catch {
    return;
  }
  function reply(status, payload) {
    const iv = crypto.randomBytes(12);
    const enc = crypto.createCipheriv("aes-256-gcm", key, iv);
    const bytes = Buffer.concat([
      iv,
      enc.update(JSON.stringify({ status, payload })),
      enc.final(),
      enc.getAuthTag(),
    ]);
    socket.emit("server-broadcast", config.room, bytes, id);
  }
  if (pending) return reply(429, { error: "识别服务繁忙，请稍后重试" });
  pending = true;
  try {
    const res = await fetch("http://127.0.0.1:5002/recognize", {
      method: "POST",
      body: png,
      headers: {
        Origin: "http://127.0.0.1:5000",
        "Content-Type": "image/png",
        "X-Cuts": JSON.stringify(cuts),
      },
      signal: AbortSignal.timeout(150000),
    });
    reply(res.status, await res.json());
  } catch {
    reply(503, { error: "白板主机识别服务尚未就绪" });
  } finally {
    pending = false;
  }
});
// The native same-origin route takes over after a normal restart.
setInterval(async () => {
  try {
    const r = await fetch("http://127.0.0.1:5000/api/ocr/health", {
      signal: AbortSignal.timeout(3000),
    });
    if (r.ok && !pending && (await r.json()).model) {
      const lan = await fetch("http://127.0.0.1:5001/api/ocr/health", {
        signal: AbortSignal.timeout(3000),
      });
      if (lan.status === 403) process.exit(0);
    }
  } catch {}
}, 60000);
