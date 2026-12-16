import { TemplateDrawer } from "./TemplateDrawer";
import { saveCustomTemplate } from "./templates";
import { Dynamic } from "./Dynamic";
import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { selected, commit, download, validate, modes, origin } from "./board";
import css from "./style";
const perspectiveFor = mode => mode === "3d" ? "T" : mode === "geometry" ? "G" : "AG";

export function GeoTool({ board, t, hidden, onActive }) {
  function placement() {
    const s = board.getAppState(),
      x = s.width / 2 / s.zoom.value - s.scrollX,
      y = s.height / 2 / s.zoom.value - s.scrollY;
    const p = board
      .getSceneElements()
      .find(
        (e) =>
          e.customData?.nbPage &&
          x >= e.x &&
          x < e.x + e.width &&
          y >= e.y &&
          y < e.y + e.height,
      );
    return p
      ? {
          x: p.x + p.width / 2,
          y: p.y + p.height / 2,
          w: p.width * 0.86,
          h: p.height * 0.85,
        }
      : {
          x,
          y,
          w: (s.width * 0.8) / s.zoom.value,
          h: (s.height * 0.75) / s.zoom.value,
        };
  }
  const [item, pick] = useState(null),
    [session, open] = useState(null);
  const [warmed, setWarmed] = useState(false);
  const warmSession = useRef({ item: null });
  const warmUp = () => setWarmed(true);
  const cachedSession = useRef(null);
  if (session) cachedSession.current = session;
  useEffect(() => {
    let idle;
    const timer = setTimeout(() => { const prefetch = () => ["/runtime/deployggb.js", "/runtime/web3d/web3d.nocache.js", "/frame.html", "/bridge.js"].forEach(path => fetch(origin + path, { cache: "force-cache" }).catch(() => {})); if (window.requestIdleCallback) idle = window.requestIdleCallback(prefetch); else prefetch(); }, 2000);
    return () => { clearTimeout(timer); if (idle != null) window.cancelIdleCallback?.(idle); };
  }, []);
  useEffect(() => {
    const update = () => pick(selected(board) || null);
    update();
    return board.onChange(update);
  }, [board]);
  useEffect(() => {
    const plot = (e) => {
      onActive(true);
      open({ plot: e.detail, placement: placement() });
    };
    window.addEventListener("mb-plot", plot);
    return () => window.removeEventListener("mb-plot", plot);
  }, []);
  const start = () => {
    onActive(true);
    open({ item, placement: placement() });
  };
  return (
    <>
      {!hidden && !session && (
        <button
          className="gg-entry"
          onPointerEnter={warmUp}
          onFocus={warmUp}
          onClick={start}
          title={item ? "编辑 GeoGebra 构造" : "GeoGebra 数学工具"}
          aria-label={item ? "编辑 GeoGebra 构造" : "GeoGebra 数学工具"}
          style={{
            position: "absolute",
            right: 44,
            top: 0,
            display: "flex",
            justifyContent: "center",
            gap: 6,
            alignItems: "center",
            height: 36,
            minWidth: 36,
            whiteSpace: "nowrap",
            background: t.bg,
            color: t.accent,
            border: "1px solid " + t.border,
            borderRadius: 8,
            cursor: "pointer",
            boxShadow: "0 1px 4px " + t.shadow,
          }}
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M4 16 12 3 20 16Z" />
            {[
              [4, 16],
              [12, 3],
              [20, 16],
            ].map(([x, y]) => (
              <circle key={x} cx={x} cy={y} r="2" fill={t.bg} />
            ))}
          </svg>
          {item ? "编辑构造" : "GeoGebra"}
        </button>
      )}
      <Dynamic board={board} edit={start} disabled={hidden || !!session} />
      {(cachedSession.current || warmed) && (
        <Editor
          placement={(session || cachedSession.current || warmSession.current).placement}
          plot={(session || cachedSession.current || warmSession.current).plot}
          board={board}
          t={t}
          item={(session || cachedSession.current || warmSession.current).item}
          active={!!session}
          session={session || cachedSession.current || warmSession.current}
          close={() => {
            open(null);
            onActive(false);
          }}
        />
      )}
    </>
  );
}
function Editor({ placement, plot, board, t, item, close, active, session }) {
  const old = item?.customData.geogebra;
  const [config, set] = useState({
    mode: plot
      ? "graphing"
      : Object.hasOwn(modes, old?.mode)
        ? old.mode
        : "classic",
    source: old?.b64,
    local: true,
    key: 0,
  });
  const [target, edit] = useState(item),
    [layout, layoutTo] = useState("modal"),
    [win, portal] = useState(null);
  const [tplOpen, setTplOpen] = useState(false);
  const pendingTemplate = useRef(null);
  const templatePromise = useRef(null);
  const [phase, status] = useState("start"),
    [version, V] = useState(""),
    [err, E] = useState(""),
    [busy, B] = useState(false);
  const [wide, W] = useState(innerWidth >= 720);
  const frame = useRef(null),
    file = useRef(null),
    action = useRef(null),
    pending = useRef(null),
    timeout = useRef(null);
  const plotted = useRef(false);
  const triedFallbackRef = useRef(false);
  const openedOnce = useRef(!active);
  useEffect(() => {
    if (!active) return;
    if (!openedOnce.current) { openedOnce.current = true; return; }
    const nextMode = plot ? "graphing" : Object.hasOwn(modes, old?.mode) ? old.mode : "classic";
    edit(item); plotted.current = false; E("");
    if (!win && phase === "ready" && config.local && (config.mode === "classic" || (config.mode !== "3d" && nextMode !== "3d") || config.mode === nextMode)) {
      send({ action: "reset", source: old?.b64 || "", perspective: perspectiveFor(nextMode) });
      set(c => ({ ...c, mode: nextMode, source: old?.b64 }));
    } else reset({ mode: nextMode, local: true, source: old?.b64 });
  }, [session, active]);
  const ready = phase === "ready",
    disabled = !ready || busy;
  const send = (cmd) =>
    win
      ? win.ggbSend?.(cmd, origin)
      : frame.current?.contentWindow?.postMessage(cmd, origin);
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
    win?.close();
    if (win) portal(null);
    pending.current?.close();
    close();
  };
  function ask(cmd) {
    if (disabled || action.current) return;
    E("");
    B(true);
    action.current = cmd;
    timeout.current = setTimeout(() => {
      pending.current?.close();
      clear();
      templatePromise.current?.reject(Error("操作超时，请重试")); templatePromise.current = null;
      E("操作超时，请重试或下载构造。");
    }, 30000);
    send({
      action: cmd.format ? "export" : (cmd.download || cmd.saveTemplate) ? "save" : "switch",
      format: cmd.format,
    });
  }
  function detach() {
    const w = window.open(
      "",
      "_blank",
      "popup,width=1120,height=780,resizable=yes",
    );
    if (!w) return E("浏览器拦截了独立窗口，请允许此站点打开弹窗。");
    w.document.title = "GeoGebra 数学工具";
    const relay = w.document.createElement("script");
    relay.textContent =
      "window.ggbSend=(cmd,origin)=>document.querySelector('iframe')?.contentWindow.postMessage(cmd,origin)";
    w.document.head.append(relay);
    w.document.body.style.margin = "0";
    w.document.body.textContent = "正在移交构造…";
    pending.current = w;
    ask({ popup: true });
  }
  useEffect(() => {
    const resize = () => {
      W(innerWidth >= 720);
      if (innerWidth < 720 && layout === "split") layoutTo("modal");
    };
    window.addEventListener("resize", resize);
    if (layout === "split") {
      document.body.classList.add("ggb-split");
      requestAnimationFrame(() => board.refresh());
    }
    return () => {
      window.removeEventListener("resize", resize);
      document.body.classList.remove("ggb-split");
      requestAnimationFrame(() => board.refresh());
    };
  }, [layout]);
  useEffect(() => {
    if (!win) return;
    const timer = setInterval(() => {
      if (win.closed) {
        clear();
        portal(null);
        layoutTo("modal");
        reset();
        E("独立窗口已关闭，恢复到移交时的构造。");
      }
    }, 500);
    return () => clearInterval(timer);
  }, [win]);
  useEffect(
    () => () => {
      clearTimeout(timeout.current);
      pending.current?.close();
    },
    [],
  );
  useEffect(() => {
    const owner = win || window;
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
        ev.origin !== origin ||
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
            if (cmd.popup) {
              const w = pending.current;
              if (!w || w.closed) throw Error("独立窗口已关闭");
              w.document.body.textContent = "";
              pending.current = null;
              portal(w);
              layoutTo("window");
            } else if (cmd.back) {
              portal(null);
              layoutTo("modal");
              setTimeout(() => win.close(), 150);
            }
            clear();
            if (cmd.mode && config.local && (config.mode === "classic" || (config.mode !== "3d" && cmd.mode !== "3d") || config.mode === cmd.mode)) { send({ action: "reset", source: msg.b64, perspective: perspectiveFor(cmd.mode) }); set(c => ({ ...c, mode: cmd.mode, source: msg.b64 })); }
            else reset({ mode: cmd.mode || config.mode, source: msg.b64 });
            break;
          case "image":
            if (!cmd?.format || cmd.format !== msg.format) return;
            await commit(board, cmd.copy ? null : target, config.mode, {
              ...msg,
              dynamic: cmd.dynamic,
              placement,
            });
            clear();
            finish();
            break;
        }
      } catch (e) {
        clearTimeout(timer);
        pending.current?.close();
        clear();
        if (!loaded) status("error");
        templatePromise.current?.reject(e); templatePromise.current = null;
        E(e.message || "处理失败，请重试。");
      }
    };
    owner.addEventListener("message", listener);
    return () => {
      disposed = true;
      clearTimeout(timer);
      owner.removeEventListener("message", listener);
    };
  }, [config, win, session, target]);
  const importFile = async (e) => {
    const f = e.target.files[0];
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
      const source = validate(data.split(",")[1]);
      edit(null);
      reset({ source });
    } catch (e) {
      E(e.message || "文件读取失败");
    }
  };
  const view = (
    <div
      className={"gg-layer " + layout}
      style={{
        ...(!active ? { position: "fixed", left: -10000, top: 0, width: 960, height: 640, visibility: "hidden", pointerEvents: "none" } : {}),
        "--bg": t.bg,
        "--muted": t.textMuted,
        "--accent": t.accent,
        "--ink": t.text,
        "--line": t.border,
        "--warn": t.error,
      }}
    >
      <style>{css}</style>
      <div
        role="dialog"
        aria-label="GeoGebra 编辑器"
        className="gg-shell"
        aria-modal={layout === "modal"}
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
          {!win && wide && (
            <button
              onClick={() => layoutTo(layout === "split" ? "modal" : "split")}
            >
              {layout === "split" ? "恢复弹窗" : "左右分屏"}
            </button>
          )}
          {!win && (
            <button
              onClick={() => layoutTo(layout === "full" ? "modal" : "full")}
            >
              {layout === "full" ? "退出全屏" : "全屏"}
            </button>
          )}
          <button
            disabled={disabled}
            title="以原点为中心调整视区"
            onClick={() => send({ action: "center" })}
          >
            居中
          </button>
          <button
            disabled={disabled}
            onClick={() => (win ? ask({ back: true }) : detach())}
          >
            {win ? "返回白板" : "独立窗口"}
          </button>
          <button className="grow" disabled={busy} onClick={finish}>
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
            src={origin + "/frame.html"}
            sandbox="allow-scripts allow-same-origin allow-downloads"
            referrerPolicy="no-referrer"
          />
          {!ready && (
            <div className="gg-wait">
              {phase === "error" ? (
                <>
                  <button onClick={() => reset({ local: false })}>重试</button>
                  <a href={origin + "/health"} target="_blank" rel="noreferrer">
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
              {location.protocol === "https:" && (
                <a href={origin + "/health"} target="_blank" rel="noreferrer">信任本机证书</a>
              )}
              <button type="button" onClick={() => reset({ local: !config.local })}>
                {config.local ? "切换官方 CDN" : "使用本机运行包"}
              </button>
              {phase === "error" && (
                <button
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
          <input
            ref={file}
            type="file"
            accept=".ggb"
            hidden
            onChange={importFile}
          />
          <button disabled={disabled} onClick={() => file.current.click()}>
            打开 .ggb
          </button>
          <button disabled={disabled} onClick={() => ask({ download: true })}>
            下载 .ggb
          </button>
          <button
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
              disabled={disabled}
              onClick={() => ask({ copy: true, format: "svg" })}
            >
              另存新图
            </button>
          )}
          <button
            disabled={disabled}
            onClick={() => ask({ format: "png", dynamic: true })}
          >
            {target ? "更新动态对象" : "嵌入动态对象"}
          </button>
          <button
            className="grow"
            disabled={disabled}
            onClick={() => ask({ format: "png" })}
          >
            {target ? "更新" : "插入"} PNG
          </button>
          <button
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
  return win ? createPortal(view, win.document.body) : view;
}
