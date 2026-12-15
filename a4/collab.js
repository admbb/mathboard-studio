import { get, set } from "idb-keyval";
import { io } from "socket.io-client";
import { uid } from "../notebook/model";

const MAX_TOMBSTONES = 4000;

export function parseRoomId(value) {
  if (!value) return "";
  const str = String(value).trim();
  const hashMatch = /#room=([\w-]{20})/.exec(str);
  if (hashMatch) return hashMatch[1];
  const rawMatch = /^([\w-]{20})$/.exec(str);
  return rawMatch ? rawMatch[1] : "";
}

export function mergeTombstones(a = {}, b = {}) {
  const out = {};
  for (const src of [a, b]) {
    if (!src || typeof src !== "object") continue;
    for (const [k, v] of Object.entries(src)) {
      const ts = Number(v) || 0;
      if (ts > (out[k] || 0)) out[k] = ts;
    }
  }
  const keys = Object.keys(out);
  if (keys.length <= MAX_TOMBSTONES) return out;
  keys.sort((k1, k2) => out[k2] - out[k1]);
  const trimmed = {};
  for (let i = 0; i < MAX_TOMBSTONES; i++) {
    trimmed[keys[i]] = out[keys[i]];
  }
  return trimmed;
}

function itemStamp(item) {
  return Number(item?.updatedAt) || Number(item?.updated) || 0;
}

function isDeleted(id, ts, tombstones) {
  const delTs = tombstones?.[id];
  if (!delTs) return false;
  return (Number(ts) || 0) <= delTs;
}

function pickNewerItem(localItem, remoteItem, preferRemoteOnTie) {
  const lt = itemStamp(localItem);
  const rt = itemStamp(remoteItem);
  if (rt > lt) return structuredClone(remoteItem);
  if (lt > rt) return structuredClone(localItem);
  const lv = Number(localItem?.version) || 0;
  const rv = Number(remoteItem?.version) || 0;
  if (rv > lv) return structuredClone(remoteItem);
  if (lv > rv) return structuredClone(localItem);
  return structuredClone(preferRemoteOnTie ? remoteItem : localItem);
}

export function mergeItems(
  localItems = [],
  remoteItems = [],
  tombstones = {},
  preferRemoteOnTie = true,
) {
  const localById = new Map();
  const remoteById = new Map();
  for (const item of localItems) {
    if (item?.id && !isDeleted(item.id, itemStamp(item), tombstones)) {
      localById.set(item.id, item);
    }
  }
  for (const item of remoteItems) {
    if (item?.id && !isDeleted(item.id, itemStamp(item), tombstones)) {
      remoteById.set(item.id, item);
    }
  }
  const out = [];
  const seen = new Set();
  for (const item of localItems) {
    if (!item?.id || seen.has(item.id)) continue;
    const li = localById.get(item.id);
    if (!li) continue;
    const ri = remoteById.get(item.id);
    out.push(ri ? pickNewerItem(li, ri, preferRemoteOnTie) : structuredClone(li));
    seen.add(item.id);
  }
  for (const item of remoteItems) {
    if (!item?.id || seen.has(item.id)) continue;
    const ri = remoteById.get(item.id);
    if (!ri) continue;
    out.push(structuredClone(ri));
    seen.add(item.id);
  }
  return out;
}

function mergePage(localPage, remotePage, tombstones, preferRemoteOnTie) {
  const lt = Number(localPage.updatedAt) || 0;
  const rt = Number(remotePage.updatedAt) || 0;
  const useRemote = rt > lt || (rt === lt && preferRemoteOnTie);
  const metaSrc = useRemote ? remotePage : localPage;
  const otherSrc = useRemote ? localPage : remotePage;
  return {
    ...structuredClone(metaSrc),
    id: localPage.id,
    source: metaSrc.source || otherSrc.source || undefined,
    items: mergeItems(
      localPage.items,
      remotePage.items,
      tombstones,
      preferRemoteOnTie,
    ),
    updatedAt: Math.max(lt, rt),
  };
}

