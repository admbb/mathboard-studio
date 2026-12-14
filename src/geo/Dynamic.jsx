import React,{useEffect,useState,useRef} from 'react'
import {origin,selected,commit,download} from './board'
import {get,set} from 'idb-keyval'

export function Dynamic({board,edit,disabled}){
 const [item,I]=useState(null),[box,P]=useState(null),[run,R]=useState(null),[full,F]=useState(false),[msg,M]=useState(''),[ready,A]=useState(false),[broadcast,B]=useState(false)
 const frame=useRef(),pending=useRef(false),target=useRef(null),timer=useRef()
 const send=data=>frame.current?.contentWindow?.postMessage(data,origin)
 const off=()=>{clearTimeout(timer.current);pending.current=false;R(null);A(false);F(false);B(false);M('')}
 useEffect(()=>{
 let raf,prev=''
 function sync(){
 raf=0
 const e=run?board.getSceneElementsMapIncludingDeleted().get(run.id):selected(board)
 if(!e||e.isDeleted||disabled){P(null);I(null);prev='';if(run)off();return}
 const s=board.getAppState(),z=s.zoom.value,w=e.width*z,h=e.height*z,x=(e.x+s.scrollX)*z+s.offsetLeft,y=(e.y+s.scrollY)*z+s.offsetTop
 const k=[e.id,e.version,x,y,w,h,s.width,s.height].join()
 if(k===prev)return
 prev=k;I(e)
 if(x+w<s.offsetLeft||x>s.offsetLeft+s.width||y+h<s.offsetTop||y>s.offsetTop+s.height){P(null);return}
 P({x,y,w,h,left:s.offsetLeft,top:s.offsetTop,right:s.offsetLeft+s.width,bottom:s.offsetTop+s.height})
 }
 const schedule=()=>{if(!raf)raf=requestAnimationFrame(sync)}
 sync();const unsub=board.onChange(schedule);window.addEventListener('resize',schedule)
 return()=>{unsub?.();cancelAnimationFrame(raf);window.removeEventListener('resize',schedule)}
 },[board,disabled,run])
 const visible=!!box
 function activate(e,source,local=false){
 if(!e)return
 target.current=e;M('正在加载实验…');A(false);pending.current=false
 R({id:e.id,source:source||e.customData.geogebra.b64,local,key:Date.now(),mode:e.customData.geogebra.mode})
 }
 function save(exit){
 if(!ready||pending.current)return
 pending.current=exit?'exit':'sync';M('保存中…')
 send({action:'export',format:'png'})
 clearTimeout(timer.current);timer.current=setTimeout(()=>{pending.current=false;M('保存超时，请重试')},12000)
 }
 const auto=useRef(false);auto.current=broadcast
 useEffect(()=>{
 if(!run||!visible)return
 let live=true,timeout,debounce
 const fallback=()=>{if(run.local){M('无法加载，已保留预览');A(false)}else activate(target.current,run.source,true)}
 timeout=setTimeout(fallback,run.local?25000:11000)
 const receive=async e=>{
 if(e.origin!==origin||e.source!==frame.current?.contentWindow||!live)return
 const d=e.data||{}
 if(d.type==='boot')send({action:'init',mode:run.mode,source:run.source,local:run.local,compact:true,viewport:target.current.customData.geogebra.viewport})
 if(d.type==='failed'){clearTimeout(timeout);fallback()}
 if(d.type==='ready'){clearTimeout(timeout);A(true);M('')}
 if(d.type==='changed'&&auto.current){clearTimeout(debounce);debounce=setTimeout(()=>{if(!pending.current&&auto.current){pending.current='sync';send({action:'export',format:'png'})}},650)}
 if(d.type==='error'){pending.current=false;M(d.error||'实验加载失败')}
 if(d.type==='image'&&pending.current){
 clearTimeout(timer.current)
 const exit=pending.current==='exit'
 try{
 const n=await commit(board,target.current,run.mode,{...d,dynamic:true})
 target.current=n
 if(exit)off();else M('已同步')
 }catch(ex){M(ex.message)}
 finally{pending.current=false}
 }
 }
 window.addEventListener('message',receive)
 return()=>{live=false;clearTimeout(timeout);clearTimeout(debounce);clearTimeout(timer.current);window.removeEventListener('message',receive)}
 },[run,visible])
 if(!box||!item||disabled)return null
 const g=item.customData.geogebra
 const {x,y,w,h,left,top,right,bottom}=box
 const bx=full?0:Math.min(Math.max(left+6,x),Math.max(left,right-480)),by=full?4:Math.min(bottom-55,Math.max(top+4,y-50))
 const bounds=full?{left:0,top:56,width:innerWidth,height:innerHeight-56}:{left:x,top:y,width:w,height:h,transform:'rotate('+item.angle+'rad)',clipPath:'inset('+[top-y,x+w-right,y+h-bottom,left-x].map(v=>Math.max(v,0)+'px').join(' ')+')'}
 function lock(){board.updateScene({elements:board.getSceneElementsIncludingDeleted().map(e=>e.id===item.id?{...e,locked:!e.locked,version:e.version+1,updated:Date.now(),versionNonce:Math.floor(Math.random()*2e9)}:e),captureUpdate:'IMMEDIATELY'})}
 return <>
 {run&&<iframe title="画布内数学实验" key={run.key} ref={frame} src={origin+'/frame.html'} sandbox="allow-scripts allow-same-origin allow-downloads" style={{position:'fixed',border:0,visibility:ready?'visible':'hidden',zIndex:full?14:3,...bounds}}/>}
 <div className="geo-mini" style={{left:bx,top:by,zIndex:full?15:6,maxWidth:full?'100%':Math.min(480,right-left),flexWrap:'nowrap',overflowX:'auto',whiteSpace:'nowrap'}}>
 {!run?<><button onClick={()=>activate(item)}>实验</button><button onClick={edit}>编辑</button><button onClick={()=>board.setActiveTool({type:'freedraw'})}>书写</button>
 <button onClick={lock}>{item.locked?'解锁':'锁定'}</button><button onClick={()=>download(g.b64)}>下载 .ggb</button></>:<>
 <button disabled={!ready||item.locked} onClick={()=>save(true)}>保存并返回</button>
 <button onClick={off}>退出实验</button>
 <button onClick={()=>F(!full)}>{full?'还原':'全屏'}</button>
 <button onClick={async()=>activate(item,await get('gg-initial:'+g.initial)||g.initialData||g.b64,run.local)}>重置</button>
 <button disabled={!ready||item.locked} aria-pressed={broadcast} onClick={()=>{B(!broadcast);if(!broadcast)save(false)}}>{broadcast?'停止广播':'广播'}</button>
 {!ready&&<button onClick={()=>activate(item,run.source,true)}>本机重试</button>}
 </>}{msg&&<small>{msg}</small>}</div></>
}
