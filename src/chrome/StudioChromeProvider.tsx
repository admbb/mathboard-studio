import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { installSpecularTracker } from '../design-system/specular-tracker';
import type { DockPosition, HandPreference, PenPreset, ToolboxItemId } from '../adapters/types';
import './chrome.css';
const defaults: PenPreset[] = [['black','炭黑','#1c1c1e',2.2],['blue','深钴蓝','#0055cc',2.4],['red','朱红','#c81e1e',2.4],['green','墨绿','#146c43',2.4]].map(([id,label,color,width]) => ({ id: id as string, label: label as string, color: color as string, width: width as number, pressure: true, smoothing: 0.5 }));
const key = 'mbs.spatial.chrome.v1';
type Popover = 'brush-paper' | 'toolbox' | 'more' | 'insert' | 'eraser-sub' | 'select-sub' | 'shapes-sub' | 'tools-custom' | null;
function read() { try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch { return {}; } }
function useChromeState() {
 const [initial] = useState(read);
 const [dockPosition,setDockPosition] = useState<DockPosition>((['top','bottom','left','right'] as DockPosition[]).includes(initial.dockPosition) ? initial.dockPosition : 'bottom');
 const [handPreference,setHandPreference] = useState<HandPreference>(initial.handPreference === 'left' ? 'left' : 'right');
 const [reducedTransparency,setReducedTransparency] = useState(!!initial.reducedTransparency);
 const [pinnedToolboxIds,setPins] = useState<ToolboxItemId[]>(Array.isArray(initial.pinnedToolboxIds) ? [...new Set<ToolboxItemId>(initial.pinnedToolboxIds.filter((x: string) => ['sympy','graph','library','lab'].includes(x)))].slice(0,4) : []);
 const setPinnedToolboxIds = (items: ToolboxItemId[]) => setPins([...new Set(items.filter(x => ['sympy','graph','library','lab'].includes(x)))].slice(0,4));
 const [penSlots,setPenSlots] = useState<PenPreset[]>(Array.isArray(initial.penSlots) && initial.penSlots.length >= 1 && initial.penSlots.length <= 10 && initial.penSlots.every((p: PenPreset) => p && typeof p.color === 'string' && typeof p.width === 'number') ? initial.penSlots : defaults);
 const [activePenIndex,setActivePenIndex] = useState<number>(Number.isInteger(initial.activePenIndex) && initial.activePenIndex >= 0 && initial.activePenIndex < (initial.penSlots?.length || 4) ? initial.activePenIndex : 0);
 const [hudAnchor,setHudAnchor] = useState<{left:number;top:number;right:number;bottom:number;width:number;height:number}|null>(null);
 const addPenSlot = (color:string) => { if(penSlots.length>=10)return; setPenSlots([...penSlots,{...penSlots[activePenIndex],id:'custom-'+Date.now(),label:'自定义',color}]);setActivePenIndex(penSlots.length); };
 const removePenSlot = (index:number) => { if(penSlots.length<=1)return;setPenSlots(penSlots.filter((_,i)=>i!==index));setActivePenIndex(Math.min(activePenIndex,penSlots.length-2)); };
 const updateActivePenColor = (color:string) => setPenSlots(penSlots.map((p,i)=>i===activePenIndex?{...p,color}:p));
 const [activePopover,setActivePopover] = useState<Popover>(null); const [popoverAnchor,setPopoverAnchor] = useState<{left:number;top:number;right:number;bottom:number;width:number;height:number}|null>(null); const [focusMode,setFocusMode] = useState(false);
 const [leftDrawerOpen,setLeftDrawerOpen] = useState(false); const [rightDrawerOpen,setRightDrawerOpen] = useState(false);
 const [leftDrawerWidth,setLeftDrawerWidth] = useState(320); const [rightDrawerWidth,setRightDrawerWidth] = useState(360);
 const [palmAvoidanceActive,setPalmAvoidanceActive] = useState(false);
 useEffect(() => { try { localStorage.setItem(key, JSON.stringify({dockPosition,handPreference,reducedTransparency,pinnedToolboxIds,penSlots,activePenIndex})); } catch {} }, [dockPosition,handPreference,reducedTransparency,pinnedToolboxIds,penSlots,activePenIndex]);
 useEffect(() => { document.documentElement.dataset.reducedTransparency = String(reducedTransparency); }, [reducedTransparency]);
 useEffect(() => { const root = document.documentElement; root.style.setProperty('--chrome-center-offset', `${((leftDrawerOpen ? leftDrawerWidth : 0) - (rightDrawerOpen ? rightDrawerWidth : 0))/2}px`); return () => root.style.removeProperty('--chrome-center-offset'); }, [leftDrawerOpen,rightDrawerOpen,leftDrawerWidth,rightDrawerWidth]);
 useEffect(() => installSpecularTracker(), []);
 useEffect(() => { const keydown = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (activePopover) setActivePopover(null); else if (focusMode) setFocusMode(false); } }; window.addEventListener('keydown',keydown); return () => window.removeEventListener('keydown',keydown); }, [activePopover,focusMode]);
 useEffect(() => { const move = (e: PointerEvent) => { if (e.pointerType === 'pen' && e.buttons && dockPosition === 'bottom') setPalmAvoidanceActive(e.clientY >= window.innerHeight - 80); }; const end = () => setPalmAvoidanceActive(false); window.addEventListener('pointerdown',move); window.addEventListener('pointermove',move); window.addEventListener('pointerup',end); window.addEventListener('pointercancel',end); return () => { window.removeEventListener('pointerdown',move); window.removeEventListener('pointermove',move); window.removeEventListener('pointerup',end); window.removeEventListener('pointercancel',end); }; }, [dockPosition]);
 useEffect(() => { if (!activePopover) setPopoverAnchor(null); }, [activePopover]);
 const togglePopover = (id: Exclude<Popover,null>, anchorEl?: HTMLElement | null) => { if (activePopover === id) { setActivePopover(null); setPopoverAnchor(null); } else { setActivePopover(id); if (anchorEl) { const r = anchorEl.getBoundingClientRect(); setPopoverAnchor({left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}); } else setPopoverAnchor(null); } };
 return { hudAnchor,setHudAnchor,addPenSlot,removePenSlot,updateActivePenColor, dockPosition,setDockPosition,handPreference,setHandPreference,reducedTransparency,setReducedTransparency,pinnedToolboxIds,setPinnedToolboxIds,penSlots,setPenSlots,activePenIndex,setActivePenIndex,activePopover,setActivePopover,popoverAnchor,setPopoverAnchor,togglePopover,focusMode,setFocusMode,leftDrawerOpen,setLeftDrawerOpen,rightDrawerOpen,setRightDrawerOpen,leftDrawerWidth,setLeftDrawerWidth,rightDrawerWidth,setRightDrawerWidth,palmAvoidanceActive,setPalmAvoidanceActive };
}
type Chrome = ReturnType<typeof useChromeState>; const Context = createContext<Chrome | null>(null);
export function StudioChromeProvider({children}: {children: React.ReactNode}) { const value = useChromeState(); return <Context.Provider value={value}>{children}</Context.Provider>; }
export function useStudioChrome() { const value = useContext(Context); if (!value) throw new Error('useStudioChrome requires StudioChromeProvider'); return value; }

export function useOptionalStudioChrome() { return useContext(Context); }
