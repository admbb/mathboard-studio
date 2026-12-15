import sys
from service import Task, isolated
from engine import calculate, Unknown

sys.stdout.reconfigure(encoding="utf-8")
cases = [
    ("system", "x+y=3;2x+2y=6", "parametric", dict(variables="x,y")),
    ("exact", "|-5|", "5"),
    ("limit", "1/x", "unknown"),
    ("solve", "x^2>=0", "mathbb"),
    ("solve", "5=3", "empty"),
    ("exact", r"2\mkern 2mu\dfrac{1}{3}", "7}{3"),
    ("exact", r"\frac12", "1}{2"),
    ("exact", "1/2+1/3", "5}{6"),
    ("exact", "0.1+0.2", "3}{10"),
    ("exact", r"\frac{1}{2}+\sqrt{8}", r"\sqrt{2}"),
    ("approx", "1/3", "0.33333"),
    ("simplify", "sqrt(72)", "6 "),
    ("expand", "(x+1)^2", "2 x"),
    ("factor", "x^2-1", "x - 1"),
    ("solve", "x^2+1=0", "empty"),
    ("solve", "x^2+1=0", "i", dict(domain="complex")),
    ("solve", "x^2=4", "-2, 2"),
    ("solve", "sqrt(x+2)=x", "2\\right"),
    ("solve", "(x^2-1)/(x-1)=2", "empty"),
    ("solve", "x^2<4", "-2, 2"),
    ("solve", "x^2>=4", "infty"),
    ("solve", "x^2=4", "{2", dict(domain="positive")),
    ("system", "x+y=3;x-y=1", "2,", dict(variables="x,y")),
    ("trig", r"\sin^2(x)+\cos^2(x)", "1"),
    ("exact", r"\sin\left(\frac{\pi}{6}\right)", "1}{2"),
    ("limit", "sin(x)/x", "1"),
    ("integral", "x^2", "1}{3", dict(lower="0", upper="1")),
    ("diff", "x^3", "3 x"),
    ("sum", "1/x^2", "pi"),
    ("series", "exp(x)", "O", dict(order=5)),
    ("prime", "101", "True"),
    ("factorint", "120", "3"),
    ("gcd", "24,36", "12"),
    ("lcm", "24,36", "72"),
    ("choose", "5,2", "10"),
    ("permute", "5,2", "20"),
    ("det", "1,2;3,4", "-2"),
    ("inverse", r"\begin{pmatrix}1&2\\3&4\end{pmatrix}", "matrix"),
    ("rref", "1,2;3,4", "matrix"),
    ("verify", "x/x", "different", dict(other="1")),
    ("verify", "(x+1)^2", "equivalent", dict(other="x^2+2x+1")),
    ("steps", "x=2\nx^2=4", "extra"),
    ("steps", "x^2=4\nx=2", "lost"),
    ("steps", "3(x-2)=12\nx-2=4\nx=6", "equivalent"),
    ("domain", r"\sqrt{x-1}/(x-2)", "infty"),
    ("solve", "cos(x)=x", "unknown"),
    ("solve", "x=1/2", "empty", dict(domain="integer")),
    ("verify", "sqrt(x^2)", "different", dict(other="x")),
    ("solve", "x=x", "mathbb"),
    ("solve", "1/x>0", "infty"),
    ("exact", "(-8)^(1/3)", "-2"),
    ("verify", "sqrt(x^2)", "equivalent", dict(other="x", domain="positive")),
    ("verify", "log(x^2)", "domain", dict(other="2*log(x)")),
    ("simplify", "sqrt(x+1)", "sqrt"),
]
if __name__ == "__main__":
    failed = []
    assert calculate(Task(op="simplify", expr="sqrt(x^2+1)").model_dump())["graph"] == "sqrt(x^2 + 1)"
    for op, expr, expected, *options in cases:
        try:
            q = Task(op=op, expr=expr, **(options[0] if options else {}))
            try:
                r = calculate(q.model_dump())
            except Unknown:
                r = {"status": "unknown"}
            print(op, expr, str(r)[:130])
            assert (
                expected in r.get("latex", "")
                or expected == r["status"]
                or expected in [d["code"] for d in r.get("steps", [])]
            )
        except Exception as ex:
            failed.append((op, expr, repr(ex)))
    bad = [
        '__import__("sys")',
        "x.__class__",
        "open(1)",
        "lambda x:x",
        "2**3",
        "1/0",
        "1/(x-x)",
        "x^501",
        r"\input{test}",
        "(" * 30 + "x" + ")" * 30,
        "3..2",
        "x!",
        "sqrt(-1)",
        "1+" * 100 + "2",
        "1e999",
    ]
    for expr in bad:
        try:
            calculate(Task(op="exact", expr=expr).model_dump())
            failed.append(("bad", expr))
        except ValueError:
            pass
    assert isolated(Task(op="exact", expr="1"), 0.03)["status"] == "timeout"
    assert isolated(Task(op="exact", expr="1+2"))["latex"] == "3"
    print("tests", len(cases), len(bad), "fail", failed)
    sys.exit(bool(failed))
