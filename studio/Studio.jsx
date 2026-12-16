import { saveCustomTemplate } from "../src/geo/templates";
import { latexToGeoGebra } from "../features/math/latexToGeoGebra";
import BoardLibraryModal from "../features/library/BoardLibraryModal";
import { ensureInitialBoard, getActiveBoardId, saveBoardFromApi, createBoard } from "../features/library/boards";
import SettingsPanel from "../features/settings/SettingsPanel";
import Objects from "../sdk/Objects";
import React, { useState, useEffect, useLayoutEffect } from "react";
import {
  Calculator,
  BookOpen,
  Pencil,
  MousePointer2,
  Hand,
  Square,
  Diamond,
  Circle,
  MoveUpRight,
  Minus,
  Type,
  Image,
  Eraser,
  PenTool,
  Settings2,
  FolderOpen,
  Sigma,
  ChartSpline,
  Shapes,
  ScanLine,
  FlaskConical,
  PanelRight,
  PanelLeft,
  Sun,
  Moon,
  Monitor,
  Minimize2,
  X,
  Pin,
  PinOff,
  ChevronUp,
  ChevronDown,
  Users,
  Download,
  FileImage,
  Keyboard,
  Search,
  Focus,
  Bot,
} from "lucide-react";
import WorkspacePanel from "../orca/WorkspacePanel";
import { createImageElement } from "../src/core/elementFactory";
import { freePosition } from "./position";
import { formula } from "../a4/formula";
import {
  geometryPrimitivesToElements,
  computePrimitivesBounds,
  blobToDataUrl,
  measureImageUrl,
} from "../orca/actions";
import { makeShapeElement, makeTextElement } from "../a4/shapes";
import { modify, uid } from "../notebook/model";
import { plugins, validate, card as objectCard } from "../sdk/core";
import { storeFile } from "../sdk/media";
import { GeoTool } from "../src/geo/GeoTool";
import StatusPill from "../core/StatusPill";
import { setSaveSyncStatus, getStatusSnapshot, subscribeStatus } from "../core/status";
import { getFlags } from "../core/flags";
import { getV2Db } from "../core/db";
import { createRevision } from "../core/history";
import {
  createMathObject,
  writeMathObjectToCustomData,
} from "../features/math/service";
import {
  exportOfficialExcalidraw,
  importOfficialExcalidraw,
} from "../features/math/excalidrawExport";
import WorkspaceDataHub from "../features/sync/WorkspaceDataHub";
import { initOfflineServiceWorker } from "../core/offline";
import { broadcastTabMessage, subscribeTabMessages } from "../features/sync/tabs";
import { importOfficialExcalidraw as restoreOfficialExcalidraw } from "../features/math/excalidrawExport";
import "./tokens.css";
import "../src/design-system";
import { createExcalidrawAdapter } from "../src/adapters/excalidrawAdapter";
import { StudioChromeProvider, useStudioChrome } from "../src/chrome/StudioChromeProvider";
import { TopIslands } from "../src/chrome/TopIslands";
import { FloatingToolDock } from "../src/chrome/FloatingToolDock";
import { CornerStatusPills } from "../src/chrome/CornerStatusPills";
import { FocusCapsule } from "../src/chrome/FocusCapsule";
import { SelectionContextBar } from "../src/chrome/SelectionContextBar";
import { BrushPaperPopover } from "../src/chrome/popovers/BrushPaperPopover";
import { ToolboxPopover } from "../src/chrome/popovers/ToolboxPopover";
import { InsertPopover } from "../src/chrome/popovers/InsertPopover";
import { MoreMenuPopover } from "../src/chrome/popovers/MoreMenuPopover";
import { EraserSubPopover, SelectSubPopover, ShapesSubPopover } from "../src/chrome/popovers/ToolSubPopovers";
import { DraggableHudShell } from "../src/chrome/huds/DraggableHudShell";
import { FloatingDrawerShell } from "../src/chrome/drawers/FloatingDrawerShell";
import { ElevatedSheetShell } from "../src/chrome/sheets/ElevatedSheetShell";
import "../src/chrome/chrome.css";
import "../src/chrome/overlays.css";
import "./work.css";
const list = {
  selection: [MousePointer2, "选择", "V"],
  hand: [Hand, "平移", "H"],
  freedraw: [Pencil, "书写", "P"],
  eraser: [Eraser, "橡皮", "E"],
  line: [Minus, "线段", "L"],
  arrow: [MoveUpRight, "箭头", "A"],
  rectangle: [Square, "矩形", "R"],
  ellipse: [Circle, "椭圆", "O"],
  diamond: [Diamond, "菱形", "D"],
  text: [Type, "文字", "T"],
  image: [Image, "图片", "9"],
};
import Switch from "./Switch";
const defaultTools =
  "selection hand freedraw eraser rectangle ellipse arrow text";
