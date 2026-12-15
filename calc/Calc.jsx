import React, { useState, useEffect, useRef } from "react";
import katex from "katex";
import { normalize } from "../normalize.cjs";
import { renderLatexToSvg } from "../src/plugins/equation/renderer";
import "./calc.css";
const groups = {
  基础: {
    exact: "精确计算",
    approx: "数值近似",
    simplify: "化简",
    expand: "展开",
    factor: "因式分解",
    trig: "三角化简",
  },
  方程与验证: {
    solve: "方程或不等式",
    system: "方程组",
    domain: "定义域",
    verify: "等价验证",
    steps: "逐步核对",
  },
  微积分: {
    limit: "极限",
    diff: "求导",
    integral: "积分",
    series: "泰勒展开",
    sum: "求和与级数",
  },
  数论与组合: {
    prime: "素数判断",
    factorint: "质因数分解",
    gcd: "最大公约数",
    lcm: "最小公倍数",
    choose: "组合数",
    permute: "排列数",
  },
  矩阵: {
    det: "行列式",
    inverse: "逆矩阵",
    transpose: "转置",
    rref: "行最简形",
    eigen: "特征值",
  },
};
const labels = Object.assign({}, ...Object.values(groups));
const defaults = {
  expr: "",
  variables: "x",
  other: "",
  lower: "",
  upper: "",
  order: 1,
  digits: 12,
  direction: "+-",
  domain: "real",
  op: "simplify",
};
function read() {
  try {
    return JSON.parse(localStorage.getItem("mb.calc.history") || "[]");
  } catch {
    return [];
  }
}
const defaultEndpoint =
  location.protocol === "https:"
    ? "https://192.168.100.82:5446"
    : "http://127.0.0.1:5004";
