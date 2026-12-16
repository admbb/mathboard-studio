import React, { useState } from "react";
import { parsePastedLatexBlocks, type PastedLatexBlock } from "../features/math/latexDetect";
import { renderFormulaPreviewSvg } from "./actions";

const cache = new Map<string, { url: string; width: number; height: number }>();
function MathImage({ latex }: { latex: string }) {
  try {
    let item = cache.get(latex);
    if (!item) {
      const { svg, width, height } = renderFormulaPreviewSvg(latex);
      item = { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width, height };
      if (cache.size >= 200) cache.delete(cache.keys().next().value!);
      cache.set(latex, item);
    }
    return <img className="orca-math-svg" src={item.url} alt={latex} width={item.width} height={item.height} />;
  } catch { return <code className="orca-math-fallback">{latex}</code>; }
}

function Inline({ text }: { text: string }) {
  const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\\\([^\n]*?\\\)|\$(?!\d+(?:[.,]\d+)*(?:\s|,|$))[^$\n]+\$)/g;
  return <>{text.split(re).map((part, i) => {
    if (part.startsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("\\(") || (part.startsWith("$") && part.endsWith("$"))) return <span className="orca-math-inline" key={i}><MathImage latex={part.startsWith("$") ? part.slice(1, -1) : part.slice(2, -2)} /></span>;
    return <React.Fragment key={i}>{part}</React.Fragment>;
  })}</>;
}

export default function RichMessage({ text, assistant, onInsert }: { text: string; assistant: boolean; onInsert: (blocks: PastedLatexBlock[]) => void }) {
  const [copied, setCopied] = useState("");
  const copy = async (value: string, id: string) => { try { await navigator.clipboard.writeText(value); setCopied(id); setTimeout(() => setCopied(""), 1800); } catch { setCopied("复制失败"); setTimeout(() => setCopied(""), 1800); } };
  const segments = text.split(/(```[^\n]*\n[\s\S]*?```|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$)/g);
  // Code examples are not intended as canvas content.
  const parsed = parsePastedLatexBlocks(segments.filter(s => !s.startsWith("```")).join("\n"));
  return <div className="orca-rich-msg">{segments.map((part, i) => {
    if (!part) return null;
    if (part.startsWith("```")) { const newline = part.indexOf("\n"); return <pre key={i}><code>{part.slice(newline + 1, -3)}</code></pre>; }
    if (part.startsWith("\\[") || part.startsWith("$$")) {
      const latex = part.slice(2, -2).trim();
      return <div className="orca-math-block" key={i}><div className="orca-math-scroll"><MathImage latex={latex} /></div>{assistant && <div className="orca-math-actions"><button type="button" onClick={() => onInsert([{ kind: "math", content: latex, raw: part }])}>插入</button><button type="button" onClick={() => void copy(latex, String(i))}>{copied === String(i) ? "已复制" : "复制"}</button></div>}</div>;
    }
    return <div key={i}>{part.split("\n").map((line, j) => <div className="orca-rich-line" key={j}><Inline text={line} /></div>)}</div>;
  })}{assistant && parsed.mathCount > 0 && <div className="orca-msg-insert-bar"><button type="button" className="orca-insert-primary" onClick={() => onInsert(parsed.blocks)}>一键插入画布 ({parsed.mathCount} 个公式)</button><button type="button" onClick={() => void copy(text, "all")}>{copied === "all" ? "已复制" : copied === "复制失败" ? "复制失败" : "复制 LaTeX"}</button></div>}</div>;
}
