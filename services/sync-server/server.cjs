const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { URL } = require("node:url");
const { createObjectStore, assertSafeAssetId } = require("./object-store.cjs");

function writeJsonAtomic(filePath, data) {
  const tmp = filePath + ".tmp." + process.pid + "." + Date.now();
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, filePath);
}

function resolveBearerToken(dataDir, explicitToken) {
  if (explicitToken) return explicitToken;
  if (process.env.SYNC_AUTH_TOKEN) return process.env.SYNC_AUTH_TOKEN.trim();
  const authFile = path.join(dataDir, "auth.json");
  if (fs.existsSync(authFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(authFile, "utf8"));
      if (parsed?.token) return String(parsed.token);
    } catch {
      // Regenerate below
    }
  }
  const generated = "mbsync_" + crypto.randomBytes(24).toString("hex");
  writeJsonAtomic(authFile, {
    token: generated,
    createdAt: Date.now(),
  });
  return generated;
}

async function readBody(req, maxBytes = 64 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      const err = new Error("请求体超出限制");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function sendJson(res, code, body) {
  if (res.writableEnded) return;
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

function applyOpToDocState(state, op, serverSeq, now) {
  const docId = op.documentId;
  let doc = state.documents[docId];
  if (!doc) {
    doc = {
      id: docId,
      schemaVersion: 2,
      title: op.payload?.title || "云端笔记",
      mode: op.payload?.mode === "infinite" ? "infinite" : "a4",
      pageIds: [],
      pages: {},
      revision: 0,
      createdAt: now,
      updatedAt: now,
    };
    state.documents[docId] = doc;
  }

  // Conflict check against authoritative element versions
  const targetPageId = op.pageId || "default";
  let page = doc.pages[targetPageId];
  if (!page) {
    page = {
      id: targetPageId,
      documentId: docId,
      order: doc.pageIds.length,
      paper: op.payload?.paper || "空白",
      items: [],
      revision: 0,
      updatedAt: now,
      deletedAt: null,
    };
    doc.pages[targetPageId] = page;
    if (!doc.pageIds.includes(targetPageId)) doc.pageIds.push(targetPageId);
  }

  if (op.expectedElementVersions) {
    for (const [elId, expectedVer] of Object.entries(op.expectedElementVersions)) {
      const existingEl = (page.items || []).find((e) => e.id === elId);
      const curVer = existingEl ? Number(existingEl.version || 1) : -1;
      if (existingEl && curVer > expectedVer) {
        const conflictId = "cfl_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);
        const conflict = {
          id: conflictId,
          documentId: docId,
          pageId: targetPageId,
          elementId: elId,
          scenario: op.source === "ai" ? "F" : "D",
          status: "open",
          description: `服务端版本冲突：对象 ${elId} 当前版本 ${curVer} > 基线 ${expectedVer}`,
          localVersion: existingEl,
          remoteVersion: op,
          baseVersion: { expectedVer },
          createdAt: now,
        };
        state.conflicts[conflictId] = conflict;
        return { conflict };
      }
    }
  }

  const applyInner = (action, payload) => {
    if (
      action === "insert_formula" ||
      action === "insert_elements" ||
      action === "insert_image" ||
      action === "insert_interactive"
    ) {
      const items = Array.isArray(payload?.elements)
        ? payload.elements
        : payload?.element
          ? [payload.element]
          : [];
      for (const el of items) {
        if (!el?.id) continue;
        const idx = page.items.findIndex((x) => x.id === el.id);
        const nextEl = { ...el, version: Math.max(1, Number(el.version || 1)), updatedAt: now };
        if (idx >= 0) page.items[idx] = nextEl;
        else page.items.push(nextEl);
      }
    } else if (action === "update_formula" || action === "update_elements") {
      const patches = Array.isArray(payload?.patches)
        ? payload.patches
        : payload?.targetId
          ? [{ targetId: payload.targetId, patch: payload.patch || {} }]
          : [];
      for (const { targetId, patch } of patches) {
        const idx = page.items.findIndex((x) => x.id === targetId);
        if (idx >= 0) {
          page.items[idx] = {
            ...page.items[idx],
            ...patch,
            version: Number(page.items[idx].version || 1) + 1,
            updatedAt: now,
          };
        }
      }
    } else if (action === "delete_formula" || action === "delete_elements") {
      const ids = new Set(
        Array.isArray(payload?.elementIds)
          ? payload.elementIds
          : payload?.targetId
            ? [payload.targetId]
            : [],
      );
      page.items = page.items.filter((x) => !ids.has(x.id));
    } else if (action === "create_page") {
      const pid = payload?.pageId || "page_" + serverSeq;
      if (!doc.pages[pid]) {
        doc.pages[pid] = {
          id: pid,
          documentId: docId,
          order: doc.pageIds.length,
          paper: payload?.paper || "空白",
          items: [],
          revision: 1,
          updatedAt: now,
        };
        doc.pageIds.push(pid);
      }
    } else if (action === "reorder_pages" && Array.isArray(payload?.orderedIds)) {
      doc.pageIds = payload.orderedIds.filter((id) => doc.pages[id]);
    } else if (action === "update_page_meta" && payload?.patch) {
      Object.assign(page, payload.patch);
    } else if (action === "batch" && Array.isArray(payload?.steps)) {
      for (const s of payload.steps) applyInner(s.action, s.payload);
    }
  };

  if (op.payload?.fullSnapshot) {
    const snap = op.payload.fullSnapshot;
    if (snap.title) doc.title = snap.title;
    if (Array.isArray(snap.pages)) {
      doc.pageIds = snap.pages.map((p) => p.id);
      doc.pages = {};
      for (let i = 0; i < snap.pages.length; i++) {
        doc.pages[snap.pages[i].id] = { ...snap.pages[i], order: i };
      }
    }
  } else {
    applyInner(op.action, op.payload || {});
  }

  doc.revision += 1;
  doc.updatedAt = now;
  page.revision = doc.revision;
  page.updatedAt = now;

  const revId = `srev_${docId}_${doc.revision}`;
  const revRecord = {
    id: revId,
    documentId: docId,
    revision: doc.revision,
    serverSeq,
    title: `同步版本 #${doc.revision} (${op.action})`,
    trigger: op.source === "ai" ? "post-ai" : "autosave",
    actor: op.deviceId || op.source || "sync",
    summary: `操作 ${op.action} (${op.operationId})`,
    createdAt: now,
    snapshot: {
      id: doc.id,
      title: doc.title,
      pageIds: [...doc.pageIds],
      pages: doc.pageIds.map((pid) => doc.pages[pid]).filter(Boolean),
    },
  };
  if (!state.revisions[docId]) state.revisions[docId] = [];
  state.revisions[docId].push(revRecord);
  return { revision: doc.revision, revisionRecord: revRecord };
}

function createSyncServer(opts = {}) {
  const dataDir = path.resolve(
    opts.dataDir ||
      process.env.SYNC_DATA_DIR ||
      path.resolve(__dirname, "../../.sync-data"),
  );
  fs.mkdirSync(dataDir, { recursive: true });
  const stateFile = path.join(dataDir, "state.json");
  const opsLogFile = path.join(dataDir, "ops.jsonl");
  const token = resolveBearerToken(dataDir, opts.authToken);
  const { local: localStore, remote: remoteStore } = createObjectStore(dataDir);

  let state = {
    serverSeq: 0,
    appliedOpIds: {},
    operations: [],
    documents: {},
    revisions: {},
    conflicts: {},
    assets: {},
  };
  if (fs.existsSync(stateFile)) {
    try {
      state = { ...state, ...JSON.parse(fs.readFileSync(stateFile, "utf8")) };
    } catch {
      // Keep clean default state
    }
  }

  function persistState() {
    writeJsonAtomic(stateFile, state);
  }

  function checkAuth(req) {
    const auth = String(req.headers.authorization || "");
    const m = /^Bearer\s+(.+)$/i.exec(auth);
    return !!(m && m[1] === token);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      // Normalize optional /api/sync prefix forwarding
      let p = url.pathname;
      if (p.startsWith("/api/sync/documents/")) p = p.slice("/api/sync".length);
      if (p.startsWith("/api/sync/assets/")) p = p.slice("/api/sync".length);
      if (p.startsWith("/api/sync/conflicts/")) p = p.slice("/api/sync".length);
      if (p.startsWith("/api/sync/revisions/")) p = p.slice("/api/sync".length);

      if (p === "/health" || p === "/api/sync/health") {
        return sendJson(res, 200, {
          ok: true,
          service: "mathboard-sync-server",
          version: "2.0.0",
          serverSeq: state.serverSeq,
          objectStore: remoteStore ? remoteStore.kind : localStore.kind,
          pgConfigured: !!process.env.DATABASE_URL,
          authRequired: true,
        });
      }

      if (!checkAuth(req)) {
        return sendJson(res, 401, {
          ok: false,
          code: "UNAUTHORIZED",
          error: "同步服务需要有效的 Bearer Token",
        });
      }

      if (p === "/api/sync/status" && req.method === "GET") {
        const docId = url.searchParams.get("documentId") || "";
        const doc = docId ? state.documents[docId] : null;
        return sendJson(res, 200, {
          ok: true,
          serverSeq: state.serverSeq,
          documentsCount: Object.keys(state.documents).length,
          openConflictsCount: Object.values(state.conflicts).filter(
            (c) => c.status === "open" && (!docId || c.documentId === docId),
          ).length,
          document: doc
            ? {
                id: doc.id,
                title: doc.title,
                revision: doc.revision,
                updatedAt: doc.updatedAt,
              }
            : null,
        });
      }

      if (p === "/api/sync/push" && req.method === "POST") {
        const bodyBuf = await readBody(req);
        const body = JSON.parse(bodyBuf.toString("utf8") || "{}");
        const ops = Array.isArray(body.operations)
          ? body.operations
          : body.operation
            ? [body.operation]
            : [];
        const results = [];
        const now = Date.now();
        let changed = false;

        for (const op of ops) {
          if (!op || typeof op.operationId !== "string" || !op.documentId) {
            results.push({
              operationId: op?.operationId || "",
              ok: false,
              code: "INVALID_OPERATION",
            });
            continue;
          }
          if (state.appliedOpIds[op.operationId]) {
            const prev = state.appliedOpIds[op.operationId];
            results.push({
              operationId: op.operationId,
              ok: true,
              idempotentHit: true,
              serverSeq: prev.serverSeq,
              revision: prev.revision,
            });
            continue;
          }
          const nextSeq = state.serverSeq + 1;
          const applied = applyOpToDocState(state, op, nextSeq, now);
          if (applied.conflict) {
            changed = true;
            results.push({
              operationId: op.operationId,
              ok: false,
              code: "CONFLICT",
              conflict: applied.conflict,
            });
            continue;
          }
          state.serverSeq = nextSeq;
          const storedOp = {
            ...op,
            serverSeq: nextSeq,
            resultingRevision: applied.revision,
            appliedAt: now,
          };
          state.operations.push(storedOp);
          state.appliedOpIds[op.operationId] = {
            serverSeq: nextSeq,
            revision: applied.revision,
          };
          fs.appendFileSync(opsLogFile, JSON.stringify(storedOp) + "\n", "utf8");
          changed = true;
          results.push({
            operationId: op.operationId,
            ok: true,
            idempotentHit: false,
            serverSeq: nextSeq,
            revision: applied.revision,
          });
        }
        if (changed) persistState();
        return sendJson(res, 200, {
          ok: true,
          serverSeq: state.serverSeq,
          results,
        });
      }

      if (p === "/api/sync/pull" && req.method === "GET") {
        const sinceSeq = Number(url.searchParams.get("sinceSeq") || 0);
        const docId = url.searchParams.get("documentId") || "";
        const ops = state.operations.filter(
          (o) =>
            o.serverSeq > sinceSeq && (!docId || o.documentId === docId),
        );
        const conflicts = Object.values(state.conflicts).filter(
          (c) => c.status === "open" && (!docId || c.documentId === docId),
        );
        return sendJson(res, 200, {
          ok: true,
          serverSeq: state.serverSeq,
          operations: ops,
          conflicts,
          documents: docId
            ? state.documents[docId]
              ? [state.documents[docId]]
              : []
            : Object.values(state.documents),
        });
      }

      const docRevMatch = /^\/api\/documents\/([^/]+)\/revisions$/.exec(p);
      if (docRevMatch && req.method === "GET") {
        const id = decodeURIComponent(docRevMatch[1]);
        const revs = (state.revisions[id] || [])
          .slice()
          .sort((a, b) => b.revision - a.revision);
        return sendJson(res, 200, { ok: true, documentId: id, revisions: revs });
      }

      const docMatch = /^\/api\/documents\/([^/]+)$/.exec(p);
      if (docMatch && req.method === "GET") {
        const id = decodeURIComponent(docMatch[1]);
        const doc = state.documents[id];
        if (!doc) return sendJson(res, 404, { ok: false, error: "文档不存在" });
        return sendJson(res, 200, { ok: true, document: doc });
      }

      if (p === "/api/assets/upload-init" && req.method === "POST") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const assetId = assertSafeAssetId(body.assetId);
        const exists = await localStore.exists(assetId);
        if (!state.assets[assetId]) {
          state.assets[assetId] = {
            assetId,
            mimeType: body.mimeType || "application/octet-stream",
            size: Number(body.size || 0),
            verified: exists,
            createdAt: Date.now(),
          };
          persistState();
        }
        return sendJson(res, 200, {
          ok: true,
          assetId,
          exists,
          uploadUrl: `/api/assets/upload/${assetId}`,
          ...(remoteStore ? { s3: remoteStore.getUploadConfig(assetId) } : {}),
        });
      }

      const uploadMatch = /^\/api\/assets\/upload\/([0-9a-f]{64})$/i.exec(p);
      if (uploadMatch && req.method === "PUT") {
        const assetId = assertSafeAssetId(uploadMatch[1]);
        const buf = await readBody(req, 96 * 1024 * 1024);
        const mimeType = req.headers["content-type"] || "application/octet-stream";
        const meta = await localStore.put(assetId, buf, mimeType);
        state.assets[assetId] = {
          ...(state.assets[assetId] || {}),
          ...meta,
        };
        persistState();
        return sendJson(res, 200, { ok: true, asset: state.assets[assetId] });
      }

      if (p === "/api/assets/upload-complete" && req.method === "POST") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const assetId = assertSafeAssetId(body.assetId);
        const exists = await localStore.exists(assetId);
        if (!exists) {
          return sendJson(res, 404, { ok: false, error: "服务端未找到已上传资源" });
        }
        state.assets[assetId] = {
          ...(state.assets[assetId] || { assetId }),
          verified: true,
          updatedAt: Date.now(),
        };
        persistState();
        return sendJson(res, 200, { ok: true, asset: state.assets[assetId] });
      }

      const assetGetMatch = /^\/api\/assets\/([0-9a-f]{64})$/i.exec(p);
      if (assetGetMatch && req.method === "GET") {
        const assetId = assertSafeAssetId(assetGetMatch[1]);
        const hit = await localStore.get(assetId);
        if (!hit) return sendJson(res, 404, { ok: false, error: "资源不存在" });
        res.writeHead(200, {
          "Content-Type": hit.meta?.mimeType || "application/octet-stream",
          "Cache-Control": "private, max-age=31536000, immutable",
        });
        return hit.stream.pipe(res);
      }

      const conflictResolveMatch = /^\/api\/conflicts\/([^/]+)\/resolve$/.exec(p);
      if (conflictResolveMatch && req.method === "POST") {
        const cid = decodeURIComponent(conflictResolveMatch[1]);
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const conflict = state.conflicts[cid];
        if (!conflict) return sendJson(res, 404, { ok: false, error: "冲突记录不存在" });
        conflict.status = "resolved";
        conflict.resolution = body.resolution || "keep_local";
        conflict.resolvedAt = Date.now();
        if (body.mergedSnapshot) {
          const doc = state.documents[conflict.documentId];
          if (doc) {
            doc.revision += 1;
            doc.updatedAt = Date.now();
          }
        }
        persistState();
        return sendJson(res, 200, { ok: true, conflict });
      }

      const revRestoreMatch = /^\/api\/revisions\/([^/]+)\/restore$/.exec(p);
      if (revRestoreMatch && req.method === "POST") {
        const rid = decodeURIComponent(revRestoreMatch[1]);
        let foundRev = null;
        for (const list of Object.values(state.revisions)) {
          const hit = list.find((r) => r.id === rid);
          if (hit) {
            foundRev = hit;
            break;
          }
        }
        if (!foundRev) return sendJson(res, 404, { ok: false, error: "历史版本不存在" });
        const doc = state.documents[foundRev.documentId];
        if (!doc) return sendJson(res, 404, { ok: false, error: "关联文档不存在" });
        const now = Date.now();
        doc.revision += 1;
        doc.updatedAt = now;
        doc.title = foundRev.snapshot.title || doc.title;
        doc.pageIds = [...(foundRev.snapshot.pageIds || [])];
        doc.pages = {};
        for (const pg of foundRev.snapshot.pages || []) {
          doc.pages[pg.id] = { ...pg };
        }
        const restoredRev = {
          id: `srev_${doc.id}_${doc.revision}`,
          documentId: doc.id,
          revision: doc.revision,
          title: `服务端恢复至 #${foundRev.revision}`,
          trigger: "pre-restore",
          actor: "teacher",
          summary: `恢复快照 ${rid} 并生成新版本 #${doc.revision}`,
          createdAt: now,
          snapshot: foundRev.snapshot,
        };
        state.revisions[doc.id].push(restoredRev);
        persistState();
        return sendJson(res, 200, {
          ok: true,
          document: doc,
          revision: restoredRev,
        });
      }

      return sendJson(res, 404, { ok: false, error: "未知同步接口" });
    } catch (err) {
      const code = err?.statusCode || 500;
      return sendJson(res, code, { ok: false, error: err?.message || "同步服务端错误" });
    }
  });

  server.getAuthToken = () => token;
  server.getDataDir = () => dataDir;
  return server;
}

if (require.main === module) {
  const host = process.env.SYNC_HOST || "127.0.0.1";
  const port = Number(process.env.SYNC_PORT || 5006);
  const srv = createSyncServer();
  srv.listen(port, host, () => {
    console.log(
      `[mathboard-sync-server] listening on http://${host}:${port} (data: ${srv.getDataDir()})`,
    );
  });
}

module.exports = { createSyncServer };
