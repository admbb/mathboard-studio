import { register, Context, Mode } from "./core";
function frame(c: Context) {
  const el = document.createElement("iframe");
  el.title = c.data.title;
  el.sandbox.add("allow-scripts");
  el.allow =
    "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; clipboard-read 'none'; clipboard-write 'none'; fullscreen 'none'; display-capture 'none'";
  el.referrerPolicy = "no-referrer";
  el.setAttribute("credentialless", "");
  let port: MessagePort | undefined,
    timer: number,
    connected = false;
  const send = (type: string, payload?: unknown) =>
    port?.postMessage({
      protocol: "mathobject",
      version: 1,
      objectId: c.id,
      type,
      payload,
    });
  el.onload = () => {
    clearTimeout(timer);
    port?.close();
    connected = false;
    if (!c.data.bridge) {
      c.ready();
      return;
    }
    const ch = new MessageChannel();
    port = ch.port1;
    let last = 0;
    port.onmessage = ({ data: m }) => {
      if (
        m?.protocol !== "mathobject" ||
        m.objectId !== c.id ||
        m.version !== 1
      )
        return;
      if (m.type === "object:ready" && !connected) {
        connected = true;
        clearTimeout(timer);
        c.ready();
        if (c.data.state !== undefined) send("state:set", c.data.state);
      } else if (
        connected &&
        m.type === "state:changed" &&
        performance.now() - last > 100
      ) {
        last = performance.now();
        try {
          const s = JSON.stringify(m.payload);
          if (s.length <= 16384) c.save(JSON.parse(s));
        } catch {}
      }
    };
    // Opaque sandbox origins cannot be targeted by URL. Only send a private port, never document data.
    el.contentWindow?.postMessage(
      {
        protocol: "mathobject",
        version: 1,
        objectId: c.id,
        type: "object:init",
      },
      "*",
      [ch.port2],
    );
    timer = window.setTimeout(
      () => c.error("未连接 Bridge。可关闭增强通信后重试。"),
      6000,
    );
  };
  el.onerror = () => c.error("网页加载失败");
  el.src = c.source;
  c.root.append(el);
  return {
    setMode(mode: Mode) {
      el.inert = mode === "write";
      if (el.inert) el.blur();
    },
    resize(width: number, height: number) {
      if (connected) send("object:resize", { width, height });
    },
    reset() {
      send("object:reset");
    },
    setState(s: unknown) {
      send("state:set", s);
    },
    dispose() {
      clearTimeout(timer);
      port?.close();
      el.onload = null;
      el.remove();
    },
  };
}
for (const [type, label] of Object.entries({
  web: "网页",
  html: "HTML 实验",
  slides: "交互课件 · Slidev / Reveal",
  animation: "HTML 动画",
}))
  register({
    type,
    label,
    version: 1,
    capabilities: ["interactive", "annotation", "bridge"],
    mount: frame,
  });
