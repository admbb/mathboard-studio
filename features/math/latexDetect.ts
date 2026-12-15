export interface DetectedLatexResult {
  matched: boolean;
  latex: string;
  raw: string;
  reason?: string;
}

const LATEX_CMD_RE =
  /\\(?:frac|dfrac|tfrac|sqrt|sum|prod|int|iint|oint|lim|sin|cos|tan|cot|ln|log|alpha|beta|gamma|delta|Delta|theta|lambda|pi|sigma|Sigma|omega|infty|pm|leq|geq|neq|approx|vec|hat|bar|left|right|begin|cdot|times|div|forall|exists|subset|subseteq|cup|cap|mathbb|text|mathrm)\b/;

export function detectPastedLatex(input: string): DetectedLatexResult {
  const raw = String(input || "").trim();
  if (!raw || raw.length > 10000) {
    return { matched: false, latex: "", raw };
  }

  // $$ ... $$
  if (raw.startsWith("$$") && raw.endsWith("$$") && raw.length > 4) {
    const inner = raw.slice(2, -2).trim();
    if (inner) {
      return { matched: true, latex: inner, raw, reason: "delimited_block" };
    }
  }
  // \[ ... \]
  if (raw.startsWith("\\[") && raw.endsWith("\\]") && raw.length > 4) {
    const inner = raw.slice(2, -2).trim();
    if (inner) {
      return { matched: true, latex: inner, raw, reason: "delimited_bracket" };
    }
  }
  // \( ... \)
  if (raw.startsWith("\\(") && raw.endsWith("\\)") && raw.length > 4) {
    const inner = raw.slice(2, -2).trim();
    if (inner) {
      return { matched: true, latex: inner, raw, reason: "delimited_paren" };
    }
  }
  // $ ... $ (single formula without internal newlines)
  if (
    raw.startsWith("$") &&
    raw.endsWith("$") &&
    raw.length > 2 &&
    raw.indexOf("$", 1) === raw.length - 1
  ) {
    const inner = raw.slice(1, -1).trim();
    if (inner) {
      return { matched: true, latex: inner, raw, reason: "delimited_inline" };
    }
  }
  // Bare LaTeX containing recognized mathematical commands
  if (LATEX_CMD_RE.test(raw)) {
    return { matched: true, latex: raw, raw, reason: "latex_command" };
  }

  return { matched: false, latex: "", raw };
}
