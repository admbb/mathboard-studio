import { V2Database } from "./db";
import { getFlags } from "./flags";
import {
  AssetRecord,
  OutboxEntry,
  RevisionRecord,
  TrashRecord,
} from "./schemas";
import { sha256Hex } from "../sdk/hash";

const OPFS_LARGE_THRESHOLD = 512 * 1024; // 512 KB

async function toBytes(
  input: Blob | ArrayBuffer | Uint8Array | string,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  if (typeof input === "string") {
    return {
      bytes: new TextEncoder().encode(input),
      mimeType: "text/plain; charset=utf-8",
    };
  }
  if (input instanceof Uint8Array) {
    return { bytes: input, mimeType: "application/octet-stream" };
  }
  if (input instanceof ArrayBuffer) {
    return { bytes: new Uint8Array(input), mimeType: "application/octet-stream" };
  }
  const ab = await input.arrayBuffer();
  return {
    bytes: new Uint8Array(ab),
    mimeType: input.type || "application/octet-stream",
  };
}

async function tryWriteOpfs(assetId: string, bytes: Uint8Array): Promise<boolean> {
  if (!getFlags().opfsAssets) return false;
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) {
    return false;
  }
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("mathboard-assets", { create: true });
    const fh = await dir.getFileHandle(assetId, { create: true });
    const w = await fh.createWritable();
    await w.write(bytes);
    await w.close();
    return true;
  } catch {
    return false;
  }
}

async function tryReadOpfs(assetId: string): Promise<Uint8Array | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) {
    return null;
  }
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("mathboard-assets");
    const fh = await dir.getFileHandle(assetId);
    const f = await fh.getFile();
    return new Uint8Array(await f.arrayBuffer());
  } catch {
    return null;
  }
}

async function tryDeleteOpfs(assetId: string): Promise<void> {
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) {
    return;
  }
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("mathboard-assets");
    await dir.removeEntry(assetId);
  } catch {
    // Ignore missing entry
  }
}

export async function putAsset(
  db: V2Database,
  input: Blob | ArrayBuffer | Uint8Array | string,
  mimeOverride?: string,
): Promise<AssetRecord> {
  const { bytes, mimeType } = await toBytes(input);
  const assetId = await sha256Hex(bytes);
  const finalMime = mimeOverride || mimeType;
  const now = Date.now();
  const existing = await db.get<AssetRecord>("assets", assetId);
  if (existing) {
    const updated: AssetRecord = {
      ...existing,
      refCount: Math.max(1, Number(existing.refCount || 0) + 1),
      updatedAt: now,
    };
    await db.put("assets", updated);
    return updated;
  }

  let storage: "opfs" | "idb" = "idb";
  let storedBlob: Uint8Array | undefined = bytes;
  if (bytes.byteLength >= OPFS_LARGE_THRESHOLD) {
    const wrote = await tryWriteOpfs(assetId, bytes);
    if (wrote) {
      storage = "opfs";
      storedBlob = undefined;
    }
  }

  const record: AssetRecord = {
    assetId,
    mimeType: finalMime,
    size: bytes.byteLength,
    storage,
    uploadState: "local",
    refCount: 1,
    createdAt: now,
    updatedAt: now,
    ...(storedBlob ? { blob: storedBlob } : {}),
  };
  await db.put("assets", record);
  return record;
}

export async function getAssetBytes(
  db: V2Database,
  assetId: string,
): Promise<{ record: AssetRecord; bytes: Uint8Array } | null> {
  const rec = await db.get<AssetRecord>("assets", assetId);
  if (!rec) return null;
  if (rec.storage === "opfs") {
    const opfsBytes = await tryReadOpfs(assetId);
    if (opfsBytes) return { record: rec, bytes: opfsBytes };
  }
  if (rec.blob instanceof Uint8Array) return { record: rec, bytes: rec.blob };
  if (rec.blob instanceof ArrayBuffer) {
    return { record: rec, bytes: new Uint8Array(rec.blob) };
  }
  if (typeof Blob !== "undefined" && rec.blob instanceof Blob) {
    return { record: rec, bytes: new Uint8Array(await rec.blob.arrayBuffer()) };
  }
  return null;
}

export async function updateAssetUploadState(
  db: V2Database,
  assetId: string,
  uploadState: AssetRecord["uploadState"],
  remoteUrl?: string,
): Promise<void> {
  const rec = await db.get<AssetRecord>("assets", assetId);
  if (!rec) return;
  await db.put("assets", {
    ...rec,
    uploadState,
    ...(remoteUrl ? { remoteUrl } : {}),
    updatedAt: Date.now(),
  });
}

function collectAssetIdsFromValue(val: any, out: Set<string>): void {
  if (!val || typeof val !== "object") return;
  if (Array.isArray(val)) {
    for (const item of val) collectAssetIdsFromValue(item, out);
    return;
  }
  if (typeof val.source === "string" && /^[0-9a-f]{64}$/.test(val.source)) {
    out.add(val.source);
  }
  if (typeof val.coverAssetId === "string" && /^[0-9a-f]{64}$/.test(val.coverAssetId)) {
    out.add(val.coverAssetId);
  }
  if (typeof val.assetId === "string" && /^[0-9a-f]{64}$/.test(val.assetId)) {
    out.add(val.assetId);
  }
  if (
    typeof val.previewAssetId === "string" &&
    /^[0-9a-f]{64}$/.test(val.previewAssetId)
  ) {
    out.add(val.previewAssetId);
  }
  for (const child of Object.values(val)) {
    if (child && typeof child === "object") {
      collectAssetIdsFromValue(child, out);
    }
  }
}

/**
 * Reference-checked garbage collection for local assets.
 * Scans ALL active pages, ALL historical revisions, ALL recycle bin entries,
 * and ALL queued outbox operations before deleting any asset.
 */
export async function gcUnreferencedAssets(db: V2Database): Promise<{
  checked: number;
  referenced: number;
  removed: string[];
}> {
  const referenced = new Set<string>();
  const [pages, revisions, trash, outbox, assets] = await Promise.all([
    db.getAll<any>("pages"),
    db.getAll<RevisionRecord>("revisions"),
    db.getAll<TrashRecord>("trash"),
    db.getAll<OutboxEntry>("outbox"),
    db.getAll<AssetRecord>("assets"),
  ]);

  for (const p of pages) collectAssetIdsFromValue(p, referenced);
  for (const r of revisions) collectAssetIdsFromValue(r.snapshot, referenced);
  for (const t of trash) collectAssetIdsFromValue(t.payload, referenced);
  for (const o of outbox) collectAssetIdsFromValue(o.operation, referenced);

  const removed: string[] = [];
  for (const a of assets) {
    if (!referenced.has(a.assetId)) {
      if (a.storage === "opfs") await tryDeleteOpfs(a.assetId);
      await db.delete("assets", a.assetId);
      removed.push(a.assetId);
    }
  }
  return {
    checked: assets.length,
    referenced: referenced.size,
    removed,
  };
}
