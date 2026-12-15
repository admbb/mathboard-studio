/**
 * @module EquationPanel
 *
 * LaTeX equation editor with MathLive visual editing, 10-category virtual
 * keyboard, multi-line derivation mode, structured slot templates, live preview,
 * textbook normalization, compatibility warnings, and expression/favorites library.
 */

import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import {
  expressionLibrary,
  getCategories,
  filterExpressions,
  type ExpressionEntry,
} from "../plugins/equation/expressionLibrary";
import katex from "katex";
import { getTheme } from "./theme";
import MathLiveField, {
  type MathLiveFieldHandle,
} from "../../features/math/MathLiveField";
import MathKeyboard from "../../features/math/keyboard";
import MultilineEditor from "../../features/math/MultilineEditor";
import {
  addFavorite,
  checkLatexCompatibility,
  deleteFavorite,
  detectRenderMode,
  exportFavoritesJson,
  importFavoritesJson,
  listFavorites,
  listRecentFormulas,
  normalizeMathLatex,
  recordRecentFormula,
  renderFormulaPreviewHtml,
  renderFormulaSvg,
  searchFavorites,
  type FormulaFavoriteItem,
} from "../../features/math/service";
import "../../features/math/math-editor.css";

export interface EquationInsertMeta {
  style?: {
    color?: string;
    fontSize?: number;
    background?: string;
  };
  renderMode?: "inline" | "display" | "multiline";
  multilineRows?: string[];
  batch?: Array<{
    latex: string;
    svg: string;
    width: number;
    height: number;
    meta?: EquationInsertMeta;
  }>;
}

export interface EquationPanelProps {
  sourceOnly?: boolean;
  multilineMode?: boolean;
  onInsert: (
    latex: string,
    svg: string,
    width: number,
    height: number,
    meta?: EquationInsertMeta,
  ) => void;
  editingLatex?: string | null;
  onClose: () => void;
  visible: boolean;
  isDark?: boolean;
}

interface ToolbarButton {
  label: string;
  isKatex?: boolean;
  template: string;
  title: string;
}

