import React, { useCallback, useEffect, useRef, useState } from "react";
import { BUILTIN_TEMPLATES, TEMPLATE_CATEGORIES, listCustomTemplates, importGgbTemplateFile, updateCustomTemplate, deleteCustomTemplate, exportCustomTemplate } from "./templates";

export function TemplateDrawer({ open, onClose, onApplyBuiltin, onApplyCustom, onSaveCurrent, busy }) {
  const [items, setItems] = useState([]), [search, setSearch] = useState(""), [category, setCategory] = useState("全部");
  const [name, setName] = useState(""), [saveCategory, setSaveCategory] = useState("平面几何"), [status, setStatus] = useState("");
  const fileRef = useRef(null);
  const refresh = useCallback(async () => setItems(await listCustomTemplates()), []);
  useEffect(() => { if (open) refresh().catch((e) => setStatus(e.message)); }, [open, refresh]);
  if (!open) return null;
  const run = async (fn, success) => { try { await fn(); await refresh(); setStatus(success); } catch (e) { setStatus(e.message || String(e)); } };
  const all = [...BUILTIN_TEMPLATES, ...items].filter((t) => (category === "全部" || (category === "我的模板" ? t.kind === "custom" : t.category === category)) && `${t.name} ${t.category}`.toLowerCase().includes(search.toLowerCase()));
  return <div className="gg-tpl-drawer" role="dialog" aria-label="GeoGebra 常用模板库">
    <header><h2>GeoGebra 常用模板库</h2><button type="button" onClick={onClose} aria-label="关闭">×</button></header>
    <div className="gg-tpl-actions"><input placeholder="搜索模板名称或分类" value={search} onChange={(e) => setSearch(e.target.value)} />
      <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}>导入 .ggb 模板</button>
      <input ref={fileRef} type="file" accept=".ggb" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) run(() => importGgbTemplateFile(file), "导入成功"); }} />
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { if (!name.trim()) throw Error("请输入模板名称。"); await onSaveCurrent({ name: name.trim(), category: saveCategory }); setName(""); }, "保存成功"); }}>
        <span>保存当前构造为模板</span><input placeholder="模板名称" value={name} onChange={(e) => setName(e.target.value)} />
        <select value={saveCategory} onChange={(e) => setSaveCategory(e.target.value)}>{TEMPLATE_CATEGORIES.slice(1, 5).map((c) => <option key={c}>{c}</option>)}</select><button disabled={busy}>保存</button>
      </form>
    </div>
    <nav>{["全部", "我的模板", ...TEMPLATE_CATEGORIES.slice(1, 5)].map((c) => <button type="button" key={c} aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>)}</nav>
    <div className="gg-tpl-grid" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
      {all.map((tpl) => <article className="gg-tpl-card" key={tpl.id}><span>{tpl.kind === "custom" ? "自定义 .ggb" : "内置模板"}</span>{tpl.pinned && <span aria-label="已置顶">★</span>}<h3>{tpl.name}</h3><p>{tpl.kind === "custom" ? tpl.category : tpl.desc}</p>
        <button type="button" disabled={busy} onClick={() => run(() => tpl.kind === "custom" ? onApplyCustom(tpl) : onApplyBuiltin(tpl), "已应用模板")}>立即使用</button>
        {tpl.kind === "custom" && <><button type="button" disabled={busy} onClick={() => run(() => updateCustomTemplate(tpl.id, { pinned: !tpl.pinned }), tpl.pinned ? "已取消置顶" : "已置顶")}>{tpl.pinned ? "取消置顶" : "置顶"}</button><button type="button" disabled={busy} onClick={() => { const next = window.prompt("模板名称", tpl.name); if (next !== null) run(() => updateCustomTemplate(tpl.id, { name: next }), "已改名"); }}>改名</button><button type="button" disabled={busy} onClick={() => run(() => exportCustomTemplate(tpl), "已导出")}>导出</button><button type="button" disabled={busy} onClick={() => { if (window.confirm(`删除模板“${tpl.name}”？`)) run(() => deleteCustomTemplate(tpl.id), "已删除"); }}>删除</button></>}
      </article>)}
    </div><div role="status">{status}</div>
  </div>;
}
