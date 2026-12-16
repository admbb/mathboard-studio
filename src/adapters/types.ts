export type StudioMode = 'infinite' | 'a4';
export type DockPosition = 'bottom' | 'top' | 'left' | 'right';
export type HandPreference = 'right' | 'left';
export type ToolboxItemId = 'sympy' | 'graph' | 'library' | 'lab';
export type SelectionKind = 'none' | 'ink' | 'formula' | 'geogebra' | 'interactive' | 'text' | 'multi';
export type PenPreset = { id: string; label: string; color: string; width: number; pressure: boolean; smoothing: number };
export interface SelectionSnapshot { kind: SelectionKind; count: number; boundsViewport: { x: number; y: number; width: number; height: number } | null; locked: boolean; payload?: { latex?: string; ggbId?: string; objectId?: string; sourceUrl?: string } }
export interface DocumentMeta { id: string; title: string; saveState: 'saved' | 'saving' | 'syncing' | 'collab'; peerCount?: number }
export interface PageState { current: number; total: number; isBookmarked: boolean }
export interface CanvasEngineAdapter {
 mode: StudioMode; getDocumentMeta(): DocumentMeta; renameDocument(title: string): Promise<void>;
 setActiveTool(toolId: string, subOption?: string): void; applyPenPreset(preset: Pick<PenPreset, 'color' | 'width' | 'pressure' | 'smoothing'>): void;
 undo(): void; redo(): void; canUndo(): boolean; canRedo(): boolean; getZoom(): number; setZoom(scale: number | 'fit-width' | 'reset'): void;
 getPageState?(): PageState; navigatePage?(action: 'prev' | 'next' | 'insert' | 'toggle-bookmark' | number): void;
 setBackgroundOrPaper(config: { paperStyle?: string; bgColor?: string; showGrid?: boolean; snapToObjects?: boolean }): void;
 getSelection(): SelectionSnapshot; runSelectionAction(action: 'ocr' | 'sympy' | 'ggb-plot' | 'ai-explain' | 'align' | 'duplicate' | 'lock' | 'delete' | 'suspend-snap', args?: unknown): void;
 insertContent(type: 'latex' | 'ggb' | 'image' | 'pdf' | 'interactive' | 'svg-graph' | 'asset', data: unknown): Promise<void>;
 openNativeAction(action: 'open-file' | 'export-pdf' | 'export-png' | 'export-excalidraw' | 'import-excalidraw' | 'find' | 'command-palette' | 'reset' | 'toggle-native-inspector'): void;
 onOpenLibrary?(): void; onOpenCollab?(): void; onOpenVersionHistory?(): void; onOpenFormula?(): void; onOpenOcr?(): void; onOpenGgb?(): void; onGgbHover?(): void; onOpenToolboxItem?(id: ToolboxItemId): void; onModeChange?(mode: StudioMode): void;
}
