import { DragSnap, paintGuides } from "../layout/snap";
import { prefs as layoutPrefs, blockId } from "../layout/engine";
import Objects from "../sdk/Objects";
import Switch from "../studio/Switch";
import React, { Suspense, useState, useEffect, useRef, useMemo } from "react";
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
  RotateCw,
  GalleryVerticalEnd,
  ZoomIn,
  ZoomOut,
  Pin,
  Search,
  Calculator,
  Compass,
} from "lucide-react";
import {
  W,
  H,
  pageSize,
  outline,
  pathOf,
  sheet,
  book,
  load,
  shelf,
  save,
  updateCatalogMeta,
  deleteBook,
  stroke,
  background,
  fromPdf,
  relinkPdf,
  searchPdfText,
  exportPdf,
  setWriting,
} from "./pages";
import { exportA4MathNote, importA4MathNote } from "./archive";
import { uid, mm, formats, papers, modify } from "../notebook/model";
import { applyTool } from "../notebook/ink";
import { createImageElement } from "../src/core/elementFactory";
import { formula } from "./formula";
import { Mer } from "../Mer";
import FormulaModal from "./FormulaModal";
import "katex/dist/katex.min.css";
import "./paper.css";

const Calc = React.lazy(() => import("../calc/Calc"));
const GeoAdapter = React.lazy(() => import("./GeoAdapter"));

const colors = ["#192534", "#205fc9", "#cb3547", "#178663", "#854ec0"];
const marker = ["#ffda21", "#8ceb46", "#ff859c", "#53caff", "#bba2fa"];
const PREFS_KEY = "a4.prefs.v1";
const GUIDES_KEY = "a4.guides.v1";

const defaultPrefs = {
  pen: colors[0],
  marker: marker[0],
  penWidth: 2,
  markerWidth: 9,
  penOnly: false,
  eraserRadius: 12,
  eraserBack: false,
  lefty: false,
  showRulers: false,
  theme: "system",
};

function readGuides() {
  try {
    const raw = JSON.parse(localStorage.getItem(GUIDES_KEY) || "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function readPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    return {
      ...defaultPrefs,
      ...raw,
      penWidth: Math.max(1, Math.min(8, Number(raw.penWidth) || 2)),
      markerWidth: Math.max(4, Math.min(20, Number(raw.markerWidth) || 9)),
      eraserRadius: Math.max(6, Math.min(40, Number(raw.eraserRadius) || 12)),
      penOnly: !!raw.penOnly,
      eraserBack: !!raw.eraserBack,
      lefty: !!raw.lefty,
      showRulers: !!raw.showRulers,
      theme: ["system", "light", "dark"].includes(raw.theme)
        ? raw.theme
        : "system",
    };
  } catch {
    return { ...defaultPrefs };
  }
}

function Btn({ name, icon: Icon, on, children, ...props }) {
  return (
    <button
      type="button"
      title={name}
      aria-label={name}
      aria-pressed={on}
      {...props}
    >
      {Icon && <Icon size={20} strokeWidth={1.8} />}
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
      opacity={(e.opacity ?? 100) / 100}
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
      opacity={(e.opacity ?? 100) / 100}
      preserveAspectRatio="none"
    />
  );
});

