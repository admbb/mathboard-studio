"""Bounded math grammar. No Python syntax or string evaluation."""

import re
import sympy as m

FUNC = {
    k: getattr(m, k)
    for k in (
        "sin",
        "cos",
        "tan",
        "asin",
        "acos",
        "atan",
        "sinh",
        "cosh",
        "tanh",
        "exp",
        "log",
        "sqrt",
        "Abs",
        "floor",
        "ceiling",
    )
}
FUNC.update(abs=m.Abs, ln=m.log, arcsin=m.asin, arccos=m.acos, arctan=m.atan)
NAMES = {"pi": m.pi, "e": m.E, "i": m.I}
REL = {"=": m.Eq, "!=": m.Ne, "<": m.Lt, ">": m.Gt, "<=": m.Le, ">=": m.Ge}
REPLACE = {
    r"\times": "*",
    r"\cdot": "*",
    r"\div": "/",
    r"\leq": "<=",
    r"\geq": ">=",
    r"\le": "<=",
    r"\ge": ">=",
    r"\ne": "!=",
    r"\neq": "!=",
    r"\left": "",
    r"\right": "",
    r"\,": "",
    r"\;": "",
    r"\!": "",
    r"\ ": "",
    r"\displaystyle": "",
    r"\dfrac": "frac",
    r"\tfrac": "frac",
}
TOKEN = re.compile(
    r"\\[a-zA-Z]+|\\[,;! ]|[0-9]+(?:\.[0-9]+)?|\.[0-9]+|[A-Za-z]+|<=|>=|!=|[()\[\]{}+\-*/^,=<>!]|\s+"
)
BR = {"(": ")", "{": "}", "[": "]"}


def check(ok, msg="表达式格式不正确，请检查括号和运算符"):
    if not ok:
        raise ValueError(msg)


def limited(x):
    check(m.count_ops(x) <= 180 and len(str(x)) <= 3000, "表达式过于复杂")
    check(not x.has(m.zoo, m.nan, m.oo, -m.oo), "表达式在此处无定义")
    return x


def tokens(s):
    s = re.sub(r"\\left\|([^|]+?)\\right\|", r" abs(\1)", s)
    s = re.sub(r"\|([^|]+?)\|", r" abs(\1)", s)
    # Only the explicit MathSketch separator denotes a mixed number.
    s = re.sub(
        r"(?<![0-9.])(\d+)\s*\\mkern\s*2mu\s*\\(?:d|t)?frac\s*\{(\d+)\}\s*\{(\d+)\}",
        r"(\1+\2/\3)",
        s,
    )
    s = re.sub(
        r"\\(?:d|t)?frac\s*([0-9a-zA-Z])\s*([0-9a-zA-Z])(?![a-zA-Z0-9])",
        r"\\frac{\1}{\2}",
        s,
    )
    s = s.translate(
        str.maketrans(
            {
                "−": "-",
                "×": "*",
                "÷": "/",
                "π": " pi ",
                "√": "sqrt",
                "²": "^2",
                "³": "^3",
                "≤": "<=",
                "≥": ">=",
                "≠": "!=",
                "（": "(",
                "）": ")",
                "，": ",",
            }
        )
    )
    s = re.sub(r"\\operatorname\{(sin|cos|tan|ln|log|abs|exp)\}", r" \1 ", s)
    out = []
    while s:
        match = TOKEN.match(s)
        check(match, "不支持的字符或命令")
        x = match[0]
        s = s[len(x) :]
        if x.isspace():
            continue
        if x.startswith("\\"):
            check(x in REPLACE or x[1:] in (*FUNC, "pi", "frac"), "不支持此 LaTeX 命令")
            x = REPLACE.get(x, x[1:])
        if not x:
            continue
        if (
            x.isalpha()
            and len(x) > 1
            and x not in FUNC
            and x not in NAMES
            and x != "frac"
        ):
            check(re.fullmatch("[xyzabc]{2,4}", x), "变量请用单个字母，乘法可使用 *")
            out.extend(x)
        else:
            out.append(x)
    check(0 < len(out) <= 180, "表达式为空或超过 180 个符号")
    return out + [""]


