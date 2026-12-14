import { validate, modes } from "./board";
export function exportInteractive(g) {
  if (!Object.hasOwn(modes, g.mode)) throw Error("不支持的应用");
  const data = JSON.stringify({
    appName: g.mode,
    language: "zh",
    country: "CN",
    ggbBase64: validate(g.b64),
    showToolBar: false,
    showAlgebraInput: false,
    showMenuBar: false,
    useBrowserForJS: false,
    enableRightClick: false,
    id: "lesson",
  });
  const html =
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MathBoard 数学实验</title><style>body{margin:0;font:14px system-ui}footer{text-align:center;padding:8px}a{color:#24645e}</style><main id="stage">正在加载实验，需要连接 GeoGebra 官方 CDN…</main><footer><a href="https://www.geogebra.org/">© GeoGebra® GmbH</a> · <a href="https://www.geogebra.org/license">非商业授权说明</a></footer><script src="https://www.geogebra.org/apps/deployggb.js"></script><script>const stage=document.querySelector("main");if(!window.GGBApplet){stage.textContent="无法连接 GeoGebra，请检查网络并重新加载。"}else{stage.textContent="";const config=' +
    data +
    ';config.width=innerWidth;config.height=innerHeight-48;config.appletOnLoad=api=>addEventListener("resize",()=>api.setSize(innerWidth,innerHeight-48));new GGBApplet(config,true).inject("stage")}</script></html>';
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([html], { type: "text/html;charset=utf-8" }),
  );
  a.download = "数学实验.html";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
