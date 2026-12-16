const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
const { spawn } = require('node:child_process');
const EXPECTED_SIZE = 1300760949;
const EXPECTED_SHA256 = '16cd0891233cfee3c11215a7b87306f160f7e7f3f52091a6253751c149a8c180';
const URLS = ['https://www.modelscope.cn/models/wanderkid/unimernet_base/resolve/master/unimernet_base.pth', 'https://huggingface.co/wanderkid/unimernet_base/resolve/main/pytorch_model.pth?download=true'];
const ALLOWED_HOST_SUFFIXES = ['modelscope.cn', 'aliyuncs.com', 'huggingface.co', 'hf.co', 'cloudfront.net'];
function assertAllowedDownloadUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw Error('下载地址无效'); }
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || !host || net.isIP(host)) throw Error('下载地址不安全');
  if (!ALLOWED_HOST_SUFFIXES.some(s => host === s || host.endsWith('.' + s))) throw Error('下载源不在允许列表中：' + host);
  return u.href;
}
function createModelManager({ocrDir = process.env.OCR_DIR || path.resolve(__dirname, '..', '..', '..', 'ocr'), fetchImpl = globalThis.fetch, launchScript = path.resolve(__dirname, '..', '..', '..', 'launch-ocr.cjs'), checkServiceRunning = async () => { try { const r = await fetch('http://127.0.0.1:5002/health', {signal: AbortSignal.timeout(1200)}); return r.ok; } catch { return false; } }, expectedSha256 = EXPECTED_SHA256, expectedSize = EXPECTED_SIZE, spawnImpl = spawn, platform = process.platform, arch = process.arch} = {}) {
  const target = path.join(ocrDir, 'model', 'pytorch_model.pth'), tmp = target + '.tmp';
  let state = 'not_installed', message = '', downloaded = 0, speed = 0, controller, task;
  const fileSize = () => { try { return fs.statSync(target).size; } catch (e) { if (e.code === 'ENOENT') return 0; throw e; } };
  async function getStatus() {
    const size = fileSize(), installed = size === expectedSize;
    if (state !== 'downloading' && state !== 'verifying' && state !== 'error') state = installed ? 'installed' : 'not_installed';
    const active = state === 'downloading' || state === 'verifying';
    const bytes = active ? downloaded : installed ? size : downloaded;
    return {status: state, installed, sizeBytes: size, totalBytes: expectedSize, downloadedBytes: bytes, progress: installed && !active ? 100 : Math.min(100, Math.round(bytes / expectedSize * 1000) / 10), speedBps: active ? speed : 0, message, hasPythonEnv: fs.existsSync(resolveVenvPython()), serviceRunning: await checkServiceRunning(), env: await getEnvStatus()};
  }

  const envDir=path.join(ocrDir,'env'), requirementsFile=path.join(ocrDir,'requirements.lock');
  const isWin=platform==='win32', supportedVariants=platform==='darwin'?(arch==='arm64'?['mps','cpu']:['cpu']):['cuda','cpu'];
  function resolveVenvPython(){if(isWin)return path.join(envDir,'Scripts','python.exe');const py3=path.join(envDir,'bin','python3');return fs.existsSync(py3)?py3:path.join(envDir,'bin','python');}
  let es='not_installed', em='', stage='', progress=0, logTail='', variant=supportedVariants[0], child, job, cancelled=false, cancelling=false, size=null, scanning=false, generation=0, detected='unknown', detecting=false;
  function invalidate(){generation++;size=null;scanning=false;detected='unknown';detecting=false;}
  async function walk(dir){let n=0; try {for(const e of await fs.promises.readdir(dir,{withFileTypes:true})){const p=path.join(dir,e.name); if(e.isDirectory()) n+=await walk(p); else if(e.isFile()) {try{n+=(await fs.promises.stat(p)).size;}catch{}}}}catch{} return n;}
  function scan(){const g=generation; if(size===null&&!scanning){scanning=true;walk(envDir).then(n=>{if(g===generation){size=n;scanning=false;}});} if(detected==='unknown'&&!detecting){detecting=true;(async()=>{let d;try{if(isWin)d=path.join(envDir,'Lib','site-packages');else{const dirs=await fs.promises.readdir(path.join(envDir,'lib'),{withFileTypes:true});const py=dirs.find(x=>x.isDirectory()&&/^python3\./.test(x.name));if(!py)return 'unknown';d=path.join(envDir,'lib',py.name,'site-packages');}const e=(await fs.promises.readdir(d,{withFileTypes:true})).find(x=>x.isDirectory()&&/^torch-.*\.dist-info$/i.test(x.name));if(!e)return 'unknown';let v=e.name;for(const f of ['METADATA','direct_url.json'])try{v+=await fs.promises.readFile(path.join(d,e.name,f),'utf8');}catch{}return platform==='darwin'?(arch==='arm64'?'mps':'cpu'):/\+cu/i.test(v)?'cuda':'cpu';}catch{return 'unknown';}})().then(v=>{if(g===generation){detected=v;detecting=false;}});}}
  async function getEnvStatus(){const installed=fs.existsSync(resolveVenvPython());if(installed&&!['installing','verifying','error'].includes(es)){es='installed';progress=100;}else if(!installed&&es==='installed'){es='not_installed';progress=0;invalidate();}if(installed&&es==='installed')scan();return {status:es,installed,variant:installed?detected:null,sizeBytes:installed?size:null,progress,stage,message:em,logTail,targetVariant:variant,platform,arch,supportedVariants};}
  function findBasePython(){let candidates, fallback;
    if(platform==='darwin'){candidates=[process.env.OCR_PYTHON,'/opt/homebrew/bin/python3.11','/opt/homebrew/bin/python3.12','/opt/homebrew/bin/python3','/Library/Frameworks/Python.framework/Versions/3.11/bin/python3','/usr/local/bin/python3.11','/usr/local/bin/python3'];fallback='python3';}
    else if(isWin){candidates=[process.env.OCR_PYTHON,'C:\\ProgramData\\anaconda3\\envs\\manim\\python.exe',path.join(process.env.LOCALAPPDATA||'','Programs','Python','Python311','python.exe')];fallback='python';}
    else{candidates=[process.env.OCR_PYTHON,'/usr/bin/python3.11','/usr/bin/python3'];fallback='python3';}return candidates.find(p=>p&&fs.existsSync(p))||fallback;}
  function run(cmd,args,end){if(cancelled)return Promise.reject(Error('cancelled'));return new Promise((resolve,reject)=>{let c;try{c=spawnImpl(cmd,args,{windowsHide:true,shell:false});child=c;}catch(e){reject(e);return;}const update=x=>{const a=String(x).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);if(a.length)logTail=a.at(-1).slice(-160);progress=Math.min(end-1,progress+0.2);};c.stdout?.on('data',update);c.stderr?.on('data',update);c.once('error',reject);c.once('close',code=>{if(child===c)child=null;if(cancelled)reject(Error('cancelled'));else if(code!==0)reject(Error(logTail||'进程退出码 '+code));else{progress=end;resolve();}});});}
  async function install(){try{stage='正在创建 Python 虚拟环境…';progress=10;await run(findBasePython(),['-m','venv',envDir],25);stage='正在安装基础依赖…';await run(resolveVenvPython(),['-m','pip','install','--upgrade','pip'],30);let req;try{req=(await fs.promises.readFile(requirementsFile,'utf8')).split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')&&!/^torch\s*==/i.test(x));}catch(e){if(e.code!=='ENOENT')throw e;req=['numpy==1.26.4','opencv-python-headless==4.10.0.84','pillow','transformers==4.42.4','tokenizers==0.19.1','safetensors','sentencepiece','ftfy','PyYAML','sympy'];}if(req.length)await run(resolveVenvPython(),['-m','pip','install',...req],45);else progress=45;if(platform==='darwin'){stage=variant==='mps'?'正在下载并安装 PyTorch (Apple Silicon MPS)…':'正在下载并安装 PyTorch (macOS CPU)…';await run(resolveVenvPython(),['-m','pip','install','torch==2.7.1'],92);}else{stage=variant==='cuda'?'正在下载并安装 PyTorch (CUDA 12.8)…':'正在下载并安装 PyTorch (CPU)…';await run(resolveVenvPython(),['-m','pip','install',variant==='cuda'?'torch==2.7.1+cu128':'torch==2.7.1','--index-url',variant==='cuda'?'https://download.pytorch.org/whl/cu128':'https://download.pytorch.org/whl/cpu'],92);}es='verifying';stage='正在校验环境…';progress=95;await run(resolveVenvPython(),['-c',platform==='darwin'?'import torch, transformers, cv2; print(torch.__version__, getattr(torch.backends, "mps", None) and torch.backends.mps.is_available())':'import torch, transformers, cv2; print(torch.__version__, torch.cuda.is_available())'],100);if(cancelled)return;invalidate();es='installed';progress=100;stage='';em='本地 OCR 运行环境安装完成';scan();}catch(e){if(!cancelled){es='error';stage='';em='运行环境安装失败：'+String(e.message).slice(0,160);}}}
  async function startEnvInstall(v=supportedVariants[0]){if(!supportedVariants.includes(v))throw Object.assign(Error('当前系统不支持该运行环境类型：'+v),{status:400});if(cancelling||['installing','verifying'].includes(es)||(es!=='error'&&fs.existsSync(resolveVenvPython())))return getEnvStatus();cancelled=false;variant=v;es='installing';em='';logTail='';job=install();return getEnvStatus();}
  async function cancelEnvInstall(){if(cancelling){await job;return getEnvStatus();}if(!['installing','verifying'].includes(es))return getEnvStatus();cancelling=true;cancelled=true;const c=child;if(c){if(isWin&&c.pid)try{const k=spawnImpl('taskkill',['/pid',String(c.pid),'/T','/F'],{windowsHide:true});k.on('error',()=>{});}catch{}try{isWin?c.kill():c.kill('SIGTERM');}catch{}}try{await job;await fs.promises.rm(envDir,{recursive:true,force:true});invalidate();es='not_installed';progress=0;stage='';em='已取消运行环境安装';}finally{cancelling=false;}return getEnvStatus();}
  async function deleteEnv(){if(cancelling||['installing','verifying'].includes(es))throw Object.assign(Error('正在安装运行环境，请先取消安装'),{status:409});if(await checkServiceRunning())throw Object.assign(Error('本地 OCR 服务正在运行，请先关闭本地 OCR 进程后再卸载环境'),{status:409});if(cancelling||['installing','verifying'].includes(es))throw Object.assign(Error('正在安装运行环境，请先取消安装'),{status:409});await fs.promises.rm(envDir,{recursive:true,force:true});invalidate();es='not_installed';progress=0;stage='';em='已卸载本地 OCR 运行环境';return getEnvStatus();}
  async function fetchRedirect(url, signal) {
    for (let i = 0; i <= 5; i++) {
      url = assertAllowedDownloadUrl(url);
      const r = await fetchImpl(url, {signal, redirect: 'manual'});
      if (r.status >= 300 && r.status < 400) { const location = r.headers.get('location'); if (!location || i === 5) throw Error('下载重定向过多或无效'); url = new URL(location, url).href; continue; }
      if (!r.ok || !r.body) throw Error('下载服务器响应异常（' + r.status + '）');
      return r;
    }
  }
  async function download(signal) {
    try {
      await fs.promises.mkdir(path.dirname(target), {recursive:true});
      let last;
      for (const url of URLS) {
        try {
          if (signal.aborted) throw Object.assign(Error('cancelled'), {name:'AbortError'});
          downloaded = 0; speed = 0;
          const response = await fetchRedirect(url, signal), hash = crypto.createHash('sha256'), start = Date.now();
          const handle = await fs.promises.open(tmp, 'w');
          try { for await (const chunk of response.body) { if (signal.aborted) throw Object.assign(Error('cancelled'), {name:'AbortError'}); const data = Buffer.from(chunk); await handle.writeFile(data); hash.update(data); downloaded += data.length; speed = Math.round(downloaded * 1000 / Math.max(1, Date.now() - start)); } } finally { await handle.close(); }
          if (signal.aborted) throw Object.assign(Error('cancelled'), {name:'AbortError'});
          state = 'verifying';
          if (downloaded !== expectedSize || hash.digest('hex') !== expectedSha256) throw Error('模型文件大小或 SHA-256 校验不通过');
          if (signal.aborted) throw Object.assign(Error('cancelled'), {name:'AbortError'});
          await fs.promises.rename(tmp, target); state = 'installed'; message = '本地 OCR 模型已下载并校验完成'; return;
        } catch (e) { if (signal.aborted) throw e; last = e; await fs.promises.rm(tmp, {force:true}); state = 'downloading'; }
      }
      throw last || Error('没有可用的下载地址');
    } catch (e) {
      await fs.promises.rm(tmp, {force:true}).catch(() => {});
      if (!signal.aborted) { state = 'error'; message = '本地 OCR 模型下载失败：' + e.message; }
    }
  }
  async function startDownload() {
    if (state === 'downloading' || state === 'verifying') return getStatus();
    if (fileSize() === expectedSize) return getStatus();
    state = 'downloading'; message = '正在下载本地 OCR 模型'; downloaded = 0; controller = new AbortController(); task = download(controller.signal); return getStatus();
  }
  async function cancelDownload() {
    if (controller && (state === 'downloading' || state === 'verifying')) { controller.abort(); await task; }
    await fs.promises.rm(tmp, {force:true}); downloaded = 0; speed = 0; state = fileSize() === expectedSize ? 'installed' : 'not_installed'; message = '已取消下载'; return getStatus();
  }
  async function deleteModel() {
    if (state === 'downloading' || state === 'verifying') throw Object.assign(new Error('正在下载中，请先取消下载'), {status:409});
    await fs.promises.rm(target, {force:true}); state = 'not_installed'; downloaded = 0; message = '已删除本地 OCR 模型'; return getStatus();
  }
  async function startService() {
    const s = await getStatus();
    if (!s.installed) throw Object.assign(new Error('请先下载本地 OCR 模型'), {status:400});
    if (!s.hasPythonEnv) throw Object.assign(new Error('未检测到本地 Python OCR 运行环境，请使用在线 OCR'), {status:400});
    if (!s.serviceRunning) spawn(process.execPath, [launchScript], {detached:true, windowsHide:true, stdio:'ignore'}).unref();
    message = '正在启动本地 OCR 服务…'; return getStatus();
  }
  return {getStatus, startDownload, cancelDownload, deleteModel, startService, getEnvStatus, startEnvInstall, cancelEnvInstall, deleteEnv};
}
module.exports = {...createModelManager(), createModelManager, EXPECTED_SIZE, EXPECTED_SHA256};
