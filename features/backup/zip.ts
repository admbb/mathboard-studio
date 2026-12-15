import { V2Database } from "../../core/db";
import { getAssetBytes, putAsset } from "../../core/assets";
import { createRevision, listRevisions } from "../../core/history";
import { AssetRecord, FormulaIndexRecord, RevisionRecord } from "../../core/schemas";
import { sha256Hex } from "../../sdk/hash";

const MAX_ZIP_ENTRIES = 5000;
const MAX_SINGLE_FILE_BYTES = 96 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED = 256 * 1024 * 1024;

// IEEE 802.3 CRC-32 lookup table
const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
}

export function assertSafeZipPath(entryName: string): string {
  const s = String(entryName || "");
  if (!s || s.includes("\0")) throw new Error(`非法 ZIP 路径: ${s}`);
  const norm = s.replace(/\\/g, "/");
  if (
    norm.startsWith("/") ||
    /^[A-Za-z]:/.test(norm) ||
    norm.split("/").some((seg) => seg === "..")
  ) {
    throw new Error(`检测到危险路径穿越条目: ${s}`);
  }
  return norm.replace(/\/+$/, "");
}

/**
 * Pure standards-compliant ZIP archive builder (Store method 0, UTF-8 filenames).
 */
export function buildZipBytes(entries: ZipEntryInput[]): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const safeName = assertSafeZipPath(entry.name);
    const nameBytes = enc.encode(safeName);
    const data = entry.data;
    const sum = crc32(data);

    // Local file header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // method 0 = Store
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, sum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    // Central directory header (46 bytes + name)
    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);

    localParts.push(lh, data);
    centralParts.push(cd);
    offset += lh.length + data.length;
  }

  const cdSize = centralParts.reduce((a, b) => a + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const c of centralParts) {
    out.set(c, pos);
    pos += c.length;
  }
  out.set(eocd, pos);
  return out;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== "undefined") {
    const ds = new DecompressionStream("deflate-raw");
    const stream = new Blob([compressed]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  throw new Error("当前运行环境不支持 deflate ZIP 解压");
}

export async function parseZipBytes(
  zipBytes: Uint8Array,
): Promise<Map<string, Uint8Array>> {
  if (zipBytes.length < 22) throw new Error("ZIP 文件过小或已损坏");
  const view = new DataView(
    zipBytes.buffer,
    zipBytes.byteOffset,
    zipBytes.byteLength,
  );
  const dec = new TextDecoder();

  // Locate EOCD
  let eocdPos = -1;
  const minScan = Math.max(0, zipBytes.length - 65557);
  for (let i = zipBytes.length - 22; i >= minScan; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) throw new Error("未找到 ZIP 中央目录结束标记 (EOCD)");

  const totalEntries = view.getUint16(eocdPos + 10, true);
  const cdOffset = view.getUint32(eocdPos + 16, true);
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`ZIP 条目数 (${totalEntries}) 超出安全上限 ${MAX_ZIP_ENTRIES}`);
  }

  const out = new Map<string, Uint8Array>();
  let totalUncompressed = 0;
  let pos = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > zipBytes.length || view.getUint32(pos, true) !== 0x02014b50) {
      throw new Error("ZIP 中央目录格式损坏");
    }
    const method = view.getUint16(pos + 10, true);
    const expectedCrc = view.getUint32(pos + 16, true);
    const compSize = view.getUint32(pos + 20, true);
    const uncompSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);

    const rawName = dec.decode(zipBytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (rawName.endsWith("/")) continue;
    const safeName = assertSafeZipPath(rawName);

    if (uncompSize > MAX_SINGLE_FILE_BYTES) {
      throw new Error(`单文件 "${safeName}" 超出安全解压上限`);
    }
    if (compSize > 0 && uncompSize / compSize > 200) {
      throw new Error(`检测到疑似 ZIP 炸弹压缩比异常: ${safeName}`);
    }
    totalUncompressed += uncompSize;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED) {
      throw new Error("ZIP 解压总大小超出 256 MB 安全上限");
    }

    if (
      localOffset + 30 > zipBytes.length ||
      view.getUint32(localOffset, true) !== 0x04034b50
    ) {
      throw new Error(`本地文件头损坏: ${safeName}`);
    }
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const compData = zipBytes.subarray(dataStart, dataStart + compSize);

    let data: Uint8Array;
    if (method === 0) {
      data = compData.slice();
    } else if (method === 8) {
      data = await inflateRawBytes(compData);
    } else {
      throw new Error(`不支持的 ZIP 压缩方式 (${method}): ${safeName}`);
    }

    if (data.length > MAX_SINGLE_FILE_BYTES) {
      throw new Error(`解压后文件 "${safeName}" 超出限制`);
    }
    if (crc32(data) !== expectedCrc) {
      throw new Error(`ZIP CRC-32 校验失败: ${safeName}`);
    }
    out.set(safeName, data);
  }

  return out;
}

