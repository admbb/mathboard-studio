import { TemplateDrawer } from "../src/geo/TemplateDrawer";
import { saveCustomTemplate } from "../src/geo/templates";
import React, { useEffect, useRef, useState } from "react";
import { get, set } from "idb-keyval";
import { validate, download, modes } from "../src/geo/board";
import { exportInteractive } from "../src/geo/html";
import { createImageElement, svgToDataUrl } from "../src/core/elementFactory";
import { geometry } from "../sdk/core";
import { uid, modify } from "../notebook/model";
import css from "../src/geo/style";

const perspectiveFor = mode => mode === "3d" ? "T" : mode === "geometry" ? "G" : "AG";

async function commitA4Geo(
  currentItems,
  target,
  mode,
  data,
  pw,
  ph,
  onCommit,
) {
  const { b64, format, png, svg } = data;
  validate(b64);
  if (
    !["svg", "png"].includes(format) ||
    !(format === "svg" ? svg?.includes("<svg") : png?.startsWith("iVBOR"))
  ) {
    throw Error("未取得有效图像，请切换到绘图区重试。");
  }
  const url =
    format === "svg" ? svgToDataUrl(svg) : "data:image/png;base64," + png;
  if (url.length > 5100000) {
    throw Error("导出图过大，请缩小绘图区或更换格式。");
  }
  const img = new Image();
  img.src = url;
  await img.decode();

  const prev =
    target && currentItems.find((e) => e.id === target.id && !e.isDeleted);
  if (
    target &&
    (!prev ||
      prev.locked ||
      prev.customData?.geogebra?.b64 !== target.customData?.geogebra?.b64)
  ) {
    throw Error("原图已被更新、锁定或删除。请另存为新图。");
  }

  const maxW = Math.min(pw - 64, 620),
    maxH = Math.min(ph - 64, 440);
  const k = Math.min(maxW / img.width, maxH / img.height);
  const width = Math.max(40, img.width * k),
    height = Math.max(40, img.height * k);
  const x = Math.max(0, (pw - width) / 2),
    y = Math.max(0, (ph - height) / 2);

  const metadata = {
    ...prev?.customData,
    geogebra: {
      schema: 1,
      mode,
      b64,
      format,
      viewport: data.viewport,
      credit: "Made with GeoGebra® https://www.geogebra.org",
    },
  };
  if (data.dynamic || prev?.customData?.geogebra?.dynamic) {
    const old = prev?.customData?.geogebra;
    const initial = old?.initial || uid();
    const initialData = old?.initialData || old?.b64 || b64;
    Object.assign(metadata.geogebra, { dynamic: true, initial, initialData });
    await set("gg-initial:" + initial, initialData);
    await set("gg-state:" + initial, b64);
  }

  const { element, fileEntry } = createImageElement({
    svg: svg || "",
    width,
    height,
    x,
    y,
    metadata,
  });
  const entry = {
    ...element,
    url,
    fileId: fileEntry.id,
  };
  const updated = prev
    ? modify(prev, {
        fileId: fileEntry.id,
        url,
        customData: metadata,
      })
    : entry;

  return onCommit(updated, prev ? prev.id : null);
}

