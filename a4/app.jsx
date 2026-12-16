import { saveCustomTemplate } from "../src/geo/templates";
import "../src/design-system";
import "../src/chrome/chrome.css";
import "../src/chrome/overlays.css";
import { createA4EngineAdapter } from "../src/adapters/a4EngineAdapter";
import { StudioChromeProvider, useStudioChrome } from "../src/chrome/StudioChromeProvider";
import { TopIslands } from "../src/chrome/TopIslands";
import { FloatingToolDock } from "../src/chrome/FloatingToolDock";
import { CornerStatusPills } from "../src/chrome/CornerStatusPills";
import { FocusCapsule } from "../src/chrome/FocusCapsule";
import { SelectionContextBar } from "../src/chrome/SelectionContextBar";
import { BrushPaperPopover } from "../src/chrome/popovers/BrushPaperPopover";
import { ToolboxPopover } from "../src/chrome/popovers/ToolboxPopover";
import { MoreMenuPopover } from "../src/chrome/popovers/MoreMenuPopover";
import { InsertPopover } from "../src/chrome/popovers/InsertPopover";
import { EraserSubPopover, SelectSubPopover, ShapesSubPopover } from "../src/chrome/popovers/ToolSubPopovers";
import { latexToGeoGebra } from "../features/math/latexToGeoGebra";
import SettingsPanel from "../features/settings/SettingsPanel";
import { DragSnap, paintGuides } from "../layout/snap";
import { prefs as layoutPrefs, blockId } from "../layout/engine";
import Objects from "../sdk/Objects";
import Switch from "../studio/Switch";
import React, { Suspense, useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { get, set } from "idb-keyval";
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
  Shapes,
  ChartSpline,
  Focus,
  Minimize2,
  MoveUpRight,
  Minus,
  Circle,
  Square,
  Diamond,
  Type,
  Image as ImageIcon,
  FileImage,
  FlaskConical,
  Users,
  Bot,
} from "lucide-react";
import WorkspacePanel from "../orca/WorkspacePanel";
import {
  geometryPrimitivesToElements,
  computePrimitivesBounds,
  blobToDataUrl,
  measureImageUrl,
} from "../orca/actions";
import { plugins, validate, card as objectCard } from "../sdk/core";
import { storeFile } from "../sdk/media";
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
  duplicateBook,
  stroke,
  background,
  fromPdf,
  relinkPdf,
  searchPdfText,
  exportPdf,
  renderPageToPngDataUrl,
  exportPagePng,
  setWriting,
} from "./pages";
import { exportA4MathNote, importA4MathNote } from "./archive";
import { uid, mm, formats, papers, modify } from "../notebook/model";
import { applyTool } from "../notebook/ink";
import { createImageElement, svgToDataUrl } from "../src/core/elementFactory";
import { formula } from "./formula";
import { Mer } from "../Mer";
import FormulaModal from "./FormulaModal";
import { createA4Collab, parseRoomId } from "./collab";
import StatusPill from "../core/StatusPill";
import { setSaveSyncStatus } from "../core/status";
import { getFlags } from "../core/flags";
import { getV2Db } from "../core/db";
import { migrateLegacyIdbKeyval } from "../core/migrate";
import { createRevision, listRevisions } from "../core/history";
import {
  createMathObject,
  writeMathObjectToCustomData,
} from "../features/math/service";
import { parsePastedLatexBlocks } from "../features/math/latexDetect";
import {
  exportOfficialExcalidraw,
  importOfficialExcalidraw,
} from "../features/math/excalidrawExport";
import { initOfflineServiceWorker } from "../core/offline";
import { broadcastTabMessage, subscribeTabMessages } from "../features/sync/tabs";
import {
  enqueueOutboxOperation,
  getSyncConfig,
  runSyncCycle,
} from "../features/sync/engine";
const WorkspaceDataHub = React.lazy(() =>
  import("../features/sync/WorkspaceDataHub"),
);
import {
  SHAPE_TYPES,
  isShape,
  makeShapeElement,
  makeTextElement,
  measureTextBox,
  arrowHeadPoints,
  scaleElementToBox,
  drawShapeCanvas,
} from "./shapes";
import { draw as drawLibSvg, bounds as libBounds } from "../../MathLibrary/sources/preview.cjs";
import "../src/ui/library.css";
import "katex/dist/katex.min.css";
import "./paper.css";

const Calc = React.lazy(() => import("../calc/Calc"));
const GeoAdapter = React.lazy(() => import("./GeoAdapter"));
const GraphPanel = React.lazy(() =>
  import("../src/ui/GraphPanel").then((m) => ({ default: m.GraphPanel })),
);
const LibraryPanel = React.lazy(() =>
  import("../src/ui/LibraryPanel").then((m) => ({ default: m.LibraryPanel })),
);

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

function clonePageItems(items, targetPageId, dx = 0, dy = 0, pw = Infinity, ph = Infinity) {
  const groups = new Map();
  const remap = (g) => {
    if (!groups.has(g)) groups.set(g, uid());
    return groups.get(g);
  };
  return items.map((e) => {
    const nx = dx ? Math.max(0, Math.min(pw - (e.width || 0), e.x + dx)) : e.x;
    const ny = dy ? Math.max(0, Math.min(ph - (e.height || 0), e.y + dy)) : e.y;
    return {
      ...e,
      id: uid(),
      x: nx,
      y: ny,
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
                    pageId: targetPageId,
                  },
                }
              : {}),
          }
        : e.customData,
    };
  });
}

