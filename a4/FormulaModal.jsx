import React, { useState, useEffect, useRef } from "react";
import katex from "katex";
import { normalize } from "../normalize.cjs";
import {
  getCategories,
  filterExpressions,
} from "../src/plugins/equation/expressionLibrary";

const chipGroups = {
  常用: [
    ["分数", "\\dfrac{◻}{◻}"],
    ["根号", "\\sqrt{◻}"],
    ["n次根", "\\sqrt[◻]{◻}"],
    ["上标", "^{◻}"],
    ["下标", "_{◻}"],
    ["括号", "\\left( ◻ \\right)"],
    ["分段", "\\begin{cases} ◻, & ◻ \\\\ ◻, & ◻ \\end{cases}"],
    ["对齐", "\\begin{aligned} & ◻ = ◻ \\\\ & ◻ = ◻ \\end{cases}".replace("\\end{cases}", "\\end{aligned}")],
  ],
  微积分: [
    ["积分", "\\int_{◻}^{◻} ◻ \\, dx"],
    ["求和", "\\sum_{i=1}^{n} ◻"],
    ["连乘", "\\prod_{i=1}^{n} ◻"],
    ["极限", "\\lim_{x \\to ◻} ◻"],
    ["导数", "\\dfrac{d}{dx}"],
    ["偏导", "\\dfrac{\\partial}{\\partial x}"],
    ["无穷", "\\infty"],
  ],
  希腊符号: [
    ["α", "\\alpha "],
    ["β", "\\beta "],
    ["γ", "\\gamma "],
    ["Δ", "\\Delta "],
    ["θ", "\\theta "],
    ["λ", "\\lambda "],
    ["π", "\\pi "],
    ["Σ", "\\Sigma "],
    ["ω", "\\omega "],
  ],
  运算矩阵: [
    ["±", "\\pm "],
    ["×", "\\times "],
    ["÷", "\\div "],
    ["≤", "\\leq "],
    ["≥", "\\geq "],
    ["≠", "\\neq "],
    ["≈", "\\approx "],
    ["二阶矩阵", "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}"],
  ],
};

function MathLiveInput({ value, onChange, onFail }) {
  const host = useRef(null);
  const mfRef = useRef(null);
  useEffect(() => {
    let alive = true;
    import("mathlive")
      .then(({ MathfieldElement }) => {
        if (!alive || !host.current) return;
        MathfieldElement.fontsDirectory = null;
        MathfieldElement.soundsDirectory = null;
        const m = new MathfieldElement();
        m.mathVirtualKeyboardPolicy = "manual";
        m.value = value;
        m.setAttribute("aria-label", "可视化公式编辑");
        m.addEventListener("input", () => onChange(m.value));
        mfRef.current = m;
        host.current.replaceChildren(m);
      })
      .catch(() => onFail("可视化输入框加载失败，已保留源码模式"));
    return () => {
      alive = false;
      mfRef.current?.remove();
    };
  }, []);
  useEffect(() => {
    if (mfRef.current && mfRef.current.value !== value) {
      mfRef.current.value = value;
    }
  }, [value]);
  return <div className="a4-ml-box" ref={host}>正在加载可视化输入…</div>;
}

