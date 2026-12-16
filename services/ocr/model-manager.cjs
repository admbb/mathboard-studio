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
function createModelManager({ocrDir = process.env.OCR_DIR || path.resolve(__dirname, '..', '..', '..', 'ocr'), fetchImpl = globalThis.fetch, launchScript = path.resolve(__dirname, '..', '..', '..', 'launch-ocr.cjs'), checkServiceRunning = async () => { try { const r = await fetch('http://127.0.0.1:5002/health', {signal: AbortSignal.timeout(1200)}); return r.ok; } catch { return false; } }, expectedSha256 = EXPECTED_SHA256, expectedSize = EXPECTED_SIZE} = {}) {
  const target = path.join(ocrDir, 'model', 'pytorch_model.pth'), tmp = target + '.tmp';
  let state = 'not_installed', message = '', downloaded = 0, speed = 0, controller, task;
  const fileSize = () => { try { return fs.statSync(target).size; } catch (e) { if (e.code === 'ENOENT') return 0; throw e; } };
  async function getStatus() {
    const size = fileSize(), installed = size === expectedSize;
    if (state !== 'downloading' && state !== 'verifying' && state !== 'error') state = installed ? 'installed' : 'not_installed';
    const active = state === 'downloading' || state === 'verifying';
    const bytes = active ? downloaded : installed ? size : downloaded;
    return {status: state, installed, sizeBytes: size, totalBytes: expectedSize, downloadedBytes: bytes, progress: installed && !active ? 100 : Math.min(100, Math.round(bytes / expectedSize * 1000) / 10), speedBps: active ? speed : 0, message, hasPythonEnv: fs.existsSync(path.join(ocrDir, 'env', 'Scripts', 'python.exe')), serviceRunning: await checkServiceRunning()};
  }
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
  return {getStatus, startDownload, cancelDownload, deleteModel, startService};
}
module.exports = {...createModelManager(), createModelManager, EXPECTED_SIZE, EXPECTED_SHA256};
