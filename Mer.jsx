import { useRef, useState, useEffect } from "react";
import { canvas, fromFile, snapshot, split } from "./capture";
import { normalize } from "./normalize.cjs";
import katex from "katex";
import { renderLatexToSvg } from "./src/plugins/equation/renderer";
import { replaceInk } from "./replaceInk";
const endpoint = "/api/ocr";
const style = `
#mer{position:fixed;inset:0;background:#15173355;display:grid;place-items:center;z-index:3000;font:14px/1.55 "Microsoft YaHei",sans-serif;color:#252443}
#mer article{width:min(910px,96vw);max-height:94dvh;overflow:auto;border-radius:16px;background:#fff;box-shadow:0 10px 60px #17153a38;padding:20px}
#mer header,#mer .bar{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin:0 0 12px}
#mer header{font-size:18px;font-weight:bold}
#mer small,#mer p{font-size:12px;color:#645f80;margin:6px 0}
#mer button{background:#f2f2fa;border:1px solid transparent;border-radius:8px;color:#413e65;padding:7px 11px;font:inherit;font-size:13px}
#mer button:hover{border-color:#165ec4}
#mer button.on{color:white;background:#2065ce}
#mer button:disabled{opacity:.48;cursor:default}
#mer section{display:grid;grid-template-columns:1.15fr 1fr;gap:18px}
#mer .box,#mer textarea{border:1px solid #deddeb;border-radius:9px;background:white;overflow:auto}
#mer textarea{width:100%;padding:9px;font:14px/1.55 Consolas,monospace;resize:vertical;color:#262444}
#mer .preview{min-height:88px;padding:10px;text-align:center}
#mer canvas{display:block;width:100%;touch-action:none;cursor:crosshair}
#mer .divider{position:absolute;width:100%;border-top:2px dashed #e95732;pointer-events:none}
#mer .bad{color:#b63928;font-size:13px}
@media(max-width:720px){#mer section{grid-template-columns:1fr}#mer article{padding:12px}}

#mer article{background:#fff;color:#1c1c1e;border:1px solid rgba(60,60,67,.14);box-shadow:0 14px 40px rgba(15,23,42,.14)}
#mer small,#mer p{color:#64646b}
#mer button{height:32px;min-height:32px;padding:0 11px;border-radius:8px;font:500 13px/1 sans-serif;display:inline-flex;align-items:center;justify-content:center;gap:5px;cursor:pointer;transition:background .15s ease,border-color .15s ease,color .15s ease;background:#fff;color:#1c1c1e;border:1px solid rgba(60,60,67,.16)}
#mer button:hover{background:rgba(15,23,42,.055);border-color:rgba(60,60,67,.24)}
#mer button.on{background:#e8f1fd;color:#0062ce;border:1px solid #c5dcfa;font-weight:600}
#mer section button.on{background:#0071ec;color:#fff;border-color:#0071ec;font-weight:600}
#mer section button.on:hover{background:#005ec4}
#mer input:not([type="checkbox"]):not([type="file"]),#mer textarea{border-radius:8px;border:1px solid rgba(60,60,67,.18);background:#fff;color:#1c1c1e;font-size:13px}
#mer input:not([type="checkbox"]):not([type="file"]){height:32px;padding:0 10px}
#mer textarea{height:auto;min-height:32px;padding:9px}
#mer input:focus,#mer textarea:focus{outline:none;border-color:#0071ec;box-shadow:0 0 0 3px rgba(0,113,236,.14)}
#mer .box,#mer .preview{background:#fff;border:1px solid rgba(60,60,67,.14);border-radius:8px}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) #mer article{background:#1c1c1e;color:#f5f5f7;border-color:rgba(255,255,255,.12)}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) #mer :is(small,p){color:#aeaeb2}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) #mer :is(button,input:not([type="checkbox"]):not([type="file"]),textarea,.box,.preview){background:#242428;color:#f5f5f7;border-color:rgba(255,255,255,.16)}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) #mer button:hover{background:#34343a;border-color:rgba(255,255,255,.24)}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) #mer button.on{background:#173657;color:#a6ceff;border-color:#315e8e}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) #mer section button.on{background:#0071ec;color:#fff;border-color:#0071ec}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) #mer section button.on:hover{background:#005ec4}

`;
export function Mer({
  api,
  initial,
  onClose,
  onInsert,
  standalone = false,
  renderFormula = renderLatexToSvg,
  onCalc = null,
}) {
  const [target, setTarget] = useState(null),
    [cropped, setCropped] = useState(false);
  const view = useRef(null),
    base = useRef(null),
    original = useRef(null),
    down = useRef(null),
    upload = useRef(null),
    history = useRef([]),
    request = useRef(null);
  const [mode, M] = useState(initial),
    [cuts, C] = useState([]),
    [status, S] = useState(""),
    [busy, B] = useState(false),
    [error, E] = useState(""),
    [raw, R] = useState(""),
    [tex, T] = useState(""),
    [units, U] = useState(true),
    [tool, D] = useState("crop");
  const [ocrPref, setOcrPref] = useState(() => { try { const p = JSON.parse(localStorage.getItem("mbs.ocr.pref.v1") || "{}"); return { ocrMode: p.ocrMode === "local" ? "local" : "online", ocrProvider: p.ocrProvider === "gemini" ? "gemini" : "doubao" }; } catch { return { ocrMode: "online", ocrProvider: "doubao" }; } });
  const [ocrConfig, setOcrConfig] = useState(null), [configOpen, setConfigOpen] = useState(false), [ocrKey, setOcrKey] = useState(""), [ocrModel, setOcrModel] = useState(""), [configMessage, setConfigMessage] = useState("");
  const updatePref = patch => { const next = { ...ocrPref, ...patch }; setOcrPref(next); try { localStorage.setItem("mbs.ocr.pref.v1", JSON.stringify(next)); } catch {} };
  useEffect(() => { fetch(endpoint + "/config").then(r => { if (!r.ok) throw Error(); return r.json(); }).then(setOcrConfig).catch(() => setConfigMessage("无法连接 OCR 配置服务")); }, []);
  useEffect(() => { setOcrModel(ocrConfig?.[ocrPref.ocrProvider]?.model || (ocrPref.ocrProvider === "doubao" ? "doubao-1-5-vision-pro-32k-250115" : "gemini-2.5-flash")); setOcrKey(""); }, [ocrConfig, ocrPref.ocrProvider]);
  async function saveOcrConfig() { try { const data = { [ocrPref.ocrProvider]: { model: ocrModel, ...(ocrKey ? { apiKey: ocrKey } : {}) } }; const r = await fetch(endpoint + "/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }); if (!r.ok) throw Error("保存失败"); setOcrConfig(await r.json()); setOcrKey(""); setConfigMessage("已保存 OCR 配置"); } catch (e) { setConfigMessage(e.message || "保存失败"); } }
  const show = (c, lines = false, reset = true) => {
    if (!view.current) return;
    if (reset) {
      original.current = c;
      history.current = [];
    }
    base.current = c;
    const d = view.current;
    d.width = c.width;
    d.height = c.height;
    d.getContext("2d").drawImage(c, 0, 0);
    C(lines ? split(c) : []);
    D(lines ? "lines" : "crop");
    E("");
    S("");
    R("");
    T("");
  };
  async function choose(m, auto = false) {
    setTarget(null);
    setCropped(false);
    M(m);
    E("");
    S("");
    T("");
    R("");
    C([]);
    base.current = null;
    original.current = null;
    if (view.current) view.current.width = view.current.width;
    try {
      if (m === "pad") return show(canvas(1200, 690));
      if (m === "file") {
        show(canvas(800, 390));
        base.current = null;
        return;
      }
      const { c, target: source } = await snapshot(api, m === "page");
      setTarget(source);
      show(c, m === "page");
      if (auto) await run(c, []);
    } catch (e) {
      E(e.message);
    }
  }
  useEffect(() => {
    choose(initial, initial === "quick");
    return () => request.current?.abort();
  }, []);
  async function run(c = base.current, rows = cuts) {
    if (!c) return E("请先选择图片或笔迹");
    B(true);
    E("");
    S(ocrPref.ocrMode === "online" ? "正在通过 " + (ocrPref.ocrProvider === "doubao" ? "豆包" : "Gemini") + " 在线识别…" : "正在识别 " + (rows.length + 1) + " 行…");
    R("");
    T("");
    const ctl = (request.current = new AbortController());
    try {
      const body = await new Promise((ok) => c.toBlob(ok, "image/png"));
      const send = async () => {
        if (ocrPref.ocrMode === "online") return fetch(endpoint + "/recognize", { method: "POST", body, headers: { "Content-Type": "image/png", "X-Cuts": JSON.stringify(rows), "X-Ocr-Mode": "online", "X-Ocr-Provider": ocrPref.ocrProvider }, signal: ctl.signal });
        if (__OCR_SESSION__ && location.protocol === "https:") {
          return (await import("./studio/ocr-client")).relay(
            __OCR_SESSION__,
            body,
            rows,
            ctl.signal,
          );
        }
        const url = __OCR_SESSION__ ? "http://127.0.0.1:5002" : endpoint;
        return fetch(url + "/recognize", {
          method: "POST",
          body,
          headers: { "X-Cuts": JSON.stringify(rows), ...(!__OCR_SESSION__ ? { "X-Ocr-Mode": "local" } : {}) },
          signal: ctl.signal,
        });
      };
      if (!body) throw Error("无法读取笔迹图像");
      let resp = await send();
      for (let i = 0; i < 10 && ocrPref.ocrMode === "local" && resp.status === 503; i++) {
        const problem = await resp.clone().json().catch(() => null);
        if (typeof problem?.error === "string" && problem.error.includes("尚未下载")) break;
        S("正在等待白板主机加载模型…");
        await new Promise((done) => setTimeout(done, 1500));
        if (ctl.signal.aborted) throw new DOMException("已取消", "AbortError");
        resp = await send();
      }
      if (resp.status === 404)
        throw Error("主机尚未加载识别接口，请刷新白板后重试");
      if (!resp.headers.get("content-type")?.includes("application/json"))
        throw Error("主机识别接口异常（" + resp.status + "），请检查白板服务");
      const data = await resp.json();
      if (!resp.ok) throw Error(data.error || "识别服务异常");
      const lines = Array.isArray(data.lines) ? data.lines : [data.latex || ""];
      const text = lines.join("\n").trim();
      if (!text) throw Error("未识别到公式，请重新选取范围");
      R(text);
      T(normalize(text, units));
      S(
        "已识别 " +
          lines.length +
          " 行 · " +
          (ocrPref.ocrMode === "online" ? (ocrPref.ocrProvider === "doubao" ? "豆包" : "Gemini") : data.device === "cuda" ? "GPU" : data.device === "mps" ? "Apple GPU (MPS)" : "CPU") +
          " · 请核对符号和分行",
      );
    } catch (e) {
      S("");
      E(
        e.name === "AbortError"
          ? "已取消"
          : e instanceof TypeError
            ? "无法连接白板主机，请检查局域网并重新识别。"
            : e.message,
      );
    } finally {
      B(false);
    }
  }
  function point(e) {
    const d = view.current,
      r = d.getBoundingClientRect();
    return [
      Math.round(
        Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * d.width,
      ),
      Math.round(
        Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) * d.height,
      ),
    ];
  }
  function begin(e) {
    if (busy || !base.current || down.current) return;
    const d = view.current,
      [x, y] = point(e),
      g = d.getContext("2d");
    if (tool === "lines") {
      const near = cuts.find(
        (v) => Math.abs(y - v) < (8 * d.width) / d.clientWidth,
      );
      C(
        near
          ? cuts.filter((v) => v !== near)
          : [...cuts, y]
              .filter((v) => v > 0 && v < d.height)
              .sort((a, b) => a - b),
      );
      return;
    }
    d.setPointerCapture(e.pointerId);
    down.current = [x, y, e.pointerId];
    if (mode === "pad") {
      history.current.push(g.getImageData(0, 0, d.width, d.height));
      if (history.current.length > 16) history.current.shift();
      g.lineWidth = 6;
      g.lineCap = g.lineJoin = "round";
      g.strokeStyle = "#171627";
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 0.1, y);
      g.stroke();
    }
  }
  function drag(e) {
    if (down.current?.[2] !== e.pointerId) return;
    const [a, b] = down.current,
      [x, y] = point(e),
      d = view.current,
      g = d.getContext("2d");
    if (mode === "pad") {
      g.lineTo(x, y);
      g.stroke();
      return;
    }
    g.drawImage(base.current, 0, 0);
    g.strokeStyle = "#2065ce";
    g.lineWidth = (d.width / d.clientWidth) * 2;
    g.strokeRect(a, b, x - a, y - b);
  }
  function end(e) {
    if (down.current?.[2] !== e.pointerId) return;
    const [a, b] = down.current,
      [x, y] = point(e),
      d = view.current;
    down.current = null;
    if (mode === "pad") {
      base.current.getContext("2d").drawImage(d, 0, 0);
      C([]);
      return;
    }
    const w = Math.abs(x - a),
      h = Math.abs(y - b);
    if (w < 8 || h < 8) {
      d.getContext("2d").drawImage(base.current, 0, 0);
      return;
    }
    const c = canvas(w, h);
    c.getContext("2d").drawImage(
      base.current,
      -Math.min(x, a),
      -Math.min(y, b),
    );
    setCropped(true);
    show(c, false, false);
  }

  const flags = raw
    .split("\n")
    .map((line, i) => {
      const hints = [];
      if (/(?:^|[^a-zA-Z])[Il]\s*\d|\d\s*[Il](?![a-zA-Z])/.test(line))
        hints.push("数字 1 与字母 I、l");
      if (/(?:^|[^a-zA-Z])O\s*\d|\d\s*O(?![a-zA-Z])/.test(line))
        hints.push("数字 0 与字母 O");
      if (/(?:^|[=+\-])\s*(?:\\times|×)/.test(line))
        hints.push("乘号 × 与字母 x");
      if (/(?:^|[^a-zA-Z])X(?![a-zA-Z])/.test(line))
        hints.push("大写 X 与小写 x");
      return hints.length
        ? "第 " + (i + 1) + " 行，请核对" + hints.join("、")
        : null;
    })
    .filter(Boolean);
  let preview = "",
    valid = false;
  if (tex.trim())
    try {
      preview = katex.renderToString(tex, {
        displayMode: true,
        throwOnError: true,
        trust: false,
      });
      valid = true;
    } catch {}
  return (
    <div
      id="mer"
      role="dialog"
      aria-label="手写转 LaTeX"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <style>{style}</style>
      <article>
        <header>
          手写转 LaTeX <small>UniMERNet · 高精度模式 · Base</small>
          <button style={{ marginLeft: "auto" }} onClick={onClose}>
            关闭
          </button>
        </header>
        <div className="bar" aria-label="OCR 引擎">
          {[["local", "本地 OCR"], ["online", "在线 OCR"]].map(([id, label]) => <button key={id} type="button" className={ocrPref.ocrMode === id ? "on" : ""} onClick={() => updatePref({ ocrMode: id })}>{label}</button>)}
          {ocrPref.ocrMode === "online" && <>{[["doubao", "豆包"], ["gemini", "Gemini"]].map(([id, label]) => <button key={id} type="button" className={ocrPref.ocrProvider === id ? "on" : ""} onClick={() => updatePref({ ocrProvider: id })}>{label}</button>)}<button type="button" onClick={() => setConfigOpen(!configOpen)}>配置 Key</button><small>{ocrConfig?.[ocrPref.ocrProvider]?.configured ? (ocrPref.ocrProvider === "doubao" ? "豆包" : "Gemini") + " · 已配置" : "未配置 API Key"}</small></>}
        </div>
        {ocrPref.ocrMode === "online" && configOpen && <div className="bar"><label>API Key <input type="password" value={ocrKey} placeholder={ocrConfig?.[ocrPref.ocrProvider]?.configured ? "已配置 (" + ocrConfig[ocrPref.ocrProvider].maskedKey + ")，留空保持不变" : "输入 API Key"} onChange={e => setOcrKey(e.target.value)} /></label><label>模型 ID <input value={ocrModel} onChange={e => setOcrModel(e.target.value)} /></label><button type="button" onClick={saveOcrConfig}>保存</button><small role="status">{configMessage}</small></div>}
        <div className="bar">
          {[
            ["pick", "选中笔迹或图片"],
            ["pad", "手写板"],
            ["file", "打开图片"],
            ["page", "整页识别"],
          ].map(([id, label]) => (
            <button
              key={id}
              disabled={busy}
              className={(mode === "quick" ? "pick" : mode) === id ? "on" : ""}
              onClick={() => {
                if (id === "file") upload.current.click();
                else choose(id);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          ref={upload}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp"
          onChange={async (e) => {
            const f = e.target.files[0];
            if (!f) return;
            const u = URL.createObjectURL(f);
            try {
              const c = await fromFile(u);
              setTarget(null);
              setCropped(false);
              M("file");
              show(c);
            } catch {
              E("无法打开图片");
            } finally {
              URL.revokeObjectURL(u);
              e.target.value = "";
            }
          }}
        />
        <section>
          <div>
            <div className="box" style={{ maxHeight: "50vh" }}>
              <div style={{ position: "relative" }}>
                <canvas
                  ref={view}
                  onPointerDown={begin}
                  onPointerMove={drag}
                  onPointerUp={end}
                  onPointerCancel={end}
                />
                {cuts.map((y) => (
                  <div
                    key={y}
                    className="divider"
                    style={{ top: (100 * y) / view.current.height + "%" }}
                  />
                ))}
              </div>
            </div>
            <p>
              {mode === "pad" && tool !== "lines"
                ? "用触控笔、手指或鼠标书写，分行时请留足空白。"
                : tool === "lines"
                  ? "点击空白处添加分隔线，点击虚线移除。请勿切开分式。"
                  : "在预览中拖框裁剪公式。整页范围包含笔迹、线条、文字和图片。"}
            </p>
            <div
              className="bar"
              style={{ pointerEvents: busy ? "none" : "auto" }}
            >
              {mode === "pad" ? (
                <>
                  <button
                    onClick={() => {
                      const prev = history.current.pop();
                      if (prev) {
                        for (const c of [base.current, view.current])
                          c.getContext("2d").putImageData(prev, 0, 0);
                        C([]);
                      }
                    }}
                  >
                    撤销
                  </button>
                  <button
                    onClick={() => D(tool === "lines" ? "crop" : "lines")}
                  >
                    {tool === "lines" ? "继续书写" : "调整分行"}
                  </button>
                  <button onClick={() => choose("pad")}>清空</button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => {
                      if (original.current) {
                        setCropped(false);
                        show(original.current);
                      }
                    }}
                  >
                    还原
                  </button>
                  <button
                    onClick={() => D(tool === "lines" ? "crop" : "lines")}
                  >
                    {tool === "lines" ? "切换裁剪" : "调整分行"}
                  </button>
                </>
              )}
              <button
                onClick={() => {
                  if (base.current) {
                    C(split(base.current));
                    D("lines");
                  }
                }}
              >
                自动分行
              </button>
              <button onClick={() => C([])}>合为一行</button>
            </div>
            <button className="on" disabled={busy} onClick={() => run()}>
              识别 {cuts.length + 1} 行
            </button>{" "}
            {busy && (
              <button onClick={() => request.current?.abort()}>取消</button>
            )}
            <p>{status}</p>
            <div className="bad">{error}</div>
            <p>
              识别时，选取的图像会发送到本局域网的白板主机处理，不写入识别日志。
            </p>
            {!__OCR_SESSION__ && error.includes("主机") && (
              <a target="_blank" rel="noreferrer" href={endpoint + "/health"}>
                查看主机识别状态
              </a>
            )}
          </div>
          <div>
            <label>
              原始识别结果
              <textarea
                rows={3}
                value={raw}
                onChange={(e) => R(e.target.value)}
                placeholder="也可粘贴 LaTeX，每行写一步"
              />
            </label>
            <div className="bar">
              <label>
                <input
                  type="checkbox"
                  checked={units}
                  onChange={(e) => U(e.target.checked)}
                />{" "}
                规范单位
              </label>
              <button onClick={() => T(normalize(raw, units))}>
                按教材规范排版
              </button>
              <button onClick={() => T(raw)}>用原文</button>
            </div>
            {flags.map((h) => (
              <p
                key={h}
                style={{
                  color: "#99430c",
                  background: "#fff3da",
                  padding: 6,
                  borderRadius: 5,
                }}
              >
                {h}
              </p>
            ))}
            <label>
              可编辑 LaTeX
              <textarea
                rows={4}
                value={tex}
                onChange={(e) => T(e.target.value)}
              />
            </label>
            <div className="box preview">
              {valid ? (
                <div dangerouslySetInnerHTML={{ __html: preview }} />
              ) : tex ? (
                "请检查 LaTeX 命令和括号"
              ) : (
                "公式预览"
              )}
            </div>
            <p>
              {target && !cropped
                ? "核对公式后在原位置替换所选笔迹，可一次撤销恢复。"
                : target
                  ? "已裁剪，只插入结果以保留未截取的笔迹。还原后可替换原笔迹。"
                  : "请核对带分数、负号和单位。仅完整选中的可编辑笔迹支持替换。"}
            </p>
            <div className="bar">
              <button
                disabled={!tex}
                onClick={async () => {
                  try {
                    if (navigator.clipboard)
                      await navigator.clipboard.writeText(tex);
                    else {
                      const box = document.querySelectorAll("#mer textarea")[1];
                      box.focus();
                      box.select();
                      if (!document.execCommand("copy")) throw Error();
                    }
                    S("已复制");
                  } catch {
                    E("请选中公式文本手动复制");
                  }
                }}
              >
                复制 LaTeX
              </button>
              {(!standalone || onCalc) && (
                <button
                  disabled={!valid || busy}
                  onClick={() => {
                    onClose();
                    const detail = {
                      expr: tex,
                      op: tex.includes("aligned") ? "steps" : undefined,
                    };
                    if (onCalc) onCalc(detail);
                    else window.dispatchEvent(new CustomEvent("mb-calc", { detail }));
                  }}
                >
                  发送至 SymPy
                </button>
              )}
              <button
                className="on"
                disabled={!valid || busy}
                onClick={() => {
                  try {
                    const r = renderFormula(tex);
                    if (target && !cropped)
                      replaceInk(api, target, tex, r.svg, r.width, r.height);
                    else onInsert(tex, r.svg, r.width, r.height);
                    onClose();
                  } catch (e) {
                    E(e.message || "转换失败，请检查公式");
                  }
                }}
              >
                {target && !cropped ? "替换原笔迹" : "插入白板"}
              </button>
            </div>
          </div>
        </section>
      </article>
    </div>
  );
}
