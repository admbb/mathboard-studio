import { createCustomCoverFromFile, createCustomCoverFromDataUrl, loadCoverFromAsset, refreshVideoCover } from "./video/thumbnailProvider";
import LayoutPanel from "../layout/Panel";
import Video from "./Video";
import { stamp } from "./capture";
import {
  backup,
  restore,
  exportLink,
  exportLib,
  exportMathObject,
  importMathObject,
  exportExcalidrawFile,
} from "./portable";
import { detect, storeFile } from "./media";
import React, { useState, useEffect, useRef, useLayoutEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { getStroke } from "perfect-freehand";
import { PlusCircle } from "lucide-react";
import { get, set, update, keys } from "idb-keyval";
import {
  plugins,
  geometry,
  validate,
  write,
  dataOf,
  Resource,
  ObjectData,
  Mode,
  Instance,
  VW,
  VH,
} from "./core";
import {
  capabilitiesFor,
  parseVideoInput,
  providerLabel,
  resolveVideoSource,
} from "./video/providers";
import { pauseAll } from "./video/playbackManager";
import { validateVideoUrl } from "./video/security";
import { modify, tx } from "../notebook/model";
import "./plugins";
import "./objects.css";

function Annotation({
  data,
  save,
  erase,
  marker = false,
  transparent = false,
  operation = "",
  onGesture = null,
}) {
  const path = useRef(null),
    gesture = useRef(null);
  function move(e) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const r = e.currentTarget.getBoundingClientRect(),
      x = ((e.clientX - r.left) * VW) / r.width,
      y = ((e.clientY - r.top) * VH) / r.height;
    if (erase) {
      for (const p of e.currentTarget.querySelectorAll("path[data-index]"))
        if (
          p.isPointInFill(new DOMPoint(x, y)) ||
          p.isPointInStroke(new DOMPoint(x, y))
        ) {
          g.removed.add(+p.dataset.index);
          p.style.visibility = "hidden";
        }
      return;
    }
    if (g.points.length >= 2000) return;
    g.points.push([x, y, e.pressure || 0.5]);
    if (["lasso", "move"].includes(operation)) {
      path.current.setAttribute(
        "d",
        "M" + g.points.map(([x, y]) => x + "," + y).join("L"),
      );
      return;
    }
    g.d =
      "M" +
      getStroke(
        operation === "line" ? [g.points[0], g.points.at(-1)] : g.points,
        {
          size: operation === "pixel" ? 24 : marker ? 32 : 6,
          thinning: operation === "pixel" || operation === "line" ? 0 : 0.5,
          last: !!operation,
          simulatePressure: e.pointerType !== "pen",
        },
      )
        .map(([a, b]) => a.toFixed(1) + "," + b.toFixed(1))
        .join("L") +
      "Z";
    path.current.setAttribute("d", g.d);
  }
  function end(e) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    path.current.removeAttribute("d");
    for (const p of e.currentTarget.querySelectorAll("path"))
      p.style.visibility = "";
    if (e.type === "pointercancel") return;
    if (onGesture && ["pixel", "lasso", "move"].includes(operation))
      return onGesture(g.points);
    if (erase && g.removed.size)
      save(data.ink.filter((_, i) => !g.removed.has(i)));
    else if (g.d && data.ink.length < 2000 && g.d.length <= 80000)
      save([...data.ink, g.d]);
  }
  return (
    <svg
      className="mo-ink"
      viewBox="0 0 960 540"
      preserveAspectRatio="none"
      fill={marker ? "#ffd40085" : "#c92a47"}
      onPointerDown={(e) => {
        if (gesture.current || e.button) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        gesture.current = { id: e.pointerId, points: [], removed: new Set() };
        move(e);
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {data.ink.map((d, i) => (
        <path
          key={i}
          data-index={i}
          fill={transparent ? "transparent" : undefined}
          d={d}
          stroke="transparent"
          strokeWidth={18}
        />
      ))}
      <path
        ref={path}
        {...(["lasso", "move"].includes(operation)
          ? {
              fill: "none",
              stroke: "#239cfe",
              strokeWidth: 3,
              strokeDasharray: "7 4",
            }
          : operation === "pixel"
            ? { fill: "#b9cbe799" }
            : {})}
      />
    </svg>
  );
}
function Runtime({ id, data, mode, save, erase, retry, snap, onForceStop }) {
  const ref = useRef<HTMLDivElement>(null),
    inst = useRef<Instance>(),
    latest = useRef(save),
    forceStopRef = useRef(onForceStop);
  latest.current = save;
  forceStopRef.current = onForceStop;
  const [status, S] = useState("正在加载…"),
    [missing, setMissing] = useState(false);
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) inst.current?.pause?.();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  useEffect(() => {
    let alive = true,
      blob = "",
      timer = setTimeout(() => S("加载超时，可重试或外部打开"), 15000);
    const finish = (msg = "") => {
      if (alive) {
        clearTimeout(timer);
        S(msg);
      }
    };
    const root = ref.current!;
    const observer = new ResizeObserver(() =>
      inst.current?.resize?.(root.clientWidth, root.clientHeight),
    );
    async function load() {
      if (alive) setMissing(false);
      let source: string;
      if (data.asset) {
        const file = await get("mo:file:" + data.asset);
        if (!alive) return;
        if (!(file instanceof Blob)) {
          setMissing(true);
          throw Error("当前设备缺少原文件");
        }
        source = blob = URL.createObjectURL(file);
      } else {
        source = data.video?.embedUrl
          ? validateVideoUrl(data.video.canonicalUrl || data.url)
          : validate(data.url);
      }
      inst.current = plugins.get(data.type)!.mount({
        root,
        source,
        id,
        data,
        save: (state) => {
          if (alive) latest.current({ state });
        },
        ready: () => finish(),
        error: finish,
        onForceStop: () => {
          if (alive) forceStopRef.current?.();
        },
      });
      snap.current = inst.current?.snapshot;
      observer.observe(root);
      inst.current.setMode?.(mode);
    }
    load().catch((e) => finish(e.message));
    return () => {
      alive = false;
      snap.current = null;
      clearTimeout(timer);
      observer.disconnect();
      try {
        inst.current?.dispose();
      } finally {
        if (blob) URL.revokeObjectURL(blob);
      }
    };
  }, []);
  useEffect(() => inst.current?.setMode?.(mode), [mode]);
  return (
    <>
      <div
        className="mo-host"
        ref={ref}
        style={{ pointerEvents: mode === "write" ? "none" : "auto" }}
      />
      {mode === "write" ? (
        <Annotation data={data} save={(ink) => save({ ink })} erase={erase} />
      ) : (
        <svg
          className="mo-ink"
          style={{ pointerEvents: "none" }}
          viewBox="0 0 960 540"
          preserveAspectRatio="none"
        >
          {data.ink.map((d, i) => (
            <path key={i} d={d} fill="#c92a47" />
          ))}
        </svg>
      )}
      {status && (
        <div className="mo-alert">
          <span>{status}</span>
          <div className="mo-alert-actions">
            {missing && data.asset && (
              <label className="mo-relink">
                重新关联本机文件
                <input
                  hidden
                  type="file"
                  accept=".html,.htm,.gif,.apng,.png,.jpg,.jpeg,.svg,.avif,.webp,.mp3,.wav,.m4a,.aac,.mp4,.mov,.webm,.ogg"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    const kind = detect(f.name);
                    if (
                      kind === "web" ||
                      kind !== data.type ||
                      !f.type.startsWith(
                        data.type === "html" ? "text/html" : data.type + "/",
                      )
                    ) {
                      S("文件类型不匹配，请选择对应原文件");
                      return;
                    }
                    await set("mo:file:" + data.asset, f);
                    setMissing(false);
                    retry();
                  }}
                />
              </label>
            )}
            <button onClick={retry}>重试</button>
            {!data.asset && (data.video?.canonicalUrl || data.url) && (
              <button
                onClick={() => {
                  try {
                    window.open(
                      validateVideoUrl(data.video?.canonicalUrl || data.url),
                      "_blank",
                      "noopener,noreferrer",
                    );
                  } catch {}
                }}
              >
                外部打开原视频
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
const empty: Resource = { url: "", title: "", type: "web" };
const key = "mo:resources:v1";
export default function Objects({
  api,
  surface,
  select,
  pages,
  transfer,
  notebook,
}: any) {
  const paper = !!surface;
  const [clip, watch] = useState(null),
    [shot, selectShot] = useState(null);
  useEffect(() => {
    watch(null);
  }, [notebook?.book.id]);
  function launch(source) {
    reset();
    pauseAll();
    notebook?.collapse();
    if (
      !source ||
      typeof source.objectId !== "string" ||
      !Number.isFinite(source.time) ||
      typeof source.title !== "string" ||
      typeof source.url !== "string"
    )
      return;
    watch({ ...source });
    api.updateScene({ appState: { selectedElementIds: {} } });
  }
  const [fileReady, loaded] = useState(true);
  const [item, pick] = useState<any>(),
    [mode, M] = useState<Mode>("object"),
    [dialog, D] = useState(false),
    [draft, F] = useState<Resource>(empty),
    [error, E] = useState(""),
    [resolving, setResolving] = useState(false),
    [resolveHint, setResolveHint] = useState(""),
    [fallbackUrl, setFallbackUrl] = useState(""),
    [more, B] = useState(false),
    [full, H] = useState(false),
    [erase, A] = useState(false),
    [version, V] = useState(0),
    [list, L] = useState<Resource[]>([]),
    [query, Q] = useState(""),
    [category, setCategory] = useState("全部"),
    [cachedCount, setCachedCount] = useState(0),
    [editing, J] = useState(false),
    [editWidth, setEditWidth] = useState(560),
    [editHeight, setEditHeight] = useState(315),
    [keepRatio, setKeepRatio] = useState(true);
  const snap = useRef(null);
  const resolveTimer = useRef<ReturnType<typeof setTimeout>>();
  const resolveSeqRef = useRef(0);
  function closeDialog() { ++resolveSeqRef.current; clearTimeout(resolveTimer.current); setResolving(false); D(false); }
  useEffect(() => () => { ++resolveSeqRef.current; clearTimeout(resolveTimer.current); }, []);
  const coverClickTimer = useRef<ReturnType<typeof setTimeout>>();
  const box = useRef<HTMLDivElement>(null),
    bar = useRef<HTMLDivElement>(null);
  const d = dataOf(item);
  const parsedDraft = useMemo(
    () => (draft.asset ? null : parseVideoInput(draft.url)),
    [draft.url, draft.asset],
  );
  const videoCaps = useMemo(() => (d ? capabilitiesFor(d) : null), [d]);
  function reset() {
    M("object");
    H(false);
    B(false);
    A(false);
  }
  useEffect(() => {
    reset();
  }, [notebook?.page?.id]);
  useLayoutEffect(() => {
    const check = () => {
      const a = api.getAppState(),
        ids = Object.keys(a.selectedElementIds).filter(
          (k) => a.selectedElementIds[k],
        );
      const selected =
        ids.length === 1 && !a.viewModeEnabled
          ? (api.getSceneElementsMapIncludingDeleted?.().get(ids[0]) ??
            api.getSceneElements().find((e) => e.id === ids[0]))
          : null;
      selectShot(selected?.customData?.videoFrame ? selected : null);
      const e =
        selected?.customData?.mathObject && !selected.isDeleted
          ? selected
          : null;
      pick((prev) =>
        prev?.id === e?.id && prev?.version === e?.version ? prev : e,
      );
    };
    check();
    return api.onChange?.(check);
  }, [api]);
  useLayoutEffect(() => {
    clearTimeout(coverClickTimer.current);
    reset();
    return () => clearTimeout(coverClickTimer.current);
  }, [item?.id, d?.url, d?.asset, d?.type]);
  useEffect(() => {
    if (mode === "object") return;
    const key = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        reset();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [mode]);
  useEffect(() => {
    if (!dialog) return;
    get(key)
      .then((v) => L(v || []))
      .catch(() => E("资源库读取失败"));
    keys()
      .then((ks) =>
        setCachedCount(ks.filter((k) => String(k).startsWith("mo:file:")).length),
      )
      .catch(() => {});
  }, [dialog]);
  useLayoutEffect(() => {
    if (!item || !d || dialog) return;
    let frame;
    function place() {
      if (!box.current || !bar.current) return;
      const { x, y, k, clip } = geometry(api, surface?.current),
        r = box.current.style,
        t = bar.current.style;
      const left = x + item.x * k,
        top = y + item.y * k,
        w = item.width * k,
        h = item.height * k;
      const l = Math.max(0, clip.left),
        a = Math.max(0, clip.top),
        b = Math.min(innerHeight, clip.bottom),
        right = Math.min(innerWidth, clip.right);
      if (!full) {
        Object.assign(r, {
          left: left + "px",
          top: top + "px",
          width: w + "px",
          height: h + "px",
          clipPath:
            "inset(" +
            [a - top, left + w - right, top + h - b, l - left]
              .map((v) => Math.max(0, v) + "px")
              .join(" ") +
            ")",
        });
        if (top + h < a || top > b || left + w < l || left > right) {
          if (mode !== "object") reset();
          t.visibility = "hidden";
        } else t.visibility = "";
      } else
        Object.assign(r, {
          left: "0",
          top: "62px",
          width: "100vw",
          height: "calc(100dvh - 62px)",
          clipPath: "none",
        });
      const bw = bar.current.offsetWidth,
        bh = bar.current.offsetHeight;
      t.left =
        Math.max(
          5,
          Math.min(
            innerWidth - bw - 5,
            (full ? innerWidth / 2 : left + w / 2) - bw / 2,
          ),
        ) + "px";
      t.top =
        (full
          ? 5
          : Math.max(
              6,
              Math.min(
                innerHeight - bh - 6,
                top > bh + 8 ? top - bh - 6 : top + h + 6,
              ),
            )) + "px";
      const barLeft = parseFloat(t.left), barTop = parseFloat(t.top);
      const popWidth = Math.min(340, innerWidth - 24);
      t.setProperty("--mo-pop-left", Math.max(12, Math.min(innerWidth - popWidth - 12, barLeft + bw - popWidth)) + "px");
      t.setProperty("--mo-pop-top", Math.min(barTop + bh + 6, innerHeight - 60) + "px");
    }
    place();
    window.addEventListener("scroll", placeOnce, true);
    function placeOnce() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    }
    const off = api.onChange?.(placeOnce);
    window.addEventListener("resize", placeOnce);
    const ro = new ResizeObserver(placeOnce);
    if (bar.current) ro.observe(bar.current);
    if (surface?.current) ro.observe(surface.current);
    return () => {
      off?.();
      ro.disconnect();
      window.removeEventListener("resize", placeOnce);
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", placeOnce, true);
    };
  }, [api, item, mode, more, full, dialog]);
  useEffect(() => {
    if (mode === "object" || full || !box.current) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry && !entry.isIntersecting) reset();
      },
      { threshold: 0.01 },
    );
    io.observe(box.current);
    return () => io.disconnect();
  }, [mode, full, item?.id]);
  function patch(fields) {
    const e = api.getSceneElements().find((e) => e.id === item.id);
    if (e) tx(api, new Map([[e.id, modify(e, fields)]]), [], [e]);
  }
  function save(fields) {
    const e = api.getSceneElements().find((e) => e.id === item.id);
    if (!e || e.locked || !dataOf(e) || api.getAppState().viewModeEnabled)
      return;
    const next = { ...dataOf(e), ...fields };
    if (
      fields.state !== undefined &&
      JSON.stringify(dataOf(e).state) === JSON.stringify(fields.state)
    )
      return;
    if (fields.ink || fields.cover || fields.video) write(api, next, {}, e);
    else patch({ customData: { ...e.customData, mathObject: next } });
  }
  useEffect(() => {
    let cancelled = false;
    const requests = new Set<string>();
    const scan = () => {
      for (const element of api.getSceneElements()) {
        const value = dataOf(element); const spec = value?.video; const id = spec?.coverAssetId;
        if (element.isDeleted || value?.type !== "video" || !id || spec.coverDataUrl) continue;
        const requestKey = element.id + "|" + id;
        if (requests.has(requestKey)) continue;
        requests.add(requestKey);
        loadCoverFromAsset(id).then(cover => {
          if (cancelled || !cover) return;
          const current = api.getSceneElements().find(e => e.id === element.id && !e.isDeleted);
          const latest = current && dataOf(current);
          if (!latest?.video || latest.video.coverAssetId !== id || latest.video.coverDataUrl) return;
          write(api, { ...latest, cover, video: { ...latest.video, coverDataUrl: cover } }, {}, current);
        }).catch(() => {});
      }
    };
    scan(); const off = api.onChange?.(scan);
    return () => { cancelled = true; off?.(); };
  }, [api, notebook?.page?.id]);
  function chooseCover(onResult: (cover: Awaited<ReturnType<typeof createCustomCoverFromFile>>) => void) {
    const input = document.createElement("input"); input.type = "file"; input.accept = "image/jpeg,image/png,image/webp";
    input.onchange = async () => { const file = input.files?.[0]; if (!file) return; try { onResult(await createCustomCoverFromFile(file)); } catch (e: any) { E(e?.message || "封面读取失败"); } };
    input.click();
  }
  async function refreshDraftCover() {
    if (!draft.video) return; const seq = ++resolveSeqRef.current; setResolving(true);
    const result = await refreshVideoCover(draft.video);
    if (seq !== resolveSeqRef.current) return;
    setResolving(false); if (result.coverDataUrl) F({ ...draft, cover: result.coverDataUrl, video: { ...draft.video, ...result } }); else E("封面获取失败，可继续插入或上传自定义封面");
  }
  function open(edit = false) {
    ++resolveSeqRef.current; clearTimeout(resolveTimer.current); setResolving(false);
    reset();
    E("");
    setResolveHint("");
    setFallbackUrl("");
    J(edit);
    if (edit && item) { setEditWidth(Math.round(item.width)); setEditHeight(Math.round(item.height)); setKeepRatio(true); }
    Q("");
    setCategory("全部");
    F(
      edit
        ? {
            url: d.video?.canonicalUrl || d.url,
            type: d.type,
            title: d.title,
            bridge: d.bridge,
            asset: d.asset,
            category: d.category || "",
            ...(d.video ? { video: d.video, cover: d.video.coverDataUrl } : {}),
          }
        : empty,
    );
    D(true);
  }
  async function resolveDraft(inputText: string, baseDraft: Resource) {
    clearTimeout(resolveTimer.current);
    const seq = ++resolveSeqRef.current;
    setResolving(true);
    setFallbackUrl("");
    setResolveHint("");
    try {
      const res = await resolveVideoSource(inputText);
      if (seq !== resolveSeqRef.current) return null;
      if (!res.ok || !res.meta) {
        const original = res.meta?.originalUrl || res.meta?.canonicalUrl || res.originalUrl || parseVideoInput(inputText)?.rawUrl || "";
        try { if (original) setFallbackUrl(validateVideoUrl(original)); } catch {}
        if (res.meta) F({ ...baseDraft, url: res.meta.originalUrl || res.meta.canonicalUrl || baseDraft.url, type: "video", video: res.meta });
        throw Error([res.errorCode, res.error, res.userAction].filter(Boolean).join(" · ") || "无法解析该视频链接");
      }
      const next: Resource = {
        ...baseDraft,
        type: "video",
        url: res.meta.canonicalUrl || validateVideoUrl(inputText),
        title: baseDraft.title.trim() || res.meta.title || "",
        bridge: false,
        video: res.meta,
        cover: res.meta.coverDataUrl || res.coverDataUrl,
      };
      if (seq !== resolveSeqRef.current) return null;
      F(next);
      setResolveHint(
        "已识别 " +
          providerLabel(res.meta.provider) +
          (res.meta.aspectRatio && res.meta.aspectRatio < 0.9 ? " · 竖屏比例" : "") +
          (res.meta.title ? " · " + res.meta.title.slice(0, 28) : ""),
      );
      if (res.error) {
        setFallbackUrl(res.meta.canonicalUrl || res.meta.originalUrl || "");
        E(res.error);
      } else E("");
      return next;
    } catch (err: any) {
      if (seq === resolveSeqRef.current) E(err?.message || "解析失败");
      return null;
    } finally {
      if (seq === resolveSeqRef.current) setResolving(false);
    }
  }
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        dialog ||
        api.getAppState?.().viewModeEnabled ||
        target?.closest("input,textarea,select,math-field,[contenteditable='true']") ||
        document.querySelector(".mo-screen, .veil, .a4-text-editor")
      ) {
        return;
      }
      const text = e.clipboardData?.getData("text/plain")?.trim() || "";
      if (!text || text.startsWith("{") || text.startsWith("[")) return;
      const parsed = parseVideoInput(text);
      if (!parsed) return;
      e.preventDefault();
      e.stopPropagation();
      reset();
      E("");
      J(false);
      Q("");
      setCategory("全部");
      const seeded: Resource = {
        url: text,
        title: parsed.hintTitle || "",
        type: "video",
        bridge: false,
      };
      F(seeded);
      D(true);
      resolveDraft(text, seeded);
    };
    window.addEventListener("paste", onPaste, true);
    return () => window.removeEventListener("paste", onPaste, true);
  }, [dialog, api]);
  function resource(raw: Resource) {
    const url = raw.asset ? "" : validate(raw.url.trim());
    const cat = typeof raw.category === "string" ? raw.category.trim().slice(0, 32) : "";
    return {
      type: raw.type,
      url,
      title:
        raw.title.trim().slice(0, 96) ||
        raw.video?.title ||
        (url ? new URL(url).hostname : "本机文件"),
      bridge: !!raw.bridge,
      asset: raw.asset,
      ...(cat ? { category: cat } : {}),
      ...(raw.type === "video" && raw.video ? { video: raw.video } : {}),
    };
  }
  async function insert(raw: Resource, collect = false) {
    try {
      let currentDraft = raw;
      if (!raw.asset && raw.type === "video" && parseVideoInput(raw.url) && !raw.video) {
        const resolved = await resolveDraft(raw.url, raw);
        if (!resolved) return;
        currentDraft = resolved;
      }
      const r = resource(currentDraft);
      if (collect) {
        await update(key, (v = []) => [
          r,
          ...v.filter((x) => (x.url || x.asset) !== (r.url || r.asset)),
        ]);
        L(await get(key));
        E("");
        return;
      }
      const { cx, cy } = geometry(api, surface?.current);
      const ratio = r.video?.coverAspectMode === "1:1" ? 1 : r.video?.coverAspectMode === "9:16" ? 9/16 : r.video?.coverAspectMode === "16:9" ? 16/9 :
        r.type === "video" &&
        Number.isFinite(r.video?.aspectRatio) &&
        r.video!.aspectRatio! > 0
          ? r.video!.aspectRatio!
          : 16 / 9;
      let width = ratio < 0.9 ? (paper ? 360 : 340) : paper ? 620 : 560;
      let height = Math.round(width / ratio);
      if (paper) {
        const maxH = (notebook?.pageBox?.height || (297 * 96) / 25.4) * 0.72;
        if (height > maxH) {
          height = Math.round(maxH);
          width = Math.round(height * ratio);
        }
      }
      if (editing && !d) throw Error("请重新选择对象");
      if (editing && item.locked) throw Error("请先解锁对象后再更新");
      if (editing && (!Number.isFinite(editWidth) || !Number.isFinite(editHeight) || editWidth < 24 || editHeight < 24 || editWidth > 5000 || editHeight > 5000)) throw Error("宽度和高度须在 24 到 5000 之间");
      if (paper) select("rect");
      else api.setActiveTool({ type: "selection" });
      write(
        api,
        {
          ...r,
          cover: currentDraft.cover,
          hasCover: !!(editing && d.hasCover && d.type === r.type && d.url === r.url && d.asset === r.asset),
          schemaVersion: 1,
          pluginVersion: plugins.get(r.type).version,
          ink: editing ? d.ink : [],
        },
        editing
          ? {}
          : { width, height, x: cx - width / 2, y: cy - height / 2 },
        editing ? item : null,
      );
      if (editing) { const latest = api.getSceneElements().find(e => e.id === item.id); if (latest) tx(api, new Map([[latest.id, modify(latest, { width: editWidth, height: editHeight })]]), [], [latest]); }
      closeDialog();
    } catch (e) {
      E(e.message);
    }
  }
  function run(m: Mode) {
    M(m);
    B(false);
    A(false);
  }
  const reload = () => V((v) => v + 1);
  const active = mode !== "object";
  const available = !item?.angle && !item?.scale?.includes(-1);
  return (
    <>
      <button
        className="mo-add"
        aria-label="插入交互对象"
        title="插入交互对象"
        onClick={() => open()}
      >
        <PlusCircle size={19} />
        <span>插入</span>
      </button>
      {createPortal(
        <>
          <LayoutPanel
            api={api}
            notebook={notebook}
            hideMenu={() => {
              closeDialog();
              reset();
            }}
          />
          {clip && (
            <Video
              key={clip.objectId + (clip.asset || clip.url)}
              host={{ ...notebook, api, select }}
              clip={clip}
              close={() => watch(null)}
              Annotation={Annotation}
            />
          )}
          {shot && !dialog && (
            <div className="vc-return">
              <button onClick={() => launch(shot.customData.videoFrame.clip)}>
                回到视频 · {stamp(shot.customData.videoFrame.time)}
              </button>
              {paper && (
                <>
                  <button
                    onClick={() =>
                      tx(
                        api,
                        new Map([
                          [shot.id, modify(shot, { locked: !shot.locked })],
                        ]),
                        [],
                        [shot],
                      )
                    }
                  >
                    {shot.locked ? "解锁" : "锁定"}
                  </button>
                  {!shot.locked && (
                    <>
                      {[0.9, 1.1].map((k) => (
                        <button
                          key={k}
                          onClick={() => {
                            const pw =
                              notebook?.pageBox?.width ||
                              notebook?.page?.width ||
                              (210 * 96) / 25.4;
                            const ph =
                              notebook?.pageBox?.height ||
                              notebook?.page?.height ||
                              (297 * 96) / 25.4;
                            const f = Math.max(
                              24 / Math.min(shot.width, shot.height),
                              Math.min(k, pw / shot.width, ph / shot.height),
                            );
                            const width = shot.width * f,
                              height = shot.height * f;
                            const x = Math.max(0, Math.min(pw - width, shot.x)),
                              y = Math.max(0, Math.min(ph - height, shot.y));
                            tx(
                              api,
                              new Map([
                                [shot.id, modify(shot, { x, y, width, height })],
                              ]),
                              [],
                              [shot],
                            );
                          }}
                        >
                          {k > 1 ? "放大" : "缩小"}
                        </button>
                      ))}
                      <button
                        onClick={() =>
                          tx(
                            api,
                            new Map([
                              [
                                shot.id,
                                modify(shot, {
                                  opacity:
                                    shot.opacity <= 40
                                      ? 100
                                      : shot.opacity - 20,
                                }),
                              ],
                            ]),
                            [],
                            [shot],
                          )
                        }
                      >
                        透明度 {shot.opacity}%
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          )}
          {d && !dialog && (
            <>
              <div
                ref={box}
                className={"mo-box" + (full ? " mo-full" : "") + (!active ? " mo-cover-idle" : "")}
                hidden={!active && d.type !== "video"}
              >
                {!active && d.type === "video" && <button className="mo-cover-play" aria-label="播放视频，双击编辑属性" onClick={e => {
                  clearTimeout(coverClickTimer.current);
                  if (e.detail > 1) { open(true); return; }
                  coverClickTimer.current = setTimeout(() => {
                    if (d.video?.playbackType === "external") {
                      try { const opened = window.open(validateVideoUrl(d.video.canonicalUrl || d.video.resolvedUrl || d.video.originalUrl || d.url), "_blank", "noopener,noreferrer"); if (!opened) run("interactive"); } catch { run("interactive"); }
                    } else run("interactive");
                  }, 320);
                }}><span aria-hidden="true">▶</span></button>}
                {active && (
                  <Runtime
                    snap={snap}
                    key={item.id + ":" + version}
                    id={item.id}
                    mode={mode}
                    data={d}
                    erase={erase}
                    save={save}
                    retry={reload}
                    onForceStop={reset}
                  />
                )}
              </div>
              <div className="mo-bar" ref={bar}>
                <button
                  aria-pressed={!active}
                  title="编辑模式（可移动、缩放与锁定）"
                  onClick={reset}
                >
                  对象
                </button>
                {available ? (
                  <>
                    <button
                      aria-pressed={mode === "interactive"}
                      title={
                        d.type === "video"
                          ? "播放模式（在画布内唤醒播放器）"
                          : "交互模式"
                      }
                      onClick={() => run("interactive")}
                    >
                      交互
                    </button>
                    {!item.locked && (
                      <button
                        aria-pressed={mode === "write"}
                        onClick={() => run("write")}
                      >
                        书写
                      </button>
                    )}
                  </>
                ) : (
                  <button onClick={() => patch({ angle: 0, scale: [1, 1] })}>
                    恢复正向
                  </button>
                )}
                {mode === "write" && (
                  <button aria-pressed={erase} onClick={() => A(!erase)}>
                    擦除
                  </button>
                )}
                <span className="mo-divider" aria-hidden="true" />
                {d.type === "video" && (
                  <button
                    onClick={() => {
                      const v = box.current?.querySelector("video");
                      launch({
                        objectId: item.id,
                        type: "video",
                        asset: d.asset,
                        url: d.url,
                        title: d.title,
                        ...(d.video ? { video: d.video } : {}),
                        time: v?.currentTime ?? (Number(d.state) || 0),
                        resume: !v,
                      });
                    }}
                  >
                    视频笔记
                  </button>
                )}
                {active && (
                  <button
                    onClick={() => {
                      H(!full);
                      B(false);
                    }}
                  >
                    {full ? "退出" : "全屏"}
                  </button>
                )}
                {d.type === "video" && <>
                  <button onClick={() => mode === "object" ? run("interactive") : reset()}>{mode === "object" ? "播放" : "封面"}</button>
                </>}
                <button onClick={() => B(!more)} aria-expanded={more} aria-pressed={more}>
                  更多
                </button>
                {more && (
                  <div className="mo-more">
<header className="mo-more-header"><b title={d.title}>{d.title}</b><button aria-label="关闭更多菜单" onClick={() => B(false)}>×</button></header>
<section className="mo-section"><h3>视图与播放</h3><div className="mo-actions">
{!item.locked && <>
                        {d.type === "video" &&
                          [
                            ["16:9 横屏", 16 / 9],
                            ["9:16 竖屏", 9 / 16],
                          ].map(([label, r]) => (
                            <button
                              key={String(label)}
                              onClick={() => {
                                const nextRatio = Number(r);
                                const nextW =
                                  nextRatio < 0.9
                                    ? Math.min(item.width, paper ? 380 : 360)
                                    : item.width;
                                let nextH = nextW / nextRatio;
                                let clampedW = nextW;
                                if (paper) {
                                  const ph =
                                    notebook?.pageBox?.height ||
                                    notebook?.page?.height ||
                                    (297 * 96) / 25.4;
                                  if (nextH > ph - 24) {
                                    nextH = ph - 24;
                                    clampedW = nextH * nextRatio;
                                  }
                                }
                                const nextData: ObjectData = {
                                  ...d,
                                  video: {
                                    ...(d.video || {
                                      provider: capabilitiesFor(d).canCapture
                                        ? "mp4"
                                        : "youtube",
                                    }),
                                    aspectRatio: nextRatio,
                                  },
                                };
                                write(
                                  api,
                                  nextData,
                                  { width: clampedW, height: nextH },
                                  item,
                                );
                                B(false);
                              }}
                            >
                              {label}
                            </button>
                          ))}
                        {[1.15, 1 / 1.15].map((k) => (
                          <button
                            key={k}
                            onClick={() => {
                              if (paper) {
                                const pw =
                                  notebook?.pageBox?.width ||
                                  notebook?.page?.width ||
                                  (210 * 96) / 25.4;
                                const ph =
                                  notebook?.pageBox?.height ||
                                  notebook?.page?.height ||
                                  (297 * 96) / 25.4;
                                const f = Math.max(
                                  24 / Math.min(item.width, item.height),
                                  Math.min(
                                    k,
                                    pw / item.width,
                                    ph / item.height,
                                  ),
                                );
                                const width = item.width * f,
                                  height = item.height * f;
                                const x = Math.max(
                                    0,
                                    Math.min(pw - width, item.x),
                                  ),
                                  y = Math.max(
                                    0,
                                    Math.min(ph - height, item.y),
                                  );
                                patch({ x, y, width, height });
                              } else {
                                patch({
                                  width: item.width * k,
                                  height: item.height * k,
                                });
                              }
                            }}
                          >
                            {k > 1 ? "放大" : "缩小"}
                          </button>
                        ))}
</>}
                    {active && (
                      <button
                        onClick={() => {
                          reload();
                          B(false);
                        }}
                      >
                        重新加载
                      </button>
                    )}
                    {!d.asset && d.url && (
                      <button
                        onClick={() => {
                          try {
                            window.open(
                              validateVideoUrl(d.url),
                              "_blank",
                              "noopener,noreferrer",
                            );
                          } catch (e) {
                            alert(e.message);
                          }
                        }}
                      >
                        外部打开
                      </button>
                    )}
                    {d.state !== undefined && !item.locked && (
                      <button
                        onClick={() => {
                          save({ state: undefined });
                          reload();
                          B(false);
                        }}
                      >
                        重置状态
                      </button>
                    )}
                    {active &&
                      !item.locked &&
                      (d.type === "image" ||
                        (d.type === "video" && videoCaps?.canCapture)) && (
                        <button
                          onClick={async () => {
                            try {
                              if (!snap.current) throw Error();
                              const dataUrl = await snap.current();
                              if (d.type === "video" && d.video) { const cover = await createCustomCoverFromDataUrl(dataUrl, "frame_capture"); save({ cover: cover.coverDataUrl, video: { ...d.video, ...cover } }); } else save({ cover: dataUrl });
                              B(false);
                            } catch {
                              alert(
                                "当前资源未就绪或跨域限制导致无法截取。将使用资源卡片。",
                              );
                            }
                          }}
                        >
                          保存当前画面
                        </button>
                      )}
</div></section>
{!item.locked && <section className="mo-section"><h3>封面与属性</h3><div className="mo-actions">
{d.type === "video" && <>
                  {!item.locked && <button onClick={() => open(true)}>编辑属性</button>}
                  {!item.locked && <button onClick={() => chooseCover(cover => save({ cover: cover.coverDataUrl, video: { ...d.video, ...cover } }))}>更换封面</button>}
                  {!item.locked && d.video && <button onClick={async () => { const cover = await refreshVideoCover(d.video!); if (cover.coverDataUrl) save({ cover: cover.coverDataUrl, video: { ...d.video, ...cover } }); }}>重新获取封面</button>}
</>}
<button onClick={() => open(true)}>编辑资源</button></div></section>}
<section className="mo-section"><h3>导出与管理</h3><div className="mo-actions">
                    <button
                      onClick={() => {
                        exportMathObject(item, d).catch((e) => alert(e.message));
                        B(false);
                      }}
                    >
                      导出 .mathobject
                    </button>
                    <button
                      onClick={() => {
                        try {
                          exportExcalidrawFile(item, d, api);
                        } catch (e) {
                          alert(e.message);
                        }
                        B(false);
                      }}
                    >
                      导出 .excalidraw
                    </button>
                    {!d.asset && d.url && (
                      <button
                        onClick={() => {
                          try {
                            exportLink(d);
                          } catch (e) {
                            alert(e.message);
                          }
                        }}
                      >
                        导出交互 HTML
                      </button>
                    )}
                    <button
                      onClick={() => {
                        reset();
                        patch({ locked: !item.locked });
                      }}
                    >
                      {item.locked ? "解锁" : "锁定"}
                    </button>
{!item.locked && <>
                        <button
                          onClick={() => {
                            reset();
                            write(api, d, {
                              source: item,
                              width: item.width,
                              height: item.height,
                              x: item.x + 20,
                              y: item.y + 20,
                            });
                          }}
                        >
                          复制对象
                        </button>
                        {pages?.length > 1 && (
                          <select
                            aria-label="移至页面"
                            value=""
                            onChange={(e) => transfer(item, e.target.value)}
                          >
                            <option disabled value="">
                              移至页面
                            </option>
                            {pages.map((p, i) => (
                              <option key={p.id} value={p.id}>
                                第 {i + 1} 页
                              </option>
                            ))}
                          </select>
                        )}
                        <button className="mo-danger"
                          onClick={() =>
                            tx(
                              api,
                              new Map([
                                [item.id, modify(item, { isDeleted: true })],
                              ]),
                              [],
                              [],
                            )
                          }
                        >
                          删除对象
                        </button>
</>}
</div></section>
<small>若网站拒绝嵌入，请使用外部打开。导出显示已保存的画面或资源卡片及批注。</small>
                  </div>
                )}
              </div>
            </>
          )}
          {dialog && (
            <div
              className="mo-screen"
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape") closeDialog();
              }}
            >
              <section
                className="mo-dialog"
                role="dialog"
                aria-label="交互对象"
              >
                <div>
                  <button
                    onClick={() =>
                      window.dispatchEvent(new Event("smart-layout"))
                    }
                  >
                    批量图片与排版
                  </button>
                  <strong>{editing ? "编辑交互对象" : "插入交互对象"}</strong>
                  <button onClick={closeDialog}>关闭</button>
                </div>
                {editing && d?.type === "video" && <div className="mo-property-size">
                  <label>宽度 <input type="number" aria-label="卡片宽度" min="24" max="5000" value={editWidth} disabled={item?.locked} onChange={e => { const n = Number(e.target.value); setEditWidth(n); if (keepRatio && editWidth > 0) setEditHeight(Math.round(editHeight * n / editWidth)); }} /></label>
                  <label>高度 <input type="number" aria-label="卡片高度" min="24" max="5000" value={editHeight} disabled={item?.locked} onChange={e => { const n = Number(e.target.value); setEditHeight(n); if (keepRatio && editHeight > 0) setEditWidth(Math.round(editWidth * n / editHeight)); }} /></label>
                  <label><input type="checkbox" checked={keepRatio} onChange={e => setKeepRatio(e.target.checked)} />保持比例</label>
                  <button type="button" onClick={() => { const latest = api.getSceneElements().find(e => e.id === item.id); if (latest) tx(api, new Map([[latest.id, modify(latest, { locked: !latest.locked })]]), [], [latest]); }}>{item?.locked ? "解锁对象" : "锁定对象"}</button>
                  <button type="button" disabled={item?.locked} onClick={() => { const latest = api.getSceneElements().find(e => e.id === item.id); if (latest) tx(api, new Map([[latest.id, modify(latest, { isDeleted: true })]]), [], []); closeDialog(); }}>删除对象</button>
                </div>}
                <input
                  aria-label="资源链接"
                  autoFocus
                  placeholder="粘贴视频分享文本/链接（抖音/B站/YouTube/TikTok/Vimeo/MP4/WebM/HLS）、网页或实验"
                  value={draft.url}
                  onChange={(e) => {
                    const v = e.target.value;
                    setResolveHint("");
                    setFallbackUrl("");
                    const next = { ...draft, url: v, asset: undefined, video: undefined, cover: undefined, type: detect(v), bridge: false };
                    ++resolveSeqRef.current;
                    clearTimeout(resolveTimer.current);
                    setResolving(false);
                    if (parseVideoInput(v)) resolveTimer.current = setTimeout(() => resolveDraft(v, next), 700);
                    F({
                      ...draft,
                      url: v,
                      asset: undefined,
                      video: undefined,
                      cover: undefined,
                      type: detect(v),
                      bridge: false,
                    });
                  }}
                />
                {parsedDraft && !draft.asset && (
                  <div className="mo-detect">
                    <span>
                      识别平台：{providerLabel(parsedDraft.provider)}
                      {parsedDraft.isPortraitHint ? " · 竖屏" : ""}
                      {parsedDraft.isShortUrl ? " · 短链接需服务端展开" : ""}
                    </span>
                    <button
                      type="button"
                      disabled={resolving}
                      onClick={() => resolveDraft(draft.video?.originalUrl || draft.url, draft)}
                    >
                      {resolving ? "解析中…" : draft.video ? "重新解析" : "解析信息"}
                    </button>
                  </div>
                )}
                {resolveHint && <small className="mo-resolve-hint">{resolveHint}</small>}
                {resolving && <div className="mo-resolve-progress" role="status">正在展开短链接并获取视频信息…</div>}
                {draft.video && <div className="mo-video-preview">
                  {(draft.cover || draft.video.coverUrl || draft.video.thumbnailUrl) && <img alt="视频封面预览" src={draft.cover || draft.video.coverUrl || draft.video.thumbnailUrl} />}
                  <div className="mo-video-details"><strong>{draft.video.title || draft.title || "视频"}</strong><span>{providerLabel(draft.video.provider)} · {draft.video.resolveStatus === "restricted" ? "受限" : draft.video.playbackType === "external" ? "封面外链卡片" : "可内嵌播放"}</span>{draft.video.author && <span>作者：{draft.video.author}</span>}{draft.video.duration != null && <span>时长：{draft.video.duration} 秒</span>}<small>最终地址：{draft.video.canonicalUrl || draft.video.resolvedUrl || draft.video.originalUrl}</small><button type="button" onClick={() => { try { window.open(validateVideoUrl(draft.video?.canonicalUrl || draft.video?.resolvedUrl || draft.video?.originalUrl || draft.url), "_blank", "noopener,noreferrer"); } catch {} }}>打开原视频</button></div>
                </div>}
                {draft.video && <div className="mo-cover-controls">
                  <label>封面比例 <select aria-label="封面比例" value={draft.video.coverAspectMode || "auto"} onChange={e => F({ ...draft, video: { ...draft.video!, coverAspectMode: e.target.value as any } })}><option value="auto">自动</option><option value="16:9">16:9</option><option value="9:16">9:16</option><option value="1:1">1:1</option></select></label>
                  <label>显示模式 <select aria-label="封面显示模式" value={draft.video.coverDisplayMode || "full"} onChange={e => F({ ...draft, video: { ...draft.video!, coverDisplayMode: e.target.value as any } })}><option value="full">完整标题</option><option value="minimal">极简封面</option><option value="custom">自定义</option></select></label>
                  <label><input type="checkbox" checked={!!draft.video.hideTitle} onChange={e => F({ ...draft, video: { ...draft.video!, hideTitle: e.target.checked } })} />隐藏标题</label>
                  <button type="button" onClick={refreshDraftCover} disabled={resolving}>重新获取封面</button>
                  <button type="button" onClick={() => chooseCover(cover => F({ ...draft, cover: cover.coverDataUrl, video: { ...draft.video!, ...cover } }))}>上传自定义封面</button>
                </div>}
                <div className="mo-local">
                  <label>
                    本机文件
                    <input
                      aria-label="本机资源"
                      type="file"
                      accept=".html,.htm,.gif,.apng,.png,.jpg,.jpeg,.svg,.avif,.webp,.mp3,.wav,.m4a,.aac,.mp4,.mov,.webm,.ogg"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        loaded(false);
                        try {
                          F(await storeFile(f));
                          E("");
                        } catch (err) {
                          E(err.message);
                        } finally {
                          loaded(true);
                        }
                      }}
                    />
                  </label>
                  {paper ? (
                    <button
                      onClick={() => {
                        closeDialog();
                        document
                          .querySelector<HTMLButtonElement>(
                            '.top [aria-label="导入 PDF"]',
                          )
                          ?.click();
                      }}
                    >
                      导入 PDF
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        closeDialog();
                        document
                          .querySelector<HTMLButtonElement>(".gg-entry")
                          ?.click();
                      }}
                    >
                      GeoGebra
                    </button>
                  )}
                </div>
                {draft.asset && (
                  <small>
                    文件仅存放在本机浏览器。换设备时需要重新关联原件。
                  </small>
                )}
                <div>
                  <select
                    disabled={!!draft.asset}
                    aria-label="资源类型"
                    value={draft.type}
                    onChange={(e) =>
                      F({ ...draft, type: e.target.value, bridge: false })
                    }
                  >
                    {[...plugins.values()].map((p) => (
                      <option key={p.type} value={p.type}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label="资源标题"
                    placeholder="标题（可选）"
                    value={draft.title}
                    onChange={(e) => F({ ...draft, title: e.target.value })}
                  />
                </div>
                <input
                  aria-label="资源分类"
                  placeholder="分类（可选，如：函数、立体几何）"
                  maxLength={32}
                  value={draft.category || ""}
                  onChange={(e) => F({ ...draft, category: e.target.value })}
                />
                {plugins.get(draft.type)?.capabilities.includes("bridge") && (
                  <label>
                    <input
                      type="checkbox"
                      checked={!!draft.bridge}
                      onChange={(e) =>
                        F({ ...draft, bridge: e.target.checked })
                      }
                    />{" "}
                    连接 MathObject Bridge（仅限已接入的页面）
                  </label>
                )}
                <small>
                  选中后点击交互才会联网。网站可能限制嵌入，链接会随文档保存与共享。
                </small>
                {error && (
                  <div role="alert" className="mo-resolve-error">
                    <p>{error}</p>
                    <button type="button" onClick={() => navigator.clipboard?.writeText(`${error}\n原始链接：${fallbackUrl}`)}>复制错误信息</button>
                    {fallbackUrl && <button type="button" onClick={() => insert({ ...draft, type: "video", url: fallbackUrl, video: { ...(draft.video || { provider: parseVideoInput(fallbackUrl)?.provider || "douyin", originalUrl: fallbackUrl, canonicalUrl: fallbackUrl }), playbackType: "external", resolveStatus: draft.video?.resolveStatus === "restricted" ? "restricted" : "failed" } })}>使用原始链接插入</button>}
                    {fallbackUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            window.open(
                              validateVideoUrl(fallbackUrl),
                              "_blank",
                              "noopener,noreferrer",
                            );
                          } catch {}
                        }}
                      >
                        外部打开原视频
                      </button>
                    )}
                  </div>
                )}
                <div>
                  <button
                    disabled={!fileReady || resolving}
                    onClick={() => insert(draft, true)}
                  >
                    收藏到资源中心
                  </button>
                  <button
                    className="mo-ok"
                    disabled={!fileReady || resolving}
                    onClick={() => insert(draft)}
                  >
                    {resolving ? "解析中…" : editing ? "更新对象" : "插入当前页"}
                  </button>
                </div>
                <div>
                  <strong>本机资源中心</strong>
                  <input
                    aria-label="搜索资源"
                    placeholder="搜索名称、网址或分类"
                    value={query}
                    onChange={(e) => Q(e.target.value)}
                  />
                </div>
                <small>本机已缓存文件 · {cachedCount} 个（按需保留，不自动清理）</small>
                {list.some((x) => x.category) && (
                  <div className="mo-chips">
                    {["全部", ...new Set(list.map((x) => x.category).filter(Boolean))].map(
                      (cat) => (
                        <button
                          key={cat}
                          aria-pressed={category === cat}
                          onClick={() => setCategory(cat)}
                        >
                          {cat}
                        </button>
                      ),
                    )}
                  </div>
                )}
                {api.getSceneElements().some((e) => e.locked && dataOf(e)) && (
                  <strong>当前页已锁定对象</strong>
                )}
                {api
                  .getSceneElements()
                  .filter((e) => e.locked && dataOf(e))
                  .map((e) => (
                    <button
                      key={e.id}
                      onClick={() => {
                        tx(
                          api,
                          new Map([[e.id, modify(e, { locked: false })]]),
                          [],
                          [e],
                        );
                        closeDialog();
                      }}
                    >
                      解锁 · {dataOf(e).title}
                    </button>
                  ))}
                <details>
                  <summary>链接备份与批量恢复</summary>
                  <small>
                    链接清单与 .mathobjectlib 含收藏网址及分类；单对象导出 .mathobject 可跨设备离线恢复本机文件与状态。
                  </small>
                  {list.some((x) => !x.asset) && (
                    <div className="mo-backup-row">
                      <button onClick={() => backup(list)}>导出链接清单</button>
                      <button onClick={() => exportLib(list)}>
                        导出 .mathobjectlib
                      </button>
                    </div>
                  )}
                  <input
                    type="file"
                    aria-label="恢复链接清单"
                    accept=".json,.mathobjectlib"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        const rows = await restore(f);
                        await update(key, (v = []) =>
                          Array.from(
                            new Map(
                              [...v, ...rows].map((r) => [r.asset || r.url, r]),
                            ).values(),
                          ),
                        );
                        L(await get(key));
                        E("");
                      } catch (err) {
                        E(err.message);
                      }
                    }}
                  />
                  <label className="mo-pkg-import">
                    导入 .mathobject 交互对象包
                    <input
                      hidden
                      type="file"
                      aria-label="导入交互对象包"
                      accept=".mathobject,.json"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (!f) return;
                        loaded(false);
                        try {
                          const pkg = await importMathObject(f);
                          const { cx, cy } = geometry(api, surface?.current);
                          const pw = paper
                            ? notebook?.pageBox?.width ||
                              notebook?.page?.width ||
                              (210 * 96) / 25.4
                            : Infinity;
                          const ph = paper
                            ? notebook?.pageBox?.height ||
                              notebook?.page?.height ||
                              (297 * 96) / 25.4
                            : Infinity;
                          const k = Math.min(
                            1,
                            (pw - 24) / pkg.width,
                            (ph - 24) / pkg.height,
                          );
                          const w = pkg.width * k;
                          const h = pkg.height * k;
                          if (paper) select("rect");
                          else api.setActiveTool({ type: "selection" });
                          write(api, pkg.data, {
                            width: w,
                            height: h,
                            x: Math.max(0, cx - w / 2),
                            y: Math.max(0, cy - h / 2),
                          });
                          closeDialog();
                        } catch (err) {
                          E(err.message || "导入交互对象包失败");
                        } finally {
                          loaded(true);
                        }
                      }}
                    />
                  </label>
                </details>
                {!list.length && <small>还没有收藏的资源</small>}
                {list
                  .filter((x) => {
                    if (category !== "全部" && x.category !== category)
                      return false;
                    return (x.title + " " + x.url + " " + (x.category || ""))
                      .toLowerCase()
                      .includes(query.toLowerCase());
                  })
                  .map((x) => (
                    <div key={x.url || x.asset}>
                      <button onClick={() => F(x)}>
                        {x.title}
                        {x.category ? " · " + x.category : ""}
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            await update(key, (v = []) =>
                              v.filter(
                                (y) =>
                                  (y.asset || y.url) !== (x.asset || x.url),
                              ),
                            );
                            L(await get(key));
                          } catch (err) {
                            E(err.message);
                          }
                        }}
                      >
                        取消收藏
                      </button>
                    </div>
                  ))}
              </section>
            </div>
          )}
        </>,
        document.body,
      )}
    </>
  );
}
