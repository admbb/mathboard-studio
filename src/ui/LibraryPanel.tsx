import {useState,useEffect,useMemo} from 'react'
import {LibraryPanel as Legacy} from './OriginalLibrary'
import Widgets from '../../../MathWidgets/Widgets'
import {draw,bounds} from '../../../MathLibrary/sources/preview.cjs'
import packed from '../../catalog.json'
import './library.css'
let data
async function fetchPacks(){
 if(!data)data=(async()=>{
 const bytes=Uint8Array.from(atob(packed),c=>c.charCodeAt(0))
 return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
 })()
 return data
}
function store(value){
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open('MathLibrary',1)
  r.onupgradeneeded=()=>r.result.createObjectStore('items')
  r.onerror=()=>reject(r.error)
  r.onsuccess=()=>{
   const db=r.result,tx=db.transaction('items',value?'readwrite':'readonly'),s=tx.objectStore('items')
   const q=value?s.put(value,'custom'):s.get('custom')
   tx.oncomplete=()=>{db.close();resolve(q.result||[])}
   tx.onabort=()=>reject(tx.error)
  }
 })
}
const uid=()=>globalThis.crypto?.randomUUID?crypto.randomUUID().replaceAll('-','').slice(0,20):(Date.now().toString(36)+Math.random().toString(36).slice(2,14)).slice(0,20)
function clean(es){
 if(!Array.isArray(es)||!es.length||es.length>5000)throw Error('请使用 1 至 5000 个原生图元')
 return es.map(e=>{
 if(!['arrow','line','text','ellipse','rectangle','diamond','freedraw','frame'].includes(e.type))throw Error('仅支持原生矢量图元、文本和框架')
 if(![e.x,e.y,e.width,e.height,e.angle??0].every(Number.isFinite)||e.points&&(!Array.isArray(e.points)||!e.points.length||e.points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite))))throw Error('图形坐标无效')
 const {link,customData,...rest}=e
 return {...rest,link:null}
 })
}
function insert(api,item){
 const src=clean(item.elements)
 const elements=window.__mlRestore(structuredClone(src),null,{repairBindings:true})
 if(!elements.length)throw Error('没有可插入的元素')
 const s=api.getAppState(),[a,b,c,d]=bounds(elements),x=-s.scrollX+Math.max(s.width*.5,s.width-380)/2/s.zoom.value-(a+c)/2,y=-s.scrollY+s.height/2/s.zoom.value-(b+d)/2
 const ids=new Map(),map=k=>{if(!k)return null;if(!ids.has(k))ids.set(k,uid());return ids.get(k)}
 const shared=elements[0].groupIds?.find(id=>elements.every(e=>e.groupIds?.includes(id)))
 const g=shared?map(shared):uid(),ref=o=>o?{...o,elementId:map(o.elementId)}:null
 const fresh=elements.map(e=>({...e,id:map(e.id),index:null,x:e.x+x,y:e.y+y,updated:Date.now(),version:1,versionNonce:Math.floor(Math.random()*1e9),locked:false,isDeleted:false,groupIds:[...(e.groupIds||[]).filter(k=>k!==shared).map(map),g],frameId:map(e.frameId),containerId:map(e.containerId),boundElements:e.boundElements?.map(v=>({...v,id:map(v.id)}))||null,startBinding:ref(e.startBinding),endBinding:ref(e.endBinding)}))
 api.updateScene({elements:[...api.getSceneElementsIncludingDeleted(),...fresh],appState:{selectedElementIds:Object.fromEntries(fresh.map(e=>[e.id,true])),selectedGroupIds:{[g]:true}},captureUpdate:'IMMEDIATELY'})
}
function read(k){try{return JSON.parse(localStorage.getItem('ml.'+k)||'[]')}catch{return []}}
function save(k,v,set){localStorage.setItem('ml.'+k,JSON.stringify(v));set(v)}
const sources=['教学','官方','原有','我的','收藏','最近','实验']
export function LibraryPanel(props){
 const {api}=props
 const [packs,P]=useState([]),[mode,M]=useState(props.initialMode||'教学'),[custom,Z]=useState([]),[fav,F]=useState(()=>read('fav')),[recent,H]=useState(()=>read('recent'))
 const [topic,V]=useState('')
 const [q,Q]=useState(''),[cat,C]=useState(''),[stage,S]=useState(''),[type,Y]=useState(''),[count,N]=useState(32),[msg,B]=useState('')
 useEffect(()=>{fetchPacks().then(P).catch(()=>B('素材解压失败，请使用新版浏览器'));store().then(Z).catch(()=>B('无法读取个人库'))},[])
 const all=useMemo(()=>[...packs.flatMap(p=>p.items),...custom],[packs,custom])
 const rows=useMemo(()=>{
 const index=new Map(all.map(v=>[v.id,v]))
 return mode==='收藏'||mode==='最近'?(mode==='收藏'?fav:recent).map(k=>index.get(k)).filter(Boolean):mode==='我的'?custom:mode==='官方'?all.filter(v=>v.id.startsWith('of')):all.filter(v=>v.id.startsWith('ml'))
 },[mode,all,custom,fav,recent])
 const filtered=rows.filter(v=>(!topic||v.topic===topic)&&(!cat||cat===v.category)&&(!stage||v.stage.includes(stage))&&(!type||type===v.type)&&q.trim().toLowerCase().split(/\s+/).every(t=>[v.name,v.topic,v.en,v.category,v.type,v.id].join(' ').toLowerCase().includes(t)))
 const reset=m=>{M(m);V('');C('');S('');Y('');N(32);Q('');B('')}
 const persist=async more=>{try{await store(more);Z(more);reset('我的');B('个人库已保存到本浏览器')}catch{B('保存失败，请检查浏览器可用空间')}}
 const add=async e=>{
 try{
 const files=Array.from(e.target.files);e.target.value=''
 if(!files.length)return
 const more=[]
 for(const file of files){
 const j=JSON.parse(await file.text())
 if(j.type!=='excalidrawlib')throw Error('请选择 .excalidrawlib 文件')
 const category=file.name.replace(/\.excalidrawlib$/i,'')
 for(const [i,it] of (j.libraryItems||j.library).entries())more.push({id:'user'+uid(),category,name:typeof it.name==='string'?it.name:category+' '+(i+1),stage:'通用',type:'导入素材',elements:clean(it.elements||it)})
 }
 await persist([...more,...custom])
 }catch(e){B('导入失败 · '+e.message)}
 }
 const capture=async()=>{
 try{
 const ids=api.getAppState().selectedElementIds
 const es=clean(api.getSceneElements().filter(e=>ids[e.id]))
 const name=prompt('给选中的图形命名')?.trim()
 if(name)await persist([{id:'user'+uid(),category:'我的选区',name,stage:'通用',type:'自制素材',elements:es},...custom])
 }catch{B('请先在白板上选中原生图形或文字，暂不支持图片。')}
 }
 function download(){
 const obj={type:'excalidrawlib',version:2,source:location.origin,libraryItems:filtered.map(({id,name,elements})=>({id,name,elements,status:'unpublished',created:Date.now()}))}
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(obj)],{type:'application/json'}));a.download='MathLibrary-'+mode+'.excalidrawlib';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
 }
 const pick=(label,v,set,values)=><select aria-label={label} value={v} onChange={e=>{set(e.target.value);N(32)}}><option value="">{label}</option>{[...new Set(values)].map(t=><option key={t}>{t}</option>)}</select>
 return <div className={'ml '+(props.isDark?'dark':'')}>
 <div className="tabs">{sources.map(t=><button key={t} className={t===mode?'active':''} onClick={()=>reset(t)}>{t}</button>)}</div>
 {mode==='原有'?<div style={{flex:1,minHeight:0}}><Legacy {...props}/></div>:mode==='实验'?<div className="ml-lab"><Widgets/>{typeof props.onInsertWidgetSvg==='function'&&<button type="button" className="ml-capture-widget" onClick={()=>{const svg=document.querySelector('.ml-lab svg');if(svg){const c=svg.cloneNode(true) as SVGSVGElement;c.setAttribute('xmlns','http://www.w3.org/2000/svg');const title=document.querySelector('.ml-lab .tabs button.active')?.textContent||'数学实验';props.onInsertWidgetSvg(c.outerHTML,title);B('已截入当前页 · '+title)}}}>截入当前页</button>}</div>:<>
 <input className="query" placeholder="搜名称、知识点或关键词" value={q} onChange={e=>{Q(e.target.value);N(32)}}/>
 <div className="filters">{pick('全部分类',cat,v=>{C(v);V('')},rows.map(v=>v.category))}{pick('学段',stage,v=>{S(v);V('')},rows.flatMap(v=>v.stage.split(' ')))}{pick('类型',type,v=>{Y(v);V('')},rows.map(v=>v.type))}</div>
 {mode==='教学'&&<div className="filters">{pick('全部知识点',topic,V,rows.filter(v=>(!cat||v.category===cat)&&(!stage||v.stage.includes(stage))&&(!type||v.type===type)).map(v=>v.topic))}</div>}
 <div className="ops"><span>{filtered.length} 项</span><label>批量导入<input multiple hidden type="file" accept=".excalidrawlib" onChange={add}/></label><button onClick={capture}>保存选区</button><button disabled={!filtered.length} onClick={download}>导出筛选</button></div>
 {msg&&<div role="status">{msg}</div>}
 <div className="cards" key={mode+cat+stage+q+type+topic}>
 {filtered.slice(0,count).map(item=><div key={item.id} className="tile">
 <button className="item" title={item.name} onClick={()=>{try{if(typeof props.onInsertItem==='function')props.onInsertItem(item);else insert(api,item);save('recent',[item.id,...recent.filter(t=>t!==item.id)].slice(0,50),H);B('已插入 · '+item.name);if(innerWidth<720)props.onClose()}catch(e){B('插入失败 · '+e.message)}}}>
 <img loading="lazy" alt="" src={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(draw(item.elements))}/><strong>{item.name}</strong><small>{item.category}</small></button>
 <button className="star" aria-label={'收藏 '+item.name} aria-pressed={fav.includes(item.id)} onClick={()=>save('fav',fav.includes(item.id)?fav.filter(t=>t!==item.id):[item.id,...fav],F)}>{fav.includes(item.id)?'★':'☆'}</button>
 {mode==='我的'&&<button className="remove" onClick={()=>{if(confirm('从个人库移除“'+item.name+'”？'))persist(custom.filter(v=>v.id!==item.id))}}>移除</button>}
 </div>)}
 {!filtered.length&&<p>{mode==='我的'?'选中图形后点「保存选区」，或批量导入图形库。':mode==='收藏'?'点击素材右上角的星号收藏。':mode==='最近'?'使用过的素材将显示在这里。':'没有匹配的素材'}</p>}
 {filtered.length>count&&<button style={{gridColumn:'1/-1'}} onClick={()=>N(count+32)}>加载更多</button>}
 </div></>}
 </div>
}
