const fs=require('fs')
require('esbuild').buildSync({nodePaths:[__dirname+'/node_modules'],entryPoints:['entry.jsx'],bundle:true,jsx:'automatic',minify:true,format:'iife',loader:{'.woff2':'dataurl','.woff':'dataurl','.ttf':'dataurl'},outfile:'bundle.js',define:{'process.env.NODE_ENV':'"production"'}})
const base=fs.readFileSync('../pre-math.js','utf8')
const app=base.replace('e&&g(WPe,{excalidrawAPI:e})','e&&g(WPe,{excalidrawAPI:(window.__mlRestore=Cs,window.__mathBoard=e)})')
if(base===app)throw Error('no hook')
const css=fs.readFileSync('bundle.css','utf8')+' #excalimath *{box-sizing:border-box} #excalimath button{cursor:pointer} @media(max-width:650px){#excalimath{top:120px!important;right:8px!important}}'
const code=app+'\n;(()=>{const style=document.createElement("style");style.textContent='+JSON.stringify(css)+';document.head.append(style)})();\n'+fs.readFileSync('bundle.js','utf8')
const dir='../usr/share/nginx/html/'
fs.writeFileSync(dir+'assets/index-CAT-yvBO.js',code)
fs.writeFileSync(dir+'index.html',fs.readFileSync('../pre-math.html','utf8').replace('index-CAT-yvBO.js','index-CAT-yvBO.js?math='+Date.now()))

