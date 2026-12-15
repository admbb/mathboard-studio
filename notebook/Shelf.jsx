import React, { useState, useEffect } from "react";
import { LayoutGrid, List, Pin, FolderInput, Search } from "lucide-react";
import { meta } from "./model";
const prefix = "mathboard:book:1:";
function local(id) {
  try {
    return JSON.parse(localStorage.getItem(prefix + id)) || {};
  } catch {
    return {};
  }
}
function store(id, patch) {
  try {
    localStorage.setItem(
      prefix + id,
      JSON.stringify({ ...local(id), ...patch }),
    );
    return true;
  } catch {
    return false;
  }
}
export function remember(page) {
  if (page) store(meta(page).book, { page: page.id, last: Date.now() });
}
export function resume(all, id) {
  const data = local(id);
  return (
    all.find((p) => meta(p).book === id && p.id === data.page) ||
    all.find((p) => meta(p).book === id)
  );
}
function Preview({ preview, page }) {
  const node = React.useRef();
  const [visible, set] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => set(entry.isIntersecting),
      { rootMargin: "100px" },
    );
    observer.observe(node.current);
    return () => observer.disconnect();
  }, []);
  return (
    <span ref={node} className="nw-sample">
      {visible && preview(page)}
    </span>
  );
}
export default function Shelf({ all, open, close, preview }) {
  const [tiles, layout] = useState(() => {
    try {
      return localStorage.getItem("mathboard:shelf") !== "list";
    } catch {
      return true;
    }
  });
  const [q, query] = useState(""),
    [subject, select] = useState(""),
    [version, bump] = useState(0),
    [warning, warn] = useState("");
  const entries = new Map();
  for (const p of all) {
    const s = meta(p);
    if (!entries.has(s.book))
      entries.set(s.book, {
        id: s.book,
        title: s.title,
        pages: [],
        ...local(s.book),
      });
    entries.get(s.book).pages.push(p);
  }
  const books = [...entries.values()].sort(
    (a, b) =>
      Number(!!b.pinned) - Number(!!a.pinned) || (b.last || 0) - (a.last || 0),
  );
  const groups = [
    ...new Set(books.map((b) => b.subject).filter(Boolean)),
  ].sort();
  const matches = books.filter(
    (b) =>
      (!subject || b.subject === subject) &&
      [b.title, b.subject, ...b.pages.map((p) => meta(p).name)]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  function update(b, fields) {
    if (store(b.id, fields)) {
      bump(version + 1);
      warn("");
    } else warn("无法保存本机分类，请检查浏览器存储权限。");
  }
  useEffect(() => {
    const key = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  return (
    <div
      className="nw-shade"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        className="nw-shelf"
        role="dialog"
        aria-label="笔记书架"
        aria-modal="true"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header>
          <strong>我的笔记</strong>
          <small>当前画布 · {books.length} 本</small>
          <button
            aria-label={tiles ? "列表视图" : "网格视图"}
            title={tiles ? "列表视图" : "网格视图"}
            onClick={() => {
              try {
                localStorage.setItem(
                  "mathboard:shelf",
                  tiles ? "list" : "grid",
                );
              } catch {}
              layout(!tiles);
            }}
          >
            {tiles ? <List size={20} /> : <LayoutGrid size={20} />}
          </button>
          <button onClick={close}>关闭书架</button>
        </header>
        <div className="nw-search">
          <Search size={18} />
          <input
            aria-label="查找笔记"
            placeholder="搜索笔记、科目或页面名称"
            value={q}
            onChange={(e) => query(e.target.value)}
          />
          <select
            aria-label="筛选科目"
            value={subject}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">全部科目</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </div>
        <div className={"nw-shelf-list" + (tiles ? " nw-tiles" : "")}>
          {matches.map((b) => {
            const dest =
              b.pages.find(
                (p) =>
                  q.trim() &&
                  meta(p).name?.toLowerCase().includes(q.trim().toLowerCase()),
              ) ||
              b.pages.find((p) => p.id === b.page) ||
              b.pages[0];
            return (
              <article key={b.id}>
                <button className="nw-cover" onClick={() => open(dest)}>
                  <Preview key={dest.id} page={dest} preview={preview} />
                  <span>
                    <strong>{b.title}</strong>
                    <small>
                      {b.subject || "未分类"} · 第 {b.pages.indexOf(dest) + 1} /{" "}
                      {b.pages.length} 页
                      {meta(dest).name ? " · " + meta(dest).name : ""}
                    </small>
                  </span>
                </button>
                <button
                  title="设置科目"
                  aria-label={"设置科目 " + b.title}
                  onClick={() => {
                    const v = prompt("设置科目，留空取消分类", b.subject || "");
                    if (v !== null) {
                      select("");
                      update(b, { subject: v.trim().slice(0, 32) });
                    }
                  }}
                >
                  <FolderInput size={19} />
                </button>
                <button
                  title={b.pinned ? "取消置顶" : "置顶笔记"}
                  aria-label={"置顶 " + b.title}
                  aria-pressed={!!b.pinned}
                  onClick={() => update(b, { pinned: !b.pinned })}
                >
                  <Pin size={18} />
                </button>
              </article>
            );
          })}
          {!matches.length && <p>没有匹配的笔记，请尝试其他关键词或科目。</p>}
        </div>
        <small role="status">
          {warning || "点笔记继续书写。科目、置顶和阅读位置仅保存在此浏览器。"}
        </small>
      </section>
    </div>
  );
}
