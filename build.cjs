const fs=require('fs')
const dir=process.argv.includes('--deploy')?'../usr/share/nginx/html/':'studio/preview/'
const stamp=Date.now()
require('esbuild').buildSync({nodePaths:[__dirname+'/node_modules'],entryPoints:['entry.jsx'],bundle:true,jsx:'automatic',minify:true,format:'esm',splitting:true,loader:{'.woff2':'file','.woff':'empty','.ttf':'empty'},outdir:dir+'assets/mb',define:{'process.env.NODE_ENV':'"production"'}})
const base=fs.readFileSync('../pre-math.js','utf8')
const app=base.replace('e&&g(WPe,{excalidrawAPI:e})','e&&g(WPe,{excalidrawAPI:(window.__mlRestore=Cs,window.__mathBoard=e)})')
if(base===app)throw Error('no hook')
const code=app+'\n;import("./mb/entry.js?v='+stamp+'").catch(e=>{console.error(e);const el=document.createElement("button");el.style="position:fixed;bottom:60px;left:16px;z-index:99";el.textContent="数学工具加载失败，点击重试";el.onclick=()=>location.reload();document.body.append(el)})'
fs.writeFileSync(dir+'assets/index-CAT-yvBO.js',code)
fs.writeFileSync(dir+'index.html',fs.readFileSync('../pre-math.html','utf8').replace('index-CAT-yvBO.js','index-CAT-yvBO.js?math='+stamp).replace('</head>','<link rel="stylesheet" href="/assets/mb/entry.css?v='+stamp+'"></head>'))
