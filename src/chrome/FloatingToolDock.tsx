import React from 'react';
import type { CanvasEngineAdapter, ToolboxItemId } from '../adapters/types';
import { useStudioChrome } from './StudioChromeProvider';
export function FloatingToolDock({adapter, activeTool}: {adapter: CanvasEngineAdapter; activeTool?: string}) {
 const c = useStudioChrome(); if (c.focusMode) return null;
 const tool = (id: string, label: string, pop?: 'eraser-sub'|'select-sub'|'shapes-sub'|'tools-custom') => <button key={id} aria-label={label} aria-pressed={activeTool === id} className={activeTool === id ? 'lg-tool-active' : ''} onClick={() => { if (pop && (id !== 'eraser' || activeTool === id)) c.togglePopover(pop); else adapter.setActiveTool(id); }}>{label}</button>;
 const tools = adapter.mode === 'a4' ? [['pen','钢笔'],['highlighter','荧光笔'],['eraser','橡皮','eraser-sub'],['select','选择','select-sub'],['hand','抓手'],['shapes','图形与文字','shapes-sub']] : [['select','选择'],['hand','抓手'],['pen','画笔'],['eraser','橡皮'],['shapes','图形','shapes-sub'],['text','文字'],['lock','锁定工具'],['custom','⚙','tools-custom']];
 const names: Record<ToolboxItemId,string> = {sympy:'SymPy',graph:'函数',library:'素材',lab:'实验'};
 return <div className={`glass-regular lg-dock lg-dock-${c.dockPosition} ${c.handPreference === 'left' ? 'lg-dock-left' : ''} ${c.palmAvoidanceActive && c.dockPosition === 'bottom' ? 'lg-dock-palm' : ''}`} role="toolbar" aria-label="创作工具">
 <div className="lg-dock-history"><button aria-label="撤销" disabled={!adapter.canUndo()} onClick={() => adapter.undo()}>↶</button><button aria-label="重做" disabled={!adapter.canRedo()} onClick={() => adapter.redo()}>↷</button></div>
 <div className="lg-dock-tools">{tools.map(([id,label,pop]) => tool(id,label,pop as any))}</div>
 <div className="lg-pen-box">{c.penSlots.map((p,i) => <button key={p.id} className={`lg-ink-slot ${i === c.activePenIndex ? 'active' : ''}`} aria-label={`${p.label} ${p.width}px`} aria-pressed={i === c.activePenIndex} onClick={() => { if (i === c.activePenIndex) c.togglePopover('brush-paper'); else { c.setActivePenIndex(i); adapter.applyPenPreset(p); } }}><span style={{background:p.color}} /></button>)}</div>
 <div className="lg-dock-math"><button aria-label="公式" onClick={adapter.onOpenFormula}>∑<span> 公式</span></button><button aria-label="OCR (Ctrl+Shift+M)" onClick={adapter.onOpenOcr}>OCR</button><button aria-label="GeoGebra" onPointerEnter={adapter.onGgbHover} onFocus={adapter.onGgbHover} onClick={adapter.onOpenGgb}>GGB</button><button aria-label="教具箱" onClick={() => c.togglePopover('toolbox')}>▦<span> 教具箱</span></button>{c.pinnedToolboxIds.map(id => <button key={id} aria-label={names[id]} onClick={() => adapter.onOpenToolboxItem?.(id)}>{names[id]}</button>)}</div></div>;
}
export default FloatingToolDock;
