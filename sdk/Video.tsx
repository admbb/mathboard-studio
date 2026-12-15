import { cutInk, lasso, shiftInk } from "./videoInk";
import React, { useEffect, useLayoutEffect, useState, useRef } from "react";
import { get, set, update, delMany } from "idb-keyval";
import { plugins, validate } from "./core";
import { uid } from "../notebook/model";
import {
  exportTimeline,
  insertTimestampNote,
  mediaLink,
  stamp,
  recordKey,
  blobKey,
  bitmap,
  downloadFrame,
  drawBlob,
  capture,
  prepare,
  insertFrames,
  cropFrame,
  full,
  Frame,
  Rect,
} from "./capture";
import { capabilitiesFor, providerLabel } from "./video/providers";
import { mountVideoProvider } from "./video/player";
import type { VideoPlayerHandle } from "./video/types";
import "./video.css";

function Thumb({ id }) {
  const ref = useRef(null);
  useEffect(() => {
    let url,
      live = true;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        io.disconnect();
        bitmap(id)
          .then((b) => {
            if (live) ref.current.src = url = URL.createObjectURL(b);
          })
          .catch(() => {});
      }
    });
    io.observe(ref.current);
    return () => {
      live = false;
      io.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return <img ref={ref} alt="截图预览" />;
}
function seek(v, t) {
  if (!Number.isFinite(t) || t < 0 || t >= v.duration)
    throw Error("请输入视频时长以内的秒数");
  if (v.currentTime === t && v.readyState >= 2 && !v.seeking)
    return Promise.resolve();
  return new Promise<void>((ok, no) => {
    function done() {
      clearTimeout(timer);
      v.removeEventListener("seeked", done);
      if (v.seeking || Math.abs(v.currentTime - t) > 0.1 || v.readyState < 2)
        no(Error("定位失败，请重试"));
      else ok();
    }
    const timer = setTimeout(done, 8000);
    v.addEventListener("seeked", done);
    v.currentTime = t;
  });
}
export default function Video({ clip, host, close, Annotation }) {
  const caps = capabilitiesFor(clip);
  const providerName = providerLabel(clip.video?.provider || (clip.asset ? "local" : undefined));
  const [linkPdf, LinkPdf] = useState(false),
    [skip, Skip] = useState(false),
    [follow, Follow] = useState(false),
    [layout, L] = useState(
      () => localStorage.getItem("video.layout") || "auto",
    ),
    [size, S] = useState(Number(localStorage.getItem("video.size")) || 42),
    [portrait, P] = useState(innerWidth < innerHeight),
    [max, X] = useState(false);
  const [ts, T] = useState(clip.time),
    [ratio, R] = useState(() =>
      Number.isFinite(clip.video?.aspectRatio) && clip.video.aspectRatio > 0
        ? clip.video.aspectRatio
        : 16 / 9,
    ),
    [ready, Y] = useState(false),
    [error, E] = useState(""),
    [forceStopped, setForceStopped] = useState(false),
    [tab, B] = useState(""),
    [region, C] = useState(full),
    [drawing, D] = useState(""),
    [scope, Q] = useState(caps.canReadProgress ? "point" : "all"),
    [show, H] = useState(true),
    [merge, M] = useState(false),
    [lines, I] = useState<any[]>([]),
    [past, U] = useState<any[]>([]),
    [future, F] = useState<any[]>([]);
  const [list, A] = useState<Frame[]>([]),
    [chosen, J] = useState<string[]>([]),
    [status, Z] = useState(""),
    [busy, W] = useState(false),
    [step, G] = useState(5),
    [count, N] = useState(4),
    [sec, K] = useState(clip.time),
    [to, O] = useState("current"),
    [duration, V] = useState(Number(clip.video?.duration) || 0),
    [preview, View] = useState(""),
    [attempt, retry] = useState(0),
    [trash, setTrash] = useState<Frame[][]>([]),
    [cropping, setCropping] = useState<Frame | null>(null),
    [subRect, setSubRect] = useState<Rect>({ x: 0.15, y: 0.15, w: 0.7, h: 0.7 });
  const root = useRef<HTMLDivElement>(null),
    video = useRef<HTMLVideoElement | null>(null),
    player = useRef<VideoPlayerHandle | null>(null),
    start = useRef(null),
    subStart = useRef(null),
    trashRef = useRef<Frame[][]>([]),
    lock = useRef(false),
    cancel = useRef(false),
    live = useRef(true),
    latest = useRef(host);
  latest.current = host;
  trashRef.current = trash;
  const key = recordKey(clip),
    direction = max
      ? "max"
      : layout === "auto"
        ? portrait
          ? "top"
          : "side"
        : layout;
  const active = (time) =>
    lines.filter((l) => l.start <= time && time <= l.end);
  const visible = active(ts);
  const linked = host.book
    ? host.book.pages.flatMap((p, i) =>
        p.items
          .filter(
            (e) => e.customData?.videoFrame?.clip.objectId === clip.objectId,
          )
          .map((e) => ({ e, p, i })),
      )
    : host.api
        .getSceneElements()
        .filter(
          (e) => e.customData?.videoFrame?.clip.objectId === clip.objectId,
        )
        .map((e) => ({ e }));
  useEffect(() => {
    const pause = () => {
      if (document.hidden) player.current?.pause();
    };
    document.addEventListener("visibilitychange", pause);
    return () => document.removeEventListener("visibilitychange", pause);
  }, []);
  const read = async () => {
    const rows = await get(key);
    if (live.current) A(rows || []);
  };
  useEffect(() => {
    live.current = true;
    read().catch((e) => E(e.message));
    get(key + ":ink")
      .then((v) => {
        if (v && live.current) I(v);
      })
      .catch((e) => E(e.message));
    const resize = () => P(innerWidth < innerHeight);
    window.addEventListener("resize", resize);
    return () => {
      cancel.current = true;
      live.current = false;
      window.removeEventListener("resize", resize);
      const pendingDelete = trashRef.current
        .flat()
        .filter((f) => !f.bookmark)
        .map((f) => blobKey(f.id));
      if (pendingDelete.length) delMany(pendingDelete).catch(() => {});
    };
  }, []);
  useLayoutEffect(() => {
    const body = document.body;
    body.dataset.video = direction;
    body.style.setProperty("--vs", size + (direction === "top" ? "dvh" : "vw"));
    return () => {
      delete body.dataset.video;
      body.style.removeProperty("--vs");
    };
  }, [direction, size]);
  useEffect(() => {
    let dead = false,
      handle: VideoPlayerHandle | null = null,
      url = "";
    async function load() {
      Y(false);
      E("");
      setForceStopped(false);
      const resume =
        clip.resume && caps.canReadProgress
          ? await get(key + ":progress")
          : null;
      const file = clip.asset ? await get("mo:file:" + clip.asset) : null;
      if (dead) return;
      if (clip.asset && !(file instanceof Blob))
        throw Error("本机找不到原视频，已插入的截图仍可查看");
      const source = file
        ? (url = URL.createObjectURL(file))
        : validate(clip.video?.canonicalUrl || clip.url);
      handle = mountVideoProvider({
        root: root.current!,
        id: "vc:" + clip.objectId,
        source,
        data: {
          ...clip,
          state: Number.isFinite(resume) ? resume : clip.time,
          ink: [],
          schemaVersion: 1,
          pluginVersion: 1,
        },
        onTimeUpdate: (t, d) => {
          if (dead) return;
          T(t);
          if (d && d > 0) V(d);
        },
        onSaveProgress: (t) => {
          if (!dead && caps.canReadProgress) {
            set(key + ":progress", t).catch(() => E("播放进度未保存"));
          }
        },
        onReady: (info) => {
          if (dead) return;
          Y(true);
          if (info.width && info.height) R(info.width / info.height);
          if (info.duration && info.duration > 0) V(info.duration);
        },
        onError: (msg) => {
          if (!dead) E(msg);
        },
        onForceStop: () => {
          if (!dead) {
            setForceStopped(true);
            handle?.dispose();
            player.current = null;
            video.current = null;
          }
        },
      });
      player.current = handle;
      video.current = handle.getMediaElement?.() || null;
    }
    load().catch((e) => E(e.message));
    return () => {
      dead = true;
      if (handle && caps.canReadProgress) {
        const curT = handle.getCurrentTime();
        if (Number.isFinite(curT) && curT > 0) {
          set(key + ":progress", curT).catch(() => {});
        }
      }
      handle?.dispose();
      player.current = null;
      video.current = null;
      if (url) URL.revokeObjectURL(url);
    };
  }, [attempt]);
  useEffect(() => {
    if (!ready || clip.resume || !caps.canSeek) return;
    if (video.current && clip.time !== video.current.currentTime) {
      seek(video.current, clip.time).catch((e) => E(e.message));
    } else if (!video.current && Math.abs((player.current?.getCurrentTime() || 0) - clip.time) > 0.5) {
      player.current?.seek(clip.time);
      T(clip.time);
    }
  }, [clip]);
  function ink(next) {
    I(next);
    set(key + ":ink", next).catch(() => E("批注未保存，检查设备空间"));
  }
  const [ids, selectIds] = useState([]);
  function gesture(points) {
    try {
      if (drawing === "lasso") {
        const selected = lasso(visible, points);
        selectIds(selected);
        if (selected.length) {
          D("move");
          Z("拖动以移动选中笔迹");
        } else Z("未选中批注");
        return;
      }
      const next =
        drawing === "pixel"
          ? cutInk(lines, visible, points)
          : shiftInk(lines, ids, points);
      U([...past.slice(-39), lines]);
      F([]);
      ink(next);
      if (drawing === "move") {
        selectIds([]);
        D("lasso");
        Z("");
      }
    } catch {
      E("无法处理这段笔迹，请缩小范围重试");
    }
  }
  function change(paths) {
    U([...past.slice(-39), lines]);
    F([]);
    const keep = new Set(paths);
    const next = lines.filter((l) => !visible.includes(l) || keep.has(l.d));
    if (paths.length > visible.length)
      next.push({
        id: uid(),
        color: drawing === "marker" ? "#ffd40085" : "#df294c",
        d: paths.at(-1),
        start: scope === "all" ? 0 : Math.max(0, ts - 0.15),
        end: scope === "all" ? Infinity : ts + (scope === "point" ? 0.15 : 5),
      });
    ink(next);
  }
  async function run(fn) {
    if (lock.current) return;
    lock.current = true;
    W(true);
    cancel.current = false;
    E("");
    Z("");
    try {
      await fn();
    } catch (e) {
      E(
        e.name === "SecurityError"
          ? "该来源禁止读取视频画面。可以添加书签或手动导入图片。"
          : e.message || "操作失败，请重试",
      );
    } finally {
      lock.current = false;
      W(false);
    }
  }
  async function insert(records) {
    records = records.filter((r) => !r.bookmark);
    if (!records.length) throw Error("请选择截图");
    if (
      records.length > 16 ||
      records.reduce((s, r) => s + r.crop.w * r.crop.h, 0) > 48000000
    )
      throw Error("请分批插入，每批最多 16 张、4800 万像素");
    const rows = [];
    for (const r of records) {
      if (cancel.current) return;
      rows.push(await prepare(r));
    }
    if (!live.current || cancel.current) return;
    if (host.page?.id !== latest.current.page?.id)
      throw Error("当前页已切换，请从历史重新插入");
    insertFrames(latest.current, rows, to, linkPdf);
    Z("已插入 " + rows.length + " 张");
    B("");
    J([]);
  }
  async function take(
    pause = true,
    put = false,
    bookmark = false,
    im = null,
    previous = null,
  ) {
    const v = video.current;
    if (!bookmark && !v) throw Error("当前平台不支持客户端画面截取，请改用书签或外部截图导入");
    if (pause) player.current?.pause();
    const curTime = v ? v.currentTime : player.current?.getCurrentTime() ?? ts;
    const r = await capture(
      v,
      clip,
      im ? full : region,
      merge && !im && v ? active(v.currentTime) : [],
      bookmark,
      im,
      previous,
      curTime,
    );
    if (!r) return null;
    await read();
    Z((bookmark ? "已加书签 " : "已截取 ") + stamp(r.time));
    if (put) await insert([r]);
    return r;
  }
  async function batch() {
    const v = video.current;
    v.pause();
    const begin = v.currentTime;
    if (
      step <= 0 ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > 24 ||
      begin + (count - 1) * step >= v.duration
    )
      throw Error("请设置 1–24 张和正间隔，末帧不能超出时长");
    let prior = null,
      total = 0;
    for (let i = 0; i < count && !cancel.current; i++) {
      await seek(v, begin + i * step);
      if (cancel.current) return;
      const next = await take(true, false, false, null, skip ? prior : null);
      if (next) {
        prior = next;
        total++;
      }
      Z("进度 " + (i + 1) + " / " + count + " · 保留 " + total);
    }
    if (live.current) B("历史");
  }
  function toggle(t) {
    B(tab === t ? "" : t);
    D("");
    View("");
    setCropping(null);
  }
  function point(e) {
    const r = e.currentTarget.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    ];
  }
  const selected = chosen
    .map((id) => list.find((r) => r.id === id))
    .filter(Boolean);
  const lastPageId = useRef(host.page?.id);
  useEffect(() => {
    if (lastPageId.current === host.page?.id) return;
    lastPageId.current = host.page?.id;
    if (!follow) player.current?.pause();
  }, [host.page?.id]);
  const prior = useRef(0);
  useEffect(() => {
    if (follow && host.book && !video.current?.paused && ts > prior.current) {
      const hit = linked
        .filter(
          ({ e }) =>
            e.customData.videoFrame.time > prior.current &&
            e.customData.videoFrame.time <= ts,
        )
        .sort(
          (a, b) =>
            b.e.customData.videoFrame.time - a.e.customData.videoFrame.time,
        )[0];
      if (hit && hit.p !== host.page) host.go(hit.p);
    }
    prior.current = ts;
  }, [ts]);
  function jump(t) {
    if (!caps.canSeek) return;
    run(async () => {
      if (video.current) {
        video.current.pause();
        await seek(video.current, t);
      } else {
        player.current?.seek(t);
        T(t);
      }
      D("");
      B("");
    });
  }
  const tool = (t) => {
    player.current?.pause();
    T(video.current ? video.current.currentTime : player.current?.getCurrentTime() ?? ts);
    D(drawing === t ? "" : t);
    H(true);
    B("");
  };
  return (
    <section
      className={"vc vc-" + direction}
      aria-label="视频笔记"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="vc-row">
        <span className="vc-badge">{providerName}</span>
        <b title={clip.title}>{clip.title}</b>
        {clip.url && (
          <button
            type="button"
            onClick={() => {
              try {
                window.open(
                  validate(clip.video?.canonicalUrl || clip.url),
                  "_blank",
                  "noopener,noreferrer",
                );
              } catch {}
            }}
          >
            外部打开
          </button>
        )}
        <select
          aria-label="视频布局"
          value={layout}
          onChange={(e) => {
            L(e.target.value);
            localStorage.setItem("video.layout", e.target.value);
            X(false);
          }}
        >
          <option value="auto">自动分屏</option>
          <option value="side">左右</option>
          <option value="top">上下</option>
          <option value="float">悬浮</option>
        </select>
        <button onClick={() => X(!max)}>{max ? "还原" : "全屏"}</button>
        <button onClick={close} aria-label="关闭视频笔记">
          关闭
        </button>
      </div>
      <div className="vc-view">
        <div
          className="vc-fit"
          style={{
            aspectRatio: ratio,
            width: "min(100%, " + ratio * 100 + "cqh)",
          }}
        >
          <div className="mo-host" ref={root} />
          {forceStopped && (
            <div className="vc-stopped">
              <span>其他视频正在播放，当前播放器已自动释放</span>
              <button
                type="button"
                onClick={() => {
                  setForceStopped(false);
                  retry(attempt + 1);
                }}
              >
                继续播放
              </button>
            </div>
          )}
          {show && (
            <svg
              className="mo-ink"
              style={{ pointerEvents: "none" }}
              viewBox="0 0 960 540"
              preserveAspectRatio="none"
            >
              {visible.map((l) => (
                <path
                  key={l.id}
                  d={l.d}
                  fill={
                    drawing === "move" && ids.includes(l.id)
                      ? "#287de1"
                      : l.color
                  }
                />
              ))}
            </svg>
          )}
          {drawing === "crop" ? (
            <div
              className="vc-crop"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                start.current = point(e);
              }}
              onPointerMove={(e) => {
                if (!start.current) return;
                const [x, y] = point(e),
                  [a, b] = start.current;
                C({
                  x: Math.min(x, a),
                  y: Math.min(y, b),
                  w: Math.abs(a - x),
                  h: Math.abs(b - y),
                });
              }}
              onPointerUp={() => {
                start.current = null;
                D("");
                Z("已选区域，点击截图");
              }}
              onPointerCancel={() => {
                start.current = null;
                C(full);
                D("");
              }}
            />
          ) : (
            drawing && (
              <Annotation
                data={{ ink: visible.map((l) => l.d) }}
                erase={drawing === "erase"}
                save={change}
                operation={drawing}
                onGesture={gesture}
                marker={drawing === "marker"}
                transparent
              />
            )
          )}
          {region !== full && (
            <div
              className="vc-region"
              style={{
                left: region.x * 100 + "%",
                top: region.y * 100 + "%",
                width: region.w * 100 + "%",
                height: region.h * 100 + "%",
              }}
            />
          )}
        </div>
      </div>
      {caps.canReadProgress && (
        <div className="vc-time">
          <span>{stamp(ts)}</span>
          <div>
            {duration > 0 &&
              list.map((r) => (
                <button
                  key={r.id}
                  title={stamp(r.time)}
                  style={{ left: Math.min(100, (r.time / duration) * 100) + "%" }}
                  onClick={() => {
                    const hit = linked.find(
                      ({ e }) => e.customData.videoFrame.id === r.id,
                    );
                    if (hit?.p) host.go(hit.p);
                    else if (hit) host.api.scrollToContent([hit.e]);
                    jump(r.time);
                  }}
                />
              ))}
          </div>
          <small>{status}</small>
        </div>
      )}
      <div className="vc-row">
        {caps.canCapture && (
          <>
            <button
              disabled={!ready || busy}
              onClick={() => run(() => take(false))}
            >
              截图
            </button>
            <button disabled={!ready || busy} onClick={() => run(() => take())}>
              暂停截图
            </button>
            <button
              disabled={!ready || busy}
              aria-pressed={drawing === "crop"}
              onClick={() => tool("crop")}
            >
              区域
            </button>
            {region !== full && <button onClick={() => C(full)}>清除区域</button>}
            <button
              className="vc-primary"
              disabled={!ready || busy}
              onClick={() => run(() => take(true, true))}
            >
              截入笔记
            </button>
          </>
        )}
        <button
          disabled={!ready}
          onClick={() => tool("pen")}
          aria-pressed={!!drawing}
        >
          {drawing ? "结束" : "批注"}
        </button>
        {caps.canReadProgress && (
          <button
            disabled={!ready || busy}
            onClick={() => run(() => take(false, false, true))}
          >
            书签
          </button>
        )}
        {caps.canReadProgress && !caps.canCapture && (
          <button
            className="vc-primary"
            disabled={!ready || busy}
            onClick={() =>
              run(async () => {
                await insertTimestampNote(latest.current, clip, ts);
                await read();
                Z("已插入时间戳笔记 " + stamp(ts));
              })
            }
          >
            插入时间戳笔记
          </button>
        )}
        {(caps.canCapture || caps.canReadProgress || list.length > 0) && (
          <button onClick={() => toggle("历史")}>历史 {list.length}</button>
        )}
        <button onClick={() => toggle("设置")}>
          {caps.canCapture ? "分镜与布局" : "布局与设置"}
        </button>
      </div>
      {drawing && drawing !== "crop" && (
        <div className="vc-row">
          {Object.entries({
            pen: "钢笔",
            marker: "荧光笔",
            erase: "笔画擦",
            line: "直线",
            pixel: "局部擦",
            lasso: "套索",
          }).map(([k, v]) => (
            <button
              key={k}
              aria-pressed={drawing === k}
              onClick={() => tool(k)}
            >
              {v}
            </button>
          ))}
          {caps.canReadProgress && (
            <select
              value={scope}
              aria-label="批注范围"
              onChange={(e) => Q(e.target.value)}
            >
              <option value="point">当前时刻</option>
              <option value="range">随后 5 秒</option>
              <option value="all">整段</option>
            </select>
          )}
          <button
            disabled={!past.length}
            onClick={() => {
              F([...future, lines]);
              ink(past.at(-1));
              U(past.slice(0, -1));
            }}
          >
            撤回
          </button>
          <button
            disabled={!future.length}
            onClick={() => {
              U([...past, lines]);
              ink(future.at(-1));
              F(future.slice(0, -1));
            }}
          >
            重做
          </button>
        </div>
      )}
      {error && (
        <div role="alert">
          {error}
          <button
            onClick={() => {
              E("");
              retry(attempt + 1);
            }}
          >
            重载视频
          </button>
        </div>
      )}
      {tab && (
        <div className="vc-panel">
          {tab === "设置" ? (
            <>
              <div className="vc-row">
                {caps.canCapture && (
                  <>
                    <label>
                      插入方式{" "}
                      <select
                        aria-label="插入方式"
                        value={to}
                        onChange={(e) => O(e.target.value)}
                      >
                        <option value="current">
                          {host.book ? "当前页" : "无限画布"}
                        </option>
                        <option value="area">适应选区</option>
                        <option value="replace">替换图片</option>
                        {host.book && (
                          <>
                            <option value="new">新页 · 上图下文</option>
                            <option value="pairs">新页 · 两图并排</option>
                            <option value="story">新页 · 四格分镜</option>
                            <option value="left">当前页 · 左图右解</option>
                            <option value="background">当前页 · 锁定背景</option>
                          </>
                        )}
                      </select>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={merge}
                        onChange={(e) => M(e.target.checked)}
                      />
                      截图含批注
                    </label>
                  </>
                )}
                <label>
                  <input
                    type="checkbox"
                    checked={show}
                    onChange={(e) => H(e.target.checked)}
                  />
                  显示批注
                </label>
              </div>
              {caps.canSeek && (
                <div className="vc-row">
                  <label>
                    秒{" "}
                    <input
                      type="number"
                      min="0"
                      step=".01"
                      value={sec}
                      onChange={(e) => K(+e.target.value)}
                    />
                  </label>
                  <button disabled={!ready || busy} onClick={() => jump(sec)}>
                    定位
                  </button>
                  {caps.canCapture && (
                    <button
                      disabled={!ready || busy}
                      onClick={() =>
                        run(async () => {
                          video.current.pause();
                          await seek(video.current, sec);
                          await take();
                        })
                      }
                    >
                      定点截图
                    </button>
                  )}
                </div>
              )}
              {caps.canCapture && (
                <>
                  <div className="vc-row">
                    <label>
                      间隔秒{" "}
                      <input
                        type="number"
                        min=".1"
                        step=".1"
                        value={step}
                        onChange={(e) => G(+e.target.value)}
                      />
                    </label>
                    <label>
                      张数{" "}
                      <input
                        type="number"
                        min="1"
                        max="24"
                        value={count}
                        onChange={(e) => N(+e.target.value)}
                      />
                    </label>
                    {busy ? (
                      <button onClick={() => (cancel.current = true)}>取消</button>
                    ) : (
                      <button disabled={!ready} onClick={() => run(batch)}>
                        从当前定时截取
                      </button>
                    )}
                  </div>
                  <label>
                    <input
                      type="checkbox"
                      checked={skip}
                      onChange={(e) => Skip(e.target.checked)}
                    />
                    跳过连续相同画面
                  </label>{" "}
                  <label>
                    导入截图{" "}
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      onChange={(e) => {
                        const f = e.target.files[0];
                        if (f && video.current)
                          run(() =>
                            drawBlob(f, (im) => take(true, false, false, im)),
                          );
                        e.target.value = "";
                      }}
                    />
                  </label>
                </>
              )}
              {host.book && caps.canReadProgress && (
                <label>
                  <input
                    type="checkbox"
                    checked={follow}
                    onChange={(e) => Follow(e.target.checked)}
                  />
                  播放时跟随笔记页
                </label>
              )}
              {clip.url && caps.canReadProgress && navigator.clipboard?.writeText && (
                <button
                  onClick={() =>
                    run(async () => {
                      await navigator.clipboard.writeText(mediaLink(clip, ts));
                      Z("已复制");
                    })
                  }
                >
                  复制时间链接
                </button>
              )}
              {host.book && clip.url && caps.canCapture && (
                <label>
                  <input
                    type="checkbox"
                    checked={linkPdf}
                    onChange={(e) => LinkPdf(e.target.checked)}
                  />
                  为之后插入的截图添加 PDF 原视频链接（将包含完整网址）
                </label>
              )}
              <small>{clip.video?.canonicalUrl || clip.url || "本机文件 · " + clip.title}</small>
            </>
          ) : (
            <>
              {list.length > 0 && (
                <div className="vc-row">
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(() =>
                        exportTimeline(clip, selected.length ? selected : list),
                      )
                    }
                  >
                    导出交互 HTML
                  </button>
                  <small>按勾选顺序插入，书签不入图</small>
                </div>
              )}
              {preview && (
                <div className="vc-preview" onClick={() => View("")}>
                  <Thumb id={preview} />
                </div>
              )}
              {chosen.length > 0 && (
                <div className="vc-row">
                  <button
                    disabled={busy}
                    onClick={() => run(() => insert(selected))}
                  >
                    插入所选 {chosen.length}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const removed = list.filter((r) => chosen.includes(r.id));
                        if (!removed.length) return;
                        await update(key, (v: Frame[] = []) =>
                          v.filter((r) => !chosen.includes(r.id)),
                        );
                        setTrash((prev) => [...prev, removed]);
                        J([]);
                        await read();
                        Z("已删除 " + removed.length + " 条，可撤销");
                      })
                    }
                  >
                    删除所选历史
                  </button>
                </div>
              )}
              {trash.length > 0 && (
                <div className="vc-row vc-undo-bar">
                  <small>已删除 {trash.at(-1)!.length} 条</small>
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const restored = trash.at(-1)!;
                        setTrash((prev) => prev.slice(0, -1));
                        await update(key, (v: Frame[] = []) => {
                          const byId = new Map(v.map((x) => [x.id, x]));
                          for (const r of restored) byId.set(r.id, r);
                          return Array.from(byId.values()).sort(
                            (a, b) => a.time - b.time,
                          );
                        });
                        await read();
                        Z("已恢复 " + restored.length + " 条截图");
                      })
                    }
                  >
                    撤销删除
                  </button>
                </div>
              )}
              {cropping && (
                <div className="vc-subcrop">
                  <div
                    className="vc-subcrop-box"
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      subStart.current = point(e);
                    }}
                    onPointerMove={(e) => {
                      if (!subStart.current) return;
                      const [x, y] = point(e),
                        [a, b] = subStart.current;
                      setSubRect({
                        x: Math.min(x, a),
                        y: Math.min(y, b),
                        w: Math.abs(a - x),
                        h: Math.abs(b - y),
                      });
                    }}
                    onPointerUp={() => {
                      subStart.current = null;
                    }}
                    onPointerCancel={() => {
                      subStart.current = null;
                    }}
                  >
                    <Thumb id={cropping.id} />
                    <div
                      className="vc-region"
                      style={{
                        left: subRect.x * 100 + "%",
                        top: subRect.y * 100 + "%",
                        width: subRect.w * 100 + "%",
                        height: subRect.h * 100 + "%",
                      }}
                    />
                  </div>
                  <div className="vc-row">
                    <button
                      className="vc-primary"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const next = await cropFrame(cropping, subRect);
                          setCropping(null);
                          await read();
                          Z("已保存裁剪副本 " + stamp(next.time));
                        })
                      }
                    >
                      保存裁剪副本
                    </button>
                    <button onClick={() => setCropping(null)}>取消</button>
                  </div>
                </div>
              )}
              {linked.length > 0 && (
                <div className="vc-row">
                  关联笔记{" "}
                  {linked.map(({ e, p, i }) => (
                    <button
                      key={e.id}
                      onClick={() => {
                        if (p) host.go(p);
                        else host.api.scrollToContent([e]);
                        jump(e.customData.videoFrame.time);
                      }}
                    >
                      {p ? "第 " + (i + 1) + " 页 · " : ""}
                      {stamp(e.customData.videoFrame.time)}
                    </button>
                  ))}
                </div>
              )}
              {!list.length && <small>截图和书签将按视频时间排列</small>}
              {list.map((r) => (
                <div key={r.id} className="vc-row">
                  <input
                    type="checkbox"
                    aria-label={"选择 " + stamp(r.time)}
                    checked={chosen.includes(r.id)}
                    onChange={(e) =>
                      J(
                        e.target.checked
                          ? [...chosen, r.id]
                          : chosen.filter((v) => v !== r.id),
                      )
                    }
                  />
                  {r.bookmark ? (
                    "书签"
                  ) : (
                    <button aria-label="预览截图" onClick={() => View(r.id)}>
                      <Thumb id={r.id} />
                    </button>
                  )}
                  <button onClick={() => jump(r.time)}>{stamp(r.time)}</button>
                  {!r.bookmark && (
                    <>
                      <button
                        disabled={busy}
                        onClick={() => run(() => insert([r]))}
                      >
                        插入
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => {
                          setCropping(r);
                          setSubRect({ x: 0.15, y: 0.15, w: 0.7, h: 0.7 });
                          View("");
                        }}
                      >
                        裁剪
                      </button>
                      <button onClick={() => run(() => downloadFrame(r))}>
                        PNG
                      </button>
                      <button onClick={() => run(() => downloadFrame(r, true))}>
                        JPEG
                      </button>
                      {navigator.clipboard?.write && (
                        <button
                          onClick={() =>
                            run(() =>
                              navigator.clipboard.write([
                                new ClipboardItem({
                                  "image/png": bitmap(r.id),
                                }),
                              ]),
                            )
                          }
                        >
                          复制
                        </button>
                      )}
                    </>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      )}
      {["side", "top"].includes(direction) && (
        <div
          className="vc-grip"
          role="separator"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              S(
                Math.max(
                  28,
                  Math.min(
                    65,
                    100 *
                      (direction === "top"
                        ? e.clientY / innerHeight
                        : e.clientX / innerWidth),
                  ),
                ),
              );
          }}
          onPointerUp={() => localStorage.setItem("video.size", String(size))}
        />
      )}
    </section>
  );
}