class Parser:
    def __init__(self, s, variables, real):
        self.ts = tokens(s)
        self.i = 0
        self.variables = variables
        self.real = real
        self.conditions = []
        self.depth = 0

    @property
    def t(self):
        return self.ts[self.i]

    def pop(self, expected=None):
        x = self.t
        check(x and (expected is None or x == expected))
        self.i += 1
        return x

    def guard(self, c):
        check(c is not m.false, "表达式在指定定义域无意义")
        if c is not m.true:
            self.conditions.append(c)

    def div(self, a, b):
        self.guard(m.Ne(b, 0))
        return limited(a / b)

    def power(self, a, b):
        if b.is_number:
            check(b.is_real is True and abs(b) <= 500, "指数超出范围")
            if b <= 0:
                self.guard(m.Ne(a, 0))
            if self.real and not b.is_integer:
                if b.is_Rational and b.q % 2 and a.is_number:
                    return limited(m.real_root(a, b.q) ** b.p)
                if b.is_Rational and b.q % 2:
                    return limited(m.real_root(a, b.q) ** b.p)
                self.guard(a >= 0)
        elif self.real:
            check(a.is_positive is True, "可变指数需要已知正底数")
        return limited(a**b)

    def group(self):
        check(self.t in BR, "请用括号标出参数")
        close = BR[self.pop()]
        v = self.expr()
        self.pop(close)
        return v

    def atom(self):
        if self.t in BR:
            return self.group()
        x = self.pop()
        if x[0].isdigit() or x.startswith("."):
            check(len(x) <= 32, "数值过长")
            return m.Rational(x)
        if x in NAMES:
            check(x != "i" or not self.real, "虚数单位 i 请在复数域使用")
            return NAMES[x]
        if x == "frac":
            a = self.group()
            b = self.group()
            return self.div(a, b)
        if x in FUNC:
            if x == "sqrt" and self.t == "[":
                n = self.group()
                check(n.is_Integer and 2 <= n <= 20, "根指数应为 2 至 20 的整数")
                return self.power(self.group(), 1 / n)
            power = None
            if self.t == "^":
                self.pop()
                power = self.atom()
                check(power != -1, "反函数请使用 arcsin、arccos 或 arctan")
            a = self.group() if self.t in BR else self.expr(25)
            if x == "sqrt":
                return self.power(a, m.S.Half)
            if x in ("log", "ln"):
                self.guard(a > 0 if self.real else m.Ne(a, 0))
            if x == "tan":
                self.guard(m.Ne(m.cos(a), 0))
            if self.real and x in ("asin", "acos", "arcsin", "arccos"):
                self.guard(m.Abs(a) <= 1)
            v = limited(FUNC[x](a))
            return self.power(v, power) if power is not None else v
        check(x in self.variables, "不支持的符号")
        return self.variables[x]

    def expr(self, level=0):
        self.depth += 1
        check(self.depth <= 20, "嵌套过深")
        if self.t in ("+", "-"):
            op = self.pop()
            a = self.expr(25)
            if op == "-":
                a = -a
        else:
            a = self.atom()
        while self.t:
            t = self.t
            if t in REL or t in (")", "]", "}", ","):
                break
            implicit = t in BR or t.isalpha() or t[0].isdigit() or t.startswith(".")
            if implicit and (t[0].isdigit() or t.startswith(".")):
                check(self.ts[self.i - 1] in (")", "]", "}"), "相邻数字间缺少运算符")
            prec = (
                20
                if implicit
                else {"+": 10, "-": 10, "*": 20, "/": 20, "^": 30, "!": 40}.get(t, 0)
            )
            if prec <= level:
                break
            if not implicit:
                self.pop()
            if t == "!":
                check(a.is_Integer and 0 <= a <= 300, "阶乘只接受 0 到 300 的整数")
                a = m.factorial(a)
                continue
            b = self.expr(prec - 1 if t == "^" else prec)
            if t == "^":
                a = self.power(a, b)
            elif t == "/":
                a = self.div(a, b)
            elif t == "+":
                a = a + b
            elif t == "-":
                a = a - b
            else:
                a = a * b
            limited(a)
        self.depth -= 1
        return a

    def read(self):
        a = self.expr()
        if self.t in REL:
            op = self.pop()
            b = self.expr()
        else:
            op = None
            b = m.S.Zero
        check(not self.t, "只支持单个关系式，多行请分开输入")
        return (a, op, b, self.conditions)
