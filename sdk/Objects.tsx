import React,{useState,useEffect,useRef,useLayoutEffect} from "react"
import {createPortal} from "react-dom"
import {getStroke} from "perfect-freehand"
import {PlusCircle} from "lucide-react"
import {get,set,update} from "idb-keyval"
import {plugins,geometry,validate,write,dataOf,Resource,ObjectData,Mode,Instance,VW,VH} from "./core"
import {modify,tx,uid} from "../notebook/model"
import "./plugins"
import "./objects.css"

function Annotation({data,save,erase}){
 const path=useRef(null),gesture=useRef(null)
 function move(e){
  const g=gesture.current;if(!g||g.id!==e.pointerId)return
  const r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)*VW/r.width,y=(e.clientY-r.top)*VH/r.height
  if(erase){
   for(const p of e.currentTarget.querySelectorAll("path[data-index]"))if(p.isPointInFill(new DOMPoint(x,y))||p.isPointInStroke(new DOMPoint(x,y))){g.removed.add(+p.dataset.index);p.style.visibility="hidden"}
   return
  }
  if(g.points.length>=2000)return
  g.points.push([x,y,e.pressure||.5])
  g.d="M"+getStroke(g.points,{size:6,simulatePressure:e.pointerType!=="pen"}).map(([a,b])=>a.toFixed(1)+","+b.toFixed(1)).join("L")+"Z"
  path.current.setAttribute("d",g.d)
 }
 function end(e){
  const g=gesture.current;if(!g||g.id!==e.pointerId)return
  gesture.current=null;path.current.removeAttribute("d")
  for(const p of e.currentTarget.querySelectorAll("path"))p.style.visibility=""
  if(e.type==="pointercancel")return
  if(erase&&g.removed.size)save(data.ink.filter((_,i)=>!g.removed.has(i)))
  else if(g.d&&data.ink.length<2000&&g.d.length<=80000)save([...data.ink,g.d])
 }
 return <svg className="mo-ink" viewBox="0 0 960 540" preserveAspectRatio="none" fill="#c92a47" onPointerDown={e=>{if(gesture.current||e.button)return;e.currentTarget.setPointerCapture(e.pointerId);gesture.current={id:e.pointerId,points:[],removed:new Set()};move(e)}} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
 {data.ink.map((d,i)=><path key={i} data-index={i} d={d} stroke="transparent" strokeWidth={18}/>)}<path ref={path}/></svg>
}
function Runtime({id,data,mode,save,erase,retry}){
 const ref=useRef<HTMLDivElement>(null),inst=useRef<Instance>(),latest=useRef(save)
 latest.current=save
 const [status,S]=useState("正在加载…")
 useEffect(()=>{
 let alive=true,blob="",timer=setTimeout(()=>S("加载超时，可重试或外部打开"),15000)
 const finish=(msg="")=>{if(alive){clearTimeout(timer);S(msg)}}
 const root=ref.current!
 const observer=new ResizeObserver(()=>inst.current?.resize?.(root.clientWidth,root.clientHeight))
 async function load(){
 let source:string
 if(data.asset){
 const file=await get("mo:file:"+data.asset)
 if(!alive)return
 if(!(file instanceof Blob))throw Error("当前设备缺少原文件")
 source=blob=URL.createObjectURL(file)
 }else source=validate(data.url)
 inst.current=plugins.get(data.type)!.mount({root,source,id,data,save:state=>{if(alive)latest.current({state})},ready:()=>finish(),error:finish})
 observer.observe(root);inst.current.setMode?.(mode)
 }
 load().catch(e=>finish(e.message))
 return ()=>{alive=false;clearTimeout(timer);observer.disconnect();try{inst.current?.dispose()}finally{if(blob)URL.revokeObjectURL(blob)}}
 },[])
 useEffect(()=>inst.current?.setMode?.(mode),[mode])
 return <><div className="mo-host" ref={ref} style={{pointerEvents:mode==="write"?"none":"auto"}}/>
 {mode==="write"?<Annotation data={data} save={ink=>save({ink})} erase={erase}/>:<svg className="mo-ink" style={{pointerEvents:"none"}} viewBox="0 0 960 540" preserveAspectRatio="none">{data.ink.map((d,i)=><path key={i} d={d} fill="#c92a47"/>)}</svg>}
 {status&&<div className="mo-alert">{status} <button onClick={retry}>重试</button></div>}</>
}
const empty:Resource={url:"",title:"",type:"web"}
const key="mo:resources:v1"
export default function Objects({api,surface,select,pages,transfer}:any){
 const paper=!!surface
 const [item,pick]=useState<any>(),[mode,M]=useState<Mode>("object"),[dialog,D]=useState(false),[draft,F]=useState<Resource>(empty),[error,E]=useState(""),[more,B]=useState(false),[full,H]=useState(false),[erase,A]=useState(false),[version,V]=useState(0),[list,L]=useState<Resource[]>([]),[query,Q]=useState(""),[editing,J]=useState(false)
 const box=useRef<HTMLDivElement>(null),bar=useRef<HTMLDivElement>(null)
 const d=dataOf(item)
 function reset(){M("object");H(false);B(false);A(false)}
 useLayoutEffect(()=>{
 const check=()=>{
 const a=api.getAppState(),ids=Object.keys(a.selectedElementIds).filter(k=>a.selectedElementIds[k])
 const e=ids.length===1&&!a.viewModeEnabled?api.getSceneElements().find(e=>e.id===ids[0]&&e.customData?.mathObject):null
 pick(prev=>prev?.id===e?.id&&prev?.version===e?.version?prev:e)
 }
 check();return api.onChange?.(check)
 },[api])
 useLayoutEffect(()=>{reset()},[item?.id])
 useEffect(()=>{
 if(!dialog)return
 get(key).then(v=>L(v||[])).catch(()=>E("资源库读取失败"))
 },[dialog])
 useLayoutEffect(()=>{
 if(!item||!d)return
 let frame
 function place(){
 if(!box.current||!bar.current)return
 const {x,y,k,clip}=geometry(api,surface?.current),r=box.current.style,t=bar.current.style
 const left=x+item.x*k,top=y+item.y*k,w=item.width*k,h=item.height*k
 const l=Math.max(0,clip.left),a=Math.max(0,clip.top),b=Math.min(innerHeight,clip.bottom),right=Math.min(innerWidth,clip.right)
 if(!full){
 Object.assign(r,{left:left+"px",top:top+"px",width:w+"px",height:h+"px",clipPath:"inset("+[a-top,left+w-right,top+h-b,l-left].map(v=>Math.max(0,v)+"px").join(" ")+")"})
 if(top+h<a||top>b||left+w<l||left>right){if(mode!=="object")reset();t.visibility="hidden"}else t.visibility=""
 }else Object.assign(r,{left:"0",top:"62px",width:"100vw",height:"calc(100dvh - 62px)",clipPath:"none"})
 const bw=bar.current.offsetWidth,bh=bar.current.offsetHeight
 t.left=Math.max(5,Math.min(innerWidth-bw-5,(full?innerWidth/2:left+w/2)-bw/2))+"px"
 t.top=(full?5:Math.max(6,Math.min(innerHeight-bh-6,top>bh+8?top-bh-6:top+h+6)))+"px"
 if(mode!=="object"||!paper)frame=requestAnimationFrame(place)
 }
 place();window.addEventListener("scroll",placeOnce,true)
 function placeOnce(){cancelAnimationFrame(frame);place()}
 return ()=>{cancelAnimationFrame(frame);window.removeEventListener("scroll",placeOnce,true)}
 },[api,item,mode,more,full])
 function patch(fields){
 const e=api.getSceneElements().find(e=>e.id===item.id)
 if(e)tx(api,new Map([[e.id,modify(e,fields)]]),[],[e])
 }
 function save(fields){
 const e=api.getSceneElements().find(e=>e.id===item.id)
 if(!e||e.locked)return
 const next={...dataOf(e),...fields}
 if(fields.ink)write(api,next,{},e)
 else patch({customData:{...e.customData,mathObject:next}})
 }
 function open(edit=false){reset();E("");J(edit);Q("");F(edit?{url:d.url,type:d.type,title:d.title,bridge:d.bridge,asset:d.asset}:empty);D(true)}
 function resource(raw){
 const url=raw.asset?"":validate(raw.url.trim())
 return {type:raw.type,url,title:raw.title.trim().slice(0,96)||new URL(url).hostname,bridge:!!raw.bridge,asset:raw.asset}
 }
 async function insert(raw,collect=false){
 try{
 const r=resource(raw)
 if(collect){
 await update(key,(v=[])=>[r,...v.filter(x=>(x.url||x.asset)!==(r.url||r.asset))]);L(await get(key));E("");return
 }
 const {cx,cy}=geometry(api,surface?.current),width=paper?620:560,height=width*9/16
 if(paper)select("rect");else api.setActiveTool({type:"selection"})
 write(api,{...r,schemaVersion:1,pluginVersion:plugins.get(r.type).version,ink:editing?d.ink:[]},{width,height,x:cx-width/2,y:cy-height/2},editing?item:null)
 D(false)
 }catch(e){E(e.message)}
 }
 function run(m:Mode){M(m);B(false);A(false)}
 const reload=()=>V(v=>v+1)
 const active=mode!=="object"
 const available=!item?.angle&&!item?.scale?.includes(-1)
 return <><button className="mo-add" aria-label="插入交互对象" title="插入交互对象" onClick={()=>open()}><PlusCircle size={19}/><span>插入</span></button>
 {createPortal(<>
 {d&&!dialog&&<>
 <div ref={box} className={"mo-box"+(full?" mo-full":"")} hidden={!active}>
 {active&&<Runtime key={item.id+":"+version} id={item.id} mode={mode} data={d} erase={erase} save={save} retry={reload}/>}
 </div>
 <div className="mo-bar" ref={bar}>
 <button aria-pressed={!active} onClick={reset}>对象</button>
 {available?<><button aria-pressed={mode==="interactive"} onClick={()=>run("interactive")}>交互</button>
 {!item.locked&&<button aria-pressed={mode==="write"} onClick={()=>run("write")}>书写</button>}</>:<button onClick={()=>patch({angle:0,scale:[1,1]})}>恢复正向</button>}
 {mode==="write"&&<button aria-pressed={erase} onClick={()=>A(!erase)}>擦除</button>}
 {active&&<button onClick={()=>{H(!full);B(false)}}>{full?"退出":"全屏"}</button>}
 <button onClick={()=>B(!more)} aria-expanded={more}>更多</button>
 {more&&<div className="mo-more">
 <b>{d.title}</b>
 {active&&<button onClick={()=>{reload();B(false)}}>重新加载</button>}
 {d.url&&<button onClick={()=>{try{window.open(validate(d.url),"_blank","noopener,noreferrer")}catch(e){alert(e.message)}}}>外部打开</button>}
 <button onClick={()=>{reset();patch({locked:!item.locked})}}>{item.locked?"解锁":"锁定"}</button>
 {!item.locked&&<>
 <button onClick={()=>open(true)}>编辑资源</button>
 {[1.15,1/1.15].map(k=><button key={k} onClick={()=>patch({width:item.width*k,height:item.height*k})}>{k>1?"放大":"缩小"}</button>)}
 <button onClick={()=>{reset();write(api,d,{width:item.width,height:item.height,x:item.x+20,y:item.y+20})}}>复制对象</button>
 {pages?.length>1&&<select aria-label="移至页面" value="" onChange={e=>transfer(item,e.target.value)}><option disabled value="">移至页面</option>{pages.map((p,i)=><option key={p.id} value={p.id}>第 {i+1} 页</option>)}</select>}
 <button onClick={()=>tx(api,new Map([[item.id,modify(item,{isDeleted:true})]]),[],[])}>删除对象</button>
 </>}
 {active&&<small>若网站拒绝嵌入，请使用外部打开。导出显示资源卡片及批注。</small>}
 </div>}
 </div></>}
 {dialog&&<div className="mo-screen" onKeyDown={e=>{e.stopPropagation();if(e.key==="Escape")D(false)}}>
 <section className="mo-dialog" role="dialog" aria-label="交互对象">
 <div><strong>{editing?"编辑交互对象":"插入交互对象"}</strong><button onClick={()=>D(false)}>关闭</button></div>
 <input aria-label="资源链接" autoFocus placeholder="粘贴网页、实验或课件链接" value={draft.url} onChange={e=>F({...draft,url:e.target.value,asset:undefined})}/>
 <div><select aria-label="资源类型" value={draft.type} onChange={e=>F({...draft,type:e.target.value,bridge:false})}>{[...plugins.values()].map(p=><option key={p.type} value={p.type}>{p.label}</option>)}</select>
 <input aria-label="资源标题" placeholder="标题（可选）" value={draft.title} onChange={e=>F({...draft,title:e.target.value})}/></div>
 {plugins.get(draft.type)?.capabilities.includes("bridge")&&<label><input type="checkbox" checked={!!draft.bridge} onChange={e=>F({...draft,bridge:e.target.checked})}/> 连接 MathObject Bridge（仅限已接入的页面）</label>}
 <small>选中后点击交互才会联网。网站可能限制嵌入，链接会随文档保存与共享。</small>
 {error&&<p role="alert">{error}</p>}
 <div><button onClick={()=>insert(draft,true)}>收藏到资源中心</button><button className="mo-ok" onClick={()=>insert(draft)}>{editing?"更新对象":"插入当前页"}</button></div>
 <div><strong>本机资源中心</strong><input aria-label="搜索资源" placeholder="搜索名称或网址" value={query} onChange={e=>Q(e.target.value)}/></div>
 {!list.length&&<small>还没有收藏的资源</small>}
 {list.filter(x=>(x.title+x.url).toLowerCase().includes(query.toLowerCase())).map(x=><div key={x.url||x.asset}><button onClick={()=>F(x)}>{x.title}</button><button onClick={async()=>{const next=list.filter(y=>y!==x);await set(key,next);L(next)}}>取消收藏</button></div>)}
 </section></div>}
 </>,document.body)}</>
}
