const zlib=require('node:zlib')
const gzipCache=new Map()
const path=require('node:path'),fs=require('node:fs'),http=require('node:http'),https=require('node:https')
const ip='192.168.100.82'
const runtime=path.join(__dirname,'runtime')
const paths=new Map(fs.readdirSync(runtime,{recursive:true}).filter(f=>/\.(js|css|woff2)$/.test(f)).map(f=>['/runtime/'+f.replaceAll('\\','/'),path.join(runtime,f)]))
for(const f of ['frame.html','bridge.js'])paths.set('/'+f,path.join(__dirname,f))
if(process.env.GGB_BRIDGE)paths.set('/bridge.js',path.resolve(process.env.GGB_BRIDGE))
const testOrigin=process.env.GGB_TEST_ORIGIN&&/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(process.env.GGB_TEST_ORIGIN)?process.env.GGB_TEST_ORIGIN:''
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.woff2':'font/woff2'}
const serve=(req,res)=>{
 const lan=!!req.socket.encrypted
 const host=lan?ip+':5445':'127.0.0.1:'+req.socket.localPort
 const allowed=lan?['https://'+ip+':5443','http://'+ip+':5080']:['http://127.0.0.1:5000','http://'+ip+':5080',...(testOrigin?[testOrigin]:[])]
 if(req.headers.host!==host||(lan&&!req.socket.remoteAddress.startsWith('192.168.100.'))||(!lan&&req.socket.remoteAddress!=='127.0.0.1')||!['GET','HEAD'].includes(req.method))return res.writeHead(403).end()
 const key=req.url.split('?')[0]
 if(key==='/health'){
  const reqOrigin=req.headers.origin
  if(reqOrigin&&allowed.includes(reqOrigin)){
   res.setHeader('Access-Control-Allow-Origin',reqOrigin)
   res.setHeader('Vary','Origin')
  }
  res.setHeader('Cache-Control','no-store')
  return res.end('GeoGebra bridge ready')
 }
 const file=paths.get(key)
 if(!file)return res.writeHead(404).end()
 res.setHeader('Content-Security-Policy','frame-ancestors '+allowed.join(' '))
 res.setHeader('Referrer-Policy','no-referrer')
 try {
  const stat=fs.statSync(file), etag='W/"'+stat.size+'-'+Math.floor(stat.mtimeMs)+'"'
  res.setHeader('Cache-Control',key.startsWith('/runtime/')?(/\.cache\.js$/i.test(key)||key.endsWith('.woff2')?'public, max-age=31536000, immutable':'public, max-age=86400'):'no-cache')
  res.setHeader('ETag',etag)
  if(req.headers['if-none-match']===etag)return res.writeHead(304).end()
  res.setHeader('Content-Type',mime[path.extname(file)])
  const compress=/\.(js|css|html)$/i.test(key)
  if(compress)res.setHeader('Vary','Accept-Encoding')
  if(compress&&String(req.headers['accept-encoding']||'').includes('gzip')){
   const cacheKey=key+':'+stat.mtimeMs+':'+stat.size
   let entry=gzipCache.get(cacheKey)
   if(!entry){const raw=fs.readFileSync(file);entry={etag,raw,gz:zlib.gzipSync(raw,{level:6})};gzipCache.set(cacheKey,entry)}
   res.setHeader('Content-Encoding','gzip');res.setHeader('Content-Length',entry.gz.length)
   return res.end(req.method==='HEAD'?undefined:entry.gz)
  }
  res.setHeader('Content-Length',stat.size)
  if(req.method==='HEAD')return res.end()
  fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res)
 } catch { if(!res.headersSent)res.writeHead(500).end();else res.destroy() }
}
const createHttpServer=()=>http.createServer(serve)
module.exports={createHttpServer}
if(require.main===module){
 const port=Number(process.env.GGB_PORT||5003)
 createHttpServer().listen(port,'127.0.0.1')
 if(process.env.GGB_LAN_DISABLED!=='1'){
  const read=f=>fs.readFileSync(path.join(__dirname,'..',f))
  https.createServer({cert:read('lan.crt'),key:read('lan.key')},serve).on('error',console.error).listen(5445,ip)
 }
}
