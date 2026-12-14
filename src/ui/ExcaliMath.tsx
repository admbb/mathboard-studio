import { freePosition } from "../../studio/position";
import { lazy, Suspense } from "react";
import Studio, { Guard } from "../../studio/Studio";
const EquationPanel = lazy(() =>
  import("./EquationPanel").then((m) => ({ default: m.EquationPanel })),
);
const GraphPanel = lazy(() =>
  import("./GraphPanel").then((m) => ({ default: m.GraphPanel })),
);
const LibraryPanel = lazy(() =>
  import("./LibraryPanel").then((m) => ({ default: m.LibraryPanel })),
);
const Mer = lazy(() => import("../../Mer").then((m) => ({ default: m.Mer })));
/**
 * @module ExcaliMath
 *
 * Main wrapper component for the ExcaliMath plugin. Provides:
 * - Studio workspace with desktop panels and a compact touch drawer
 * - Theme-aware rendering (reads Excalidraw's light/dark mode)
 * - Clean component API: theme, initialData, onSave, enabledPlugins
 * - Round-trip fidelity: restores equations/graphs from saved files
 */

import { useState, useCallback, useRef, useMemo, useEffect } from "react";

import { createImageElement } from "../core/elementFactory";
import { getSelectedExcalimathElement } from "../core/stateBridge";
import { restoreExcalimathFilesAsync } from "../core/roundTrip";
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
  const [editingGraphConfig, setEditingGraphConfig] =
    useState<GraphConfig | null>(null);
  const editingElementIdRef = useRef<string | null>(null);

  // ── Theme resolution ──
  const excalidrawTheme = excalidrawAPI?.getAppState?.()?.theme;
  const isDark =
    theme === "auto" ? excalidrawTheme === "dark" : theme === "dark";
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

      const elements = excalidrawAPI.getSceneElements();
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
    let timer;
    const off = excalidrawAPI.onChange(() => {
      clearTimeout(timer);
      timer = setTimeout(checkAndRestore, 1200);
    });
    return () => {
      off?.();
      clearTimeout(timer);
    };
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
    (
      svg: string,
      width: number,
      height: number,
      metadata: ExcalimathMetadata,
    ) => {
      if (!excalidrawAPI) return;

      if (editingElementIdRef.current) {
        const elements = excalidrawAPI.getSceneElementsIncludingDeleted();
        const existing = elements.find(
          (el: any) => el.id === editingElementIdRef.current,
        );
        const x = existing?.x ?? 100;
        const y = existing?.y ?? 100;

        const { element, fileEntry, fileId } = createImageElement({
          svg,
          width,
          height,
          metadata,
          x,
          y,
        });

        knownFileIdsRef.current.add(fileId);
        excalidrawAPI.addFiles([fileEntry]);
        const updatedElements = elements.map((el: any) =>
          el.id === editingElementIdRef.current
            ? {
                ...element,
                id: el.id,
                index: el.index,
                version: el.version + 1,
                groupIds: el.groupIds,
                angle: el.angle,
              }
            : el,
        );
        excalidrawAPI.updateScene({
          elements: updatedElements,
          captureUpdate: "IMMEDIATELY",
        });
      } else {
        const appState = excalidrawAPI.getAppState();
        const centerX =
          (appState.scrollX * -appState.zoom.value + appState.width / 2) /
            appState.zoom.value -
          width / 2;
        const centerY =
          (appState.scrollY * -appState.zoom.value + appState.height / 2) /
            appState.zoom.value -
          height / 2;

        const { element, fileEntry, fileId } = createImageElement({
          svg,
          width,
          height,
          metadata,
          ...freePosition(excalidrawAPI, centerX, centerY, width, height),
        });

        knownFileIdsRef.current.add(fileId);
        excalidrawAPI.addFiles([fileEntry]);
        const currentElements =
          excalidrawAPI.getSceneElementsIncludingDeleted();
        excalidrawAPI.updateScene({
          elements: [...currentElements, element],
          captureUpdate: "IMMEDIATELY",
        });
      }

      editingElementIdRef.current = null;
      emitSave();
    },
    [excalidrawAPI, emitSave],
  );

  // ── Tab switching ──

  const switchTab = useCallback(
    (tab: ActiveTab) => {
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
          } catch {
            /* ignore */
          }
        }
      }

      setActiveTab(tab);
    },
    [getSelectedElement],
  );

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
    [upsertElement],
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
    [upsertElement],
  );

  const handleInsertShape = useCallback(
    (shape: LibraryShape) => {
      if (!excalidrawAPI) return;
      const appState = excalidrawAPI.getAppState();
      const centerX =
        (appState.scrollX * -appState.zoom.value + appState.width / 2) /
        appState.zoom.value;
      const centerY =
        (appState.scrollY * -appState.zoom.value + appState.height / 2) /
        appState.zoom.value;

      const result = shapeToExcalidrawElements(
        shape,
        centerX - 50,
        centerY - 50,
      );
      if (result.files.length > 0) {
        excalidrawAPI.addFiles(result.files);
      }
      const currentElements = excalidrawAPI.getSceneElementsIncludingDeleted();
      excalidrawAPI.updateScene({
        elements: [...currentElements, ...result.elements],
      });
      emitSave();
    },
    [excalidrawAPI, emitSave],
  );

  const handleClose = useCallback(() => {
    setActiveTab(null);
    setEditingLatex(null);
    setEditingGraphConfig(null);
    editingElementIdRef.current = null;
  }, []);

  const [geo, setGeo] = useState(false);
  const [mer, setMer] = useState("");
  const [picked, setPicked] = useState(false);
  const openMer = (mode: string) => {
    setMer(mode);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.ctrlKey &&
        e.shiftKey &&
        e.code === "KeyM" &&
        !e.altKey &&
        !mer &&
        !geo
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        openMer("quick");
      }
    };
    const update = () => {
      const ids = excalidrawAPI.getAppState().selectedElementIds;
      const map = excalidrawAPI.getSceneElementsMapIncludingDeleted();
      setPicked(
        Object.keys(ids).some(
          (id) =>
            ids[id] &&
            ["image", "freedraw", "line", "text"].includes(map.get(id)?.type),
        ),
      );
    };
    window.addEventListener("keydown", key, true);
    update();
    const off = excalidrawAPI.onChange(update);
    return () => {
      off?.();
      window.removeEventListener("keydown", key, true);
    };
  }, [geo, mer, excalidrawAPI]);

  const [view, changeView] = useState("visual");
  return (
    <>
      <Studio
        insertCalc={(
          latex: string,
          svg: string,
          width: number,
          height: number,
        ) => {
          editingElementIdRef.current = null;
          handleInsertEquation(latex, svg, width, height);
        }}
        api={excalidrawAPI}
        {...{
          t,
          activeTab,
          switchTab,
          handleClose,
          mer,
          openMer,
          picked,
          geo,
          setGeo,
        }}
      >
        {(panel, close) => (
          <div role="tabpanel" id={"excalimath-panel-" + activeTab}>
            {activeTab === "equation" && equationEnabled && (
              <>
                <div className="mb-edit-tabs">
                  <button
                    aria-pressed={view === "visual"}
                    onClick={() => changeView("visual")}
                  >
                    可视化
                  </button>
                  <button
                    aria-pressed={view === "source"}
                    onClick={() => changeView("source")}
                  >
                    LaTeX 源码
                  </button>
                  <button onClick={() => openMer("pad")}>手写识别</button>
                </div>
                <EquationPanel
                  sourceOnly={view === "source"}
                  visible
                  onInsert={handleInsertEquation}
                  editingLatex={editingLatex}
                  onClose={close}
                  isDark={isDark}
                />
              </>
            )}
            {activeTab === "graph" && graphEnabled && (
              <GraphPanel
                visible
                onInsert={handleInsertGraph}
                editingConfig={editingGraphConfig}
                onClose={close}
                isDark={isDark}
              />
            )}
            {activeTab === "library" && libraryEnabled && (
              <LibraryPanel
                initialMode={panel === "lab" ? "实验" : "教学"}
                api={excalidrawAPI}
                visible
                onInsert={handleInsertShape}
                onClose={close}
                isDark={isDark}
              />
            )}
          </div>
        )}
      </Studio>
      {mer && (
        <Guard close={() => setMer("")}>
          <Suspense
            fallback={<div className="mb-loading">正在加载识别工具…</div>}
          >
            <Mer
              api={excalidrawAPI}
              initial={mer}
              onClose={() => setMer("")}
              onInsert={(
                latex: string,
                svg: string,
                width: number,
                height: number,
              ) => {
                editingElementIdRef.current = null;
                handleInsertEquation(latex, svg, width, height);
              }}
            />
          </Suspense>
        </Guard>
      )}
    </>
  );
}