function MathField({ value, change }) {
  const ref = useRef();
  const [error, E] = useState("");
  useEffect(() => {
    let gone = false,
      m;
    import("mathlive")
      .then(({ MathfieldElement }) => {
        if (gone) return;
        MathfieldElement.fontsDirectory = null;
        MathfieldElement.soundsDirectory = null;
        m = new MathfieldElement();
        m.mathVirtualKeyboardPolicy = "manual";
        m.value = value;
        m.setAttribute("aria-label", "可视化输入");
        m.addEventListener("input", () => change(m.value));
        ref.current.replaceChildren(m);
      })
      .catch(() => E("MathLive 加载失败，请切换至源码"));
    return () => {
      gone = true;
      m?.remove();
    };
  }, []);
  useEffect(() => {
    const m = ref.current?.firstElementChild;
    if (m && m.value !== value) m.value = value;
  }, [value]);
  return <div ref={ref}>{error || "加载本地 MathLive…"}</div>;
}
function Tex({ v }) {
  return (
    <div
      className="calc-tex"
      dangerouslySetInnerHTML={{
        __html: katex.renderToString(v || "", {
          throwOnError: false,
          trust: false,
          displayMode: true,
          maxExpand: 200,
        }),
      }}
    />
  );
}
export default function Calc({
  seed,
  insert,
  endpoint = defaultEndpoint,
  renderFormula = renderLatexToSvg,
  onPlot,
}) {
  const [q, Q] = useState({ ...defaults, ...seed }),
    [live, L] = useState(false),
    [out, O] = useState(),
    [msg, M] = useState(""),
    [busy, B] = useState(false),
    [history, H] = useState(read);
  const controller = useRef();
  useEffect(() => () => controller.current?.abort(), []);
  const change = (patch) => {
    Q((v) => ({ ...v, ...patch }));
    O(null);
    M("");
  };
  const { op, expr } = q,
    matrix = op in groups.矩阵,
    multi = matrix || ["steps", "system"].includes(op);
  const example = matrix
    ? "1,2;3,4"
    : {
        steps: "3(x-2)=12\nx-2=4\nx=6",
        system: "x+y=3\nx-y=1",
        solve: "x^2=4",
        limit: "sin(x)/x",
        sum: "1/x^2",
        integral: "x^2",
        domain: "sqrt(x-1)/(x-2)",
        diff: "sin(x)",
        trig: "sin(x)^2+cos(x)^2",
        prime: "101",
        factorint: "120",
        series: "exp(x)",
        verify: "(x+1)^2",
      }[op] || (op in groups.数论与组合 ? "10,3" : "(x^2-1)/(x-1)");
  function store(h) {
    H(h);
    try {
      localStorage.setItem("mb.calc.history", JSON.stringify(h));
    } catch {
      M("存储空间不足，历史仅在本次会话保留");
    }
  }
  async function run() {
    B(true);
    M("");
    O(null);
    const ctl = (controller.current = new AbortController()),
      timer = setTimeout(() => ctl.abort(), 11500);
    try {
      const res = await fetch(
        endpoint + "/v1/" + (op === "steps" ? "steps" : "calculate"),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(q),
          signal: ctl.signal,
        },
      );
      const data = await res.json();
      if (!res.ok || ["invalid", "limit", "timeout"].includes(data.status))
        throw Error(data.note || "暂时无法计算");
      if (
        data.latex &&
        !/\\begin|\\left|\\right|\\text|\\approx/.test(data.latex)
      )
        data.latex = normalize(data.latex, false);
      O(data);
      store([{ q, out: data }, ...history].slice(0, 24));
    } catch (e) {
      M(
        e.name === "AbortError"
          ? "请求超时或已取消"
          : e instanceof TypeError
            ? "无法连接本地计算服务，请检查服务与局域网证书"
            : e.message,
      );
    } finally {
      clearTimeout(timer);
      B(false);
    }
  }
  const field = (key, label, type = "text", hint = "") => (
    <label>
      {label}
      <input
        type={type}
        placeholder={hint}
        value={q[key]}
        onChange={(e) =>
          change({
            [key]: type === "number" ? Number(e.target.value) : e.target.value,
          })
        }
      />
    </label>
  );
  const tex = out?.latex;
  return (
    <div className="mb-body calc">
      <fieldset disabled={busy}>
        <div className="pair">
          <select
            aria-label="运算"
            value={op}
            onChange={(e) => {
              let op = e.target.value;
              change({
                op,
                variables: op === "system" ? "x,y" : "x",
                order: op === "series" ? 5 : 1,
                lower: "",
                upper: "",
              });
              L(false);
            }}
          >
            {Object.entries(groups).map(([k, v]) => (
              <optgroup key={k} label={k}>
                {Object.entries(v).map(([i, t]) => (
                  <option key={i} value={i}>
                    {t}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <select
            aria-label="变量假设"
            value={q.domain}
            onChange={(e) => change({ domain: e.target.value })}
          >
            {Object.entries({
              real: "实数",
              positive: "正实数",
              nonnegative: "非负实数",
              integer: "整数",
              complex: "复数",
            }).map(([i, t]) => (
              <option key={i} value={i}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="pair">
          <b>
            {matrix
              ? "逗号分列，分号分行"
              : multi
                ? "每行一步或一个方程"
                : "表达式"}
          </b>
          {!multi && (
            <button onClick={() => L(!live)}>
              {live ? "源码" : "MathLive"}
            </button>
          )}
          <button
            onClick={() =>
              change({
                expr: example,
                other: op === "verify" ? "x^2+2x+1" : "",
              })
            }
          >
            填入示例
          </button>
        </div>
        {live ? (
          <MathField value={expr} change={(expr) => change({ expr })} />
        ) : (
          <textarea
            aria-label="计算输入"
            rows={multi ? 5 : 3}
            value={expr}
            placeholder={example}
            onChange={(e) => change({ expr: e.target.value })}
            onKeyDown={(e) => {
              if (e.ctrlKey && e.key === "Enter" && expr) run();
            }}
          />
        )}
        {op === "verify" && field("other", "比较式")}
        {!matrix && !(op in groups.数论与组合) && (
          <div className="pair">
            {field("variables", op === "system" ? "未知数顺序" : "变量")}
            {["series", "diff"].includes(op) &&
              field("order", op === "diff" ? "求导阶数" : "余项阶数", "number")}
            {op === "approx" && field("digits", "有效位数", "number")}
            {op === "limit" && (
              <select
                aria-label="方向"
                value={q.direction}
                onChange={(e) => change({ direction: e.target.value })}
              >
                <option value="+-">双侧</option>
                <option value="-">左极限</option>
                <option value="+">右极限</option>
              </select>
            )}
          </div>
        )}
        {["integral", "limit", "sum", "series"].includes(op) && (
          <div className="pair">
            {field(
              "lower",
              op === "limit" ? "趋近值" : op === "series" ? "展开点" : "下限",
              "text",
              op === "sum" ? "1" : op === "integral" ? "留空为不定积分" : "0",
            )}
            {["integral", "sum"].includes(op) &&
              field("upper", "上限", "text", op === "sum" ? "∞" : "")}
          </div>
        )}
        <button className="primary" disabled={!expr.trim()} onClick={run}>
          {busy ? "本机计算中…" : op === "steps" ? "核对步骤" : "计算结果"}
        </button>
      </fieldset>
      {msg && <p role="alert">{msg}</p>}
      {out && (
        <section aria-live="polite">
          <small>
            {out.exact === false
              ? "近似值"
              : out.status === "unknown"
                ? "待核验"
                : "符号计算"}{" "}
            · {out.ms} ms
          </small>
          {tex && <Tex v={tex} />}
          <strong>{out.note}</strong>
          {out.domainLatex && (
            <>
              <small>原式定义域</small>
              <Tex v={out.domainLatex} />
            </>
          )}
          {!!out.conditions?.length && (
            <>
              <small>原式限制</small>
              <Tex v={out.conditions.join("\\quad ")} />
            </>
          )}
          {out.steps?.map((d) => (
            <p key={d.from}>
              第 {d.from} → {d.to} 步　{d.reason}
            </p>
          ))}
          {tex && (
            <div className="pair">
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(tex);
                    M("已复制");
                  } catch {
                    M(tex);
                  }
                }}
              >
                复制 LaTeX
              </button>
              <button
                className="primary"
                onClick={() => {
                  try {
                    const v =
                      tex +
                      (out.conditions?.length &&
                      [
                        "simplify",
                        "factor",
                        "expand",
                        "exact",
                        "trig",
                      ].includes(op)
                        ? "\\quad (" + out.conditions.join(",\\;") + ")"
                        : "");
                    const r = renderFormula(v);
                    insert(v, r.svg, r.width, r.height);
                    M("已插入白板");
                  } catch {
                    M("排版失败，请复制源码检查");
                  }
                }}
              >
                插入白板
              </button>
            </div>
          )}
          {out.graph && onPlot !== null && (
            <button
              onClick={() =>
                typeof onPlot === "function"
                  ? onPlot(out.graph)
                  : window.dispatchEvent(
                      new CustomEvent("mb-plot", { detail: out.graph }),
                    )
              }
            >
              发送至 GeoGebra · 绘制函数
            </button>
          )}
        </section>
      )}
      <details>
        <summary>计算历史 · {history.length}</summary>
        {history.map((h, i) => (
          <button
            key={i}
            disabled={busy}
            onClick={() => {
              Q(h.q);
              O(h.out);
              L(false);
              M("");
            }}
          >
            {labels[h.q.op]}　{h.q.expr.slice(0, 38)}
          </button>
        ))}
        {!!history.length && (
          <button onClick={() => store([])}>清空历史</button>
        )}
      </details>
      <small>
        仅本机计算 · 支持普通算式与常用 LaTeX，变量为单字母。e、i
        为保留常量。每次限时 7 秒，核对结果需教师确认。
      </small>
    </div>
  );
}
