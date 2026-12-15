// Include this file in the child HTML before its window load event.
export function connectMathObject({ restore, reset, resize } = {}) {
  let port, id, last, timer;
  function send(type, payload) {
    port?.postMessage({
      protocol: "mathobject",
      version: 1,
      objectId: id,
      type,
      payload,
    });
  }
  function init(e) {
    const m = e.data;
    if (
      e.source !== parent ||
      parent === window ||
      port ||
      m?.protocol !== "mathobject" ||
      m.version !== 1 ||
      m.type !== "object:init" ||
      typeof m.objectId !== "string" ||
      !e.ports[0]
    )
      return;
    port = e.ports[0];
    id = m.objectId;
    port.onmessage = ({ data: v }) => {
      if (v?.protocol !== "mathobject" || v.version !== 1 || v.objectId !== id)
        return;
      if (v.type === "state:set") restore?.(v.payload);
      if (v.type === "object:reset") reset?.();
      if (v.type === "object:resize") resize?.(v.payload);
    };
    send("object:ready");
  }
  window.addEventListener("message", init);
  return {
    changed(value) {
      last = value;
      clearTimeout(timer);
      timer = setTimeout(() => send("state:changed", last), 160);
    },
    dispose() {
      clearTimeout(timer);
      window.removeEventListener("message", init);
      port?.close();
    },
  };
}
