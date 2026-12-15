import React, { useMemo, useRef, useState } from "react";
import {
  getCategories,
  filterExpressions,
} from "../src/plugins/equation/expressionLibrary";
import MathLiveField from "../features/math/MathLiveField";
import MathKeyboard from "../features/math/keyboard";
import MultilineEditor from "../features/math/MultilineEditor";
import {
  SymPyComputeProvider,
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
} from "../features/math/service";
import "../features/math/math-editor.css";

const COLOR_SWATCHES = ["#172637", "#205fc9", "#cb3547", "#178663", "#854ec0"];

export default function FormulaModal({
  initial = "",
  initialStyle = {},
  editing = false,
  renderFormula,
  onConfirm,
  onBatchConfirm,
  onClose,
  onCalc,
  onMer,
}) {
  const [tex, setTex] = useState(initial);
  const [tab, setTab] = useState("visual");
  const [showKbd, setShowKbd] = useState(true);
  const [units, setUnits] = useState(true);
  const [libCat, setLibCat] = useState("");
  const [libQuery, setLibQuery] = useState("");
  const [favs, setFavs] = useState(() => listFavorites());
  const [recents, setRecents] = useState(() => listRecentFormulas());
  const [favLabel, setFavLabel] = useState("");
  const [favCat, setFavCat] = useState("自定义");
  const [multilineRows, setMultilineRows] = useState([]);
  const [color, setColor] = useState(initialStyle?.color || "#172637");
  const [fontSize, setFontSize] = useState(Number(initialStyle?.fontSize || 20));
  const [background, setBackground] = useState(initialStyle?.background || "transparent");
  const [sympyOut, setSympyOut] = useState(null);
  const [sympyBusy, setSympyBusy] = useState(false);
  const [err, setErr] = useState("");
  const inputRef = useRef(null);
  const mlRef = useRef(null);

  const compat = useMemo(() => {
    if (!tex.trim()) return { valid: false, errors: [], warnings: [] };
    return checkLatexCompatibility(tex);
  }, [tex]);

  const html = useMemo(() => {
    if (!tex.trim() || !compat.valid) return "";
    return renderFormulaPreviewHtml(tex);
  }, [tex, compat.valid]);

  function insertSnippet(snip) {
    setErr("");
    if (tab === "visual" && mlRef.current) {
      mlRef.current.insertSnippet(snip);
      return;
    }
    const clean = snip.replaceAll("◻", "");
    const placeholderIdx = snip.indexOf("◻");
    const el = inputRef.current;
    if (el) {
      const start = el.selectionStart ?? tex.length;
      const end = el.selectionEnd ?? tex.length;
      const next = tex.slice(0, start) + clean + tex.slice(end);
      setTex(next);
      requestAnimationFrame(() => {
        el.focus();
        const cursor =
          placeholderIdx >= 0 ? start + placeholderIdx : start + clean.length;
        el.setSelectionRange(cursor, cursor);
      });
    } else {
      setTex((v) => (v ? v + " " + clean : clean));
    }
  }

  function submit() {
    if (!tex.trim() || !compat.valid) {
      setErr(compat.errors[0] || "请检查 LaTeX 语法或括号匹配");
      return;
    }
    try {
      const style = { color, fontSize, background };
      const r = renderFormulaSvg(tex, style);
      recordRecentFormula(tex);
      setRecents(listRecentFormulas());
      onConfirm(tex, r.svg, r.width, r.height, {
        style,
        renderMode: tab === "multiline" ? "multiline" : detectRenderMode(tex),
        multilineRows: tab === "multiline" ? multilineRows : undefined,
      });
    } catch (e) {
      if (renderFormula) {
        try {
          const r = renderFormula(tex);
          onConfirm(tex, r.svg, r.width, r.height, {
            style: { color, fontSize, background },
          });
          return;
        } catch (err2) {
          setErr(err2?.message || "公式排版失败");
          return;
        }
      }
      setErr(e?.message || "公式排版失败");
    }
  }

  function submitBatch() {
    const lines = tex
      .split(/\r?\n|;/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) {
      setErr("请输入多条公式（用换行或分号分隔）");
      return;
    }
    const style = { color, fontSize, background };
    const items = [];
    for (const line of lines) {
      const check = checkLatexCompatibility(line);
      if (!check.valid) {
        setErr(`第 ${items.length + 1} 条无效：${check.errors[0] || line}`);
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
    if (onBatchConfirm) {
      onBatchConfirm(items);
    } else if (items[0]) {
      onConfirm(
        items[0].latex,
        items[0].svg,
        items[0].width,
        items[0].height,
        items[0].meta,
      );
    }
  }

  async function runInlineSymPy() {
    if (!tex.trim() || !compat.valid) return;
    setSympyBusy(true);
    try {
      const provider = new SymPyComputeProvider();
      const res = await provider.compute({ latex: tex });
      setSympyOut(res);
    } catch (e) {
      setSympyOut({
        ok: false,
        error: e?.message || "SymPy 请求失败",
        notice: "请确认 SymPy 计算服务可用。",
      });
    } finally {
      setSympyBusy(false);
    }
  }

  function exportFavFile() {
    const blob = new Blob([exportFavoritesJson()], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "MathBoard-formula-favorites.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 15000);
  }

  function importFavFile() {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = ".json,application/json";
    picker.onchange = async () => {
      const f = picker.files?.[0];
      if (!f) return;
      try {
        const res = importFavoritesJson(await f.text(), "merge");
        setFavs(listFavorites());
        setErr("");
        setSympyOut({
          ok: true,
          resultText: `已导入 ${res.imported} 条收藏公式（共 ${res.total} 条）`,
          notice: "收藏公式已保存在本地浏览器",
        });
      } catch (e) {
        setErr(e?.message || "导入收藏公式失败");
      }
    };
    picker.click();
  }

  const libItems = filterExpressions(libCat || undefined, libQuery.trim() || undefined);
  const filteredFavs = searchFavorites(libQuery, "");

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
        style={{ maxHeight: "92dvh", overflowY: "auto" }}
        role="dialog"
        aria-label={editing ? "编辑公式" : "插入公式"}
        aria-modal="true"
      >
        <div className="row">
          <h2>{editing ? "编辑数学公式" : "插入数学公式"}</h2>
          <div className="a4-fm-tabs">
            <button
              type="button"
              aria-pressed={tab === "visual"}
              onClick={() => setTab("visual")}
            >
              可视化输入
            </button>
            <button
              type="button"
              aria-pressed={tab === "source"}
              onClick={() => setTab("source")}
            >
              LaTeX 源码
            </button>
            <button
              type="button"
              aria-pressed={tab === "multiline"}
              onClick={() => setTab("multiline")}
            >
              多行推导
            </button>
            <button
              type="button"
              aria-pressed={tab === "library"}
              onClick={() => setTab("library")}
            >
              公式库 & 收藏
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
                placeholder="搜索定理、收藏或 LaTeX…"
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
            <div className="a4-fm-bar">
              <button type="button" onClick={exportFavFile}>
                导出收藏 JSON
              </button>
              <button type="button" onClick={importFavFile}>
                导入收藏 JSON
              </button>
            </div>
            {filteredFavs.length > 0 && (
              <>
                <small>我的收藏公式 ({filteredFavs.length})</small>
                <div className="a4-fm-lib-grid">
                  {filteredFavs.map((entry) => (
                    <div key={entry.id} className="a4-fm-lib-card">
                      <button
                        type="button"
                        style={{ padding: 0, width: "100%", textAlign: "left", background: "none", border: 0 }}
                        onClick={() => {
                          setTex(entry.latex);
                          setErr("");
                          setTab("visual");
                        }}
                      >
                        <strong>
                          [{entry.category}] {entry.label}
                        </strong>
                        <span
                          dangerouslySetInnerHTML={{
                            __html: renderFormulaPreviewHtml(entry.latex),
                          }}
                        />
                      </button>
                      <button
                        type="button"
                        style={{ minHeight: 24, fontSize: 11, alignSelf: "flex-end" }}
                        onClick={() => {
                          deleteFavorite(entry.id);
                          setFavs(listFavorites());
                        }}
                      >
                        删除
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
            {recents.length > 0 && (
              <>
                <small>最近使用 ({recents.length})</small>
                <div className="a4-fm-chips">
                  {recents.slice(0, 6).map((rx, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setTex(rx);
                        setErr("");
                        setTab("visual");
                      }}
                    >
                      {rx.slice(0, 28)}
                    </button>
                  ))}
                </div>
              </>
            )}
            <small>教材内置模板 ({libItems.length})</small>
            <div className="a4-fm-lib-grid">
              {libItems.map((entry) => (
                <button
                  key={entry.category + ":" + entry.label}
                  type="button"
                  className="a4-fm-lib-card"
                  onClick={() => {
                    setTex(entry.latex);
                    setErr("");
                    setTab("visual");
                  }}
                >
                  <strong>{entry.label}</strong>
                  <span
                    dangerouslySetInnerHTML={{
                      __html: renderFormulaPreviewHtml(entry.latex),
                    }}
                  />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {tab === "visual" && (
              <MathLiveField
                ref={mlRef}
                value={tex}
                onChange={(v) => {
                  setTex(v);
                  setErr("");
                }}
                onSubmit={submit}
                onFail={(m) => setErr(m)}
              />
            )}

            {tab === "multiline" && (
              <MultilineEditor
                latex={tex}
                onChange={(next, rows) => {
                  setTex(next);
                  setMultilineRows(rows);
                  setErr("");
                }}
              />
            )}

            <textarea
              ref={inputRef}
              autoFocus={tab === "source"}
              aria-label="公式 LaTeX"
              rows={tab === "source" ? 4 : 2}
              placeholder="输入 LaTeX，例如：\\dfrac{-b \\pm \\sqrt{b^2-4ac}}{2a}"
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

            <div className="a4-fm-bar">
              <button
                type="button"
                aria-expanded={showKbd}
                onClick={() => setShowKbd((v) => !v)}
              >
                {showKbd ? "收起数学键盘" : "展开数学键盘"}
              </button>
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
                onClick={() => setTex((v) => normalizeMathLatex(v, units))}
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
                  disabled={!compat.valid}
                  onClick={() => {
                    onClose();
                    onCalc(tex);
                  }}
                >
                  发送至 SymPy
                </button>
              )}
              <button
                type="button"
                disabled={!compat.valid || sympyBusy}
                onClick={runInlineSymPy}
              >
                {sympyBusy ? "计算中…" : "SymPy 验算"}
              </button>
            </div>

            {showKbd && (
              <MathKeyboard
                favorites={favs}
                onInsert={(snip) => insertSnippet(snip)}
              />
            )}

            <div className="mb-v2-style-bar">
              <span>颜色:</span>
              {COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`公式颜色 ${c}`}
                  aria-pressed={color === c}
                  style={{
                    width: 22,
                    height: 22,
                    minWidth: 22,
                    minHeight: 22,
                    borderRadius: "50%",
                    background: c,
                    border: color === c ? "2px solid #2f6fe4" : "1px solid #cbd7e8",
                  }}
                  onClick={() => setColor(c)}
                />
              ))}
              <label>
                字号
                <select
                  aria-label="公式字号"
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                >
                  <option value={16}>16</option>
                  <option value={20}>20</option>
                  <option value={26}>26</option>
                  <option value={32}>32</option>
                </select>
              </label>
              <label>
                背景
                <select
                  aria-label="公式背景"
                  value={background}
                  onChange={(e) => setBackground(e.target.value)}
                >
                  <option value="transparent">透明</option>
                  <option value="#eef5ff">浅蓝卡片</option>
                  <option value="#fffbeb">浅黄便签</option>
                </select>
              </label>
              <input
                type="text"
                aria-label="收藏名称"
                placeholder="收藏名（可选）"
                value={favLabel}
                onChange={(e) => setFavLabel(e.target.value)}
                style={{ width: 110, padding: "3px 6px", fontSize: 12 }}
              />
              <button
                type="button"
                className="mb-v2-mini-btn"
                disabled={!tex.trim()}
                onClick={() => {
                  addFavorite({
                    label: favLabel || tex.slice(0, 18),
                    category: favCat,
                    latex: tex,
                  });
                  setFavs(listFavorites());
                  setFavLabel("");
                }}
              >
                收藏当前公式
              </button>
            </div>
          </>
        )}

        {compat.warnings.length > 0 && (
          <div className="mb-v2-compat-warn" role="status">
            {compat.warnings.map((w, idx) => (
              <div key={idx}>兼容提示：{w}</div>
            ))}
          </div>
        )}

        {sympyOut && (
          <div className="mb-v2-sympy-box" role="status">
            {sympyOut.ok ? (
              <>
                <strong>
                  SymPy 结果：
                  {sympyOut.resultLatex ? (
                    <span
                      dangerouslySetInnerHTML={{
                        __html: renderFormulaPreviewHtml(sympyOut.resultLatex),
                      }}
                    />
                  ) : (
                    sympyOut.resultText
                  )}
                </strong>
                {sympyOut.resultLatex && (
                  <button
                    type="button"
                    className="mb-v2-mini-btn"
                    onClick={() => setTex(sympyOut.resultLatex)}
                  >
                    填入当前公式
                  </button>
                )}
              </>
            ) : (
              <span>{sympyOut.error}</span>
            )}
            <span className="mb-v2-sympy-notice">{sympyOut.notice}</span>
          </div>
        )}

        <div
          className="a4-fm-preview"
          aria-live="polite"
          style={{
            color,
            background: background !== "transparent" ? background : undefined,
          }}
        >
          {compat.valid ? (
            <div dangerouslySetInnerHTML={{ __html: html }} />
          ) : tex.trim() ? (
            <small>{compat.errors[0] || "LaTeX 命令或括号不完整"}</small>
          ) : (
            <small>输入、使用数学键盘或浏览公式库以实时预览</small>
          )}
        </div>

        {err && (
          <p className="a4-fm-err" role="alert">
            {err}
          </p>
        )}

        <div className="a4-fm-actions">
          <button type="button" onClick={onClose}>
            取消
          </button>
          {onBatchConfirm && /[\n;]/.test(tex) && (
            <button type="button" onClick={submitBatch}>
              批量插入多条
            </button>
          )}
          <button
            type="button"
            className="primary"
            disabled={!compat.valid}
            onClick={submit}
          >
            {editing ? "更新公式" : "插入页面"}
          </button>
        </div>
      </section>
    </div>
  );
}
