import type { CanvasEngineAdapter, SelectionSnapshot } from './types';
import { latexToGeoGebra } from '../../features/math/latexToGeoGebra';

type Options = { api: any; callbacks: any };
export function createExcalidrawAdapter({api, callbacks}: Options): CanvasEngineAdapter {
 const selected = () => { const ids = api.getAppState().selectedElementIds || {}; return api.getSceneElements().filter((e: any) => ids[e.id]); };
 const latex = (e: any) => e?.customData?.mathObjectV2?.latex || e?.customData?.excalimath_latex;
 const selection = (): SelectionSnapshot => {
  const els = selected(); if (!els.length) return {kind:'none',count:0,boundsViewport:null,locked:false};
  const s = api.getAppState(), z = s.zoom?.value || 1;
  const bounds = els.map((e: any) => { const c=Math.abs(Math.cos(e.angle||0)), t=Math.abs(Math.sin(e.angle||0)); const w=e.width*c+e.height*t, h=e.width*t+e.height*c; return {left:e.x+e.width/2-w/2,top:e.y+e.height/2-h/2,right:e.x+e.width/2+w/2,bottom:e.y+e.height/2+h/2}; });
  const x=Math.min(...bounds.map((b:any)=>b.left)), y=Math.min(...bounds.map((b:any)=>b.top)), right=Math.max(...bounds.map((b:any)=>b.right)), bottom=Math.max(...bounds.map((b:any)=>b.bottom));
  const e=els[0], data=e.customData || {}; const kind=els.length>1?'multi':latex(e)?'formula':data.geogebra?'geogebra':data.mathObject?'interactive':e.type==='text'?'text':'ink';
  return {kind,count:els.length,locked:els.every((x:any)=>x.locked),boundsViewport:{x:(x+s.scrollX)*z+s.offsetLeft,y:(y+s.scrollY)*z+s.offsetTop,width:(right-x)*z,height:(bottom-y)*z},payload:{latex:latex(e),ggbId:data.geogebra?.id,objectId:data.mathObject?.id,sourceUrl:data.mathObject?.url}};
 };
 const edit = (action:string) => { const ids=new Set(selected().map((e:any)=>e.id)); if(!ids.size)return; const all=api.getSceneElementsIncludingDeleted(); if(action==='duplicate'){ callbacks.duplicate?.(); return; } const lock=!selected().every((e:any)=>e.locked); api.updateScene({elements:all.map((e:any)=>ids.has(e.id)?{...e,...(action==='delete'?{isDeleted:true}:{locked:lock}),version:e.version+1,versionNonce:Math.floor(Math.random()*2147483647),updated:Date.now()}:e),...(action==='delete'?{appState:{selectedElementIds:{}}}:{}),captureUpdate:'IMMEDIATELY'}); };
 return { mode:'infinite', getDocumentMeta:()=>({id:callbacks.documentId?.() || 'infinite-board-main',title:api.getAppState().name || '无限画布',saveState:api.getAppState().collaborators?.size?'collab':callbacks.saveState?.()==='saving'?'saving':['syncing','pending_sync'].includes(callbacks.saveState?.())?'syncing':'saved',peerCount:api.getAppState().collaborators?.size||0}), renameDocument:async(title)=>{api.updateScene({appState:{name:title}})},
 setActiveTool:(id)=>{const map:Record<string,string>={select:'selection',pen:'freedraw',highlighter:'freedraw'}; if(id==='lock'){callbacks.lockTool?.();return} callbacks.tool?.(map[id]||id)}, applyPenPreset:(p)=>{api.updateScene({appState:{currentItemStrokeColor:p.color,currentItemStrokeWidth:p.width}});callbacks.tool?.('freedraw')},
 undo:()=>{const b=document.querySelector<HTMLButtonElement>('#root [data-testid="button-undo"]');b?.click()},redo:()=>{const b=document.querySelector<HTMLButtonElement>('#root [data-testid="button-redo"]');b?.click()},canUndo:()=>{const b=document.querySelector<HTMLButtonElement>('#root [data-testid="button-undo"]');return !!b&&!b.disabled},canRedo:()=>{const b=document.querySelector<HTMLButtonElement>('#root [data-testid="button-redo"]');return !!b&&!b.disabled},getZoom:()=>api.getAppState().zoom?.value||1,setZoom:(scale)=>api.updateScene({appState:{zoom:{value:typeof scale==='number'?Math.max(.1,Math.min(30,scale)):1}}}),
 setBackgroundOrPaper:(c)=>{const state:any={};if(c.bgColor!==undefined)state.viewBackgroundColor=c.bgColor;if(c.showGrid!==undefined)state.gridSize=c.showGrid?20:null;if(c.snapToObjects!==undefined)state.objectsSnapModeEnabled=c.snapToObjects;api.updateScene({appState:state})}, getSelection:selection,
 runSelectionAction:(action)=>{const e=selected()[0], tex=latex(e); if(action==='ocr')callbacks.ocr?.();else if(action==='sympy')callbacks.sympy?.(tex);else if(action==='ggb-plot'&&tex){const spec=latexToGeoGebra(tex);if(spec.ok)window.dispatchEvent(new CustomEvent('mb-plot',{detail:{expr:spec.expr,commands:spec.commands,latex:tex}}));else alert(spec.error)}else if(action==='ai-explain')callbacks.ai?.();else if(action==='align')callbacks.align?.();else if(['duplicate','lock','delete'].includes(action))edit(action)},
 insertContent:async(type,data)=>callbacks.insert?.(type,data),openNativeAction:(action)=>callbacks.native?.(action),
 onOpenLibrary:()=>callbacks.library?.(),onOpenCollab:()=>callbacks.collab?.(),onOpenVersionHistory:()=>callbacks.history?.(),onOpenFormula:()=>callbacks.formula?.(),onOpenOcr:()=>callbacks.ocr?.(),onOpenGgb:()=>callbacks.ggb?.(),onGgbHover:()=>callbacks.ggbHover?.(),onOpenToolboxItem:(id)=>callbacks.toolbox?.(id),onModeChange:(mode)=>callbacks.mode?.(mode)
 };
}
