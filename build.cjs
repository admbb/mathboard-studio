const fs = require("fs");
const path = require("path");
const dir = process.argv.includes("--deploy")
  ? "../usr/share/nginx/html/"
  : "studio/preview/";
const stamp = Date.now();

function copyMathLiveFonts(targetDir) {
  const srcDir = path.resolve(__dirname, "node_modules/mathlive/fonts");
  for (const rel of ["mathlive-fonts", "assets/mb/mathlive-fonts"]) {
    const dest = path.join(targetDir, rel);
    fs.mkdirSync(dest, { recursive: true });
    for (const f of fs.readdirSync(srcDir)) {
      if (f.endsWith(".woff2")) {
        fs.copyFileSync(path.join(srcDir, f), path.join(dest, f));
      }
    }
  }
}
copyMathLiveFonts(dir);
const relayConfig = fs.existsSync("studio/ocr-session.json")
  ? fs.readFileSync("studio/ocr-session.json", "utf8")
  : "null";
if (process.argv.includes("--deploy")) {
  require("./a4/build.cjs");
  require("./studio/local-font.cjs");
  fs.copyFileSync("src/geo/applet-bridge.js", "../ggb-host/bridge.js");
}
fs.writeFileSync(
  "notebook/worker.inline.js",
  "export default " +
    JSON.stringify(
      fs.readFileSync(
        "node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
        "utf8",
      ),
    ),
);
require("esbuild").buildSync({
  nodePaths: [__dirname + "/node_modules"],
  entryPoints: ["entry.jsx"],
  bundle: true,
  jsx: "automatic",
  minify: true,
  format: "esm",
  splitting: true,
  loader: { ".woff2": "file", ".woff": "empty", ".ttf": "empty" },
  outdir: dir + "assets/mb",
  define: {
    __OCR_SESSION__: "null",
    "process.env.NODE_ENV": '"production"',
  },
});
const base = fs.readFileSync("../pre-math.js", "utf8");
let app = base.replace(
  "e&&g(WPe,{excalidrawAPI:e})",
  "e&&g(WPe,{excalidrawAPI:(window.__mbNative={canvas:c8,svg:_K,outline:T$},window.__mlRestore=Cs,window.__mathBoard=e)})",
);
if (base === app) throw Error("no hook");