import "../calc/calc.css";
import Notebook from "../notebook/Notebook";
const Calc = React.lazy(() => import("../calc/Calc"));
const panels = {
  calc: [Calculator, "计算"],
  notes: [BookOpen, "笔记"],
  docs: [FolderOpen, "文档"],
  tools: [PenTool, "工具"],
  equation: [Sigma, "公式"],
  graph: [ChartSpline, "函数"],
  library: [Shapes, "素材"],
  lab: [FlaskConical, "实验"],
  settings: [Settings2, "设置"],
};
const read = (k, v) => {
  try {
    return JSON.parse(localStorage.getItem("mbs." + k)) ?? v;
  } catch {
    return v;
  }
};
function usePref(key, init) {
  const [v, set] = useState(() => read(key, init));
  useEffect(() => {
    try {
      localStorage.setItem("mbs." + key, JSON.stringify(v));
    } catch {}
  }, [key, v]);
  return [v, set];
}
function Btn({
  i: I,
  label,
  title = label,
  only = false,
  active,
  children,
  ...rest
}) {
  return (
    <button
      className={"mb-btn " + (only ? "square" : "")}
      onMouseUp={(e) => {
        if (e.detail) e.currentTarget.blur();
      }}
      title={title}
      aria-label={label}
      aria-pressed={active}
      type="button"
      {...rest}
    >
      {I && <I size={19} />}
      {!only && label}
      {children}
    </button>
  );
}
function Grip({ edge, change }) {
  function move(e) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    change(
      edge === "bottom"
        ? innerHeight - e.clientY - 52
        : edge === "right"
          ? innerWidth - e.clientX
          : e.clientX -
            parseFloat(
              getComputedStyle(document.body).getPropertyValue("--rail"),
            ),
    );
  }
  return (
    <div
      className={"grip " + edge}
      role="separator"
      aria-label="拖动调整面板"
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={move}
    />
  );
}
const native = (sel) => document.querySelector("#root " + sel);
function withNativeMenu(find, action) {
  const existing = find(); if (existing) { action(existing); return; }
  const trigger = native('.main-menu-trigger'); if (!trigger) return; trigger.click();
  const wait = n => requestAnimationFrame(() => { const target = find(); if (target) action(target); else if (n > 1) wait(n - 1); }); wait(2);
}
function menu(id) { withNativeMenu(() => native('[data-testid="' + id + '"]'), item => item.click()); }
function tool(api, id) {
  const radio = native('[data-testid="toolbar-' + id + '"]');
  if (radio) radio.click();
  else api.setActiveTool({ type: id });
}
function clamp(n, min, max) {
  return Math.min(max, Math.max(n, min));
}
export class Guard extends React.Component {
  state = { fail: false };
  static getDerivedStateFromError() {
    return { fail: true };
  }
  render() {
    return this.state.fail ? (
      <div className="mb-body" role="alert">
        组件未能加载。请先保存画稿，刷新后重试。
        <Btn label="关闭" onClick={this.props.close} />
      </div>
    ) : (
      this.props.children
    );
  }
}
function PanelShell({panel,show,title,close,children}) {
 if (!show) return <div style={{display:'none'}}>{children}</div>;
 if (panel === 'notes') return <FloatingDrawerShell side="left" title={title} onClose={close}>{children}</FloatingDrawerShell>;
 if (panel === 'settings') return <ElevatedSheetShell open title={title} onClose={close}>{children}</ElevatedSheetShell>;
 return <DraggableHudShell title={title} onClose={close}>{children}</DraggableHudShell>;
}
function SpatialChrome({adapter,api,info,activeBrush,panel,setPanel,aiOpen,setAiOpen,openMer,launchCalc,setMenu}) {
 const c=useStudioChrome(); const [writing,setWriting]=useState(false);
 useEffect(()=>subscribeStatus(()=>setStatusVersion(v=>v+1)),[]); const [,setStatusVersion]=useState(0);
 const selection=adapter.getSelection(), state=api.getAppState(), pen=c.penSlots[c.activePenIndex];
 useEffect(()=>{if(pen) adapter.applyPenPreset(pen)},[pen]);
 const close=()=>c.setActivePopover(null);
 useEffect(()=>{ const down=e=>{if(!e.target.closest?.('#root') || !['pen','touch'].includes(e.pointerType))return;document.documentElement.dataset.writing='true';setWriting(true);if(c.dockPosition==='bottom' && e.clientY>=innerHeight-80)c.setPalmAvoidanceActive(true);};const end=()=>{delete document.documentElement.dataset.writing;setWriting(false);c.setPalmAvoidanceActive(false)};window.addEventListener('pointerdown',down,true);window.addEventListener('pointerup',end,true);window.addEventListener('pointercancel',end,true);return()=>{window.removeEventListener('pointerdown',down,true);window.removeEventListener('pointerup',end,true);window.removeEventListener('pointercancel',end,true);end()};},[c.dockPosition]);
 const prevLeft=React.useRef(c.leftDrawerOpen), prevRight=React.useRef(c.rightDrawerOpen);
 useEffect(()=>{if(prevLeft.current!==c.leftDrawerOpen){prevLeft.current=c.leftDrawerOpen;setPanel(c.leftDrawerOpen?'notes':'');}},[c.leftDrawerOpen]);
 useEffect(()=>{if(prevRight.current!==c.rightDrawerOpen){prevRight.current=c.rightDrawerOpen;setAiOpen(c.rightDrawerOpen);}},[c.rightDrawerOpen]);
 useEffect(()=>{const open=panel==='notes';prevLeft.current=open;c.setLeftDrawerOpen(open)},[panel]);
 useEffect(()=>{prevRight.current=aiOpen;c.setRightDrawerOpen(aiOpen)},[aiOpen]);
 const act=(id)=>{const map={ai:'ai-explain',ggb:'ggb-plot',copy:'duplicate',pauseSnap:'suspend-snap'};if(id==='edit'){const el=api.getSceneElements().find(e=>state.selectedElementIds?.[e.id]);if(selection.kind==='formula' && el){setPanel('equation');window.dispatchEvent(new CustomEvent('mb-edit-formula',{detail:{elementId:el.id,expr:selection.payload?.latex}}));}else if(selection.kind==='geogebra')adapter.onOpenGgb?.();}else if(id==='verify')launchCalc(selection.payload?.latex,'verify');else if(id==='copyLatex')navigator.clipboard?.writeText(selection.payload?.latex||'');else if(id==='template'){const e=api.getSceneElements().find(e=>state.selectedElementIds?.[e.id]);if(e?.customData?.geogebra?.b64)saveCustomTemplate({name:'画布模板 '+new Date().toLocaleTimeString('zh-CN'),category:'我的模板',b64:e.customData.geogebra.b64,mode:e.customData.geogebra.mode||'classic'});}else if(id==='more'){const b=selection.boundsViewport;const el=api.getSceneElements().find(e=>state.selectedElementIds?.[e.id]);if(el) {const kind=selection.kind==='formula'?'formula':selection.kind==='geogebra'?'geogebra':selection.kind==='interactive'?'interactive':'ink_or_image';setMenu({x:Math.max(8,Math.min(innerWidth-236,b.x)),y:Math.max(12,Math.min(innerHeight-495,b.y)),hit:el,kind,expr:selection.payload?.latex});}}else adapter.runSelectionAction(map[id]||id)};
 const more=id=>{close();if(id==='dock')c.setDockPosition(c.dockPosition==='bottom'?'top':'bottom');else if(id==='hand')c.setHandPreference(c.handPreference==='right'?'left':'right');else if(id==='transparency')c.setReducedTransparency(!c.reducedTransparency);else if(id==='settings')setPanel('settings');else if(id==='history')adapter.onOpenVersionHistory?.();else if(id==='new'){if(location.hash.startsWith('#room='))alert('协作房间中无法新建本地画布');else createBoard(api,{}).catch(err=>alert(String(err)));}else if(id==='grid')adapter.setBackgroundOrPaper({showGrid:!state.gridSize});else if(id==='snap')adapter.setBackgroundOrPaper({snapToObjects:!state.objectsSnapModeEnabled});else if(id==='readonly')api.updateScene({appState:{viewModeEnabled:!state.viewModeEnabled}});else if(id==='statistics')api.updateScene({appState:{stats:{...(state.stats||{}),open:!state.stats?.open}}});else if(id==='theme')api.updateScene({appState:{theme:state.theme==='dark'?'light':'dark'}});else {const m={open:'open-file',find:'find',commands:'command-palette',reset:'reset',png:'export-png',export:'export-excalidraw',import:'import-excalidraw',pdf:'export-pdf'};if(m[id])adapter.openNativeAction(m[id]);else if(id==='help')menu('help-menu-item');}};
 const change=(key,value)=>{if(['background','grid','snap'].includes(key))adapter.setBackgroundOrPaper(key==='background'?{bgColor:value}:key==='grid'?{showGrid:value}:{snapToObjects:value});else if(['width','pressure','smoothing'].includes(key)){c.setPenSlots(slots=>slots.map((p,i)=>i===c.activePenIndex?{...p,[key]:key==='smoothing'?(value?0.5:0):value}:p));}};
 const pop={onClose:close,dockPosition:c.dockPosition};
 return <><TopIslands adapter={adapter}/><FloatingToolDock adapter={adapter} activeTool={{selection:'select',freedraw:activeBrush}[info.tool]||info.tool}/><CornerStatusPills adapter={adapter} stats={`${info.count||0} 个元素`}/><FocusCapsule adapter={adapter}/>
 {!writing && selection.kind!=='none' && selection.boundsViewport && <SelectionContextBar mode="infinite" locked={selection.locked} selection={{type:selection.kind,count:selection.count,boundsViewport:{left:selection.boundsViewport.x,top:selection.boundsViewport.y,right:selection.boundsViewport.x+selection.boundsViewport.width,bottom:selection.boundsViewport.y+selection.boundsViewport.height}}} onAction={act}/>}
 <div className={'spatial-popover-anchor '+c.dockPosition}>
 <BrushPaperPopover {...pop} open={c.activePopover==='brush-paper'} mode="infinite" color={pen.color} width={pen.width} pressure={pen.pressure} smoothing={!!pen.smoothing} palmRejection={true} rulerGuides={false} grid={!!state.gridSize} snap={!!state.objectsSnapModeEnabled} background={state.viewBackgroundColor||'#ffffff'} paper="空白" onChange={change} onOpenProperties={()=>{close();adapter.openNativeAction('toggle-native-inspector')}}/>
 <ToolboxPopover {...pop} open={c.activePopover==='toolbox'} pinned={c.pinnedToolboxIds} onOpen={id=>{close();adapter.onOpenToolboxItem?.(id)}} onTogglePin={id=>c.setPinnedToolboxIds(c.pinnedToolboxIds.includes(id)?c.pinnedToolboxIds.filter(x=>x!==id):[...c.pinnedToolboxIds,id].slice(0,4))}/>
 <InsertPopover {...pop} open={c.activePopover==='insert'} mode="infinite" onAction={id=>{close();if(id==='embed')document.querySelector('.mo-add')?.click();else if(id==='batch')window.dispatchEvent(new Event('smart-layout'));else adapter.setActiveTool(id)}}/>
 <MoreMenuPopover {...pop} open={c.activePopover==='more'} onAction={more}/>
 <EraserSubPopover {...pop} open={c.activePopover==='eraser-sub'} onAction={id=>{close();if(id==='clear')adapter.openNativeAction('reset');else adapter.setActiveTool('eraser')}}/>
 <SelectSubPopover {...pop} open={c.activePopover==='select-sub'} onAction={()=>{close();adapter.setActiveTool('select')}}/>
 <ShapesSubPopover {...pop} open={c.activePopover==='shapes-sub'} onAction={id=>{close();adapter.setActiveTool(id)}}/>
 <ShapesSubPopover {...pop} open={c.activePopover==='tools-custom'} onAction={id=>{close();adapter.setActiveTool(id)}}/>
 </div></>;
}

