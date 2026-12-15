import re
import sympy as m
from grammar import Parser, check, REL
from sympy.solvers.inequalities import solve_univariate_inequality

DOM = {
    "real": m.S.Reals,
    "positive": m.Interval.open(0, m.oo),
    "nonnegative": m.Interval(0, m.oo),
    "integer": m.S.Integers,
    "complex": m.S.Complexes,
}
RELATIONS = {"<", ">", "<=", ">=", "!="}


class Unknown(Exception):
    pass


def restrict(guards, x, domain):
    for c in guards:
        if c.free_symbols - {x}:
            raise Unknown("条件含其他参数，请先指定数值")
        if isinstance(c, m.Unequality):
            zeros = m.solveset(c.lhs - c.rhs, x, domain=domain)
            domain -= zeros
        else:
            domain = domain.intersect(
                solve_univariate_inequality(c, x, relational=False)
            )
        if domain.has(m.ConditionSet):
            raise Unknown("无法完整确定定义域")
    return domain


def solve(row, x, base):
    a, op, b, guards = row
    check(
        not ((a.free_symbols | b.free_symbols) - {x}),
        "请选择正确的未知数，或使用方程组",
    )
    domain = restrict(guards, x, base)
    if op in RELATIONS:
        check(base != m.S.Complexes or op == "!=", "复数不能比较大小")
        if op == "!=":
            sol = domain - m.solveset(a - b, x, domain=domain)
        elif not (a - b).has(x):
            sol = domain if REL[op](a, b) else m.S.EmptySet
        else:
            sol = domain.intersect(
                solve_univariate_inequality(REL[op](a, b), x, relational=False)
            )
    else:
        sol = m.solveset(a - b, x, domain=domain)
    if sol.has(m.ConditionSet):
        raise Unknown("未能求出完整解集")
    if isinstance(sol, m.FiniteSet) and op not in RELATIONS:
        roots = []
        for r in sol:
            test = m.simplify((a - b).subs(x, r))
            if test.is_zero is None:
                raise Unknown("有候选解无法通过精确回代")
            if test.is_zero:
                roots.append(r)
        sol = m.FiniteSet(*roots)
    return sol, domain


def compare(a, b, x, domain):
    if a[1] or b[1]:
        check(a[1] and b[1], "等式或不等式需与另一个关系式比较")
        left, _ = solve(a, x, domain)
        right, _ = solve(b, x, domain)
        diff = left.symmetric_difference(right)
        if left == right or diff.is_empty is True:
            return "equivalent", "解集相同"
        if diff.is_empty is None:
            raise Unknown("不能确定两个解集是否相同")
        if (left - right).is_empty is True:
            return "extra", "引入了额外解"
        if (right - left).is_empty is True:
            return "lost", "遗漏了原有解"
        return "changed", "解集发生变化"
    l = restrict(a[3], x, domain)
    r = restrict(b[3], x, domain)
    if l != r:
        if l.symmetric_difference(r).is_empty is False:
            return "domain", "两式定义域不同"
        raise Unknown("无法证明定义域一致")
    if l.is_empty:
        raise Unknown("定义域为空")
    diff = m.simplify(a[0] - b[0])
    if diff.is_zero is True:
        return "equivalent", "定义域相同，差化简为零"
    for n in (1, -1, 0, 2, -2, 3, m.S.Half, 10):
        if l.contains(n) is m.true and m.simplify(diff.subs(x, n)).is_zero is False:
            return "value", f"反例 {x} = {n} 时结果不同"
    raise Unknown("未找到反例，也未能证明恒等")


def show(z):
    tex = m.latex(z, mat_delim="(", mat_str="matrix", inv_trig_style="full")
    return tex.replace(r"\frac{", r"\dfrac{")


def chart(z, x):
    if (
        not isinstance(z, m.Expr)
        or z.has(m.I, m.Piecewise)
        or z.free_symbols != {x}
        or str(x) != "x"
    ):
        return None
    if any(
        f.func not in {m.sin, m.cos, m.tan, m.exp, m.log, m.Abs, m.sqrt}
        for f in z.atoms(m.Function)
    ):
        return None
    if not z.atoms(m.Symbol) == {x}:
        return None
    s = str(z).replace("**", "^").replace("Abs", "abs").replace("log", "ln")
    if len(s) <= 480 and re.fullmatch(
        r"(?:sin|cos|tan|exp|ln|abs|sqrt|pi|[ xE0-9+*/^().-])+", s
    ):
        return s.replace("E", "exp(1)")


