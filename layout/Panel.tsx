import { readImages } from "./import";
import { setMany, get } from "idb-keyval";
import { modify, tx, uid } from "../notebook/model";
import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  prefs,
  paper,
  normalize,
  operations,
  flowOps,
  sizeOps,
  plan,
  applyPlan,
  bounds,
  union,
  inset,
} from "./engine";
import { geometry } from "../sdk/core";
import { download } from "../sdk/portable";
import "./style.css";
const labels = {
  margin: "页边距",
  gap: "列间距",
  rowGap: "行间距",
  space: "留白高度",
  maxW: "最大宽度",
  maxH: "最大高度",
  columns: "列数",
  rows: "每页行数 · 0 自动",
  threshold: "吸附距离 px",
  step: "网格间距",
};
const names = {
  align: "对齐分布",
  size: "尺寸",
  flow: "自动排列",
  settings: "吸附与模板",
};
const settingsKey = "smart.templates.v1";
function templates() {
  try {
    const rows = JSON.parse(localStorage.getItem(settingsKey) || "[]");
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}
function signature(el) {
  return JSON.stringify(
    el.map((e) => [
      e.id,
      e.version,
      e.versionNonce,
      e.locked,
      e.x,
      e.y,
      e.width,
      e.height,
      e.angle,
      e.frameId || "",
      e.containerId || "",
      e.groupIds || [],
      e.customData?.layoutGroup || "",
      e.boundElements?.length || 0,
      !!e.startBinding,
      !!e.endBinding,
    ]),
  );
}
export default function LayoutPanel({
  api,
  notebook,
  menu = false,
  hideMenu,
}: any) {
  const [ids, S] = useState<string[]>([]),
    [session, D] = useState(null),
    [tab, T] = useState("align"),
    [op, O] = useState(""),
    [c, C] = useState(prefs),
    [key, K] = useState(""),
    [error, E] = useState(""),
    [saved, L] = useState(templates),
    [name, N] = useState(""),
    [sheet, P] = useState(0);
  const [trim, Trim] = useState(false),
    [num, Num] = useState(false),
    [busy, Busy] = useState(false),
    [stale, setStale] = useState(false);
  const prev = useRef(""),
    latestNotebook = useRef(notebook);
  latestNotebook.current = notebook;
  useEffect(() => {
    function check() {
      const state = api.getAppState(),
        next = state.viewModeEnabled
          ? []
          : Object.keys(state.selectedElementIds).filter(
              (id) => state.selectedElementIds[id],
            );
      const token = JSON.stringify(next);
      if (prev.current !== token) {
        prev.current = token;
        S(next);
      }
    }
    check();
    return api.onChange?.(check);
  }, [api]);
  function open() {
    const scene = api.getSceneElements().slice(),
      a = api.getAppState();
    const nb = latestNotebook.current;
    const view = nb
      ? nb.pageBox || paper
      : (() => {
          const g = geometry(api);
          return {
            x: g.cx - a.width / g.k / 2,
            y: g.cy - a.height / g.k / 2,
            width: a.width / g.k,
            height: a.height / g.k,
          };
        })();
    C({
      ...prefs(),
      ...(!notebook
        ? { snap: !!a.objectsSnapModeEnabled, grid: !!a.gridModeEnabled }
        : {}),
    });
    D({ scene, view, ids, version: signature(scene), page: notebook?.page.id });
    setStale(false);
    K(ids[0] || "");
    E("");
    T(ids.length ? "align" : "settings");
    O("");
    P(0);
    hideMenu?.();
  }
  function refreshSession() {
    if (!session) return;
    const latestScene = api.getSceneElements().slice(),
      a = api.getAppState(),
      nb = latestNotebook.current;
    const view = nb
      ? nb.pageBox || paper
      : (() => {
          const g = geometry(api);
          return {
            x: g.cx - a.width / g.k / 2,
            y: g.cy - a.height / g.k / 2,
            width: a.width / g.k,
            height: a.height / g.k,
          };
        })();
    if (session.batch) {
      const batchEls = session.batch.map(({ element, fileEntry }) =>
        nb ? { ...element, url: fileEntry.dataURL } : element,
      );
      D({
        ...session,
        base: latestScene,
        scene: [...latestScene, ...batchEls],
        version: signature(latestScene),
        page: nb?.page.id,
        view,
      });
    } else {
      const present = new Set(latestScene.map((e) => e.id));
      const kept = session.ids.filter((id) => present.has(id));
      D({
        ...session,
        scene: latestScene,
        ids: kept,
        version: signature(latestScene),
        page: nb?.page.id,
        view,
      });
      if (!kept.includes(key)) K(kept[0] || "");
    }
    setStale(false);
    E("");
    P(0);
  }
  useEffect(() => {
    window.addEventListener("smart-layout", open);
    return () => window.removeEventListener("smart-layout", open);
  });
  useEffect(() => {
    if (!session) return;
    const watch = () => {
      const changed =
        session.page !== latestNotebook.current?.page.id ||
        session.version !== signature(api.getSceneElements());
      setStale(changed);
    };
    watch();
    return api.onChange?.(watch);
  }, [api, session]);
  const result = useMemo(() => {
    if (!session || !op) return {};
    try {
      return {
        data: plan(
          session.scene,
          session.ids,
          op,
          normalize(c),
          session.view,
          !!notebook,
          key,
        ),
      };
    } catch (e) {
      return { msg: e.message };
    }
  }, [session, op, c, key]);
  const r = result.data;
  const max = r ? Math.max(0, ...r.pages.values()) : 0;
  const index = Math.min(sheet, max);
  function config(patch) {
    C({ ...c, ...patch });
    E("");
    P(0);
  }
  async function importBatch(files: File[]) {
    if (!files.length) return;
    Busy(true);
    try {
      const batch = await readImages(files, trim, num);
      const elements = batch.map(({ element, fileEntry }) =>
        notebook ? { ...element, url: fileEntry.dataURL } : element,
      );
      const base = session.base || session.scene;
      D({
        ...session,
        base,
        scene: [...base, ...elements],
        ids: elements.map((e) => e.id),
        batch,
      });
      T("flow");
      K(elements[0].id);
      choose("grid");
    } catch (e) {
      E(e.message);
    } finally {
      Busy(false);
    }
  }
  async function apply() {
    try {
      const nb = latestNotebook.current;
      if (api.getAppState().viewModeEnabled) throw Error("当前只读");
      if (
        session.page !== nb?.page.id ||
        session.version !== signature(api.getSceneElements())
      ) {
        setStale(true);
        throw Error("页面已变化，请刷新预览或取消后重新选择");
      }
      const next = normalize(c);
      if (session.batch) {
        if (!r) throw Error("请先选择排列方式");
        Busy(true);
        await setMany(
          session.batch.map((row) => [
            "layout-original:" + row.element.fileId,
            row.original,
          ]),
        );
        if (
          api.getAppState().viewModeEnabled ||
          session.page !== latestNotebook.current?.page.id ||
          session.version !== signature(api.getSceneElements())
        ) {
          setStale(true);
          throw Error("内容已修改，请刷新预览或重新导入");
        }
      }
      localStorage.setItem("smart.layout", JSON.stringify(next));
      if (r) applyPlan(api, latestNotebook.current, r, session.batch);
      if (!latestNotebook.current && tab === "settings") {
        const a = api.getAppState();
        if (
          a.objectsSnapModeEnabled !== next.snap ||
          a.gridModeEnabled !== next.grid
        )
          api.updateScene({
            appState: {
              objectsSnapModeEnabled: next.snap,
              gridModeEnabled: next.grid,
            },
            captureUpdate: "NEVER",
          });
      }
      D(null);
    } catch (e) {
      E(e.message);
    } finally {
      Busy(false);
    }
  }
  function store(rows) {
    try {
      localStorage.setItem(settingsKey, JSON.stringify(rows));
      L(rows);
    } catch {
      E("保存失败，请检查浏览器空间");
    }
  }
  function choose(k) {
    E("");
    O(k);
    P(0);
  }
  function actions(keys) {
    return (
      <div className="sl-options">
        {keys.map((k) => (
          <button key={k} aria-pressed={op === k} onClick={() => choose(k)}>
            {operations[k]}
          </button>
        ))}
      </div>
    );
  }
  function numbers(keys) {
    return (
      <div className="sl-numbers">
        {keys.map((k) => (
          <label key={k}>
            {labels[k]}
            <input
              type="number"
              min={0}
              value={c[k]}
              onChange={(e) => config({ [k]: Number(e.target.value) })}
              onBlur={() => C(normalize(c))}
            />
          </label>
        ))}
      </div>
    );
  }
  const check = (k, title) => (
    <label>
      <input
        type="checkbox"
        checked={c[k]}
        onChange={(e) => config({ [k]: e.target.checked })}
      />
      {title}
    </label>
  );
  const chosen = new Set(session?.ids || []);
  const selectable = session?.scene.filter((e) => chosen.has(e.id)) || [];
  const canEqAlign =
    selectable.length >= 2 &&
    selectable.every(
      (e) => typeof e.customData?.excalimath_latex === "string",
    );
  const boxes = selectable.map(bounds);
  const page = session?.view || notebook?.pageBox || paper;
  const preview = r ? r.blocks.filter((b) => (b.p || 0) === index) : boxes;
  const frame = inset(union([page, ...preview]), -18);
  const safe = inset(page, normalize(c).margin);
  const controls = menu ? (
    <button onClick={open}>对齐与排版</button>
  ) : ids.length > 0 && !session ? (
    <button className="sl-trigger" onClick={open}>
      对齐与排版
    </button>
  ) : null;
  return (
    <>
      {controls}
      {session && (
        <div
          className="sl-shade"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape" && !busy) D(null);
          }}
        >
          <section
            className="sl-panel"
            role="dialog"
            aria-label="对齐与排版"
            aria-modal="true"
          >
            <div className="sl-top">
              <strong>对齐与排版</strong>
              <span>
                {selectable.length} 项 · {notebook ? "A4" : "当前视口"}
              </span>
              <button autoFocus disabled={busy} onClick={() => D(null)}>
                取消
              </button>
            </div>
            <div className="sl-grid">
              <div className="sl-preview">
                <svg
                  aria-label="排版位置预览"
                  viewBox={[frame.x, frame.y, frame.width, frame.height].join(
                    " ",
                  )}
                >
                  <rect
                    {...page}
                    fill="white"
                    stroke="#c1ccdd"
                    vectorEffect="non-scaling-stroke"
                  />
                  {safe.width > 0 && safe.height > 0 && (
                    <rect
                      {...safe}
                      stroke="#90aaca"
                      strokeDasharray="5 4"
                      fill="none"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                  {!index &&
                    session.scene
                      .filter(
                        (e) =>
                          !r?.changes.has(e.id) && !(!r && chosen.has(e.id)),
                      )
                      .slice(0, 1500)
                      .map((e) => (
                        <rect
                          key={e.id}
                          {...bounds(e)}
                          fill="#72839a"
                          opacity=".28"
                        />
                      ))}
                  {preview.map((b, i) => (
                    <rect
                      key={i}
                      x={b.x}
                      y={b.y}
                      width={b.width}
                      height={b.height}
                      fill="#4b90f64d"
                      stroke="#2369cc"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </svg>
                <small>蓝色为选区外框 · 灰色为保留内容</small>
                {max > 0 && (
                  <div>
                    <button disabled={!index} onClick={() => P(index - 1)}>
                      上页
                    </button>{" "}
                    {index + 1} / {max + 1}{" "}
                    <button
                      disabled={index === max}
                      onClick={() => P(index + 1)}
                    >
                      下页
                    </button>
                  </div>
                )}
              </div>
              <div className="sl-controls">
                <div className="sl-tabs">
                  {Object.entries(names).map(([k, v]) => (
                    <button
                      aria-pressed={tab === k}
                      key={k}
                      disabled={
                        busy ||
                        (!session.ids.length && k !== "settings") ||
                        (!!session.batch && k !== "flow")
                      }
                      onClick={() => {
                        T(k);
                        choose("");
                      }}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                {(tab === "align" || tab === "size") && (
                  <>
                    {tab === "align" && (
                      <label>
                        对齐基准
                        <select
                          value={c.anchor}
                          onChange={(e) => config({ anchor: e.target.value })}
                        >
                          <option value="selection">选区边界</option>
                          <option value="key">关键对象</option>
                          <option value="page">
                            {notebook ? "当前页面" : "可见画布"}
                          </option>
                          <option value="safe">安全区域</option>
                        </select>
                      </label>
                    )}
                    {(c.anchor === "key" || tab === "size") && (
                      <label>
                        关键对象
                        <select value={key} onChange={(e) => K(e.target.value)}>
                          {selectable.map((e, i) => (
                            <option key={e.id} value={e.id}>
                              {i + 1} ·{" "}
                              {e.customData?.excalimath_latex ||
                                e.customData?.mathObject?.title ||
                                e.type}{" "}
                              · {Math.round(e.width)}×{Math.round(e.height)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {tab === "align"
                      ? actions([
                          "left",
                          "cx",
                          "right",
                          "top",
                          "cy",
                          "bottom",
                          "dx",
                          "dy",
                          "center",
                          ...(canEqAlign ? ["eqAlign"] : []),
                          "link",
                          "unlink",
                        ])
                      : actions(sizeOps)}
                    {numbers(["margin"])}
                    {tab === "size" &&
                      selectable.length === 1 &&
                      selectable[0].customData?.layoutImage &&
                      !selectable[0].locked && (
                        <button
                          onClick={async () => {
                            const e = selectable[0];
                            try {
                              if (api.getAppState().viewModeEnabled)
                                throw Error("当前只读");
                              const url = await get(
                                "layout-original:" + e.fileId,
                              );
                              if (!url) throw Error("本机不存在原图");
                              if (
                                api.getAppState().viewModeEnabled ||
                                session.page !== latestNotebook.current?.page.id ||
                                session.version !==
                                  signature(api.getSceneElements())
                              ) {
                                setStale(true);
                                throw Error("原对象已修改，请刷新预览");
                              }
                              const { originalWidth: w, originalHeight: h } =
                                e.customData.layoutImage;
                              const k = Math.min(e.width / w, e.height / h);
                              const id = uid();
                              const next = modify(e, {
                                width: w * k,
                                height: h * k,
                                fileId: id,
                                crop: null,
                                customData: {
                                  ...e.customData,
                                  layoutImage: null,
                                  layoutOriginal: null,
                                },
                                ...(notebook ? { url } : {}),
                              });
                              api.addFiles([
                                {
                                  id,
                                  mimeType: url.split(";")[0].slice(5),
                                  dataURL: url,
                                  created: Date.now(),
                                },
                              ]);
                              tx(api, new Map([[e.id, next]]), [], [next]);
                              D(null);
                            } catch (err) {
                              E(err.message);
                            }
                          }}
                        >
                          恢复原图（移除编号和裁剪）
                        </button>
                      )}
                    <small>
                      关联后整体移动。统一尺寸保持长宽比，恢复尺寸以首次排版前为准。
                    </small>
                  </>
                )}
                {tab === "flow" && (
                  <>
                    {actions(flowOps.filter((k) => notebook || k !== "single"))}
                    <label>
                      排序
                      <select
                        value={c.sort}
                        onChange={(e) => config({ sort: e.target.value })}
                      >
                        <option value="position">从上到下</option>
                        <option value="stack">图层顺序</option>
                        <option value="time">截图时间</option>
                      </select>
                    </label>
                    <label>
                      列内对齐
                      <select
                        value={c.align}
                        onChange={(e) => config({ align: e.target.value })}
                      >
                        <option value="left">靠左</option>
                        <option value="center">居中</option>
                        <option value="right">靠右</option>
                      </select>
                    </label>
                    {numbers([
                      "margin",
                      "gap",
                      "rowGap",
                      "space",
                      "maxW",
                      "maxH",
                      ...(notebook ? ["rows"] : []),
                      "columns",
                    ])}
                    {notebook && check("paginate", "空间不足时自动分页")}
                    {check("structure", "结构化排列 · 避让并预留书写空间")}
                    {check("pushDown", "允许推移下方未锁定对象")}
                    {notebook && check("reflow", "溢流优先填入后续已有页")}
                    <small>
                      网格和瀑布流使用自定义列数。纸面始终避开未选内容。组合与笔迹只移动，不缩放。
                    </small>
                  </>
                )}
                {(tab === "settings" || tab === "flow") && (
                  <details open={tab === "settings"}>
                    <summary>批量导入图片</summary>
                    <label>
                      <input
                        type="checkbox"
                        checked={trim}
                        onChange={(e) => Trim(e.target.checked)}
                      />
                      裁剪白边
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={num}
                        onChange={(e) => Num(e.target.checked)}
                      />
                      按导入顺序编号并添加文件名
                    </label>
                    <label>
                      选择图片
                      <input
                        aria-label="批量选择图片"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        disabled={busy}
                        onChange={(e) => {
                          importBatch(Array.from(e.target.files));
                          e.target.value = "";
                        }}
                      />
                    </label>
                    <small>
                      先设置裁剪和编号，再选择文件。原图仅在本机保留。
                    </small>
                  </details>
                )}
                {tab === "settings" && (
                  <>
                    {check(
                      "snap",
                      notebook
                        ? "智能吸附 · 拖动时按 Alt 暂停"
                        : "白板原生对象吸附",
                    )}
                    {check("grid", "网格吸附")}
                    {notebook ? (
                      numbers(["threshold", "step"])
                    ) : (
                      <small>使用原生吸附距离，拖动时按 Ctrl 临时切换。</small>
                    )}
                  </>
                )}
                {(tab === "flow" || tab === "settings") && (
                  <details open={tab === "settings"}>
                    <summary>我的模板</summary>
                    <div className="sl-line">
                      <input
                        placeholder="模板名称"
                        maxLength={40}
                        value={name}
                        onChange={(e) => N(e.target.value)}
                      />
                      <button
                        disabled={!name.trim() || !op}
                        onClick={() =>
                          store([
                            {
                              name: name.trim(),
                              op,
                              c: normalize(c),
                              favorite:
                                saved.find((t) => t.name === name.trim())
                                  ?.favorite || false,
                            },
                            ...saved.filter((t) => t.name !== name.trim()),
                          ])
                        }
                      >
                        保存模板
                      </button>
                    </div>
                    <small>
                      自动排列中选好布局再保存。同名覆盖，改名另存。
                    </small>
                    {[...saved]
                      .sort(
                        (a, b) => Number(!!b.favorite) - Number(!!a.favorite),
                      )
                      .map((t) => (
                        <div key={t.name} className="sl-line">
                          <button
                            disabled={
                              !session.ids.length ||
                              (!notebook && t.op === "single")
                            }
                            onClick={() => {
                              T("flow");
                              choose(t.op);
                              N(t.name);
                              C({
                                ...normalize(t.c),
                                grid: c.grid,
                                snap: c.snap,
                              });
                            }}
                          >
                            {t.name}
                          </button>
                          <button
                            aria-label="收藏模板"
                            aria-pressed={!!t.favorite}
                            onClick={() =>
                              store(
                                saved.map((a) =>
                                  a === t ? { ...a, favorite: !a.favorite } : a,
                                ),
                              )
                            }
                          >
                            {t.favorite ? "★" : "☆"}
                          </button>
                          <button
                            onClick={() => store(saved.filter((a) => a !== t))}
                          >
                            删除
                          </button>
                        </div>
                      ))}
                    {saved.length > 0 && (
                      <button
                        onClick={() =>
                          download(
                            JSON.stringify({ version: 1, templates: saved }),
                            "application/json",
                            "layout.json",
                          )
                        }
                      >
                        导出模板
                      </button>
                    )}
                    <label>
                      导入模板
                      <input
                        type="file"
                        accept=".json"
                        onChange={async (e) => {
                          try {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            if (file.size > 200000) throw Error();
                            const json = JSON.parse(await file.text());
                            if (
                              json.version !== 1 ||
                              !Array.isArray(json.templates) ||
                              json.templates.length > 100
                            )
                              throw Error();
                            const rows = json.templates.map((t) => {
                              if (
                                !flowOps.includes(t.op) ||
                                typeof t.name !== "string" ||
                                !t.name.trim() ||
                                t.name.length > 40
                              )
                                throw Error();
                              return {
                                op: t.op,
                                c: normalize(t.c),
                                name: t.name.trim(),
                                favorite: t.favorite === true,
                              };
                            });
                            store([
                              ...new Map(
                                [...saved, ...rows].map((t) => [t.name, t]),
                              ).values(),
                            ]);
                          } catch {
                            E("模板格式错误或超出限制");
                          }
                        }}
                      />
                    </label>
                  </details>
                )}
              </div>
            </div>
            <div className="sl-bottom">
              <span role="status">
                {busy
                  ? "正在处理…"
                  : error ||
                    result.msg ||
                    (stale
                      ? "协作或画布内容已变更，请先刷新预览"
                      : r
                        ? operations[op] +
                          " · " +
                          r.changes.size +
                          " 项" +
                          (max ? " · 新增 " + max + " 页" : "") +
                          (r.skipped ? " · 已保护 " + r.skipped + " 组" : "") +
                          (r.warnings ? " · 与已有内容重叠" : "")
                        : "请先预览，再应用")}
              </span>
              {stale && (
                <button disabled={busy} onClick={refreshSession}>
                  刷新预览
                </button>
              )}
              {notebook &&
                !c.paginate &&
                result.msg?.includes("自动分页") && (
                  <button
                    disabled={busy}
                    onClick={() => config({ paginate: true })}
                  >
                    开启自动分页
                  </button>
                )}
              <button
                disabled={busy || (!r && tab !== "settings")}
                onClick={apply}
              >
                {tab === "settings" ? "保存设置" : "应用排版"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