function GeoEditorModal({
  geoOrigin,
  session,
  pageItems,
  pw,
  ph,
  onCommit,
  onClose,
  active,
}) {
  const item = session.item;
  const plot = session.plot;
  const old = item?.customData?.geogebra;
  const [config, set] = useState({
    mode: plot
      ? "graphing"
      : Object.hasOwn(modes, old?.mode)
        ? old.mode
        : "classic",
    source: old?.b64 || null,
    local: true,
    key: 0,
  });
  const [target, edit] = useState(item || null);
  const [full, setFull] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const pendingTemplate = useRef(null);
  const templatePromise = useRef(null);
  const [phase, status] = useState("start");
  const [version, V] = useState("");
  const [err, E] = useState("");
  const [busy, B] = useState(false);
  const frame = useRef(null);
  const file = useRef(null);
  const action = useRef(null);
  const timeout = useRef(null);
  const plotted = useRef(false);
  const triedFallbackRef = useRef(false);
  const latestItems = useRef(pageItems);
  latestItems.current = pageItems;

  const openedOnce = useRef(!active);
  useEffect(() => {
    if (!active) return;
    if (!openedOnce.current) { openedOnce.current = true; return; }
    const nextMode = plot ? "graphing" : Object.hasOwn(modes, old?.mode) ? old.mode : "classic";
    edit(item); plotted.current = false; E("");
    if (phase === "ready" && config.local && (config.mode === "classic" || (config.mode !== "3d" && nextMode !== "3d") || config.mode === nextMode)) {
      send({ action: "reset", source: old?.b64 || "", perspective: perspectiveFor(nextMode) });
      set(c => ({ ...c, mode: nextMode, source: old?.b64 }));
    } else reset({ mode: nextMode, local: true, source: old?.b64 });
  }, [session, active]);
  const ready = phase === "ready";
  const disabled = !ready || busy;
  const geoTargetOrigin = new URL(geoOrigin).origin;
  const iframeSrc =
    geoOrigin + "/frame.html?p=" + encodeURIComponent(window.location.origin);

  const send = (cmd) =>
    frame.current?.contentWindow?.postMessage(cmd, geoTargetOrigin);

  const reset = (next = {}, isFallback = false) => {
    if (!isFallback) triedFallbackRef.current = false;
    E("");
    status("start");
    set((c) => ({ ...c, ...next, key: c.key + 1 }));
  };

  const clear = () => {
    clearTimeout(timeout.current);
    B(false);
    action.current = null;
  };

  const finish = () => {
    clearTimeout(timeout.current);
    onClose();
  };

  function ask(cmd) {
    if (disabled || action.current) return;
    E("");
    B(true);
    action.current = cmd;
    timeout.current = setTimeout(() => {
      clear();
      templatePromise.current?.reject(Error("操作超时，请重试")); templatePromise.current = null;
      E("操作超时，请重试或下载构造。");
    }, 30000);
    send({
      action: cmd.format ? "export" : (cmd.download || cmd.saveTemplate) ? "save" : "switch",
      format: cmd.format,
    });
  }

  useEffect(() => () => clearTimeout(timeout.current), []);

  useEffect(() => {
    let disposed = false,
      loaded = phase === "ready",
      fallbackHandled = false,
      timer;
    const fallback = () => {
      if (disposed || loaded || fallbackHandled) return;
      fallbackHandled = true;
      if (config.local && !triedFallbackRef.current) {
        triedFallbackRef.current = true;
        clearTimeout(timer);
        reset({ local: false }, true);
      } else {
        status("error");
        E("GeoGebra 加载失败，请检查本机运行包、网络或服务证书。");
      }
    };
    function arm(n) {
      clearTimeout(timer);
      timer = setTimeout(fallback, n);
    }
    if (!loaded) arm(10000);

    const listener = async (ev) => {
      if (
        disposed ||
        ev.origin !== geoTargetOrigin ||
        ev.source !== frame.current?.contentWindow
      )
        return;
      const msg = ev.data || {},
        cmd = action.current;
      try {
        switch (msg.type) {
          case "boot":
            if (config.source) validate(config.source);
            send({
              action: "init",
              mode: config.mode,
              local: config.local,
              source: config.source,
            });
            arm(config.local ? 30000 : 6500);
            break;
          case "loading":
            arm(config.local ? 30000 : 25000);
            break;
          case "failed":
            fallback();
            break;
          case "ready":
            loaded = true;
            clearTimeout(timer);
            V(msg.version);
            status("ready");
            if (pendingTemplate.current) { send({ action: "template", name: pendingTemplate.current }); pendingTemplate.current = null; }
            if (plot && !plotted.current) {
              send({ action: "plot", ...(typeof plot === "string" ? { expr: plot } : { expr: plot.expr, commands: plot.commands }) });
              plotted.current = true;
            }
            break;
          case "error":
            throw Error(msg.error);
          case "saved":
          case "source":
            if (!cmd || cmd.format) return;
            if (cmd.saveTemplate) { validate(msg.b64); await saveCustomTemplate({ ...cmd.saveTemplate, b64: msg.b64, mode: config.mode }); templatePromise.current?.resolve(); templatePromise.current = null; clear(); return; }
            if (cmd.download) {
              download(msg.b64);
              clear();
              return;
            }
            validate(msg.b64);
            clear();
            if (cmd.mode && config.local && (config.mode === "classic" || (config.mode !== "3d" && cmd.mode !== "3d") || config.mode === cmd.mode)) { send({ action: "reset", source: msg.b64, perspective: perspectiveFor(cmd.mode) }); set(c => ({ ...c, mode: cmd.mode, source: msg.b64 })); }
            else reset({ mode: cmd.mode || config.mode, source: msg.b64 });
            break;
          case "image":
            if (!cmd?.format || cmd.format !== msg.format) return;
            await commitA4Geo(
              latestItems.current,
              cmd.copy ? null : target,
              config.mode,
              { ...msg, dynamic: cmd.dynamic },
              pw,
              ph,
              onCommit,
            );
            clear();
            finish();
            break;
        }
      } catch (e) {
        clearTimeout(timer);
        clear();
        if (!loaded) status("error");
        templatePromise.current?.reject(e); templatePromise.current = null;
        E(e.message || "处理失败，请重试。");
      }
    };

    window.addEventListener("message", listener);
    return () => {
      disposed = true;
      clearTimeout(timer);
      window.removeEventListener("message", listener);
    };
  }, [config, geoOrigin, pw, ph, target, session]);

  const importFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f || !confirm("将替换当前编辑器中的内容。确认打开此可信 .ggb 文件？"))
      return;
    try {
      if (f.size > 1500000)
        throw Error("文件超过 1.5 MB，请先在 GeoGebra 中精简。");
      const data = await new Promise((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(r.result);
        r.onerror = no;
        r.readAsDataURL(f);
      });
      const source = validate(String(data).split(",")[1]);
      edit(null);
      reset({ source });
    } catch (ex) {
      E(ex.message || "文件读取失败");
    }
  };

  return (
    <div
      className={active ? "gg-layer " + (full ? "full" : "modal") : "gg-warm-host"}
      style={{
        ...(!active ? { position: "fixed", left: -10000, top: 0, width: 960, height: 640, visibility: "hidden", pointerEvents: "none" } : {}),
        "--bg": "#ffffff",
        "--muted": "#62728a",
        "--accent": "#2065ce",
        "--ink": "#1a273b",
        "--line": "#dbe2ed",
        "--warn": "#b63928",
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" && !busy) finish();
      }}
    >
      <style>{css}</style>
      <div
        role="dialog"
        aria-label="GeoGebra 编辑器"
        className="gg-shell"
        aria-modal="true"
      >
        <div className="gg-bar">
          <strong className="gg-label">GeoGebra</strong>
          <button type="button" onClick={() => setTplOpen(true)}>模板库</button>
          <select
            aria-label="实验模板"
            value=""
            disabled={disabled}
            onChange={(e) => {
              if (e.target.value) {
                if (e.target.value === "solid" && config.mode !== "3d")
                  return E("立体实验请先选择三维模式");
                E("");
                send({ action: "template", name: e.target.value });
              }
            }}
          >
            <option value="">添加实验</option>
            <option value="parabola">二次函数</option>
            <option value="circle">单位圆</option>
            <option value="triangle">动态三角形</option>
            <option value="solid">立体几何</option>
            <option value="area">积分实验</option>
          </select>
          <select
            aria-label="应用模式"
            disabled={disabled}
            value={config.mode}
            onChange={(e) => ask({ mode: e.target.value })}
          >
            {Object.entries(modes).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => setFull(!full)}>
            {full ? "退出全屏" : "全屏"}
          </button>
          <button
            type="button"
            disabled={disabled}
            title="以原点为中心调整视区"
            onClick={() => send({ action: "center" })}
          >
            居中
          </button>
          <button
            type="button"
            className="grow"
            disabled={busy}
            onClick={finish}
          >
            关闭
          </button>
        </div>

        <TemplateDrawer open={tplOpen && active} onClose={() => setTplOpen(false)} busy={busy || !ready}
          onApplyBuiltin={(tpl) => { setTplOpen(false); edit(null); const mode = tpl.mode || "classic";
            if (ready && config.local && (config.mode === "classic" || (config.mode !== "3d" && mode !== "3d") || config.mode === mode)) {
              send({ action: "reset", source: "", perspective: perspectiveFor(mode) }); send({ action: "template", name: tpl.templateKey }); set(c => ({ ...c, mode, source: null }));
            } else { pendingTemplate.current = tpl.templateKey; reset({ mode, source: null }); } }}
          onApplyCustom={(tpl) => { setTplOpen(false); try { const source = validate(tpl.b64); edit(null); if (ready) send({ action: "template", b64: source }); else reset({ source }); } catch (e) { E(e.message || "模板无效"); } }}
          onSaveCurrent={(details) => new Promise((resolve, reject) => { if (disabled || action.current) return reject(Error("编辑器正忙")); templatePromise.current = { resolve, reject }; ask({ saveTemplate: details }); })} />
        <div className="gg-stage">
          <iframe
            title="GeoGebra Applet"
            ref={frame}
            key={config.key}
            src={iframeSrc}
            sandbox="allow-scripts allow-same-origin allow-downloads"
            referrerPolicy="no-referrer"
          />
          {!ready && (
            <div className="gg-wait">
              {phase === "error" ? (
                <>
                  <button
                    type="button"
                    onClick={() => reset({ local: false })}
                  >
                    重试
                  </button>
                  <a
                    href={geoOrigin + "/health"}
                    target="_blank"
                    rel="noreferrer"
                  >
                    检查服务与证书
                  </a>
                </>
              ) : (
                <span>
                  {config.local
                    ? "正在加载本机 GeoGebra 运行包…"
                    : "正在连接 GeoGebra 官方 CDN…"}
                </span>
              )}
              <button type="button" onClick={() => reset({ local: !config.local })}>
                {config.local ? "切换官方 CDN" : "使用本机运行包"}
              </button>
              {phase === "error" && (
                <button
                  type="button"
                  onClick={() => {
                    edit(null);
                    reset({ source: null, mode: "classic", local: true });
                  }}
                >
                  新建空白构造
                </button>
              )}
            </div>
          )}
        </div>

        {err && (
          <div role="alert" className="gg-error">
            {err}
          </div>
        )}

        <div className="gg-bar">
          {active && <input
            ref={file}
            type="file"
            accept=".ggb"
            hidden
            onChange={importFile}
          />}
          <button
            type="button"
            disabled={disabled}
            onClick={() => file.current?.click()}
          >
            打开 .ggb
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => ask({ download: true })}
          >
            下载 .ggb
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (confirm("新建空白构造？未保存的改动将丢失。")) {
                edit(null);
                reset({ source: null });
              }
            }}
          >
            新建
          </button>
          {target && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => ask({ copy: true, format: "svg" })}
            >
              另存新图
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => ask({ format: "png", dynamic: true })}
          >
            {target ? "更新动态对象" : "嵌入动态对象"}
          </button>
          <button
            type="button"
            className="grow"
            disabled={disabled}
            onClick={() => ask({ format: "png" })}
          >
            {target ? "更新" : "插入"} PNG
          </button>
          <button
            type="button"
            className="hot"
            disabled={disabled}
            onClick={() => ask({ format: "svg" })}
          >
            {target ? "更新" : "插入"} SVG
          </button>
        </div>

        <div className="gg-foot">
          <span>
            {busy
              ? "正在处理…"
              : ready
                ? (config.local ? "本机运行包" : "官方 CDN") +
                  " · " +
                  version +
                  " · 随图保存构造"
                : "按需加载"}
          </span>
          <a target="_blank" rel="noreferrer" href="https://www.geogebra.org/">
            © GeoGebra® GmbH
          </a>
          <a
            target="_blank"
            rel="noreferrer"
            href="https://www.geogebra.org/license"
          >
            非商业授权说明
          </a>
        </div>
      </div>
    </div>
  );
}

