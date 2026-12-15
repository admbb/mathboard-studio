import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const doc = mathjax.document("", {
  InputJax: new TeX({
    packages: ["base", "ams"],
    formatError: (_, err) => {
      throw err;
    },
  }),
  OutputJax: new SVG({ fontCache: "none" }),
});
export function formula(tex) {
  if (!tex.trim() || tex.length > 5000) throw Error("请检查公式长度");
  const node = adaptor.firstChild(doc.convert(tex, { display: true })),
    box = adaptor.getAttribute(node, "viewBox").split(/\s+/).map(Number);
  const width = box[2] * 0.027,
    height = box[3] * 0.027;
  if (!(width > 0 && height > 0)) throw Error("无法渲染公式");
  adaptor.setAttribute(node, "width", String(width));
  adaptor.setAttribute(node, "height", String(height));
  adaptor.setAttribute(node, "color", "#172637");
  return { svg: adaptor.outerHTML(node), width, height };
}