const Mark = React.memo(function Mark({ e }) {
  if (e.type === "freedraw") {
    return (
      <path
        fill={e.strokeColor}
        opacity={(e.opacity ?? 100) / 100}
        d={pathOf(e)}
        transform={"translate(" + e.x + " " + e.y + ")"}
      />
    );
  }
  if (e.type === "image") {
    return (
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
  }
  const w = e.width || 0;
  const h = e.height || 0;
  const op = (e.opacity ?? 100) / 100;
  const fg = e.strokeColor || "#192534";
  const bg =
    e.backgroundColor && e.backgroundColor !== "transparent"
      ? e.backgroundColor
      : "none";
  const sw = e.strokeWidth || 2;
  const dash = e.strokeStyle === "dashed" ? "6 5" : undefined;
  const rot = e.angle
    ? ` rotate(${(e.angle * 180) / Math.PI} ${w / 2} ${h / 2})`
    : "";
  const tf = `translate(${e.x} ${e.y})${rot}`;

  if (e.type === "rectangle") {
    return (
      <rect
        x={0}
        y={0}
        width={w}
        height={h}
        rx={e.roundness ? Math.min(8, w / 4, h / 4) : 0}
        transform={tf}
        stroke={fg}
        strokeWidth={sw}
        strokeDasharray={dash}
        fill={bg}
        opacity={op}
      />
    );
  }
  if (e.type === "ellipse") {
    return (
      <ellipse
        cx={w / 2}
        cy={h / 2}
        rx={Math.max(1, w / 2)}
        ry={Math.max(1, h / 2)}
        transform={tf}
        stroke={fg}
        strokeWidth={sw}
        strokeDasharray={dash}
        fill={bg}
        opacity={op}
      />
    );
  }
  if (e.type === "diamond") {
    return (
      <polygon
        points={`${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`}
        transform={tf}
        stroke={fg}
        strokeWidth={sw}
        strokeDasharray={dash}
        fill={bg}
        opacity={op}
      />
    );
  }
  if (e.type === "line" || e.type === "arrow") {
    const pts = e.points?.length >= 2 ? e.points : [[0, 0], [w, h]];
    const head =
      e.type === "arrow" && e.endArrowhead !== null
        ? arrowHeadPoints(pts, sw)
        : null;
    return (
      <g transform={tf} opacity={op}>
        <polyline
          points={pts.map((p) => p.join(",")).join(" ")}
          fill="none"
          stroke={fg}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {head && (
          <polygon
            points={head.map((p) => p.join(",")).join(" ")}
            fill={fg}
          />
        )}
      </g>
    );
  }
  if (e.type === "text") {
    const fs = e.fontSize || 20;
    const lh = e.lineHeight || 1.35;
    const lines = String(e.text || "").split(/\r?\n/);
    return (
      <text
        transform={tf}
        fill={fg}
        fontSize={fs}
        fontFamily='"PingFang SC","Microsoft YaHei",sans-serif'
        opacity={op}
      >
        {lines.map((line, i) => (
          <tspan key={i} x={2} y={2 + fs * 0.85 + i * fs * lh}>
            {line || " "}
          </tspan>
        ))}
      </text>
    );
  }
  return null;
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

function A4Chrome({adapter,tool,prefs,setPrefs,page,onPaper,onClear,onText,onSettings,noSnap,setNoSnap,selection,onEdit,onVerify,isReadOnly}) {
  const c=useStudioChrome();
  useEffect(() => { const button=document.querySelector('.lg-island-nav button[aria-label="书架"]'); if(button) button.setAttribute('aria-label','笔记书架'); }, [c.focusMode]);
  const close=()=>c.setActivePopover(null);
  const pp={open:true,onClose:close,dockPosition:c.dockPosition};
  const active=tool === "marker" ? "highlighter" : ["stroke","pixel"].includes(tool) ? "eraser" : ["lasso","rect"].includes(tool) ? "select" : SHAPE_TYPES.includes(tool) || ["triangle","axes"].includes(tool) ? "shapes" : tool;
  const slot=c.penSlots[c.activePenIndex];
  useEffect(()=>{if(slot) adapter.applyPenPreset(slot)},[slot]);
  const run=(fn)=>{close();fn();};
  const more=id=>{ if(id === "dock") c.setDockPosition(c.dockPosition === "bottom" ? "top" : "bottom"); else if(id === "hand") c.setHandPreference(c.handPreference === "right" ? "left" : "right"); else if(id === "transparency") c.setReducedTransparency(!c.reducedTransparency); else if(id === "theme") setPrefs({...prefs,theme:prefs.theme === "light" ? "dark" : prefs.theme === "dark" ? "system" : "light"}); else if(id === "settings") onSettings(); else if(id === "history") adapter.onOpenVersionHistory?.(); else if(id === "pdf") adapter.openNativeAction("export-pdf"); else if(id === "png") adapter.openNativeAction("export-png"); else if(id === "open") adapter.openNativeAction("open-file"); else if(id === "find") adapter.openNativeAction("find"); else adapter.openNativeAction("toggle-native-inspector"); close(); };
  const brush=(key,value)=>{ if(key === "paper") {onPaper(value);return;} if(key === "rulerGuides") {setPrefs({...prefs,showRulers:value});return;} if(key === "palmRejection") {setPrefs({...prefs,penOnly:value});return;} if (["width","pressure","smoothing"].includes(key)) c.setPenSlots(slots=>slots.map((p,i)=>i===c.activePenIndex?{...p,[key]:key === "smoothing" ? (value ? .5 : 0) : value}:p)); };
  const selectionAction=id=>{ if(id === "edit") onEdit(); else if(id === "verify") onVerify(); else if(id === "copyLatex") navigator.clipboard?.writeText(selection.payload?.latex || ""); else {const map={ai:"ai-explain",pauseSnap:"suspend-snap",copy:"duplicate",ggb:"ggb-plot"};adapter.runSelectionAction(map[id] || id);} };
  return <>
    <TopIslands adapter={adapter}/><FloatingToolDock adapter={adapter} activeTool={active}/><CornerStatusPills adapter={adapter}/><FocusCapsule adapter={adapter}/>
    {selection.boundsViewport && !c.focusMode && !isReadOnly && <SelectionContextBar mode="a4" selection={{type:selection.kind,count:selection.count,boundsViewport:{left:selection.boundsViewport.x,top:selection.boundsViewport.y,right:selection.boundsViewport.x+selection.boundsViewport.width,bottom:selection.boundsViewport.y+selection.boundsViewport.height}}} locked={selection.locked} onAction={selectionAction}/>}
    <div className={'a4-popover-anchor '+(c.activePopover === 'insert' || c.activePopover === 'more' ? 'a4-popover-top' : 'a4-popover-dock '+c.dockPosition)}>
      {c.activePopover === 'insert' && <InsertPopover {...pp} mode="a4" onAction={id=>run(()=>{if(id==='text')onText();else adapter.insertContent(({pdf:'pdf',image:'image',embed:'interactive',batch:'image'})[id] || 'interactive',null);})}/>}
      {c.activePopover === 'more' && <MoreMenuPopover {...pp} onAction={more}/>}
      {c.activePopover === 'brush-paper' && <BrushPaperPopover {...pp} mode="a4" color={slot.color} width={slot.width} pressure={slot.pressure} smoothing={!!slot.smoothing} palmRejection={!!prefs.penOnly} rulerGuides={!!prefs.showRulers} grid={false} snap={!noSnap} background="#ffffff" paper={page.paper} onChange={brush} onOpenProperties={()=>{close();adapter.openNativeAction('toggle-native-inspector');}}/>}
      {c.activePopover === 'toolbox' && <ToolboxPopover {...pp} pinned={c.pinnedToolboxIds} onOpen={id=>run(()=>adapter.onOpenToolboxItem?.(id))} onTogglePin={id=>c.setPinnedToolboxIds(c.pinnedToolboxIds.includes(id)?c.pinnedToolboxIds.filter(x=>x!==id):[...c.pinnedToolboxIds,id].slice(0,4))}/>}
      {c.activePopover === 'eraser-sub' && <EraserSubPopover {...pp} onAction={id=>run(()=>id==='clear' ? (!isReadOnly && onClear()) : adapter.setActiveTool('eraser',id))}/>}
      {c.activePopover === 'select-sub' && <SelectSubPopover {...pp} onAction={id=>run(()=>adapter.setActiveTool('select',id))}/>}
      {c.activePopover === 'shapes-sub' && <ShapesSubPopover {...pp} snap={!noSnap} autoCorrect={!!prefs.autoCorrect} onAction={id=>{if(id==='snap')setNoSnap(!noSnap);else if(id==='autoCorrect')setPrefs({...prefs,autoCorrect:!prefs.autoCorrect});else run(()=>adapter.setActiveTool(id));}}/>}
    </div>
  </>;
}

function App() {
  const chrome = useStudioChrome();
  const [, refreshChromePosition] = useState(0);
  const [doc, D] = useState(null),
    [error, E] = useState(""),
    [status, S] = useState(""),
    [modal, M] = useState(""),
    [list, L] = useState([]),
    [ids, I] = useState([]),
    [tool, T] = useState("pen"),
    [rail, R] = useState(false),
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
    [guidesByPage, setGuidesByPage] = useState(readGuides),
    [pasteLatexPrompt, setPasteLatexPrompt] = useState(null),
    [excalidrawReport, setExcalidrawReport] = useState(null),
    [dataHubTab, setDataHubTab] = useState(null);
  const [v2SettingsOpen, setV2SettingsOpen] = useState(false);

  // Shelf & Overview UI states
  const [shelfQuery, setShelfQuery] = useState(""),
    [shelfSubject, setShelfSubject] = useState("全部"),
    [shelfSort, setShelfSort] = useState("updated"),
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
    [geoWarm, setGeoWarm] = useState(false),
    [geoSession, setGeoSession] = useState(null),
    [shapeMenu, setShapeMenu] = useState(false),
    [toolsMenu, setToolsMenu] = useState(false),
    [shapeFill, setShapeFill] = useState(false),
    [shapeDash, setShapeDash] = useState(false),
    [focusMode, setFocusMode] = useState(false),
    [textEditor, setTextEditor] = useState(null),
    [ctxMenu, setCtxMenu] = useState(null),
    [graphModal, setGraphModal] = useState(null),
    [libModal, setLibModal] = useState(""),
    [collabReady, setCollabReady] = useState(false),
    [collabState, setCollabState] = useState({
      active: false,
      roomId: "",
      status: "idle",
      peers: 0,
      error: "",
      viewOnly: false,
      following: false,
      pendingDirty: false,
    }),
    [collabInput, setCollabInput] = useState(""),
    [collabCopied, setCollabCopied] = useState(false),
    [aiOpen, setAiOpen] = useState(false),
    [orcaDock, setOrcaDock] = useState("right"),
    [collabHostRoom, setCollabHostRoom] = useState("");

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
    relinkTarget = useRef(null),
    last = useRef(),
    saved = useRef(null),
    saveTimer = useRef(null),
    pendingDoc = useRef(null),
    clipboardRef = useRef([]),
    docRef = useRef(null),
    tombstonesRef = useRef({}),
    collabStateRef = useRef(collabState),
    collabRef = useRef(null),
    autoJoinedRef = useRef(false);
  useEffect(() => { R(chrome.leftDrawerOpen); }, [chrome.leftDrawerOpen]);
  useEffect(() => { setAiOpen(chrome.rightDrawerOpen); }, [chrome.rightDrawerOpen]);
  useEffect(() => { setFocusMode(chrome.focusMode); }, [chrome.focusMode]);
  collabStateRef.current = collabState;
  docRef.current = doc;

  const a4Adapter = useMemo(
    () => ({
      mode: "a4",
      isStudentIsolated() {
        const qp = new URLSearchParams(location.search);
        if (qp.get("role") === "student" || qp.get("guest") === "1") return true;
        if (isReadOnlyCollab()) return true;
        if (collabStateRef.current.active && collabHostRoom !== collabStateRef.current.roomId) {
          return true;
        }
        return false;
      },
      getRoomMode() {
        if (isReadOnlyCollab()) return "view-only";
        if (collabStateRef.current.active) {
          return collabHostRoom === collabStateRef.current.roomId ? "host" : "guest";
        }
        return "local";
      },
      getPageInfo() {
        const curDoc = docRef.current;
        const curPage = curDoc?.pages?.find((p) => p.id === curDoc.active);
        const curIdx = curDoc?.pages?.indexOf(curPage) ?? 0;
        const sz = pageSize(curPage);
        return {
          id: curPage?.id || "",
          documentId: curDoc?.id || "a4-doc",
          title: curDoc?.title || "A4 笔记",
          paper: curPage?.paper || "空白",
          pageNumber: curIdx + 1,
          totalPages: curDoc?.pages?.length || 1,
          width: Math.round(sz.w),
          height: Math.round(sz.h),
        };
      },
      getDocumentRevision: () => Number(docRef.current?.revision || 1),
      getElements: () => {
        const curDoc = docRef.current;
        const curPage = curDoc?.pages?.find((p) => p.id === curDoc.active);
        return curPage?.items || [];
      },
      getSelectedIds: () => apiRef.current.ids || [],
      async captureScreenshot() {
        const curDoc = docRef.current;
        const curPage = curDoc?.pages?.find((p) => p.id === curDoc.active);
        if (!curPage) return null;
        return renderPageToPngDataUrl(curPage, 1080);
      },
      async applyOperations(ops, fetchArtifactBlob, uploadExportResult) {
        const prevDoc = docRef.current;
        if (!prevDoc) throw new Error("文档未就绪");
        const prevPageIds = new Set(prevDoc.pages.map((p) => p.id));
        const prevItemsByPage = new Map(
          prevDoc.pages.map((p) => [
            p.id,
            new Map((p.items || []).map((it) => [it.id, it])),
          ]),
        );

        let workingDoc = {
          ...prevDoc,
          pages: prevDoc.pages.map((p) => ({ ...p, items: [...(p.items || [])] })),
        };
        const selectedAdded = [];
        const descParts = [];

        const getActivePageIdx = () => {
          const idx = workingDoc.pages.findIndex((p) => p.id === workingDoc.active);
          return idx >= 0 ? idx : 0;
        };

        for (const op of ops || []) {
          const args = op?.args || {};
          if (op.tool === "insert_formula") {
            const pIdx = getActivePageIdx();
            const targetPage = workingDoc.pages[pIdx];
            const sz = pageSize(targetPage);
            const { svg, width: fw, height: fh } = formula(args.latex);
            const k = Math.min(1, (sz.w - 48) / Math.max(1, fw), (sz.h - 48) / Math.max(1, fh));
            const width = Math.max(16, fw * k);
            const height = Math.max(16, fh * k);
            const x = Number.isFinite(args.x)
              ? Math.max(16, Math.min(sz.w - width, args.x))
              : Math.max(24, (sz.w - width) / 2);
            const y = Number.isFinite(args.y)
              ? Math.max(16, Math.min(sz.h - height, args.y))
              : Math.min(sz.h - height - 24, Math.max(48, ...targetPage.items.map((e) => e.y + e.height + 16)));
            const { element, fileEntry } = createImageElement({
              svg,
              width,
              height,
              x,
              y,
              metadata: writeMathObjectToCustomData(
                createMathObject(String(args.latex || ""), { source: "ai" }),
              ),
            });
            const el = { ...element, url: fileEntry.dataURL };
            targetPage.items.push(el);
            selectedAdded.push(el.id);
            descParts.push("公式");
          } else if (op.tool === "draw_geometry" || op.tool === "insert_geometry") {
            const pIdx = getActivePageIdx();
            const targetPage = workingDoc.pages[pIdx];
            const sz = pageSize(targetPage);
            const startY = Math.min(
              sz.h - 240,
              Math.max(48, ...targetPage.items.map((e) => e.y + e.height + 16)),
            );
            const bounds = args.absolute === true ? computePrimitivesBounds(args.primitives || []) : null;
            const built = geometryPrimitivesToElements(
              args.primitives || [],
              bounds ? bounds.minX : 64,
              bounds ? bounds.minY : startY,
            ).map((el) => ({
              ...el,
              x: Math.max(8, Math.min(sz.w - (el.width || 4) - 8, el.x)),
              y: Math.max(8, Math.min(sz.h - (el.height || 4) - 8, el.y)),
            }));
            targetPage.items.push(...built);
            selectedAdded.push(...built.map((e) => e.id));
            descParts.push(args.title || "几何图");
          } else if (op.tool === "insert_graph") {
            const pIdx = getActivePageIdx();
            const targetPage = workingDoc.pages[pIdx];
            const sz = pageSize(targetPage);
            if (Array.isArray(args.primitives) && args.primitives.length) {
              const startY = Math.min(
                sz.h - 240,
                Math.max(48, ...targetPage.items.map((e) => e.y + e.height + 16)),
              );
              const built = geometryPrimitivesToElements(
                args.primitives,
                64,
                startY,
              ).map((el) => ({
                ...el,
                x: Math.max(8, Math.min(sz.w - (el.width || 4) - 8, el.x)),
                y: Math.max(8, Math.min(sz.h - (el.height || 4) - 8, el.y)),
              }));
              targetPage.items.push(...built);
              selectedAdded.push(...built.map((e) => e.id));
            } else {
              const expr = String(args.expression || args.expr || args.fn || "y = x^2");
              const { svg, width: fw, height: fh } = formula(expr);
              const k = Math.min(1, (sz.w - 48) / Math.max(1, fw), (sz.h - 48) / Math.max(1, fh));
              const width = Math.max(16, fw * k);
              const height = Math.max(16, fh * k);
              const x = Math.max(24, (sz.w - width) / 2);
              const y = Math.min(
                sz.h - height - 24,
                Math.max(48, ...targetPage.items.map((e) => e.y + e.height + 16)),
              );
              const { element, fileEntry } = createImageElement({
                svg,
                width,
                height,
                x,
                y,
                metadata: {
                  ...writeMathObjectToCustomData(
                    createMathObject(expr, { source: "ai" }),
                  ),
                  excalimath_type: "graph",
                  sourceName: args.title || `函数图像 ${expr}`,
                },
              });
              const el = { ...element, url: fileEntry.dataURL };
              targetPage.items.push(el);
              selectedAdded.push(el.id);
            }
            descParts.push(args.title || "函数图像");
          } else if (op.tool === "create_page") {
            const pIdx = getActivePageIdx();
            const newPage = sheet(args.paper || "空白", {
              format: args.format || workingDoc.pages[pIdx]?.format || "A4",
              landscape: Boolean(args.landscape),
              name: args.title || "AI 新增页",
            });
            if (args.title) {
              newPage.items.push(
                makeTextElement(42, 36, String(args.title), {
                  fontSize: 22,
                  strokeColor: "#192534",
                }),
              );
            }
            workingDoc.pages.splice(pIdx + 1, 0, newPage);
            workingDoc.active = newPage.id;
            descParts.push("新建页");
          } else if (op.tool === "modify_object") {
            const pIdx = getActivePageIdx();
            const targetPage = workingDoc.pages[pIdx];
            targetPage.items = targetPage.items.map((cur) => {
              if (cur.id !== args.targetId) return cur;
              const p = args.patch || {};
              if (typeof p.latex === "string" && p.latex.trim()) {
                const { svg, width: fw, height: fh } = formula(p.latex);
                const mathObj = createMathObject(p.latex, {
                  id: cur.customData?.mathObjectV2?.id,
                  revision: (cur.customData?.mathObjectV2?.revision || 1) + 1,
                  source: "ai",
                });
                const { element, fileEntry } = createImageElement({
                  svg,
                  width: p.width ?? fw,
                  height: p.height ?? fh,
                  x: p.x ?? cur.x,
                  y: p.y ?? cur.y,
                  metadata: writeMathObjectToCustomData(mathObj, cur.customData),
                });
                selectedAdded.push(cur.id);
                return modify(cur, {
                  ...p,
                  fileId: element.fileId,
                  url: fileEntry.dataURL,
                  width: element.width,
                  height: element.height,
                  customData: element.customData,
                });
              }
              const patchObj = { ...p };
              if (typeof patchObj.text === "string" && cur.type === "text") {
                patchObj.originalText = patchObj.text;
              }
              selectedAdded.push(cur.id);
              return modify(cur, patchObj);
            });
            descParts.push("修改对象");
          } else if (
            op.tool === "insert_courseware" ||
            op.tool === "insert_image" ||
            op.tool === "insert_interactive"
          ) {
            const pIdx = getActivePageIdx();
            const targetPage = workingDoc.pages[pIdx];
            const sz = pageSize(targetPage);
            if (args.artifactId && args.kind === "pdf") {
              const { blob } = await fetchArtifactBlob(args.artifactId);
              const pdfFile = new File([blob], `${args.title || "import"}.pdf`, {
                type: "application/pdf",
              });
              const imported = await fromPdf(pdfFile);
              workingDoc.pages.splice(pIdx + 1, 0, ...imported.pages);
              if (imported.pages[0]) workingDoc.active = imported.pages[0].id;
            } else if (args.artifactId && ["png", "svg"].includes(args.kind)) {
              const { blob } = await fetchArtifactBlob(args.artifactId);
              if (args.kind === "svg") {
                const svg = await blob.text();
                const w = Number(args.width) || 340;
                const h = Number(args.height) || 220;
                const { element, fileEntry } = createImageElement({
                  svg,
                  width: w,
                  height: h,
                  x: (sz.w - w) / 2,
                  y: Math.min(sz.h - h - 24, 120),
                  metadata: { sourceName: args.title || "AI 矢量图" },
                });
                const el = { ...element, url: fileEntry.dataURL };
                targetPage.items.push(el);
                selectedAdded.push(el.id);
              } else {
                const dataUrl = await blobToDataUrl(blob);
                const dims = await measureImageUrl(dataUrl);
                const k = Math.min(1, (sz.w - 64) / dims.width, 480 / dims.height);
                const w = Math.round(dims.width * k);
                const h = Math.round(dims.height * k);
                const { element } = createImageElement({
                  svg: "",
                  width: w,
                  height: h,
                  x: (sz.w - w) / 2,
                  y: Math.min(sz.h - h - 24, 120),
                  metadata: { sourceName: args.title || "AI 图片" },
                });
                const el = { ...element, url: dataUrl };
                targetPage.items.push(el);
                selectedAdded.push(el.id);
              }
            } else {
              let resObj;
              if (args.artifactId && ["html", "mp4"].includes(args.kind)) {
                const { blob } = await fetchArtifactBlob(args.artifactId);
                const file = new File(
                  [blob],
                  `${args.title || "courseware"}.${args.kind}`,
                  { type: args.kind === "html" ? "text/html" : "video/mp4" },
                );
                resObj = await storeFile(file);
              } else {
                const cleanUrl = validate(String(args.url || ""));
                resObj = {
                  title: args.title || "教学课件",
                  url: cleanUrl,
                  type: args.kind === "video" ? "video" : "web",
                };
              }
              const objData = {
                ...resObj,
                bridge: false,
                schemaVersion: 1,
                pluginVersion: plugins.get(resObj.type)?.version || 1,
                ink: [],
              };
              const w = Math.min(sz.w - 48, Number(args.width) || 560);
              const h = Number(args.height) || Math.round((w * 9) / 16);
              const { element, fileEntry } = createImageElement({
                svg: objectCard(objData),
                width: w,
                height: h,
                x: (sz.w - w) / 2,
                y: Math.min(sz.h - h - 24, 140),
                metadata: { mathObject: objData },
              });
              const el = { ...element, url: fileEntry.dataURL };
              targetPage.items.push(el);
              selectedAdded.push(el.id);
            }
            descParts.push(args.title || "教学课件");
          } else if (op.tool === "export_canvas") {
            const fmt = args.format || "png";
            const activePg = workingDoc.pages[getActivePageIdx()];
            if (fmt === "json") {
              await uploadExportResult({
                format: "json",
                filename: (workingDoc.title || "a4-note") + ".json",
                text: JSON.stringify(workingDoc),
                saveArtifact: args.saveArtifact !== false,
              });
            } else {
              const dataUrl = await renderPageToPngDataUrl(activePg, 1400);
              await uploadExportResult({
                format: "png",
                filename: (workingDoc.title || "a4-note") + ".png",
                dataUrl,
                saveArtifact: args.saveArtifact !== false,
              });
            }
            descParts.push(`导出 (${fmt})`);
          }
        }

        commit(workingDoc, selectedAdded);
        T("rect");
        const description = descParts.join("、") || "A4 画布修改";
        return {
          description,
          restore() {
            const cur = docRef.current;
            if (!cur) return;
            const revertedPages = cur.pages
              .filter((p) => prevPageIds.has(p.id))
              .map((p) => {
                const origMap = prevItemsByPage.get(p.id);
                if (!origMap) return p;
                return {
                  ...p,
                  items: (p.items || [])
                    .filter((it) => origMap.has(it.id))
                    .map((it) => origMap.get(it.id)),
                };
              });
            const fallbackActive = revertedPages.some((p) => p.id === prevDoc.active)
              ? prevDoc.active
              : revertedPages[0]?.id || cur.active;
            commit(
              { ...cur, pages: revertedPages, active: fallbackActive },
              [],
            );
          },
        };
      },
    }),
    [collabHostRoom],
  );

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

  useEffect(() => {
    const onPaste = (e) => {
      if (e.target?.closest?.("input,textarea,math-field,[contenteditable=true]") || e.clipboardData?.files?.length || modal || formulaEdit || graphModal || geoSession || isReadOnlyCollab() || !page) return;
      const parsed = parsePastedLatexBlocks(e.clipboardData?.getData("text/plain") || "");
      if (!parsed.matched || !parsed.mathCount) return;
      e.preventDefault(); e.stopImmediatePropagation();
      let y = Math.min(ph - 80, Math.max(80, ...page.items.map(i => (i.y || 0) + (i.height || 0) + 18)));
      const created = []; let first = null;
      for (const block of parsed.blocks) {
        let item;
        if (block.kind === "math") {
          try {
            const r = formula(block.content), k = Math.min(1, (pw - 128) / r.width, (ph - 48) / r.height);
            const width = r.width * k, height = r.height * k;
            const { element, fileEntry } = createImageElement({ svg: r.svg, width, height, x: 64, y: Math.max(0, Math.min(ph - height, y)), metadata: writeMathObjectToCustomData(createMathObject(block.content)) });
            item = { ...element, url: fileEntry.dataURL }; if (!first) first = item;
          } catch {}
        }
        if (!item) item = makeTextElement(64, Math.max(0, Math.min(ph - 30, y)), block.kind === "math" ? block.raw : block.content, { fontSize: 20, strokeColor: prefs.pen });
        created.push(item); y += item.height + 18;
      }
      change({ items: [...page.items, ...created] }, created.map(i => i.id));
      setPasteLatexPrompt({ count: parsed.mathCount, first });
      setTimeout(() => setPasteLatexPrompt(null), 8000);
    };
    window.addEventListener("paste", onPaste, true);
    return () => window.removeEventListener("paste", onPaste, true);
  });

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
    setSaveSyncStatus("saving");
    return save(next, previous === saved.current ? previous : null)
      .then(async () => {
        saved.current = next;
        if (pendingDoc.current?.next === next) pendingDoc.current = null;
        setDirty(false);
        if (last.current === next) {
          S("已保存至本机");
          setSaveSyncStatus("saved_local");
          broadcastTabMessage({
            type: "doc_updated",
            documentId: next.id,
          });
          if (getFlags().offlineSyncV2) {
            const syncCfg = getSyncConfig();
            if (syncCfg.enabled && syncCfg.autoPush) {
              const db = getV2Db();
              await enqueueOutboxOperation(db, {
                schemaVersion: 2,
                operationId: "a4save_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
                documentId: next.id,
                pageId: next.active || next.pages?.[0]?.id || "p1",
                baseRevision: Math.max(0, Number(next.revision || 1) - 1),
                action: "update_page_meta",
                payload: {
                  fullSnapshot: {
                    title: next.title,
                    pages: next.pages,
                  },
                },
                source: "user",
                createdAt: Date.now(),
              });
              runSyncCycle(db).catch(() => {});
            }
          }
        }
      })
      .catch(() => {
        setDirty(false);
        E("本机存储不足，尚未保存。请导出 PDF 或 .mathnote。");
        S("保存失败");
        setSaveSyncStatus("error", { detail: "本地保存失败" });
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

  function isReadOnlyCollab() {
    return !!(collabStateRef.current.active && collabStateRef.current.viewOnly);
  }

  function recordDiffAndStamp(next, previous) {
    if (!next || !previous || next.id !== previous.id) return next;
    const now = Date.now();
    const tsMap = tombstonesRef.current;
    const prevPages = new Map((previous.pages || []).map((p) => [p.id, p]));
    const nextPageIds = new Set();

    const pages = (next.pages || []).map((p) => {
      nextPageIds.add(p.id);
      delete tsMap[p.id];
      const pp = prevPages.get(p.id);
      if (!pp) {
        const items = (p.items || []).map((item) => {
          if (item?.id) delete tsMap[item.id];
          return item?.updatedAt ? item : { ...item, updatedAt: now };
        });
        return { ...p, items, updatedAt: now };
      }
      if (p === pp) {
        for (const item of p.items || []) {
          if (item?.id) delete tsMap[item.id];
        }
        return p;
      }
      const prevItems = new Map((pp.items || []).map((i) => [i.id, i]));
      const pageItemIds = new Set();
      let itemsChanged = p.items !== pp.items;
      const items = (p.items || []).map((item) => {
        if (item?.id) {
          pageItemIds.add(item.id);
          delete tsMap[item.id];
        }
        const pi = prevItems.get(item.id);
        if (!pi || pi !== item) {
          itemsChanged = true;
          return { ...item, updatedAt: now };
        }
        return item;
      });
      for (const pi of pp.items || []) {
        if (pi?.id && !pageItemIds.has(pi.id)) {
          tsMap[pi.id] = now;
          itemsChanged = true;
        }
      }
      const metaChanged =
        p.paper !== pp.paper ||
        p.format !== pp.format ||
        p.landscape !== pp.landscape ||
        p.wMm !== pp.wMm ||
        p.hMm !== pp.hMm ||
        p.rotation !== pp.rotation ||
        p.name !== pp.name ||
        p.star !== pp.star ||
        p.bg !== pp.bg ||
        p.source !== pp.source ||
        p.pdfPage !== pp.pdfPage;
      return itemsChanged || metaChanged ? { ...p, items, updatedAt: now } : p;
    });

    for (const pp of previous.pages || []) {
      if (!nextPageIds.has(pp.id)) {
        tsMap[pp.id] = now;
        for (const pi of pp.items || []) {
          if (pi?.id) tsMap[pi.id] = now;
        }
      }
    }

    const docMetaChanged =
      next.title !== previous.title ||
      next.subject !== previous.subject ||
      next.pinned !== previous.pinned;
    return {
      ...next,
      pages,
      ...(docMetaChanged ? { updatedAt: now } : {}),
    };
  }

  function persist(next, previous, debounce = false, opts = {}) {
    const stamped =
      !opts.fromCollab && previous && previous.id === next.id
        ? recordDiffAndStamp(next, previous)
        : next;
    docRef.current = stamped;
    D(stamped);
    const contentChanged =
      !previous ||
      stamped.pages !== previous.pages ||
      stamped.title !== previous.title ||
      stamped.subject !== previous.subject ||
      stamped.pinned !== previous.pinned;
    if (
      !opts.fromCollab &&
      contentChanged &&
      collabStateRef.current.active &&
      !collabStateRef.current.viewOnly
    ) {
      collabRef.current?.schedulePush(!debounce);
    }
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (debounce) {
      pendingDoc.current = { next: stamped, prev: previous };
      setDirty(true);
      S("待保存");
      saveTimer.current = setTimeout(() => {
        flushSave();
      }, 220);
    } else {
      pendingDoc.current = null;
      executeSave(stamped, previous);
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
    if (collabStateRef.current.active && next?.id !== docRef.current?.id) {
      collabRef.current?.leaveRoom();
      tombstonesRef.current = {};
      setCollabHostRoom("");
    }
    if (innerWidth < 760) { R(false); chrome.setLeftDrawerOpen(false); }
    history.current = { undo: [], redo: [] };
    I([]);
    M("");
    O(false);
    setPdfHits([]);
    setPdfQuery("");
    setMissingBanner("");
    setCalcOpen(false);
    setGeoSession(null);
    setShapeMenu(false);
    setToolsMenu(false);
    setTextEditor(null);
    setCtxMenu(null);
    setGraphModal(null);
    setLibModal("");
    files.current = {};
    persist(next, null, false);
  }

  useEffect(() => {
    (async () => {
      const id = await get("recent");
      await reset(id ? await load(id) : book());
      const params = new URLSearchParams(location.search);
      const newA4 = params.get("newA4") === "1", openShelf = params.get("open") === "shelf";
      if (newA4) { const books = await shelf(true); await reset(book("笔记 " + (books.length + 1), [sheet()])); params.delete("newA4"); }
      if (openShelf) { L(await shelf(true)); M("shelf"); params.delete("open"); }
      if (newA4 || openShelf) { const query = params.toString(); window.history.replaceState(window.history.state, "", location.pathname + (query ? "?" + query : "") + location.hash); }
      if (getFlags().offlineSyncV2) {
        initOfflineServiceWorker().catch(() => {});
        migrateLegacyIdbKeyval(getV2Db(), { get }).catch(() => {});
      }
    })().catch((e) => E("打开笔记失败：" + e.message));
  }, []);

  useEffect(() => {
    return subscribeTabMessages(async (msg) => {
      if (
        msg.type === "doc_updated" &&
        msg.documentId &&
        docRef.current?.id === msg.documentId &&
        !pendingDoc.current
      ) {
        try {
          const fresh = await load(msg.documentId);
          docRef.current = fresh;
          saved.current = fresh;
          D(fresh);
        } catch {
          // Ignore deleted/missing refresh
        }
      }
    });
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
        const feats = String(r.headers.get("x-mathboard-a4-features") || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (feats.includes("collab")) setCollabReady(true);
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
          candidate = window.location.origin + "/ggb";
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

  useEffect(() => {
    const client = createA4Collab({
      getLocalState: () => ({
        doc: docRef.current,
        tombstones: tombstonesRef.current,
      }),
      applyRemoteDoc: (nextDoc, nextTombstones, meta = {}) => {
        tombstonesRef.current = nextTombstones || {};
        if (meta.fromJoin) {
          history.current = { undo: [], redo: [] };
          I([]);
          persist(nextDoc, null, false, { fromCollab: true });
        } else {
          const prev = docRef.current;
          persist(nextDoc, prev, false, { fromCollab: true });
        }
      },
      onFollowPage: ({ pageId, pageIndex }) => {
        const cur = docRef.current;
        if (!cur?.pages?.length) return;
        const target =
          cur.pages.find((p) => p.id === pageId) ||
          cur.pages[
            Math.max(0, Math.min(cur.pages.length - 1, pageIndex || 0))
          ];
        if (target && target.id !== cur.active) {
          persist({ ...cur, active: target.id }, cur, false, {
            fromCollab: true,
          });
        }
      },
      onStatusChange: (st) => {
        collabStateRef.current = st;
        setCollabState(st);
      },
      onSourceFetched: () => setBgNonce((n) => n + 1),
    });
    collabRef.current = client;
    return () => client.destroy();
  }, []);

  useEffect(() => {
    if (!collabReady || !doc || autoJoinedRef.current) return;
    const rid = parseRoomId(window.location.hash);
    autoJoinedRef.current = true;
    if (rid) collabRef.current?.joinRoom(rid);
  }, [collabReady, !!doc]);

  useEffect(() => {
    if (!ctxMenu) return;
    const dismiss = e => { if (!e.target.closest?.(".a4-ctx-menu")) setCtxMenu(null); };
    const escape = e => { if (e.key === "Escape") setCtxMenu(null); };
    document.addEventListener("pointerdown", dismiss); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", escape); };
  }, [ctxMenu]);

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
    if (isReadOnlyCollab()) {
      E("当前处于只读观看模式");
      return;
    }
    const h = history.current;
    h.undo.push(doc);
    if (h.undo.length > 80) h.undo.shift();
    h.redo = [];
    I(selected);
    persist(next, doc, debounce);
  }

  function change(patch, selected = [], debounce = false) {
    if (isReadOnlyCollab()) {
      E("当前处于只读观看模式");
      return;
    }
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
    if (isReadOnlyCollab()) {
      E("当前处于只读观看模式");
      return;
    }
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
    if (innerWidth < 760) { R(false); chrome.setLeftDrawerOpen(false); }
    persist({ ...doc, active: p.id }, doc, false);
  }

  function add(copy = false, customSpec = null) {
    const a = doc.pages.slice(),
      nextId = uid();
    const p = copy
      ? {
          ...page,
          id: nextId,
          star: false,
          items: clonePageItems(page.items, nextId),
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
    if (innerWidth < 760) { R(false); chrome.setLeftDrawerOpen(false); }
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
    setShapeMenu(false);
    setToolsMenu(false);
    setCtxMenu(null);
    if (innerWidth < 760) { R(false); chrome.setLeftDrawerOpen(false); }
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

  function placeImageElement(svg, w, h, metadata, old = null, directUrl = "") {
    const k = Math.min(1, (pw - 48) / Math.max(1, w), (ph - 48) / Math.max(1, h));
    const width = Math.max(16, w * k);
    const height = Math.max(16, h * k);
    const { element, fileEntry } = createImageElement({
      svg: svg || "",
      width,
      height,
      x: old?.x ?? (pw - width) / 2,
      y: old?.y ?? (ph - height) / 2,
      metadata,
    });
    const e = { ...element, ...(old ? { id: old.id, index: old.index, groupIds: old.groupIds, angle: old.angle, version: (old.version || 0) + 1 } : {}), url: directUrl || fileEntry.dataURL };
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

  function put(tex, svg, w, h, old = null, meta = {}) {
    const obj = createMathObject(tex, {
      id: old?.customData?.mathObjectV2?.id,
      revision: (old?.customData?.mathObjectV2?.revision || 0) + 1,
      style: meta?.style,
      renderMode: meta?.renderMode,
      multilineRows: meta?.multilineRows,
    });
    placeImageElement(
      svg,
      w,
      h,
      writeMathObjectToCustomData(obj, old?.customData),
      old,
    );
  }

  function putBatchFormulas(items) {
    if (!items?.length || !page) return;
    let curY = Math.max(48, Math.min(ph - 160, ph * 0.25));
    const created = [];
    for (const item of items) {
      const obj = createMathObject(item.latex, {
        style: item.meta?.style,
        renderMode: item.meta?.renderMode,
      });
      const scale = Math.min(1, (pw - 64) / item.width);
      const width = item.width * scale;
      const height = item.height * scale;
      const { element, fileEntry } = createImageElement({
        svg: item.svg,
        width,
        height,
        x: Math.max(24, (pw - width) / 2),
        y: Math.min(ph - height - 24, curY),
        metadata: writeMathObjectToCustomData(obj),
      });
      created.push({ ...element, url: fileEntry.dataURL });
      curY += height + 18;
    }
    change({ items: [...page.items, ...created] }, created.map((c) => c.id));
    T("rect");
  }

  function putGraph(config, svg, w, h, old = null) {
    placeImageElement(
      svg,
      w,
      h,
      {
        excalimath_type: "graph",
        excalimath_source: "graph-panel",
        excalimath_graph_config: JSON.stringify(config),
      },
      old,
    );
  }

  function putLibItem(item) {
    const [a, b, c, d] = libBounds(item.elements);
    const rawW = Math.max(48, Math.ceil(c - a + 24));
    const rawH = Math.max(48, Math.ceil(d - b + 24));
    const svg = drawLibSvg(item.elements, rawW, rawH);
    const k = Math.min(1, 320 / rawW, (pw - 64) / rawW, (ph - 64) / rawH);
    placeImageElement(svg, rawW * k, rawH * k, { excalimath_lib: item.name });
  }

  function putLegacyShape(shape) {
    if (shape.svg) {
      placeImageElement(shape.svg, shape.svgWidth || 120, shape.svgHeight || 80, {
        excalimath_lib: shape.name,
      });
    } else if (shape.elements?.length) {
      putLibItem({ name: shape.name, elements: shape.elements });
    }
  }

  function pickLocalImage() {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = "image/png,image/jpeg,image/webp,image/gif,image/svg+xml";
    picker.onchange = () => {
      const f = picker.files?.[0];
      if (!f) return;
      if (f.size > 20 * 1024 * 1024) {
        E("图片超过 20 MB 上限");
        return;
      }
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const url = String(reader.result || "");
          const im = new Image();
          im.src = url;
          await im.decode();
          const maxW = Math.min(pw - 64, 540);
          const maxH = Math.min(ph - 64, 540);
          const k = Math.min(1, maxW / im.naturalWidth, maxH / im.naturalHeight);
          placeImageElement(
            "",
            im.naturalWidth * k,
            im.naturalHeight * k,
            { sourceName: f.name },
            null,
            url,
          );
        } catch {
          E("无法读取该图片");
        }
      };
      reader.readAsDataURL(f);
    };
    picker.click();
  }

  function hitTestItem(x, y, predicate = null) {
    return page.items.findLast(
      (i) =>
        !i.isDeleted &&
        x >= i.x - 4 &&
        y >= i.y - 4 &&
        x <= i.x + i.width + 4 &&
        y <= i.y + i.height + 4 &&
        (!predicate || predicate(i)),
    );
  }

  function commitTextEditor() {
    if (!textEditor) return;
    const trimmed = textEditor.value.replace(/\s+$/g, "");
    if (!trimmed.trim()) {
      if (textEditor.target) {
        change({ items: page.items.filter((i) => i.id !== textEditor.target.id) });
      }
      setTextEditor(null);
      return;
    }
    if (textEditor.target) {
      const box = measureTextBox(trimmed, textEditor.fontSize, textEditor.target.lineHeight || 1.35);
      const updated = modify(textEditor.target, {
        text: trimmed,
        originalText: trimmed,
        fontSize: textEditor.fontSize,
        strokeColor: textEditor.color,
        width: Math.min(pw - textEditor.target.x, box.width),
        height: box.height,
      });
      change(
        { items: page.items.map((i) => (i.id === updated.id ? updated : i)) },
        [updated.id],
      );
    } else {
      const created = makeTextElement(textEditor.x, textEditor.y, trimmed, {
        fontSize: textEditor.fontSize,
        strokeColor: textEditor.color,
      });
      created.x = Math.max(0, Math.min(pw - created.width, created.x));
      created.y = Math.max(0, Math.min(ph - created.height, created.y));
      change({ items: [...page.items, created] }, [created.id]);
    }
    setTextEditor(null);
    T("rect");
  }

  function edit(e) {
    const md = e?.customData;
    setFormulaEdit({
      initial: md?.mathObjectV2?.latex || md?.excalimath_latex || "",
      initialStyle: md?.mathObjectV2?.style || {},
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
    if (
      sel.length !== 1 ||
      sel[0].locked ||
      (sel[0].type !== "image" && !isShape(sel[0])) ||
      !bounds
    )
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

    if (pinch.current || gesture.current || tool === "hand" || isReadOnlyCollab()) return;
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
      const hit = hitTestItem(
        x,
        y,
        (i) =>
          i.type === "image" ||
          isShape(i) ||
          !!(
            i.customData?.mathObject ||
            i.customData?.videoFrame ||
            i.customData?.geogebra ||
            i.customData?.excalimath_type
          ),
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
    if (!penEraser && !moving && tool === "text") {
      I([]);
      setTextEditor({
        x: Math.max(8, Math.min(pw - 180, x)),
        y: Math.max(8, Math.min(ph - 44, y)),
        value: "",
        target: null,
        fontSize: 20,
        color: prefs.pen,
      });
      return;
    }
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
      constrain: e.shiftKey,
      mode: activeMode,
      sim: prefs.pressure === false ? false : e.pointerType !== "pen",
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

    if (["pen", "pencil", "marker"].includes(g.mode)) {
      const m = g.mode === "marker" ? "marker" : "pen";
      const poly = outline({
        points: pts.map(([a, b]) => [a, b]),
        pressures: pts.map(([, , pr]) => prefs.pressure === false ? 0.5 : pr),
        strokeWidth: g.mode === "pencil" ? Math.max(1.2, prefs.penWidth * .72) : prefs[m + "Width"],
        opacity: g.mode === "pencil" ? 72 : m === "marker" ? 36 : 100,
        simulatePressure: g.sim,
      });
      drawOutlinePolygon(ctx, poly, prefs[m], g.mode === "pencil" ? 0.72 : m === "marker" ? 0.36 : 1);
      return;
    }

    ctx.strokeStyle = "#2065ce";
    ctx.lineWidth = 1.4 / scale;
    ctx.setLineDash([5 / scale, 3 / scale]);
    if (g.mode === "resize") {
      const targetEl = sel[0];
      const freeShape =
        targetEl &&
        isShape(targetEl) &&
        targetEl.type !== "text" &&
        !g.constrain;
      const [ax, ay] = g.anchor;
      const pageBox = { x: 0, y: 0, width: pw, height: ph };
      let res;
      if (freeShape) {
        const nx = Math.max(0, Math.min(pw, u));
        const ny = Math.max(0, Math.min(ph, v));
        const minW = ["line", "arrow"].includes(targetEl.type) ? 4 : 16;
        const left = g.corner.includes("w") ? Math.min(nx, ax - minW) : ax;
        const right = g.corner.includes("w") ? ax : Math.max(nx, ax + minW);
        const top = g.corner.includes("n") ? Math.min(ny, ay - minW) : ay;
        const bottom = g.corner.includes("n") ? ay : Math.max(ny, ay + minW);
        res = {
          x: left,
          y: top,
          width: right - left,
          height: bottom - top,
          guides: [],
        };
      } else {
        const dx = g.corner.includes("w") ? ax - u : u - ax;
        const dy = g.corner.includes("n") ? ay - v : v - ay;
        const ratio = g.orig.width / Math.max(1, g.orig.height);
        const rawW = Math.max(16, dx, dy * ratio);
        res = g.snap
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
      }
      g.box = { x: res.x, y: res.y, width: res.width, height: res.height };
      ctx.strokeRect(res.x, res.y, res.width, res.height);
      if (res.guides.length || pageGuides.length) {
        paintGuides(ctx, scale, res, res, pageBox, pageGuides);
      }
    } else if (["line", "arrow", "rectangle", "ellipse", "diamond"].includes(g.mode)) {
      const previewEl = makeShapeElement(g.mode, x, y, u, v, {
        strokeColor: prefs.pen,
        backgroundColor: shapeFill ? prefs.pen + "22" : "transparent",
        strokeWidth: prefs.penWidth,
        strokeStyle: shapeDash ? "dashed" : "solid",
        constrain: g.constrain,
      });
      drawShapeCanvas(ctx, previewEl);
    } else if (["triangle","axes"].includes(g.mode)) {
      ctx.beginPath();
      if (g.mode === "triangle") { ctx.moveTo((x+u)/2,y); ctx.lineTo(x,v); ctx.lineTo(u,v); ctx.closePath(); }
      else { ctx.moveTo(x,(y+v)/2); ctx.lineTo(u,(y+v)/2); ctx.moveTo((x+u)/2,v); ctx.lineTo((x+u)/2,y); }
      ctx.stroke();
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
    g.constrain = e.shiftKey;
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
      if (["pen", "pencil", "marker"].includes(g.mode)) {
        const m = g.mode === "marker" ? "marker" : "pen";
        const pressurePts = prefs.pressure === false ? pts.map(([x,y]) => [x,y,.5]) : pts;
        const inkPts = prefs.smoothing === 0 && pressurePts.length > 2 ? pressurePts : pressurePts.map((p,i,a) => i && i<a.length-1 ? [(a[i-1][0]+2*p[0]+a[i+1][0])/4,(a[i-1][1]+2*p[1]+a[i+1][1])/4,p[2]] : p);
        if (prefs.autoCorrect && g.mode === "pen" && inkPts.length >= 3) {
          const first=inkPts[0], lastPoint=inkPts.at(-1), dx=lastPoint[0]-first[0], dy=lastPoint[1]-first[1], length=Math.hypot(dx,dy);
          const deviation=length ? Math.max(...inkPts.map(p=>Math.abs(dy*(p[0]-first[0])-dx*(p[1]-first[1]))/length)) : Infinity;
          if (length >= 24 && deviation <= Math.max(3,length*.035)) { const line=makeShapeElement("line",first[0],first[1],lastPoint[0],lastPoint[1],{strokeColor:prefs.pen,strokeWidth:prefs.penWidth}); change({items:[...page.items,line]},[line.id]); return; }
        }
        const item = stroke(inkPts, {
          strokeWidth: g.mode === "pencil" ? Math.max(1.2, prefs.penWidth * .72) : prefs[m + "Width"],
          strokeColor: prefs[m],
          opacity: g.mode === "pencil" ? 72 : m === "marker" ? 36 : 100,
          simulatePressure: g.sim,
        });
        change({ items: [...page.items, item] }, [], true);
      } else if (["triangle", "axes"].includes(g.mode)) {
        const [sx,sy]=pts[0], [ex,ey]=pts.at(-1); if (Math.hypot(ex-sx,ey-sy)>=6) { const x0=Math.min(sx,ex),x1=Math.max(sx,ex),y0=Math.min(sy,ey),y1=Math.max(sy,ey); const segments=g.mode === "triangle" ? [[(x0+x1)/2,y0,x0,y1],[x0,y1,x1,y1],[x1,y1,(x0+x1)/2,y0]] : [[x0,(y0+y1)/2,x1,(y0+y1)/2],[(x0+x1)/2,y1,(x0+x1)/2,y0]]; const group=uid(); const items=segments.map(([a,b,c,d])=>({...makeShapeElement(g.mode === "axes" ? "arrow" : "line",a,b,c,d,{strokeColor:prefs.pen,strokeWidth:prefs.penWidth}),groupIds:[group]})); change({items:[...page.items,...items]},items.map(i=>i.id)); T("rect"); }
      } else if (["line", "arrow", "rectangle", "ellipse", "diamond"].includes(g.mode)) {
        const [sx, sy] = pts[0],
          [ex, ey] = pts.at(-1);
        if (Math.hypot(ex - sx, ey - sy) >= 6) {
          const item = makeShapeElement(g.mode, sx, sy, ex, ey, {
            strokeColor: prefs.pen,
            backgroundColor: shapeFill ? prefs.pen + "22" : "transparent",
            strokeWidth: prefs.penWidth,
            strokeStyle: shapeDash ? "dashed" : "solid",
            constrain: g.constrain,
          });
          item.x = Math.max(0, Math.min(pw - item.width, item.x));
          item.y = Math.max(0, Math.min(ph - item.height, item.y));
          change({ items: [...page.items, item] }, [item.id]);
          T("rect");
        }
      } else if (g.mode === "resize") {
        const target = sel[0];
        if (target && g.box) {
          const scaled = scaleElementToBox(target, g.box);
          change(
            {
              items: page.items.map((el) =>
                el.id === target.id ? modify(el, scaled) : el,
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
        graphModal ||
        libModal ||
        textEditor ||
        editingTitle ||
        busy ||
        gesture.current ||
        e.target.matches("input,textarea,select,math-field")
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
        e.preventDefault();
        undo(e.shiftKey);
      } else if ((e.ctrlKey || e.metaKey) && e.code === "KeyY") {
        e.preventDefault();
        undo(true);
      } else if ((e.ctrlKey || e.metaKey) && e.code === "KeyC" && sel.length) {
        e.preventDefault();
        clipboardRef.current = sel;
        S("已复制 " + sel.length + " 项");
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.code === "KeyV" &&
        clipboardRef.current.length
      ) {
        e.preventDefault();
        const cloned = clonePageItems(
          clipboardRef.current,
          page.id,
          16,
          16,
          pw,
          ph,
        );
        change({ items: [...page.items, ...cloned] }, cloned.map((el) => el.id));
      } else if ((e.ctrlKey || e.metaKey) && e.code === "KeyD" && sel.length) {
        e.preventDefault();
        const cloned = clonePageItems(sel, page.id, 16, 16, pw, ph);
        change({ items: [...page.items, ...cloned] }, cloned.map((el) => el.id));
      } else if (e.ctrlKey && e.shiftKey && e.code === "KeyM") {
        e.preventDefault();
        recognize();
      } else if (e.key === "PageDown" || e.key === "PageUp") {
        e.preventDefault();
        go(doc.pages[idx + (e.key === "PageDown" ? 1 : -1)]);
      } else if (
        ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key) &&
        sel.length > 0 &&
        !sel.some((el) => el.locked)
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx =
          e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy =
          e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        change(
          {
            items: page.items.map((el) =>
              ids.includes(el.id)
                ? modify(el, {
                    x: Math.max(0, Math.min(pw - (el.width || 0), el.x + dx)),
                    y: Math.max(0, Math.min(ph - (el.height || 0), el.y + dy)),
                  })
                : el,
            ),
          },
          ids,
        );
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        sel.length > 0 &&
        !sel.some((el) => el.locked)
      ) {
        e.preventDefault();
        change({ items: page.items.filter((el) => !ids.includes(el.id)) });
      } else if (e.key === "Escape") {
        if (focusMode) setFocusMode(false);
        if (innerWidth < 760) { R(false); chrome.setLeftDrawerOpen(false); }
        I([]);
        O(false);
        setShapeMenu(false);
        setToolsMenu(false);
        setCtxMenu(null);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const map = {
          v: "rect",
          h: "hand",
          p: "pen",
          e: "pixel",
          l: "line",
          a: "arrow",
          r: "rectangle",
          o: "ellipse",
          d: "diamond",
          t: "text",
        };
        const mapped = map[e.key.toLowerCase()];
        if (mapped) select(mapped);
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
  const graphSel =
    sel.length === 1 && sel[0]?.customData?.excalimath_type === "graph"
      ? sel[0]
      : null;
  const shapeSel =
    sel.length === 1 && isShape(sel[0]) && !sel[0].locked ? sel[0] : null;
  const isDarkTheme =
    prefs.theme === "dark" ||
    (prefs.theme === "system" &&
      typeof matchMedia === "function" &&
      matchMedia("(prefers-color-scheme: dark)").matches);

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
    if (shelfSubject === "已置顶" ? !b.pinned : shelfSubject !== "全部" && b.subject !== shelfSubject) return false;
    if (
      shelfQuery.trim() &&
      !(b.title + " " + (b.subject || ""))
        .toLowerCase()
        .includes(shelfQuery.trim().toLowerCase())
    )
      return false;
    return true;
  }).sort((a, b) => shelfSort === "name" ? (a.title || "").localeCompare(b.title || "", "zh-CN") : (b.updated || 0) - (a.updated || 0));
  const boardBase = new URLSearchParams(location.search).has("local") ? "http://127.0.0.1:5000/" : "https://192.168.100.82:5443/";

  const selectedLatex = sel[0]?.customData?.mathObjectV2?.latex || sel[0]?.customData?.excalimath_latex || "";
  const chromeAdapter = createA4EngineAdapter({
    getDocumentMeta: () => ({ id: doc.id, title: doc.title, saveState: collabState.active ? "collab" : (dirty || status === "正在保存" ? "saving" : "saved"), peerCount: collabState.peers }),
    renameDocument: async title => { if (title.trim()) commit({ ...doc, title: title.trim().slice(0, 60) }); },
    setActiveTool: (id, sub) => { const map = { highlighter:"marker", eraser:sub === "partial" ? "pixel" : "stroke", select:sub === "box" ? "rect" : "lasso" }; select(map[id] || id); },
    applyPenPreset: p => { K({ ...prefs, pen:p.color, penWidth:p.width, pressure:p.pressure, smoothing:p.smoothing }); select(["pen","pencil","marker"].includes(tool) ? tool : "pen"); },
    undo: () => undo(), redo: () => undo(true), canUndo: () => !!history.current.undo.length && !isReadOnlyCollab(), canRedo: () => !!history.current.redo.length && !isReadOnlyCollab(),
    getZoom: () => scale, setZoom: value => { if (value === "fit-width" || value === "reset") { F(value === "fit-width" ? "width" : "page"); setUserZoom(1); } else setUserZoom(Math.max(.4, Math.min(4, value / baseScale))); },
    getPageState: () => ({ current:idx+1, total:doc.pages.length, isBookmarked:!!page.star }),
    navigatePage: action => { if (action === "insert") add(); else if (action === "toggle-bookmark") change({star:!page.star}); else { const target = typeof action === "number" ? action - 1 : idx + (action === "prev" ? -1 : 1); if (doc.pages[target]) go(doc.pages[target]); } },
    setBackgroundOrPaper: config => { if (config.paperStyle && !page.source) change({paper:({blank:"空白",lined:"横线",grid:"方格",dot:"点阵",cornell:"康奈尔"})[config.paperStyle] || config.paperStyle}); if (config.snapToObjects !== undefined) pauseSnap(!config.snapToObjects); },
    getSelection: () => { const r=surface.current?.getBoundingClientRect(); const b=r && bounds ? {x:r.left+bounds.x*scale,y:r.top+bounds.y*scale,width:bounds.width*scale,height:bounds.height*scale} : null; const first=sel[0]; return {kind: !first ? "none" : sel.length > 1 ? "multi" : selectedLatex ? "formula" : first.customData?.geogebra ? "geogebra" : first.type === "text" ? "text" : ["freedraw","draw","stroke"].includes(first.type) ? "ink" : "interactive", count:sel.length, boundsViewport:b, locked:sel.some(i => i.locked), payload:{latex:selectedLatex,objectId:first?.id} }; },
    runSelectionAction: (action) => { if (action === "ai-explain") { setAiOpen(true); chrome.setRightDrawerOpen(true); return; } if (action === "ocr") { recognize(); return; } if (action === "sympy") { if (calcReady) openCalc(selectedLatex ? {expr:selectedLatex,op:"simplify"} : null); else S("SymPy 服务尚未就绪"); return; } if (action === "ggb-plot") { const spec=latexToGeoGebra(selectedLatex); if (spec.ok) setGeoSession({item:null,plot:{expr:spec.expr,commands:spec.commands,latex:selectedLatex}}); else S(spec.error || "无法转换此公式"); return; } if (action === "suspend-snap") { pauseSnap(!noSnap); return; } if (isReadOnlyCollab()) return; if (action === "delete" && !sel.some(i=>i.locked)) change({items:page.items.filter(i=>!ids.includes(i.id))}); if (action === "lock") change({items:page.items.map(i=>ids.includes(i.id)?{...i,locked:!i.locked}:i)},ids); if (action === "duplicate") { const copies=clonePageItems(sel,page.id,20,20,pw,ph); change({items:[...page.items,...copies]},copies.map(i=>i.id)); } },
    insertContent: async (type,data) => { if(type === "pdf") input.current?.click(); else if(type === "image") pickLocalImage(); else if(type === "latex") setFormulaEdit({initial:typeof data === "string" ? data : (data?.latex || ""),target:null}); else if(type === "ggb") setGeoSession({item:null}); else if(type === "svg-graph") setGraphModal({config:null,target:null}); else if(type === "asset") setLibModal("教学"); else document.querySelector(".a4-native-objects .mo-add")?.click(); },
    openNativeAction: action => { if(action === "export-pdf") run(() => exportPdf(doc,S,{mode:exportMode})); else if(action === "export-png") run(() => exportPagePng(doc,page)); else if(action === "open-file") input.current?.click(); else if(action === "toggle-native-inspector") O(true); else if(action === "find") { chrome.setLeftDrawerOpen(true); R(true); } else S("此操作请在高级设置中完成"); },
    onOpenLibrary: () => run(async () => { L(await shelf(true)); setConfirmDelBook(""); M("shelf"); }),
    onOpenCollab: () => M("collab"), onOpenVersionHistory: () => setDataHubTab("history"), onOpenFormula: () => setFormulaEdit({initial:"",target:null}), onOpenOcr: recognize,
    onOpenGgb: () => geoOrigin ? setGeoSession({item:geoSel || null}) : S("GeoGebra 尚未就绪"), onGgbHover: () => { setGeoWarm(true); window.dispatchEvent(new Event("a4-ggb-prewarm")); if (geoOrigin) ["/runtime/deployggb.js","/frame.html"].forEach(path=>fetch(geoOrigin+path,{cache:"force-cache"}).catch(()=>{})); },
    onOpenToolboxItem: id => { if(id === "sympy") { if (calcReady) openCalc(); else S("SymPy 服务尚未就绪"); } else if(id === "graph") setGraphModal({config:null,target:null}); else setLibModal(id === "lab" ? "实验" : "教学"); },
    onModeChange: mode => { if(mode === "infinite" && !busy && !dirty) location.assign(boardBase); else if(mode === "infinite") S("请等待笔记保存"); },
  });

  return (
    <div
      className={
        "a4-root" +
        (prefs.lefty ? " lefty" : "") +
        (focusMode ? " focus-mode" : "")
      }
    >
      <div className="a4-native-objects">          <Objects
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
      </div>
      <A4Chrome adapter={chromeAdapter} tool={tool} prefs={prefs} setPrefs={K}
        page={page} onPaper={paper => change({ paper })} onClear={() => change({items: []})}
        onText={() => select("text")} onSettings={() => setV2SettingsOpen(true)} noSnap={noSnap} setNoSnap={pauseSnap}
        selection={chromeAdapter.getSelection()} onEdit={() => { const item=sel[0]; if(!item || item.locked) return; if(item.customData?.geogebra) setGeoSession({item}); else if(item.type === "text") setTextEditor({x:item.x,y:item.y,value:item.text || "",target:item,fontSize:item.fontSize || 20,color:item.strokeColor || prefs.pen}); else if(selectedLatex) edit(item); }} onVerify={() => calcReady ? openCalc({expr:selectedLatex,op:"verify"}) : S("SymPy 服务尚未就绪")}
        isReadOnly={isReadOnlyCollab()} />
      <input hidden ref={input} type="file" accept="application/pdf" onChange={(e) => {
        const f = e.target.files[0];
        const source = relinkTarget.current; relinkTarget.current = null;
        if (f && source) run(async () => { const maxN=Math.max(1,...doc.pages.filter(p=>p.source===source).map(p=>p.n || 1)); await relinkPdf(source,f,maxN); setMissingBanner(""); setBgNonce(n=>n+1); S("已重新关联 PDF 原件"); });
        else if (f) run(async () => { S("正在导入…"); await reset(await fromPdf(f)); });
        e.target.value = "";
      }} />

      {shapeMenu && !focusMode && (
        <section className="popover-bar shape-popover" role="toolbar" aria-label="图形与文字工具">
          {[
            ["line", "线段 (L)", Minus],
            ["arrow", "箭头 (A)", MoveUpRight],
            ["rectangle", "矩形 (R)", Square],
            ["ellipse", "椭圆 (O)", Circle],
            ["diamond", "菱形 (D)", Diamond],
            ["text", "文字 (T)", Type],
          ].map(([k, label, icon]) => (
            <Btn
              key={k}
              name={label}
              icon={icon}
              on={tool === k}
              onClick={() => select(k)}
            >
              <span>{label.split(" ")[0]}</span>
            </Btn>
          ))}
          <Btn
            name="插入图片"
            icon={ImageIcon}
            onClick={() => {
              setShapeMenu(false);
              pickLocalImage();
            }}
          >
            <span>图片</span>
          </Btn>
          <label className="pop-check">
            <input
              type="checkbox"
              checked={shapeDash}
              onChange={(e) => setShapeDash(e.target.checked)}
            />
            虚线
          </label>
          <label className="pop-check">
            <input
              type="checkbox"
              checked={shapeFill}
              onChange={(e) => setShapeFill(e.target.checked)}
            />
            淡填充
          </label>
        </section>
      )}

      {toolsMenu && !focusMode && (
        <section className="popover-bar tools-popover" role="toolbar" aria-label="教学扩展工具">
          <Btn
            name="函数绘图"
            icon={ChartSpline}
            onClick={() => {
              setToolsMenu(false);
              setGraphModal({ config: null, target: null });
            }}
          >
            <span>函数绘图</span>
          </Btn>
          <Btn
            name="教学素材"
            icon={Shapes}
            onClick={() => {
              setToolsMenu(false);
              setLibModal("教学");
            }}
          >
            <span>教学素材</span>
          </Btn>
          <Btn
            name="数学实验"
            icon={FlaskConical}
            onClick={() => {
              setToolsMenu(false);
              setLibModal("实验");
            }}
          >
            <span>数学实验</span>
          </Btn>
          <Btn
            name="导出当前页 PNG"
            icon={FileImage}
            onClick={() => {
              setToolsMenu(false);
              run(() => exportPagePng(doc, page));
            }}
          >
            <span>导出图片</span>
          </Btn>
          <Btn
            name="专注书写"
            icon={Focus}
            onClick={() => {
              setToolsMenu(false);
              setFocusMode(true);
            }}
          >
            <span>专注书写</span>
          </Btn>
        </section>
      )}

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
            <button type="button" onClick={() => { O(false); setV2SettingsOpen(true); }}>高级设置（公式 / AI / 同步）</button>
            <button
              type="button"
              onClick={() => {
                O(false);
                setDataHubTab("offline");
              }}
            >
              版本历史 / .mathpack 备份
            </button>
            <button
              type="button"
              onClick={() => {
                O(false);
                run(() => exportA4MathNote(doc));
              }}
            >
              导出 .mathnote 笔记包
            </button>
            <button
              type="button"
              onClick={() => {
                O(false);
                const { json, filename, report } = exportOfficialExcalidraw({
                  title: doc.title,
                  pages: doc.pages.map((p) => {
                    const sz = pageSize(p);
                    return { id: p.id, width: sz.w, height: sz.h, items: p.items || [] };
                  }),
                });
                setExcalidrawReport(report);
                const a = document.createElement("a");
                a.href = URL.createObjectURL(
                  new Blob([json], { type: "application/json" }),
                );
                a.download = filename;
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 15000);
              }}
            >
              导出官方 .excalidraw
            </button>
            <button
              type="button"
              onClick={() => {
                O(false);
                const picker = document.createElement("input");
                picker.type = "file";
                picker.accept = ".excalidraw,application/json";
                picker.onchange = () => {
                  const f = picker.files?.[0];
                  if (!f) return;
                  run(async () => {
                    const imported = importOfficialExcalidraw(await f.text());
                    const nextItems = imported.elements
                      .filter((el) => !String(el.id || "").startsWith("a4_frame_"))
                      .map((el) => {
                        const fileData = el.fileId && imported.files[el.fileId]?.dataURL;
                        return fileData ? { ...el, url: fileData } : el;
                      });
                    change({ items: [...page.items, ...nextItems] });
                    setExcalidrawReport({
                      totalElements: nextItems.length,
                      formulaCount: imported.restoredFormulas,
                      interactiveDegradedCount: 0,
                      videoDegradedCount: 0,
                      unsupportedNotes: [],
                      warnings: imported.warnings,
                    });
                  });
                };
                picker.click();
              }}
            >
              导入 .excalidraw
            </button>
            <button type="button" onClick={() => O(false)}>
              完成
            </button>
          </div>
        </section>
      )}

      <div className="workspace">
        {rail && !focusMode && (
          <aside className="a4-floating-rail glass-regular">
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
                <Btn name="关闭导航" icon={X} onClick={() => { R(false); chrome.setLeftDrawerOpen(false); }} />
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
          onScroll={() => refreshChromePosition(n => n + 1)}
          onPointerDown={() => {
            O(false);
            setShapeMenu(false);
            setToolsMenu(false);
            setCtxMenu(null);
          }}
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
            onPointerDown={e => { start(e); if (gesture.current && ['pen','touch'].includes(e.pointerType)) { document.documentElement.dataset.writing = 'true'; chrome.setPalmAvoidanceActive(e.clientY >= innerHeight - 80); } else if (!gesture.current) { document.documentElement.dataset.writing = 'false'; chrome.setPalmAvoidanceActive(false); } }}
            onPointerMove={e => { drag(e); if (document.documentElement.dataset.writing === 'true') chrome.setPalmAvoidanceActive(e.clientY >= innerHeight - 80); }}
            onPointerUp={e => { end(e); document.documentElement.dataset.writing = 'false'; chrome.setPalmAvoidanceActive(false); }}
            onPointerCancel={e => { end(e); document.documentElement.dataset.writing = 'false'; chrome.setPalmAvoidanceActive(false); }}
            onLostPointerCapture={e => { end(e); document.documentElement.dataset.writing = 'false'; chrome.setPalmAvoidanceActive(false); }}
            onDoubleClick={(e) => {
              if (isReadOnlyCollab()) return;
              const [x, y] = point(e);
              const hit = hitTestItem(
                x,
                y,
                (i) =>
                  i.type === "text" ||
                  !!i.customData?.excalimath_latex || !!i.customData?.mathObjectV2?.latex ||
                  i.customData?.excalimath_type === "graph" ||
                  !!i.customData?.geogebra,
              );
              if (!hit) return;
              if (hit.type === "text" && !hit.locked) {
                setTextEditor({
                  x: hit.x,
                  y: hit.y,
                  value: hit.text || "",
                  target: hit,
                  fontSize: hit.fontSize || 20,
                  color: hit.strokeColor || prefs.pen,
                });
              } else if (hit.customData?.excalimath_type === "graph" && !hit.locked) {
                try {
                  setGraphModal({
                    config: JSON.parse(hit.customData.excalimath_graph_config),
                    target: hit,
                  });
                } catch {}
              } else if ((hit.customData?.excalimath_latex || hit.customData?.mathObjectV2?.latex) && !hit.locked) {
                edit(hit);
              } else if (hit.customData?.geogebra && geoOrigin) {
                setGeoSession({ item: hit });
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault(); const [x,y] = point(e), hit = hitTestItem(x,y);
              const kind = !hit ? "blank" : (hit.customData?.excalimath_latex || hit.customData?.mathObjectV2?.latex) ? "formula" : hit.customData?.geogebra?.b64 ? "geogebra" : hit.type === "text" ? "text" : hit.customData?.excalimath_type === "graph" ? "graph" : "object";
              setCtxMenu({ x: Math.max(8, Math.min(innerWidth - 236, e.clientX)), y: Math.max(8, Math.min(innerHeight - 360, e.clientY)), pageX: x, pageY: y, item: hit, kind });
            }}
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
                (sel[0].type === "image" || isShape(sel[0])) &&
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
            {textEditor && (
              <div
                className="a4-text-editor"
                style={{
                  left: (textEditor.x / pw) * 100 + "%",
                  top: (textEditor.y / ph) * 100 + "%",
                }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <textarea
                  autoFocus
                  aria-label="输入文字内容"
                  rows={3}
                  placeholder="输入文字（Ctrl+Enter 确定）"
                  value={textEditor.value}
                  onChange={(e) =>
                    setTextEditor((t) => ({ ...t, value: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      commitTextEditor();
                    } else if (e.key === "Escape") {
                      setTextEditor(null);
                    }
                  }}
                />
                <div className="a4-te-bar">
                  <select
                    aria-label="字号"
                    value={textEditor.fontSize}
                    onChange={(e) =>
                      setTextEditor((t) => ({
                        ...t,
                        fontSize: Number(e.target.value),
                      }))
                    }
                  >
                    {[14, 18, 20, 26, 34, 46].map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}px
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="primary"
                    onClick={commitTextEditor}
                  >
                    确定
                  </button>
                  <button type="button" onClick={() => setTextEditor(null)}>
                    取消
                  </button>
                </div>
              </div>
            )}
            {missingBanner && (
              <div
                className="missing-pdf-bar"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <span>此设备缺少原 PDF 文件，可重新关联恢复清晰背景</span>
                <button className="relink-btn" onClick={() => { relinkTarget.current=missingBanner; input.current?.click(); }}>重新关联原 PDF</button>
              </div>
            )}
          </div>
        </div>
        {aiOpen && !focusMode && (
          <aside
            className="orca-a4-dock glass-regular"
            data-orca-dock={orcaDock}
            aria-label="Orca AI 工作台"
          >
            <WorkspacePanel
              open={aiOpen}
              onClose={() => { setAiOpen(false); chrome.setRightDrawerOpen(false); }}
              adapter={a4Adapter}
              isDark={isDarkTheme}
              dock={orcaDock}
              onDockChange={setOrcaDock}
            />
          </aside>
        )}
      </div>

      {shapeSel && !focusMode && (
        <div className="a4-shape-bar" onPointerDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => {
              const nextColor =
                colors[(colors.indexOf(shapeSel.strokeColor) + 1) % colors.length];
              change(
                {
                  items: page.items.map((el) =>
                    el.id === shapeSel.id ? modify(el, { strokeColor: nextColor }) : el,
                  ),
                },
                [shapeSel.id],
              );
            }}
          >
            换色
          </button>
          {shapeSel.type === "text" ? (
            <button
              type="button"
              onClick={() =>
                setTextEditor({
                  x: shapeSel.x,
                  y: shapeSel.y,
                  value: shapeSel.text || "",
                  target: shapeSel,
                  fontSize: shapeSel.fontSize || 20,
                  color: shapeSel.strokeColor || prefs.pen,
                })
              }
            >
              编辑文字
            </button>
          ) : (
            <>
              {["rectangle", "ellipse", "diamond"].includes(shapeSel.type) && (
                <button
                  type="button"
                  onClick={() =>
                    change(
                      {
                        items: page.items.map((el) =>
                          el.id === shapeSel.id
                            ? modify(el, {
                                backgroundColor:
                                  el.backgroundColor &&
                                  el.backgroundColor !== "transparent"
                                    ? "transparent"
                                    : (el.strokeColor || "#2065ce") + "22",
                              })
                            : el,
                        ),
                      },
                      [shapeSel.id],
                    )
                  }
                >
                  {shapeSel.backgroundColor &&
                  shapeSel.backgroundColor !== "transparent"
                    ? "去填充"
                    : "淡填充"}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  change(
                    {
                      items: page.items.map((el) =>
                        el.id === shapeSel.id
                          ? modify(el, {
                              strokeStyle:
                                el.strokeStyle === "dashed" ? "solid" : "dashed",
                            })
                          : el,
                      ),
                    },
                    [shapeSel.id],
                  )
                }
              >
                {shapeSel.strokeStyle === "dashed" ? "实线" : "虚线"}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              const cloned = clonePageItems([shapeSel], page.id, 16, 16, pw, ph);
              change({ items: [...page.items, ...cloned] }, cloned.map((el) => el.id));
            }}
          >
            复制
          </button>
          <button
            type="button"
            onClick={() =>
              change(
                {
                  items: page.items.map((el) =>
                    el.id === shapeSel.id ? modify(el, { locked: true }) : el,
                  ),
                },
                [],
              )
            }
          >
            锁定
          </button>
        </div>
      )}

      {ctxMenu && (() => {
        const { item: target, kind } = ctxMenu, readOnly = isReadOnlyCollab();
        const latex = target?.customData?.mathObjectV2?.latex || target?.customData?.excalimath_latex;
        const close = fn => () => { setCtxMenu(null); fn(); };
        const labels = { formula: "LaTeX 公式", geogebra: "GeoGebra 构造", text: "文本对象", graph: "函数图像", object: "页面元素", blank: "页面快捷操作" };
        return <div className="a4-ctx-menu glass-regular" style={{left:ctxMenu.x,top:ctxMenu.y}} onPointerDown={e => e.stopPropagation()}>
          <div className="a4-ctx-head">{labels[kind]}</div>
          {kind === "formula" && <>{!readOnly && <><button disabled={target.locked} onClick={close(() => edit(target))}>编辑公式</button><button onClick={close(() => { const spec = latexToGeoGebra(latex); if (spec.ok) setGeoSession({ item:null, plot:{expr:spec.expr,commands:spec.commands,latex} }); else S(spec.error || "无法转换此公式"); })}>发送到 GeoGebra 绘制函数</button></>}
          <button onClick={close(() => navigator.clipboard?.writeText(latex))}>复制 LaTeX</button>{!readOnly && <>{calcReady && <><button onClick={close(() => openCalc({expr:latex,op:/=|<|>/.test(latex)?"solve":"simplify"}))}>SymPy 计算</button><button onClick={close(() => openCalc({expr:latex,op:"verify"}))}>等价验证</button></>}<button onClick={close(() => { setAiOpen(true); chrome.setRightDrawerOpen(true); })}>打开 Orca AI</button></>}</>}
          {!readOnly && kind === "geogebra" && <><button disabled={target.locked} onClick={close(() => setGeoSession({item:target}))}>编辑 GeoGebra 构造</button><button onClick={close(async () => { try { await saveCustomTemplate({name:"A4模板 " + new Date().toLocaleTimeString("zh-CN",{hour12:false}),category:"我的模板",b64:target.customData.geogebra.b64,mode:target.customData.geogebra.mode || "classic"}); S("已保存到 GeoGebra 常用模板库"); } catch { S("保存模板失败"); } })}>存为常用 .ggb 模板</button></>}
          {!readOnly && kind === "text" && <><button disabled={target.locked} onClick={close(() => setTextEditor({x:target.x,y:target.y,value:target.text || "",target,fontSize:target.fontSize || 20,color:target.strokeColor || prefs.pen}))}>编辑文本</button><button onClick={close(() => navigator.clipboard?.writeText(target.text || ""))}>复制文本</button></>}
          {!readOnly && kind === "graph" && <button disabled={target.locked} onClick={close(() => { try { setGraphModal({config:JSON.parse(target.customData.excalimath_graph_config),target}); } catch { S("无法读取函数图像配置"); } })}>编辑函数图像</button>}
          {!readOnly && kind !== "blank" && <><hr /><button onClick={close(() => { const copy={...target,id:uid(),x:Math.max(0,Math.min(pw-target.width,target.x+20)),y:Math.max(0,Math.min(ph-target.height,target.y+20))}; change({items:[...page.items,copy]},[copy.id]); })}>复制副本</button><button onClick={close(() => change({items:page.items.map(i => i.id === target.id ? {...i,locked:!i.locked}:i)}))}>{target.locked ? "解锁":"锁定"}</button><button onClick={close(() => change({items:[...page.items.filter(i => i.id !== target.id),target]}))}>置于顶层</button><button onClick={close(() => change({items:[target,...page.items.filter(i => i.id !== target.id)]}))}>置于底层</button><button className="danger" disabled={target.locked} onClick={close(() => change({items:page.items.filter(i => i.id !== target.id)}))}>删除</button></>}
          {!readOnly && kind === "blank" && <><button onClick={close(() => setFormulaEdit({initial:"",target:null}))}>插入数学公式</button><button onClick={close(() => setMer("pad"))}>手写转 LaTeX (OCR)</button><button onClick={close(() => setGeoSession({item:null}))}>打开 GeoGebra</button><button onClick={close(() => setTextEditor({x:Math.max(8,Math.min(pw-180,ctxMenu.pageX)),y:Math.max(8,Math.min(ph-44,ctxMenu.pageY)),value:"",target:null,fontSize:20,color:prefs.pen}))}>插入文本</button><hr /><button onClick={close(() => add())}>新建下一页</button></>}
        </div>;
      })()}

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
          initialStyle={formulaEdit.initialStyle}
          editing={!!formulaEdit.target}
          renderFormula={formula}
          onMer={() => A("pad")}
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
          onBatchConfirm={(items) => {
            putBatchFormulas(items);
            setFormulaEdit(null);
          }}
          onConfirm={(tex, svg, w, h, meta) => {
            put(tex, svg, w, h, formulaEdit.target, meta);
            setFormulaEdit(null);
          }}
        />
      )}

      {graphModal && (
        <div
          className="veil"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") setGraphModal(null);
          }}
        >
          <section
            className="a4-panel-modal a4-graph-modal"
            role="dialog"
            aria-label="函数绘图"
            aria-modal="true"
          >
            <div className="row">
              <h2>函数绘图</h2>
              <Btn name="关闭" icon={X} onClick={() => setGraphModal(null)} />
            </div>
            <Suspense fallback={<p>正在加载函数绘图…</p>}>
              <GraphPanel
                visible
                isDark={isDarkTheme}
                editingConfig={graphModal.config}
                onClose={() => setGraphModal(null)}
                onInsert={(config, svg, w, h) => {
                  putGraph(config, svg, w, h, graphModal.target);
                  setGraphModal(null);
                }}
              />
            </Suspense>
          </section>
        </div>
      )}

      {libModal && (
        <div
          className="veil"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") setLibModal("");
          }}
        >
          <section
            className="a4-panel-modal a4-lib-modal"
            role="dialog"
            aria-label={libModal === "实验" ? "数学实验" : "教学素材"}
            aria-modal="true"
          >
            <div className="row">
              <h2>{libModal === "实验" ? "数学实验室" : "教学素材库"}</h2>
              <Btn name="关闭" icon={X} onClick={() => setLibModal("")} />
            </div>
            <Suspense fallback={<p>正在加载教学素材…</p>}>
              <LibraryPanel
                key={libModal}
                initialMode={libModal}
                api={api}
                visible
                isDark={isDarkTheme}
                onClose={() => setLibModal("")}
                onInsert={(shape) => {
                  putLegacyShape(shape);
                  setLibModal("");
                }}
                onInsertItem={(item) => {
                  putLibItem(item);
                  setLibModal("");
                }}
                onInsertWidgetSvg={(svg, title) => {
                  placeImageElement(svg, 320, 265, { excalimath_lab: title });
                  setLibModal("");
                }}
              />
            </Suspense>
          </section>
        </div>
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

      {geoOrigin && (geoSession || geoSel || geoWarm) && (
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

            <div className="shelf-layout">
              <aside className="shelf-sidebar">
                <h3>A4 笔记本分组</h3>
                <div className="shelf-chips">{["全部", "已置顶", ...subjects.slice(1)].map(sub => <button key={sub} type="button" aria-pressed={shelfSubject === sub} onClick={() => setShelfSubject(sub)}>{sub === "全部" ? "全部笔记" : sub} <span>{sub === "全部" ? list.length : sub === "已置顶" ? list.filter(b => b.pinned).length : list.filter(b => b.subject === sub).length}</span></button>)}</div>
                <h3>无限画布（跨模式直达）</h3>
                <div className="shelf-canvas-links"><button type="button" onClick={() => location.assign(boardBase + "?open=library")}>打开无限画布书架</button><button type="button" onClick={() => location.assign(boardBase + "?newBoard=1")}>＋ 新建无限画布</button></div>
              </aside>
              <div className="shelf-main">
            <div className="shelf-tools">
              <input
                type="search"
                aria-label="搜索笔记"
                placeholder="搜索笔记名称或科目"
                value={shelfQuery}
                onChange={(e) => setShelfQuery(e.target.value)}
              />
              <select aria-label="排序" value={shelfSort} onChange={(e) => setShelfSort(e.target.value)}><option value="updated">最近更新</option><option value="name">名称排序</option></select>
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
                          {b.id === doc.id && <em className="shelf-tag">当前</em>}
                          {b.subject ? (
                            <em className="shelf-tag">{b.subject}</em>
                          ) : null}
                        </span>
                        <small>{b.count} 页 · {b.updated ? new Date(b.updated).toLocaleString("zh-CN") : ""}</small>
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
                            if (b.id === doc.id) D({ ...doc, pinned: !b.pinned });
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
                      <button type="button" onClick={() => run(async () => { await flushSave(); await duplicateBook(b.id); L(await shelf(true)); })}>复制</button>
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
              </div>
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

      {modal === "collab" && (
        <div
          className="veil"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") M("");
          }}
        >
          <section
            className="a4-collab-modal"
            role="dialog"
            aria-label="实时协作"
            aria-modal="true"
          >
            <div className="row">
              <h2>A4 实时协作</h2>
              <Btn name="关闭" icon={X} onClick={() => M("")} />
            </div>

            {!collabState.active ? (
              <div className="a4-collab-body">
                <p>
                  创建协作房间后，局域网设备可通过链接同步书写、PDF 底图、公式与图形，并在断网恢复后自动合并重连期间修改。
                </p>
                <div className="a4-collab-actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={async () => {
                      const id = await collabRef.current?.startRoom();
                      if (id) setCollabHostRoom(id);
                    }}
                  >
                    开始协作
                  </button>
                </div>
                <hr />
                <label className="a4-collab-join">
                  <span>加入已有房间</span>
                  <div className="row">
                    <input
                      aria-label="房间号或协作链接"
                      placeholder="粘贴 20 位房间号或完整链接"
                      value={collabInput}
                      onChange={(e) => setCollabInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          collabRef.current?.joinRoom(collabInput);
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        setCollabHostRoom("");
                        await collabRef.current?.joinRoom(collabInput);
                      }}
                    >
                      加入协作
                    </button>
                  </div>
                </label>
              </div>
            ) : (
              <div className="a4-collab-body">
                <div className="a4-collab-status">
                  <strong>
                    {collabState.status === "online"
                      ? `已连接 · 在线 ${collabState.peers || 1} 人`
                      : collabState.status === "offline"
                        ? "离线缓存中（重连后自动合并同步）"
                        : collabState.status === "error"
                          ? "同步遇到异常"
                          : "正在连接协作房间…"}
                  </strong>
                  <span>房间号：{collabState.roomId}</span>
                </div>
                <div className="row">
                  <input
                    aria-label="协作链接"
                    readOnly
                    value={
                      window.location.origin +
                      window.location.pathname +
                      "#room=" +
                      collabState.roomId
                    }
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const url =
                        window.location.origin +
                        window.location.pathname +
                        "#room=" +
                        collabState.roomId;
                      try {
                        await navigator.clipboard.writeText(url);
                      } catch {
                        const ta = document.createElement("textarea");
                        ta.value = url;
                        ta.style.position = "fixed";
                        ta.style.opacity = "0";
                        document.body.appendChild(ta);
                        ta.select();
                        document.execCommand("copy");
                        ta.remove();
                      }
                      setCollabCopied(true);
                      setTimeout(() => setCollabCopied(false), 1800);
                    }}
                  >
                    {collabCopied ? "已复制" : "复制链接"}
                  </button>
                </div>
                <div className="a4-collab-toggles">
                  <label>
                    <input
                      type="checkbox"
                      checked={collabState.viewOnly}
                      onChange={(e) =>
                        collabRef.current?.setViewOnly(e.target.checked)
                      }
                    />
                    只读观看模式
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={collabState.following}
                      onChange={(e) =>
                        collabRef.current?.setFollowing(e.target.checked)
                      }
                    />
                    跟随协作者翻页
                  </label>
                </div>
                <div className="a4-collab-actions">
                  <button
                    type="button"
                    disabled={collabState.viewOnly}
                    onClick={() =>
                      collabRef.current?.broadcastPage(page.id, idx)
                    }
                  >
                    推送当前页给同伴
                  </button>
                  <button
                    type="button"
                    onClick={() => collabRef.current?.syncNow()}
                  >
                    立即同步
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      setCollabHostRoom("");
                      collabRef.current?.leaveRoom();
                      M("");
                    }}
                  >
                    结束协作
                  </button>
                </div>
              </div>
            )}

            {collabState.error && (
              <p className="a4-collab-err">{collabState.error}</p>
            )}
          </section>
        </div>
      )}

      {pasteLatexPrompt && (
        <div className="mb-v2-latex-toast" role="status">
          <span>已自动转换 {pasteLatexPrompt.count} 个 LaTeX 公式</span>
          <button
            type="button"
            onClick={() => {
              if (pasteLatexPrompt.first) edit(pasteLatexPrompt.first);
              setPasteLatexPrompt(null);
            }}
          >
            编辑公式
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => setPasteLatexPrompt(null)}
          >
            关闭
          </button>
        </div>
      )}

      {excalidrawReport && (
        <div className="veil" onKeyDown={(e) => e.key === "Escape" && setExcalidrawReport(null)}>
          <section className="a4-panel-modal" role="dialog" aria-label="Excalidraw 兼容报告">
            <div className="row">
              <h2>Excalidraw 兼容报告</h2>
              <button type="button" onClick={() => setExcalidrawReport(null)}>关闭</button>
            </div>
            <p>
              共处理 {excalidrawReport.totalElements} 个对象，矢量公式{" "}
              {excalidrawReport.formulaCount} 条，交互对象降级{" "}
              {excalidrawReport.interactiveDegradedCount} 个，视频对象降级{" "}
              {excalidrawReport.videoDegradedCount} 个。
            </p>
            {excalidrawReport.unsupportedNotes?.map((n, i) => (
              <div key={i} className="mb-v2-compat-warn">{n}</div>
            ))}
            {excalidrawReport.warnings?.map((w, i) => (
              <div key={i} className="mb-v2-compat-warn">{w}</div>
            ))}
          </section>
        </div>
      )}

      {dataHubTab && (
        <Suspense fallback={<div className="veil"><section>正在打开数据中心…</section></div>}>
          <WorkspaceDataHub
            initialTab={dataHubTab}
            documentId={doc.id}
            activePageId={page?.id}
            doc={doc}
            hasUnsavedEdits={dirty}
            readLegacySource={(id) => get("source:" + id)}
            writeLegacySource={(id, buf) => set("source:" + id, buf)}
            onRestoreSnapshot={async (snap) => {
              if (!snap) return;
              const restored = {
                ...doc,
                ...snap,
                id: doc.id,
                pages: Array.isArray(snap.pages) && snap.pages.length ? snap.pages : doc.pages,
              };
              commit(restored);
            }}
            onSaveAsNewNotebook={async (_nb, snap) => {
              await save(snap, null);
              await reset(snap);
              L(await shelf(true));
            }}
            onRestoreTrashItem={async (item) => {
              if (item.kind === "notebook" && item.payload) {
                await save(item.payload, null);
                L(await shelf(true));
              }
            }}
            onImportMathPack={async (restoredDoc) => {
              await save(restoredDoc, null);
              await reset(restoredDoc);
              L(await shelf(true));
            }}
            onApplyResolvedDoc={async (nextDoc) => {
              commit(nextDoc);
            }}
            onClose={() => setDataHubTab(null)}
          />
        </Suspense>
      )}

      {v2SettingsOpen && <div className="mb-v2-hub-backdrop"><div className="mb-v2-hub-modal"><SettingsPanel mode="a4" onClose={() => setV2SettingsOpen(false)} onOpenDataHub={(t) => { setV2SettingsOpen(false); setDataHubTab(t); }} onOpenAi={() => { setV2SettingsOpen(false); setAiOpen(true); chrome.setRightDrawerOpen(true); }} onOpenOrcaDockChange={setOrcaDock} /></div></div>}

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

createRoot(document.getElementById("app")).render(<StudioChromeProvider mode="a4"><App /></StudioChromeProvider>);