export default function GeoAdapter({
  geoOrigin,
  api,
  surface,
  page,
  pw,
  ph,
  selectedItem,
  session,
  onCloseSession,
  onOpenEdit,
  onToggleLock,
  onCommit,
}) {
  const [warmed, setWarmed] = useState(false);
  const warmSession = useRef({ item: null });
  useEffect(() => { const warm = () => setWarmed(true); window.addEventListener("a4-ggb-prewarm", warm); return () => window.removeEventListener("a4-ggb-prewarm", warm); }, []);
  const cachedSession = useRef(null);
  if (session) cachedSession.current = session;
  useEffect(() => {
    let idle;
    const timer = setTimeout(() => { const prefetch = () => ["/runtime/deployggb.js", "/runtime/web3d/web3d.nocache.js", "/frame.html", "/bridge.js"].forEach(path => fetch(geoOrigin + path, { cache: "force-cache" }).catch(() => {})); if (window.requestIdleCallback) idle = window.requestIdleCallback(prefetch); else prefetch(); }, 2000);
    return () => { clearTimeout(timer); if (idle != null) window.cancelIdleCallback?.(idle); };
  }, [geoOrigin]);
  const [box, setBox] = useState(null);
  const [run, setRun] = useState(null);
  const [full, setFull] = useState(false);
  const [msg, setMsg] = useState("");
  const [ready, setReady] = useState(false);

  const frame = useRef(null);
  const pending = useRef(null);
  const target = useRef(null);
  const timer = useRef(null);
  const triedDynamicFallbackRef = useRef(false);
  const pageRef = useRef(page);
  pageRef.current = page;

  const off = () => {
    clearTimeout(timer.current);
    pending.current = null;
    setRun(null);
    setReady(false);
    setFull(false);
    setMsg("");
  };

  useEffect(() => {
    off();
  }, [page?.id]);

  useEffect(() => {
    let raf = 0;
    function place() {
      raf = 0;
      const e = run
        ? pageRef.current?.items?.find((x) => x.id === run.id && !x.isDeleted)
        : selectedItem;
      if (!e || session || !surface?.current) {
        setBox(null);
        if (run && !e) off();
        return;
      }
      const { x, y, k, clip } = geometry(api, surface.current);
      const sx = x + e.x * k,
        sy = y + e.y * k,
        w = e.width * k,
        h = e.height * k;
      if (
        sx + w < clip.left ||
        sx > clip.right ||
        sy + h < clip.top ||
        sy > clip.bottom
      ) {
        setBox(null);
        return;
      }
      setBox({
        item: e,
        x: sx,
        y: sy,
        w,
        h,
        left: Math.max(0, clip.left),
        top: Math.max(0, clip.top),
        right: Math.min(window.innerWidth, clip.right),
        bottom: Math.min(window.innerHeight, clip.bottom),
      });
    }
    function schedule() {
      if (!raf) raf = requestAnimationFrame(place);
    }
    place();
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    const ro = surface?.current ? new ResizeObserver(schedule) : null;
    if (ro && surface.current) ro.observe(surface.current);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      ro?.disconnect();
    };
  }, [api, surface, selectedItem, session, run, pw, ph, page]);

  const geoTargetOrigin = new URL(geoOrigin).origin;
  const send = (data) =>
    frame.current?.contentWindow?.postMessage(data, geoTargetOrigin);

  async function activate(e, overrideSource = null, local = true) {
    if (local) triedDynamicFallbackRef.current = false;
    if (!e?.customData?.geogebra) return;
    // The embedded experiment owns the GeoGebra frame while it is active.
    cachedSession.current = null;
    setWarmed(false);
    target.current = e;
    setMsg("正在加载实验…");
    setReady(false);
    pending.current = null;
    const g = e.customData.geogebra;
    let source = overrideSource || g.b64;
    if (!overrideSource && g.dynamic && g.initial) {
      const savedState = await get("gg-state:" + g.initial).catch(() => null);
      if (savedState && savedState !== g.b64) source = savedState;
    }
    setRun({
      id: e.id,
      source,
      local,
      key: Date.now(),
      mode: g.mode,
    });
  }

  function saveRun() {
    if (!ready || pending.current) return;
    pending.current = "exit";
    setMsg("保存中…");
    send({ action: "export", format: "png" });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      pending.current = null;
      setMsg("保存超时，请重试");
    }, 12000);
  }

  useEffect(() => {
    if (!run || !box) return;
    let alive = true,
      timeout,
      debounce;
    const fallback = () => {
      if (!alive) return;
      if (run.local && !triedDynamicFallbackRef.current) {
        triedDynamicFallbackRef.current = true;
        alive = false;
        clearTimeout(timeout);
        activate(target.current, run.source, false);
      } else {
        setMsg("无法加载，已保留预览");
        setReady(false);
      }
    };
    timeout = setTimeout(fallback, run.local ? 25000 : 8500);

    const receive = async (ev) => {
      if (
        !alive ||
        ev.origin !== geoTargetOrigin ||
        ev.source !== frame.current?.contentWindow
      )
        return;
      const d = ev.data || {};
      if (d.type === "boot") {
        send({
          action: "init",
          mode: run.mode,
          source: run.source,
          local: run.local,
          compact: true,
          viewport: target.current?.customData?.geogebra?.viewport,
        });
      }
      if (d.type === "failed") {
        clearTimeout(timeout);
        fallback();
      }
      if (d.type === "ready") {
        clearTimeout(timeout);
        setReady(true);
        setMsg("");
      }
      if (d.type === "changed") {
        clearTimeout(debounce);
        debounce = setTimeout(() => send({ action: "save" }), 450);
      }
      if (d.type === "source" && d.b64?.length < 2000000) {
        run.source = d.b64;
      }
      if (d.type === "error") {
        pending.current = null;
        setMsg(d.error || "实验加载失败");
      }
      if (d.type === "image" && pending.current) {
        clearTimeout(timer.current);
        try {
          await commitA4Geo(
            pageRef.current?.items || [],
            target.current,
            run.mode,
            { ...d, dynamic: true },
            pw,
            ph,
            onCommit,
          );
          off();
        } catch (ex) {
          setMsg(ex.message || "保存失败");
          pending.current = null;
        }
      }
    };
    window.addEventListener("message", receive);
    return () => {
      alive = false;
      clearTimeout(timeout);
      clearTimeout(debounce);
      clearTimeout(timer.current);
      window.removeEventListener("message", receive);
    };
  }, [run, !!box, geoOrigin, pw, ph]);

  const g = box?.item?.customData?.geogebra;
  const iframeSrc =
    geoOrigin + "/frame.html?p=" + encodeURIComponent(window.location.origin);

  const bounds = full
    ? {
        left: 0,
        top: 56,
        width: window.innerWidth,
        height: window.innerHeight - 56,
      }
    : box
      ? {
          left: box.x,
          top: box.y,
          width: box.w,
          height: box.h,
          clipPath:
            "inset(" +
            [
              box.top - box.y,
              box.x + box.w - box.right,
              box.y + box.h - box.bottom,
              box.left - box.x,
            ]
              .map((v) => Math.max(v, 0) + "px")
              .join(" ") +
            ")",
        }
      : null;

  const barLeft = full
    ? 8
    : box
      ? Math.max(
          box.left + 6,
          Math.min(box.x, Math.max(box.left + 6, box.right - 420)),
        )
      : 0;
  const barTop = full
    ? 6
    : box
      ? Math.min(box.bottom - 52, Math.max(box.top + 4, box.y - 48))
      : 0;

  return (
    <>
      {(cachedSession.current || warmed) && !run && (
        <GeoEditorModal
          geoOrigin={geoOrigin}
          session={session || cachedSession.current || warmSession.current}
          active={!!session}
          pageItems={page?.items || []}
          pw={pw}
          ph={ph}
          onCommit={onCommit}
          onClose={onCloseSession}
        />
      )}
      {!session && box && g && (
        <>
          {run && bounds && (
            <iframe
              title="A4 页内数学实验"
              key={run.key}
              ref={frame}
              src={iframeSrc}
              sandbox="allow-scripts allow-same-origin allow-downloads"
              referrerPolicy="no-referrer"
              style={{
                position: "fixed",
                border: 0,
                visibility: ready ? "visible" : "hidden",
                zIndex: full ? 14 : 6,
                ...bounds,
              }}
            />
          )}
          <div
            className="a4-geo-mini"
            style={{
              left: barLeft,
              top: barTop,
              zIndex: full ? 15 : 8,
            }}
          >
            {!run ? (
              <>
                <button type="button" onClick={() => activate(box.item)}>
                  实验
                </button>
                <button type="button" onClick={() => onOpenEdit(box.item)}>
                  编辑
                </button>
                <button type="button" onClick={() => onToggleLock(box.item)}>
                  {box.item.locked ? "解锁" : "锁定"}
                </button>
                <button type="button" onClick={() => download(g.b64)}>
                  下载 .ggb
                </button>
                <button type="button" onClick={() => exportInteractive(g)}>
                  导出 HTML
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!ready || box.item.locked}
                  onClick={saveRun}
                >
                  保存并返回
                </button>
                <button type="button" onClick={off}>
                  退出实验
                </button>
                <button type="button" onClick={() => setFull(!full)}>
                  {full ? "还原" : "全屏"}
                </button>
                <button
                  type="button"
                  onClick={async () =>
                    activate(
                      box.item,
                      (g.initial && (await get("gg-initial:" + g.initial))) ||
                        g.initialData ||
                        g.b64,
                      run.local,
                    )
                  }
                >
                  重置
                </button>
                {!ready && (
                  <button
                    type="button"
                    onClick={() => activate(box.item, run.source, true)}
                  >
                    本机重试
                  </button>
                )}
              </>
            )}
            {msg && <small>{msg}</small>}
          </div>
        </>
      )}
    </>
  );
}
