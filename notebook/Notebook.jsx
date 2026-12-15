import React, { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { get, set } from "idb-keyval";
import {
  mm,
  formats,
  papers,
  makePage,
  arrange,
  modify,
  tx,
  members,
  meta,
  pages,
  uid,
  focusPage,
  range,
  clones,
  selected,
} from "./model";
import { bindInk, ink, recolor } from "./ink";
import "./notes.css";
import Write from "./Write";
import { Desk } from "./Desk";
import Shelf, { remember, resume } from "./Shelf";
const pdf = () => import("./pdf");
const tick = () =>
  new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const defaults = {
  format: "A4",
  paper: "空白",
  margin: 12,
  rotation: 0,
  landscape: false,
  w: 210,
  h: 297,
};
const tools = {
  stroke: "整笔擦",
  pixel: "局部擦",
  lasso: "自由套索",
  rect: "矩形套索",
};
const choice = (title, value, list, cb) => (
  <select aria-label={title} value={value} onChange={(e) => cb(e.target.value)}>
    {(Array.isArray(list) ? list.map((t) => [t, t]) : Object.entries(list)).map(
      ([k, v]) => (
        <option value={k} key={k}>
          {v}
        </option>
      ),
    )}
  </select>
);
const thumbCache = new Map();
let queue = Promise.resolve();
function Thumb({ api, p }) {
  const signature = members(api, p)
    .map((e) => e.id + e.version)
    .join();
  const [url, U] = useState("");
  useEffect(() => {
    let gone = false;
    const key = p.id + "-" + p.version + "-" + signature;
    if (thumbCache.has(key)) {
      U(thumbCache.get(key));
      return;
    }
    const t = setTimeout(() => {
      queue = queue.then(async () => {
        try {
          if (gone) return;
          const { idle, canvasFor, raster } = await pdf();
          await idle();
          if (gone) return;
          const scale = Math.min(180 / p.width, 190 / p.height);
          const c =
            meta(p).pdf && !meta(p).rendered
              ? await raster(p, scale)
              : await canvasFor(api, p, [p, ...members(api, p)], scale);
          const uri = c.toDataURL("image/jpeg", 0.8);
          if (thumbCache.size >= 72)
            thumbCache.delete(thumbCache.keys().next().value);
          thumbCache.set(key, uri);
          if (!gone) U(uri);
          c.width = 1;
        } catch {}
      });
    }, 180);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [p.id, p.version, api, signature]);
  return url ? <img alt="" src={url} /> : <span>纸</span>;
}
function Navigator({
  api,
  rows,
  current,
  marked,
  mark,
  go,
  move,
  grid,
  rename,
  strip = false,
}) {
  const [top, T] = useState(0),
    [size, S] = useState([300, 460]),
    ref = useRef(),
    drag = useRef();
  const cols = grid ? Math.max(1, Math.floor(size[0] / 195)) : 1,
    h = grid ? 198 : strip ? 126 : 92;
  const start = Math.max(0, Math.floor(top / h) - 1) * cols,
    end = (Math.ceil((top + size[1]) / h) + 1) * cols;
  useEffect(() => {
    const obs = new ResizeObserver(() =>
      S([ref.current.clientWidth, ref.current.clientHeight]),
    );
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, []);
  useEffect(() => {
    const i = rows.findIndex((p) => p.id === current),
      el = ref.current,
      y = Math.floor(i / cols) * h;
    if (y < el.scrollTop || y + h > el.scrollTop + el.clientHeight)
      el.scrollTop = Math.max(0, y - h);
  }, [current, cols, rows.length]);
  return (
    <div
      ref={ref}
      className="nb-list"
      onScroll={(e) => T(e.currentTarget.scrollTop)}
    >
      <div
        style={{
          height: Math.ceil(rows.length / cols) * h,
          position: "relative",
        }}
      >
        {rows.slice(start, end).map((p, k) => {
          const i = start + k,
            s = meta(p);
          return (
            <div
              className={
                "nb-row " +
                (current === p.id ? "current " : "") +
                (grid ? "grid" : "")
              }
              key={p.id}
              style={{
                position: "absolute",
                top: Math.floor(i / cols) * h,
                left: ((i % cols) * 100) / cols + "%",
                width: 100 / cols + "%",
                height: h - 5,
              }}
              draggable={!strip}
              onDragStart={(e) => {
                drag.current = p.id;
                e.dataTransfer.setData("text/plain", p.id);
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                if (drag.current) {
                  e.preventDefault();
                  move(drag.current, i);
                  drag.current = null;
                }
              }}
              onDragEnd={() => (drag.current = null)}
            >
              {!strip && (
                <input
                  type="checkbox"
                  aria-label={"选择第" + (i + 1) + "页"}
                  checked={marked.includes(p.id)}
                  onChange={() =>
                    mark(
                      marked.includes(p.id)
                        ? marked.filter((id) => id !== p.id)
                        : [...marked, p.id],
                    )
                  }
                />
              )}
              <button
                className="page-hit"
                onClick={() => go(p)}
                onDoubleClick={() => rename(p)}
              >
                <Thumb p={p} api={api} />
                <span>
                  {s.star ? "★ " : ""}
                  {strip
                    ? "第 " + (s.order + 1) + " 页"
                    : i + 1 + " · " + (s.name || s.format)}
                  <small>
                    {strip
                      ? s.name || s.format
                      : Math.round(p.width / mm) +
                        " × " +
                        Math.round(p.height / mm) +
                        " mm"}
                  </small>
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
function box(api, p) {
  const s = api.getAppState(),
    z = s.zoom.value;
  return {
    left: s.offsetLeft + (p.x + s.scrollX) * z,
    top: s.offsetTop + (p.y + s.scrollY) * z,
    width: p.width * z,
    height: p.height * z,
  };
}
function Text({ api, p }) {
  const root = useRef();
  useEffect(() => {
    const el = root.current;
    pdf()
      .then((m) => m.textLayer(p, el, api.getAppState().zoom.value))
      .catch(() => {});
    return () => el.replaceChildren();
  }, [p.id, p.version, api.getAppState().zoom.value]);
  return <div ref={root} className="nb-text" style={box(api, p)} />;
}
const currentLayer = (e) => e.customData?.nbLayer || "student";
function around(api, change) {
  const es = selected(api).filter((e) => !e.locked);
  if (!es.length) throw Error("请先选择未锁定的对象");
  const x = es.reduce((n, e) => n + e.x + e.width / 2, 0) / es.length,
    y = es.reduce((n, e) => n + e.y + e.height / 2, 0) / es.length;
  tx(api, new Map(es.map((e) => [e.id, change(e, x, y)])));
}
const toolKey = "mathboard:ink:1";
function readToolPrefs() {
  try {
    const { penOnly, back, size, contain } = JSON.parse(
      localStorage.getItem(toolKey),
    );
    return {
      penOnly: penOnly === true,
      back: back === true,
      contain: contain === true,
      size: Number.isFinite(size) ? Math.max(4, Math.min(90, size)) : 24,
    };
  } catch {
    return {};
  }
}
export default function Notebook({
  api,
  host,
  active,
  show,
  close,
  openMer,
  openPanel,
  geo,
  mer,
  compact,
  side,
}) {
  const prior = useRef(null);
  useEffect(() => {
    if (active && !prior.current) {
      const { scrollX, scrollY, zoom } = api.getAppState();
      prior.current = { scrollX, scrollY, zoom };
    }
  }, [active]);
  const [rev, V] = useState(0),
    [book, D] = useState(""),
    [current, C] = useState(""),
    [marked, K] = useState([]),
    [grid, G] = useState(false),
    [shelf, setShelf] = useState(false),
    [view, W] = useState("连续"),
    [spec, S] = useState(defaults),
    [busy, B] = useState(false),
    [msg, M] = useState(""),
    [pick, P] = useState(""),
    [query, Q] = useState(""),
    [hits, H] = useState([]),
    [text, X] = useState(false),
    [mode, A] = useState(""),
    [tool, Z] = useState(() => ({
      filter: "ink",
      layer: "all",
      size: 24,
      contain: false,
      penOnly: false,
      back: false,
      ...readToolPrefs(),
    })),
    [layer, L] = useState("student"),
    [target, J] = useState(""),
    [kind, Y] = useState("annotated"),
    [num, U] = useState(100),
    [sel, E] = useState([]),
    [immersive, I] = useState(false);
  const archive = useRef(),
    input = useRef(),
    dragging = useRef(false),
    last = useRef(),
    pending = useRef(new Set()),
    relink = useRef(false);
  const all = pages(api),
    books = [
      ...new Map(all.map((p) => [meta(p).book, meta(p).title])).entries(),
    ];
  const docId = books.some((b) => b[0] === book) ? book : books[0]?.[0];
  const rows = all.filter((p) => meta(p).book === docId),
    p = rows.find((t) => t.id === current) || rows[0],
    idx = rows.indexOf(p);
  const pageIds = marked.length ? marked : p ? [p.id] : [];
  const chosen = rows.filter((t) => pageIds.includes(t.id));
  const suspended = geo || mer || grid || shelf || !active;
  useEffect(() => {
    const { penOnly, back, size, contain } = tool;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(
          toolKey,
          JSON.stringify({ penOnly, back, size, contain }),
        );
      } catch {}
    }, 180);
    return () => clearTimeout(timer);
  }, [tool]);
  const opt = (patch) => Z((v) => ({ ...v, ...patch }));
  const change = (patch) => S((v) => ({ ...v, ...patch }));
  function error(m) {
    M(m || "操作未完成");
  }
  async function run(fn) {
    if (busy) return;
    B(true);
    M("");
    try {
      await fn();
    } catch (e) {
      error(e.message);
    } finally {
      B(false);
    }
  }
  function go(page, fit = "page") {
    if (!page) return;
    if (meta(page).book !== docId) {
      H([]);
      K([]);
    }
    remember(page);
    C(page.id);
    D(meta(page).book);
    G(false);
    X(false);
    let destination = page;
    if (meta(page).spread && fit === "page") {
      const neighbor = pages(api).find(
        (q) =>
          meta(q).book === meta(page).book &&
          meta(q).order === (meta(page).order ^ 1),
      );
      if (neighbor)
        destination = {
          ...page,
          x: Math.min(page.x, neighbor.x),
          width: page.width + neighbor.width + 38,
          height: Math.max(page.height, neighbor.height),
        };
    }
    focusPage(api, destination, fit);
  }
  function navigate(page) {
    go(page);
    if (compact) close();
  }
  function chooseTool(m) {
    X(false);
    A(mode === m ? "" : m);
    api.setActiveTool({ type: "selection" });
    if (compact) close();
  }
  useEffect(() => {
    let timer,
      frame,
      previous = "",
      pos = "",
      user,
      lastCount = -1;
    function sync() {
      frame = null;
      if (window.mbWriting) return;
      const s = api.getAppState(),
        list = pages(api),
        els = selected(api),
        key = els.map((e) => e.id + e.version).join();
      if (key !== previous) {
        previous = key;
        E(els);
      }
      if (!list.length) {
        if (lastCount !== 0) V((t) => t + 1);
        lastCount = 0;
        return;
      }
      lastCount = list.length;
      const signature = [
        s.scrollX,
        s.scrollY,
        s.width,
        s.height,
        s.zoom.value,
        ...list.map((e) => e.id + e.version),
      ].join();
      if (signature === pos) return;
      pos = signature;
      V((t) => t + 1);
      const candidates = list.filter((q) => meta(q).book === docId || !docId);
      const cx = s.offsetLeft + s.width / 2,
        cy = s.offsetTop + s.height / 2;
      let best = null,
        distance = Infinity;
      for (const q of candidates) {
        const b = box(api, q),
          d = Math.hypot(b.left + b.width / 2 - cx, b.top + b.height / 2 - cy);
        if (d < distance) {
          distance = d;
          best = q;
        }
      }
      if (best && view !== "双页") C(best.id);
      if (best && view === "双页")
        C((v) => {
          const other = candidates.find((e) => e.id === v);
          return other && other.y === best.y ? v : best.id;
        });
      clearTimeout(timer);
      timer = setTimeout(async () => {
        for (const q of list) {
          if (user || window.mbWriting) return;
          const spec = meta(q),
            b = box(api, q);
          if (
            !spec.pdf ||
            spec.rendered ||
            pending.current.has(q.id) ||
            b.left > s.offsetLeft + s.width ||
            b.top > s.offsetTop + s.height + 100 ||
            b.left + b.width < s.offsetLeft ||
            b.top + b.height < s.offsetTop - 100
          )
            continue;
          pending.current.add(q.id);
          try {
            await (await pdf()).background(api, q);
          } catch (e) {
            error(e.message);
          } finally {
            pending.current.delete(q.id);
          }
        }
      }, 220);
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(sync);
    };
    const off = api.onChange(schedule);
    sync();
    return () => {
      user = true;
      off?.();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [api, docId, view, rev === -1]);
  useEffect(() => {
    const fingers = new Set();
    const start = (e) => {
      if (e.target.closest?.("#root .App-toolbar")) {
        A("");
        X(false);
      }
      if (!e.target.closest?.("#root canvas")) return;
      const state = api.getAppState();
      if (active && tool.penOnly && e.pointerType === "touch")
        fingers.add(e.pointerId);
      if (
        active &&
        e.pointerType === "touch" &&
        tool.penOnly &&
        state.activeTool.type === "freedraw" &&
        e.isPrimary
      ) {
        api.setActiveTool({ type: "hand" });
        dragging.current = true;
      }
      if (e.pointerType === "pen" && dragging.current) {
        api.setActiveTool({ type: "freedraw" });
        dragging.current = false;
      }
      if (!active || e.pointerType !== "touch" || !tool.penOnly) {
        window.mbWriting = true;
        last.current = api.getSceneElements().length;
      }
    };
    function restorePen() {
      if (!dragging.current) return;
      dragging.current = false;
      if (api.getAppState().activeTool.type === "hand")
        api.setActiveTool({ type: "freedraw" });
    }
    const stop = (e) => {
      if (e.type === "blur") fingers.clear();
      else fingers.delete(e.pointerId);
      if (!fingers.size && dragging.current)
        requestAnimationFrame(() => {
          if (!fingers.size) restorePen();
        });
      if (!window.mbWriting) return;
      window.mbWriting = false;
      const n = last.current;
      requestAnimationFrame(() => {
        const es = api.getSceneElements();
        if (active && layer === "teacher" && es.length > n) {
          const items = es.slice(n).filter((e) => !e.locked && !meta(e));
          if (items.length)
            tx(
              api,
              new Map(
                items.map((e) => [
                  e.id,
                  modify(e, {
                    customData: { ...e.customData, nbLayer: layer },
                  }),
                ]),
              ),
              [],
              undefined,
              false,
              "NEVER",
            );
        }
        E(selected(api));
        V((t) => t + 1);
      });
    };
    window.addEventListener("pointerdown", start, true);
    window.addEventListener("pointerup", stop, true);
    window.addEventListener("pointercancel", stop, true);
    window.addEventListener("blur", stop);
    return () => {
      fingers.clear();
      restorePen();
      window.removeEventListener("pointerdown", start, true);
      window.removeEventListener("pointerup", stop, true);
      window.removeEventListener("pointercancel", stop, true);
      window.removeEventListener("blur", stop);
      window.mbWriting = false;
    };
  }, [api, layer, tool.penOnly, active]);
  useEffect(() => {
    if (mode && !suspended)
      return bindInk(
        api,
        { mode, ...tool },
        (n) => {
          M("已处理 " + n + " 个对象");
          if (mode === "rect" || mode === "lasso" || tool.back) {
            A("");
            api.setActiveTool({
              type:
                tool.back && ["stroke", "pixel"].includes(mode)
                  ? "freedraw"
                  : "selection",
            });
          }
          E(selected(api));
          V((t) => t + 1);
        },
        error,
      );
  }, [mode, tool, suspended, api]);
  useEffect(() => {
    if (!active) {
      A("");
      X(false);
      G(false);
      dragging.current = false;
      setShelf(false);
    }
  }, [active]);
  useEffect(() => {
    const publish = async () => {
      if (!location.hash.startsWith("#room=")) return;
      const originals = new Set(
        pages(api)
          .map((p) => meta(p).pdf?.hash)
          .filter(Boolean),
      );
      if (originals.size)
        try {
          const { share } = await pdf();
          for (const hash of originals) await share(hash);
        } catch (e) {
          M(e.message);
        }
    };
    window.addEventListener("hashchange", publish);
    window.addEventListener("online", publish);
    const timer = setTimeout(publish, 1500);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("hashchange", publish);
      window.removeEventListener("online", publish);
    };
  }, [api, location.hash]);
  const spread = view === "双页";
  async function add(files = [], fresh = false) {
    const id = fresh || !docId ? uid() : docId,
      title = id === docId ? meta(p).title : "笔记 " + (books.length + 1),
      old = id === docId ? rows : [];
    const base = { ...spec, book: id, title, order: 0, rendered: true };
    let pairs;
    if (files.length) {
      pairs = await (
        await pdf()
      ).importPdfs(
        files,
        { ...base, rendered: false, format: "PDF" },
        pick,
        M,
        relink.current,
      );
      if (relink.current) {
        relink.current = false;
        M("原件已关联，重新定位页面以加载");
        V(-1);
        return;
      }
    } else {
      const [w, h] =
        spec.format === "自定义" ? [spec.w, spec.h] : formats[spec.format];
      pairs = [
        makePage(
          base,
          (spec.landscape ? h : w) * mm,
          (spec.landscape ? w : h) * mm,
        ),
      ];
    }
    if (!pairs.length) return;
    const freshPages = pairs.map(([e]) => e);
    if (id !== docId) H([]);
    if (!old.length) {
      const s = api.getAppState(),
        es = api.getSceneElements();
      freshPages[0].x = es.length
        ? Math.max(...es.map((e) => e.x + e.width)) + 150
        : -s.scrollX + 60;
      freshPages[0].y = -s.scrollY + 50;
    }
    const next = old.slice();
    next.splice(old.length ? idx + 1 : 0, 0, ...freshPages);
    api.addFiles(pairs.map((t) => t[1]));
    arrange(api, old, next, [], [], spread);
    D(id);
    K([]);
    C(freshPages[0].id);
    M("已添加 " + pairs.length + " 页");
    await tick();
    go(pages(api).find((e) => e.id === freshPages[0].id));
  }
  useEffect(() => {
    const drop = (e) => {
      const files = Array.from(e.dataTransfer.files).filter((f) =>
        /\.pdf$/i.test(f.name),
      );
      if (!files.length) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      show();
      relink.current = false;
      run(() => add(files));
    };
    const over = (e) => {
      if (
        Array.from(e.dataTransfer.items).some(
          (f) => f.type === "application/pdf",
        )
      )
        e.preventDefault();
    };
    window.addEventListener("drop", drop, true);
    window.addEventListener("dragover", over, true);
    return () => {
      window.removeEventListener("drop", drop, true);
      window.removeEventListener("dragover", over, true);
    };
  });
  async function reorder(
    next,
    extra = [],
    deleted = [],
    turn = [],
    id = p?.id,
    two = spread,
  ) {
    arrange(api, rows, next, extra, deleted, two, turn);
    K([]);
    await tick();
    const chosen = pages(api).find((e) => e.id === id);
    if (chosen) go(chosen);
  }
  function move(id, i) {
    const moved = marked.includes(id)
      ? chosen
      : [rows.find((t) => t.id === id)];
    const next = rows.filter((t) => !moved.includes(t));
    next.splice(Math.max(0, i), 0, ...moved);
    run(() => reorder(next, [], [], [], id));
  }
  function rename(t) {
    const name = prompt("页面名称", meta(t).name || "");
    if (name != null)
      tx(
        api,
        new Map([
          [
            t.id,
            modify(t, {
              customData: {
                ...t.customData,
                nbPage: { ...meta(t), name: name.slice(0, 60) },
              },
            }),
          ],
        ]),
      );
  }
  function duplicate() {
    const extra = [],
      next = [];
    for (const t of rows) {
      next.push(t);
      if (pageIds.includes(t.id)) {
        const copy = clones([t], 0, 0)[0];
        extra.push([copy.id, members(api, t)]);
        next.push(copy);
      }
    }
    run(() => reorder(next, extra, [], [], extra[0][0]));
  }
  async function turn() {
    const next = rows.map((t) =>
      pageIds.includes(t.id)
        ? {
            ...t,
            customData: {
              ...t.customData,
              nbPage: { ...meta(t), rendered: false },
            },
          }
        : t,
    );
    await reorder(next, [], [], pageIds);
    for (const t of pages(api))
      if (pageIds.includes(t.id) && !meta(t).pdf)
        await (await pdf()).background(api, t);
  }
  async function clip(cut) {
    const es = selected(api).filter((e) => !e.locked);
    if (!es.length) throw Error("请先选择对象");
    const files = es.map((e) => api.getFiles()[e.fileId]).filter(Boolean);
    await set("nb-clip", { es, files, x: p?.x || 0, y: p?.y || 0 });
    if (cut) around(api, (e) => modify(e, { isDeleted: true }));
    M("已存入笔记剪贴板");
  }
  async function paste() {
    const data = await get("nb-clip");
    if (!data) throw Error("笔记剪贴板为空");
    api.addFiles(data.files);
    const es = clones(
      data.es,
      (p?.x || 0) - data.x + 12,
      (p?.y || 0) - data.y + 12,
    );
    tx(api, new Map(), es, es);
  }
  function transform(scale, angle = 0) {
    around(api, (e, x, y) => {
      const dx = (e.x + e.width / 2 - x) * scale,
        dy = (e.y + e.height / 2 - y) * scale,
        c = Math.cos(angle),
        s = Math.sin(angle);
      return modify(e, {
        x: x + dx * c - dy * s - (e.width * scale) / 2,
        y: y + dx * s + dy * c - (e.height * scale) / 2,
        width: e.width * scale,
        height: e.height * scale,
        angle: e.angle + angle,
        ...(e.points
          ? { points: e.points.map((a) => a.map((v) => v * scale)) }
          : {}),
        ...(e.type === "text" ? { fontSize: e.fontSize * scale } : {}),
      });
    });
  }
  function moveTo(t) {
    if (!t || !p) return;
    around(api, (e) => modify(e, { x: e.x + t.x - p.x, y: e.y + t.y - p.y }));
    go(t);
  }
  const navigation = (big) => (
    <Navigator
      api={api}
      rows={rows}
      current={p?.id}
      marked={marked}
      mark={K}
      go={navigate}
      move={move}
      grid={big}
      rename={rename}
    />
  );
  const actions = (
    <div className="pair">
      <button onClick={() => run(() => add())}>插页</button>
      <button onClick={duplicate}>复制页</button>
      <button onClick={() => run(turn)}>旋转页</button>
      <button
        onClick={() => {
          if (confirm("删除所选 " + chosen.length + " 页及页内对象？可撤销。"))
            run(() =>
              reorder(
                rows.filter((t) => !chosen.includes(t)),
                [],
                chosen,
                [],
                rows.find((t) => !chosen.includes(t))?.id,
              ),
            );
        }}
      >
        删除页
      </button>
    </div>
  );
  const toolbar = Object.entries(tools).map(([k, v]) => (
    <button key={k} aria-pressed={mode === k} onClick={() => chooseTool(k)}>
      {v}
    </button>
  ));
  async function transfer(id) {
    const dest = all.filter((t) => meta(t).book === id);
    if (!dest.length) return;
    const updates = new Map();
    const x = dest[0].x;
    let y = Math.max(...dest.map((e) => e.y + e.height)) + 56;
    for (const [i, t] of chosen.entries()) {
      updates.set(
        t.id,
        modify(t, {
          x,
          y,
          customData: {
            nbPage: {
              ...meta(t),
              book: id,
              title: meta(dest[0]).title,
              order: dest.length + i,
              spread: false,
            },
          },
        }),
      );
      for (const e of members(api, t))
        updates.set(e.id, modify(e, { x: e.x + x - t.x, y: e.y + y - t.y }));
      y += t.height + 56;
    }
    arrange(
      api,
      rows,
      rows.filter((t) => !chosen.includes(t)),
      [],
      [],
      spread,
      [],
      "IMMEDIATELY",
      updates,
    );
    K([]);
    await tick();
    go(pages(api).find((t) => t.id === chosen[0].id));
  }
  useEffect(() => {
    if (!active || !p || host) I(false);
    if (!host) setShelf(false);
  }, [active, !!p, host]);
  useEffect(() => {
    if (immersive && p) remember(p);
  }, [immersive, p?.id]);
  function enterWriting() {
    K([]);
    X(false);
    A("");
    close();
    I(true);
  }
  function leaveWriting() {
    I(false);
    A("");
    show();
  }
  const visible =
    active && !suspended && p
      ? rows.filter((t) => {
          const b = box(api, t);
          return (
            b.left + b.width >= 0 &&
            b.top + b.height >= 0 &&
            b.left < innerWidth &&
            b.top < innerHeight &&
            (view !== "单页" || t.id === p.id)
          );
        })
      : [];
  const panel = (
    <div className="notebook mb-body">
      <a
        className="a4-entry"
        href="http://192.168.100.82:5080/"
        target="_blank"
        rel="noopener noreferrer"
      >
        打开独立 A4 笔记 ↗
      </a>
      <small>
        在单独的纸页上书写，笔记保存在当前设备。下方工具用于原白板。
      </small>
      {p && (
        <div className="pair nb-start">
          <button onClick={() => setShelf(true)}>笔记书架</button>
          <button className="primary" onClick={enterWriting}>
            沉浸书写
          </button>
          <button
            onClick={() => {
              const name = prompt("笔记名称", meta(p).title)?.trim();
              if (name)
                tx(
                  api,
                  new Map(
                    rows.map((t) => [
                      t.id,
                      modify(t, {
                        customData: {
                          ...t.customData,
                          nbPage: { ...meta(t), title: name.slice(0, 60) },
                        },
                      }),
                    ]),
                  ),
                );
            }}
          >
            重命名笔记
          </button>
        </div>
      )}
      <div className="pair">
        <button className="primary" onClick={() => run(() => add([], true))}>
          新建笔记
        </button>
        <button
          onClick={() => {
            relink.current = false;
            input.current.click();
          }}
        >
          导入 PDF
        </button>
        <button onClick={() => openPanel("docs")}>文档</button>
      </div>
      <input
        hidden
        type="file"
        accept=".mathnote"
        ref={archive}
        onChange={(e) => {
          const f = e.target.files[0];
          e.target.value = "";
          if (f)
            run(async () => {
              const id = await (await import("./archive")).unpack(api, f);
              await tick();
              go(pages(api).find((t) => t.id === id));
              M("笔记已恢复");
            });
        }}
      />
      <input
        hidden
        type="file"
        multiple
        accept="application/pdf"
        ref={input}
        onChange={(e) => {
          const a = Array.from(e.target.files);
          e.target.value = "";
          if (a.length) run(() => add(a));
        }}
      />
      <div className="pair">
        <button onClick={() => archive.current.click()}>打开笔记包</button>
        {p && (
          <button
            onClick={() =>
              run(async () => {
                await (
                  await import("./archive")
                ).pack(api, marked.length ? chosen : rows);
                M("已保存笔记包");
              })
            }
          >
            {marked.length ? "保存所选页" : "保存笔记包"}
          </button>
        )}
      </div>
      <details>
        <summary>纸张与导入设置</summary>
        <div className="note-controls">
          <div className="pair">
            {choice("尺寸", spec.format, Object.keys(formats), (format) =>
              change({ format }),
            )}
            {choice("纸张", spec.paper, papers, (paper) => change({ paper }))}
          </div>
          {spec.format === "自定义" && (
            <div className="pair">
              {["w", "h"].map((k) => (
                <input
                  key={k}
                  aria-label={k}
                  type="number"
                  value={spec[k]}
                  onChange={(e) => change({ [k]: Number(e.target.value) })}
                />
              ))}
            </div>
          )}
          <div className="pair">
            {choice(
              "方向",
              spec.landscape ? "横向" : "纵向",
              ["纵向", "横向"],
              (v) => change({ landscape: v === "横向" }),
            )}
            <label>
              页边距 mm
              <input
                type="number"
                min="0"
                max="70"
                value={spec.margin}
                onChange={(e) =>
                  change({ margin: Math.min(70, Math.max(0, +e.target.value)) })
                }
              />
            </label>
          </div>
          <label>
            导入或导出范围
            <input
              placeholder="全部，或 1,3-5"
              value={pick}
              onChange={(e) => P(e.target.value)}
            />
          </label>
          <button
            onClick={() => {
              relink.current = true;
              input.current.click();
            }}
          >
            重新关联 PDF 原件
          </button>
        </div>
      </details>
      {msg && <small role="status">{msg}</small>}
      {p && (
        <>
          <div className="pair">
            {choice("当前笔记", docId, Object.fromEntries(books), (id) => {
              K([]);
              go(resume(all, id));
            })}
            {choice("视图", view, ["单页", "连续", "双页"], (v) => {
              W(v);
              if ((v === "双页") !== !!meta(p).spread)
                run(() => reorder(rows, [], [], [], p.id, v === "双页"));
              else go(p);
            })}
            <button onClick={() => G(true)}>总览</button>
          </div>
          {books.length > 1 &&
            choice(
              "移动页面至",
              "",
              {
                "": "将所选页面移至…",
                ...Object.fromEntries(books.filter(([id]) => id !== docId)),
              },
              (id) => run(() => transfer(id)),
            )}
          {navigation(false)}
          <div className="pair">
            <button onClick={() => move(p.id, idx - 1)}>上移</button>
            <button onClick={() => move(p.id, idx + 1)}>下移</button>
            <button onClick={() => rename(p)}>命名</button>
            <button
              onClick={() =>
                tx(
                  api,
                  new Map(
                    chosen.map((t) => [
                      t.id,
                      modify(t, {
                        customData: {
                          ...t.customData,
                          nbPage: { ...meta(t), star: !meta(t).star },
                        },
                      }),
                    ]),
                  ),
                )
              }
            >
              书签
            </button>
          </div>
          {actions}
          <div className="pair">
            <button onClick={() => go(p)}>适页</button>
            <button onClick={() => go(p, "width")}>适宽</button>
            <input
              aria-label="缩放百分比"
              type="number"
              value={num}
              onChange={(e) => U(+e.target.value)}
            />
            <button onClick={() => go(p, num / 100)}>缩放 %</button>
          </div>
        </>
      )}
      <details open>
        <summary>笔迹与套索</summary>
        <div className="note-controls">
          <div className="pair">{toolbar}</div>
          <div className="pair">
            {choice(
              "对象过滤",
              tool.filter,
              { ink: "笔迹", all: "所有对象", math: "数学对象" },
              (filter) => opt({ filter }),
            )}
            {choice(
              "筛选层",
              tool.layer,
              { all: "全部层", teacher: "教师层", student: "学生层" },
              (layer) => opt({ layer }),
            )}
            {choice(
              "书写层",
              layer,
              { teacher: "教师批注", student: "学生书写" },
              L,
            )}
          </div>
          <label>
            擦除直径 {tool.size} px
            <input
              type="range"
              min="4"
              max="90"
              value={tool.size}
              onChange={(e) => opt({ size: +e.target.value })}
            />
          </label>
          <div className="pair">
            {[
              ["back", "擦后回笔"],
              ["contain", "完全包含"],
              ["penOnly", "仅笔书写"],
            ].map(([k, t]) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={tool[k]}
                  onChange={(e) => opt({ [k]: e.target.checked })}
                />
                {t}
              </label>
            ))}
          </div>
        </div>
      </details>
      {sel.length > 0 && (
        <div className="note-controls">
          <b>选区 · {sel.length}</b>
          <div className="pair">
            <button onClick={() => run(() => clip(false))}>复制</button>
            <button onClick={() => run(() => clip(true))}>剪切</button>
            <button
              onClick={() =>
                run(() => around(api, (e) => modify(e, { isDeleted: true })))
              }
            >
              删除
            </button>
            <button
              onClick={() => {
                const g = uid();
                run(() =>
                  around(api, (e) =>
                    modify(e, { groupIds: [...e.groupIds, g] }),
                  ),
                );
              }}
            >
              组合
            </button>
          </div>
          <div className="pair">
            <button onClick={() => run(() => transform(1.2))}>放大</button>
            <button onClick={() => run(() => transform(0.8))}>缩小</button>
            <button onClick={() => run(() => transform(1, Math.PI / 2))}>
              转 90°
            </button>
            <input
              aria-label="选区颜色"
              type="color"
              onChange={(e) =>
                run(() => around(api, (t) => recolor(api, t, e.target.value)))
              }
            />
          </div>
          {sel.every((e) => e.type === "freedraw") && (
            <label>
              笔宽
              <input
                type="range"
                min="1"
                max="16"
                defaultValue="2"
                onChange={(e) => {
                  const v = +e.target.value;
                  run(() => around(api, (t) => modify(t, { strokeWidth: v })));
                }}
              />
            </label>
          )}
          {p &&
            choice(
              "移动至页面",
              "",
              {
                ...{ "": "移动至页面…" },
                ...Object.fromEntries(
                  all
                    .filter((t) => t.id !== p.id)
                    .map((t) => [
                      t.id,
                      meta(t).title + " · " + (meta(t).order + 1),
                    ]),
                ),
              },
              (id) => run(() => moveTo(all.find((t) => t.id === id))),
            )}
          <div className="pair">
            {sel.some((e) => ink(e) || e.type === "image") && (
              <button onClick={() => openMer("quick")}>手写识别</button>
            )}
            {sel.length === 1 && sel[0].customData?.excalimath_latex && (
              <button
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent("mb-calc", {
                      detail: { expr: sel[0].customData.excalimath_latex },
                    }),
                  )
                }
              >
                SymPy
              </button>
            )}
            {sel.length === 1 && sel[0].customData?.geogebra && (
              <button
                onClick={() => document.querySelector(".gg-entry")?.click()}
              >
                GeoGebra
              </button>
            )}
            {sel.every((e) => e.type !== "image") && (
              <button onClick={() => openPanel("library")}>
                素材库保存选区
              </button>
            )}
          </div>
          <div className="pair">
            {["png", "svg", "pdf"].map((t) => (
              <button
                key={t}
                onClick={() =>
                  run(async () => {
                    await (await pdf()).output(api, [null], t, M, sel);
                    M("已导出");
                  })
                }
              >
                选区 {t.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="pair">
        <button onClick={() => run(paste)}>粘贴至本页</button>
      </div>
      {p && (
        <>
          {rows.some((q) => meta(q).pdf) && (
            <>
              <div className="pair">
                <input
                  placeholder="搜索 PDF 文本"
                  value={query}
                  onChange={(e) => Q(e.target.value)}
                />
                <button
                  disabled={!query}
                  onClick={() =>
                    run(async () => {
                      const found = await (
                        await pdf()
                      ).findText(rows, query, (n) => M("已找到 " + n + " 页"));
                      H(found);
                      M("共 " + found.length + " 页");
                    })
                  }
                >
                  搜索
                </button>
                {meta(p).pdf && (
                  <button aria-pressed={text} onClick={() => X(!text)}>
                    文本层
                  </button>
                )}
              </div>
              {hits.length > 0 && (
                <div className="pair">
                  {hits.map((t) => (
                    <button key={t.id} onClick={() => go(t)}>
                      第 {meta(t).order + 1} 页
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          <div className="pair">
            {choice(
              "导出格式",
              kind,
              {
                annotated: "含批注 PDF",
                original: "原卷 PDF",
                ink: "仅批注 PDF",
                hand: "仅手写 PDF",
                png: "高清 PNG",
              },
              Y,
            )}
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const targets = marked.length
                    ? chosen
                    : range(pick, rows.length).map((i) => rows[i - 1]);
                  await (await pdf()).output(api, targets, kind, M);
                  M("已导出 " + targets.length + " 页");
                })
              }
            >
              导出{marked.length ? "所选" : ""}
            </button>
          </div>
          <small>
            导出优先使用勾选页，其次使用页码范围。背景已锁定。PDF
            原件存于本机，保留源文件便于换机重新关联。
          </small>
        </>
      )}
      <button
        onClick={() => {
          I(false);
          A("");
          openPanel("");
          const restore = prior.current;
          prior.current = null;
          if (restore)
            setTimeout(
              () =>
                api.updateScene({ appState: restore, captureUpdate: "NEVER" }),
              70,
            );
        }}
      >
        返回无限画布
      </button>
    </div>
  );
  return (
    <>
      {host && createPortal(panel, host)}
      {shelf && host && (
        <Shelf
          preview={(page) => <Thumb api={api} p={page} />}
          all={all}
          close={() => setShelf(false)}
          open={(dest) => {
            setShelf(false);
            go(dest);
            enterWriting();
          }}
        />
      )}
      {grid && (
        <div className="note-grid">
          <div className="pair">
            <b>页面总览 · {rows.length}</b>
            <button onClick={() => K(rows.map((t) => t.id))}>全选</button>
            <button onClick={() => K([])}>取消勾选</button>
            {actions}
            <button onClick={() => G(false)}>关闭总览</button>
          </div>
          {navigation(true)}
        </div>
      )}
      {p && text && !suspended && <Text api={api} p={p} />}
      {active &&
        !suspended &&
        p &&
        document.querySelector("#root .excalidraw__canvas-wrapper") &&
        createPortal(
          <div className="nb-edges">
            {immersive && (
              <Desk api={api} rects={visible.map((t) => box(api, t))} />
            )}
            {visible.map((t) => {
              const b = box(api, t),
                s = api.getAppState();
              return (
                <div
                  key={t.id}
                  className={"nb-edge " + (view === "单页" ? "single" : "")}
                  style={{
                    ...b,
                    left: b.left - s.offsetLeft,
                    top: b.top - s.offsetTop,
                  }}
                >
                  <span>{meta(t).order + 1}</span>
                </div>
              );
            })}
          </div>,
          document.querySelector("#root .excalidraw__canvas-wrapper"),
        )}
      {immersive && active && p && !geo && (
        <Write
          convert={
            sel.length && sel.every((e) => ink(e) || e.type === "line")
              ? () => openMer("quick")
              : null
          }
          renderPages={(stars, onPage) => (
            <Navigator
              api={api}
              rows={stars ? rows.filter((q) => meta(q).star) : rows}
              current={p.id}
              marked={[]}
              go={onPage}
              move={move}
              rename={rename}
              strip
            />
          )}
          api={api}
          exit={leaveWriting}
          rows={rows}
          idx={idx}
          go={go}
          overview={() => G(true)}
          add={() => run(() => add())}
          busy={busy}
          mode={mode}
          changeMode={A}
          tool={tool}
          opt={opt}
          layer={layer}
          setLayer={L}
          side={side}
          grid={grid}
        />
      )}
      {!immersive && !suspended && (mode || p) && (
        <div
          className="note-float"
          style={{
            [side ? "right" : "left"]: side
              ? 12
              : api.getAppState().offsetLeft + 12,
            bottom: compact ? 154 : 72,
            maxWidth: api.getAppState().width - 24,
          }}
        >
          {p && (
            <>
              <button disabled={!idx} onClick={() => go(rows[idx - 1])}>
                ‹
              </button>
              <button onClick={show}>
                {idx + 1} / {rows.length}
              </button>
              <button
                disabled={idx === rows.length - 1}
                onClick={() => go(rows[idx + 1])}
              >
                ›
              </button>
            </>
          )}
          {mode ? (
            <button className="primary" onClick={() => A("")}>
              {tools[mode]} · 退出
            </button>
          ) : null}
        </div>
      )}
    </>
  );
}