export function mergeDoc(
  localDoc,
  remoteDoc,
  tombstones = {},
  preferRemoteOnTie = true,
) {
  if (!localDoc) return structuredClone(remoteDoc);
  if (!remoteDoc) return structuredClone(localDoc);

  const localPages = Array.isArray(localDoc.pages) ? localDoc.pages : [];
  const remotePages = Array.isArray(remoteDoc.pages) ? remoteDoc.pages : [];
  const localById = new Map();
  const remoteById = new Map();

  for (const p of localPages) {
    if (p?.id && !isDeleted(p.id, Number(p.updatedAt) || 0, tombstones)) {
      localById.set(p.id, p);
    }
  }
  for (const p of remotePages) {
    if (p?.id && !isDeleted(p.id, Number(p.updatedAt) || 0, tombstones)) {
      remoteById.set(p.id, p);
    }
  }

  const pages = [];
  const seen = new Set();
  for (const p of localPages) {
    if (!p?.id || seen.has(p.id)) continue;
    const lp = localById.get(p.id);
    if (!lp) continue;
    const rp = remoteById.get(p.id);
    pages.push(
      rp
        ? mergePage(lp, rp, tombstones, preferRemoteOnTie)
        : structuredClone(lp),
    );
    seen.add(p.id);
  }
  for (const p of remotePages) {
    if (!p?.id || seen.has(p.id)) continue;
    const rp = remoteById.get(p.id);
    if (!rp) continue;
    pages.push(structuredClone(rp));
    seen.add(p.id);
  }
  if (!pages.length) {
    const fallback = localPages[0] || remotePages[0];
    if (fallback) pages.push(structuredClone(fallback));
  }

  const lt = Number(localDoc.updatedAt) || 0;
  const rt = Number(remoteDoc.updatedAt) || 0;
  const metaSrc = rt > lt || (rt === lt && preferRemoteOnTie) ? remoteDoc : localDoc;
  const active = pages.some((p) => p.id === localDoc.active)
    ? localDoc.active
    : pages.some((p) => p.id === remoteDoc.active)
      ? remoteDoc.active
      : pages[0]?.id;

  return {
    ...structuredClone(localDoc),
    title: metaSrc.title || localDoc.title,
    subject: metaSrc.subject,
    pinned: metaSrc.pinned,
    updatedAt: Math.max(lt, rt),
    pages,
    active,
  };
}

export function collectSourceHashes(doc) {
  const hashes = new Set();
  for (const p of doc?.pages || []) {
    if (typeof p?.source === "string" && /^[0-9a-f]{64}$/.test(p.source)) {
      hashes.add(p.source);
    }
  }
  return [...hashes];
}

