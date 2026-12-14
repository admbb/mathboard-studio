import {GeoTool} from "../geo/GeoTool"
import {Mer} from "../../Mer"
/**
 * @module ExcaliMath
 *
 * Main wrapper component for the ExcaliMath plugin. Provides:
 * - Single toolbar icon that toggles a sidebar with tabbed navigation
 * - Theme-aware rendering (reads Excalidraw's light/dark mode)
 * - Clean component API: theme, initialData, onSave, enabledPlugins
 * - Round-trip fidelity: restores equations/graphs from saved files
 */

import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { EquationPanel } from "./EquationPanel";
import { GraphPanel } from "./GraphPanel";
import { LibraryPanel } from "./LibraryPanel";
import { createImageElement } from "../core/elementFactory";
import { getSelectedExcalimathElement } from "../core/stateBridge";
import { restoreExcalimathFilesAsync, extractExcalimathData } from "../core/roundTrip";
import { shapeToExcalidrawElements } from "../plugins/geometry/registry";
import { getTheme } from "./theme";
import type { ExcalimathMetadata } from "../core/types";
import type { GraphConfig } from "../plugins/graph/types";
import type { LibraryShape } from "../plugins/geometry/types";

export type ActiveTab = "equation" | "graph" | "library" | null;

/** Serialisable scene data for save/load */
export interface ExcalimathSceneData {
  elements: any[];
  appState?: Record<string, unknown>;
  files?: Record<string, unknown>;
}

export interface ExcaliMathProps {
  /** The Excalidraw API ref, obtained from excalidrawAPI callback */
  excalidrawAPI: any;

  /** Which plugins to enable (defaults to all) */
  enabledPlugins?: Array<"equation" | "graph" | "library">;

  /** Override theme: "light" | "dark" | "auto" (auto reads from Excalidraw) */
  theme?: "light" | "dark" | "auto";

  /**
   * Initial scene data to load. When provided, ExcaliMath will restore
   * any equations and graphs by regenerating their SVG files from metadata.
   */
  initialData?: ExcalimathSceneData;

  /**
   * Called whenever the scene changes with an ExcaliMath action (insert,
   * update, delete). Receives the full scene data for persistence.
   */
  onSave?: (data: ExcalimathSceneData) => void;
}

