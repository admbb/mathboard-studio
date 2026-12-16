export interface GeoGebraPlotSpec { ok: boolean; expr: string; commands: string[]; label: string; error?: string }
const failure = (): GeoGebraPlotSpec => ({ok: false, expr: "", commands: [], label: "", error: "该公式暂无法直接转为函数图像"});

// Parse macro arguments recursively, including TeX's unbraced single-token form.
function convert(source: string): string {
  let i = 0;
  const group = (open: string, close: string): string => {
    if (source[i] !== open) throw new Error("missing group");
    i++; let depth = 1, start = i;
    while (i < source.length && depth) {
      if (source[i] === open) depth++;
      else if (source[i] === close) depth--;
      i++;
    }
    if (depth) throw new Error("unclosed group");
    return convert(source.slice(start, i - 1));
  };
  const arg = (): string => {
    while (/\s/.test(source[i] || "") && i < source.length) i++;
    if (source[i] === "{") return group("{", "}");
    if (source[i] === "\\") {
      const m = source.slice(i).match(/^\\[a-zA-Z]+/);
      if (!m) throw new Error("bad argument");
      i += m[0].length;
      if (m[0] === "\\sqrt") return `sqrt(${arg()})`;
      const names: Record<string, string> = {"\\pi": "pi"};
      if (!names[m[0]]) throw new Error("unknown argument");
      return names[m[0]];
    }
    if (!source[i]) throw new Error("missing argument");
    return source[i++];
  };
  let out = "";
  while (i < source.length) {
    const ch = source[i++];
    if (ch === "\\") {
      const m = source.slice(i).match(/^[a-zA-Z]+/);
      if (!m) { const symbol = source[i++]; if (symbol && !",;![]()".includes(symbol)) throw new Error("unknown escape"); continue; }
      i += m[0].length;
      const name = m[0];
      if (["frac", "dfrac", "tfrac"].includes(name)) { const a = arg(), b = arg(); out += `((${a})/(${b}))`; }
      else if (name === "sqrt") { while (/\s/.test(source[i] || "") && i < source.length) i++; const n = source[i] === "[" ? group("[", "]") : ""; const a = arg(); out += n ? `((${a})^(1/(${n})))` : `sqrt(${a})`; }
      else if (["boxed", "mathrm", "mathbf"].includes(name)) out += arg();
      else if (["displaystyle", "textstyle", "left", "right", "quad", "qquad"].includes(name)) out += " ";
      else { const names: Record<string, string> = {sin:"sin",cos:"cos",tan:"tan",cot:"cot",sec:"sec",csc:"csc",arcsin:"asin",arccos:"acos",arctan:"atan",ln:"ln",log:"log",pi:"pi",cdot:"*",times:"*",div:"/",pm:"±",mp:"∓"}; if (!(name in names)) throw new Error("unknown macro"); out += ` ${names[name]} `; }
    } else if (ch === "{") { i--; out += `(${group("{", "}")})`; }
    else if (ch === "}") throw new Error("unexpected brace");
    else out += ch;
  }
  return out;
}

function multiply(s: string): string {
  s = s.replace(/\s+/g, " ").trim();
  s = s.replace(/\be\s*\^\s*\(([^()]*)\)/g, "exp($1)");
  const tokens = s.match(/(?:\d+(?:\.\d*)?|[a-zA-Z]+|\s+|.)/g) || [];
  const functions = new Set(["f", "g", "sin", "cos", "tan", "cot", "sec", "csc", "sqrt", "abs", "exp", "ln", "log", "cbrt", "asin", "acos", "atan"]);
  const compact = tokens.filter(t => !/^\s+$/.test(t));
  let result = "";
  for (let j = 0; j < compact.length; j++) {
    const t = compact[j], prev = compact[j - 1];
    if (prev && (/^(?:\d+(?:\.\d*)?|[a-zA-Z]+|\))$/.test(prev)) && /^(?:[a-zA-Z]+|\()$/.test(t) && !(t === "(" && functions.has(prev))) result += "*";
    result += t;
  }
  return result;
}
export function latexToGeoGebra(latex: string): GeoGebraPlotSpec {
  try {
    let source = String(latex || "").trim().replace(/^[。，,;.]+|[。，,;.]+$/g, "").replace(/\$/g, "").replace(/~/g, " ").replace(/−/g, "-").replace(/×/g, "*").replace(/÷/g, "/").replace(/²/g, "^2").replace(/³/g, "^3");
    let converted = convert(source);
    converted = converted.replace(/\|([^|]+)\|/g, "abs($1)");
    if (converted.includes("|")) return failure();
    const variants = /[±∓]/.test(converted) ? [converted.replace(/±/g, "+").replace(/∓/g, "-"), converted.replace(/±/g, "-").replace(/∓/g, "+")] : [converted];
    const expressions = variants.map(multiply);
    if (expressions.some(e => !e || !/^[a-zA-Z0-9+*/^().= -]+$/.test(e) || !/[a-zA-Z0-9]/.test(e) || (e.match(/=/g) || []).length > 1)) return failure();
    const commands = expressions.map(e => {
      if (!e.includes("=")) return `f(x)=${e}`;
      const [lhs, rhs] = e.split("=");
      if (!lhs || !rhs) throw new Error("invalid equation");
      if (lhs === "y" || lhs === "f(x)" || lhs === "x" || /\by\b/.test(e)) return e;
      return rhs === "0" ? `f(x)=${lhs}` : `f(x)=(${lhs})-(${rhs})`;
    });
    return {ok: true, expr: expressions[0], commands, label: expressions[0]};
  } catch { return failure(); }
}
