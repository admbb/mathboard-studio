import React, { useState, useEffect, useRef } from "react";
import katex from "katex";
import { normalize } from "../normalize.cjs";

const templates = [
  ["分数", "\\dfrac{a}{b}"],
  ["根号", "\\sqrt{x}"],
  ["n次根", "\\sqrt[n]{x}"],
  ["上下标", "x_{1}^{2}"],
  ["积分", "\\int_{a}^{b} f(x)\\,dx"],
  ["求和", "\\sum_{i=1}^{n} a_i"],
  ["极限", "\\lim_{x \\to 0} \\dfrac{\\sin x}{x}"],
  ["矩阵", "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}"],
  ["分段", "\\begin{cases} x, & x \\ge 0 \\\\ -x, & x < 0 \\end{cases}"],
  ["对齐", "\\begin{aligned} & 2x+1=5 \\\\ & x=2 \\end{aligned}"],
];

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
}) {
  const [tex, setTex] = useState(initial);
  const [visual, setVisual] = useState(false);
  const [units, setUnits] = useState(true);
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
    const el = inputRef.current;
    if (!visual && el) {
      const start = el.selectionStart ?? tex.length;
      const end = el.selectionEnd ?? tex.length;
      const next = tex.slice(0, start) + snip + tex.slice(end);
      setTex(next);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + snip.length, start + snip.length);
      });
    } else {
      setTex((v) => (v ? v + " " + snip : snip));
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
              aria-pressed={!visual}
              onClick={() => setVisual(false)}
            >
              LaTeX 源码
            </button>
            <button
              type="button"
              aria-pressed={visual}
              onClick={() => setVisual(true)}
            >
              可视化输入
            </button>
            <button type="button" onClick={onClose}>
              关闭
            </button>
          </div>
        </div>

        <div className="a4-fm-chips">
          {templates.map(([label, snip]) => (
            <button
              key={label}
              type="button"
              onClick={() => insertSnippet(snip)}
            >
              {label}
            </button>
          ))}
        </div>

        {visual ? (
          <MathLiveInput
            value={tex}
            onChange={(v) => {
              setTex(v);
              setErr("");
            }}
            onFail={(m) => {
              setVisual(false);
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

        <div className="a4-fm-preview" aria-live="polite">
          {valid ? (
            <div dangerouslySetInnerHTML={{ __html: html }} />
          ) : tex.trim() ? (
            <small>LaTeX 命令或括号不完整</small>
          ) : (
            <small>输入或点击上方结构模板查看实时公式预览</small>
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
