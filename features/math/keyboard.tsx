import React, { useMemo, useState } from "react";
import { renderFormulaPreviewHtml, FormulaFavoriteItem } from "./service";

export interface KeyboardKey {
  label: string;
  latex: string;
  title?: string;
  isKatex?: boolean;
}

export interface KeyboardCategory {
  name: string;
  keys: KeyboardKey[];
}

export const MATH_KEYBOARD_CATEGORIES: KeyboardCategory[] = [
  {
    name: "基础",
    keys: [
      { label: "+", latex: "+" },
      { label: "-", latex: "-" },
      { label: "×", latex: "\\times " },
      { label: "÷", latex: "\\div " },
      { label: "=", latex: "=" },
      { label: "≠", latex: "\\neq " },
      { label: "≈", latex: "\\approx " },
      { label: "±", latex: "\\pm " },
      { label: "≤", latex: "\\leq " },
      { label: "≥", latex: "\\geq " },
      { label: "()", latex: "\\left( ◻ \\right)", title: "括号" },
      { label: "[]", latex: "\\left[ ◻ \\right]", title: "中括号" },
      { label: "a/b", latex: "\\dfrac{◻}{◻}", title: "分数" },
      { label: "xⁿ", latex: "^{◻}", title: "上标/指数" },
      { label: "xₙ", latex: "_{◻}", title: "下标" },
      { label: "√", latex: "\\sqrt{◻}", title: "平方根" },
    ],
  },
  {
    name: "分数",
    keys: [
      { label: "\\dfrac{a}{b}", latex: "\\dfrac{◻}{◻}", title: "标准分式", isKatex: true },
      { label: "\\tfrac{a}{b}", latex: "\\tfrac{◻}{◻}", title: "行内分式", isKatex: true },
      { label: "1\\tfrac{1}{2}", latex: "◻\\mkern 2mu\\dfrac{◻}{◻}", title: "带分数", isKatex: true },
      { label: "连分式", latex: "◻+\\dfrac{◻}{◻+\\dfrac{◻}{◻}}", title: "连分式" },
      { label: ":", latex: ":", title: "比号" },
      { label: "%", latex: "\\%", title: "百分号" },
      { label: "‰", latex: "\\text{‰}", title: "千分号" },
      { label: "\\cdot", latex: "\\cdot ", title: "点乘", isKatex: true },
      { label: "\\propto", latex: "\\propto ", title: "正比于", isKatex: true },
    ],
  },
  {
    name: "代数",
    keys: [
      { label: "x^2", latex: "x^2", isKatex: true },
      { label: "x^n", latex: "x^{◻}", isKatex: true },
      { label: "\\sqrt[n]{x}", latex: "\\sqrt[◻]{◻}", title: "n 次方根", isKatex: true },
      { label: "|x|", latex: "\\left| ◻ \\right|", title: "绝对值", isKatex: true },
      { label: "\\Delta", latex: "\\Delta", title: "判别式", isKatex: true },
      { label: "分段", latex: "\\begin{cases} ◻, & ◻ \\\\ ◻, & ◻ \\end{cases}", title: "分段/方程组" },
      { label: "矩阵2×2", latex: "\\begin{pmatrix} ◻ & ◻ \\\\ ◻ & ◻ \\end{pmatrix}", title: "二阶矩阵" },
      { label: "行列式", latex: "\\begin{vmatrix} ◻ & ◻ \\\\ ◻ & ◻ \\end{vmatrix}", title: "二阶行列式" },
      { label: "\\sum", latex: "\\sum_{i=1}^{n} ◻", title: "求和", isKatex: true },
      { label: "\\prod", latex: "\\prod_{i=1}^{n} ◻", title: "连乘", isKatex: true },
      { label: "\\because", latex: "\\because ", title: "因为", isKatex: true },
      { label: "\\therefore", latex: "\\therefore ", title: "所以", isKatex: true },
    ],
  },
  {
    name: "几何",
    keys: [
      { label: "\\triangle", latex: "\\triangle ", title: "三角形", isKatex: true },
      { label: "\\angle", latex: "\\angle ", title: "角", isKatex: true },
      { label: "^\\circ", latex: "^{\\circ}", title: "度", isKatex: true },
      { label: "\\perp", latex: "\\perp ", title: "垂直", isKatex: true },
      { label: "\\parallel", latex: "\\parallel ", title: "平行", isKatex: true },
      { label: "\\cong", latex: "\\cong ", title: "全等", isKatex: true },
      { label: "\\sim", latex: "\\sim ", title: "相似", isKatex: true },
      { label: "\\vec{AB}", latex: "\\vec{◻}", title: "向量", isKatex: true },
      { label: "\\overrightarrow{AB}", latex: "\\overrightarrow{◻}", title: "有向线段", isKatex: true },
      { label: "\\odot", latex: "\\odot ", title: "圆", isKatex: true },
      { label: "\\pi", latex: "\\pi", title: "圆周率", isKatex: true },
    ],
  },
  {
    name: "三角",
    keys: [
      { label: "\\sin", latex: "\\sin(◻)", isKatex: true },
      { label: "\\cos", latex: "\\cos(◻)", isKatex: true },
      { label: "\\tan", latex: "\\tan(◻)", isKatex: true },
      { label: "\\cot", latex: "\\cot(◻)", isKatex: true },
      { label: "\\arcsin", latex: "\\arcsin(◻)", isKatex: true },
      { label: "\\arccos", latex: "\\arccos(◻)", isKatex: true },
      { label: "\\arctan", latex: "\\arctan(◻)", isKatex: true },
      { label: "\\alpha", latex: "\\alpha", isKatex: true },
      { label: "\\beta", latex: "\\beta", isKatex: true },
      { label: "\\gamma", latex: "\\gamma", isKatex: true },
      { label: "\\theta", latex: "\\theta", isKatex: true },
      { label: "\\omega", latex: "\\omega", isKatex: true },
    ],
  },
  {
    name: "集合",
    keys: [
      { label: "\\in", latex: "\\in ", isKatex: true },
      { label: "\\notin", latex: "\\notin ", isKatex: true },
      { label: "\\subset", latex: "\\subset ", isKatex: true },
      { label: "\\subseteq", latex: "\\subseteq ", isKatex: true },
      { label: "\\cup", latex: "\\cup ", isKatex: true },
      { label: "\\cap", latex: "\\cap ", isKatex: true },
      { label: "\\varnothing", latex: "\\varnothing", title: "空集", isKatex: true },
      { label: "\\mathbb{R}", latex: "\\mathbb{R}", isKatex: true },
      { label: "\\mathbb{N}", latex: "\\mathbb{N}", isKatex: true },
      { label: "\\mathbb{Z}", latex: "\\mathbb{Z}", isKatex: true },
      { label: "\\mathbb{Q}", latex: "\\mathbb{Q}", isKatex: true },
      { label: "\\forall", latex: "\\forall ", title: "任意", isKatex: true },
      { label: "\\exists", latex: "\\exists ", title: "存在", isKatex: true },
      { label: "\\Rightarrow", latex: "\\Rightarrow ", title: "推出", isKatex: true },
      { label: "\\Leftrightarrow", latex: "\\Leftrightarrow ", title: "等价", isKatex: true },
    ],
  },
  {
    name: "函数",
    keys: [
      { label: "f(x)", latex: "f(x)", isKatex: true },
      { label: "f^{-1}(x)", latex: "f^{-1}(x)", isKatex: true },
      { label: "一次函数", latex: "y = kx + b" },
      { label: "二次函数", latex: "y = ax^2 + bx + c" },
      { label: "\\log_a x", latex: "\\log_{◻}{◻}", title: "对数", isKatex: true },
      { label: "\\ln x", latex: "\\ln(◻)", title: "自然对数", isKatex: true },
      { label: "e^x", latex: "e^{◻}", isKatex: true },
      { label: "a^x", latex: "a^{◻}", isKatex: true },
      { label: "[a,b]", latex: "[◻, ◻]", title: "闭区间" },
      { label: "(a,b)", latex: "(◻, ◻)", title: "开区间" },
      { label: "\\{x\\mid\\}", latex: "\\{x \\mid ◻\\}", title: "描述法集合", isKatex: true },
    ],
  },
  {
    name: "微积分",
    keys: [
      { label: "\\lim", latex: "\\lim_{x \\to ◻} ◻", title: "极限", isKatex: true },
      { label: "f'(x)", latex: "f'(x)", title: "一阶导", isKatex: true },
      { label: "\\dfrac{dy}{dx}", latex: "\\dfrac{d◻}{d◻}", title: "微商", isKatex: true },
      { label: "\\dfrac{\\partial f}{\\partial x}", latex: "\\dfrac{\\partial ◻}{\\partial ◻}", title: "偏导数", isKatex: true },
      { label: "\\int", latex: "\\int ◻ \\, dx", title: "不定积分", isKatex: true },
      { label: "\\int_a^b", latex: "\\int_{◻}^{◻} ◻ \\, dx", title: "定积分", isKatex: true },
      { label: "\\oint", latex: "\\oint ◻ \\, ds", title: "闭合积分", isKatex: true },
      { label: "\\infty", latex: "\\infty", title: "无穷", isKatex: true },
      { label: "\\to", latex: "\\to ", title: "趋近于", isKatex: true },
      { label: "\\nabla", latex: "\\nabla ", title: "梯度", isKatex: true },
    ],
  },
  {
    name: "统计",
    keys: [
      { label: "\\bar{x}", latex: "\\bar{x}", title: "样本均值", isKatex: true },
      { label: "s^2", latex: "s^2", title: "样本方差", isKatex: true },
      { label: "\\sigma", latex: "\\sigma", title: "标准差", isKatex: true },
      { label: "P(A)", latex: "P(◻)", title: "概率", isKatex: true },
      { label: "C_n^m", latex: "C_{◻}^{◻}", title: "组合数", isKatex: true },
      { label: "A_n^m", latex: "A_{◻}^{◻}", title: "排列数", isKatex: true },
      { label: "n!", latex: "n!", title: "阶乘" },
      { label: "E(X)", latex: "E(◻)", title: "数学期望", isKatex: true },
      { label: "D(X)", latex: "D(◻)", title: "方差", isKatex: true },
      { label: "\\mu", latex: "\\mu", isKatex: true },
    ],
  },
  {
    name: "自定义收藏",
    keys: [],
  },
];

