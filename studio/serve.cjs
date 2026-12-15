const fs = require("fs");
for (const file of ["../room.cjs", "../server.cjs"]) {
  const s = fs.readFileSync(file, "utf8");
  if (s.includes("studio.html")) continue;
  const t = s.replace(
    /(?:const|let) f=req.url.split\('\?'\)\[0\].slice\(1\)\|\|'index.html';/,
    (m) =>
      m.replace("const f", "let f") +
      "\n if(f==='index.html'&&files.has('studio.html')&&files.has('assets/mb/entry.js'))f='studio.html';",
  );
  if (t === s) throw Error(file);
  fs.writeFileSync(file, t);
}

const room = "../room.cjs";
let server = fs.readFileSync(room, "utf8");
if (!server.includes("studio/ocr-proxy.cjs")) {
  const marker = "if(f==='room-health')";
  if (!server.includes(marker)) throw Error("未找到白板服务路由");
  server = server.replace(
    marker,
    "if(f.startsWith('api/ocr/'))return require('./math-build/studio/ocr-proxy.cjs')(req,res);\n " +
      marker,
  );
  fs.writeFileSync(room, server);
}
if (!server.includes("studio/video-proxy.cjs")) {
  const marker = "if(f==='room-health')";
  if (!server.includes(marker)) throw Error("未找到白板服务路由");
  server = server.replace(
    marker,
    "if(f.startsWith('api/video/'))return require('./math-build/studio/video-proxy.cjs')(req,res);\n " +
      marker,
  );
  fs.writeFileSync(room, server);
}
if (!server.includes("studio/orca-proxy.cjs")) {
  const marker = "if(f==='room-health')";
  if (!server.includes(marker)) throw Error("未找到白板服务路由");
  server = server.replace(
    marker,
    "if(f.startsWith('api/orca/'))return require('./math-build/studio/orca-proxy.cjs')(req,res,ip+':5443');\n " +
      marker,
  );
  fs.writeFileSync(room, server);
}

const main = "../server.cjs";
let source = fs.readFileSync(main, "utf8");
if (!source.includes("studio/ocr-proxy.cjs")) {
  const marker = "const type=types[";
  if (!source.includes(marker)) throw Error("未找到本机路由");
  source = source.replace(
    marker,
    "if(f.startsWith('api/ocr/'))return require('./math-build/studio/ocr-proxy.cjs')(req,res).catch(()=>res.destroy());\n " +
      marker,
  );
  fs.writeFileSync(main, source);
}
if (!source.includes("studio/video-proxy.cjs")) {
  const marker = "const type=types[";
  if (!source.includes(marker)) throw Error("未找到本机路由");
  source = source.replace(
    marker,
    "if(f.startsWith('api/video/'))return require('./math-build/studio/video-proxy.cjs')(req,res).catch(()=>res.destroy());\n " +
      marker,
  );
  fs.writeFileSync(main, source);
}
if (!source.includes("studio/orca-proxy.cjs")) {
  const marker = "const type=types[";
  if (!source.includes(marker)) throw Error("未找到本机路由");
  source = source.replace(
    marker,
    "if(f.startsWith('api/orca/'))return require('./math-build/studio/orca-proxy.cjs')(req,res).catch(()=>res.destroy());\n " +
      marker,
  );
  fs.writeFileSync(main, source);
}

const launcher = "../launch.cjs";
let boot = fs.readFileSync(launcher, "utf8");
if (!boot.includes("math-build/a4/server.cjs")) {
  const marker = "ensureService('http://127.0.0.1:5002/health'";
  if (!boot.includes(marker)) throw Error("未找到白板启动器");
  boot = boot.replace(
    marker,
    "ensureService('http://192.168.100.82:5080/a4-health','math-build/a4/server.cjs','MathBoard A4').catch(()=>{});\n" +
      marker,
  );
  fs.writeFileSync(launcher, boot);
}
if (!boot.includes("math-build/orca/bridge.cjs")) {
  const marker = "ensureService('http://127.0.0.1:5002/health'";
  if (!boot.includes(marker)) throw Error("未找到白板启动器");
  boot = boot.replace(
    marker,
    "ensureService('http://127.0.0.1:5005/health','math-build/orca/bridge.cjs','Orca Bridge').catch(()=>{});\n" +
      marker,
  );
  fs.writeFileSync(launcher, boot);
}

if (!server.includes("studio/sync-proxy.cjs")) {
 const marker = "if(f==='room-health')";
 if (!server.includes(marker)) throw Error("未找到白板服务路由");
 server = server.replace(marker, "if(f.startsWith('api/sync/'))return require('./math-build/studio/sync-proxy.cjs')(req,res);\n " + marker);
 fs.writeFileSync(room, server);
}
if (!source.includes("studio/sync-proxy.cjs")) {
 const marker = "const type=types[";
 if (!source.includes(marker)) throw Error("未找到本机路由");
 source = source.replace(marker, "if(f.startsWith('api/sync/'))return require('./math-build/studio/sync-proxy.cjs')(req,res).catch(()=>res.destroy());\n " + marker);
 fs.writeFileSync(main, source);
}
if (!boot.includes("math-build/services/sync-server/server.cjs")) {
 const marker = "ensureService('http://127.0.0.1:5002/health'";
 if (!boot.includes(marker)) throw Error("未找到白板启动器");
 boot = boot.replace(marker, "ensureService('http://127.0.0.1:5006/health','math-build/services/sync-server/server.cjs','MathBoard Sync').catch(()=>{});\n" + marker);
 fs.writeFileSync(launcher, boot);
}