export default function Studio(props) { return <StudioChromeProvider><StudioInner {...props} /></StudioChromeProvider>; }
function StudioInner({
  api,
  t,
  activeTab,
  switchTab,
  handleClose,
  mer,
  openMer,
  picked,
  insertCalc,
  geo,
  setGeo,
  children,
}) {
  const chrome = useStudioChrome();
  const mode = 0, // preserve the original drawing layout and pins
    [layouts, setLayouts] = usePref("layout", {}),
    [recent, setRecent] = usePref("recent", []),
    [order, setOrder] = usePref("pins", {}),
    [theme, setTheme] = usePref("theme", "system"),
    [lefty, setLefty] = usePref("lefty", false),
    [rail, setRail] = usePref("rail", true),
    [aiOpen, setAiOpen] = useState(false),
    [aiWidth, setAiWidth] = usePref("aiWidth", 380),
    [orcaDock, setOrcaDock] = usePref("orcaDock", "right");
  const [activeBrush,setActiveBrush]=useState('pen');
  const brushRef=React.useRef('pen'), penWidthRef=React.useRef(2);
  const [sceneState, setSceneState] = useState(() => api.getAppState());
  const [language, setLanguage] = useState(() => native('.dropdown-select__language')?.value || localStorage.getItem('i18nextLng') || 'zh-CN');
  useEffect(() => api.onChange((_elements, state) => setSceneState(state)), [api]);
  const setAppearance = id => { setTheme(id); api.updateScene({ appState: { theme: id === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : id } }); };
  const themeButtons = () => <div className="mb-line">{[['light','浅色',Sun],['dark','深色',Moon],['system','系统',Monitor]].map(([id,label,i]) => <Btn key={id} i={i} label={label} active={theme === id} onClick={() => setAppearance(id)} />)}</div>;
  const backgroundSwatches = () => { const current = (sceneState?.viewBackgroundColor || '#ffffff').toLowerCase(); const update = color => api.updateScene({ appState: { viewBackgroundColor: color } }); return <div className="mb-bg-swatches">{['#ffffff','#f8f9fa','#f5faff','#fffce8','#fdf8f6','#121212'].map(color => <button key={color} type="button" aria-label={'画布背景 ' + color} aria-pressed={current === color} className={current === color ? 'active' : ''} style={{ background: color }} onClick={() => update(color)} />)}<input type="color" aria-label="自定义画布背景" value={/^#[0-9a-f]{6}$/.test(current) ? current : '#ffffff'} onChange={e => update(e.target.value)} /></div>; };
  const changeLanguage = lang => { const alreadyOpen = !!native('.dropdown-select__language'); withNativeMenu(() => native('.dropdown-select__language'), select => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, lang); select.dispatchEvent(new Event('change', { bubbles: true })); setLanguage(lang); if (!alreadyOpen) native('.main-menu-trigger')?.click(); }); };
  const [boardLibraryOpen, setBoardLibraryOpen] = useState(false);
  useEffect(() => {
    let alive = true, timer, ready = false;
    const inRoom = () => location.hash.startsWith("#room=");
    const init = async () => {
      if (inRoom()) return;
      await ensureInitialBoard(api);
      if (!alive || inRoom()) return;
      ready = true;
      const url = new URL(location.href);
      const openLibrary = url.searchParams.get("open") === "library";
      const newBoard = url.searchParams.get("newBoard") === "1";
      if (openLibrary) url.searchParams.delete("open");
      if (newBoard) url.searchParams.delete("newBoard");
      if (openLibrary || newBoard) history.replaceState(history.state, "", url);
      if (newBoard) await createBoard(api, {});
      if (openLibrary && alive) setBoardLibraryOpen(true);
    };
    init().catch(console.error);
    const off = api.onChange(() => {
      if (!ready || inRoom()) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (!alive || inRoom()) return;
        const active = await getActiveBoardId();
        if (active && !inRoom()) await saveBoardFromApi(active, api);
      }, 1500);
    });
    return () => { alive = false; clearTimeout(timer); off?.(); };
  }, [api]);
  const openBoards = () => {
    if (location.hash.startsWith("#room=")) { alert("协作房间中无法使用本地画布书架"); return; }
    setBoardLibraryOpen(true);
  };
  const initialRoomRef = React.useRef(
    typeof location !== "undefined" && location.hash.startsWith("#room=")
      ? location.hash
      : "",
  );
  const layout = layouts[mode] || {},
    panel = layout.panel === "review" ? "" : layout.panel || "";
  const update = (patch) =>
    setLayouts((v) => ({ ...v, [mode]: { ...v[mode], ...patch } }));
  const [size, setSize] = useState([innerWidth, innerHeight]),
    [focus, setFocus] = useState(false),
    [info, setInfo] = useState({});
  useEffect(() => {
    const markHost = () => {
      if (
        location.hash.startsWith("#room=") &&
        location.hash !== initialRoomRef.current
      ) {
        try {
          sessionStorage.setItem("mbs.room.host." + location.hash, "1");
        } catch {}
      }
    };
    markHost();
    window.addEventListener("hashchange", markHost);
    return () => window.removeEventListener("hashchange", markHost);
  }, [info.peers]);
  const [width, height] = size,
    compact =
      width <= 1050 ||
      height < 580 ||
      (width <= 1366 && matchMedia("(pointer:coarse)").matches),
    small = width < 690,
    side = lefty && compact;
  const pins = order[mode] || defaultTools.split(" ");
  const setPins = (p) => setOrder({ ...order, [mode]: p });
  const open = (id) => {
    if (mer || geo) return;
    update({ panel: id === panel ? "" : id });
  };
  const close = () => {
    handleClose();
    update({ panel: "" });
  };
  const [seed, setSeed] = useState({}),
    [popup, setPopup] = useState(null),
    [compatReport, setCompatReport] = useState(null),
    [hubTab, setHubTab] = useState(null);

  useEffect(() => {
    initOfflineServiceWorker().catch(() => {});
    return subscribeTabMessages((msg) => {
      if (msg.type === "sync_completed") {
        setSaveSyncStatus("synced");
      }
    });
  }, []);
  const selectedFormula = () => {
    const ids = Object.keys(api.getAppState().selectedElementIds);
    return ids.length === 1
      ? api.getSceneElementsMapIncludingDeleted().get(ids[0])?.customData
          ?.excalimath_latex
      : null;
  };
  function launchCalc(expr, op) {
    setSeed({
      expr: expr || "",
      op: op || (/=|<|>/.test(expr || "") ? "solve" : "simplify"),
    });
    setFocus(false);
    update({ panel: "calc" });
    setPopup(null);
  }
  useEffect(() => {
    const send = (e) => launchCalc(e.detail.expr, e.detail.op);
    const hide = () => setPopup(null);
    const menu = (e) => {
      if (e.shiftKey || !e.target.closest?.("#root canvas")) return;
      const s = api.getAppState(),
        x = (e.clientX - s.offsetLeft) / s.zoom.value - s.scrollX,
        y = (e.clientY - s.offsetTop) / s.zoom.value - s.scrollY;
      const hit = api
        .getSceneElements()
        .slice()
        .reverse()
        .find((o) => {
          const dx = x - o.x - o.width / 2,
            dy = y - o.y - o.height / 2,
            c = Math.cos(o.angle),
            k = Math.sin(o.angle);
          return (
            !o.isDeleted && (o.customData?.excalimath_latex || o.customData?.mathObjectV2?.latex || o.customData?.geogebra?.b64 || o.customData?.mathObject || o.type === "freedraw" || o.type === "image") &&
            Math.abs(dx * c + dy * k) <= o.width / 2 &&
            Math.abs(dy * c - dx * k) <= o.height / 2
          );
        });
      if (!hit) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const kind = hit.customData?.excalimath_latex || hit.customData?.mathObjectV2?.latex ? "formula" : hit.customData?.geogebra?.b64 ? "geogebra" : hit.customData?.mathObject ? "interactive" : "ink_or_image";
      if (!s.selectedElementIds?.[hit.id]) api.updateScene({ appState: { selectedElementIds: { [hit.id]: true } } });
      setPopup({ x: Math.max(8, Math.min(innerWidth - 236, e.clientX)), y: Math.max(12, Math.min(innerHeight - 495, e.clientY)), expr: hit.customData?.excalimath_latex || hit.customData?.mathObjectV2?.latex, elementId: hit.id, hit, kind });
    };
    const dismiss = (e) => {
      if (!e.target.closest?.(".calc-menu")) hide();
    };
    const onOpenPanel = (e) => {
      const targetPanel = e.detail?.panel;
      if (targetPanel) update({ panel: targetPanel });
    };
    const onKey = (e) => { if (e.key === "Escape") hide(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("mb-calc", send);
    window.addEventListener("mb-open-panel", onOpenPanel);
    window.addEventListener("contextmenu", menu, true);
    window.addEventListener("pointerdown", dismiss, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("mb-calc", send);
      window.removeEventListener("mb-open-panel", onOpenPanel);
      window.removeEventListener("contextmenu", menu, true);
      window.removeEventListener("pointerdown", dismiss, true);
    };
  }, [mode, api]);
  const [nbHost, NB] = useState(null),
    [noting, N] = useState(false);
  const showNotes = () => {
    N(true);
    update({ panel: "notes" });
  };
  const openPanel = (id) => {
    if (!id) N(false);
    update({ panel: id });
  };
  useEffect(() => {
    if (panel === "notes") N(true);
  }, [panel]);
  const show = panel && !focus && !geo;
  const aiw =
    aiOpen && !focus && !geo && !compact
      ? orcaDock === "split"
        ? clamp(Math.round(width * 0.45), 420, Math.max(420, width - 520))
        : clamp(aiWidth || 380, 310, Math.min(540, width - 520))
      : 0;
  const nativeProps =
    !!info.props &&
    layout.props !== false &&
    !compact &&
    !focus &&
    !geo &&
    !aiOpen;
  // Keep the native inspector above its 1200 px collapse breakpoint.
  const rw = nativeProps
    ? clamp(layout.right || 232, 216, Math.min(340, width * 0.25))
    : 0;
  const lw =
    show && !compact
      ? clamp(layout.width || 370, 320, Math.min(540, width - 540))
      : 0;
  const bh = clamp(layout.height || height * 0.64, 200, height - 116);
  const pad = compact ? 0 : focus || geo ? 0 : rail ? 70 : 0;
  const tools = info.tool || "selection",
    panelKey = panel === "lab" ? "library" : panel;
  useEffect(() => {
    if (["library", "equation", "graph"].includes(panelKey))
      switchTab(panelKey);
    else handleClose();
  }, [panel, mode]);
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    function apply() {
      const color =
        theme === "system" ? (mq.matches ? "dark" : "light") : theme;
      if (api.getAppState().theme !== color)
        api.updateScene({ appState: { theme: color } });
      document.body.dataset.night = String(color === "dark");
    }
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => {
    let prev = "",
      lastTool = "",
      frame,
      v2SaveTimer,
      lastElementsRef = api.getSceneElements();
    const resize = () => setSize([innerWidth, innerHeight]);
    window.addEventListener("resize", resize);
    const scheduleV2Mirror = (elements) => {
      if (!getFlags().offlineSyncV2 || elements === lastElementsRef) return;
      lastElementsRef = elements;
      clearTimeout(v2SaveTimer);
      setSaveSyncStatus("saving");
      v2SaveTimer = setTimeout(async () => {
        try {
          const db = getV2Db();
          const curEls = api.getSceneElements();
          const sceneName = api.getAppState().name || "无限画布";
          const now = Date.now();
          await db.put("notebooks", {
            id: "infinite-board-main",
            schemaVersion: 2,
            title: sceneName,
            mode: "infinite",
            activePageId: "infinite-canvas",
            pageIds: ["infinite-canvas"],
            revision: 1,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          });
          await db.put("pages", {
            id: "infinite-canvas",
            documentId: "infinite-board-main",
            order: 0,
            paper: "空白",
            items: curEls,
            revision: 1,
            updatedAt: now,
            deletedAt: null,
          });
          setSaveSyncStatus("saved_local");
          broadcastTabMessage({
            type: "doc_updated",
            documentId: "infinite-board-main",
          });
        } catch {
          setSaveSyncStatus("error", { detail: "画布本地索引保存失败" });
        }
      }, 900);
    };
    function sync() {
      const s = api.getAppState(),
        tool = s.activeTool.type,
        count = api.getSceneElements().length;
      const sel = Object.keys(s.selectedElementIds).length;
      const props = !!native(".App-menu__left");
      const key = [
        tool,
        count,
        sel,
        props,
        s.collaborators?.size,
        s.theme,
        s.name,
        s.viewModeEnabled,
        s.zenModeEnabled,
      ].join(":");
      if (key === prev) return;
      prev = key;
      document.body.dataset.night = String(s.theme === "dark");
      setInfo({
        tool,
        count,
        sel,
        props,
        peers: s.collaborators?.size || 0,
        name: s.name,
        view: s.viewModeEnabled,
        zen: s.zenModeEnabled,
      });
      if (lastTool !== tool && list[tool]) {
        lastTool = tool;
        setRecent((old) =>
          [tool, ...old.filter((k) => k !== tool)].slice(0, 5),
        );
      }
    }
    const schedule = (elements) => {
      if (Array.isArray(elements)) scheduleV2Mirror(elements);
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          sync();
        });
    };
    const off = api.onChange(schedule);
    const obs = new MutationObserver(schedule);
    obs.observe(native(".excalidraw") || document.querySelector("#root"), {
      subtree: true,
      childList: true,
    });
    sync();
    return () => {
      off?.();
      obs.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(v2SaveTimer);
      window.removeEventListener("resize", resize);
    };
  }, [api]);
  useEffect(() => {
    let timer, id, x, y;
    const stop = (e) => {
      if (
        e?.type !== "pointermove" ||
        Math.hypot(x - e.clientX, y - e.clientY) > 9
      )
        clearTimeout(timer);
    };
    const down = (e) => {
      const input = e.target
        .closest?.(".ToolIcon")
        ?.querySelector("input[data-testid^=toolbar-]");
      if (!input) return;
      x = e.clientX;
      y = e.clientY;
      id = input.dataset.testid.slice(8);
      if (list[id])
        timer = setTimeout(() => {
          update({ panel: "tools" });
        }, 520);
    };
    const key = (e) => {
      if (
        e.target.closest?.("input,textarea,[contenteditable=true]") ||
        mer ||
        geo
      )
        return;
      if (e.key === "Escape" && focus) {
        setFocus(false);
        return;
      }
      if (
        e.key === "Escape" &&
        panel &&
        !native(".Modal,.dropdown-menu,.context-menu")
      )
        close();
    };
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    const ends = ["pointercancel", "pointerup", "pointermove"];
    ends.forEach((k) => document.addEventListener(k, stop, true));
    return () => {
      stop();
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("pointerdown", down, true);
      ends.forEach((k) => document.removeEventListener(k, stop, true));
    };
  }, [mode, mer, geo, focus, panel]);
  useLayoutEffect(() => {
    const b = document.body;
    b.classList.add("mb");
    b.dataset.compact = String(compact);
    b.dataset.focus = String(focus);
    b.dataset.side = String(side);
    b.dataset.props = String(nativeProps);
    b.dataset.geo = String(geo);
    b.dataset.orcaDock = String(aiOpen && !focus && !geo && !compact ? orcaDock : "right");
    for (const [n, v] of Object.entries({
      rail: 0,
      lw: 0,
      rw,
      aiw: 0,
      reserved: 0,
      bh,
      top: 0,
      bottom: 0,
    }))
      b.style.setProperty("--" + n, v + "px");
    requestAnimationFrame(() => api.refresh());
  }, [width, pad, lw, rw, aiw, bh, compact, side, focus, geo, small, nativeProps, aiOpen, orcaDock]);
  const nav = (id) => {
    const [Icon, label] = panels[id];
    return (
      <Btn
        key={id}
        i={Icon}
        label={label}
        active={panel === id}
        onClick={() =>
          id === "calc" && panel !== "calc"
            ? launchCalc(selectedFormula())
            : open(id)
        }
      />
    );
  };
  const panelTitle = panels[panel]?.[1];
  const [shape, shortcut] = list[tools]?.slice(1) || ["绘图", ""];
  const toolbar =
    pins.includes(tools) || !list[tools] ? pins : [...pins, tools];
  const name =
    info.name?.replace(/^无标题-\d{4}-\d\d-\d\d-\d{4}$/, "未命名白板") ||
    "未命名白板";
  const infiniteAdapter = React.useMemo(
    () => ({
      mode: "infinite",
      isStudentIsolated() {
        const qp = new URLSearchParams(location.search);
        if (qp.get("role") === "student" || qp.get("guest") === "1") return true;
        const st = api?.getAppState?.() || {};
        if (st.viewModeEnabled) return true;
        if (location.hash.startsWith("#room=")) {
          let isHost = false;
          try {
            isHost = sessionStorage.getItem("mbs.room.host." + location.hash) === "1";
          } catch {}
          if (!isHost && location.hash === initialRoomRef.current) return true;
        }
        return false;
      },
      getRoomMode() {
        const st = api?.getAppState?.() || {};
        if (st.viewModeEnabled) return "view-only";
        if (location.hash.startsWith("#room=")) {
          return this.isStudentIsolated() ? "guest" : "host";
        }
        return "local";
      },
      getPageInfo() {
        const st = api?.getAppState?.() || {};
        return {
          id: "infinite-canvas",
          documentId: "infinite-board-main",
          title: st.name || "无限画布",
          width: st.width,
          height: st.height,
        };
      },
      getDocumentRevision: () => 1,
      getElements: () => api.getSceneElements(),
      getSelectedIds: () => {
        const selMap = api.getAppState().selectedElementIds || {};
        return Object.keys(selMap).filter((k) => selMap[k]);
      },
      async captureScreenshot() {
        try {
          const exporter = window.__mbNative?.canvas;
          if (!exporter) return null;
          const canvas = await exporter({
            elements: api.getSceneElements(),
            files: api.getFiles?.() || {},
            appState: {
              ...api.getAppState(),
              exportBackground: true,
            },
          });
          if (!canvas) return null;
          return canvas.toDataURL("image/png");
        } catch {
          return null;
        }
      },
      async applyOperations(ops, fetchArtifactBlob, uploadExportResult) {
        const beforeElements = api
          .getSceneElementsIncludingDeleted()
          .map((el) => ({ ...el }));
        const beforeIds = new Set(beforeElements.map((el) => el.id));
        const beforeById = new Map(beforeElements.map((el) => [el.id, el]));

        let nextElements = [...api.getSceneElementsIncludingDeleted()];
        const addedFiles = [];
        const selectedAdded = [];
        const descParts = [];

        const viewportCenter = () => {
          const s = api.getAppState();
          return {
            x: (-s.scrollX * s.zoom.value + s.width / 2) / s.zoom.value,
            y: (-s.scrollY * s.zoom.value + s.height / 2) / s.zoom.value,
          };
        };

        for (const op of ops || []) {
          const args = op?.args || {};
          if (op.tool === "insert_formula") {
            const { svg, width: fw, height: fh } = formula(args.latex);
            const vc = viewportCenter();
            const pos =
              Number.isFinite(args.x) && Number.isFinite(args.y)
                ? { x: args.x, y: args.y }
                : freePosition(api, vc.x - fw / 2, vc.y - fh / 2, fw, fh);
            const mathObj = createMathObject(String(args.latex || ""), {
              source: "ai",
            });
            const { element, fileEntry } = createImageElement({
              svg,
              width: fw,
              height: fh,
              x: pos.x,
              y: pos.y,
              metadata: writeMathObjectToCustomData(mathObj),
            });
            addedFiles.push(fileEntry);
            nextElements.push(element);
            selectedAdded.push(element.id);
            descParts.push("公式");
          } else if (op.tool === "draw_geometry" || op.tool === "insert_geometry") {
            const vc = viewportCenter();
            const bounds = args.absolute === true ? computePrimitivesBounds(args.primitives || []) : null;
            const pos = bounds ? { x: bounds.minX, y: bounds.minY } : freePosition(api, vc.x - 160, vc.y - 110, 320, 220);
            const built = geometryPrimitivesToElements(
              args.primitives || [],
              pos.x,
              pos.y,
            );
            nextElements.push(...built);
            selectedAdded.push(...built.map((e) => e.id));
            descParts.push(args.title || "几何图");
          } else if (op.tool === "insert_graph") {
            const vc = viewportCenter();
            if (Array.isArray(args.primitives) && args.primitives.length) {
              const pos = freePosition(api, vc.x - 160, vc.y - 110, 320, 220);
              const built = geometryPrimitivesToElements(args.primitives, pos.x, pos.y);
              nextElements.push(...built);
              selectedAdded.push(...built.map((e) => e.id));
            } else {
              const expr = String(args.expression || args.expr || args.fn || "y = x^2");
              const { svg, width: fw, height: fh } = formula(expr);
              const pos = freePosition(api, vc.x - fw / 2, vc.y - fh / 2, fw, fh);
              const mathObj = createMathObject(expr, { source: "ai" });
              const { element, fileEntry } = createImageElement({
                svg,
                width: fw,
                height: fh,
                x: pos.x,
                y: pos.y,
                metadata: {
                  ...writeMathObjectToCustomData(mathObj),
                  excalimath_type: "graph",
                  sourceName: args.title || `函数图像 ${expr}`,
                },
              });
              addedFiles.push(fileEntry);
              nextElements.push(element);
              selectedAdded.push(element.id);
            }
            descParts.push(args.title || "函数图像");
          } else if (op.tool === "create_page") {
            const vc = viewportCenter();
            const pos = freePosition(api, vc.x - 280, vc.y - 360, 560, 720);
            const frame = makeShapeElement(
              "rectangle",
              pos.x,
              pos.y,
              pos.x + 560,
              pos.y + 720,
              { strokeColor: "#94a3b8", backgroundColor: "#ffffff" },
            );
            const heading = makeTextElement(
              pos.x + 24,
              pos.y + 20,
              String(args.title || "AI 新增板书页"),
              { fontSize: 22, strokeColor: "#192534" },
            );
            const gId = uid();
            frame.groupIds = [gId];
            heading.groupIds = [gId];
            nextElements.push(frame, heading);
            selectedAdded.push(frame.id);
            descParts.push("新建画板区域");
          } else if (op.tool === "modify_object") {
            const idx = nextElements.findIndex((e) => e.id === args.targetId);
            if (idx >= 0) {
              const cur = nextElements[idx];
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
                addedFiles.push(fileEntry);
                nextElements[idx] = modify(cur, {
                  ...p,
                  fileId: element.fileId,
                  width: element.width,
                  height: element.height,
                  customData: element.customData,
                });
              } else {
                const patchObj = { ...p };
                if (typeof patchObj.text === "string" && cur.type === "text") {
                  patchObj.originalText = patchObj.text;
                }
                nextElements[idx] = modify(cur, patchObj);
              }
              selectedAdded.push(cur.id);
              descParts.push("修改对象");
            }
          } else if (
            op.tool === "insert_courseware" ||
            op.tool === "insert_image" ||
            op.tool === "insert_interactive"
          ) {
            const vc = viewportCenter();
            if (args.artifactId && ["png", "svg"].includes(args.kind)) {
              const { blob } = await fetchArtifactBlob(args.artifactId);
              if (args.kind === "svg") {
                const svg = await blob.text();
                const w = Number(args.width) || 360;
                const h = Number(args.height) || 240;
                const pos = freePosition(api, vc.x - w / 2, vc.y - h / 2, w, h);
                const { element, fileEntry } = createImageElement({
                  svg,
                  width: w,
                  height: h,
                  x: pos.x,
                  y: pos.y,
                  metadata: { sourceName: args.title || "AI 矢量图" },
                });
                addedFiles.push(fileEntry);
                nextElements.push(element);
                selectedAdded.push(element.id);
              } else {
                const dataUrl = await blobToDataUrl(blob);
                const dims = await measureImageUrl(dataUrl);
                const k = Math.min(1, 520 / dims.width, 520 / dims.height);
                const w = Math.round(dims.width * k);
                const h = Math.round(dims.height * k);
                const pos = freePosition(api, vc.x - w / 2, vc.y - h / 2, w, h);
                const { element, fileEntry } = createImageElement({
                  svg: "",
                  width: w,
                  height: h,
                  x: pos.x,
                  y: pos.y,
                  metadata: { sourceName: args.title || "AI 图片" },
                });
                addedFiles.push({
                  ...fileEntry,
                  mimeType: "image/png",
                  dataURL: dataUrl,
                });
                nextElements.push(element);
                selectedAdded.push(element.id);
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
              const w = Number(args.width) || 560;
              const h = Number(args.height) || 315;
              const pos = freePosition(api, vc.x - w / 2, vc.y - h / 2, w, h);
              const { element, fileEntry } = createImageElement({
                svg: objectCard(objData),
                width: w,
                height: h,
                x: pos.x,
                y: pos.y,
                metadata: { mathObject: objData },
              });
              addedFiles.push(fileEntry);
              nextElements.push(element);
              selectedAdded.push(element.id);
            }
            descParts.push(args.title || "教学课件");
          } else if (op.tool === "export_canvas") {
            const fmt = args.format || "png";
            if (fmt === "json") {
              await uploadExportResult({
                format: "json",
                filename: "canvas-export.json",
                text: JSON.stringify({
                  type: "excalidraw",
                  version: 2,
                  elements: nextElements.filter((e) => !e.isDeleted),
                }),
                saveArtifact: args.saveArtifact !== false,
              });
            } else {
              const dataUrl = await this.captureScreenshot();
              if (dataUrl) {
                await uploadExportResult({
                  format: "png",
                  filename: "canvas-export.png",
                  dataUrl,
                  saveArtifact: args.saveArtifact !== false,
                });
              }
            }
            descParts.push(`导出 (${fmt})`);
          }
        }

        if (addedFiles.length) api.addFiles(addedFiles);
        api.updateScene({
          elements: nextElements,
          appState: selectedAdded.length
            ? {
                selectedElementIds: Object.fromEntries(
                  selectedAdded.map((id) => [id, true]),
                ),
              }
            : undefined,
          captureUpdate: "IMMEDIATELY",
        });

        const description = descParts.join("、") || "画布修改";
        return {
          description,
          restore() {
            const cur = api.getSceneElementsIncludingDeleted();
            const reverted = [];
            for (const el of cur) {
              if (!beforeIds.has(el.id)) continue;
              const prev = beforeById.get(el.id);
              reverted.push(prev ? { ...prev } : el);
            }
            api.updateScene({
              elements: reverted,
              appState: { selectedElementIds: {} },
              captureUpdate: "IMMEDIATELY",
            });
          },
        };
      },
    }),
    [api, name, info.width, info.height],
  );

  const collab = () => {
    if (native(".collab-button")) native(".collab-button").click();
    else menu("collab-button");
  };
  const spatialAdapter = createExcalidrawAdapter({api, callbacks:{
    getBrush:()=>brushRef.current, setBrush:id=>{brushRef.current=id;setActiveBrush(id)}, getPenWidth:()=>penWidthRef.current, setPenWidth:width=>{penWidthRef.current=width},
    tool:id=>tool(api,id), lockTool:()=>native('[data-testid="toolbar-lock"]')?.click(), library:openBoards, collab, history:()=>setHubTab('history'),
    formula:()=>update({panel:'equation'}), ocr:()=>openMer('quick'), ggb:()=>document.querySelector('.gg-entry')?.click(),
    ggbHover:()=>document.querySelector('.gg-entry')?.dispatchEvent(new PointerEvent('pointerover',{bubbles:true})),
    toolbox:id=>id==='sympy'?launchCalc(selectedFormula()):update({panel:id}), ai:()=>setAiOpen(true), align:()=>window.dispatchEvent(new Event('smart-layout')),
    duplicate:()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'d',code:'KeyD',ctrlKey:true,bubbles:true})),
    saveState:()=>getStatusSnapshot().state, mode:target=>{if(target==='a4')location.assign('http://192.168.100.82:5080/'+(location.hostname==='127.0.0.1'?'?local':''))},
    native:action=>{ const ids={'open-file':'load-button','export-png':'image-export-button','find':'search-menu-button','command-palette':'command-palette-button','reset':'clear-canvas-button'};
      if(ids[action]) menu(ids[action]); else if(action==='toggle-native-inspector')update({props:!nativeProps});
      else if(action==='export-excalidraw'){const {json,filename,report}=exportOfficialExcalidraw({title:name,elements:api.getSceneElementsIncludingDeleted(),files:api.getFiles?.()||{},appState:api.getAppState()});setCompatReport(report);const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([json],{type:'application/json'}));a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),15000);}
      else if(action==='import-excalidraw'){const input=document.createElement('input');input.type='file';input.accept='.excalidraw,application/json';input.onchange=async()=>{try{const f=input.files?.[0];if(!f)return;const data=importOfficialExcalidraw(await f.text());if(Object.values(data.files).length)api.addFiles(Object.values(data.files));api.updateScene({elements:data.elements,captureUpdate:'IMMEDIATELY'});if(data.warnings?.length)alert(data.warnings.join('\n'));}catch(e){alert(String(e))}};input.click();}
      else if(action==='export-pdf')update({panel:'docs'});
    },
    insert:async(type,data)=>{if(type==='latex' && data){const latex=typeof data==='string'?data:data.latex;if(!latex)throw new Error('缺少 LaTeX 内容');await infiniteAdapter.applyOperations([{tool:'insert_formula',args:{latex}}]);}else if(type==='image')tool(api,'image');else if(type==='interactive')document.querySelector('.mo-add')?.click();else throw new Error('当前画布不支持此内容类型的直接插入');}
  }});
  return (
    <>
      <style>
        {!small && width - lw - rw - pad > 700
          ? Object.keys(list)
              .map(
                (k) =>
                  'body.mb #root .App-toolbar label:has([data-testid="toolbar-' +
                  k +
                  '"]){' +
                  (toolbar.includes(k)
                    ? "order:" + toolbar.indexOf(k)
                    : "display:none!important") +
                  "}",
              )
              .join("")
          : ""}
      </style>
      <SpatialChrome activeBrush={activeBrush} setMenu={setPopup} adapter={spatialAdapter} api={api} info={info} panel={panel} setPanel={p=>update({panel:p})} aiOpen={aiOpen} setAiOpen={setAiOpen} openMer={openMer} launchCalc={launchCalc} />
      {boardLibraryOpen && <BoardLibraryModal api={api} onClose={() => setBoardLibraryOpen(false)} />}


      {!info.zen &&
        info.count === 0 &&
        !info.peers &&
        !info.view &&
        !focus &&
        !geo &&
        !show &&
        !mer &&
        tools === "selection" &&
        height > 540 && (
          <section className="mb-start">
            <svg
              viewBox="0 0 220 112"
              width="204"
              fill="none"
              aria-hidden="true"
            >
              <g stroke="currentColor" opacity=".36">
                <path d="M16 78H202l-5-4m5 4-5 4M79 106V7l-4 5m4-5 4 5" />
                <path d="M46 78V35h115v43M103 92V35" strokeDasharray="3 4" />
              </g>
              <path
                d="M36 14Q103 171 171 14"
                stroke="var(--accent)"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <path d="M18 88 192 24" stroke="currentColor" strokeWidth="1.6" />
              <g fill="var(--accent)" stroke="var(--paper)" strokeWidth="2">
                <circle cx="65" cy="71" r="5" />
                <circle cx="160" cy="36" r="5" />
              </g>
            </svg>
            <h2>从空白画布开始</h2>
            <div>
              <Btn
                label="自由落笔"
                i={Pencil}
                onClick={() => tool(api, "freedraw")}
              />
              <Btn label="写公式" i={Sigma} onClick={() => open("equation")} />
              <Btn
                label="打开文件"
                i={FolderOpen}
                onClick={() => menu("load-button")}
              />
            </div>
          </section>
        )}
      {focus && (
        <div className="mb-exit">
          <Btn label="退出专注" i={Minimize2} onClick={() => setFocus(false)} />
        </div>
      )}
      <div className="spatial-hidden-controls"><GeoTool board={api} t={t} hidden={!!mer} onActive={setGeo} /><Objects api={api} /></div>
      <Guard close={close}>
        <Notebook
          api={api}
          host={nbHost}
          active={noting && !focus}
          show={showNotes}
          close={close}
          openMer={openMer}
          openPanel={openPanel}
          geo={geo}
          mer={mer}
          compact={compact}
          side={side}
        />
      </Guard>
      {popup && (() => {
        const { hit, kind } = popup;
        const select = () => api.updateScene({ appState: { selectedElementIds: { [hit.id]: true } } });
        const change = (action) => {
          let elements = api.getSceneElementsIncludingDeleted().slice();
          const current = elements.find((el) => el.id === hit.id);
          if (!current) { setPopup(null); return; }
          if (action === "copy") elements.push({ ...current, id: crypto.randomUUID(), x: current.x + 24, y: current.y + 24, version: 1, versionNonce: Math.floor(Math.random() * 2147483647), updated: Date.now(), groupIds: [], boundElements: null, frameId: null });
          else if (action === "top" || action === "bottom") { elements = elements.filter((el) => el.id !== hit.id); if (action === "top") elements.push(current); else elements.unshift(current); }
          else elements = elements.map((el) => el.id === hit.id ? { ...el, ...(action === "lock" ? { locked: !el.locked } : { isDeleted: true }), version: el.version + 1, versionNonce: Math.floor(Math.random() * 2147483647), updated: Date.now() } : el);
          api.updateScene({ elements, ...(action === "delete" ? { appState: { selectedElementIds: {} } } : {}) }); setPopup(null);
        };
        const url = hit.customData?.mathObject?.video?.canonicalUrl || hit.customData?.mathObject?.url;
        return <div className="calc-menu glass-regular" style={{ left: popup.x, top: popup.y }}>
          <div className="calc-menu-head">{{ formula: "LaTeX 公式", geogebra: "GeoGebra 构造", interactive: "交互对象", ink_or_image: "笔迹 / 图片" }[kind]}{hit.locked && <span>已锁定</span>}</div>
          {kind === "formula" && <>
            <button onClick={() => { setPopup(null); update({ panel: "equation" }); window.dispatchEvent(new CustomEvent("mb-edit-formula", { detail: { elementId: hit.id, expr: popup.expr } })); }}>编辑公式 <kbd>双击</kbd></button>
            <button onClick={() => { const spec = latexToGeoGebra(popup.expr); if (spec.ok) window.dispatchEvent(new CustomEvent("mb-plot", { detail: { expr: spec.expr, commands: spec.commands, latex: popup.expr } })); else alert(spec.error || "无法转换此公式"); setPopup(null); }}>发送到 GeoGebra 绘制函数</button>
            <button onClick={() => launchCalc(popup.expr)}>SymPy 计算</button><button onClick={() => launchCalc(popup.expr, "verify")}>等价验证</button>
            <button onClick={() => { navigator.clipboard?.writeText(popup.expr); setPopup(null); }}>复制 LaTeX</button><hr />
            <button onClick={() => { select(); setAiOpen(true); setPopup(null); }}>Orca AI 讲解</button>
          </>}
          {kind === "geogebra" && <><button onClick={() => { select(); setPopup(null); document.querySelector(".gg-entry")?.click(); }}>编辑 GeoGebra 构造</button>
            <button onClick={async () => { setPopup(null); try { await saveCustomTemplate({ name: "画布模板 " + new Date().toLocaleTimeString("zh-CN", { hour12: false }), category: "我的模板", b64: hit.customData.geogebra.b64, mode: hit.customData.geogebra.mode || "classic" }); alert("已保存为常用模板"); } catch (err) { alert("保存模板失败：" + err.message); } }}>存为常用 .ggb 模板</button></>}
          {kind === "interactive" && <><button onClick={() => { select(); setPopup(null); }}>编辑 / 交互对象</button>{typeof url === "string" && /^https?:\/\//i.test(url) && <button onClick={() => { window.open(url, "_blank", "noopener,noreferrer"); setPopup(null); }}>外部打开原链接</button>}</>}
          {kind === "ink_or_image" && <><button onClick={() => { setPopup(null); openMer("quick"); }}>识别为 LaTeX 公式 <kbd>Ctrl+Shift+M</kbd></button><button onClick={() => { setAiOpen(true); setPopup(null); }}>Orca AI 分析</button></>}
          <hr /><button onClick={() => change("copy")}>复制副本</button><button onClick={() => change("lock")}>{hit.locked ? "解锁" : "锁定"}</button><button onClick={() => change("top")}>置于顶层</button><button onClick={() => change("bottom")}>置于底层</button><button className="danger" disabled={hit.locked} onClick={() => change("delete")}>删除</button>
        </div>;
      })()}
      {nativeProps && (
        <>
          <Grip edge="right" change={(right) => update({ right })} />
          <div className="mb-proptitle">
            属性
            <Btn
              only
              i={X}
              label="收起属性"
              onClick={() => update({ props: false })}
            />
          </div>
        </>
      )}
      {panel && (
        <PanelShell panel={panel} show={show} title={panelTitle || panel} close={close}>
          <div className="mb-pane spatial-pane" key={panel} aria-label={panelTitle}>
          <div className="mb-title">
            <b>
              {
                {
                  equation: "公式编辑器",
                  graph: "函数绘图",
                  library: "教学素材",
                  calc: "SymPy 数学计算",
                  notes: "分页笔记",
                  lab: "数学实验室",
                  tools: "绘图工具",
                  docs: "文档与导出",
                  settings: "工作台设置",
                }[panel]
              }
            </b>
            <Btn only i={X} label="关闭面板" onClick={close} />
          </div>
          <Guard close={close}>
            <React.Suspense
              fallback={
                <div className="mb-body" role="status">
                  正在加载{panelTitle}…
                </div>
              }
            >
              {panel === "notes" ? (
                <div className="nb-anchor" ref={NB} />
              ) : panel === "calc" ? (
                <Calc
                  key={JSON.stringify(seed)}
                  seed={seed}
                  insert={insertCalc}
                />
              ) : ["equation", "graph", "library"].includes(panelKey) &&
                activeTab === panelKey ? (
                children(panel, close)
              ) : (
                <div className="mb-body">
                  {panel === "docs" && (
                    <>
                      <Btn label="管理所有无限画布（书架）" i={BookOpen} onClick={openBoards} />
                      <Btn label="新建空白无限画布" i={BookOpen} onClick={() => { if (location.hash.startsWith("#room=")) { alert("协作房间中无法新建本地画布"); return; } createBoard(api, {}).catch(err => alert(String(err))); }} />
                      <h3>{name}</h3>
                      <h4>文件与画布操作</h4>
                      {[['load-button','打开','Ctrl+O'],['json-export-button','保存到...',''],['image-export-button','导出图片...','Ctrl+Shift+E'],['collab-button','实时协作...',''],['command-palette-button','命令面板','Ctrl+/'],['search-menu-button','在画布上查找','Ctrl+F'],['help-menu-item','帮助','?'],['clear-canvas-button','重置画布','']].map(([id,label,shortcut]) => <button type="button" className="mb-menu-row" key={id} onClick={() => { close(); menu(id); }}><span>{label}</span>{shortcut && <kbd>{shortcut}</kbd>}</button>)}
                      <h4>快速画布外观</h4><div>画布背景</div>{backgroundSwatches()}<div>主题</div>{themeButtons()}
                      <h4>兼容导出与还原</h4>
                      <Btn
                        label="导出官方 .excalidraw (含报告)"
                        i={Download}
                        onClick={() => {
                          const { json, filename, report } =
                            exportOfficialExcalidraw({
                              title: name,
                              elements: api.getSceneElementsIncludingDeleted(),
                              files: api.getFiles?.() || {},
                              appState: api.getAppState(),
                            });
                          setCompatReport(report);
                          const a = document.createElement("a");
                          a.href = URL.createObjectURL(
                            new Blob([json], { type: "application/json" }),
                          );
                          a.download = filename;
                          a.click();
                          setTimeout(() => URL.revokeObjectURL(a.href), 15000);
                        }}
                      />
                      <Btn
                        label="导入 .excalidraw (保留公式编辑)"
                        i={FolderOpen}
                        onClick={() => {
                          const picker = document.createElement("input");
                          picker.type = "file";
                          picker.accept = ".excalidraw,application/json";
                          picker.onchange = async () => {
                            const f = picker.files?.[0];
                            if (!f) return;
                            try {
                              const imported = importOfficialExcalidraw(
                                await f.text(),
                              );
                              const fileList = Object.values(imported.files);
                              if (fileList.length) api.addFiles(fileList);
                              api.updateScene({
                                elements: imported.elements,
                                captureUpdate: "IMMEDIATELY",
                              });
                              setCompatReport({
                                totalElements: imported.elements.length,
                                formulaCount: imported.restoredFormulas,
                                interactiveDegradedCount: 0,
                                videoDegradedCount: 0,
                                unsupportedNotes: [],
                                warnings: imported.warnings,
                              });
                            } catch (err) {
                              setCompatReport({
                                totalElements: 0,
                                formulaCount: 0,
                                interactiveDegradedCount: 0,
                                videoDegradedCount: 0,
                                unsupportedNotes: [],
                                warnings: [err?.message || "导入失败"],
                              });
                            }
                          };
                          picker.click();
                        }}
                      />
                      {compatReport && (
                        <div className="mb-v2-compat-warn" role="status">
                          <div>
                            <strong>兼容性报告：</strong>共{" "}
                            {compatReport.totalElements} 项，公式{" "}
                            {compatReport.formulaCount} 项，交互降级{" "}
                            {compatReport.interactiveDegradedCount} 项，视频降级{" "}
                            {compatReport.videoDegradedCount} 项
                          </div>
                          {compatReport.unsupportedNotes?.map((n, i) => (
                            <div key={i}>• {n}</div>
                          ))}
                          {compatReport.warnings?.map((w, i) => (
                            <div key={i}>• {w}</div>
                          ))}
                        </div>
                      )}
                      <Btn
                        label="版本历史与 .mathpack 备份"
                        i={BookOpen}
                        onClick={() => setHubTab("offline")}
                      />
                      <h4>文档范围</h4>
                      <p>
                        无限画布可保存为 .excalidraw 文件。分页与 PDF
                        操作请打开笔记。
                      </p>
                    </>
                  )}
                  {panel === "tools" && (
                    <>
                      <h4>最近使用</h4>
                      <div className="mb-line">
                        {recent.map(
                          (k) =>
                            list[k] && (
                              <Btn
                                key={k}
                                only
                                i={list[k][0]}
                                label={list[k][1]}
                                onClick={() => tool(api, k)}
                              />
                            ),
                        )}
                      </div>
                      <h4>常用工具</h4>
                      <p>
                        点图钉固定，箭头调整顺序。空间不足时使用原生紧凑工具栏。
                      </p>
                      {[
                        ...pins,
                        ...Object.keys(list).filter((k) => !pins.includes(k)),
                      ].map((k, j) => {
                        const [icon, label, key] = list[k],
                          on = pins.includes(k);
                        const move = (d) => {
                          const p = pins.slice();
                          p.splice(j, 1);
                          p.splice(j + d, 0, k);
                          setPins(p);
                        };
                        return (
                          <div key={k} className="mb-line">
                            <Btn
                              i={icon}
                              label={label}
                              title={label + " · " + key}
                              active={tools === k}
                              onClick={() => {
                                tool(api, k);
                                if (compact) close();
                              }}
                            />
                            <kbd>{key}</kbd>
                            <div className="mb-space" />
                            {on && (
                              <>
                                <Btn
                                  i={ChevronUp}
                                  only
                                  label={"前移" + label}
                                  disabled={!j}
                                  onClick={() => move(-1)}
                                />
                                <Btn
                                  i={ChevronDown}
                                  only
                                  label={"后移" + label}
                                  disabled={j === pins.length - 1}
                                  onClick={() => move(1)}
                                />
                              </>
                            )}
                            <Btn
                              i={on ? Pin : PinOff}
                              only
                              label={(on ? "取消固定" : "固定") + label}
                              active={on}
                              onClick={() =>
                                setPins(
                                  on
                                    ? pins.filter((v) => v !== k)
                                    : [...pins, k],
                                )
                              }
                            />
                          </div>
                        );
                      })}
                      <Btn
                        label="恢复模式默认排序"
                        onClick={() => setPins(defaultTools.split(" "))}
                      />
                    </>
                  )}
                  {panel === "settings" && (
                    <>
                      <h4>外观</h4>
                      {themeButtons()}
                      <h4>画布背景</h4>{backgroundSwatches()}
                      <h4>画布偏好</h4><div className="mb-pref-grid">{[['显示网格','gridSize'],['对象吸附','objectsSnapModeEnabled'],['专注禅模式','zenModeEnabled'],['只读浏览','viewModeEnabled'],['画布统计','stats']].map(([label,key]) => { const enabled = key === 'stats' ? !!sceneState?.stats?.open : !!sceneState?.[key]; return <button type="button" key={key} aria-pressed={enabled} className={enabled ? 'active' : ''} onClick={() => { const cur = api.getAppState(); api.updateScene({ appState: key === 'stats' ? { stats: { ...(cur.stats || {}), open: !cur.stats?.open } } : { [key]: key === 'gridSize' ? (cur.gridSize ? null : 20) : !cur[key] } }); }}>{label}</button>; })}</div>
                      <h4>界面语言</h4><select className="mb-lang-select" aria-label="界面语言" value={language} onChange={e => changeLanguage(e.target.value)}>{[['zh-CN','简体中文'],['zh-TW','繁體中文'],['en','English'],['ja-JP','日本語'],['ko-KR','한국어'],['de-DE','Deutsch'],['fr-FR','Français'],['es-ES','Español']].map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select>
                      <h4>触控习惯</h4>
                      <div className="mb-line">
                        <Btn
                          label="右手书写"
                          active={!lefty}
                          onClick={() => setLefty(false)}
                        />
                        <Btn
                          label="左手书写"
                          active={lefty}
                          onClick={() => setLefty(true)}
                        />
                      </div>
                      <p>
                        平板工具顺序随惯用手调整。双指缩放和平移由画布处理。
                      </p>
                      <h4>快捷键</h4>
                      <p>
                        Alt + 1 至 4　切换工作模式
                        <br />
                        Ctrl + Shift + M　识别选区
                        <br />
                        Esc　关闭面板或退出专注
                      </p>
                      <Btn
                        label="重置当前模式布局"
                        onClick={() => {
                          setLayouts({ ...layouts, [mode]: {} });
                          setPins(defaultTools.split(" "));
                          setRail(true);
                        }}
                      />
                      <SettingsPanel mode="infinite" onOpenDataHub={setHubTab} onOpenAi={() => setAiOpen(true)} onOpenOrcaDockChange={setOrcaDock} />
                    </>
                  )}
                </div>
              )}
            </React.Suspense>
          </Guard>
          </div>
        </PanelShell>
      )}
      {aiOpen && !focus && !geo && (
        <FloatingDrawerShell side="right" title="Orca AI" onClose={() => setAiOpen(false)}>
          <WorkspacePanel
            open={aiOpen}
            onClose={() => setAiOpen(false)}
            adapter={infiniteAdapter}
            isDark={document.body.dataset.night === "true"}
            dock={orcaDock}
            onDockChange={setOrcaDock}
          />
        </FloatingDrawerShell>
      )}
      {hubTab && (
        <ElevatedSheetShell open title="数据与历史" onClose={() => setHubTab(null)}><WorkspaceDataHub
          initialTab={hubTab}
          documentId="infinite-board-main"
          activePageId="infinite-canvas"
          doc={{
            id: "infinite-board-main",
            title: name,
            mode: "infinite",
            active: "infinite-canvas",
            pages: [
              {
                id: "infinite-canvas",
                paper: "空白",
                items: api.getSceneElements(),
              },
            ],
          }}
          onRestoreSnapshot={(snap) => {
            const els = Array.isArray(snap?.elements)
              ? snap.elements
              : snap?.pages?.[0]?.items || [];
            const restored = restoreOfficialExcalidraw(
              JSON.stringify({ type: "excalidraw", version: 2, elements: els }),
            );
            const fl = Object.values(restored.files);
            if (fl.length) api.addFiles(fl);
            api.updateScene({
              elements: restored.elements,
              captureUpdate: "IMMEDIATELY",
            });
            setSaveSyncStatus("saved_local");
          }}
          onImportMathPack={(restoredDoc) => {
            const firstItems = restoredDoc?.pages?.[0]?.items || [];
            const restored = restoreOfficialExcalidraw(
              JSON.stringify({
                type: "excalidraw",
                version: 2,
                elements: firstItems,
              }),
            );
            const fl = Object.values(restored.files);
            if (fl.length) api.addFiles(fl);
            api.updateScene({
              elements: restored.elements,
              captureUpdate: "IMMEDIATELY",
            });
          }}
          onApplyResolvedDoc={(nextDoc) => {
            const items = nextDoc?.pages?.[0]?.items || [];
            api.updateScene({ elements: items, captureUpdate: "IMMEDIATELY" });
          }}
          onClose={() => setHubTab(null)}
        /></ElevatedSheetShell>
      )}
    </>
  );
}