export function createA4Collab(callbacks) {
  let socket = null;
  let roomId = "";
  let etag = '"0"';
  let status = "idle";
  let peers = 0;
  let error = "";
  let viewOnly = false;
  let following = false;
  let pendingDirty = false;
  let putting = false;
  let syncing = false;
  let syncAgain = false;
  let pushTimer = 0;
  let retryTimer = 0;
  let destroyed = false;

  function scheduleRetry() {
    clearTimeout(retryTimer);
    if (!roomId || !pendingDirty || viewOnly || destroyed) return;
    retryTimer = window.setTimeout(() => {
      retryTimer = 0;
      if (roomId && pendingDirty && !viewOnly && !destroyed) syncWithServer();
    }, 600);
  }
  const uploadedSources = new Set();
  const downloadedSources = new Set();

  function emitStatus() {
    callbacks.onStatusChange?.({
      active: Boolean(roomId),
      roomId,
      status,
      peers,
      error,
      viewOnly,
      following,
      pendingDirty,
    });
  }

  async function ensureSourcesUploaded(doc) {
    if (!roomId || viewOnly) return;
    for (const hash of collectSourceHashes(doc)) {
      if (uploadedSources.has(hash)) continue;
      const buf = await get("source:" + hash).catch(() => null);
      if (!buf) continue;
      const res = await fetch("/api/a4-room/sources/" + hash, {
        method: "PUT",
        body: buf,
      });
      if (res.ok) uploadedSources.add(hash);
    }
  }

  async function ensureSourcesDownloaded(doc) {
    if (!roomId) return;
    let updated = false;
    for (const hash of collectSourceHashes(doc)) {
      if (downloadedSources.has(hash)) continue;
      const existing = await get("source:" + hash).catch(() => null);
      if (existing) {
        downloadedSources.add(hash);
        continue;
      }
      const res = await fetch("/api/a4-room/sources/" + hash);
      if (!res.ok) continue;
      const buf = await res.arrayBuffer();
      await set("source:" + hash, buf);
      downloadedSources.add(hash);
      updated = true;
    }
    if (updated) callbacks.onSourceFetched?.();
  }

  function broadcastNow() {
    if (!socket?.connected || !roomId || viewOnly) return;
    const local = callbacks.getLocalState();
    if (!local.doc) return;
    const json = JSON.stringify({
      doc: local.doc,
      tombstones: local.tombstones || {},
      ts: Date.now(),
    });
    if (json.length > 12 * 1024 * 1024) return;
    socket.emit("doc-sync", roomId, {
      doc: local.doc,
      tombstones: local.tombstones || {},
      ts: Date.now(),
    });
  }

  async function putScene(attempt = 0, mergedAfter412 = false) {
    if (!roomId || viewOnly || destroyed) return false;
    if (putting) {
      pendingDirty = true;
      return false;
    }
    putting = true;
    try {
      const local = callbacks.getLocalState();
      if (!local.doc) return false;
      await ensureSourcesUploaded(local.doc).catch(() => {});
      const tombstones = local.tombstones || {};
      const payload = {
        v: 1,
        updatedAt: Date.now(),
        doc: local.doc,
        tombstones,
      };
      pendingDirty = false;
      const res = await fetch("/api/a4-room/scenes/" + roomId, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "If-Match": etag || '"0"',
        },
        body: JSON.stringify(payload),
      });
      if (res.status === 412 && attempt < 4) {
        const serverRes = await fetch("/api/a4-room/scenes/" + roomId);
        if (serverRes.ok) {
          etag = serverRes.headers.get("etag") || etag;
          const remote = await serverRes.json();
          const cur = callbacks.getLocalState();
          const mergedTombstones = mergeTombstones(
            cur.tombstones,
            remote.tombstones,
          );
          const mergedDoc = mergeDoc(
            cur.doc,
            remote.doc,
            mergedTombstones,
            false,
          );
          callbacks.applyRemoteDoc(mergedDoc, mergedTombstones, {
            fromCollab: true,
          });
          ensureSourcesDownloaded(mergedDoc).catch(() => {});
          pendingDirty = true;
        }
        putting = false;
        return await putScene(attempt + 1, true);
      }
      if (!res.ok) {
        pendingDirty = true;
        status = navigator.onLine ? "error" : "offline";
        error = "同步失败 (" + res.status + ")";
        emitStatus();
        scheduleRetry();
        return false;
      }
      const data = await res.json().catch(() => ({}));
      etag = res.headers.get("etag") || data.etag || etag;
      error = "";
      clearTimeout(retryTimer);
      retryTimer = 0;
      if (socket?.connected) status = "online";
      emitStatus();
      if (mergedAfter412) broadcastNow();
      if (pendingDirty) {
        putting = false;
        return await putScene(0, mergedAfter412);
      }
      return true;
    } catch {
      pendingDirty = true;
      status = "offline";
      emitStatus();
      scheduleRetry();
      return false;
    } finally {
      putting = false;
    }
  }

  async function syncWithServer() {
    if (!roomId || destroyed) return;
    if (syncing) {
      syncAgain = true;
      return;
    }
    syncing = true;
    try {
      do {
        syncAgain = false;
        const res = await fetch("/api/a4-room/scenes/" + roomId);
        if (res.ok) {
          const serverTag = res.headers.get("etag") || etag;
          if (serverTag !== etag) {
            etag = serverTag;
            const remote = await res.json();
            const local = callbacks.getLocalState();
            const mergedTombstones = mergeTombstones(
              local.tombstones,
              remote.tombstones,
            );
            const mergedDoc = mergeDoc(
              local.doc,
              remote.doc,
              mergedTombstones,
              !pendingDirty,
            );
            callbacks.applyRemoteDoc(mergedDoc, mergedTombstones, {
              fromCollab: true,
            });
            await ensureSourcesDownloaded(mergedDoc).catch(() => {});
          }
        }
        if (pendingDirty && !viewOnly) {
          await putScene(0, true);
          broadcastNow();
        }
        if (socket?.connected) {
          status = "online";
          error = "";
          emitStatus();
        }
      } while (syncAgain && !destroyed && roomId);
    } catch {
      status = "offline";
      emitStatus();
      scheduleRetry();
    } finally {
      syncing = false;
    }
  }

  function handleOffline() {
    if (!roomId || destroyed) return;
    status = "offline";
    emitStatus();
  }

  function handleOnline() {
    if (!roomId || destroyed) return;
    if (socket) {
      socket.disconnect();
      socket.connect();
    }
    syncWithServer();
  }

  function attachSocket(id) {
    if (socket) socket.disconnect();
    window.removeEventListener("online", handleOnline);
    window.removeEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    status = "connecting";
    emitStatus();
    socket = io({
      path: "/a4-socket.io",
      transports: ["websocket", "polling"],
      reconnectionDelay: 400,
      reconnectionDelayMax: 2500,
    });
    socket.on("connect", () => {
      status = "online";
      error = "";
      emitStatus();
      syncWithServer();
    });
    socket.on("init-room", () => {
      socket.emit("join-room", id);
    });
    socket.on("room-user-change", (ids) => {
      peers = Array.isArray(ids) ? ids.length : 1;
      emitStatus();
    });
    socket.on("new-user", () => {
      if (!viewOnly) broadcastNow();
    });
    socket.on("scene-updated", (msg) => {
      if (msg?.etag && msg.etag !== etag) syncWithServer();
    });
    socket.on("doc-sync", (msg) => {
      if (!msg?.doc || !Array.isArray(msg.doc.pages)) return;
      const local = callbacks.getLocalState();
      const mergedTombstones = mergeTombstones(
        local.tombstones,
        msg.tombstones,
      );
      const mergedDoc =
        local.doc?.id === msg.doc.id
          ? mergeDoc(local.doc, msg.doc, mergedTombstones, true)
          : structuredClone(msg.doc);
      callbacks.applyRemoteDoc(mergedDoc, mergedTombstones, {
        fromCollab: true,
      });
      ensureSourcesDownloaded(mergedDoc).catch(() => {});
    });
    socket.on("follow-page", (info) => {
      if (following && info) callbacks.onFollowPage?.(info);
    });
    socket.on("disconnect", () => {
      if (!roomId) return;
      status = navigator.onLine ? "connecting" : "offline";
      emitStatus();
    });
    socket.on("connect_error", () => {
      if (!roomId) return;
      status = "offline";
      emitStatus();
    });
  }

  return {
    async startRoom() {
      const id = uid();
      roomId = id;
      etag = '"0"';
      viewOnly = false;
      following = false;
      pendingDirty = true;
      error = "";
      const putOk = await putScene(0).catch(() => false);
      if (!putOk) {
        roomId = "";
        status = "error";
        error = "创建协作房间失败";
        emitStatus();
        return "";
      }
      history.replaceState(null, "", "#room=" + id);
      attachSocket(id);
      return id;
    },
    async joinRoom(raw) {
      const id = parseRoomId(raw);
      if (!id) {
        error = "房间号格式无效（需 20 位字母数字）";
        emitStatus();
        return false;
      }
      try {
        const res = await fetch("/api/a4-room/scenes/" + id);
        if (!res.ok) {
          error =
            res.status === 404
              ? "协作房间不存在或已失效"
              : "加入协作失败 (" + res.status + ")";
          emitStatus();
          return false;
        }
        roomId = id;
        etag = res.headers.get("etag") || '"0"';
        const remote = await res.json();
        const local = callbacks.getLocalState();
        const nextTombstones = mergeTombstones(
          local.tombstones,
          remote.tombstones,
        );
        const nextDoc =
          local.doc?.id === remote.doc?.id
            ? mergeDoc(local.doc, remote.doc, nextTombstones, true)
            : structuredClone(remote.doc);
        callbacks.applyRemoteDoc(nextDoc, nextTombstones, {
          fromJoin: true,
        });
        await ensureSourcesDownloaded(nextDoc).catch(() => {});
        history.replaceState(null, "", "#room=" + id);
        error = "";
        attachSocket(id);
        return true;
      } catch {
        error = "网络异常，无法连接协作服务";
        emitStatus();
        return false;
      }
    },
    schedulePush(immediate = false) {
      if (!roomId || viewOnly || destroyed) return;
      pendingDirty = true;
      emitStatus();
      broadcastNow();
      clearTimeout(pushTimer);
      if (immediate) {
        putScene(0);
      } else {
        pushTimer = window.setTimeout(() => putScene(0), 140);
      }
    },
    broadcastPage(pageId, pageIndex) {
      if (!socket?.connected || !roomId || viewOnly) return;
      socket.emit("follow-page", roomId, { pageId, pageIndex });
    },
    syncNow: syncWithServer,
    setViewOnly(next) {
      viewOnly = Boolean(next);
      emitStatus();
    },
    setFollowing(next) {
      following = Boolean(next);
      emitStatus();
    },
    leaveRoom() {
      clearTimeout(pushTimer);
      clearTimeout(retryTimer);
      retryTimer = 0;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (socket) {
        socket.disconnect();
        socket = null;
      }
      roomId = "";
      etag = '"0"';
      status = "idle";
      peers = 0;
      error = "";
      viewOnly = false;
      following = false;
      pendingDirty = false;
      if (location.hash.startsWith("#room=")) {
        history.replaceState(null, "", location.pathname + location.search);
      }
      emitStatus();
    },
    destroy() {
      destroyed = true;
      clearTimeout(pushTimer);
      clearTimeout(retryTimer);
      retryTimer = 0;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (socket) {
        socket.disconnect();
        socket = null;
      }
    },
  };
}