export interface MathKeyboardProps {
  onInsert: (latex: string) => void;
  favorites?: FormulaFavoriteItem[];
  compact?: boolean;
}

export default function MathKeyboard({
  onInsert,
  favorites = [],
  compact = false,
}: MathKeyboardProps) {
  const [activeCat, setActiveCat] = useState("基础");

  const activeCategory = useMemo(
    () =>
      MATH_KEYBOARD_CATEGORIES.find((c) => c.name === activeCat) ||
      MATH_KEYBOARD_CATEGORIES[0],
    [activeCat],
  );

  return (
    <div
      className={`mb-v2-kbd${compact ? " compact" : ""}`}
      role="region"
      aria-label="数学专用虚拟键盘"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="mb-v2-kbd-tabs" role="tablist" aria-label="数学符号分类">
        {MATH_KEYBOARD_CATEGORIES.map((cat) => (
          <button
            key={cat.name}
            type="button"
            role="tab"
            aria-selected={activeCat === cat.name}
            className={activeCat === cat.name ? "active" : ""}
            onClick={() => setActiveCat(cat.name)}
          >
            {cat.name}
          </button>
        ))}
      </div>
      <div className="mb-v2-kbd-grid">
        {activeCat === "自定义收藏" ? (
          favorites.length ? (
            favorites.map((fav) => (
              <button
                key={fav.id}
                type="button"
                className="mb-v2-kbd-key fav"
                title={fav.latex}
                onClick={() => onInsert(fav.latex)}
              >
                {fav.label}
              </button>
            ))
          ) : (
            <span className="mb-v2-kbd-empty">
              暂无收藏公式，点击下方“收藏当前公式”即可加入
            </span>
          )
        ) : (
          activeCategory.keys.map((k, idx) => (
            <button
              key={`${activeCategory.name}_${idx}`}
              type="button"
              className="mb-v2-kbd-key"
              title={k.title || k.latex}
              onClick={() => onInsert(k.latex)}
              dangerouslySetInnerHTML={
                k.isKatex
                  ? { __html: renderFormulaPreviewHtml(k.label) || k.label }
                  : undefined
              }
            >
              {k.isKatex ? undefined : k.label}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
