async function ensureService(endpoint,script,expected){
 for(let i=0;i<30;i++){
  try{
   const r=await fetch(endpoint,{signal:AbortSignal.timeout(1200)});
   if(!(await r.text()).includes(expected))throw Error('port occupied');
   return;
  }catch(e){
   if(!i && e.cause?.code==='ECONNREFUSED')spawn(process.execPath,[require('node:path').join(__dirname,script)],{detached:true,windowsHide:true,stdio:'ignore'}).unref();
   await new Promise(resolve=>setTimeout(resolve,200));
  }
 }
 throw Error('Cannot reach '+endpoint)
}
const {spawn}=require('node:child_process');
const url='http://127.0.0.1:5000/';
ensureService('http://127.0.0.1:5004/health','math-build/calc/launch.cjs','MathBoard SymPy').catch(()=>{});
ensureService('http://127.0.0.1:5003/health','ggb-host/host.cjs','GeoGebra bridge ready').catch(()=>{});
ensureService(process.env.A4_HEALTH_URL || 'http://127.0.0.1:5080/a4-health','math-build/a4/server.cjs','MathBoard A4').catch(()=>{});
ensureService('http://127.0.0.1:5005/health','math-build/orca/bridge.cjs','Orca Bridge').catch(()=>{});
ensureService('http://127.0.0.1:5006/health','math-build/services/sync-server/server.cjs','MathBoard Sync').catch(()=>{});
if (require('node:fs').existsSync(require('node:path').join(__dirname, 'ocr', 'model', 'pytorch_model.pth')) && require('node:fs').existsSync((process.platform === 'win32' ? require('node:path').join(__dirname, 'ocr', 'env', 'Scripts', 'python.exe') : (require('node:fs').existsSync(require('node:path').join(__dirname, 'ocr', 'env', 'bin', 'python3')) ? require('node:path').join(__dirname, 'ocr', 'env', 'bin', 'python3') : require('node:path').join(__dirname, 'ocr', 'env', 'bin', 'python'))))) ensureService('http://127.0.0.1:5002/health','launch-ocr.cjs','UniMERNet Base').catch(()=>{});
Promise.allSettled([ensureService(url,'server.cjs','<title>Excalidraw Whiteboard</title>'),ensureService('http://127.0.0.1:5001/room-health','room.cjs','ready')]).then(([main,room])=>{
 if(room.status==='rejected')require('node:fs').writeFileSync(__dirname+'/startup-error.txt',String(room.reason));
 if(main.status==='fulfilled')spawn(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer.exe' : 'xdg-open',[url],{stdio:'ignore'}).unref();
});


