"use strict";
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { createVideoProxy, createVideoResolver, ERROR_CODES, extractShareInput } = require("../video-proxy.cjs");
const createA4Server = require("../../a4/server.cjs");
const pw = require("./base.cjs");
const { resolveRedirects } = require("../../services/video-resolver/redirect.cjs");
const { fetchVerifiedCover, dimensions } = require("../../services/video-resolver/thumbnail.cjs");
const { createResolverCache } = require("../../services/video-resolver/cache.cjs");
const { validateResolveResponse } = require("../../services/video-resolver/schema.cjs");
const checks = [];
function test(name, fn) { checks.push({ name, fn }); }
function resp(status, body = "", headers = {}) {
 const bytes = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
 return { status, ok: status >= 200 && status < 300, headers: { get: k => Object.entries(headers).find(([n]) => n.toLowerCase() === k.toLowerCase())?.[1] ?? null }, body: { cancel: async () => {} }, text: async () => bytes.toString(), json: async () => JSON.parse(bytes.toString()), arrayBuffer: async () => bytes };
}
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aZkAAAAASUVORK5CYII=", "base64");
let calls = 0;
async function mock(url, options = {}) {
 calls++;
 const u = new URL(url), h = u.hostname;
 const redirect = target => resp(302, "", { location: target });
 if (h === "v.douyin.com") return redirect(u.pathname.includes("expired") ? "https://www.douyin.com/passport/login" : "https://www.douyin.com/video/7146408143612028191?modal_id=7146408143612028191");
 if (h === "b23.tv") return redirect("https://www.bilibili.com/video/BV1xx411c7mD?p=3&t=65");
 if (h === "v.kuaishou.com") return redirect("https://www.kuaishou.com/short-video/abc123");
 if (h === "xhslink.com") return redirect("https://www.xiaohongshu.com/explore/abc123");
 if (h === "vm.tiktok.com") return redirect("https://www.tiktok.com/@teacher/video/7234567890123456789");
 if (h === "open.douyin.com") return resp(200, { err_no: 0, data: { iframe_code: '<iframe src="https://open.douyin.com/player/video?vid=7146408143612028191"></iframe>', video_title: "数学课堂", cover_url: "https://p.douyinpic.com/a.png", video_width: 720, video_height: 1280 } });
 if (h === "api.bilibili.com") return resp(200, { code: 0, data: { title: "数学讲解", pic: "https://i0.hdslb.com/a.png", dimension: { width: 1280, height: 720 } } });
 if (h === "www.tiktok.com" && !u.pathname.includes("oembed")) return resp(200, "<html></html>");
 if (u.pathname.includes("oembed")) return resp(200, { title: "Math video", thumbnail_url: h.includes("tiktok") ? null : "https://i.ytimg.com/a.png", width: 1280, height: 720 });
 if (/douyinpic|hdslb|ytimg/.test(h)) return resp(200, png, { "content-type": "image/png", "content-length": String(png.length) });
 return resp(200, '<html><head><meta property="og:title" content="数学课堂"><meta property="og:image" content="https://i.ytimg.com/a.png"></head></html>', { "content-type": "text/html" });
}
const codes = ["INVALID_URL","UNSUPPORTED_PLATFORM","SHORT_URL_EXPIRED","REDIRECT_LIMIT_EXCEEDED","REDIRECT_BLOCKED","NETWORK_TIMEOUT","PLATFORM_ACCESS_DENIED","CAPTCHA_REQUIRED","LOGIN_REQUIRED","VIDEO_NOT_FOUND","METADATA_UNAVAILABLE","EMBED_NOT_SUPPORTED"];
test("share extractor punctuation, query, multi URL and invalid", () => {
 const x = extractShareInput("【讲解】 https://www.bilibili.com/video/BV1xx411c7mD?p=2&t=18&modal_id=1， https://youtu.be/dQw4w9WgXcQ。");
 assert.equal(x.urls.length, 2); assert.match(x.rawUrl, /p=2&t=18&modal_id=1$/);
 assert.equal(extractShareInput("Watch this https://youtu.be/dQw4w9WgXcQ!").rawUrl, "https://youtu.be/dQw4w9WgXcQ");
 assert.match(extractShareInput("复制打开抖音 https://v.douyin.com/abc/。").rawUrl, /abc\/$/);
 for (const input of ["no url", "https://v.douyin.com/", "https://"]) assert.throws(() => extractShareInput(input), e => e.code === "INVALID_URL");
});
test("error code inventory", () => { for (const code of codes) assert.equal(ERROR_CODES[code], code); });
test("redirect statuses, fallback, limit and threats", async () => {
 const statuses = [301,302,303,307,308];
 const fetchImpl = async (url, opts) => { const n = Number(new URL(url).pathname.slice(1)) || 0; if (n === 0 && opts.method === "HEAD") return resp(405); return resp(statuses[n], "", {location:n === 4 ? "https://www.douyin.com/video/123456" : `https://v.douyin.com/${n+1}`}); };
 const result = await resolveRedirects("https://v.douyin.com/0", {fetchImpl}); assert.equal(result.hops.length,5); assert.deepEqual(result.hops.map(h => h.status),statuses);
 await assert.rejects(resolveRedirects("https://v.douyin.com/a", {fetchImpl: async url => resp(302,"",{location:url})}), e=>e.code==="REDIRECT_LIMIT_EXCEEDED");
 await assert.rejects(resolveRedirects("https://v.douyin.com/0", {fetchImpl:async url=>resp(302,"",{location:`https://v.douyin.com/${Number(new URL(url).pathname.slice(1))+1}`})}),e=>e.code==="REDIRECT_LIMIT_EXCEEDED");
 for (const target of ["http://127.0.0.1/","https://10.1.1.1/","https://192.168.1.1/","https://localhost/","https://example.com/"]) await assert.rejects(resolveRedirects("https://v.douyin.com/a",{fetchImpl:async()=>resp(302,"",{location:target})}),e=>e.code==="REDIRECT_BLOCKED");
 for(const [status, code] of [[404,"SHORT_URL_EXPIRED"],[410,"SHORT_URL_EXPIRED"],[403,"PLATFORM_ACCESS_DENIED"]]) await assert.rejects(resolveRedirects("https://v.douyin.com/a",{fetchImpl:async()=>resp(status)}),e=>e.code===code);
 for(const [target,code] of [["https://www.douyin.com/login","LOGIN_REQUIRED"],["https://www.douyin.com/captcha","CAPTCHA_REQUIRED"]]) await assert.rejects(resolveRedirects("https://v.douyin.com/a",{fetchImpl:async()=>resp(302,"",{location:target})}),e=>e.code===code);
 await assert.rejects(resolveRedirects("https://v.douyin.com/a",{hopTimeoutMs:20,fetchImpl:()=>new Promise(()=>{})}),e=>e.code==="NETWORK_TIMEOUT");
});
test("provider resolver matrix and schema", async () => {
 const resolver = createVideoResolver();
 const cases = [["https://v.douyin.com/a","douyin"],["https://www.douyin.com/video/123?modal_id=123","douyin"],["https://www.douyin.com/note/123","douyin"],["https://b23.tv/abc","bilibili"],["https://www.bilibili.com/video/av123?p=3&t=65","bilibili"],["https://v.kuaishou.com/a","kuaishou"],["https://xhslink.com/a","xiaohongshu"],["https://youtu.be/dQw4w9WgXcQ?t=65","youtube"],["https://www.youtube.com/shorts/dQw4w9WgXcQ","youtube"],["https://vm.tiktok.com/a","tiktok"],["https://vimeo.com/123456","vimeo"],["https://media.example/a.mp4","mp4"],["https://media.example/a.webm","webm"],["https://media.example/a.m3u8","hls"],["https://channels.weixin.qq.com/a","wechat_channels"]];
 for(const [url, platform] of cases) { const r=await resolver.resolve(url,{fetchImpl:mock}); assert.equal(r.platform,platform,url); assert.equal(validateResolveResponse(r),true,url); if(url.includes("/note/")) assert.equal(r.playback.type,"external"); if(url.includes("b23.tv")) {assert.match(r.canonicalUrl,/p=3/);assert.match(r.canonicalUrl,/t=65/);} }
});
test("cover dimensions hash and rejection",async()=>{
 assert.deepEqual(dimensions(png,"image/png"),{width:1,height:1});
 const c=await fetchVerifiedCover("https://i.ytimg.com/a.png",{fetchImpl:mock}); assert.equal(c.sha256,crypto.createHash("sha256").update(png).digest("hex"));
 assert.equal(await fetchVerifiedCover("https://example.com/a.jpg",{fetchImpl:mock}),null);
 assert.equal(await fetchVerifiedCover("https://i.ytimg.com/a.jpg",{fetchImpl:async()=>resp(200,"x",{"content-type":"text/html"})}),null);
 assert.equal(await fetchVerifiedCover("https://i.ytimg.com/a.jpg",{fetchImpl:async()=>resp(200,Buffer.alloc(650*1024+1),{"content-type":"image/png"})}),null);
});
test("four cache namespaces and expiring signature",()=>{const c=createResolverCache();for(const n of ["shortUrl","metadata","cover","playback"]){c.set(n,"k","value");assert.equal(c.get(n,"k"),"value");}assert.equal(c.set("playback","signed","https://a/?expires=1"),false);});
function start(server) {return new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",()=>resolve(`http://127.0.0.1:${server.address().port}`));});}
async function stop(server){server.closeAllConnections?.();await new Promise(r=>server.close(r));}
test("proxy cover safety, origin and rate limit",async()=>{
 const proxy=createVideoProxy({fetchImpl:mock,maxRequests:3});const server=http.createServer((q,s)=>proxy(q,s,`127.0.0.1:${q.socket.localPort}`).catch(e=>s.destroy(e)));const base=await start(server);
 try {for(const u of ["https://example.com/a.jpg","https://127.0.0.1/a.jpg"]) {const r=await fetch(base+"/api/video/cover?url="+encodeURIComponent(u),{headers:{origin:base}});assert.equal(r.status,400);}const cross=await fetch(base+"/api/video/cover?url=x",{headers:{origin:"https://evil.example"}});assert.equal(cross.status,403);const post=()=>fetch(base+"/api/video/resolve",{method:"POST",headers:{origin:base,"content-type":"application/json"},body:JSON.stringify({input:"invalid"})});await post();const limited=await post();assert.equal(limited.status,429);assert.equal(validateResolveResponse(await limited.json()),true);} finally {await stop(server);}
});
test("metadata cover source precedence", async () => {
 const {fetchMetadata}=require("../../services/video-resolver/adapters/metadata.cjs");
 const html = image => `<meta property="og:image" content="${image}"><meta name="twitter:image" content="https://i.ytimg.com/twitter.png">`;
 const ctx={fetchJson:async()=>({title:"title",thumbnail_url:"https://i.ytimg.com/oembed.png"}),fetchText:async()=>html("https://i.ytimg.com/og.png")};
 assert.equal((await fetchMetadata("youtube","https://www.youtube.com/watch?v=dQw4w9WgXcQ","dQw4w9WgXcQ",ctx)).coverSource,"oembed");
 const bili={fetchJson:async()=>({code:0,data:{pic:"https://i0.hdslb.com/api.png"}}),fetchText:async()=>html("https://i.ytimg.com/og.png")};
 assert.equal((await fetchMetadata("bilibili","https://www.bilibili.com/video/BV1xx411c7mD","BV1xx411c7mD",bili)).coverSource,"og:image");
 bili.fetchText=async()=>'<meta name="twitter:image" content="https://i.ytimg.com/t.png">';assert.equal((await fetchMetadata("bilibili","https://www.bilibili.com/video/BV1xx411c7mD","BV1xx411c7mD",bili)).coverSource,"twitter:image");
 bili.fetchText=async()=>"";assert.equal((await fetchMetadata("bilibili","https://www.bilibili.com/video/BV1xx411c7mD","BV1xx411c7mD",bili)).coverSource,"platform_api");
 assert.equal((await fetchMetadata("tiktok","https://www.tiktok.com/@u/video/123","123",{fetchJson:async()=>({}),fetchText:async()=>""})).coverSource,"embed_fallback");
});
test("Vercel handler methods and rate limit",async()=>{
 const handler=require("../../api/video/resolve.cjs");
 async function call(method,body,ip="198.51.100.7") {let status, data;const req={method,body,headers:{host:"example.test"},socket:{remoteAddress:ip}};const res={setHeader(){},status(v){status=v;return this;},json(v){data=v;return this;},end(){return this;}};await handler(req,res);return {status,data};}
 assert.equal((await call("GET")).status,405);
 let r=await call("POST",{input:"invalid"});assert.equal(r.status,400);assert.equal(validateResolveResponse(r.data),true);
 for(let i=0;i<30;i++) r=await call("POST",{input:"invalid"});assert.equal(r.status,429);assert.equal(validateResolveResponse(r.data),true);
});
test("live public endpoints",async()=>{for(const [name,url] of [["YouTube oEmbed","https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ&format=json"],["YouTube short","https://youtu.be/dQw4w9WgXcQ"],["Bilibili","https://www.bilibili.com/video/BV1xx411c7mD"],["Vimeo","https://vimeo.com/76979871"]]){try{const r=await fetch(url,{signal:AbortSignal.timeout(8000)});if(r.ok)console.log(`[LIVE PASS] ${name}: HTTP ${r.status}`);else console.log(`[ENV_LIMITED: ${name} HTTP ${r.status}]`);await r.body?.cancel();}catch(e){console.log(`[ENV_LIMITED: ${name} ${e.message}]`);}}});
test("A4 browser initial state and modal",async()=>{
 process.env.A4_DIST=process.env.A4_DIST||path.resolve("a4/preview-dist");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"video-v1-"));const server=createA4Server({roomsDir:dir,videoFetch:mock});const base=await start(server);let browser;
 try {browser=await pw.chromium.launch({channel:"chrome"});const page=await browser.newPage({locale:"zh-CN"});const errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(base);await page.locator(".page").waitFor();assert.equal(await page.locator('input[type="file"]').count(),1);await page.getByRole("button",{name:"插入交互对象",exact:true}).click();await page.getByLabel("资源链接").fill("复制打开抖音 https://v.douyin.com/a/");await page.getByAltText("视频封面预览").waitFor({timeout:15000});await page.getByLabel("封面比例").selectOption("9:16");await page.getByLabel("封面显示模式").selectOption("minimal");await page.getByRole("button",{name:"插入当前页",exact:true}).click();assert.deepEqual(errors,[]);}finally{await browser?.close();await stop(server);fs.rmSync(dir,{recursive:true,force:true});}
});
test("JPEG SOF0 and WebP VP8X/VP8L dimensions and hashes", async () => {
 const jpeg=Buffer.from("ffd8ffc00011080012003403011100021100031100ffd9","hex");
 const vp8x=Buffer.from("524946461600000057454250565038580a00000000000000330000110000","hex");
 const vp8l=Buffer.from("5249464611000000574542505650384c050000002f33400400","hex");
 for (const [bytes,mime,width,height] of [[jpeg,"image/jpeg",52,18],[vp8x,"image/webp",52,18],[vp8l,"image/webp",52,18]]) {
   assert.deepEqual(dimensions(bytes,mime),{width,height});
   const result=await fetchVerifiedCover("https://i.ytimg.com/test",{fetchImpl:async()=>resp(200,bytes,{"content-type":mime})});
   assert.equal(result.width,width); assert.equal(result.height,height);
   assert.equal(result.sha256,crypto.createHash("sha256").update(bytes).digest("hex"));
 }
});
test("failed cover fetch preserves successful video resolution",async()=>{
 const failCover=async (url,opts)=>new URL(url).hostname.includes("ytimg")?resp(500):mock(url,opts);
 const r=await createVideoResolver().resolve("https://www.youtube.com/watch?v=dQw4w9WgXcQ",{fetchImpl:failCover});
 assert.equal(r.ok,true);assert.equal(r.videoId,"dQw4w9WgXcQ");assert.ok(!r.thumbnail||r.thumbnail.cacheState==="failed");
});
test("A4 provider, error, offline cover and PDF workflow", async()=>{
 process.env.A4_DIST=process.env.A4_DIST||path.resolve("a4/preview-dist");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"video-v1-e2e-"));
 const server=createA4Server({roomsDir:dir,videoFetch:mock});const base=await start(server);let browser;
 try {
  browser=await pw.chromium.launch({channel:"chrome"});const context=await browser.newContext({locale:"zh-CN",acceptDownloads:true});const page=await context.newPage();page.setDefaultTimeout(15000);
  const errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(base);await page.locator(".page").waitFor();assert.equal(await page.locator('input[type=file]').count(),1);
  async function openVideo(input) {await page.getByRole("button",{name:"插入交互对象",exact:true}).click();await page.getByLabel("资源链接").fill(input);}
  async function insert() {await page.getByRole("button",{name:"插入当前页",exact:true}).click();await page.locator(".mo-dialog").waitFor({state:"detached"});}
  await openVideo("https://b23.tv/abc");await page.getByAltText("视频封面预览").waitFor();await page.getByLabel("封面比例").selectOption("16:9");await insert();
  await openVideo("【数学课堂】复制打开抖音 https://v.douyin.com/a/。");const cover=page.getByAltText("视频封面预览");await cover.waitFor();await page.getByLabel("封面比例").selectOption("9:16");const fit=await cover.evaluate(e=>getComputedStyle(e).objectFit);assert.notEqual(fit,"cover","portrait preview must not crop");await insert();
  await openVideo("https://www.tiktok.com/@teacher/video/7234567890123456789");await page.getByText(/可内嵌播放/).waitFor();await insert();
  await openVideo("https://v.douyin.com/expired");const alert=page.locator(".mo-resolve-error");await alert.waitFor();assert.ok((await alert.innerText()).trim());assert.equal(await page.getByText("当前服务不支持短链接解析，请粘贴完整视频页面链接").count(),0);await alert.getByRole("button",{name:"复制错误信息"}).waitFor();await alert.getByRole("button",{name:/浏览器打开短链|打开原视频/}).waitFor();await alert.getByRole("button",{name:"使用原始链接插入"}).click();await page.locator(".mo-dialog").waitFor({state:"detached"});
  const assets=await page.evaluate(async()=>{const db=await new Promise((resolve,reject)=>{const r=indexedDB.open("mathboard-v2");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});try{return await new Promise((resolve,reject)=>{const r=db.transaction("assets").objectStore("assets").getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}finally{db.close();}});
  assert.ok(assets.some(x=>x.assetId&&/^image\//.test(x.mimeType)),"cached cover must be stored in V2 assets");
  const images=page.locator(".stage svg.sheet image[x]");await images.first().waitFor();assert.ok(await images.count()>0);
  await page.route("**/api/video/cover?**",route=>route.abort());await page.reload();await page.locator(".page").waitFor();await page.waitForFunction(()=>[...document.querySelectorAll('.stage svg.sheet image[x]')].some(e=>(e.getAttribute('href')||e.getAttribute('xlink:href')||'').includes('data:image/')),null,{timeout:15000});
  const cardUrls=await page.locator(".stage svg.sheet image[x]").evaluateAll(es=>es.map(e=>e.getAttribute("href")||e.getAttribute("xlink:href")||""));
  const hasCover=cardUrls.some(url=>{try {if(!url.startsWith("data:image/svg+xml")) return false;const comma=url.indexOf(",");if(comma<0)return false;const text=url.slice(0,comma).includes(";base64")?Buffer.from(url.slice(comma+1),"base64").toString("utf8"):decodeURIComponent(url.slice(comma+1));return /data:image\/(png|jpeg|webp)/.test(text);}catch{return false;}});assert.ok(hasCover,"at least one inserted card SVG must embed cover image");
  const [download]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"导出 PDF",exact:true}).click()]);const bytes=fs.readFileSync(await download.path());assert.ok(bytes.length>100);assert.equal(bytes.subarray(0,5).toString(),"%PDF-");assert.deepEqual(errors,[]);
 }finally{await browser?.close();await stop(server);fs.rmSync(dir,{recursive:true,force:true});}
});
(async()=>{let failures=0;for(const {name,fn} of checks){try{await fn();console.log(`[PASS] ${name}`);}catch(e){failures++;console.error(`[FAIL] ${name}: ${e.stack||e}`);}}if(failures){console.error(`[FAIL] ${failures} test group(s)`);process.exitCode=1;}else console.log(`[PASS] ${checks.length} groups`);})();



