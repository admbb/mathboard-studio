export interface ExpressionEntry {
  label: string;
  latex: string;
  category: string;
}

export const expressionLibrary: ExpressionEntry[] = [
  // ── Fractions ──
  { label: "普通分数", latex: "\\frac{a}{b}", category: "分数" },
  { label: "带分数", latex: "2\\frac{3}{4}", category: "分数" },
  { label: "繁分数", latex: "\\frac{\\frac{a}{b}}{\\frac{c}{d}}", category: "分数" },
  { label: "连分数", latex: "a + \\cfrac{1}{b + \\cfrac{1}{c}}", category: "分数" },

  // ── Powers & Roots ──
  { label: "平方根", latex: "\\sqrt{x}", category: "幂与根式" },
  { label: "n 次方根", latex: "\\sqrt[n]{x}", category: "幂与根式" },
  { label: "幂", latex: "x^{n}", category: "幂与根式" },
  { label: "一元二次方程求根公式", latex: "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}", category: "幂与根式" },

  // ── Algebra ──
  { label: "方程", latex: "ax + b = c", category: "代数" },
  { label: "方程组", latex: "\\begin{cases} x + y = 5 \\\\ 2x - y = 1 \\end{cases}", category: "代数" },
  { label: "不等式", latex: "x^2 - 4 \\geq 0", category: "代数" },
  { label: "绝对值", latex: "|x - a| < \\epsilon", category: "代数" },
  { label: "二项式展开", latex: "(a + b)^n = \\sum_{k=0}^{n} \\binom{n}{k} a^{n-k} b^k", category: "代数" },

  // ── Trigonometry ──
  { label: "正弦", latex: "\\sin(\\theta)", category: "三角函数" },
  { label: "余弦", latex: "\\cos(\\theta)", category: "三角函数" },
  { label: "正切", latex: "\\tan(\\theta)", category: "三角函数" },
  { label: "平方关系", latex: "\\sin^2\\theta + \\cos^2\\theta = 1", category: "三角函数" },
  { label: "余弦定理", latex: "c^2 = a^2 + b^2 - 2ab\\cos(C)", category: "三角函数" },

  // ── Calculus — Limits ──
  { label: "极限", latex: "\\lim_{x \\to a} f(x)", category: "微积分" },
  { label: "无穷远处的极限", latex: "\\lim_{x \\to \\infty} \\frac{1}{x} = 0", category: "微积分" },

  // ── Calculus — Derivatives ──
  { label: "导数", latex: "\\frac{df}{dx}", category: "微积分" },
  { label: "二阶导数", latex: "\\frac{d^2f}{dx^2}", category: "微积分" },
  { label: "偏导数", latex: "\\frac{\\partial f}{\\partial x}", category: "微积分" },
  { label: "链式法则", latex: "\\frac{dy}{dx} = \\frac{dy}{du} \\cdot \\frac{du}{dx}", category: "微积分" },

  // ── Calculus — Integrals ──
  { label: "不定积分", latex: "\\int f(x)\\,dx", category: "微积分" },
  { label: "定积分", latex: "\\int_{a}^{b} f(x)\\,dx", category: "微积分" },
  { label: "二重积分", latex: "\\iint_D f(x,y)\\,dA", category: "微积分" },

  // ── Summation & Series ──
  { label: "求和", latex: "\\sum_{i=1}^{n} a_i", category: "求和与连乘" },
  { label: "连乘", latex: "\\prod_{i=1}^{n} a_i", category: "求和与连乘" },
  { label: "等比级数", latex: "\\sum_{k=0}^{\\infty} ar^k = \\frac{a}{1-r}", category: "求和与连乘" },

  // ── Matrices ──
  { label: "二阶矩阵", latex: "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}", category: "矩阵" },
  { label: "三阶矩阵", latex: "\\begin{pmatrix} a & b & c \\\\ d & e & f \\\\ g & h & i \\end{pmatrix}", category: "矩阵" },
  { label: "行列式", latex: "\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix} = ad - bc", category: "矩阵" },

  // ── Greek Letters ──
  { label: "阿尔法、贝塔、伽马", latex: "\\alpha, \\beta, \\gamma", category: "希腊字母" },
  { label: "圆周率", latex: "\\pi \\approx 3.14159", category: "希腊字母" },
  { label: "西格玛、德尔塔", latex: "\\Sigma, \\Delta, \\Omega", category: "希腊字母" },

  // ── Geometry ──
  { label: "角", latex: "\\angle ABC = 90°", category: "几何" },
  { label: "三角形面积", latex: "A = \\frac{1}{2}bh", category: "几何" },
  { label: "圆面积", latex: "A = \\pi r^2", category: "几何" },
  { label: "勾股定理", latex: "a^2 + b^2 = c^2", category: "几何" },
];

/** Get all unique categories from the expression library */
export function getCategories(): string[] {
  return [...new Set(expressionLibrary.map((e) => e.category))];
}

/** Filter expressions by category and/or search term */
export function filterExpressions(
  category?: string,
  search?: string
): ExpressionEntry[] {
  let results = expressionLibrary;

  if (category) {
    results = results.filter((e) => e.category === category);
  }

  if (search) {
    const lower = search.toLowerCase();
    results = results.filter(
      (e) =>
        e.label.toLowerCase().includes(lower) ||
        e.latex.toLowerCase().includes(lower) ||
        e.category.toLowerCase().includes(lower)
    );
  }

  return results;
}