const toolbarGroups: { name: string; buttons: ToolbarButton[] }[] = [
  {
    name: "基本结构",
    buttons: [
      { label: "\\frac{a}{b}", isKatex: true, template: "\\dfrac{◻}{◻}", title: "分数" },
      { label: "x^{n}", isKatex: true, template: "^{◻}", title: "上标" },
      { label: "x_{n}", isKatex: true, template: "_{◻}", title: "下标" },
      { label: "\\sqrt{x}", isKatex: true, template: "\\sqrt{◻}", title: "平方根" },
      { label: "\\sqrt[n]{x}", isKatex: true, template: "\\sqrt[◻]{◻}", title: "n 次方根" },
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
      { label: "\\approx", isKatex: true, template: "\\approx ", title: "约等于" },
    ],
  },
  {
    name: "微积分",
    buttons: [
      { label: "\\int", isKatex: true, template: "\\int_{◻}^{◻} ◻ \\, d◻", title: "积分" },
      { label: "\\sum", isKatex: true, template: "\\sum_{◻}^{◻} ◻", title: "求和" },
      { label: "\\prod", isKatex: true, template: "\\prod_{◻}^{◻} ◻", title: "连乘" },
      { label: "\\lim", isKatex: true, template: "\\lim_{◻ \\to ◻} ◻", title: "极限" },
      { label: "\\frac{d}{dx}", isKatex: true, template: "\\frac{d}{d◻} ◻", title: "导数" },
      { label: "\\frac{\\partial}{\\partial x}", isKatex: true, template: "\\frac{\\partial}{\\partial ◻} ◻", title: "偏导数" },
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
      { label: "\\lambda", isKatex: true, template: "\\lambda", title: "兰姆达" },
      { label: "\\pi", isKatex: true, template: "\\pi", title: "派" },
      { label: "\\sigma", isKatex: true, template: "\\sigma", title: "西格玛" },
      { label: "\\omega", isKatex: true, template: "\\omega", title: "欧米伽" },
      { label: "\\Delta", isKatex: true, template: "\\Delta", title: "大写德尔塔" },
      { label: "\\Sigma", isKatex: true, template: "\\Sigma", title: "大写西格玛" },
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
      { label: "分段", isKatex: false, template: "\\begin{cases} ◻ \\\\ ◻ \\end{cases}", title: "分段函数" },
      { label: "矩阵", isKatex: false, template: "\\begin{pmatrix} ◻ & ◻ \\\\ ◻ & ◻ \\end{pmatrix}", title: "二阶矩阵" },
      { label: "\\vec{v}", isKatex: true, template: "\\vec{◻}", title: "向量" },
      { label: "\\hat{x}", isKatex: true, template: "\\hat{◻}", title: "尖帽符号" },
      { label: "\\bar{x}", isKatex: true, template: "\\bar{◻}", title: "上划线" },
      { label: "\\dot{x}", isKatex: true, template: "\\dot{◻}", title: "上加点" },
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

const COLOR_SWATCHES = ["#172637", "#205fc9", "#cb3547", "#178663", "#854ec0"];

export function EquationPanel({
  sourceOnly,
  multilineMode = false,
  onInsert,
  editingLatex,
  onClose,
  visible,
  isDark = false,
}: EquationPanelProps) {
  const [latex, setLatex] = useState(editingLatex ?? "");
  const [showLibrary, setShowLibrary] = useState(false);
  const [showKbd, setShowKbd] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [favs, setFavs] = useState<FormulaFavoriteItem[]>(() => listFavorites());
  const [recents, setRecents] = useState<string[]>(() => listRecentFormulas());
  const [favName, setFavName] = useState("");
  const [multilineRows, setMultilineRows] = useState<string[]>([]);
  const [color, setColor] = useState("#172637");
  const [fontSize, setFontSize] = useState(20);
  const [background, setBackground] = useState("transparent");
  const [statusMsg, setStatusMsg] = useState("");
  const [structure, setStructure] = useState<{
    title: string;
    parts: string[];
    values: string[];
    prefix: string;
    suffix: string;
  } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mlRef = useRef<MathLiveFieldHandle>(null);
  const t = useMemo(() => getTheme(isDark), [isDark]);

  useEffect(() => {
    if (editingLatex !== undefined && editingLatex !== null) {
      setStructure(null);
      setLatex(editingLatex);
      setShowLibrary(false);
    }
  }, [editingLatex]);

  const compat = useMemo(() => {
    if (!latex.trim()) return { valid: false, errors: [], warnings: [] };
    return checkLatexCompatibility(latex);
  }, [latex]);

  const validationError = useMemo(() => {
    if (!latex.trim()) return null;
    return compat.errors[0] || null;
  }, [latex, compat]);

  const previewHtml = useMemo(() => {
    if (!latex.trim() || validationError) return "";
    return renderFormulaPreviewHtml(latex);
  }, [latex, validationError]);

  const categories = useMemo(() => getCategories(), []);
  const filteredExpressions = useMemo(
    () =>
      filterExpressions(selectedCategory || undefined, searchTerm || undefined),
    [selectedCategory, searchTerm],
  );
  const filteredFavs = useMemo(
    () => searchFavorites(searchTerm, ""),
    [searchTerm, favs],
  );

  const insertAtCursor = useCallback(
    ({ template, title }: ToolbarButton) => {
      const textarea = textareaRef.current;
      if (!textarea) {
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
      let insert = template;
      if (selected) {
        insert = insert.replace("◻", () => selected);
      }
      const cursorPlaceholder = insert.indexOf("◻");
      insert = insert.replace(/◻/g, "");

      const newLatex =
        latex.substring(0, start) + insert + latex.substring(end);
      setLatex(newLatex);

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
    const style = { color, fontSize, background };
    const result = renderFormulaSvg(latex, style);
    recordRecentFormula(latex);
    setRecents(listRecentFormulas());
    onInsert(latex, result.svg, result.width, result.height, {
      style,
      renderMode: multilineMode ? "multiline" : detectRenderMode(latex),
      multilineRows: multilineMode ? multilineRows : undefined,
    });
  }, [latex, validationError, color, fontSize, background, multilineMode, multilineRows, onInsert]);

  const handleBatchInsert = useCallback(() => {
    const lines = latex
      .split(/\r?\n|;/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return;
    const style = { color, fontSize, background };
    const items: NonNullable<EquationInsertMeta["batch"]> = [];
    for (const line of lines) {
      const check = checkLatexCompatibility(line);
      if (!check.valid) {
        setStatusMsg(`批量第 ${items.length + 1} 条有误：${check.errors[0] || ""}`);
        return;
      }
      const r = renderFormulaSvg(line, style);
      items.push({
        latex: line,
        svg: r.svg,
        width: r.width,
        height: r.height,
        meta: { style, renderMode: detectRenderMode(line) },
      });
    }
    if (items.length === 1) {
      onInsert(items[0].latex, items[0].svg, items[0].width, items[0].height, items[0].meta);
      return;
    }
    onInsert(items[0].latex, items[0].svg, items[0].width, items[0].height, {
      ...items[0].meta,
      batch: items,
    });
  }, [latex, color, fontSize, background, onInsert]);

  const handleExpressionClick = useCallback((entry: { latex: string }) => {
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
      onKeyDown={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
    >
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
          公式库 ({expressionLibrary.length + favs.length})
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
              placeholder="搜索公式或收藏…"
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
          <div style={{ display: "flex", gap: 6, padding: "6px 14px" }}>
            <button
              type="button"
              className="mb-v2-mini-btn"
              onClick={() => {
                const blob = new Blob([exportFavoritesJson()], {
                  type: "application/json",
                });
                const a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = "MathBoard-formula-favorites.json";
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 15000);
              }}
            >
              导出收藏
            </button>
            <button
              type="button"
              className="mb-v2-mini-btn"
              onClick={() => {
                const picker = document.createElement("input");
                picker.type = "file";
                picker.accept = ".json,application/json";
                picker.onchange = async () => {
                  const f = picker.files?.[0];
                  if (!f) return;
                  try {
                    const res = importFavoritesJson(await f.text(), "merge");
                    setFavs(listFavorites());
                    setStatusMsg(`已导入 ${res.imported} 条收藏公式`);
                  } catch (e: any) {
                    setStatusMsg(e?.message || "导入失败");
                  }
                };
                picker.click();
              }}
            >
              导入收藏
            </button>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: "6px 10px" }}>
            {filteredFavs.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 10, color: t.textFaint, padding: "2px 8px" }}>
                  我的收藏 ({filteredFavs.length})
                </div>
                {filteredFavs.map((entry) => (
                  <div
                    key={entry.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 4,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleExpressionClick(entry)}
                      title={entry.latex}
                      style={{
                        flex: 1,
                        display: "flex",
                        flexDirection: "column",
                        gap: 2,
                        padding: "6px 10px",
                        border: "none",
                        borderRadius: 6,
                        background: "none",
                        cursor: "pointer",
                        textAlign: "left",
                      }}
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
                        [{entry.category}] {entry.label}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteFavorite(entry.id);
                        setFavs(listFavorites());
                      }}
                      style={{
                        fontSize: 11,
                        border: "none",
                        background: "none",
                        color: t.textFaint,
                        cursor: "pointer",
                      }}
                    >
                      删
                    </button>
                  </div>
                ))}
              </div>
            )}
            {recents.length > 0 && (
              <div style={{ padding: "4px 8px", fontSize: 10, color: t.textFaint }}>
                最近使用 ({recents.length})
              </div>
            )}
            {filteredExpressions.map((entry: ExpressionEntry, i: number) => (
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
          {!sourceOnly && !multilineMode && (
            <MathLiveField
              ref={mlRef}
              value={latex}
              onChange={(v) => {
                setStructure(null);
                setLatex(v);
              }}
              onSubmit={handleInsert}
            />
          )}

          {multilineMode && (
            <MultilineEditor
              latex={latex}
              onChange={(next, rows) => {
                setStructure(null);
                setLatex(next);
                setMultilineRows(rows);
              }}
            />
          )}

          {/* ── Visual Toolbar (Preserves fields.cjs title=分数 selector) ── */}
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

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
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
            <div style={{ display: "flex", gap: 4 }}>
              <button
                type="button"
                className="mb-v2-mini-btn"
                onClick={() => setShowKbd((v) => !v)}
              >
                {showKbd ? "收起 10 类键盘" : "10 类数学键盘"}
              </button>
              <button
                type="button"
                className="mb-v2-mini-btn"
                disabled={!latex.trim()}
                onClick={() => setLatex((v) => normalizeMathLatex(v, true))}
              >
                规范排版
              </button>
            </div>
          </div>

          <textarea
            ref={textareaRef}
            value={latex}
            onChange={(e) => {
              setStructure(null);
              setLatex(e.target.value);
            }}
            placeholder={"输入 LaTeX，或点击上方工具栏/数学键盘插入符号"}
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

          {showKbd && (
            <MathKeyboard
              compact
              favorites={favs}
              onInsert={(snip) => {
                if (!sourceOnly && !multilineMode && mlRef.current) {
                  mlRef.current.insertSnippet(snip);
                } else {
                  insertAtCursor({ label: "", template: snip, title: "符号" });
                }
              }}
            />
          )}

          <div className="mb-v2-style-bar">
            {COLOR_SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`公式颜色 ${c}`}
                style={{
                  width: 18,
                  height: 18,
                  minWidth: 18,
                  minHeight: 18,
                  borderRadius: "50%",
                  background: c,
                  border: color === c ? "2px solid #2f6fe4" : "1px solid #cbd7e8",
                }}
                onClick={() => setColor(c)}
              />
            ))}
            <select
              aria-label="字号"
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
              style={{ fontSize: 11 }}
            >
              <option value={16}>16px</option>
              <option value={20}>20px</option>
              <option value={26}>26px</option>
              <option value={32}>32px</option>
            </select>
            <input
              type="text"
              placeholder="收藏名"
              value={favName}
              onChange={(e) => setFavName(e.target.value)}
              style={{ width: 80, padding: "2px 6px", fontSize: 11 }}
            />
            <button
              type="button"
              className="mb-v2-mini-btn"
              disabled={!latex.trim()}
              onClick={() => {
                addFavorite({
                  label: favName || latex.slice(0, 18),
                  category: "自定义",
                  latex,
                });
                setFavs(listFavorites());
                setFavName("");
                setStatusMsg("已加入收藏");
              }}
            >
              收藏
            </button>
          </div>

          {compat.warnings.length > 0 && (
            <div className="mb-v2-compat-warn">
              {compat.warnings.map((w, i) => (
                <div key={i}>兼容提示：{w}</div>
              ))}
            </div>
          )}

          {statusMsg && (
            <div style={{ fontSize: 11, color: t.accent }}>{statusMsg}</div>
          )}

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
                  backgroundColor:
                    background !== "transparent" ? background : t.bgElevated,
                  borderRadius: 6,
                  textAlign: "center",
                  minHeight: 50,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: `1px solid ${t.borderLight}`,
                  color,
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
              type="button"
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
            {/[\n;]/.test(latex) && (
              <button
                type="button"
                className="mb-v2-mini-btn"
                onClick={handleBatchInsert}
              >
                批量插入
              </button>
            )}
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
