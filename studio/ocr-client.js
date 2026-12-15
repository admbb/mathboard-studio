import { io } from "socket.io-client";
const enc = new TextEncoder();
export async function relay(config, blob, rows, signal) {
  if (!config) throw Error("识别通道尚未就绪，请刷新白板");
  if (blob.size > 11899000) throw Error("图像太大，请缩小选区");
  const subtle = crypto.subtle,
    raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await subtle.importKey("raw", raw, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  const pub = await subtle.importKey(
    "jwk",
    config.key,
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"],
  );
  const wrapped = await subtle.encrypt({ name: "RSA-OAEP" }, pub, raw),
    id = new Uint8Array(await subtle.digest("SHA-256", raw));
  const iv = crypto.getRandomValues(new Uint8Array(12)),
    cuts = enc.encode(JSON.stringify(rows));
  const plain = await new Blob([
    new Uint8Array([cuts.length >> 8, cuts.length & 255]),
    cuts,
    blob,
  ]).arrayBuffer();
  const bytes = await subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
  const packet = await new Blob([iv, bytes]).arrayBuffer();
  if (signal.aborted) throw new DOMException("已取消", "AbortError");
  return new Promise((resolve, reject) => {
    const socket = io(
      location.protocol === "https:"
        ? location.origin
        : "http://127.0.0.1:5001",
      {
        forceNew: true,
        reconnection: false,
        transports: ["websocket"],
        timeout: 8000,
      },
    );
    let sent = false,
      timer = setTimeout(
        () => finish(Error("识别通道未连接，请刷新白板后重试")),
        10000,
      );
    const cancel = () => finish(new DOMException("已取消", "AbortError"));
    function finish(err, data) {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      socket.removeAllListeners();
      socket.disconnect();
      if (err) reject(err);
      else resolve(data);
    }
    signal.addEventListener("abort", cancel, { once: true });
    socket.on("connect_error", () =>
      finish(Error("白板实时通道不可用，请检查局域网连接")),
    );
    socket.on("disconnect", () => finish(Error("白板连接已中断，请重新识别")));
    socket.on("init-room", () => socket.emit("join-room", config.room));
    socket.on("room-user-change", (users) => {
      if (sent || users.length < 2) return;
      sent = true;
      clearTimeout(timer);
      timer = setTimeout(
        () => finish(Error("识别超时，请减少分行后重试")),
        155000,
      );
      socket.emit("server-broadcast", config.room, packet, wrapped);
    });
    socket.on("client-broadcast", async (data, tag) => {
      const digest = new Uint8Array(tag);
      if (digest.length !== id.length || !id.every((v, i) => v === digest[i]))
        return;
      try {
        const bytes = new Uint8Array(data);
        const plain = await subtle.decrypt(
          { name: "AES-GCM", iv: bytes.slice(0, 12) },
          key,
          bytes.slice(12),
        );
        const { status, payload } = JSON.parse(new TextDecoder().decode(plain));
        finish(
          null,
          new Response(JSON.stringify(payload), {
            status,
            headers: { "Content-Type": "application/json" },
          }),
        );
      } catch {
        finish(Error("识别响应校验失败"));
      }
    });
  });
}