export function ExcaliMath({
  excalidrawAPI,
  enabledPlugins = ["equation", "graph", "library"],
  theme = "auto",
  initialData,
  onSave,
}: ExcaliMathProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>(null);
  const [editingLatex, setEditingLatex] = useState<string | null>(null);
  const [editingGraphConfig, setEditingGraphConfig] = useState<GraphConfig | null>(null);
  const editingElementIdRef = useRef<string | null>(null);
  const restoredRef = useRef(false);

  // ── Theme resolution ──
  const excalidrawTheme = excalidrawAPI?.getAppState?.()?.theme;
  const isDark = theme === "auto"
    ? excalidrawTheme === "dark"
    : theme === "dark";
  const t = useMemo(() => getTheme(isDark), [isDark]);

  const equationEnabled = enabledPlugins.includes("equation");
  const graphEnabled = enabledPlugins.includes("graph");
  const libraryEnabled = enabledPlugins.includes("library");
  const isOpen = activeTab !== null;

  // ── Round-trip restore ──
  // Monitors scene elements and regenerates SVG files for any ExcaliMath
  // elements that are missing their file data (e.g. after opening a saved
  // .excalidraw file via Excalidraw's native open dialog).
  const restoringRef = useRef(false);
  const knownFileIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!excalidrawAPI) return;

    const checkAndRestore = async () => {
      if (restoringRef.current) return;

      const elements = excalidrawAPI.getSceneElementsIncludingDeleted();
      const files = excalidrawAPI.getFiles?.() || {};

      // Find ExcaliMath image elements whose fileId is missing from files
      const needsRestore: typeof elements = [];
      for (const el of elements) {
        if (
          el.type === "image" &&
          el.fileId &&
          el.customData?.excalimath_type &&
          !files[el.fileId] &&
          !knownFileIdsRef.current.has(el.fileId)
        ) {
          needsRestore.push(el);
        }
      }

      if (needsRestore.length === 0) return;

      // Mark as restoring to prevent re-entry
      restoringRef.current = true;

      try {
        const restored = await restoreExcalimathFilesAsync(needsRestore);
        if (restored.length > 0) {
          excalidrawAPI.addFiles(restored);
          // Track restored IDs so we don't re-process them
          for (const f of restored) {
            knownFileIdsRef.current.add(f.id);
          }
        }
      } catch (err) {
        console.warn("[ExcaliMath] Failed to restore elements:", err);
      } finally {
        restoringRef.current = false;
      }
    };

    // Check periodically for missing files (handles native open dialog)
    checkAndRestore();
    const interval = setInterval(checkAndRestore, 1500);
    return () => clearInterval(interval);
  }, [excalidrawAPI]);

  // ── Load initial data if provided ──
  useEffect(() => {
    if (!excalidrawAPI || !initialData) return;

    if (initialData.elements?.length > 0) {
      excalidrawAPI.updateScene({ elements: initialData.elements });
      // The periodic check above will handle restoring files
    }
  }, [excalidrawAPI, initialData]);

  // ── Save helper ──
  const emitSave = useCallback(() => {
    if (!onSave || !excalidrawAPI) return;
    const elements = excalidrawAPI.getSceneElementsIncludingDeleted();
    const appState = excalidrawAPI.getAppState();
    const files = excalidrawAPI.getFiles?.() || {};
    onSave({ elements, appState, files });
  }, [onSave, excalidrawAPI]);

  // ── Helpers ──

  const getSelectedElement = useCallback(() => {
    if (!excalidrawAPI) return null;
    const appState = excalidrawAPI.getAppState();
    const selectedIds = appState.selectedElementIds || {};
    const ids = Object.keys(selectedIds).filter((id) => selectedIds[id]);
    if (ids.length !== 1) return null;

    const elements = excalidrawAPI.getSceneElementsIncludingDeleted();
    const selected = elements.filter((el: any) => ids.includes(el.id));
    return getSelectedExcalimathElement(selected);
  }, [excalidrawAPI]);

  const upsertElement = useCallback(
    (svg: string, width: number, height: number, metadata: ExcalimathMetadata) => {
      if (!excalidrawAPI) return;

      if (editingElementIdRef.current) {
        const elements = excalidrawAPI.getSceneElementsIncludingDeleted();
        const existing = elements.find(
          (el: any) => el.id === editingElementIdRef.current
        );
        const x = existing?.x ?? 100;
        const y = existing?.y ?? 100;

        const { element, fileEntry, fileId } = createImageElement({
          svg, width, height, metadata, x, y,
        });

        knownFileIdsRef.current.add(fileId);
        excalidrawAPI.addFiles([fileEntry]);
        const updatedElements = elements.map((el: any) =>
          el.id === editingElementIdRef.current
            ? { ...element, id: el.id, index:el.index, version:el.version+1, groupIds:el.groupIds, angle:el.angle }
            : el
        );
        excalidrawAPI.updateScene({ elements: updatedElements });
      } else {
        const appState = excalidrawAPI.getAppState();
        const centerX =
          (appState.scrollX * -appState.zoom.value + appState.width / 2) / appState.zoom.value -
          width / 2;
        const centerY =
          (appState.scrollY * -appState.zoom.value + appState.height / 2) / appState.zoom.value -
          height / 2;

        const { element, fileEntry, fileId } = createImageElement({
          svg, width, height, metadata, x: centerX, y: centerY,
        });

        knownFileIdsRef.current.add(fileId);
        excalidrawAPI.addFiles([fileEntry]);
        const currentElements = excalidrawAPI.getSceneElementsIncludingDeleted();
        excalidrawAPI.updateScene({
          elements: [...currentElements, element],
        });
      }

      editingElementIdRef.current = null;
      emitSave();
    },
    [excalidrawAPI, emitSave]
  );

  // ── Tab switching ──

  const handleToggle = useCallback(() => {
    if (isOpen) {
      setActiveTab(null);
      setEditingLatex(null);
      setEditingGraphConfig(null);
      editingElementIdRef.current = null;
    } else {
      const selected = getSelectedElement();
      if (selected?.type === "equation") {
        setEditingLatex(selected.data.latex);
        editingElementIdRef.current = selected.data.elementId;
        setActiveTab("equation");
      } else if (selected?.type === "graph") {
        try {
          setEditingGraphConfig(JSON.parse(selected.data.config));
          editingElementIdRef.current = selected.data.elementId;
        } catch { /* ignore */ }
        setActiveTab("graph");
      } else {
        setActiveTab(equationEnabled ? "equation" : graphEnabled ? "graph" : "library");
      }
    }
  }, [isOpen, getSelectedElement, equationEnabled, graphEnabled]);

  const switchTab = useCallback((tab: ActiveTab) => {
    setEditingLatex(null);
    setEditingGraphConfig(null);
    editingElementIdRef.current = null;

    if (tab === "equation") {
      const selected = getSelectedElement();
      if (selected?.type === "equation") {
        setEditingLatex(selected.data.latex);
        editingElementIdRef.current = selected.data.elementId;
      }
    } else if (tab === "graph") {
      const selected = getSelectedElement();
      if (selected?.type === "graph") {
        try {
          setEditingGraphConfig(JSON.parse(selected.data.config));
          editingElementIdRef.current = selected.data.elementId;
        } catch { /* ignore */ }
      }
    }

    setActiveTab(tab);
  }, [getSelectedElement]);

  // ── Insert handlers ──

  const handleInsertEquation = useCallback(
    (latex: string, svg: string, width: number, height: number) => {
      upsertElement(svg, width, height, {
        excalimath_type: "equation",
        excalimath_source: "equation-panel",
        excalimath_latex: latex,
      });
      setEditingLatex(null);
    },
    [upsertElement]
  );

  const handleInsertGraph = useCallback(
    (config: GraphConfig, svg: string, width: number, height: number) => {
      upsertElement(svg, width, height, {
        excalimath_type: "graph",
        excalimath_source: "graph-panel",
        excalimath_graph_config: JSON.stringify(config),
      });
      setEditingGraphConfig(null);
    },
    [upsertElement]
  );

  const handleInsertShape = useCallback(
    (shape: LibraryShape) => {
      if (!excalidrawAPI) return;
      const appState = excalidrawAPI.getAppState();
      const centerX =
        (appState.scrollX * -appState.zoom.value + appState.width / 2) / appState.zoom.value;
      const centerY =
        (appState.scrollY * -appState.zoom.value + appState.height / 2) / appState.zoom.value;

      const result = shapeToExcalidrawElements(shape, centerX - 50, centerY - 50);
      if (result.files.length > 0) {
        excalidrawAPI.addFiles(result.files);
      }
      const currentElements = excalidrawAPI.getSceneElementsIncludingDeleted();
      excalidrawAPI.updateScene({
        elements: [...currentElements, ...result.elements],
      });
      emitSave();
    },
    [excalidrawAPI, emitSave]
  );

  const handleClose = useCallback(() => {
    setActiveTab(null);
    setEditingLatex(null);
    setEditingGraphConfig(null);
    editingElementIdRef.current = null;
  }, []);


  const [geo,setGeo]=useState(false); const [mer,setMer]=useState("")
  const [picked,setPicked]=useState(false)
  const openMer=(mode:string)=>{
    editingElementIdRef.current=null
    setActiveTab(null)
    setMer(mode)
  }
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(e.ctrlKey&&e.shiftKey&&e.code==="KeyM"&&!e.altKey&&!mer&&!geo){
        e.preventDefault();e.stopImmediatePropagation()
        openMer("quick")
      }
    }
    const update=()=>{
      const ids=excalidrawAPI.getAppState().selectedElementIds
      setPicked(excalidrawAPI.getSceneElements().some((e:any)=>ids[e.id]&&["image","freedraw","line","text"].includes(e.type)))
    }
    window.addEventListener("keydown",key,true)
    update()
    const off=excalidrawAPI.onChange(update)
    return ()=>{off?.();window.removeEventListener("keydown",key,true)}
  },[geo,mer,excalidrawAPI])
  // ── Tab definitions ──

  const tabs = useMemo(() => {
    const list: { id: ActiveTab; label: string; icon: string }[] = [];
    if (equationEnabled) list.push({ id: "equation", label: "公式", icon: "∑" });
    if (graphEnabled) list.push({ id: "graph", label: "函数图像", icon: "ƒ" });
    if (libraryEnabled) list.push({ id: "library", label: "图形库", icon: "△" });
    return list;
  }, [equationEnabled, graphEnabled, libraryEnabled]);

  return (
    <>
      
      <button
        type="button"
        disabled={geo} onClick={handleToggle}
        aria-label="打开或收起数学工具"
        aria-expanded={isOpen ? "true" : "false"}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 36,
          height: 36,
          border: `1px solid ${t.border}`,
          borderRadius: 8,
          backgroundColor: isOpen ? t.accent : t.bg,
          color: isOpen ? t.accentText : t.accent,
          cursor: "pointer",
          fontSize: 18,
          fontWeight: 700,
          boxShadow: `0 1px 4px ${t.shadow}`,
          transition: "all 0.15s",
          fontFamily: "serif",
        }}
        title="数学工具（ExcaliMath）"
      >
        ∑
      </button>

      
      <GeoTool board={excalidrawAPI} t={t} hidden={!!mer||isOpen} onActive={setGeo}/>
      {mer&&<Mer api={excalidrawAPI} initial={mer} onClose={()=>setMer("")} onInsert={handleInsertEquation}/>}
      {!geo&&!mer&&!isOpen&&picked&&<button title="Ctrl + Shift + M" style={{position:"absolute",right:0,top:44,width:124,padding:"9px 4px",border:0,borderRadius:8,background:"#6154ce",color:"white"}} onClick={()=>openMer("quick")}>转换为 LaTeX</button>}
      {/* ── Sidebar ── */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="数学工具"
          style={{
            position: "fixed",
            top: 0,
            right: 0,
            bottom: 0,
            width: "min(380px,100vw)",
            zIndex: 1000,
            backgroundColor: t.bg,
            borderLeft: `1px solid ${t.border}`,
            display: "flex",
            flexDirection: "column",
            boxShadow: `-4px 0 20px ${t.shadow}`,
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          }}
        >
          {/* ── Header with tabs ── */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              borderBottom: `1px solid ${t.border}`,
              padding: "0 8px",
              height: 48,
              gap: 0,
            }}
          >
            <div role="tablist" aria-label="数学工具" style={{ display: "flex", flex: 1, gap: 2 }}>
              {tabs.map((tab) => (
                <button
                  type="button"
                  key={tab.id}
                  role="tab"
                  aria-selected={activeTab === tab.id ? "true" : "false"}
                  aria-controls={`excalimath-panel-${tab.id}`}
                  onClick={() => switchTab(tab.id)}
                  title={tab.label}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "auto", padding: "0 10px",
                    height: 40,
                    border: "none",
                    borderRadius: 8,
                    backgroundColor:
                      activeTab === tab.id ? t.accentMuted : "transparent",
                    color:
                      activeTab === tab.id ? t.accent : t.textMuted,
                    cursor: "pointer",
                    fontSize: 15,
                    fontWeight: 600,
                    transition: "all 0.15s",
                    fontFamily: "serif",
                  }}
                >
                  {tab.icon} {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleClose}
              aria-label="关闭数学工具"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 32,
                height: 32,
                border: "none",
                borderRadius: 6,
                backgroundColor: "transparent",
                color: t.textMuted,
                cursor: "pointer",
                fontSize: 15,
                transition: "color 0.15s",
              }}
            >
              ×
            </button>
          </div>

          
          <div style={{display:"flex",gap:5,padding:"8px 10px",flexWrap:"wrap"}}>
           {[[ "pad","手写板"],["pick","选区识别"],["file","图片识别"],["page","整页识别"]].map(([id,label])=><button key={id} onClick={()=>openMer(id)} style={{background:t.accentMuted,color:t.accent,border:0,borderRadius:6,padding:"7px",fontSize:13,flex:1,whiteSpace:"nowrap"}}>{label}</button>)}
          </div>
          {/* ── Panel content ── */}
          <div
            role="tabpanel"
            id={`excalimath-panel-${activeTab}`}
            style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}
          >
            {activeTab === "equation" && equationEnabled && (
              <EquationPanel
                visible={true}
                onInsert={handleInsertEquation}
                editingLatex={editingLatex}
                onClose={handleClose}
                isDark={isDark}
              />
            )}
            {activeTab === "graph" && graphEnabled && (
              <GraphPanel
                visible={true}
                onInsert={handleInsertGraph}
                editingConfig={editingGraphConfig}
                onClose={handleClose}
                isDark={isDark}
              />
            )}
            {activeTab === "library" && libraryEnabled && (
              <LibraryPanel api={excalidrawAPI}
                visible={true}
                onInsert={handleInsertShape}
                onClose={handleClose}
                isDark={isDark}
              />
            )}
          </div>
        </div>
      )}
    </>
  );
}




