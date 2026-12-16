import React, { useRef, useState } from 'react';
import { GripVertical, Undo2, Redo2, Sigma, ScanLine, Compass, LayoutGrid } from 'lucide-react';
import type { DockPosition } from '../adapters/types';
import type { CanvasEngineAdapter, ToolboxItemId } from '../adapters/types';
import { useStudioChrome } from './StudioChromeProvider';
export function FloatingToolDock({adapter, activeTool}: {adapter: CanvasEngineAdapter; activeTool?: string}) {
 const c = useStudioChrome();
 const dockRef = useRef<HTMLDivElement>(null);
 const drag = useRef<{pointerId:number;offsetX:number;offsetY:number}|null>(null);
 const [dragPos,setDragPos] = useState<{left:number;top:number}|null>(null);
 if (c.focusMode) return null;
 const startDrag = (e:React.PointerEvent<HTMLButtonElement>) => { if (e.button !== 0 || !dockRef.current) return; const r=dockRef.current.getBoundingClientRect(); drag.current={pointerId:e.pointerId,offsetX:e.clientX-r.left,offsetY:e.clientY-r.top}; e.currentTarget.setPointerCapture(e.pointerId); setDragPos({left:r.left,top:r.top}); c.setActivePopover(null); };
 const moveDrag = (e:React.PointerEvent<HTMLButtonElement>) => { if(drag.current?.pointerId!==e.pointerId)return; setDragPos({left:e.clientX-drag.current.offsetX,top:e.clientY-drag.current.offsetY}); };
 const endDrag = (e:React.PointerEvent<HTMLButtonElement>) => { if(drag.current?.pointerId!==e.pointerId)return; const edges:[DockPosition,number][]=[['top',e.clientY],['bottom',window.innerHeight-e.clientY],['left',e.clientX],['right',window.innerWidth-e.clientX]]; edges.sort((a,b)=>a[1]-b[1]); drag.current=null; setDragPos(null); if(e.type==='pointerup') c.setDockPosition(edges[0][0]); };
 const tool = (id: string, label: string, pop?: 'eraser-sub'|'select-sub'|'shapes-sub'|'tools-custom') => <button key={id} aria-label={label} aria-pressed={activeTool === id} className={activeTool === id ? 'lg-tool-active' : ''} onClick={(e) => { if (pop && (id !== 'eraser' || activeTool === id)) c.togglePopover(pop, e.currentTarget); else adapter.setActiveTool(id); }}>{label}</button>;
 const tools = adapter.mode === 'a4' ? [['pen','钢笔'],['highlighter','荧光笔'],['eraser','橡皮','eraser-sub'],['select','选择','select-sub'],['hand','抓手'],['shapes','图形与文字','shapes-sub']] : [['select','选择'],['hand','抓手'],['pen','画笔'],['eraser','橡皮'],['shapes','图形','shapes-sub'],['text','文字'],['lock','锁定工具'],['custom','⚙','tools-custom']];
 const names: Record<ToolboxItemId,string> = {sympy:'SymPy',graph:'函数',library:'素材',lab:'实验'};
 return <div className={`glass-regular lg-dock lg-dock-${c.dockPosition} ${c.handPreference === 'left' ? 'lg-dock-hand-left' : ''} ${c.palmAvoidanceActive && c.dockPosition === 'bottom' ? 'lg-dock-palm' : ''}`} ref={dockRef} style={dragPos ? {left:dragPos.left,top:dragPos.top,right:'auto',bottom:'auto',transform:'none'} : undefined} role="toolbar" aria-label="创作工具">
 <button className="lg-dock-grip" aria-label="拖动工具栏" title="拖动吸附到上/下/左/右边" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}><GripVertical size={15} strokeWidth={1.85} /></button>
 <div className="lg-dock-history"><button aria-label="撤销" disabled={!adapter.canUndo()} onClick={() => adapter.undo()}><Undo2 size={15} strokeWidth={1.85} /></button><button aria-label="重做" disabled={!adapter.canRedo()} onClick={() => adapter.redo()}><Redo2 size={15} strokeWidth={1.85} /></button></div>
 <div className="lg-dock-tools">{tools.map(([id,label,pop]) => tool(id,label,pop as any))}</div>
 <div className="lg-pen-box">{c.penSlots.map((p,i) => <button key={p.id} className={`lg-ink-slot ${i === c.activePenIndex ? 'active' : ''}`} aria-label={`${p.label} ${p.width}px`} aria-pressed={i === c.activePenIndex} onClick={(e) => { if (i === c.activePenIndex) c.togglePopover('brush-paper', e.currentTarget); else { c.setActivePenIndex(i); adapter.applyPenPreset(p); } }}><span style={{background:p.color}} /></button>)}</div>
 <div className="lg-dock-math"><button aria-label="公式" onClick={adapter.onOpenFormula}><Sigma size={15} strokeWidth={1.85} /><span>公式</span></button><button aria-label="OCR (Ctrl+Shift+M)" onClick={adapter.onOpenOcr}><ScanLine size={15} strokeWidth={1.85} /><span>OCR</span></button><button aria-label="GeoGebra" onPointerEnter={adapter.onGgbHover} onFocus={adapter.onGgbHover} onClick={adapter.onOpenGgb}><Compass size={15} strokeWidth={1.85} /><span>GGB</span></button><button aria-label="教具箱" onClick={(e) => c.togglePopover('toolbox', e.currentTarget)}><LayoutGrid size={15} strokeWidth={1.85} /><span>教具箱</span></button>{c.pinnedToolboxIds.map(id => <button key={id} aria-label={names[id]} onClick={() => adapter.onOpenToolboxItem?.(id)}>{names[id]}</button>)}</div></div>;
}
export default FloatingToolDock;