export async function exportMathPackZip(opts: {
  db: V2Database;
  doc: any;
  includeRevisions?: boolean;
  readLegacySource?: (sourceId: string) => Promise<ArrayBuffer | Uint8Array | undefined>;
}): Promise<{
  bytes: Uint8Array;
  filename: string;
  stats: { pages: number; formulas: number; assets: number; revisions: number };
}> {
  const { db, doc, readLegacySource } = opts;
  const enc = new TextEncoder();
  const entries: ZipEntryInput[] = [];
  const checksums: Record<string, string> = {};

  const addFile = async (name: string, content: string | Uint8Array) => {
    const data = typeof content === "string" ? enc.encode(content) : content;
    checksums[name] = await sha256Hex(data);
    entries.push({ name, data });
  };

  const formulas: FormulaIndexRecord[] = [];
  const assetIds = new Set<string>();
  const pages = Array.isArray(doc.pages) ? doc.pages : [];

  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    if (p.source) assetIds.add(p.source);
    for (const item of p.items || []) {
      const tex =
        item.customData?.mathObjectV2?.latex || item.customData?.excalimath_latex;
      if (tex) {
        formulas.push({
          id: `${doc.id}:${p.id}:${item.id}`,
          documentId: doc.id,
          pageId: p.id,
          elementId: item.id,
          latex: tex,
          renderMode: item.customData?.mathObjectV2?.renderMode || "display",
          updatedAt: item.updatedAt || Date.now(),
        });
      }
      if (item.customData?.mathObjectV2?.previewAssetId) {
        assetIds.add(item.customData.mathObjectV2.previewAssetId);
      }
    }
    await addFile(`pages/${p.id}.json`, JSON.stringify(p, null, 2));
  }

  let packedAssets = 0;
  for (const aid of assetIds) {
    let bytes: Uint8Array | null = null;
    const hit = await getAssetBytes(db, aid);
    if (hit) {
      bytes = hit.bytes;
    } else if (readLegacySource) {
      const raw = await readLegacySource(aid);
      if (raw) {
        bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
      }
    }
    if (bytes) {
      const meta = await db.get<AssetRecord>("assets", aid);
      await addFile(`assets/${aid}.bin`, bytes);
      if (meta) {
        await addFile(
          `assets/${aid}.meta.json`,
          JSON.stringify({
            assetId: meta.assetId,
            mimeType: meta.mimeType,
            size: bytes.byteLength,
          }),
        );
      }
      packedAssets++;
    }
  }

  const revs: RevisionRecord[] =
    opts.includeRevisions !== false ? await listRevisions(db, doc.id) : [];
  for (const rev of revs) {
    await addFile(`revisions/${rev.id}.json`, JSON.stringify(rev, null, 2));
  }

  await addFile("formulas/index.json", JSON.stringify(formulas, null, 2));

  const notebookMeta = {
    id: doc.id,
    schemaVersion: 2,
    title: doc.title || "未命名笔记",
    mode: doc.mode === "infinite" ? "infinite" : "a4",
    active: doc.active || pages[0]?.id,
    pageIds: pages.map((p: any) => p.id),
    subject: doc.subject,
    pinned: !!doc.pinned,
    revision: Number(doc.revision || 1),
    exportedAt: Date.now(),
  };
  await addFile("notebook.json", JSON.stringify(notebookMeta, null, 2));

  const manifest = {
    format: "mathpack",
    schemaVersion: 2,
    appVersion: "2.0.0",
    exportedAt: Date.now(),
    documentId: doc.id,
    title: notebookMeta.title,
    counts: {
      pages: pages.length,
      formulas: formulas.length,
      assets: packedAssets,
      revisions: revs.length,
    },
  };
  await addFile("manifest.json", JSON.stringify(manifest, null, 2));

  entries.push({
    name: "checksums.json",
    data: enc.encode(JSON.stringify(checksums, null, 2)),
  });

  const baseName = (doc.title || "MathBoard").replace(/[\\/:*?"<>|]/g, "_");
  return {
    bytes: buildZipBytes(entries),
    filename: `${baseName}.mathpack`,
    stats: manifest.counts,
  };
}

export async function importMathPackZip(opts: {
  db: V2Database;
  zipBytes: Uint8Array;
  currentDoc?: any;
  writeLegacySource?: (sourceId: string, bytes: ArrayBuffer) => Promise<void>;
}): Promise<{
  notebook: any;
  revisionsRestored: number;
  assetsRestored: number;
  missingAssets: string[];
  warnings: string[];
}> {
  const { db, zipBytes, currentDoc, writeLegacySource } = opts;
  const entries = await parseZipBytes(zipBytes);
  const dec = new TextDecoder();

  const manifestRaw = entries.get("manifest.json");
  const notebookRaw = entries.get("notebook.json");
  const checksumsRaw = entries.get("checksums.json");
  if (!manifestRaw || !notebookRaw || !checksumsRaw) {
    throw new Error(".mathpack 文件缺少必要清单 (manifest/notebook/checksums)");
  }

  const manifest = JSON.parse(dec.decode(manifestRaw));
  if (manifest.format !== "mathpack") {
    throw new Error("不支持的备份包格式");
  }
  const checksums: Record<string, string> = JSON.parse(dec.decode(checksumsRaw));
  for (const [name, expectedHash] of Object.entries(checksums)) {
    const fileData = entries.get(name);
    if (!fileData) {
      throw new Error(`备份包缺失校验文件: ${name}`);
    }
    const actualHash = await sha256Hex(fileData);
    if (actualHash !== expectedHash) {
      throw new Error(`文件 "${name}" SHA-256 校验不匹配，备份可能已损坏或被篡改`);
    }
  }

  if (currentDoc?.id) {
    await createRevision(db, {
      documentId: currentDoc.id,
      trigger: "pre-import",
      title: "导入 .mathpack 前自动备份",
      summary: "防止覆盖本机笔记内容",
      snapshot: currentDoc,
    });
  }

  const nb = JSON.parse(dec.decode(notebookRaw));
  const pageIds: string[] = Array.isArray(nb.pageIds) ? nb.pageIds : [];
  const pages: any[] = [];
  const missingAssets: string[] = [];
  const warnings: string[] = [];

  for (const pid of pageIds) {
    const pRaw = entries.get(`pages/${pid}.json`);
    if (!pRaw) {
      warnings.push(`页面 ${pid} 数据缺失`);
      continue;
    }
    const pageObj = JSON.parse(dec.decode(pRaw));
    if (pageObj.source && !entries.has(`assets/${pageObj.source}.bin`)) {
      missingAssets.push(pageObj.source);
      warnings.push(`缺少背景原件资源 ${pageObj.source.slice(0, 12)}…`);
    }
    pages.push(pageObj);
  }

  let assetsRestored = 0;
  for (const [name, data] of entries) {
    const m = /^assets\/([0-9a-f]{64})\.bin$/i.exec(name);
    if (m) {
      const aid = m[1];
      const metaRaw = entries.get(`assets/${aid}.meta.json`);
      const mimeType = metaRaw
        ? JSON.parse(dec.decode(metaRaw)).mimeType || "application/octet-stream"
        : "application/pdf";
      await putAsset(db, data, mimeType);
      if (writeLegacySource) {
        await writeLegacySource(aid, data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
      }
      assetsRestored++;
    }
  }

  let revisionsRestored = 0;
  for (const [name, data] of entries) {
    if (name.startsWith("revisions/") && name.endsWith(".json")) {
      const rev = JSON.parse(dec.decode(data));
      await db.put("revisions", rev);
      revisionsRestored++;
    }
  }

  const restoredDoc = {
    id: nb.id,
    schemaVersion: 2,
    title: nb.title || "导入笔记",
    mode: nb.mode === "infinite" ? "infinite" : "a4",
    active: nb.active || pages[0]?.id,
    pages,
    revision: Math.max(1, Number(nb.revision || 1)),
    ...(nb.subject ? { subject: nb.subject } : {}),
    ...(nb.pinned ? { pinned: true } : {}),
  };

  await db.put("notebooks", {
    id: restoredDoc.id,
    schemaVersion: 2,
    title: restoredDoc.title,
    mode: restoredDoc.mode,
    activePageId: restoredDoc.active,
    pageIds: pages.map((p) => p.id),
    revision: restoredDoc.revision,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    deletedAt: null,
  });
  for (let i = 0; i < pages.length; i++) {
    await db.put("pages", {
      ...pages[i],
      documentId: restoredDoc.id,
      order: i,
      revision: restoredDoc.revision,
      updatedAt: Date.now(),
      deletedAt: null,
    });
  }

  return {
    notebook: restoredDoc,
    revisionsRestored,
    assetsRestored,
    missingAssets,
    warnings,
  };
}
