const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'usr/share/nginx/html');
const files=new Set(fs.readdirSync(root,{recursive:true}).map(f=>f.replaceAll('\\','/')));
const types={html:'text/html',js:'text/javascript',css:'text/css',woff2:'font/woff2',png:'image/png',svg:'image/svg+xml',jpg:'image/jpeg',ico:'image/x-icon',webmanifest:'application/manifest+json',txt:'text/plain',xml:'application/xml',map:'application/json'};
http.createServer((req,res)=>{
 let f=req.url.split('?')[0].slice(1)||'index.html';
 if(f==='index.html'&&files.has('studio.html')&&files.has('assets/mb/entry.js'))f='studio.html';
 if(f.startsWith('api/ocr/'))return require('./math-build/studio/ocr-proxy.cjs')(req,res).catch(()=>res.destroy());
 if(f.startsWith('api/video/'))return require('./math-build/studio/video-proxy.cjs')(req,res).catch(()=>res.destroy());
 if(f.startsWith('api/orca/'))return require('./math-build/studio/orca-proxy.cjs')(req,res).catch(()=>res.destroy());
 if(f.startsWith('api/sync/'))return require('./math-build/studio/sync-proxy.cjs')(req,res).catch(()=>res.destroy());
 const type=types[path.extname(f).slice(1)];
 if(req.headers.host!=='127.0.0.1:5000'||!files.has(f)||typeof type!=='string')return res.writeHead(404).end();
 res.setHeader('Content-Type',type);
 res.setHeader('X-Content-Type-Options','nosniff');
 fs.createReadStream(path.join(root,f)).on('error',()=>res.destroy()).pipe(res);
}).listen(5000,'127.0.0.1');
