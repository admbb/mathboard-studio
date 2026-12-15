const fs = require("node:fs"),
  path = require("node:path");
const outIdx = process.argv.indexOf("--out");
const outdir = path.resolve(
  outIdx >= 0 && process.argv[outIdx + 1]
    ? process.argv[outIdx + 1]
    : path.join(__dirname, "dist"),
);
fs.mkdirSync(outdir, { recursive: true });
require("esbuild").buildSync({
  nodePaths: [path.resolve(__dirname, "../node_modules")],
  entryPoints: [path.join(__dirname, "app.jsx")],
  outdir,
  jsx: "automatic",
  bundle: true,
  format: "esm",
  splitting: true,
  minify: true,
  target: "es2022",
  loader: { ".woff2": "file", ".woff": "file", ".ttf": "file" },
  define: { __OCR_SESSION__: "null", "process.env.NODE_ENV": '"production"' },
});
fs.copyFileSync(
  require.resolve("pdfjs-dist/build/pdf.worker.min.mjs"),
  path.join(outdir, "pdf.worker.min.mjs"),
);
const mlFontsSrc = path.resolve(__dirname, "../node_modules/mathlive/fonts");
const mlFontsDest = path.join(outdir, "mathlive-fonts");
fs.mkdirSync(mlFontsDest, { recursive: true });
for (const name of fs.readdirSync(mlFontsSrc)) {
  if (name.endsWith(".woff2")) {
    fs.copyFileSync(path.join(mlFontsSrc, name), path.join(mlFontsDest, name));
  }
}
fs.writeFileSync(
  path.join(outdir, "index.html"),
  '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MathBoard · A4 笔记</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/app.css"><body><main id="app">正在打开笔记…</main><script type="module" src="/app.js"></script></body></html>',
);

const precacheUrls = ["/", "/index.html", "/app.js", "/app.css", "/pdf.worker.min.mjs"];
for (const f of fs.readdirSync(mlFontsDest)) {
  if (f.endsWith(".woff2")) precacheUrls.push("/mathlive-fonts/" + f);
}
for (const f of fs.readdirSync(outdir)) {
  if (/^chunk-.*\.js$/.test(f)) precacheUrls.push("/" + f);
}
const swTemplate = fs.readFileSync(
  path.resolve(__dirname, "../core/sw-template.js"),
  "utf8",
);
fs.writeFileSync(
  path.join(outdir, "sw.js"),
  swTemplate
    .replace('"__SW_VERSION__"', JSON.stringify("a4-" + Date.now()))
    .replace("__PRECACHE_URLS__", JSON.stringify(precacheUrls)),
);
