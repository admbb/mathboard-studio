import React, { useEffect, useLayoutEffect, useState, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  PanelLeft,
  X,
  Eraser,
  Lasso,
  Hand,
  Undo2,
  Redo2,
  Bookmark,
  Plus,
  GalleryVerticalEnd,
  Settings2,
  ArrowLeft,
  Maximize,
  MoveHorizontal,
  MousePointer2,
  Check,
} from "lucide-react";
import { meta, tx, modify } from "./model";
import "./write.css";
import "./desk.css";
import { Nib } from "./Desk";
const pencils = ["#20252b", "#2356b9", "#c42d3e", "#147459", "#724fbd"];
const markers = ["#ffda18", "#83dc4e", "#ff859c", "#53caff", "#c595ff"];
const defaults = {
  pen: pencils[0],
  marker: markers[0],
  penWidth: 2,
  markerWidth: 10,
  kind: "pen",
  bottom: false,
};
const key = "mathboard:writing:1";
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (
      saved &&
      ["pen", "marker"].includes(saved.kind) &&
      ["pen", "marker"].every(
        (k) =>
          /^#[a-f0-9]{6}$/i.test(saved[k]) &&
          saved[k + "Width"] >= 1 &&
          saved[k + "Width"] <= 20,
      )
    )
      return { ...defaults, ...saved };
  } catch {}
  return defaults;
}
function Button({ label, icon: Icon, children, on, ...props }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      {...props}
    >
      {Icon && <Icon size={21} strokeWidth={1.85} />}
      {children}
    </button>
  );
}
export default function Write({
  api,
  exit,
  rows,
  idx,
  go,
  overview,
  add,
  busy,
  mode,
  changeMode,
  tool,
  opt,
  layer,
  setLayer,
  side,
  grid,
  renderPages,
  convert,
}) {
  const [strip, toggleStrip] = useState(false),
    [stars, onlyStars] = useState(false);
  const [prefs, setPrefs] = useState(load),
    [popup, setPopup] = useState(""),
    [active, setActive] = useState("freedraw"),
    [number, num] = useState(""),
    [zoom, zoomTo] = useState(100);
  const page = rows[idx],
    s = meta(page),
    marker = prefs.kind === "marker",
    color = prefs[prefs.kind],
    width = prefs[prefs.kind + "Width"];
  const root = useRef(),
    latest = useRef();
  latest.current = { page, go, rows, idx, exit, popup, grid, strip };
  function update(patch) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {}
    return next;
  }
  function fill(v) {
    api.updateScene({
      appState: {
        currentItemStrokeColor: v[v.kind],
        currentItemStrokeWidth: v[v.kind + "Width"],
        currentItemOpacity: v.kind === "marker" ? 36 : 100,
        selectedElementIds: {},
        selectedGroupIds: {},
      },
      captureUpdate: "NEVER",
    });
    api.setActiveTool({ type: "freedraw" });
  }
  function draw(patch = {}) {
    changeMode("");
    fill(update(patch));
    setPopup("");
  }
  function useNative(type) {
    changeMode("");
    api.setActiveTool({ type });
    setPopup("");
  }
  function toggle(k) {
    setPopup(popup === k ? "" : k);
  }
  function pageBy(d) {
    const v = latest.current;
    if (v.rows[v.idx + d]) {
      v.go(v.rows[v.idx + d]);
      setPopup("");
    }
  }
  useLayoutEffect(() => {
    const b = document.body,
      st = api.getAppState();
    const {
      currentItemStrokeColor,
      currentItemStrokeWidth,
      currentItemOpacity,
    } = st;
    b.dataset.writing = "true";
    const refresh = () => {
      api.refresh();
      const v = latest.current;
      v.go(v.page);
    };
    const timer = setTimeout(refresh, 110);
    fill(prefs);
    let prev = "",
      z = 0;
    const sync = (_, a) => {
      if (prev !== a.activeTool.type) setActive((prev = a.activeTool.type));
      const val = Math.round(a.zoom.value * 100);
      if (val !== z) zoomTo((z = val));
    };
    const unsubscribe = api.onChange(sync);
    function down(e) {
      if (!root.current?.contains(e.target)) setPopup("");
    }
    function keypress(e) {
      if (
        latest.current.grid ||
        e.target.closest?.("input,textarea,select,[contenteditable=true]") ||
        document.querySelector("#root .Modal,#mer") ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey
      )
        return;
      if (e.key === "Escape") {
        if (latest.current.popup) setPopup("");
        else if (latest.current.strip) toggleStrip(false);
        else latest.current.exit();
      } else if (e.key === "PageDown" || e.key === "PageUp")
        pageBy(e.key === "PageDown" ? 1 : -1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    }
    window.addEventListener("keydown", keypress, true);
    window.addEventListener("pointerdown", down, true);
    return () => {
      clearTimeout(timer);
      unsubscribe();
      delete b.dataset.writing;
      window.removeEventListener("keydown", keypress, true);
      window.removeEventListener("pointerdown", down, true);
      api.updateScene({
        appState: {
          currentItemStrokeColor,
          currentItemStrokeWidth,
          currentItemOpacity,
        },
        captureUpdate: "NEVER",
      });
      api.setActiveTool({ type: "selection" });
      requestAnimationFrame(() => api.refresh());
    };
  }, [api]);
  useLayoutEffect(() => {
    document.body.dataset.dock = prefs.bottom ? "bottom" : "top";
    api.refresh();
    return () => {
      delete document.body.dataset.dock;
    };
  }, [prefs.bottom]);
  useEffect(() => {
    num(String(idx + 1));
  }, [idx]);
  useLayoutEffect(() => {
    const body = document.body;
    body.dataset.pages = String(strip);
    api.refresh();
    const tick = requestAnimationFrame(() => {
      api.refresh();
      const v = latest.current;
      if (innerWidth > 720) v.go(v.page);
    });
    return () => {
      cancelAnimationFrame(tick);
      delete body.dataset.pages;
    };
  }, [strip, api]);
  const native = (cmd) => {
    const button = document.querySelector(
      '#root [data-testid="button-' + cmd + '"]',
    );
    if (button) button.click();
    else
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "z",
          code: "KeyZ",
          ctrlKey: true,
          shiftKey: cmd === "redo",
          bubbles: true,
        }),
      );
  };
  const ink = active === "freedraw" && !mode;
  const star = () =>
    tx(
      api,
      new Map([
        [
          page.id,
          modify(page, {
            customData: { ...page.customData, nbPage: { ...s, star: !s.star } },
          }),
        ],
      ]),
    );
  const select = (k) => {
    if (ink && prefs.kind === k) toggle("pen");
    else draw({ kind: k });
  };
  const pick = (k) => {
    if (mode === k) toggle("tool");
    else {
      changeMode(k);
      api.setActiveTool({ type: "selection" });
      setPopup("");
    }
  };
  return (
    <div
      ref={root}
      className={"nb-write" + (side ? " reverse" : "")}
      data-bottom={prefs.bottom}
    >
      <div className="nw-bar">
        <div className="nw-group nw-return">
          <Button label="返回笔记" icon={ArrowLeft} onClick={exit} />
          <strong>{s.title}</strong>
        </div>
        <div className="nw-tools">
          <Button
            label="钢笔"
            on={ink && !marker}
            onClick={() => select("pen")}
          >
            <Nib color={prefs.pen} marker={false} />
          </Button>
          <Button
            label="荧光笔"
            on={ink && marker}
            onClick={() => select("marker")}
          >
            <Nib color={prefs.marker} marker={true} />
          </Button>
          <Button
            label="橡皮擦"
            icon={Eraser}
            on={mode === "stroke" || mode === "pixel"}
            onClick={() => pick(mode === "stroke" ? "stroke" : "pixel")}
          />
          <Button
            label="套索"
            icon={Lasso}
            on={mode === "lasso" || mode === "rect"}
            onClick={() => pick(mode === "rect" ? "rect" : "lasso")}
          />
          <Button
            label="选择对象"
            icon={MousePointer2}
            on={!mode && active === "selection"}
            onClick={() => useNative("selection")}
          />
          <Button
            label="移动纸张"
            icon={Hand}
            on={!mode && active === "hand"}
            onClick={() => useNative("hand")}
          />
        </div>
        <div className="nw-colors">
          {(marker ? markers : pencils).map((c, i) => (
            <Button
              key={c}
              label={(marker ? "荧光色" : "笔色") + (i + 1)}
              onClick={() => draw({ [prefs.kind]: c })}
              on={ink && color === c}
            >
              <i style={{ background: c }}>
                {color === c && (
                  <Check size={14} color={marker ? "#283338" : "white"} />
                )}
              </i>
            </Button>
          ))}
          <Button
            label="颜色与粗细"
            on={popup === "pen"}
            onClick={() => toggle("pen")}
          >
            <span
              className="nw-dot"
              style={{ width: width * 1 + 4, background: color }}
            />
            {width}
          </Button>
        </div>
        <div className="nw-group nw-actions">
          <Button
            label="撤销书写"
            icon={Undo2}
            onClick={() => native("undo")}
          />
          <Button
            label="重做书写"
            icon={Redo2}
            onClick={() => native("redo")}
          />
          <Button
            label="书写设置"
            icon={Settings2}
            on={!!popup && popup !== "page"}
            onClick={() => toggle("tool")}
          />
        </div>
      </div>
      <div className="nw-foot">
        <div className="nw-pager">
          <Button
            label="页面导航"
            icon={PanelLeft}
            on={strip}
            onClick={() => {
              toggleStrip(!strip);
              setPopup("");
            }}
          />
          <Button
            label="页面总览"
            icon={GalleryVerticalEnd}
            onClick={overview}
          />
          <Button
            label="上一页"
            disabled={!idx}
            icon={ChevronLeft}
            onClick={() => pageBy(-1)}
          />
          <Button label="跳转页码" onClick={() => toggle("page")}>
            {idx + 1} / {rows.length}
          </Button>
          <Button
            label="下一页"
            disabled={idx >= rows.length - 1}
            icon={ChevronRight}
            onClick={() => pageBy(1)}
          />
          <Button
            label="添加书签"
            icon={Bookmark}
            on={!!s.star}
            onClick={star}
          />
          <Button
            label="在后面插页"
            icon={Plus}
            disabled={busy}
            onClick={add}
          />
        </div>
        <div className="nw-scale">
          {convert ? (
            <Button label="转公式" onClick={convert}>
              转公式
            </Button>
          ) : (
            <>
              {" "}
              <span className="nw-info">{zoom}%</span>
              <Button
                label="整页显示"
                icon={Maximize}
                onClick={() => go(page)}
              />
              <Button
                label="宽度适配"
                icon={MoveHorizontal}
                onClick={() => go(page, "width")}
              />
            </>
          )}
        </div>
      </div>
      {strip && (
        <aside className="nw-pages" aria-label="笔记页列表">
          <header>
            <strong>页面 · {rows.length}</strong>
            <Button
              label="关闭页面导航"
              icon={X}
              onClick={() => toggleStrip(false)}
            />
          </header>
          <div className="nw-tabs">
            <Button
              label="全部页面"
              on={!stars}
              onClick={() => onlyStars(false)}
            >
              全部
            </Button>
            <Button label="只看书签" on={stars} onClick={() => onlyStars(true)}>
              书签
            </Button>
          </div>
          {stars && !rows.some((t) => meta(t).star) ? (
            <p>尚未添加书签</p>
          ) : (
            renderPages(stars, (t) => {
              go(t);
              if (innerWidth <= 720) toggleStrip(false);
            })
          )}
        </aside>
      )}
      {popup && (
        <div
          className={
            "nw-card " +
            (popup === "page" ? "nw-jump" : popup === "pen" ? "nw-pen" : "")
          }
        >
          {popup === "pen" ? (
            <>
              <div className="nw-row">
                <b>
                  {marker ? "荧光笔" : "钢笔"} · {width}
                </b>
                <input
                  aria-label="自定义笔色"
                  type="color"
                  value={color}
                  onChange={(e) => {
                    const v = update({ [prefs.kind]: e.target.value });
                    changeMode("");
                    fill(v);
                  }}
                />
              </div>
              <div className="nw-row">
                {(marker ? [5, 8, 10, 14, 18] : [1, 2, 3, 4, 6]).map((n) => (
                  <Button
                    key={n}
                    label={"笔宽 " + n}
                    on={width === n}
                    onClick={() => draw({ [prefs.kind + "Width"]: n })}
                  >
                    <i
                      style={{ background: color, width: n + 3, height: n + 3 }}
                    />
                    {n}
                  </Button>
                ))}
              </div>
            </>
          ) : popup === "page" ? (
            <>
              <form
                className="nw-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (rows[+number - 1]) {
                    go(rows[+number - 1]);
                    setPopup("");
                  }
                }}
              >
                <input
                  aria-label="页码"
                  type="number"
                  min={1}
                  max={rows.length}
                  value={number}
                  onChange={(e) => num(e.target.value)}
                  required
                />
                <button>前往</button>
              </form>
              {rows.map(
                (p, i) =>
                  meta(p).star && (
                    <button
                      key={p.id}
                      onClick={() => {
                        go(p);
                        setPopup("");
                      }}
                    >
                      书签 · 第 {i + 1} 页 {meta(p).name}
                    </button>
                  ),
              )}
            </>
          ) : (
            <>
              <div className="nw-row">
                {Object.entries({
                  stroke: "整笔擦",
                  pixel: "局部擦",
                  lasso: "自由套索",
                  rect: "矩形套索",
                }).map(([k, t]) => (
                  <Button
                    key={k}
                    label={t}
                    on={mode === k}
                    onClick={() => pick(k)}
                  >
                    {t}
                  </Button>
                ))}
              </div>
              <label>
                橡皮直径 {tool.size}
                <input
                  aria-label="橡皮直径"
                  type="range"
                  min="4"
                  max="90"
                  value={tool.size}
                  onChange={(e) => opt({ size: +e.target.value })}
                />
              </label>
              {Object.entries({
                back: "擦除后自动回笔",
                penOnly: "仅用触控笔书写",
                contain: "套索仅选完全包含的对象",
              }).map(([k, t]) => (
                <label key={k}>
                  {t}
                  <input
                    type="checkbox"
                    checked={tool[k]}
                    onChange={(e) => opt({ [k]: e.target.checked })}
                  />
                </label>
              ))}
              <label>
                教师批注层
                <input
                  type="checkbox"
                  checked={layer === "teacher"}
                  onChange={(e) =>
                    setLayer(e.target.checked ? "teacher" : "student")
                  }
                />
              </label>
              <label>
                工具栏置底
                <input
                  type="checkbox"
                  checked={prefs.bottom}
                  onChange={(e) => update({ bottom: e.target.checked })}
                />
              </label>
            </>
          )}
        </div>
      )}
    </div>
  );
}