function strip(label, pattern, replacement = "") {
  const before = app;
  const matches = app.match(pattern);
  if (!matches || matches.length !== 1) throw Error(label + ": expected exactly one match");
  app = app.replace(pattern, () => replacement);
  if (app === before) throw Error(label + ": replacement had no effect");
}
strip("hamburger promos", /g\(Rt\.Separator,\{\}\),g\(Rt\.ItemLink,\{icon:A_,href:"https:\/\/plus\.excalidraw\.com\/plus\?utm_source=excalidraw&utm_medium=app&utm_content=hamburger",className:"",children:"Excalidraw\+"\}\),g\(Rt\.DefaultItems\.Socials,\{\}\),g\(Rt\.ItemLink,\{icon:mX,href:`https:\/\/app\.excalidraw\.com\$\{af\?"":"\/sign-up"\}\?utm_source=signin&utm_medium=app&utm_content=hamburger`,className:"highlighted",children:af\?"Sign in":"Sign up"\}\),iT\(\),/g);
strip("fallback socials", /g\(Rt\.Separator,\{\}\),g\(Rt\.Group,\{title:"Excalidraw links",children:g\(Rt\.DefaultItems\.Socials,\{\}\)\}\),/g);
strip("welcome signed-in promo", /af\?n=t\("welcomeScreen\.app\.center_heading_plus"\).*?:n=P\(me,\{children:/g, 'n=P(me,{children:');
strip("welcome signup", /,!af&&g\(Er\.Center\.MenuItemLink,\{href:"https:\/\/plus\.excalidraw\.com\/plus\?utm_source=excalidraw&utm_medium=app&utm_content=welcomeScreenGuest",shortcut:null,icon:mX,children:"Sign up"\}\)/g);
strip("export promo", /renderCustomUI:e\?\(D,j,Y\)=>g\(FPe,\{.*?\}\):void 0/g, "renderCustomUI:void 0");
strip("overwrite promo", /,e&&g\(_u\.Action,\{title:M\("overwriteConfirm\.action\.excalidrawPlus\.title"\).*?children:M\("overwriteConfirm\.action\.excalidrawPlus\.description"\)\}\)/g);
strip("top banner", /\(e==null\?void 0:e\.getEditorInterface\(\)\.formFactor\)==="desktop"&&g\(QPe,\{isSignedIn:af\}\),/g);
strip("help links", /nCe=\(\)=>P\("div",\{className:"HelpDialog__header",children:\[.*?\]\}\),iCe=/g, 'nCe=()=>P("div",{className:"HelpDialog__header",children:[]}),iCe=');
strip("palette promos", /\{label:"GitHub",icon:EI,category:bt\.links,.*?(?=\{\.\.\.vP\.defaultItems\.toggleTheme)/g);
for (const [start, end] of [["NPe=", "OPe="], ["OPe=", "Gw=async"]]) {
  const a = app.indexOf(start), b = app.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw Error("Missing component boundaries: " + start);
  const component = app.slice(a, b);
  for (const forbidden of ["Excalidraw+", "plus.excalidraw.com/plus", "discord.gg", "x.com/excalidraw", "Sign up", "DefaultItems.Socials"])
    if (component.includes(forbidden)) throw Error(start + " still contains " + forbidden);
}

const page = fs
  .readFileSync("../pre-math.html", "utf8")
  .replace("index-CHkX3_bi.css", "index-CHkX3_bi.css?v=local1")
  .replace("index-CAT-yvBO.js", "index-CAT-yvBO.js?math=" + stamp);
const split = page
  .replace(
    "</head>",
    '<link rel="stylesheet" href="/assets/mb/entry.css?v=' +
      stamp +
      '"><script type="module" src="/assets/mb/entry.js?v=' +
      stamp +
      '" onerror="document.getElementById(&quot;mb-retry&quot;).hidden=false"></script></head>',
  )
  .replace(
    "</body>",
    '<button id="mb-retry" hidden style="position:fixed;bottom:60px;left:16px;z-index:99" onclick="location.reload()">数学工具加载失败，点击重试</button></body>',
  );
// Existing long-running servers only allow files known at startup.
if (process.argv.includes("--deploy")) {
  const out = require("esbuild").buildSync({
    nodePaths: [__dirname + "/node_modules"],
    entryPoints: ["entry.jsx"],
    bundle: true,
    jsx: "automatic",
    minify: true,
    format: "iife",
    loader: { ".woff2": "dataurl", ".woff": "empty", ".ttf": "empty" },
    outfile: "compat.js",
    write: false,
    define: {
      __OCR_SESSION__: relayConfig,
      "process.env.NODE_ENV": '"production"',
    },
  }).outputFiles;
  const js = out
    .find((x) => x.path.endsWith(".js"))
    .text.replace(/<\/script/gi, "<\\/script");
  const css = out.find((x) => x.path.endsWith(".css")).text;
  fs.writeFileSync(dir + "studio.html", split);
  fs.writeFileSync(
    dir + "index.html",
    page
      .replace("</head>", () => "<style>" + css + "</style></head>")
      .replace(
        "</body>",
        () => '<script type="module">' + js + "</script></body>",
      ),
  );
} else fs.writeFileSync(dir + "index.html", split);
fs.writeFileSync(dir + "assets/index-CAT-yvBO.js", app);

const boardPrecache = [
  "/",
  "/index.html",
  "/assets/mb/entry.js",
  "/assets/mb/entry.css",
];
if (fs.existsSync(path.join(dir, "assets/mb/mathlive-fonts"))) {
  for (const f of fs.readdirSync(path.join(dir, "assets/mb/mathlive-fonts"))) {
    if (f.endsWith(".woff2")) {
      boardPrecache.push("/assets/mb/mathlive-fonts/" + f);
    }
  }
}
const swTemplate = fs.readFileSync(
  path.resolve(__dirname, "core/sw-template.js"),
  "utf8",
);
fs.writeFileSync(
  path.join(dir, "sw.js"),
  swTemplate
    .replace('"__SW_VERSION__"', JSON.stringify("board-" + stamp))
    .replace("__PRECACHE_URLS__", JSON.stringify(boardPrecache)),
);
