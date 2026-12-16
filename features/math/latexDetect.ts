export interface DetectedLatexResult { matched: boolean; latex: string; raw: string; reason?: string }
export interface PastedLatexBlock { kind: "math" | "text"; content: string; raw: string }
export interface PastedLatexParseResult { matched: boolean; blocks: PastedLatexBlock[]; mathCount: number; raw: string; reason?: string }

const LATEX_CMD_RE = /\\(?:frac|dfrac|tfrac|sqrt|sum|prod|int|iint|oint|lim|sin|cos|tan|cot|ln|log|alpha|beta|gamma|delta|Delta|theta|lambda|pi|sigma|Sigma|omega|infty|pm|leq|geq|neq|approx|vec|hat|bar|left|right|begin|cdot|times|div|forall|exists|subset|subseteq|cup|cap|mathbb|text|mathrm|boxed|implies|iff|therefore|because|le|ge|ne|binom|overline|underline|overrightarrow|angle|triangle|perp|parallel|cong|sim|circ|degree)\b/;

export function parsePastedLatexBlocks(input: string): PastedLatexParseResult {
  const raw = String(input || "").trim();
  const fail = (): PastedLatexParseResult => ({ matched: false, blocks: [], mathCount: 0, raw });
  if (!raw || String(input || "").length > 20000 || /^(?:https?:\/\/|[A-Za-z]:\\)/i.test(raw)) return fail();
  const blocks: PastedLatexBlock[] = [];
  let pos = 0, start = 0, mathCount = 0, explicit = false;
  const pushText = (s: string) => { const t = s.trim(); if (t) blocks.push({kind: "text", content: t, raw: t}); };
  while (pos < raw.length) {
    let open = "", close = "", inline = false;
    if (raw.startsWith("\\[", pos)) { open = "\\["; close = "\\]"; }
    else if (raw.startsWith("\\(", pos)) { open = "\\("; close = "\\)"; inline = true; }
    else if (raw.startsWith("$$", pos)) { open = close = "$$"; }
    else if (raw[pos] === "$" && (pos === 0 || raw[pos - 1] !== "\\")) { open = close = "$"; inline = true; }
    if (!open) { pos++; continue; }
    explicit = true;
    if (open === "$" && /^\$\d+(?:[.,]\d+)*(?=\s|,|$)/.test(raw.slice(pos))) { pos++; continue; }
    const end = raw.indexOf(close, pos + open.length);
    if (end < 0) { pos += open.length; continue; }
    const content = raw.slice(pos + open.length, end).trim();
    if (!content || (inline && /[\r\n]/.test(content))) { pos += open.length; continue; }
    pushText(raw.slice(start, pos));
    blocks.push({kind: "math", content, raw: raw.slice(pos, end + close.length).trim()});
    mathCount++; pos = end + close.length; start = pos;
  }
  if (mathCount) { pushText(raw.slice(start)); return { matched: true, blocks, mathCount, raw, reason: "delimited" }; }
  if (!explicit && LATEX_CMD_RE.test(raw)) return {matched: true, blocks: [{kind: "math", content: raw, raw}], mathCount: 1, raw, reason: "latex_command"};
  return fail();
}

export function detectPastedLatex(input: string): DetectedLatexResult {
  const result = parsePastedLatexBlocks(input);
  const first = result.blocks.find(block => block.kind === "math");
  if (!first) return {matched: false, latex: "", raw: result.raw};
  const reason = result.reason === "latex_command" ? "latex_command" : first.raw.startsWith("$$") ? "delimited_block" : first.raw.startsWith("\\[") ? "delimited_bracket" : first.raw.startsWith("\\(") ? "delimited_paren" : "delimited_inline";
  return {matched: true, latex: first.content, raw: result.raw, reason};
}
