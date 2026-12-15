import React, { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from "lucide-react";

export function parseMultilineLatex(latex: string): {
  rows: string[];
  aligned: boolean;
} {
  const src = String(latex || "").trim();
  if (!src) return { rows: ["", ""], aligned: true };
  const alignedMatch = /^\\begin\{aligned\*?\}([\s\S]*)\\end\{aligned\*?\}$/.exec(
    src,
  );
  const body = alignedMatch ? alignedMatch[1].trim() : src;
  const splitRows = body
    .split(/\\\\/)
    .map((line) => line.replace(/^&\s*/, "").replace(/\s*&\s*=/g, " = ").trim());
  if (!splitRows.length) return { rows: [""], aligned: !!alignedMatch };
  return {
    rows: splitRows.length === 1 ? [splitRows[0], ""] : splitRows,
    aligned: alignedMatch ? true : true,
  };
}

export function buildMultilineLatex(rows: string[], aligned = true): string {
  const nonEmpty = rows.map((r) => String(r || "").trim()).filter(Boolean);
  if (!nonEmpty.length) return "";
  if (nonEmpty.length === 1 && !aligned) return nonEmpty[0];
  const formatted = nonEmpty.map((row) => {
    if (!aligned) return row;
    if (row.includes("&")) return row;
    const eqIdx = row.indexOf("=");
    if (eqIdx >= 0) {
      return `${row.slice(0, eqIdx).trimEnd()} &=${row.slice(eqIdx + 1)}`;
    }
    return `& ${row}`;
  });
  return `\\begin{aligned}\n${formatted.join(" \\\\\n")}\n\\end{aligned}`;
}

export interface MultilineEditorProps {
  latex: string;
  onChange: (nextLatex: string, rows: string[]) => void;
  onSelectRowIndex?: (idx: number) => void;
}

export default function MultilineEditor({
  latex,
  onChange,
  onSelectRowIndex,
}: MultilineEditorProps) {
  const parsed = parseMultilineLatex(latex);
  const [rows, setRows] = useState<string[]>(parsed.rows);
  const [aligned, setAligned] = useState<boolean>(parsed.aligned);
  const [activeRow, setActiveRow] = useState(0);

  useEffect(() => {
    const built = buildMultilineLatex(rows, aligned);
    if (latex.trim() && built.trim() !== latex.trim() && !/\\begin\{aligned\}/.test(latex)) {
      const reparsed = parseMultilineLatex(latex);
      setRows(reparsed.rows);
    }
  }, [latex]);

  function commit(nextRows: string[], nextAligned = aligned) {
    setRows(nextRows);
    setAligned(nextAligned);
    onChange(buildMultilineLatex(nextRows, nextAligned), nextRows);
  }

  return (
    <div
      className="mb-v2-multiline"
      onKeyDown={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
    >
      <div className="mb-v2-multiline-head">
        <span>多行推导步骤 ({rows.length} 行)</span>
        <label className="mb-v2-align-toggle">
          <input
            type="checkbox"
            checked={aligned}
            onChange={(e) => commit(rows, e.target.checked)}
          />
          等号对齐 (=)
        </label>
        <button
          type="button"
          className="mb-v2-mini-btn"
          onClick={() => {
            const next = [...rows, ""];
            commit(next);
            setActiveRow(next.length - 1);
            onSelectRowIndex?.(next.length - 1);
          }}
        >
          <Plus size={13} /> 添加一行
        </button>
      </div>
      <div className="mb-v2-multiline-rows">
        {rows.map((row, i) => (
          <div
            key={i}
            className={`mb-v2-multiline-row${activeRow === i ? " active" : ""}`}
          >
            <span className="mb-v2-row-idx">{i + 1}</span>
            <input
              type="text"
              aria-label={`推导第 ${i + 1} 行`}
              placeholder={i === 0 ? "如：x^2 - 5x + 6 = 0" : "如：(x - 2)(x - 3) = 0"}
              value={row}
              onFocus={() => {
                setActiveRow(i);
                onSelectRowIndex?.(i);
              }}
              onChange={(e) => {
                const next = rows.slice();
                next[i] = e.target.value;
                commit(next);
              }}
            />
            <button
              type="button"
              title="上移"
              aria-label={`上移第 ${i + 1} 行`}
              disabled={i === 0}
              onClick={() => {
                const next = rows.slice();
                [next[i - 1], next[i]] = [next[i], next[i - 1]];
                commit(next);
              }}
            >
              <ArrowUp size={13} />
            </button>
            <button
              type="button"
              title="下移"
              aria-label={`下移第 ${i + 1} 行`}
              disabled={i === rows.length - 1}
              onClick={() => {
                const next = rows.slice();
                [next[i], next[i + 1]] = [next[i + 1], next[i]];
                commit(next);
              }}
            >
              <ArrowDown size={13} />
            </button>
            <button
              type="button"
              title="复制行"
              aria-label={`复制第 ${i + 1} 行`}
              onClick={() => {
                const next = rows.slice();
                next.splice(i + 1, 0, row);
                commit(next);
              }}
            >
              <Copy size={13} />
            </button>
            <button
              type="button"
              title="删除行"
              aria-label={`删除第 ${i + 1} 行`}
              disabled={rows.length <= 1}
              onClick={() => {
                const next = rows.filter((_, idx) => idx !== i);
                commit(next.length ? next : [""]);
              }}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