def calculate(q):
    op = q["op"]
    src = q["expr"].strip()
    kind = q.get("domain", "real")
    domain = DOM[kind]
    real = kind != "complex"
    names = q.get("variables", "x").replace(" ", "").split(",")
    check(
        1 <= len(names) <= 4
        and len(set(names)) == len(names)
        and all(re.fullmatch("[a-df-hj-zA-Z]", k) for k in names),
        "未知数请用不同的单字母，保留 e 和 i",
    )
    assumptions = {"real": True} if real else {}
    vs = {
        k: m.Symbol(
            k,
            **(
                {kind: True}
                if k in names and kind in ("integer", "positive", "nonnegative")
                else assumptions
            ),
        )
        for k in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
    }
    xs = [vs[n] for n in names]
    x = xs[0]

    def read(s):
        return Parser(s.strip(), vs, real).read()

    def num(s):
        t, rel, _, guards = read(s)
        check(not rel and not t.free_symbols and not guards, "参数必须是常数")
        return t

    def bound(s):
        s = s.strip().replace(r"\infty", "oo").replace("∞", "oo")
        return (
            {"oo": m.oo, "+oo": m.oo, "-oo": -m.oo}[s]
            if s in ("oo", "+oo", "-oo")
            else num(s)
        )

    def rows(s):
        s = re.sub(
            r"\\(?:begin|end)\{(?:aligned|cases|matrix|pmatrix|bmatrix)\}", "", s
        )
        return [v.strip() for v in re.split(r"\\\\|[;\n；]", s) if v.strip()]

    status = "ok"
    note = ""
    guards = []
    details = []
    allowed = None
    graph = None
    if op in ("det", "inverse", "transpose", "rref", "eigen"):
        lines = rows(src)
        cells = [re.split("[,&，]", s) for s in lines]
        check(
            0 < len(cells) <= 5
            and 0 < len(cells[0]) <= 5
            and len({len(r) for r in cells}) == 1,
            "矩阵每行列数须相同，最多 5×5",
        )
        mat = m.Matrix([[num(c) for c in row] for row in cells])
        if op in ("det", "inverse", "eigen"):
            check(mat.is_square, "需要方阵")
        if op == "inverse":
            check(mat.det() != 0, "奇异矩阵不可逆")
        result = {
            "det": mat.det,
            "inverse": mat.inv,
            "transpose": lambda: mat.T,
            "rref": lambda: mat.rref()[0],
            "eigen": lambda: m.Tuple(
                *[k for k, v in mat.eigenvals().items() for _ in range(v)]
            ),
        }[op]()
    elif op in ("gcd", "lcm", "prime", "factorint", "choose", "permute"):
        vals = [num(v) for v in src.replace("，", ",").split(",")]
        check(
            len(vals) == (1 if op in ("prime", "factorint") else 2)
            and all(v.is_Integer and abs(v) <= 10**12 for v in vals),
            "请按提示输入整数，绝对值不超过 10¹²",
        )
        n = vals[0]
        if op in ("choose", "permute"):
            k = vals[1]
            check(0 <= k <= n <= 500, "需要 0 ≤ k ≤ n ≤ 500")
            result = (
                m.binomial(n, k)
                if op == "choose"
                else m.factorial(n) / m.factorial(n - k)
            )
        elif op == "prime":
            result = m.true if m.isprime(n) else m.false
            note = "是素数" if result else "不是素数"
        elif op == "factorint":
            check(n >= 2, "请输入大于 1 的整数")
            result = m.Mul(
                *(
                    m.Pow(m.Integer(p), k, evaluate=False) if k > 1 else m.Integer(p)
                    for p, k in m.factorint(n).items()
                ),
                evaluate=False,
            )
        else:
            result = m.Integer((m.igcd if op == "gcd" else m.ilcm)(*vals))
    elif op == "system":
        lines = rows(src)
        check(1 <= len(lines) <= 5, "最多 5 个方程")
        eqs = []
        for line in lines:
            a, rel, b, g = read(line.replace("&", ""))
            check(
                rel == "=" and (a.free_symbols | b.free_symbols) <= set(xs),
                "请输入等式，并列出全部未知数",
            )
            eqs.append(a - b)
            guards.extend(g)
        linear = all(
            e.is_polynomial(*xs) and m.Poly(e, *xs).total_degree() <= 1 for e in eqs
        )
        sol = m.linsolve(eqs, xs) if linear else m.nonlinsolve(eqs, xs)
        free = set()
        if not isinstance(sol, m.FiniteSet) and sol != m.S.EmptySet:
            raise Unknown("未求出完整的方程组解")
        valid = []
        for group in sol:
            if (
                linear
                and group.free_symbols
                and not guards
                and kind in ("real", "complex")
                and group.free_symbols <= set(xs)
            ):
                free.update(group.free_symbols)
                valid.append(group)
                continue
            if group.free_symbols or not all(isinstance(v, m.Expr) for v in group):
                raise Unknown("含自由参数，不能列出全部解")
            sub = dict(zip(xs, group))
            tests = (
                [domain.contains(v) for v in group]
                + [c.subs(sub) for c in guards]
                + [m.Eq(m.simplify(t.subs(sub)), 0) for t in eqs]
            )
            if m.false in tests:
                continue
            if not all(u is m.true for u in tests):
                raise Unknown("部分候选解无法回代验证")
            valid.append(group)
        result = m.FiniteSet(*valid)
        note = "元组顺序为 " + ", ".join(names)
        if free:
            note += "。无穷多解，自由变量 " + ", ".join(sorted(map(str, free)))
            status = "parametric"
    elif op in ("verify", "steps"):
        lines = [src, q.get("other", "")] if op == "verify" else rows(src)
        check(2 <= len(lines) <= 8, "需输入 2 至 8 行")
        exprs = [read(line.replace("&", "")) for line in lines]
        for i, (a, b) in enumerate(zip(exprs, exprs[1:])):
            try:
                check(
                    not ((a[0].free_symbols | b[0].free_symbols) - {x}),
                    "验证目前支持单变量",
                )
                code, msg = compare(a, b, x, domain)
            except Unknown as ex:
                code = "unknown"
                msg = str(ex)
            details.append({"from": i + 1, "to": i + 2, "code": code, "reason": msg})
        status = (
            "different"
            if any(d["code"] not in ("equivalent", "unknown") for d in details)
            else "unknown"
            if any(d["code"] == "unknown" for d in details)
            else "equivalent"
        )
        note = (
            details[0]["reason"]
            if len(details) == 1
            else {
                "different": "存在不等价步骤",
                "unknown": "部分步骤需人工核对",
                "equivalent": "各步等价",
            }[status]
        )
        result = {"different": m.false, "equivalent": m.true, "unknown": None}[status]
    else:
        a, rel, b, guards = read(src)
        check(not rel or op == "solve", "关系式请使用求解或验证")
        if op == "solve":
            result, allowed = solve((a, rel, b, guards), x, domain)
            if not guards and (not rel or rel == "="):
                graph = chart(a - b, x)
        elif op == "domain":
            check(not a.free_symbols - {x}, "定义域检查仅支持单变量")
            result = restrict(guards, x, domain)
        elif op in ("limit", "integral", "sum", "series"):
            lo = q.get("lower", "").strip()
            hi = q.get("upper", "").strip()
            if op == "limit":
                point = bound(lo or "0")
                direction = q.get("direction", "+-")
                if direction == "+-" and point.is_finite:
                    left = m.limit(a, x, point, dir="-")
                    right = m.limit(a, x, point, dir="+")
                    if left != right:
                        raise Unknown("左右极限不一致或无法证明一致，请分别检查")
                    result = left
                else:
                    result = m.limit(a, x, point, dir=direction)
                if isinstance(result, m.AccumBounds):
                    raise Unknown("函数振荡，无单一极限")
            if op == "integral":
                check(bool(lo) == bool(hi), "请同时填写上下限，或均留空")
                if lo and real and guards:
                    u, v = bound(lo), bound(hi)
                    span = m.Interval(min(u, v), max(u, v))
                    if span.is_subset(restrict(guards, x, m.S.Reals)) is not True:
                        raise Unknown("积分区间存在定义域限制，请拆分区间检查广义积分")
                result = m.integrate(a, (x, bound(lo), bound(hi)) if lo else x)
                if not lo:
                    note = "不定积分需加任意常数 C"
            if op == "sum":
                low, high = bound(lo or "1"), bound(hi or "oo")
                check(
                    low.is_Integer
                    and (high == m.oo or high.is_Integer and high >= low),
                    "求和范围不正确",
                )
                if guards:
                    terms = m.Range(low, high + 1)
                    excluded = m.Union(
                        *(
                            m.solveset(g.lhs - g.rhs, x, domain=m.S.Integers)
                            if isinstance(g, m.Unequality)
                            else m.S.Integers - restrict([g], x, m.S.Integers)
                            for g in guards
                        )
                    )
                    if terms.intersect(excluded).is_empty is not True:
                        raise Unknown("求和范围含未定义项或无法判定")
                result = m.summation(a, (x, low, high))
            if op == "series":
                result = m.series(a, x, num(lo or "0"), q.get("order", 5))
        elif op == "diff":
            result = m.diff(a, x, q.get("order", 1))
        elif op == "approx":
            result = m.N(a, q.get("digits", 12))
        else:
            result = {
                "exact": lambda u: u.doit(),
                "simplify": m.simplify,
                "expand": m.expand,
                "factor": m.factor,
                "trig": m.trigsimp,
            }[op](a)
        if real and result.has(m.I):
            raise Unknown("结果不在实数域中，请检查定义域")
        if graph is None and op in (
            "exact",
            "simplify",
            "expand",
            "factor",
            "trig",
            "diff",
            "integral",
        ):
            graph = chart(result, x) if not guards else None
    if result is not None:
        if result.has(
            m.ConditionSet, m.Integral, m.Limit, m.Sum, m.Derivative, m.nan, m.zoo
        ):
            raise Unknown("无法得到确定的闭式结果")
        if result == m.S.EmptySet:
            status = "empty"
            note = "无解" if op != "domain" else "定义域为空"
        tex = show(result)
        if status == "parametric":
            tex += r"\quad " + ",".join(sorted(map(str, free))) + r"\in " + show(domain)
        if op == "approx":
            tex = r"\approx " + tex
        if op == "integral" and not q.get("lower", "").strip():
            tex += "+C"
        check(len(tex) < 3000, "结果过长，请降低复杂度")
    else:
        tex = ""
    return dict(
        status=status,
        latex=tex,
        exact=op != "approx",
        note=note,
        conditions=list(dict.fromkeys(show(c) for c in guards)),
        domainLatex=show(allowed) if allowed is not None else "",
        steps=details,
        graph=graph,
    )
