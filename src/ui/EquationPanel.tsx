/**
 * @module EquationPanel
 *
 * LaTeX equation editor with visual toolbar, live preview, and expression
 * library. Users can either type LaTeX directly or use the toolbar buttons
 * to insert common structures without knowing the syntax.
 */

import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { renderLatexToSvg, validateLatex } from "../plugins/equation/renderer";
import {
  expressionLibrary,
  getCategories,
  filterExpressions,
  type ExpressionEntry,
} from "../plugins/equation/expressionLibrary";
import katex from "katex";
import { getTheme } from "./theme";

export interface EquationPanelProps {
  sourceOnly?: boolean;
  onInsert: (latex: string, svg: string, width: number, height: number) => void;
  editingLatex?: string | null;
  onClose: () => void;
  visible: boolean;
  isDark?: boolean;
}

/** Visual toolbar button definitions */
interface ToolbarButton {
  /** Rendered label (KaTeX or plain text) */
  label: string;
  /** Whether to render label as KaTeX */
  isKatex?: boolean;
  /** LaTeX template to insert. Use ◻ as cursor placeholder. */
  template: string;
  /** Tooltip */
  title: string;
}

const toolbarGroups: { name: string; buttons: ToolbarButton[] }[] = [
  {
    name: "基本结构",
    buttons: [
      {
        label: "\\frac{a}{b}",
        isKatex: true,
        template: "\\dfrac{◻}{◻}",
        title: "分数",
      },
      { label: "x^{n}", isKatex: true, template: "^{◻}", title: "上标" },
      { label: "x_{n}", isKatex: true, template: "_{◻}", title: "下标" },
      {
        label: "\\sqrt{x}",
        isKatex: true,
        template: "\\sqrt{◻}",
        title: "平方根",
      },
      {
        label: "\\sqrt[n]{x}",
        isKatex: true,
        template: "\\sqrt[◻]{◻}",
        title: "n 次方根",
      },
      { label: "()", template: "\\left( ◻ \\right)", title: "圆括号" },
    ],
  },
  {
    name: "运算符",
    buttons: [
      { label: "\\pm", isKatex: true, template: "\\pm ", title: "正负号" },
      { label: "\\times", isKatex: true, template: "\\times ", title: "乘号" },
      { label: "\\div", isKatex: true, template: "\\div ", title: "除号" },
      { label: "\\cdot", isKatex: true, template: "\\cdot ", title: "点乘" },
      { label: "\\leq", isKatex: true, template: "\\leq ", title: "小于等于" },
      { label: "\\geq", isKatex: true, template: "\\geq ", title: "大于等于" },
      { label: "\\neq", isKatex: true, template: "\\neq ", title: "不等于" },
      {
        label: "\\approx",
        isKatex: true,
        template: "\\approx ",
        title: "约等于",
      },
    ],
  },
  {
    name: "微积分",
    buttons: [
      {
        label: "\\int",
        isKatex: true,
        template: "\\int_{◻}^{◻} ◻ \\, d◻",
        title: "积分",
      },
      {
        label: "\\sum",
        isKatex: true,
        template: "\\sum_{◻}^{◻} ◻",
        title: "求和",
      },
      {
        label: "\\prod",
        isKatex: true,
        template: "\\prod_{◻}^{◻} ◻",
        title: "连乘",
      },
      {
        label: "\\lim",
        isKatex: true,
        template: "\\lim_{◻ \\to ◻} ◻",
        title: "极限",
      },
      {
        label: "\\frac{d}{dx}",
        isKatex: true,
        template: "\\frac{d}{d◻} ◻",
        title: "导数",
      },
      {
        label: "\\frac{\\partial}{\\partial x}",
        isKatex: true,
        template: "\\frac{\\partial}{\\partial ◻} ◻",
        title: "偏导数",
      },
      { label: "\\infty", isKatex: true, template: "\\infty", title: "无穷大" },
    ],
  },
  {
    name: "希腊字母",
    buttons: [
      { label: "\\alpha", isKatex: true, template: "\\alpha", title: "阿尔法" },
      { label: "\\beta", isKatex: true, template: "\\beta", title: "贝塔" },
      { label: "\\gamma", isKatex: true, template: "\\gamma", title: "伽马" },
      { label: "\\delta", isKatex: true, template: "\\delta", title: "德尔塔" },
      { label: "\\theta", isKatex: true, template: "\\theta", title: "西塔" },
      {
        label: "\\lambda",
        isKatex: true,
        template: "\\lambda",
        title: "兰姆达",
      },
      { label: "\\pi", isKatex: true, template: "\\pi", title: "派" },
      { label: "\\sigma", isKatex: true, template: "\\sigma", title: "西格玛" },
      { label: "\\omega", isKatex: true, template: "\\omega", title: "欧米伽" },
      {
        label: "\\Delta",
        isKatex: true,
        template: "\\Delta",
        title: "大写德尔塔",
      },
      {
        label: "\\Sigma",
        isKatex: true,
        template: "\\Sigma",
        title: "大写西格玛",
      },
    ],
  },
  {
    name: "三角函数与对数",
    buttons: [
      { label: "\\sin", isKatex: true, template: "\\sin(◻)", title: "正弦" },
      { label: "\\cos", isKatex: true, template: "\\cos(◻)", title: "余弦" },
      { label: "\\tan", isKatex: true, template: "\\tan(◻)", title: "正切" },
      { label: "\\log", isKatex: true, template: "\\log(◻)", title: "对数" },
      { label: "\\ln", isKatex: true, template: "\\ln(◻)", title: "自然对数" },
    ],
  },
  {
    name: "排版与标记",
    buttons: [
      {
        label: "分段",
        isKatex: false,
        template: "\\begin{cases} ◻ \\\\ ◻ \\end{cases}",
        title: "分段函数",
      },
      {
        label: "矩阵",
        isKatex: false,
        template: "\\begin{pmatrix} ◻ & ◻ \\\\ ◻ & ◻ \\end{pmatrix}",
        title: "二阶矩阵",
      },
      {
        label: "\\vec{v}",
        isKatex: true,
        template: "\\vec{◻}",
        title: "向量",
      },
      {
        label: "\\hat{x}",
        isKatex: true,
        template: "\\hat{◻}",
        title: "尖帽符号",
      },
      {
        label: "\\bar{x}",
        isKatex: true,
        template: "\\bar{◻}",
        title: "上划线",
      },
      {
        label: "\\dot{x}",
        isKatex: true,
        template: "\\dot{◻}",
        title: "上加点",
      },
    ],
  },
];

