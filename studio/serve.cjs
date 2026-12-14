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
