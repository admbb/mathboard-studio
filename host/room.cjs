const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'usr/share/nginx/html');
const files=new Set(fs.readdirSync(root,{recursive:true}).map(f=>f.replaceAll('\\','/')));
const types={html:'text/html',js:'text/javascript',css:'text/css',woff2:'font/woff2',png:'image/png',svg:'image/svg+xml',jpg:'image/jpeg',ico:'image/x-icon',webmanifest:'application/manifest+json',txt:'text/plain',xml:'application/xml',map:'application/json'};
const ip='192.168.100.82',lan=ip+':5443',local='http://127.0.0.1:5000';
const https=require('node:https'),crypto=require('node:crypto');
process.chdir(__dirname);
fs.mkdirSync('rooms',{recursive:true});
function allowed(req){
 const h=req.headers.host,addr=req.socket.remoteAddress;
 return (req.socket.encrypted?h===lan&&addr.startsWith('192.168.100.'):h==='127.0.0.1:5001'&&addr==='127.0.0.1')&&(!req.headers.origin||req.headers.origin===(req.socket.encrypted?'https://'+lan:local));
}
async function handle(req,res){
 const end=n=>res.writeHead(n).end();
 if(!allowed(req))return end(403);
 res.setHeader('Access-Control-Allow-Origin',req.socket.encrypted?'https://'+lan:local);
 res.setHeader('Access-Control-Allow-Headers','If-Match,Content-Type');
 res.setHeader('Access-Control-Allow-Methods','GET,PUT,OPTIONS');
 res.setHeader('Access-Control-Expose-Headers','ETag');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Cache-Control','no-store');
 if(req.method==='OPTIONS')return end(204);
 let f=req.url.split('?')[0].slice(1)||'index.html';
 if(f==='index.html'&&files.has('studio.html')&&files.has('assets/mb/entry.js'))f='studio.html';
 if(f.startsWith('api/ocr/'))return require('./math-build/studio/ocr-proxy.cjs')(req,res);
 if(f.startsWith('api/video/'))return require('./math-build/studio/video-proxy.cjs')(req,res);
 if(f.startsWith('api/orca/'))return require('./math-build/studio/orca-proxy.cjs')(req,res,ip+':5443');
 if(f.startsWith('api/sync/'))return require('./math-build/studio/sync-proxy.cjs')(req,res);
 if(f==='room-health')return res.end('ready');
 if(/^(scenes\/[\w-]{20}|files\/rooms\/[\w-]{20}\/[\w-]{1,100})$/.test(f)){
 const p='rooms/'+f.replaceAll('/','_');
 const tag=()=>fs.existsSync(p)?'"'+crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')+'"':'0';
 res.setHeader('Content-Type','application/octet-stream');
 if(req.method==='GET'){
 if(!fs.existsSync(p))return end(404);
 res.setHeader('ETag',tag());return res.end(fs.readFileSync(p))
 }
 if(req.method!=='PUT')return end(405);
 const chunks=[];let size=0;
 for await(const b of req){if((size+=b.length)>12*1024*1024)return end(413);chunks.push(b)}
 if(f.startsWith('scenes/')&&req.headers['if-match']!==tag())return end(412);
 if(f.startsWith('files/')&&fs.existsSync(p))return end(204);
 fs.writeFileSync(p+'.tmp',Buffer.concat(chunks));fs.renameSync(p+'.tmp',p);return end(204);
 }
 const type=types[path.extname(f).slice(1)];
 if(!files.has(f)||typeof type!=='string'||f.endsWith('.map'))return end(404);
 res.setHeader('Content-Type',type);
 fs.createReadStream(path.join(root,f)).on('error',()=>res.destroy()).pipe(res)
}
const handler=(req,res)=>handle(req,res).catch(()=>res.destroy());
const web=https.createServer({key:fs.readFileSync('lan.key'),cert:fs.readFileSync('lan.crt')},handler);
const loop=http.createServer(handler);
const opts={allowRequest:(req,cb)=>cb(null,allowed(req)),cors:{origin:[local,'https://'+lan]},maxHttpBufferSize:12000000};
const io=new (require('socket.io').Server)(web,opts);
io.attach(loop,opts);
io.on('connection',s=>{
 let room;
 s.on('join-room',async id=>{
 if(room||typeof id!=='string'||!/^[\w-]{20}$/.test(id))return;
 room=id;await s.join(id);
 const ids=[...io.sockets.adapter.rooms.get(id)];
 if(ids.length===1)s.emit('first-in-room');else s.to(id).emit('new-user',s.id);
 io.to(id).emit('room-user-change',ids);
 });
 for(const event of ['server-broadcast','server-volatile-broadcast']){
 s.on(event,(id,data,iv)=>{if(room&&id===room&&Buffer.isBuffer(data)&&Buffer.isBuffer(iv))(event==='server-broadcast'?s:s.volatile).to(id).emit('client-broadcast',data,iv)})
 }
 s.on('user-follow',async p=>{
 const id=p?.userToFollow?.socketId;
 if(!room||!io.sockets.adapter.rooms.get(room)?.has(id))return;
 const group='follow@'+id;
 if(p.action==='FOLLOW')await s.join(group);else await s.leave(group);
 io.to(id).emit('user-follow-room-change',[...io.sockets.adapter.rooms.get(group)||[]])
 });
 s.on('disconnecting',()=>{if(room)s.to(room).emit('room-user-change',[...io.sockets.adapter.rooms.get(room)||[]].filter(id=>id!==s.id))});
 s.emit('init-room')
});
web.listen(5443,ip);loop.listen(5001,'127.0.0.1');
