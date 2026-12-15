import { DragSnap, paintGuides } from "../layout/snap";
import { prefs as layoutPrefs, blockId } from "../layout/engine";
import Objects from "../sdk/Objects";
import Switch from "../studio/Switch";
import React, { useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { get } from "idb-keyval";
import {
  BookOpen,
  PanelLeft,
  Undo2,
  Redo2,
  Plus,
  ChevronRight,
  ChevronLeft,
  Highlighter,
  PenLine,
  Eraser,
  Hand,
  Lasso,
  ScanLine,
  Settings2,
  FileUp,
  FileDown,
  Copy,
  Trash2,
  Bookmark,
  ArrowUp,
  ArrowDown,
  Check,
  X,
  SquareFunction,
  Maximize,
  MoveHorizontal,
} from "lucide-react";
import {
  W,
  H,
  outline,
  pathOf,
  sheet,
  book,
  load,
  shelf,
  save,
  stroke,
  background,
  fromPdf,
  exportPdf,
} from "./pages";
import { uid, papers, modify } from "../notebook/model";
import { applyTool } from "../notebook/ink";
import { createImageElement } from "../src/core/elementFactory";
import { formula } from "./formula";
import { Mer } from "../Mer";
import "katex/dist/katex.min.css";
import "./paper.css";
const colors = ["#192534", "#205fc9", "#cb3547", "#178663", "#854ec0"];
const marker = ["#ffda21", "#8ceb46", "#ff859c", "#53caff", "#bba2fa"];
function Btn({ name, icon: Icon, on, children, ...props }) {
  return (
    <button title={name} aria-label={name} aria-pressed={on} {...props}>
      {Icon && <Icon size={21} strokeWidth={1.8} />}
      {children}
    </button>
  );
}
const Bounds = (items) => {
  if (!items.length) return null;
  const x = Math.min(...items.map((e) => e.x)),
    y = Math.min(...items.map((e) => e.y));
  return {
    x,
    y,
    width: Math.max(...items.map((e) => e.x + e.width)) - x,
    height: Math.max(...items.map((e) => e.y + e.height)) - y,
  };
};
const Mark = React.memo(function Mark({ e }) {
  return e.type === "freedraw" ? (
    <path
      fill={e.strokeColor}
      opacity={e.opacity / 100}
      d={pathOf(e)}
      transform={"translate(" + e.x + " " + e.y + ")"}
    />
  ) : (
    <image
      x={e.x}
      y={e.y}
      width={e.width}
      height={e.height}
      href={e.url}
      opacity={e.opacity / 100}
      preserveAspectRatio="none"
    />
  );
});
function Page({ page, small = false, children }) {
  const [bg, B] = useState(""),
    ref = useRef(),
    [show, S] = useState(!small);
  useEffect(() => {
    if (!small) return;
    const o = new IntersectionObserver(([x]) => S(x.isIntersecting));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    let live = true;
    if (show)
      background(page, small ? 0.22 : 1.8)
        .then((url) => {
          if (live) B(url);
        })
        .catch(() => {
          if (live) B("error");
        });
    return () => {
      live = false;
    };
  }, [page.id, page.paper, show]);
  return (
    <svg
      ref={ref}
      className="sheet"
      viewBox={"0 0 " + W + " " + H}
      width="100%"
      height="100%"
    >
      {show && (
        <>
          {bg && bg !== "error" ? (
            <image width={W} height={H} href={bg} />
          ) : (
            <text x={W / 2} y={H / 2} textAnchor="middle" fill="#657289">
              {bg === "error" ? "无法读取背景原件" : "页面加载中…"}
            </text>
          )}
          {page.items.map((e) => (
            <Mark e={e} key={e.id} />
          ))}
          {children}
        </>
      )}
    </svg>
  );
}
function App() {
  const [doc, D] = useState(null),
    [error, E] = useState(""),
    [status, S] = useState(""),
    [modal, M] = useState(""),
    [list, L] = useState([]),
    [ids, I] = useState([]),
    [tool, T] = useState("pen"),
    [rail, R] = useState(innerWidth >= 1000),
    [options, O] = useState(false),
    [fit, F] = useState("page"),
    [scale, Z] = useState(1),
    [busy, B] = useState(false),
    [penOnly, P] = useState(false),
    [prefs, K] = useState({
      pen: colors[0],
      marker: marker[0],
      penWidth: 2,
      markerWidth: 9,
    }),
    [mer, A] = useState("");
  const area = useRef(),
    surface = useRef(),
    live = useRef(),
    gesture = useRef(),
    history = useRef({ undo: [], redo: [] }),
    files = useRef({}),
    input = useRef(),
    last = useRef(),
    saved = useRef(null);
  const [noSnap, pauseSnap] = useState(false);
  const page = doc?.pages.find((p) => p.id === doc.active),
    idx = doc?.pages.indexOf(page),
    sel = page?.items.filter((e) => ids.includes(e.id)) || [],
    bounds = Bounds(sel);
  useEffect(() => {
    const narrow = matchMedia("(max-width:760px)");
    const adjust = () => {
      if (narrow.matches) {
        R(false);
        O(false);
      }
    };
    narrow.addEventListener("change", adjust);
    return () => narrow.removeEventListener("change", adjust);
  }, []);
  const kind = tool === "marker" ? "marker" : "pen";
  function persist(next, previous) {
    D(next);
    last.current = next;
    S("正在保存");
    save(next, previous === saved.current ? previous : null)
      .then(() => {
        saved.current = next;
        if (last.current === next) S("已保存至本机");
      })
      .catch(() => {
        E("本机存储不足，尚未保存。请导出 PDF。");
        S("保存失败");
      });
  }
  function reset(next) {
    if (innerWidth < 760) R(false);
    history.current = { undo: [], redo: [] };
    I([]);
    M("");
    O(false);
    files.current = {};
    persist(next);
  }
  useEffect(() => {
    (async () => {
      const id = await get("recent");
      reset(id ? await load(id) : book());
    })().catch((e) => E("打开笔记失败：" + e.message));
  }, []);
  useEffect(() => {
    if (!area.current) return;
    const el = area.current,
      refresh = () =>
        Z(
          Math.max(
            0.1,
            Math.min(
              (el.clientWidth - 28) / W,
              fit === "page" ? (el.clientHeight - 28) / H : 10,
            ),
          ),
        );
    const o = new ResizeObserver(refresh);
    o.observe(el);
    refresh();
    return () => o.disconnect();
  }, [!!doc, fit]);
  useEffect(() => {
    if (area.current) area.current.scrollTop = 0;
    document
      .querySelector(".pages .current")
      ?.scrollIntoView({ block: "nearest" });
  }, [doc?.active, rail]);
  function commit(next, selected = []) {
    const h = history.current;
    h.undo.push(doc);
    if (h.undo.length > 80) h.undo.shift();
    h.redo = [];
    I(selected);
    persist(next, doc);
  }
  function change(patch, selected = []) {
    commit(
      {
        ...doc,
        pages: doc.pages.map((p) => (p === page ? { ...p, ...patch } : p)),
      },
      selected,
    );
  }
  function undo(redo = false) {
    const h = history.current,
      stack = redo ? h.redo : h.undo;
    if (!stack.length) return;
    (redo ? h.undo : h.redo).push(doc);
    I([]);
    persist(stack.pop(), doc);
  }
  function go(p) {
    if (!p) return;
    I([]);
    O(false);
    if (innerWidth < 760) R(false);
    persist({ ...doc, active: p.id }, doc);
  }
  function add(copy = false) {
    const a = doc.pages.slice(),
      nextId = uid(),
      groups = new Map(),
      remap = (g) => {
        if (!groups.has(g)) groups.set(g, uid());
        return groups.get(g);
      };
    const p = copy
      ? {
          ...page,
          id: nextId,
          star: false,
          items: page.items.map((e) => ({
            ...e,
            id: uid(),
            groupIds: (e.groupIds || []).map(remap),
            customData: e.customData
              ? {
                  ...e.customData,
                  ...(e.customData.layoutGroup
                    ? { layoutGroup: remap(e.customData.layoutGroup) }
                    : {}),
                  ...(e.customData.videoFrame
                    ? {
                        videoFrame: {
                          ...e.customData.videoFrame,
                          pageId: nextId,
                        },
                      }
                    : {}),
                }
              : e.customData,
          })),
        }
      : sheet(page.paper);
    a.splice(idx + 1, 0, p);
    commit({ ...doc, pages: a, active: p.id });
    if (innerWidth < 760) R(false);
  }
  function move(dir) {
    const a = doc.pages.slice();
    a.splice(idx, 1);
    a.splice(idx + dir, 0, page);
    commit({ ...doc, pages: a });
  }
  function remove() {
    if (!confirm("删除当前页？可以撤销。")) return;
    const pages = doc.pages.filter((p) => p !== page);
    commit({
      ...doc,
      pages,
      active: pages[Math.min(idx, pages.length - 1)].id,
    });
  }
  function select(t) {
    I([]);
    T(t);
    O(false);
    if (innerWidth < 760) R(false);
  }
  const apiRef = useRef({}),
    listeners = useRef(new Set());
  apiRef.current = { page, ids, change };
  const api = useMemo(
    () => ({
      outline,
      getSceneElements: () => apiRef.current.page?.items || [],
      getSceneElementsIncludingDeleted: () => apiRef.current.page?.items || [],
      getAppState: () => ({
        selectedElementIds: Object.fromEntries(
          apiRef.current.ids.map((i) => [i, true]),
        ),
        viewModeEnabled: false,
      }),
      getFiles: () =>
        Object.fromEntries(
          (apiRef.current.page?.items || [])
            .filter((e) => e.fileId)
            .map((e) => [e.fileId, { dataURL: e.url }]),
        ),
      addFiles: (rows) => {
        for (const f of rows) files.current[f.id] = f.dataURL;
      },
      onChange: (fn) => {
        listeners.current.add(fn);
        return () => listeners.current.delete(fn);
      },
      updateScene: ({ elements, appState }) => {
        const cur = apiRef.current.page?.items || [];
        const chosen = Object.keys(appState?.selectedElementIds || {}).filter(
          (k) => appState.selectedElementIds[k],
        );
        if (elements) {
          const items = elements
            .filter((e) => !e.isDeleted)
            .map((e) =>
              (e.fileId && !e.url) || files.current[e.fileId]
                ? { ...e, url: files.current[e.fileId] || e.url }
                : e,
            );
          apiRef.current.change({ items }, chosen);
          files.current = {};
        } else {
          const chosenIds = new Set(chosen),
            keys = new Set(
              cur.filter((e) => chosenIds.has(e.id)).map(blockId),
            );
          I(cur.filter((e) => keys.has(blockId(e))).map((e) => e.id));
        }
      },
    }),
    [],
  );
  useEffect(() => {
    for (const fn of listeners.current) {
      try {
        fn();
      } catch {}
    }
  }, [page, ids]);
  function put(tex, svg, w, h, old = null) {
    const k = Math.min(1, (W - 48) / w, (H - 48) / h);
    const { element, fileEntry } = createImageElement({
      svg,
      width: w * k,
      height: h * k,
      x: old?.x ?? (W - w * k) / 2,
      y: old?.y ?? (H - h * k) / 2,
      metadata: { excalimath_latex: tex, excalimath_type: "equation" },
    });
    const e = { ...element, url: fileEntry.dataURL };
    e.x = Math.min(e.x, W - e.width);
    e.y = Math.min(e.y, H - e.height);
    change(
      {
        items: old
          ? page.items.map((i) => (i === old ? e : i))
          : [...page.items, e],
      },
      [e.id],
    );
    T("rect");
  }
  function edit(e) {
    const tex = prompt("编辑 LaTeX", e?.customData?.excalimath_latex || "");
    if (!tex) return;
    try {
      const r = formula(tex);
      put(tex, r.svg, r.width, r.height, e);
    } catch (err) {
      E(err.message);
    }
  }
  function point(e) {
    const rect = surface.current.getBoundingClientRect();
    return [
      Math.max(0, Math.min(W, ((e.clientX - rect.left) * W) / rect.width)),
      Math.max(0, Math.min(H, ((e.clientY - rect.top) * H) / rect.height)),
      e.pressure || 0.5,
    ];
  }
  function start(e) {
    if (
      gesture.current ||
      tool === "hand" ||
      e.button !== 0 ||
      (penOnly && e.pointerType === "touch")
    )
      return;
    const [x, y, f] = point(e);
    if (["lasso", "rect"].includes(tool)) {
      const hit = page.items.findLast(
        (i) =>
          (i.customData?.mathObject || i.customData?.videoFrame) &&
          x >= i.x &&
          y >= i.y &&
          x <= i.x + i.width &&
          y <= i.y + i.height,
      );
      if (hit && !ids.includes(hit.id)) {
        I(
          page.items
            .filter((e) => blockId(e) === blockId(hit))
            .map((e) => e.id),
        );
        return;
      }
    }
    const moving =
      !sel.some((e) => e.locked) &&
      bounds &&
      x >= bounds.x - 6 &&
      x <= bounds.x + bounds.width + 6 &&
      y >= bounds.y - 6 &&
      y <= bounds.y + bounds.height + 6;
    surface.current.setPointerCapture(e.pointerId);
    if (!moving) I([]);
    gesture.current = {
      id: e.pointerId,
      pts: [[x, y, f]],
      snap:
        moving && !noSnap ? new DragSnap(page.items, ids, layoutPrefs()) : null,
      bypass: e.altKey,
      mode: moving ? "move" : tool,
      sim: e.pointerType !== "pen",
      delta: [0, 0],
    };
    preview();
  }
  function preview() {
    const g = gesture.current;
    if (!g) return;
    const pts = g.pts,
      [x, y] = pts[0],
      [u, v] = pts.at(-1);
    const c = live.current,
      ctx = c.getContext("2d");
    ctx.setTransform(c.width / W, 0, 0, c.height / H, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (["pen", "marker"].includes(g.mode)) {
      ctx.lineWidth = prefs[kind + "Width"] * 2;
      ctx.strokeStyle = prefs[kind];
      ctx.globalAlpha = kind === "marker" ? 0.36 : 1;
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (const [a, b] of pts) ctx.lineTo(a, b);
      ctx.lineTo(u + 0.05, v + 0.05);
      ctx.stroke();
      ctx.globalAlpha = 1;
      return;
    }
    ctx.strokeStyle = "#2065ce";
    ctx.lineWidth = 1.4 / scale;
    ctx.setLineDash([5 / scale, 3 / scale]);
    if (g.mode === "move") {
      const dx = Math.max(
          -bounds.x,
          Math.min(W - bounds.width - bounds.x, u - x),
        ),
        dy = Math.max(-bounds.y, Math.min(H - bounds.height - bounds.y, v - y));
      const result = g.snap?.move(
        bounds,
        dx,
        dy,
        scale,
        g.bypass || g.pts.length === 1,
      );
      g.delta = result?.delta || [dx, dy];
      ctx.strokeRect(
        bounds.x + g.delta[0],
        bounds.y + g.delta[1],
        bounds.width,
        bounds.height,
      );
      if (result) paintGuides(ctx, scale, result, bounds);
    } else if (g.mode === "rect") ctx.strokeRect(x, y, u - x, v - y);
    else if (g.mode === "lasso") {
      ctx.beginPath();
      for (const [a, b] of pts) ctx.lineTo(a, b);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(u, v, 12 / scale, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffffb0";
      ctx.fill();
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  function drag(e) {
    const g = gesture.current;
    if (g?.id !== e.pointerId) return;
    g.bypass = e.altKey;
    const samples = e.nativeEvent.getCoalescedEvents?.();
    for (const pt of samples?.length ? samples : [e]) {
      const a = point(pt),
        b = g.pts.at(-1);
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.45) g.pts.push(a);
    }
    if (!g.frame)
      g.frame = requestAnimationFrame(() => {
        g.frame = 0;
        preview();
      });
  }
  function end(e) {
    const g = gesture.current;
    if (g?.id !== e.pointerId) return;
    drag(e);
    cancelAnimationFrame(g.frame);
    preview();
    gesture.current = null;
    live.current.width = live.current.width;
    if (e.type === "pointercancel") return;
    const pts = g.pts;
    try {
      if (["pen", "marker"].includes(g.mode)) {
        const item = stroke(pts, {
          strokeWidth: prefs[kind + "Width"],
          strokeColor: prefs[kind],
          opacity: kind === "marker" ? 36 : 100,
          simulatePressure: g.sim,
        });
        change({ items: [...page.items, item] });
      } else if (g.mode === "move") {
        const [dx, dy] = g.delta;
        if (dx || dy)
          change(
            {
              items: page.items.map((e) =>
                ids.includes(e.id)
                  ? modify(e, { x: e.x + dx, y: e.y + dy })
                  : e,
              ),
            },
            ids,
          );
      } else {
        const range = pts.map(([x, y]) => [x, y]);
        let mode = g.mode;
        if ((mode === "lasso" || mode === "rect") && pts.length < 3) {
          const [x, y] = pts[0];
          range.splice(0, range.length, [x - 4, y - 4], [x + 4, y + 4]);
          mode = "rect";
        }
        applyTool(api, range, {
          mode,
          radius: 12 / scale,
          filter: ["pixel", "stroke"].includes(mode) ? "ink" : "all",
          layer: "all",
          contain: false,
        });
      }
    } catch (err) {
      E("操作未完成：" + err.message);
    }
  }
  function recognize() {
    A(sel.length ? "quick" : "pad");
  }
  useEffect(() => {
    function key(e) {
      if (
        !doc ||
        mer ||
        modal ||
        busy ||
        gesture.current ||
        e.target.matches("input,textarea,select")
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
        e.preventDefault();
        undo(e.shiftKey);
      }
      if (e.ctrlKey && e.shiftKey && e.code === "KeyM") {
        e.preventDefault();
        recognize();
      }
      if (e.key === "PageDown" || e.key === "PageUp") {
        e.preventDefault();
        go(doc.pages[idx + (e.key === "PageDown" ? 1 : -1)]);
      }
      if (e.key === "Escape") {
        if (innerWidth < 760) R(false);
        I([]);
        O(false);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  async function run(fn) {
    if (busy) return;
    B(true);
    E("");
    try {
      await fn();
    } catch (err) {
      E(err.message || "操作失败");
    } finally {
      B(false);
      S("");
    }
  }
  if (!page) return <p>{error || "正在打开笔记…"}</p>;
  const tools = [
    ["pen", "钢笔", PenLine],
    ["marker", "荧光笔", Highlighter],
    ["stroke", "整笔擦", Eraser],
    ["pixel", "局部擦", Eraser],
    ["lasso", "自由套索", Lasso],
    ["rect", "框选", Maximize],
    ["hand", "滚动", Hand],
  ];
  return (
    <>
      <header className="top">
        <div className="group">
          <Switch
            paper
            busy={busy || status === "正在保存" || status === "保存失败"}
          />
          <Objects
            api={api}
            surface={surface}
            select={select}
            pages={doc.pages}
            notebook={{
              book: doc,
              page,
              go,
              commit,
              sheet,
              collapse: () => R(false),
            }}
            transfer={(item, to) => {
              if (to === page.id) return;
              const targetPage = doc.pages.find((p) => p.id === to);
              if (!targetPage) return;
              const grp = item.customData?.layoutGroup;
              const siblings = grp
                ? page.items.filter((e) => e.customData?.layoutGroup === grp)
                : [item];
              const moveAll = siblings.every((e) => !e.locked);
              const moving = moveAll ? siblings : [item];
              const movingIds = new Set(moving.map((e) => e.id));
              const existingIds = new Set(targetPage.items.map((e) => e.id));
              const movedItems = moving.map((e) => ({
                ...(existingIds.has(e.id) ? { ...e, id: uid() } : e),
                ...(e.customData
                  ? {
                      customData: {
                        ...e.customData,
                        ...(!moveAll && e.customData.layoutGroup
                          ? { layoutGroup: null }
                          : {}),
                        ...(e.customData.videoFrame
                          ? {
                              videoFrame: {
                                ...e.customData.videoFrame,
                                pageId: to,
                              },
                            }
                          : {}),
                      },
                    }
                  : {}),
              }));
              commit(
                {
                  ...doc,
                  active: to,
                  pages: doc.pages.map((p) =>
                    p === page
                      ? {
                          ...p,
                          items: p.items.filter((e) => !movingIds.has(e.id)),
                        }
                      : p.id === to
                        ? { ...p, items: [...p.items, ...movedItems] }
                        : p,
                  ),
                },
                movedItems.map((e) => e.id),
              );
            }}
          />
          <Btn
            name="笔记书架"
            icon={BookOpen}
            onClick={() =>
              run(async () => {
                L(await shelf());
                M("shelf");
              })
            }
          />
          <Btn
            name="页面导航"
            icon={PanelLeft}
            on={rail}
            onClick={() => R(!rail)}
          />
          <button
            className="name"
            onClick={() => {
              const t = prompt("笔记名称", doc.title)?.trim();
              if (t) commit({ ...doc, title: t.slice(0, 60) });
            }}
          >
            {doc.title}
          </button>
        </div>
        <div className="group pens">
          {tools.map(([k, name, icon]) => (
            <Btn
              name={name}
              key={k}
              icon={icon}
              on={tool === k}
              onClick={() => select(k)}
            >
              {["stroke", "pixel"].includes(k) && (
                <small>{k === "stroke" ? "整" : "局"}</small>
              )}
            </Btn>
          ))}
        </div>
        <div className="group palette">
          {(kind === "pen" ? colors : marker).map((c, i) => (
            <Btn
              key={c}
              name={"颜色" + (i + 1)}
              onClick={() => {
                K({ ...prefs, [kind]: c });
                select(kind);
              }}
            >
              <i style={{ background: c }}>
                {c === prefs[kind] && (
                  <Check
                    size={14}
                    color={kind === "marker" ? "#192534" : "white"}
                  />
                )}
              </i>
            </Btn>
          ))}
          <Btn
            name="书写设置"
            icon={Settings2}
            on={options}
            onClick={() => O(!options)}
          />
        </div>
        <div className="group">
          <Btn
            name="撤销"
            icon={Undo2}
            disabled={!history.current.undo.length}
            onClick={() => undo()}
          />
          <Btn
            name="重做"
            icon={Redo2}
            disabled={!history.current.redo.length}
            onClick={() => undo(true)}
          />
          <Btn
            name="导入 PDF"
            icon={FileUp}
            onClick={() => input.current.click()}
          />
          <Btn
            name="导出 PDF"
            icon={FileDown}
            onClick={() => run(() => exportPdf(doc, S))}
          />
        </div>
        <input
          hidden
          ref={input}
          type="file"
          accept="application/pdf"
          onChange={(e) => {
            const f = e.target.files[0];
            if (f)
              run(async () => {
                S("正在导入…");
                reset(await fromPdf(f));
              });
            e.target.value = "";
          }}
        />
      </header>
      {options && (
        <section className="settings">
          <label>
            钢笔粗细 {prefs.penWidth}
            <input
              type="range"
              min="1"
              max="6"
              value={prefs.penWidth}
              onChange={(e) => K({ ...prefs, penWidth: +e.target.value })}
            />
          </label>
          <label>
            荧光笔粗细 {prefs.markerWidth}
            <input
              type="range"
              min="4"
              max="18"
              value={prefs.markerWidth}
              onChange={(e) => K({ ...prefs, markerWidth: +e.target.value })}
            />
          </label>
          <label>
            仅用触控笔书写
            <input
              type="checkbox"
              checked={penOnly}
              onChange={(e) => P(e.target.checked)}
            />
          </label>
          {!page.source && (
            <label>
              本页纸张
              <select
                aria-label="本页纸张"
                value={page.paper}
                onChange={(e) => change({ paper: e.target.value })}
              >
                {papers.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
          )}
          <button onClick={() => O(false)}>完成</button>
        </section>
      )}
      <div className="workspace">
        {rail && (
          <aside>
            <div className="row">
              <strong>页面 · {doc.pages.length}</strong>
              <Btn name="关闭导航" icon={X} onClick={() => R(false)} />
            </div>
            <div className="pages">
              {doc.pages.map((p, i) => (
                <button
                  key={p.id}
                  className={page === p ? "current" : ""}
                  onClick={() => go(p)}
                >
                  <Page page={p} small />
                  <span>
                    {p.star ? "★ " : ""}第 {i + 1} 页
                    <small>{p.source ? "PDF" : p.paper} · A4</small>
                  </span>
                </button>
              ))}
            </div>
            <div className="row">
              <Btn
                name="上移"
                icon={ArrowUp}
                disabled={!idx}
                onClick={() => move(-1)}
              />
              <Btn
                name="下移"
                icon={ArrowDown}
                disabled={idx === doc.pages.length - 1}
                onClick={() => move(1)}
              />
              <Btn name="复制页" icon={Copy} onClick={() => add(true)} />
              <Btn
                name="删除页"
                icon={Trash2}
                disabled={doc.pages.length === 1}
                onClick={remove}
              />
            </div>
          </aside>
        )}
        <div className="stage" ref={area} onPointerDown={() => O(false)}>
          <div
            className="page"
            ref={surface}
            style={{
              width: W * scale,
              height: H * scale,
              touchAction: penOnly || tool === "hand" ? "auto" : "pinch-zoom",
            }}
            onPointerDown={start}
            onPointerMove={drag}
            onPointerUp={end}
            onPointerCancel={end}
          >
            <Page page={page} key={page.id}>
              {bounds && (
                <rect
                  x={bounds.x - 4}
                  y={bounds.y - 4}
                  width={bounds.width + 8}
                  height={bounds.height + 8}
                  fill="#2065ce0c"
                  stroke="#2065ce"
                  strokeWidth={1.5 / scale}
                  strokeDasharray="5 4"
                />
              )}
            </Page>
            <canvas ref={live} width={1250} height={1768} />
          </div>
        </div>
      </div>
      <footer>
        <span className="save">A4　{status}</span>
        <div className="group">
          <Btn
            name="上一页"
            icon={ChevronLeft}
            disabled={!idx}
            onClick={() => go(doc.pages[idx - 1])}
          />
          <button onClick={() => R(!rail)}>
            {idx + 1} / {doc.pages.length}
          </button>
          <Btn
            name="下一页"
            icon={ChevronRight}
            disabled={idx === doc.pages.length - 1}
            onClick={() => go(doc.pages[idx + 1])}
          />
          <Btn
            name="书签"
            icon={Bookmark}
            on={!!page.star}
            onClick={() => change({ star: !page.star })}
          />
          <Btn name="插页" icon={Plus} onClick={() => add()} />
          <Btn
            name="适宽"
            icon={MoveHorizontal}
            on={fit === "width"}
            onClick={() => F(fit === "page" ? "width" : "page")}
          />
        </div>
        <div className="group">
          {sel.length > 0 && (
            <button aria-pressed={noSnap} onClick={() => pauseSnap(!noSnap)}>
              {noSnap ? "恢复吸附" : "暂停吸附"}
            </button>
          )}
          {sel.length > 0 && !sel.some((e) => e.locked) && (
            <Btn
              name="删除选区"
              icon={Trash2}
              onClick={() =>
                change({ items: page.items.filter((e) => !ids.includes(e.id)) })
              }
            />
          )}
          {sel.length === 1 && sel[0].customData?.excalimath_latex ? (
            <Btn
              name="编辑公式"
              icon={SquareFunction}
              onClick={() => edit(sel[0])}
            >
              编辑公式
            </Btn>
          ) : (
            <Btn
              name={sel.length ? "转公式" : "手写识别"}
              onClick={recognize}
              icon={ScanLine}
            >
              {sel.length ? "转公式" : "手写识别"}
            </Btn>
          )}
        </div>
        <span className="size">210 × 297 mm</span>
      </footer>
      {mer && (
        <Mer
          api={api}
          initial={mer}
          standalone
          renderFormula={formula}
          onClose={() => A("")}
          onInsert={put}
        />
      )}
      {modal && (
        <div className="veil">
          <section className="shelf">
            <div className="row">
              <h2>我的 A4 笔记</h2>
              <Btn name="关闭" icon={X} onClick={() => M("")} />
            </div>
            <button
              className="new"
              onClick={() => {
                const name = prompt("笔记名称", "笔记 " + (list.length + 1));
                if (name?.trim()) reset(book(name.trim()));
              }}
            >
              ＋ 新建笔记
            </button>
            {list.map((b) => (
              <button
                key={b.id}
                onClick={() => run(async () => reset(await load(b.id)))}
              >
                {b.title}
                <small>{b.count} 页</small>
              </button>
            ))}
          </section>
        </div>
      )}
      {busy && (
        <div className="veil">
          <section>{status || "正在处理…"}</section>
        </div>
      )}
      {error && (
        <button role="alert" onClick={() => E("")}>
          {error}　×
        </button>
      )}
    </>
  );
}
createRoot(document.getElementById("app")).render(<App />);