const slotNames: Record<string, string[]> = {
  分数: ["分子", "分母"],
  上标: ["指数"],
  下标: ["下标"],
  平方根: ["被开方数"],
  "n 次方根": ["根指数", "被开方数"],
  积分: ["下限", "上限", "被积函数", "变量"],
  求和: ["起始条件", "上限", "通项"],
  连乘: ["起始条件", "上限", "通项"],
  极限: ["变量", "趋近值", "表达式"],
  导数: ["变量", "函数"],
  偏导数: ["变量", "函数"],
  二阶矩阵: ["第一行第一列", "第一行第二列", "第二行第一列", "第二行第二列"],
};
export function EquationPanel({
  sourceOnly,
  onInsert,
  editingLatex,
  onClose,
  visible,
  isDark = false,
}: EquationPanelProps) {
  const [latex, setLatex] = useState(editingLatex ?? "");
  const [showLibrary, setShowLibrary] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [structure, setStructure] = useState<{
    title: string;
    parts: string[];
    values: string[];
    prefix: string;
    suffix: string;
  } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const t = useMemo(() => getTheme(isDark), [isDark]);

  useEffect(() => {
    if (editingLatex !== undefined && editingLatex !== null) {
      setStructure(null);
      setLatex(editingLatex);
      setShowLibrary(false);
    }
  }, [editingLatex]);

  const validationError = useMemo(() => {
    if (!latex.trim()) return null;
    return validateLatex(latex);
  }, [latex]);

  const previewHtml = useMemo(() => {
    if (!latex.trim() || validationError) return "";
    try {
      return katex.renderToString(latex, {
        displayMode: true,
        throwOnError: false,
      });
    } catch {
      return "";
    }
  }, [latex, validationError]);

  const categories = useMemo(() => getCategories(), []);
  const filteredExpressions = useMemo(
    () =>
      filterExpressions(selectedCategory || undefined, searchTerm || undefined),
    [selectedCategory, searchTerm],
  );

  /** Insert a LaTeX template at the cursor position in the textarea */
  const insertAtCursor = useCallback(
    ({ template, title }: ToolbarButton) => {
      const textarea = textareaRef.current;
      if (!textarea) {
        // No textarea, just append
        setLatex((prev) => prev + template.replace(/◻/g, ""));
        return;
      }

      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selected = latex.substring(start, end);

      const parts = template.split("◻");
      setStructure(
        parts.length > 1
          ? {
              title,
              parts,
              values: parts.slice(1).map((_, i) => (i === 0 ? selected : "")),
              prefix: latex.slice(0, start),
              suffix: latex.slice(end),
            }
          : null,
      );
      // Replace first ◻ with selected text (if any), remove remaining ◻
      let insert = template;
      if (selected) {
        insert = insert.replace("◻", () => selected);
      }
      // Find position of first remaining ◻ for cursor placement
      const cursorPlaceholder = insert.indexOf("◻");
      insert = insert.replace(/◻/g, "");

      const newLatex =
        latex.substring(0, start) + insert + latex.substring(end);
      setLatex(newLatex);

      // Place cursor at the placeholder position
      requestAnimationFrame(() => {
        if (parts.length === 1) textarea.focus();
        const cursorPos =
          cursorPlaceholder >= 0
            ? start + cursorPlaceholder
            : start + insert.length;
        textarea.setSelectionRange(cursorPos, cursorPos);
      });
    },
    [latex],
  );

  const handleInsert = useCallback(() => {
    if (!latex.trim() || validationError) return;
    const result = renderLatexToSvg(latex);
    onInsert(latex, result.svg, result.width, result.height);
  }, [latex, validationError, onInsert]);

  const handleExpressionClick = useCallback((entry: ExpressionEntry) => {
    setStructure(null);
    setLatex(entry.latex);
    setShowLibrary(false);
  }, []);

  if (!visible) return null;

  const tabStyle = (active: boolean): React.CSSProperties => ({
    flex: 1,
    padding: "9px 12px",
    border: "none",
    background: "none",
    cursor: "pointer",
    fontSize: 12,
    fontWeight: 500,
    color: active ? t.accent : t.textMuted,
    borderBottom: `2px solid ${active ? t.accent : "transparent"}`,
    transition: "all 0.15s",
  });

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        color: t.text,
      }}
    >
      {/* Sub-tabs: Editor / Library */}
      <div style={{ display: "flex", borderBottom: `1px solid ${t.border}` }}>
        <button
          type="button"
          onClick={() => setShowLibrary(false)}
          style={tabStyle(!showLibrary)}
        >
          编辑器
        </button>
        <button
          type="button"
          onClick={() => setShowLibrary(true)}
          style={tabStyle(showLibrary)}
        >
          公式库 ({expressionLibrary.length})
        </button>
      </div>

      {showLibrary ? (
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "flex",
              gap: 6,
              padding: "10px 14px",
              borderBottom: `1px solid ${t.borderLight}`,
            }}
          >
            <input
              type="text"
              placeholder="搜索公式…"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{
                flex: 1,
                padding: "7px 10px",
                border: `1px solid ${t.border}`,
                borderRadius: 6,
                fontSize: 12,
                outline: "none",
                backgroundColor: t.bgInput,
                color: t.text,
              }}
            />
            <select
              aria-label="按类别筛选"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              style={{
                padding: "7px 8px",
                border: `1px solid ${t.border}`,
                borderRadius: 6,
                fontSize: 11,
                outline: "none",
                backgroundColor: t.bgInput,
                color: t.text,
              }}
            >
              <option value="">全部</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: "6px 10px" }}>
            {filteredExpressions.map((entry, i) => (
              <button
                type="button"
                key={i}
                onClick={() => handleExpressionClick(entry)}
                title={entry.latex}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                  width: "100%",
                  padding: "8px 10px",
                  border: "none",
                  borderRadius: 6,
                  background: "none",
                  cursor: "pointer",
                  textAlign: "left",
                }}
                onMouseEnter={(e) =>
                  (e.currentTarget.style.backgroundColor = t.bgHover)
                }
                onMouseLeave={(e) =>
                  (e.currentTarget.style.backgroundColor = "transparent")
                }
              >
                <span
                  style={{ color: t.text }}
                  dangerouslySetInnerHTML={{
                    __html: katex.renderToString(entry.latex, {
                      displayMode: false,
                      throwOnError: false,
                    }),
                  }}
                />
                <span style={{ fontSize: 10, color: t.textFaint }}>
                  {entry.label}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div
          style={{
            flex: 1,
            padding: "10px 14px",
            display: "flex",
            flexDirection: "column",
            gap: 8,
            overflowY: "auto",
          }}
        >
          {/* ── Visual Toolbar ── */}
          <div
            className="mb-symbols"
            style={{ display: "flex", flexDirection: "column", gap: 6 }}
          >
            {!sourceOnly &&
              toolbarGroups.map((group) => (
                <div key={group.name}>
                  <div
                    style={{
                      fontSize: 10,
                      color: t.textFaint,
                      marginBottom: 3,
                      textTransform: "uppercase",
                      letterSpacing: "0.5px",
                    }}
                  >
                    {group.name}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 3 }}>
                    {group.buttons.map((btn, i) => (
                      <button
                        type="button"
                        key={i}
                        onClick={() => insertAtCursor(btn)}
                        title={btn.title}
                        style={{
                          padding: "4px 7px",
                          border: `1px solid ${t.borderLight}`,
                          borderRadius: 4,
                          backgroundColor: t.bgElevated,
                          color: t.text,
                          cursor: "pointer",
                          fontSize: 12,
                          fontFamily: btn.isKatex
                            ? "inherit"
                            : '"Fira Code", monospace',
                          minWidth: 28,
                          textAlign: "center",
                          transition: "border-color 0.15s",
                          lineHeight: 1.4,
                        }}
                        onMouseEnter={(e) =>
                          (e.currentTarget.style.borderColor = t.accent)
                        }
                        onMouseLeave={(e) =>
                          (e.currentTarget.style.borderColor = t.borderLight)
                        }
                        dangerouslySetInnerHTML={
                          btn.isKatex
                            ? {
                                __html: katex.renderToString(btn.label, {
                                  displayMode: false,
                                  throwOnError: false,
                                }),
                              }
                            : undefined
                        }
                      >
                        {btn.isKatex ? undefined : btn.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </div>

          {structure && !sourceOnly && (
            <fieldset className="mb-fields">
              <legend>{structure.title}</legend>
              <div
                className={
                  structure.title === "分数"
                    ? "fraction"
                    : structure.title === "二阶矩阵"
                      ? "matrix"
                      : ""
                }
              >
                {structure.values.map((v, i) => {
                  const label =
                    slotNames[structure.title]?.[i] || "第 " + (i + 1) + " 项";
                  return (
                    <input
                      key={i}
                      aria-label={label}
                      placeholder={label}
                      value={v}
                      onChange={(e) => {
                        const values = structure.values.slice();
                        values[i] = e.target.value;
                        const formula = structure.parts
                          .map((part, j) => part + (values[j] ?? ""))
                          .join("");
                        setStructure({ ...structure, values });
                        setLatex(structure.prefix + formula + structure.suffix);
                        const end = structure.prefix.length + formula.length;
                        requestAnimationFrame(() =>
                          textareaRef.current?.setSelectionRange(end, end),
                        );
                      }}
                    />
                  );
                })}
              </div>
            </fieldset>
          )}
          {/* ── LaTeX Input ── */}
          <label
            style={{
              fontSize: 11,
              fontWeight: 600,
              color: t.textMuted,
              textTransform: "uppercase",
              letterSpacing: "0.5px",
            }}
          >
            LaTeX
          </label>
          <textarea
            ref={textareaRef}
            value={latex}
            onChange={(e) => {
              setStructure(null);
              setLatex(e.target.value);
            }}
            placeholder={"输入 LaTeX，或点击上方工具栏插入符号"}
            style={{
              width: "100%",
              padding: "9px 11px",
              border: `1px solid ${t.border}`,
              borderRadius: 6,
              fontFamily: '"Fira Code", "Cascadia Code", monospace',
              fontSize: 13,
              resize: "vertical",
              outline: "none",
              lineHeight: 1.5,
              backgroundColor: t.bgInput,
              color: t.text,
            }}
            rows={3}
            spellCheck={false}
          />

          {validationError && (
            <div
              style={{
                padding: "8px 10px",
                backgroundColor: t.errorBg,
                borderRadius: 6,
                color: t.error,
                fontSize: 12,
                lineHeight: 1.4,
                border: `1px solid ${isDark ? "rgba(255,100,100,0.2)" : "#ffcccc"}`,
              }}
            >
              <strong>公式有误：</strong> {validationError}
            </div>
          )}

          {previewHtml && !validationError && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: t.textMuted,
                  textTransform: "uppercase",
                  letterSpacing: "0.5px",
                }}
              >
                预览
              </label>
              <div
                style={{
                  padding: "16px",
                  backgroundColor: t.bgElevated,
                  borderRadius: 6,
                  textAlign: "center",
                  minHeight: 50,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: `1px solid ${t.borderLight}`,
                  color: t.text,
                }}
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            </div>
          )}

          <div
            className="mb-insert"
            style={{
              display: "flex",
              gap: 8,
              paddingTop: 4,
              marginTop: "auto",
            }}
          >
            <button
              className="send-calc"
              disabled={!latex.trim()}
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent("mb-calc", { detail: { expr: latex } }),
                )
              }
            >
              计算
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{
                flex: 1,
                padding: "9px 14px",
                border: `1px solid ${t.border}`,
                borderRadius: 6,
                background: t.bg,
                cursor: "pointer",
                fontSize: 13,
                fontWeight: 500,
                color: t.textMuted,
              }}
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleInsert}
              disabled={!latex.trim() || !!validationError}
              style={{
                flex: 1,
                padding: "9px 14px",
                border: "none",
                borderRadius: 6,
                backgroundColor: t.accent,
                color: t.accentText,
                cursor: "pointer",
                fontSize: 13,
                fontWeight: 600,
                opacity: !latex.trim() || validationError ? 0.5 : 1,
              }}
            >
              {editingLatex ? "更新" : "插入"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
