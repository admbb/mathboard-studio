const {assertSafeHttpsUrl,guardedHttpsRequest}=require('./security.cjs');
const {VideoResolverError}=require('./errors.cjs');
async function resolveRedirects(raw,opts={}){
 const maxHops=opts.maxHops??5, hopTimeoutMs=opts.hopTimeoutMs??8000,totalTimeoutMs=opts.totalTimeoutMs??15000;let current=assertSafeHttpsUrl(raw,{initial:true}),hops=[],seen=new Set(),started=Date.now();
 for(let hop=0;;hop++){
  if(seen.has(current.href))throw new VideoResolverError('REDIRECT_LIMIT_EXCEEDED','短链接循环跳转');seen.add(current.href);
  const remaining=totalTimeoutMs-(Date.now()-started);if(remaining<=0)throw new VideoResolverError('NETWORK_TIMEOUT','解析超时',{retryable:true});
  const controller=new AbortController(),ms=Math.min(remaining,hopTimeoutMs);let timer;
  const send=async method=>{const headers=method==='GET'?{Range:'bytes=0-4095'}:{};if(opts.fetchImpl){const r=await opts.fetchImpl(current.href,{method,headers,redirect:'manual',signal:controller.signal});const location=r.headers?.get?.('location')||null;try{await r.body?.cancel?.();}catch{}return {status:r.status,location};}const r=await guardedHttpsRequest(current,{method,headers,headersOnly:true,signal:controller.signal,timeoutMs:ms});return {status:r.status,location:r.headers.location||null};};
  let result;const begin=Date.now();try{result=await Promise.race([(async()=>{let r;try{r=await send('HEAD');}catch(e){if(controller.signal.aborted)throw e;r=await send('GET');return r;}if([403,404,405,501].includes(r.status))r=await send('GET');return r;})(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new VideoResolverError('NETWORK_TIMEOUT','解析超时',{retryable:true}));},ms);})]);}catch(e){if(e.code==='ETIMEDOUT'||e.name==='AbortError')throw new VideoResolverError('NETWORK_TIMEOUT','解析超时',{retryable:true});throw e;}finally{clearTimeout(timer);}
  if([301,302,303,307,308].includes(result.status)&&result.location){if(hop>=maxHops)throw new VideoResolverError('REDIRECT_LIMIT_EXCEEDED','短链接跳转次数过多');let next;try{next=assertSafeHttpsUrl(new URL(result.location,current).href);}catch(e){throw new VideoResolverError('REDIRECT_BLOCKED','短链接跳转被安全策略阻止');}const path=next.pathname.toLowerCase();if(/login|passport/.test(path))throw new VideoResolverError('LOGIN_REQUIRED','需要登录');if(/captcha|verify|waf/.test(path))throw new VideoResolverError('CAPTCHA_REQUIRED','需要验证');hops.push({hop:hop+1,fromUrl:current.href,status:result.status,location:result.location,targetHost:next.hostname,finalUrl:next.href,durationMs:Date.now()-begin});current=next;const adapter=require('./adapters/index.cjs').findAdapter(current.href);if(adapter&&adapter.detectUrlType(current.href)!=='SHORT_URL'&&adapter.parseVideoId(current.href))return {resolvedUrl:current.href,hops};continue;}
  if([404,410].includes(result.status))throw new VideoResolverError('SHORT_URL_EXPIRED','短链接已失效');if([403,451].includes(result.status))throw new VideoResolverError('PLATFORM_ACCESS_DENIED','平台拒绝访问');return {resolvedUrl:current.href,hops};
 }
}
module.exports={resolveRedirects};