export default function FormulaModal({
  initial = "",
  editing = false,
  renderFormula,
  onConfirm,
  onClose,
  onCalc,
  onMer,
}) {
  const [tex, setTex] = useState(initial);
  const [tab, setTab] = useState("source");
  const [chipGroup, setChipGroup] = useState("常用");
  const [units, setUnits] = useState(true);
  const [libCat, setLibCat] = useState("");
  const [libQuery, setLibQuery] = useState("");
  const [err, setErr] = useState("");
  const inputRef = useRef(null);

  let html = "";
  let valid = false;
  if (tex.trim()) {
    try {
      html = katex.renderToString(tex, {
        displayMode: true,
        throwOnError: true,
        trust: false,
      });
      valid = true;
    } catch {}
  }

  function insertSnippet(snip) {
    const clean = snip.replaceAll("◻", "");
    const placeholderIdx = snip.indexOf("◻");
    const el = inputRef.current;
    if (tab === "source" && el) {
      const start = el.selectionStart ?? tex.length;
      const end = el.selectionEnd ?? tex.length;
      const next = tex.slice(0, start) + clean + tex.slice(end);
      setTex(next);
      setErr("");
      requestAnimationFrame(() => {
        el.focus();
        const cursor =
          placeholderIdx >= 0 ? start + placeholderIdx : start + clean.length;
        el.setSelectionRange(cursor, cursor);
      });
    } else {
      setTex((v) => (v ? v + " " + clean : clean));
      setErr("");
      setTab("source");
    }
  }

  function submit() {
    if (!valid) {
      setErr("请检查 LaTeX 语法或括号匹配");
      return;
    }
    try {
      const r = renderFormula(tex);
      onConfirm(tex, r.svg, r.width, r.height);
    } catch (e) {
      setErr(e.message || "公式排版失败");
    }
  }

  const libItems = filterExpressions(libCat || undefined, libQuery.trim() || undefined);

  return (
    <div
      className="veil"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}
    >
      <section
        className="a4-formula-modal"
        role="dialog"
        aria-label={editing ? "编辑公式" : "插入公式"}
        aria-modal="true"
      >
        <div className="row">
          <h2>{editing ? "编辑数学公式" : "插入数学公式"}</h2>
          <div className="a4-fm-tabs">
            <button
              type="button"
              aria-pressed={tab === "source"}
              onClick={() => setTab("source")}
            >
              LaTeX 源码
            </button>
            <button
              type="button"
              aria-pressed={tab === "visual"}
              onClick={() => setTab("visual")}
            >
              可视化输入
            </button>
            <button
              type="button"
              aria-pressed={tab === "library"}
              onClick={() => setTab("library")}
            >
              公式库
            </button>
            <button type="button" onClick={onClose}>
              关闭
            </button>
          </div>
        </div>

        {tab === "library" ? (
          <div className="a4-fm-lib">
            <div className="a4-fm-lib-filter">
              <input
                type="search"
                aria-label="搜索公式模板"
                placeholder="搜索定理、公式或 LaTeX…"
                value={libQuery}
                onChange={(e) => setLibQuery(e.target.value)}
              />
              <select
                aria-label="公式分类"
                value={libCat}
                onChange={(e) => setLibCat(e.target.value)}
              >
                <option value="">全部分类</option>
                {getCategories().map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="a4-fm-lib-grid">
              {libItems.map((entry) => {
                let preview = "";
                try {
                  preview = katex.renderToString(entry.latex, {
                    throwOnError: false,
                    trust: false,
                  });
                } catch {}
                return (
                  <button
                    key={entry.category + ":" + entry.label}
                    type="button"
                    className="a4-fm-lib-card"
                    onClick={() => {
                      setTex(entry.latex);
                      setErr("");
                      setTab("source");
                    }}
                  >
                    <strong>{entry.label}</strong>
                    <span dangerouslySetInnerHTML={{ __html: preview }} />
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <>
            <div className="a4-fm-chips">
              {Object.keys(chipGroups).map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={chipGroup === g}
                  onClick={() => setChipGroup(g)}
                >
                  {g}
                </button>
              ))}
            </div>
            <div className="a4-fm-chips">
              {chipGroups[chipGroup].map(([label, snip]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => insertSnippet(snip)}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === "visual" ? (
              <MathLiveInput
                value={tex}
                onChange={(v) => {
                  setTex(v);
                  setErr("");
                }}
                onFail={(m) => {
                  setTab("source");
                  setErr(m);
                }}
              />
            ) : (
              <textarea
                ref={inputRef}
                autoFocus
                aria-label="公式 LaTeX"
                rows={4}
                placeholder="例如：\\dfrac{-b \\pm \\sqrt{b^2-4ac}}{2a}"
                value={tex}
                onChange={(e) => {
                  setTex(e.target.value);
                  setErr("");
                }}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                    e.preventDefault();
                    submit();
                  }
                }}
              />
            )}

            <div className="a4-fm-bar">
              <label>
                <input
                  type="checkbox"
                  checked={units}
                  onChange={(e) => setUnits(e.target.checked)}
                />
                规范单位
              </label>
              <button
                type="button"
                disabled={!tex.trim()}
                onClick={() => setTex((v) => normalize(v, units))}
              >
                按教材规范排版
              </button>
              {onMer && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onMer();
                  }}
                >
                  手写识别
                </button>
              )}
              {onCalc && (
                <button
                  type="button"
                  disabled={!valid}
                  onClick={() => {
                    onClose();
                    onCalc(tex);
                  }}
                >
                  发送至 SymPy
                </button>
              )}
            </div>
          </>
        )}

        <div className="a4-fm-preview" aria-live="polite">
          {valid ? (
            <div dangerouslySetInnerHTML={{ __html: html }} />
          ) : tex.trim() ? (
            <small>LaTeX 命令或括号不完整</small>
          ) : (
            <small>输入、选择模板或浏览公式库以实时预览</small>
          )}
        </div>

        {err && <p className="a4-fm-err" role="alert">{err}</p>}

        <div className="a4-fm-actions">
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="primary"
            disabled={!valid}
            onClick={submit}
          >
            {editing ? "更新公式" : "插入页面"}
          </button>
        </div>
      </section>
    </div>
  );
}