function Page({ page, small = false, scale = 1, bgNonce = 0, children }) {
  const [bg, B] = useState(""),
    [missingPdf, setMissingPdf] = useState(false),
    ref = useRef(),
    [show, S] = useState(!small);
  const { w: pw, h: ph } = pageSize(page);

  useEffect(() => {
    if (!small) return;
    const o = new IntersectionObserver(([x]) => S(x.isIntersecting), {
      rootMargin: "120px",
    });
    o.observe(ref.current);
    return () => o.disconnect();
  }, [small]);

  const targetScale = small ? 0.22 : scale > 1.8 ? 2.4 : 1.8;
  useEffect(() => {
    let live = true;
    setMissingPdf(false);
    if (show)
      background(page, targetScale, small ? "low" : "high")
        .then((url) => {
          if (live) B(url);
        })
        .catch((err) => {
          if (live) {
            B("error");
            setMissingPdf(err?.code === "MISSING_PDF");
          }
        });
    return () => {
      live = false;
    };
  }, [
    page.id,
    page.paper,
    page.format,
    page.landscape,
    page.wMm,
    page.hMm,
    page.rotation,
    page.source,
    page.n,
    show,
    targetScale,
    bgNonce,
  ]);

  return (
    <svg
      ref={ref}
      className="sheet"
      data-missing-pdf={missingPdf ? "true" : undefined}
      viewBox={"0 0 " + pw + " " + ph}
      width="100%"
      height="100%"
    >
      {show && (
        <>
          {bg && bg !== "error" ? (
            <image width={pw} height={ph} href={bg} />
          ) : (
            <text x={pw / 2} y={ph / 2} textAnchor="middle" fill="#657289">
              {bg === "error"
                ? missingPdf
                  ? "缺少 PDF 原件，请点击下方重新关联"
                  : "无法读取背景原件"
                : "页面加载中…"}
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

function VirtualPages({
  pages,
  activePage,
  filterStar,
  pageHits,
  bgNonce,
  onSelect,
}) {
  const listRef = useRef(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(500);

  const rows = useMemo(
    () =>
      pages
        .map((p, index) => ({ p, index }))
        .filter(({ p }) => !filterStar || p.star),
    [pages, filterStar],
  );
  const hitSet = useMemo(
    () => new Set(pageHits.map((h) => h.pageId)),
    [pageHits],
  );
  const rowH = 122;

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewH(el.clientHeight || 500));
    ro.observe(el);
    setViewH(el.clientHeight || 500);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const pos = rows.findIndex(({ p }) => p.id === activePage?.id);
    if (pos < 0) return;
    const y = pos * rowH;
    if (y < el.scrollTop || y + rowH > el.scrollTop + el.clientHeight) {
      el.scrollTop = Math.max(0, y - el.clientHeight / 3);
    }
  }, [activePage?.id, rows.length]);

  const start = Math.max(0, Math.floor(scrollTop / rowH) - 2);
  const end = Math.min(
    rows.length,
    Math.ceil((scrollTop + viewH) / rowH) + 2,
  );

  return (
    <div
      className="pages virtual"
      ref={listRef}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
    >
      {rows.length === 0 ? (
        <p className="empty-tip">
          {filterStar ? "尚未添加书签" : "暂无页面"}
        </p>
      ) : (
        <div style={{ height: rows.length * rowH, position: "relative" }}>
          {rows.slice(start, end).map(({ p, index }, offset) => {
            const sz = pageSize(p);
            return (
              <button
                key={p.id}
                type="button"
                style={{
                  position: "absolute",
                  top: (start + offset) * rowH,
                  left: 0,
                  right: 0,
                  height: rowH - 6,
                }}
                className={activePage === p ? "current" : ""}
                onClick={() => onSelect(p)}
              >
                <Page page={p} small bgNonce={bgNonce} />
                <span>
                  {p.star ? "★ " : ""}
                  {hitSet.has(p.id) ? "🔍 " : ""}第 {index + 1} 页
                  <small>
                    {p.source ? "PDF" : p.paper} · {sz.label}
                    {p.rotation ? " · " + p.rotation + "°" : ""}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function drawOutlinePolygon(ctx, pts, color, alpha) {
  if (!pts.length) return;
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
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
    [userZoom, setUserZoom] = useState(1),
    [baseScale, setBaseScale] = useState(1),
    [busy, B] = useState(false),
    [prefs, K] = useState(readPrefs),
    [mer, A] = useState(""),
    [formulaEdit, setFormulaEdit] = useState(null),
    [editingTitle, setEditingTitle] = useState(false),
    [titleDraft, setTitleDraft] = useState(""),
    [railStars, setRailStars] = useState(false),
    [pdfQuery, setPdfQuery] = useState(""),
    [pdfHits, setPdfHits] = useState([]),
    [searchingPdf, setSearchingPdf] = useState(false),
    [bgNonce, setBgNonce] = useState(0),
    [missingBanner, setMissingBanner] = useState(""),
    [dirty, setDirty] = useState(false),
    [noSnap, pauseSnap] = useState(false),
    [guidesByPage, setGuidesByPage] = useState(readGuides);

  // Shelf & Overview UI states
  const [shelfQuery, setShelfQuery] = useState(""),
    [shelfSubject, setShelfSubject] = useState("全部"),
    [newBookName, setNewBookName] = useState(""),
    [newBookSubject, setNewBookSubject] = useState(""),
    [editingBookId, setEditingBookId] = useState(""),
    [editBookTitle, setEditBookTitle] = useState(""),
    [editBookSubject, setEditBookSubject] = useState(""),
    [confirmDelBook, setConfirmDelBook] = useState(""),
    [overviewSel, setOverviewSel] = useState([]),
    [pageSpec, setPageSpec] = useState({
      format: "A4",
      paper: "空白",
      landscape: false,
      wMm: 210,
      hMm: 297,
    }),
    [exportMode, setExportMode] = useState("annotated"),
    [calcReady, setCalcReady] = useState(false),
    [calcOpen, setCalcOpen] = useState(false),
    [calcSeed, setCalcSeed] = useState(null),
    [geoOrigin, setGeoOrigin] = useState(""),
    [geoSession, setGeoSession] = useState(null);

  const area = useRef(),
    surface = useRef(),
    live = useRef(),
    gesture = useRef(),
    touches = useRef(new Map()),
    pinch = useRef(null),
    lastPenAt = useRef(0),
    history = useRef({ undo: [], redo: [] }),
    files = useRef({}),
    input = useRef(),
    last = useRef(),
    saved = useRef(null),
    saveTimer = useRef(null),
    pendingDoc = useRef(null);

  const page = doc?.pages.find((p) => p.id === doc.active),
    idx = doc?.pages.indexOf(page),
    sel = page?.items.filter((e) => ids.includes(e.id)) || [],
    bounds = Bounds(sel);
  const { w: pw, h: ph, label: sizeLabel } = pageSize(page);
  const scale = baseScale * userZoom;
  const pageGuides = (page && guidesByPage[page.id]) || [];

  function updatePageGuides(updater) {
    if (!page) return;
    const pid = page.id;
    setGuidesByPage((prev) => {
      const cur = prev[pid] || [];
      const nextList = typeof updater === "function" ? updater(cur) : updater;
      const next = { ...prev, [pid]: nextList };
      try {
        localStorage.setItem(GUIDES_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }

  // Persist user writing preferences
  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {}
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const mode =
        prefs.theme === "system" ? (mq.matches ? "dark" : "light") : prefs.theme;
      document.documentElement.dataset.theme = mode;
    };
    applyTheme();
    mq.addEventListener("change", applyTheme);
    return () => mq.removeEventListener("change", applyTheme);
  }, [prefs]);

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

  function executeSave(next, previous) {
    last.current = next;
    S("正在保存");
    return save(next, previous === saved.current ? previous : null)
      .then(() => {
        saved.current = next;
        if (pendingDoc.current?.next === next) pendingDoc.current = null;
        setDirty(false);
        if (last.current === next) S("已保存至本机");
      })
      .catch(() => {
        setDirty(false);
        E("本机存储不足，尚未保存。请导出 PDF 或 .mathnote。");
        S("保存失败");
      });
  }

  function flushSave() {
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (pendingDoc.current) {
      const { next, prev } = pendingDoc.current;
      pendingDoc.current = null;
      return executeSave(next, prev);
    }
    return Promise.resolve();
  }

  function persist(next, previous, debounce = false) {
    D(next);
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (debounce) {
      pendingDoc.current = { next, prev: previous };
      setDirty(true);
      S("待保存");
      saveTimer.current = setTimeout(() => {
        flushSave();
      }, 220);
    } else {
      pendingDoc.current = null;
      executeSave(next, previous);
    }
  }

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") flushSave();
    };
    const onHide = () => flushSave();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onHide);
    };
  }, []);

  async function reset(next) {
    await flushSave();
    if (innerWidth < 760) R(false);
    history.current = { undo: [], redo: [] };
    I([]);
    M("");
    O(false);
    setPdfHits([]);
    setPdfQuery("");
    setMissingBanner("");
    setCalcOpen(false);
    setGeoSession(null);
    files.current = {};
    persist(next, null, false);
  }

  useEffect(() => {
    (async () => {
      const id = await get("recent");
      await reset(id ? await load(id) : book());
    })().catch((e) => E("打开笔记失败：" + e.message));
  }, []);

  useEffect(() => {
    if (!area.current) return;
    const el = area.current,
      refresh = () =>
        setBaseScale(
          Math.max(
            0.1,
            Math.min(
              (el.clientWidth - 28) / pw,
              fit === "page" ? (el.clientHeight - 28) / ph : 10,
            ),
          ),
        );
    const o = new ResizeObserver(refresh);
    o.observe(el);
    refresh();
    return () => o.disconnect();
  }, [!!doc, fit, pw, ph]);

  // Size live stroke canvas only when page dimensions change (no per-stroke realloc)
  useEffect(() => {
    const c = live.current;
    if (!c) return;
    const dpr = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
    const targetW = Math.min(2400, Math.max(600, Math.round(pw * dpr)));
    const targetH = Math.min(3200, Math.max(600, Math.round(ph * dpr)));
    if (c.width !== targetW || c.height !== targetH) {
      c.width = targetW;
      c.height = targetH;
    }
  }, [pw, ph]);

  useEffect(() => {
    if (area.current) area.current.scrollTop = 0;
  }, [doc?.active]);

  useEffect(() => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2500);
    fetch("/a4-health", { signal: ctl.signal })
      .then((r) => {
        if (!r.ok || r.headers.get("x-mathboard-a4") !== "2") return;
        fetch("/api/calc/health", { signal: ctl.signal })
          .then((cr) => {
            if (cr.ok) setCalcReady(true);
          })
          .catch(() => {});

        let candidate = "";
        let geoHealthUrl = "/api/geo-health";
        if (
          window.location.hostname === "127.0.0.1" ||
          window.location.hostname === "localhost"
        ) {
          const qp = new URLSearchParams(window.location.search).get("ggb") || "";
          const m = qp.match(/^http:\/\/127\.0\.0\.1:(\d{1,5})$/);
          candidate = m ? qp : "http://127.0.0.1:5003";
          geoHealthUrl += "?port=" + (m ? m[1] : "5003");
        } else {
          candidate = "https://192.168.100.82:5445";
        }
        fetch(geoHealthUrl, { signal: ctl.signal })
          .then((gr) => (gr.ok ? gr.json() : null))
          .then((data) => {
            if (data?.ok) setGeoOrigin(candidate);
          })
          .catch(() => {});
      })
      .catch(() => {});

    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, []);

  // Watch if current page background failed due to missing PDF
  useEffect(() => {
    if (!page?.source) {
      setMissingBanner("");
      return;
    }
    get("source:" + page.source).then((buf) => {
      setMissingBanner(buf ? "" : page.source);
    });
  }, [page?.id, page?.source, bgNonce]);

  function commit(next, selected = [], debounce = false) {
    const h = history.current;
    h.undo.push(doc);
    if (h.undo.length > 80) h.undo.shift();
    h.redo = [];
    I(selected);
    persist(next, doc, debounce);
  }

  function change(patch, selected = [], debounce = false) {
    commit(
      {
        ...doc,
        pages: doc.pages.map((p) => (p === page ? { ...p, ...patch } : p)),
      },
      selected,
      debounce,
    );
  }

  function undo(redo = false) {
    const h = history.current,
      stack = redo ? h.redo : h.undo;
    if (!stack.length) return;
    (redo ? h.undo : h.redo).push(doc);
    I([]);
    persist(stack.pop(), doc, false);
  }

  function go(p) {
    if (!p) return;
    flushSave();
    I([]);
    O(false);
    if (innerWidth < 760) R(false);
    persist({ ...doc, active: p.id }, doc, false);
  }

  function add(copy = false, customSpec = null) {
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
      : sheet(
          customSpec?.paper || page.paper,
          customSpec || {
            format: page.format,
            landscape: page.landscape,
            wMm: page.wMm,
            hMm: page.hMm,
          },
        );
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

  function rotatePage(targetPages = [page]) {
    const setIds = new Set(targetPages.map((p) => p.id));
    commit({
      ...doc,
      pages: doc.pages.map((p) => {
        if (!setIds.has(p.id)) return p;
        const { w, h } = pageSize(p);
        const rot = ((p.rotation || 0) + 90) % 360;
        const items = p.items.map((e) => {
          const cx = e.x + e.width / 2,
            cy = e.y + e.height / 2;
          return modify(e, {
            x: h - cy - e.width / 2,
            y: cx - e.height / 2,
            angle: ((e.angle || 0) + Math.PI / 2) % (2 * Math.PI),
          });
        });
        return { ...p, rotation: rot, items };
      }),
    });
  }

  function remove(targetPages = [page]) {
    const rmSet = new Set(targetPages.map((p) => p.id));
    const pages = doc.pages.filter((p) => !rmSet.has(p.id));
    if (!pages.length) {
      E("至少保留 1 页，无法全部删除");
      return;
    }
    const nextActive = pages.some((p) => p.id === doc.active)
      ? doc.active
      : pages[Math.min(idx, pages.length - 1)].id;
    commit({ ...doc, pages, active: nextActive });
    S("已删除 " + rmSet.size + " 页（可撤销）");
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
            keys = new Set(cur.filter((e) => chosenIds.has(e.id)).map(blockId));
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
    const k = Math.min(1, (pw - 48) / w, (ph - 48) / h);
    const { element, fileEntry } = createImageElement({
      svg,
      width: w * k,
      height: h * k,
      x: old?.x ?? (pw - w * k) / 2,
      y: old?.y ?? (ph - h * k) / 2,
      metadata: { excalimath_latex: tex, excalimath_type: "equation" },
    });
    const e = { ...element, url: fileEntry.dataURL };
    e.x = Math.max(0, Math.min(e.x, pw - e.width));
    e.y = Math.max(0, Math.min(e.y, ph - e.height));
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
    setFormulaEdit({
      initial: e?.customData?.excalimath_latex || "",
      target: e || null,
    });
  }

  function point(e) {
    const rect = surface.current.getBoundingClientRect();
    return [
      Math.max(0, Math.min(pw, ((e.clientX - rect.left) * pw) / rect.width)),
      Math.max(0, Math.min(ph, ((e.clientY - rect.top) * ph) / rect.height)),
      e.pressure || 0.5,
    ];
  }

  function clearLive() {
    const c = live.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.restore();
  }

  function hitResizeHandle(x, y) {
    if (sel.length !== 1 || sel[0].locked || sel[0].type !== "image" || !bounds)
      return null;
    const rad = Math.max(10, 14 / scale);
    const corners = [
      ["nw", bounds.x, bounds.y],
      ["ne", bounds.x + bounds.width, bounds.y],
      ["sw", bounds.x, bounds.y + bounds.height],
      ["se", bounds.x + bounds.width, bounds.y + bounds.height],
    ];
    for (const [name, hx, hy] of corners) {
      if (Math.hypot(x - hx, y - hy) <= rad) return name;
    }
    return null;
  }

  function start(e) {
    if (e.pointerType === "pen") lastPenAt.current = Date.now();
    if (e.pointerType === "touch") {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size === 2) {
        // Two-finger pinch zoom: cancel any recent accidental 1-finger touch stroke
        if (gesture.current?.pointerType === "touch") {
          cancelAnimationFrame(gesture.current.frame);
          gesture.current = null;
          clearLive();
          setWriting(false);
        }
        const [p1, p2] = [...touches.current.values()];
        pinch.current = {
          dist0: Math.max(10, Math.hypot(p1.x - p2.x, p1.y - p2.y)),
          zoom0: userZoom,
        };
        return;
      }
      // Palm rejection: ignore large touch areas or touches immediately following pen input
      if (
        prefs.penOnly ||
        Date.now() - lastPenAt.current < 700 ||
        e.width > 36 ||
        e.height > 36
      )
        return;
    }

    if (pinch.current || gesture.current || tool === "hand") return;
    const penEraser =
      e.pointerType === "pen" && (e.buttons === 32 || e.button === 5);
    if (!penEraser && e.button !== 0) return;

    // Cancel pending debounced save so active stroke doesn't contend with IDB
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }

    const [x, y, f] = point(e);
    if (!penEraser && ["lasso", "rect"].includes(tool)) {
      const corner = hitResizeHandle(x, y);
      if (corner) {
        surface.current.setPointerCapture(e.pointerId);
        const target = sel[0];
        const anchorX = corner.includes("w")
          ? target.x + target.width
          : target.x;
        const anchorY = corner.includes("n")
          ? target.y + target.height
          : target.y;
        gesture.current = {
          id: e.pointerId,
          pointerType: e.pointerType,
          pts: [[x, y, f]],
          mode: "resize",
          corner,
          snap: !noSnap
            ? new DragSnap(
                page.items,
                ids,
                layoutPrefs(),
                { x: 0, y: 0, width: pw, height: ph },
                pageGuides,
              )
            : null,
          bypass: e.altKey,
          orig: {
            x: target.x,
            y: target.y,
            width: target.width,
            height: target.height,
          },
          anchor: [anchorX, anchorY],
          box: {
            x: target.x,
            y: target.y,
            width: target.width,
            height: target.height,
          },
        };
        preview();
        return;
      }
      const hit = page.items.findLast(
        (i) =>
          (i.customData?.mathObject ||
            i.customData?.videoFrame ||
            i.customData?.geogebra) &&
          x >= i.x &&
          y >= i.y &&
          x <= i.x + i.width &&
          y <= i.y + i.height,
      );
      if (hit && !ids.includes(hit.id)) {
        I(
          page.items
            .filter((el) => blockId(el) === blockId(hit))
            .map((el) => el.id),
        );
        return;
      }
    }

    const moving =
      !penEraser &&
      !sel.some((el) => el.locked) &&
      bounds &&
      x >= bounds.x - 6 &&
      x <= bounds.x + bounds.width + 6 &&
      y >= bounds.y - 6 &&
      y <= bounds.y + bounds.height + 6;
    surface.current.setPointerCapture(e.pointerId);
    if (!moving) I([]);
    const activeMode = penEraser ? "pixel" : moving ? "move" : tool;
    setWriting(true);
    gesture.current = {
      id: e.pointerId,
      pointerType: e.pointerType,
      pts: [[x, y, f]],
      snap:
        moving && !noSnap
          ? new DragSnap(
              page.items,
              ids,
              layoutPrefs(),
              { x: 0, y: 0, width: pw, height: ph },
              pageGuides,
            )
          : null,
      bypass: e.altKey,
      mode: activeMode,
      sim: e.pointerType !== "pen",
      delta: [0, 0],
    };
    preview();
  }

  function preview() {
    const g = gesture.current;
    if (!g || !live.current) return;
    const pts = g.pts,
      [x, y] = pts[0],
      [u, v] = pts.at(-1);
    const c = live.current,
      ctx = c.getContext("2d");
    ctx.setTransform(c.width / pw, 0, 0, c.height / ph, 0, 0);
    ctx.clearRect(0, 0, pw, ph);

    if (["pen", "marker"].includes(g.mode)) {
      const m = g.mode === "marker" ? "marker" : "pen";
      const poly = outline({
        points: pts.map(([a, b]) => [a, b]),
        pressures: pts.map(([, , pr]) => pr),
        strokeWidth: prefs[m + "Width"],
        opacity: m === "marker" ? 36 : 100,
        simulatePressure: g.sim,
      });
      drawOutlinePolygon(ctx, poly, prefs[m], m === "marker" ? 0.36 : 1);
      return;
    }

    ctx.strokeStyle = "#2065ce";
    ctx.lineWidth = 1.4 / scale;
    ctx.setLineDash([5 / scale, 3 / scale]);
    if (g.mode === "resize") {
      const [ax, ay] = g.anchor;
      const dx = g.corner.includes("w") ? ax - u : u - ax;
      const dy = g.corner.includes("n") ? ay - v : v - ay;
      const ratio = g.orig.width / Math.max(1, g.orig.height);
      const rawW = Math.max(16, dx, dy * ratio);
      const pageBox = { x: 0, y: 0, width: pw, height: ph };
      const res = g.snap
        ? g.snap.snapResize(
            g.orig,
            rawW,
            rawW / ratio,
            scale,
            g.corner,
            g.bypass || g.pts.length === 1,
          )
        : (() => {
            const maxW = g.corner.includes("w") ? ax : pw - ax;
            const maxH = g.corner.includes("n") ? ay : ph - ay;
            const w = Math.min(rawW, maxW, maxH * ratio);
            const h = w / ratio;
            return {
              x: g.corner.includes("w") ? ax - w : ax,
              y: g.corner.includes("n") ? ay - h : ay,
              width: w,
              height: h,
              guides: [],
            };
          })();
      g.box = { x: res.x, y: res.y, width: res.width, height: res.height };
      ctx.strokeRect(res.x, res.y, res.width, res.height);
      if (res.guides.length || pageGuides.length) {
        paintGuides(ctx, scale, res, res, pageBox, pageGuides);
      }
    } else if (g.mode === "move") {
      const dx = Math.max(
          -bounds.x,
          Math.min(pw - bounds.width - bounds.x, u - x),
        ),
        dy = Math.max(-bounds.y, Math.min(ph - bounds.height - bounds.y, v - y));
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
      if (result)
        paintGuides(
          ctx,
          scale,
          result,
          bounds,
          { x: 0, y: 0, width: pw, height: ph },
          pageGuides,
        );
    } else if (g.mode === "rect") ctx.strokeRect(x, y, u - x, v - y);
    else if (g.mode === "lasso") {
      ctx.beginPath();
      for (const [a, b] of pts) ctx.lineTo(a, b);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(u, v, prefs.eraserRadius / scale, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffffb0";
      ctx.fill();
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  function drag(e) {
    if (e.pointerType === "touch" && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch.current && touches.current.size === 2) {
        const [p1, p2] = [...touches.current.values()];
        const dist = Math.max(10, Math.hypot(p1.x - p2.x, p1.y - p2.y));
        const nextZoom = Math.max(
          0.4,
          Math.min(4, pinch.current.zoom0 * (dist / pinch.current.dist0)),
        );
        setUserZoom(nextZoom);
        return;
      }
    }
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
    if (e.pointerType === "touch") {
      touches.current.delete(e.pointerId);
      if (touches.current.size < 2) pinch.current = null;
    }
    const g = gesture.current;
    if (g?.id !== e.pointerId) return;
    drag(e);
    cancelAnimationFrame(g.frame);
    preview();
    gesture.current = null;
    setWriting(false);
    clearLive();
    if (e.type === "pointercancel" || e.type === "lostpointercapture") return;
    const pts = g.pts;
    try {
      if (["pen", "marker"].includes(g.mode)) {
        const m = g.mode === "marker" ? "marker" : "pen";
        const item = stroke(pts, {
          strokeWidth: prefs[m + "Width"],
          strokeColor: prefs[m],
          opacity: m === "marker" ? 36 : 100,
          simulatePressure: g.sim,
        });
        change({ items: [...page.items, item] }, [], true);
      } else if (g.mode === "resize") {
        const target = sel[0];
        if (target && g.box) {
          change(
            {
              items: page.items.map((el) =>
                el.id === target.id ? modify(el, g.box) : el,
              ),
            },
            [target.id],
          );
        }
      } else if (g.mode === "move") {
        const [dx, dy] = g.delta;
        if (dx || dy)
          change(
            {
              items: page.items.map((el) =>
                ids.includes(el.id)
                  ? modify(el, { x: el.x + dx, y: el.y + dy })
                  : el,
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
        const hitCount = applyTool(api, range, {
          mode,
          radius: prefs.eraserRadius / scale,
          filter: ["pixel", "stroke"].includes(mode) ? "ink" : "all",
          layer: "all",
          contain: false,
        });
        if (
          prefs.eraserBack &&
          ["pixel", "stroke"].includes(mode) &&
          hitCount > 0 &&
          tool !== "pen"
        ) {
          T("pen");
        }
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
        formulaEdit ||
        calcOpen ||
        geoSession ||
        editingTitle ||
        busy ||
        gesture.current ||
        e.target.matches("input,textarea,select")
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
        e.preventDefault();
        undo(e.shiftKey);
      } else if ((e.ctrlKey || e.metaKey) && e.code === "KeyY") {
        e.preventDefault();
        undo(true);
      } else if (e.ctrlKey && e.shiftKey && e.code === "KeyM") {
        e.preventDefault();
        recognize();
      } else if (e.key === "PageDown" || e.key === "PageUp") {
        e.preventDefault();
        go(doc.pages[idx + (e.key === "PageDown" ? 1 : -1)]);
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        sel.length > 0 &&
        !sel.some((el) => el.locked)
      ) {
        e.preventDefault();
        change({ items: page.items.filter((el) => !ids.includes(el.id)) });
      } else if (e.key === "Escape") {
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
    await flushSave();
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

  if (!page) return <p className="boot-msg">{error || "正在打开笔记…"}</p>;

  const tools = [
    ["pen", "钢笔", PenLine],
    ["marker", "荧光笔", Highlighter],
    ["stroke", "整笔擦", Eraser],
    ["pixel", "局部擦", Eraser],
    ["lasso", "自由套索", Lasso],
    ["rect", "框选", Maximize],
    ["hand", "滚动", Hand],
  ];

  const geoSel =
    sel.length === 1 && sel[0]?.customData?.geogebra?.schema === 1
      ? sel[0]
      : null;

  function openCalc(seed = null) {
    setCalcSeed(seed);
    setCalcOpen(true);
  }

  const hasPdfPages = doc.pages.some((p) => p.source);
  const subjects = [
    "全部",
    ...new Set(list.map((b) => b.subject).filter(Boolean)),
  ];
  const filteredBooks = list.filter((b) => {
    if (shelfSubject !== "全部" && b.subject !== shelfSubject) return false;
    if (
      shelfQuery.trim() &&
      !(b.title + " " + (b.subject || ""))
        .toLowerCase()
        .includes(shelfQuery.trim().toLowerCase())
    )
      return false;
    return true;
  });

  return (
    <div className={prefs.lefty ? "a4-root lefty" : "a4-root"}>
      <header className="top">
        <div className="group">
          <Switch
            paper
            busy={busy || dirty || status === "正在保存" || status === "保存失败"}
          />
          <Objects
            api={api}
            surface={surface}
            select={select}
            pages={doc.pages}
            notebook={{
              book: doc,
              page,
              pageBox: { x: 0, y: 0, width: pw, height: ph },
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
                L(await shelf(true));
                setConfirmDelBook("");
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
          {editingTitle ? (
            <form
              className="name-edit"
              onSubmit={(e) => {
                e.preventDefault();
                const t = titleDraft.trim();
                if (t && t !== doc.title) commit({ ...doc, title: t.slice(0, 60) });
                setEditingTitle(false);
              }}
            >
              <input
                autoFocus
                aria-label="编辑笔记名称"
                maxLength={60}
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  const t = titleDraft.trim();
                  if (t && t !== doc.title) commit({ ...doc, title: t.slice(0, 60) });
                  setEditingTitle(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setEditingTitle(false);
                }}
              />
            </form>
          ) : (
            <button
              type="button"
              className="name"
              title="点击修改笔记标题"
              onClick={() => {
                setTitleDraft(doc.title);
                setEditingTitle(true);
              }}
            >
              {doc.title}
            </button>
          )}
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
            onClick={() => run(() => exportPdf(doc, S, { mode: exportMode }))}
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
                await reset(await fromPdf(f));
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
              max="8"
              value={prefs.penWidth}
              onChange={(e) => K({ ...prefs, penWidth: +e.target.value })}
            />
          </label>
          <div className="preset-widths">
            {[1, 2, 3, 4, 6].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={prefs.penWidth === n}
                onClick={() => K({ ...prefs, penWidth: n })}
              >
                {n}
              </button>
            ))}
            <input
              type="color"
              aria-label="自定义钢笔颜色"
              value={prefs.pen}
              onChange={(e) => {
                K({ ...prefs, pen: e.target.value });
                select("pen");
              }}
            />
          </div>
          <label>
            荧光笔粗细 {prefs.markerWidth}
            <input
              type="range"
              min="4"
              max="20"
              value={prefs.markerWidth}
              onChange={(e) => K({ ...prefs, markerWidth: +e.target.value })}
            />
          </label>
          <label>
            橡皮直径 {prefs.eraserRadius}
            <input
              type="range"
              min="6"
              max="40"
              value={prefs.eraserRadius}
              onChange={(e) => K({ ...prefs, eraserRadius: +e.target.value })}
            />
          </label>
          <label>
            擦除后自动回笔
            <input
              type="checkbox"
              checked={prefs.eraserBack}
              onChange={(e) => K({ ...prefs, eraserBack: e.target.checked })}
            />
          </label>
          <label>
            仅用触控笔书写
            <input
              type="checkbox"
              checked={prefs.penOnly}
              onChange={(e) => K({ ...prefs, penOnly: e.target.checked })}
            />
          </label>
          <label>
            左手布局
            <input
              type="checkbox"
              checked={prefs.lefty}
              onChange={(e) => K({ ...prefs, lefty: e.target.checked })}
            />
          </label>
          <label>
            显示标尺与辅助线
            <input
              type="checkbox"
              checked={prefs.showRulers}
              onChange={(e) => K({ ...prefs, showRulers: e.target.checked })}
            />
          </label>
          <label>
            界面主题
            <select
              aria-label="界面主题"
              value={prefs.theme}
              onChange={(e) => K({ ...prefs, theme: e.target.value })}
            >
              <option value="system">跟随系统</option>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
          </label>
          <label>
            导出 PDF 模式
            <select
              aria-label="导出 PDF 模式"
              value={exportMode}
              onChange={(e) => setExportMode(e.target.value)}
            >
              <option value="annotated">含批注（保留原卷矢量）</option>
              <option value="original">仅原卷 PDF</option>
              <option value="ink">仅批注（透明白纸）</option>
              <option value="hand">仅手写笔迹</option>
            </select>
          </label>
          {!page.source && (
            <>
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
              <label>
                页面规格
                <select
                  aria-label="页面规格"
                  value={page.format || "A4"}
                  onChange={(e) => change({ format: e.target.value })}
                >
                  {Object.keys(formats).map((fmt) => (
                    <option key={fmt}>{fmt}</option>
                  ))}
                </select>
              </label>
              <label>
                横向页面
                <input
                  type="checkbox"
                  checked={!!page.landscape}
                  onChange={(e) => change({ landscape: e.target.checked })}
                />
              </label>
            </>
          )}
          <div className="settings-actions">
            <button
              type="button"
              onClick={() => {
                O(false);
                run(() => exportA4MathNote(doc));
              }}
            >
              导出 .mathnote 笔记包
            </button>
            <button type="button" onClick={() => O(false)}>
              完成
            </button>
          </div>
        </section>
      )}

      <div className="workspace">
        {rail && (
          <aside>
            <div className="row">
              <strong>页面 · {doc.pages.length}</strong>
              <div className="row-actions">
                <Btn
                  name="页面总览"
                  icon={GalleryVerticalEnd}
                  onClick={() => {
                    setOverviewSel([]);
                    M("overview");
                  }}
                />
                <Btn name="关闭导航" icon={X} onClick={() => R(false)} />
              </div>
            </div>
            <div className="rail-tabs">
              <button
                type="button"
                aria-pressed={!railStars}
                onClick={() => setRailStars(false)}
              >
                全部
              </button>
              <button
                type="button"
                aria-pressed={railStars}
                onClick={() => setRailStars(true)}
              >
                书签
              </button>
            </div>
            {hasPdfPages && (
              <form
                className="rail-search"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!pdfQuery.trim()) {
                    setPdfHits([]);
                    return;
                  }
                  setSearchingPdf(true);
                  searchPdfText(doc, pdfQuery)
                    .then((hits) => {
                      setPdfHits(hits);
                      if (hits[0]) {
                        const target = doc.pages[hits[0].index];
                        if (target) go(target);
                      } else S("未找到匹配文本");
                    })
                    .catch((err) => E(err.message))
                    .finally(() => setSearchingPdf(false));
                }}
              >
                <input
                  type="search"
                  aria-label="搜索 PDF 文本"
                  placeholder="搜索 PDF 文本"
                  value={pdfQuery}
                  onChange={(e) => setPdfQuery(e.target.value)}
                />
                <Btn
                  name="查找"
                  type="submit"
                  icon={Search}
                  disabled={searchingPdf}
                />
              </form>
            )}
            {pdfHits.length > 0 && (
              <div className="rail-hits">
                <span>命中 {pdfHits.length} 页：</span>
                {pdfHits.slice(0, 8).map((h) => (
                  <button
                    key={h.pageId}
                    type="button"
                    onClick={() => go(doc.pages[h.index])}
                  >
                    P{h.index + 1}
                  </button>
                ))}
              </div>
            )}
            <VirtualPages
              pages={doc.pages}
              activePage={page}
              filterStar={railStars}
              pageHits={pdfHits}
              bgNonce={bgNonce}
              onSelect={go}
            />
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
              <Btn
                name="旋转页"
                icon={RotateCw}
                onClick={() => rotatePage([page])}
              />
              <Btn name="复制页" icon={Copy} onClick={() => add(true)} />
              <Btn
                name="删除页"
                icon={Trash2}
                disabled={doc.pages.length === 1}
                onClick={() => remove([page])}
              />
            </div>
          </aside>
        )}

        <div
          className="stage"
          ref={area}
          onPointerDown={() => O(false)}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              const next = Math.max(
                0.4,
                Math.min(4, userZoom * (e.deltaY < 0 ? 1.1 : 0.9)),
              );
              setUserZoom(next);
            }
          }}
        >
          <div
            className="page"
            ref={surface}
            data-pw={pw}
            style={{
              width: pw * scale,
              height: ph * scale,
              touchAction:
                prefs.penOnly || tool === "hand" ? "pan-x pan-y" : "none",
            }}
            onPointerDown={start}
            onPointerMove={drag}
            onPointerUp={end}
            onPointerCancel={end}
            onLostPointerCapture={end}
          >
            <Page page={page} key={page.id} scale={scale} bgNonce={bgNonce}>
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
              {sel.length === 1 &&
                !sel[0].locked &&
                sel[0].type === "image" &&
                bounds &&
                [
                  [bounds.x - 4, bounds.y - 4],
                  [bounds.x + bounds.width + 4, bounds.y - 4],
                  [bounds.x - 4, bounds.y + bounds.height + 4],
                  [bounds.x + bounds.width + 4, bounds.y + bounds.height + 4],
                ].map(([hx, hy], hi) => {
                  const hs = Math.max(8, 10 / scale);
                  return (
                    <rect
                      key={hi}
                      x={hx - hs / 2}
                      y={hy - hs / 2}
                      width={hs}
                      height={hs}
                      rx={2 / scale}
                      fill="#ffffff"
                      stroke="#2065ce"
                      strokeWidth={1.6 / scale}
                    />
                  );
                })}
            </Page>
            <canvas ref={live} width={1250} height={1768} />
            {prefs.showRulers && (
              <>
                <div
                  className="ruler-top"
                  title="向下拖出水平参考线"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const gid = uid();
                    const rect = surface.current.getBoundingClientRect();
                    const updatePos = (ev) => {
                      const pos = Math.max(
                        4,
                        Math.min(ph - 4, ((ev.clientY - rect.top) * ph) / rect.height),
                      );
                      updatePageGuides((cur) => [
                        ...cur.filter((g) => g.id !== gid),
                        { id: gid, axis: "y", pos },
                      ]);
                    };
                    updatePos(e);
                    const up = () => {
                      window.removeEventListener("pointermove", updatePos);
                      window.removeEventListener("pointerup", up);
                    };
                    window.addEventListener("pointermove", updatePos);
                    window.addEventListener("pointerup", up);
                  }}
                />
                <div
                  className="ruler-left"
                  title="向右拖出垂直参考线"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const gid = uid();
                    const rect = surface.current.getBoundingClientRect();
                    const updatePos = (ev) => {
                      const pos = Math.max(
                        4,
                        Math.min(pw - 4, ((ev.clientX - rect.left) * pw) / rect.width),
                      );
                      updatePageGuides((cur) => [
                        ...cur.filter((g) => g.id !== gid),
                        { id: gid, axis: "x", pos },
                      ]);
                    };
                    updatePos(e);
                    const up = () => {
                      window.removeEventListener("pointermove", updatePos);
                      window.removeEventListener("pointerup", up);
                    };
                    window.addEventListener("pointermove", updatePos);
                    window.addEventListener("pointerup", up);
                  }}
                />
                {pageGuides.map((g) => (
                  <div
                    key={g.id}
                    className={"ruler-guide " + g.axis}
                    title="拖动调整 · 双击删除参考线"
                    style={
                      g.axis === "x"
                        ? { left: (g.pos / pw) * 100 + "%" }
                        : { top: (g.pos / ph) * 100 + "%" }
                    }
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const rect = surface.current.getBoundingClientRect();
                      const moveGuide = (ev) => {
                        const pos =
                          g.axis === "x"
                            ? Math.max(4, Math.min(pw - 4, ((ev.clientX - rect.left) * pw) / rect.width))
                            : Math.max(4, Math.min(ph - 4, ((ev.clientY - rect.top) * ph) / rect.height));
                        updatePageGuides((cur) =>
                          cur.map((item) =>
                            item.id === g.id ? { ...item, pos } : item,
                          ),
                        );
                      };
                      const up = () => {
                        window.removeEventListener("pointermove", moveGuide);
                        window.removeEventListener("pointerup", up);
                      };
                      window.addEventListener("pointermove", moveGuide);
                      window.addEventListener("pointerup", up);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      updatePageGuides((cur) =>
                        cur.filter((item) => item.id !== g.id),
                      );
                    }}
                  />
                ))}
              </>
            )}
            {missingBanner && (
              <div
                className="missing-pdf-bar"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <span>此设备缺少原 PDF 文件，可重新关联恢复清晰背景</span>
                <label className="relink-btn">
                  重新关联原 PDF
                  <input
                    hidden
                    type="file"
                    accept="application/pdf"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (!f) return;
                      const maxN = Math.max(
                        1,
                        ...doc.pages
                          .filter((p) => p.source === missingBanner)
                          .map((p) => p.n || 1),
                      );
                      run(async () => {
                        await relinkPdf(missingBanner, f, maxN);
                        setMissingBanner("");
                        setBgNonce((n) => n + 1);
                        S("已重新关联 PDF 原件");
                      });
                    }}
                  />
                </label>
              </div>
            )}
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
          <button type="button" onClick={() => R(!rail)}>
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
            name="缩小视图"
            icon={ZoomOut}
            onClick={() => setUserZoom((z) => Math.max(0.4, z * 0.85))}
          />
          <button
            type="button"
            className="zoom-reset"
            title="重置缩放"
            onClick={() => {
              F("page");
              setUserZoom(1);
            }}
          >
            {Math.round(scale * 100)}%
          </button>
          <Btn
            name="放大视图"
            icon={ZoomIn}
            onClick={() => setUserZoom((z) => Math.min(4, z * 1.15))}
          />
          <Btn
            name="适宽"
            icon={MoveHorizontal}
            on={fit === "width"}
            onClick={() => {
              F(fit === "page" ? "width" : "page");
              setUserZoom(1);
            }}
          />
        </div>
        <div className="group">
          {sel.length > 0 && (
            <button
              type="button"
              aria-pressed={noSnap}
              onClick={() => pauseSnap(!noSnap)}
            >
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
          <Btn
            name="插入公式"
            icon={SquareFunction}
            onClick={() => setFormulaEdit({ initial: "", target: null })}
          />
          {calcReady && (
            <Btn
              name="SymPy 计算"
              icon={Calculator}
              onClick={() => {
                const latex =
                  sel.length === 1 ? sel[0]?.customData?.excalimath_latex : "";
                openCalc(
                  latex
                    ? {
                        expr: latex,
                        op: latex.includes("aligned") ? "steps" : "simplify",
                      }
                    : null,
                );
              }}
            />
          )}
          {geoOrigin && (
            <Btn
              name={geoSel ? "编辑构造" : "GeoGebra"}
              icon={Compass}
              onClick={() => setGeoSession({ item: geoSel || null })}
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
        <span className="size">
          {Math.round(pw / mm)} × {Math.round(ph / mm)} mm
        </span>
      </footer>

      {mer && (
        <Mer
          api={api}
          initial={mer}
          standalone
          renderFormula={formula}
          onCalc={calcReady ? (detail) => openCalc(detail) : null}
          onClose={() => A("")}
          onInsert={put}
        />
      )}

      {formulaEdit && (
        <FormulaModal
          initial={formulaEdit.initial}
          editing={!!formulaEdit.target}
          renderFormula={formula}
          onCalc={
            calcReady
              ? (tex) =>
                  openCalc({
                    expr: tex,
                    op: tex.includes("aligned") ? "steps" : "simplify",
                  })
              : null
          }
          onClose={() => setFormulaEdit(null)}
          onConfirm={(tex, svg, w, h) => {
            put(tex, svg, w, h, formulaEdit.target);
            setFormulaEdit(null);
          }}
        />
      )}

      {calcOpen && calcReady && (
        <div
          className="veil"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") setCalcOpen(false);
          }}
        >
          <section
            className="a4-calc-modal"
            role="dialog"
            aria-label="SymPy 符号计算"
            aria-modal="true"
          >
            <div className="row">
              <h2>SymPy 符号计算</h2>
              <Btn name="关闭" icon={X} onClick={() => setCalcOpen(false)} />
            </div>
            <Suspense fallback={<p>正在加载 SymPy 面板…</p>}>
              <Calc
                key={JSON.stringify(calcSeed || {})}
                endpoint="/api/calc"
                renderFormula={formula}
                seed={calcSeed}
                onPlot={
                  geoOrigin
                    ? (expr) => {
                        setCalcOpen(false);
                        setGeoSession({ plot: expr, item: null });
                      }
                    : null
                }
                insert={(tex, svg, w, h) => {
                  put(tex, svg, w, h);
                  setCalcOpen(false);
                }}
              />
            </Suspense>
          </section>
        </div>
      )}

      {geoOrigin && (geoSession || geoSel) && (
        <Suspense fallback={null}>
          <GeoAdapter
            geoOrigin={geoOrigin}
            api={api}
            surface={surface}
            page={page}
            pw={pw}
            ph={ph}
            selectedItem={geoSel}
            session={geoSession}
            onCloseSession={() => setGeoSession(null)}
            onOpenEdit={(item) => setGeoSession({ item })}
            onToggleLock={(item) => {
              const cur = apiRef.current.page;
              if (!cur) return;
              apiRef.current.change(
                {
                  items: cur.items.map((el) =>
                    el.id === item.id ? modify(el, { locked: !el.locked }) : el,
                  ),
                },
                [item.id],
              );
            }}
            onCommit={(updated, replaceId) => {
              const cur = apiRef.current.page;
              if (!cur) return updated;
              const nextItems = replaceId
                ? cur.items.map((el) => (el.id === replaceId ? updated : el))
                : [...cur.items, updated];
              apiRef.current.change({ items: nextItems }, [updated.id]);
              T("rect");
              return updated;
            }}
          />
        </Suspense>
      )}

      {modal === "shelf" && (
        <div
          className="veil"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") M("");
          }}
        >
          <section className="shelf" role="dialog" aria-label="笔记书架">
            <div className="row">
              <h2>我的 A4 笔记</h2>
              <Btn name="关闭" icon={X} onClick={() => M("")} />
            </div>

            <div className="shelf-tools">
              <input
                type="search"
                aria-label="搜索笔记"
                placeholder="搜索笔记名称或科目"
                value={shelfQuery}
                onChange={(e) => setShelfQuery(e.target.value)}
              />
              <label className="import-note-btn">
                导入 .mathnote
                <input
                  hidden
                  type="file"
                  accept=".mathnote"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f)
                      run(async () => {
                        S("正在导入笔记包…");
                        await reset(await importA4MathNote(f));
                      });
                  }}
                />
              </label>
            </div>

            {subjects.length > 1 && (
              <div className="shelf-chips">
                {subjects.map((sub) => (
                  <button
                    key={sub}
                    type="button"
                    aria-pressed={shelfSubject === sub}
                    onClick={() => setShelfSubject(sub)}
                  >
                    {sub}
                  </button>
                ))}
              </div>
            )}

            <form
              className="shelf-new"
              onSubmit={(e) => {
                e.preventDefault();
                const name =
                  newBookName.trim() || "笔记 " + (list.length + 1);
                const created = book(name, [sheet()], {
                  subject: newBookSubject.trim(),
                });
                setNewBookName("");
                setNewBookSubject("");
                run(() => reset(created));
              }}
            >
              <input
                placeholder="新笔记名称（留空自动编号）"
                aria-label="新笔记名称"
                value={newBookName}
                maxLength={60}
                onChange={(e) => setNewBookName(e.target.value)}
              />
              <input
                placeholder="科目（可选）"
                aria-label="科目"
                value={newBookSubject}
                maxLength={24}
                onChange={(e) => setNewBookSubject(e.target.value)}
              />
              <button className="new" type="submit">
                ＋ 新建笔记
              </button>
            </form>

            <div className="shelf-list">
              {filteredBooks.map((b) => (
                <div key={b.id} className="shelf-row">
                  {editingBookId === b.id ? (
                    <form
                      className="shelf-edit-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const nextTitle = editBookTitle.trim() || b.title;
                        const nextSub = editBookSubject.trim();
                        run(async () => {
                          await updateCatalogMeta(b.id, {
                            title: nextTitle,
                            subject: nextSub,
                          });
                          if (doc.id === b.id) {
                            D({ ...doc, title: nextTitle, subject: nextSub });
                          }
                          L(await shelf(true));
                          setEditingBookId("");
                        });
                      }}
                    >
                      <input
                        value={editBookTitle}
                        aria-label="修改标题"
                        onChange={(e) => setEditBookTitle(e.target.value)}
                      />
                      <input
                        value={editBookSubject}
                        placeholder="科目"
                        aria-label="修改科目"
                        onChange={(e) => setEditBookSubject(e.target.value)}
                      />
                      <button type="submit">保存</button>
                      <button
                        type="button"
                        onClick={() => setEditingBookId("")}
                      >
                        取消
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="shelf-open"
                        onClick={() => run(async () => reset(await load(b.id)))}
                      >
                        <span>
                          {b.pinned ? "📌 " : ""}
                          {b.title}
                          {b.subject ? (
                            <em className="shelf-tag">{b.subject}</em>
                          ) : null}
                        </span>
                        <small>{b.count} 页</small>
                      </button>
                      <Btn
                        name={b.pinned ? "取消置顶" : "置顶"}
                        icon={Pin}
                        on={!!b.pinned}
                        onClick={() =>
                          run(async () => {
                            await updateCatalogMeta(b.id, {
                              pinned: !b.pinned,
                            });
                            L(await shelf(true));
                          })
                        }
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBookId(b.id);
                          setEditBookTitle(b.title);
                          setEditBookSubject(b.subject || "");
                        }}
                      >
                        改名
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          run(async () => {
                            const full = b.id === doc.id ? doc : await load(b.id);
                            await exportA4MathNote(full);
                          })
                        }
                      >
                        备份
                      </button>
                      {list.length > 1 &&
                        (confirmDelBook === b.id ? (
                          <button
                            type="button"
                            className="danger"
                            onClick={() =>
                              run(async () => {
                                await deleteBook(b.id);
                                const nextList = await shelf(true);
                                L(nextList);
                                setConfirmDelBook("");
                                if (b.id === doc.id && nextList[0]) {
                                  await reset(await load(nextList[0].id));
                                }
                              })
                            }
                          >
                            确认删除
                          </button>
                        ) : (
                          <Btn
                            name="删除笔记"
                            icon={Trash2}
                            onClick={() => setConfirmDelBook(b.id)}
                          />
                        ))}
                    </>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {modal === "overview" && (
        <div
          className="veil"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") M("");
          }}
        >
          <section className="overview-modal" role="dialog" aria-label="页面总览">
            <div className="row">
              <h2>
                页面总览 · {doc.pages.length} 页
                {overviewSel.length ? "（已选 " + overviewSel.length + " 页）" : ""}
              </h2>
              <div className="overview-actions">
                <button
                  type="button"
                  onClick={() =>
                    setOverviewSel(
                      overviewSel.length === doc.pages.length
                        ? []
                        : doc.pages.map((p) => p.id),
                    )
                  }
                >
                  {overviewSel.length === doc.pages.length ? "取消全选" : "全选"}
                </button>
                <button
                  type="button"
                  disabled={!overviewSel.length}
                  onClick={() => {
                    const chosen = doc.pages.filter((p) =>
                      overviewSel.includes(p.id),
                    );
                    if (chosen.length) rotatePage(chosen);
                  }}
                >
                  旋转 90°
                </button>
                <button
                  type="button"
                  disabled={
                    !overviewSel.length ||
                    overviewSel.length >= doc.pages.length
                  }
                  onClick={() => {
                    const chosen = doc.pages.filter((p) =>
                      overviewSel.includes(p.id),
                    );
                    remove(chosen);
                    setOverviewSel([]);
                  }}
                >
                  删除所选
                </button>
                <button
                  type="button"
                  disabled={!overviewSel.length}
                  onClick={() => {
                    const idxs = doc.pages
                      .map((p, i) => (overviewSel.includes(p.id) ? i : -1))
                      .filter((i) => i >= 0);
                    M("");
                    run(() => exportPdf(doc, S, { mode: exportMode, indices: idxs }));
                  }}
                >
                  导出所选 PDF
                </button>
                <button
                  type="button"
                  disabled={!overviewSel.length}
                  onClick={() => {
                    const idxs = doc.pages
                      .map((p, i) => (overviewSel.includes(p.id) ? i : -1))
                      .filter((i) => i >= 0);
                    M("");
                    run(() => exportA4MathNote(doc, idxs));
                  }}
                >
                  导出所选 .mathnote
                </button>
                <Btn name="关闭总览" icon={X} onClick={() => M("")} />
              </div>
            </div>

            <div className="overview-insert">
              <span>插入异形/定制页：</span>
              <select
                aria-label="新页纸张尺寸"
                value={pageSpec.format}
                onChange={(e) =>
                  setPageSpec((s) => ({ ...s, format: e.target.value }))
                }
              >
                {Object.keys(formats).map((fmt) => (
                  <option key={fmt}>{fmt}</option>
                ))}
              </select>
              {pageSpec.format === "自定义" && (
                <>
                  <input
                    type="number"
                    min={40}
                    max={1200}
                    aria-label="自定义宽度 mm"
                    value={pageSpec.wMm}
                    onChange={(e) =>
                      setPageSpec((s) => ({
                        ...s,
                        wMm: Number(e.target.value) || 210,
                      }))
                    }
                  />
                  <span>×</span>
                  <input
                    type="number"
                    min={40}
                    max={1600}
                    aria-label="自定义高度 mm"
                    value={pageSpec.hMm}
                    onChange={(e) =>
                      setPageSpec((s) => ({
                        ...s,
                        hMm: Number(e.target.value) || 297,
                      }))
                    }
                  />
                  <span>mm</span>
                </>
              )}
              <select
                aria-label="新页底纹"
                value={pageSpec.paper}
                onChange={(e) =>
                  setPageSpec((s) => ({ ...s, paper: e.target.value }))
                }
              >
                {papers.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
              <label>
                <input
                  type="checkbox"
                  checked={pageSpec.landscape}
                  onChange={(e) =>
                    setPageSpec((s) => ({ ...s, landscape: e.target.checked }))
                  }
                />
                横向
              </label>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  add(false, pageSpec);
                  M("");
                }}
              >
                在当前页后插入
              </button>
            </div>

            <div className="overview-grid">
              {doc.pages.map((p, i) => {
                const sz = pageSize(p);
                const checked = overviewSel.includes(p.id);
                return (
                  <div
                    key={p.id}
                    className={"ov-card" + (p === page ? " current" : "")}
                  >
                    <label className="ov-check">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setOverviewSel((prev) =>
                            e.target.checked
                              ? [...prev, p.id]
                              : prev.filter((id) => id !== p.id),
                          )
                        }
                      />
                      第 {i + 1} 页
                    </label>
                    <button
                      type="button"
                      className="ov-thumb"
                      onClick={() => {
                        go(p);
                        M("");
                      }}
                    >
                      <Page page={p} small bgNonce={bgNonce} />
                    </button>
                    <small>
                      {p.source ? "PDF" : p.paper} · {sz.label}
                      {p.rotation ? " · " + p.rotation + "°" : ""}
                    </small>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {busy && (
        <div className="veil">
          <section>{status || "正在处理…"}</section>
        </div>
      )}

      {error && (
        <button type="button" role="alert" onClick={() => E("")}>
          {error}　×
        </button>
      )}
    </div>
  );
}

createRoot(document.getElementById("app")).render(<App />);
