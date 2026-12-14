const raw = String.raw
// Keep commands, groups, script arguments and delimiters distinct. Unknown syntax stays verbatim.
function parse(s){
 const ts=s.match(/\\[A-Za-z]+|\\[\s\S]|\d+(?:\.\d+)?|[a-zA-Z]+|\s+|./gu)||[]
 let i=0
 function seq(end){
  const list=[]
  function skip(){while(/^\s+$/.test(ts[i]))i++}
  while(i<ts.length){
   const token=ts[i++]
   if(token===end)return list
   if(token==='}'||token===')'||token===']')throw Error()
   if(['{','(','['].includes(token)){
    const close={'{':'}','(':')','[':']'}[token]
    list.push({token,close,body:seq(close)})
   }else if(['\\frac','\\tfrac','\\dfrac'].includes(token)){
    const args=[]
    for(let n=0;n<2;n++){
     skip();if(ts[i++]!=='{')throw Error()
     args.push(seq('}'))
    }
    list.push({token,args})
   }else if(['\\text','\\mathrm','\\operatorname','\\begin','\\end','\\textrm','\\mbox','\\textbf'].includes(token)){
    const start=i-1;skip();if(ts[i++]!=='{')throw Error()
    seq('}');list.push({token:ts.slice(start,i).join(''),opaque:true})
   }else list.push({token})
  }
  if(end)throw Error()
  return list
 }
 return seq()
}
const hasFrac=nodes=>nodes.some(n=>n.args||n.body&&hasFrac(n.body))
const compact=xs=>xs.filter(x=>!/^\s+$/.test(x.token))
const int=xs=>xs.length===1&&/^\d+$/.test(xs[0].token)?Number(xs[0].token):NaN
const funcs=/^(sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|log|ln|exp|lim|max|min)$/
function render(nodes,units){
 let str=''
 for(let i=0;i<nodes.length;i++){
  const n=nodes[i],t=n.token,pre=compact(nodes.slice(0,i)),p=pre.at(-1)?.token,q=pre.at(-2)?.token,next=compact(nodes.slice(i+1))[0]?.token
  if(n.args){
   let [a,b]=n.args
   const trim=x=>{let l=0,r=x.length;while(l<r&&/^\s+$/.test(x[l].token))l++;while(r>l&&/^\s+$/.test(x[r-1].token))r--;return x.slice(l,r)};a=trim(a);b=trim(b);const u=compact(a),v=compact(b),num=int(u),den=int(v)
   const mixed=/^[1-9]\d*$/.test(p)&&(!q||['=','+','-','(','<','>'].includes(q))&&0<num&&num<den
   if(mixed)str=str.trimEnd()+raw`\mkern 2mu`
   // Move only a single negative atom, never a sum, power, implicit product or a scripted fraction.
   if(u.length===2&&u[0].token==='-'&&(/^([a-zA-Z]|\d+(\.\d+)?)$/.test(u[1].token)||u[1].token==='(')&&(!p||['=','<','>','&'].includes(p))&&!['^','_','!'].includes(next)){
    str+='-';a=u.slice(1)
   }
   const arg=x=>(hasFrac(x)?'\\;':'')+render(x,units)+(hasFrac(x)?'\\;':'')
   str+='\\dfrac{'+arg(a)+'}{'+arg(b)+'}'
  }else if(n.body){
   const stretch=t!=='{'&&hasFrac(n.body)&&!/^\\(left|big|Big|bigg|Bigg)[lr]?$/.test(p)&&!compact(n.body).at(-1)?.token.match(/^\\(right|bigr|Bigr|biggr|Biggr)$/)
   str+=(stretch?'\\left':'')+t+(stretch?'\\,':'')+render(n.body,units)+(stretch?'\\,\\right':'')+n.close
  }else if(funcs.test(t)&&['(','[','{'].includes(next)&&!['\\left','^','_'].includes(p))str+='\\'+t
  else if(units&&/^(mm|cm|km|kg|mg|ml|mL|kHz|Hz|MPa|kPa|kW|kWh|ms|mol|min|m|s|g|h|L|N|J|V|W)$/.test(t)&&/^\d+(\.\d+)?$/.test(p)&&!['^','_'].includes(q)&&(!next||['^','+','-','=','/','\\cdot',','].includes(next))&&(t.length>1||/\s$/.test(str)))str=str.trimEnd()+'\\,\\text{'+t+'}'
  else if(/^\\(?:text|mathrm)\{[A-Za-z]+\}$/.test(t)&&/^\d+(\.\d+)?$/.test(p)&&!['^','_'].includes(q))str=str.trimEnd()+'\\,'+t
  else str+=t
 }
 return str
}
function normalize(rawText,units=true){
 const text=rawText.trim()
 if(!text)return ''
 try{
  let s=text,env=s.match(/^\\begin\{(aligned|gathered|align\*?)\}([\s\S]*)\\end\{\1\}$/)
  if(env)s=env[2]
  if(/\\(?:begin|end)\{/.test(s))return text
  const rows=[[]]
  for(const n of parse(s)){
   if(n.token==='\\\\'||n.token.includes('\n')){if(compact(rows.at(-1)).length)rows.push([])}
   else rows.at(-1).push(n)
  }
  const lines=rows.filter(r=>compact(r).length)
  const align=lines.length>1||env
  const out=lines.map(r=>{
   if(align&&!r.some(n=>n.token==='&')){
    let k=r.findIndex(n=>n.token==='=')
    if(k>=0){while(k>0&&/^\s+$/.test(r[k-1].token)){r.splice(k-1,1);k--}r.splice(k,0,{token:'&'})}
   }
   return render(r,units).trim()
  })
  return align?'\\begin{aligned}\n'+out.join(' \\\\\n')+'\n\\end{aligned}':out.join('')
 }catch{return text}
}
module.exports={normalize}
