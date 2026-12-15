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
const server = fs.readFileSync(room, "utf8");
if (!server.includes("studio/ocr-proxy.cjs")) {
  const marker = "if(f==='room-health')";
  if (!server.includes(marker)) throw Error("未找到白板服务路由");
  fs.writeFileSync(
    room,
    server.replace(
      marker,
      "if(f.startsWith('api/ocr/'))return require('./math-build/studio/ocr-proxy.cjs')(req,res);\n " +
        marker,
    ),
  );
}

const main = "../server.cjs";
const source = fs.readFileSync(main, "utf8");
if (!source.includes("studio/ocr-proxy.cjs")) {
  const marker = "const type=types[";
  if (!source.includes(marker)) throw Error("未找到本机路由");
  fs.writeFileSync(
    main,
    source.replace(
      marker,
      "if(f.startsWith('api/ocr/'))return require('./math-build/studio/ocr-proxy.cjs')(req,res).catch(()=>res.destroy());\n " +
        marker,
    ),
  );
}
