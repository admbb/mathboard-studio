import React, { useEffect, useState } from "react";
import { getV2Db } from "../../core/db";
import { gcUnreferencedAssets } from "../../core/assets";
import {
  applySwUpdateSafe,
  getOfflineSnapshot,
  getStorageEstimate,
  requestPersistentStorage,
  subscribeOffline,
} from "../../core/offline";
import { exportMathPackZip, importMathPackZip } from "../backup/zip";

function fmtBytes(n: number): string {
  if (!n) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export interface OfflineModalProps {
  doc: any;
  hasUnsavedEdits?: boolean;
  readLegacySource?: (id: string) => Promise<ArrayBuffer | Uint8Array | undefined>;
  writeLegacySource?: (id: string, buf: ArrayBuffer) => Promise<void>;
  onImportMathPack?: (restoredDoc: any, report: any) => Promise<void> | void;
}

export default function OfflineModal({
  doc,
  hasUnsavedEdits = false,
  readLegacySource,
  writeLegacySource,
  onImportMathPack,
}: OfflineModalProps) {
  const [sw, setSw] = useState(() => getOfflineSnapshot());
  const [est, setEst] = useState({
    supported: false,
    usageBytes: 0,
    quotaBytes: 0,
    persisted: false,
  });
  const [counts, setCounts] = useState({
    notebooks: 0,
    pages: 0,
    assets: 0,
    revisions: 0,
    outbox: 0,
    formulas: 0,
  });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function refreshStats() {
    const db = getV2Db();
    const [nb, pg, as, rv, ob, fm, storageEst] = await Promise.all([
      db.count("notebooks"),
      db.count("pages"),
      db.count("assets"),
      db.count("revisions"),
      db.count("outbox"),
      db.count("formulas"),
      getStorageEstimate(),
    ]);
    setCounts({
      notebooks: nb,
      pages: pg,
      assets: as,
      revisions: rv,
      outbox: ob,
      formulas: fm,
    });
    setEst(storageEst);
  }

  useEffect(() => {
    refreshStats().catch(() => {});
    return subscribeOffline(setSw);
  }, []);

  async function handleExportMathPack() {
    setBusy(true);
    try {
      const db = getV2Db();
      const { bytes, filename, stats } = await exportMathPackZip({
        db,
        doc,
        includeRevisions: true,
        readLegacySource,
      });
      const blob = new Blob([bytes], { type: "application/zip" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 20000);
      setMsg(
        `已导出 ${filename}（${stats.pages} 页，${stats.formulas} 个公式，${stats.assets} 个原件，${stats.revisions} 个历史版本）`,
      );
    } catch (e: any) {
      setMsg(e?.message || "导出 .mathpack 失败");
    } finally {
      setBusy(false);
    }
  }

  function handleImportMathPack() {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = ".mathpack,.zip,application/zip";
    picker.onchange = async () => {
      const f = picker.files?.[0];
      if (!f) return;
      setBusy(true);
      try {
        const db = getV2Db();
        const bytes = new Uint8Array(await f.arrayBuffer());
        const res = await importMathPackZip({
          db,
          zipBytes: bytes,
          currentDoc: doc,
          writeLegacySource,
        });
        await onImportMathPack?.(res.notebook, res);
        setMsg(
          `恢复完成：「${res.notebook.title}」（${res.notebook.pages.length} 页，${res.assetsRestored} 个资源，${res.revisionsRestored} 个历史版本` +
            (res.missingAssets.length ? `，缺省资源 ${res.missingAssets.length} 个` : "") +
            "）",
        );
        await refreshStats();
      } catch (e: any) {
        setMsg(e?.message || "导入 .mathpack 失败");
      } finally {
        setBusy(false);
      }
    };
    picker.click();
  }

  return (
    <div className="mb-v2-hub-section">
      <div className="mb-v2-card">
        <div className="mb-v2-card-head">
          <strong>离线与缓存状态</strong>
          <span>{sw.offlineReady ? "已就绪（支持断网打开）" : "待缓存 / 预览模式"}</span>
        </div>
        <div className="mb-v2-card-meta">
          <span>网络: {sw.online ? "在线" : "离线"}</span>
          <span>Service Worker: {sw.registered ? "已激活" : "未注册"}</span>
          <span>本地配额: {fmtBytes(est.usageBytes)} / {fmtBytes(est.quotaBytes)}</span>
          <span>持久化授权: {est.persisted ? "是" : "否"}</span>
        </div>
        <div className="mb-v2-card-actions">
          <button
            type="button"
            onClick={async () => {
              const ok = await requestPersistentStorage();
              setMsg(ok ? "已开启浏览器持久化存储保护" : "浏览器未授予持久化标志（仍可使用本地库）");
              await refreshStats();
            }}
          >
            申请持久化存储
          </button>
          {sw.updateAvailable && (
            <button
              type="button"
              className="primary"
              onClick={() => {
                const r = applySwUpdateSafe(hasUnsavedEdits);
                setMsg(r.applied ? "已发送安全更新指令，页面即将刷新" : r.reason || "");
              }}
            >
              安全应用离线壳更新
            </button>
          )}
        </div>
      </div>

      <div className="mb-v2-card">
        <div className="mb-v2-card-head">
          <strong>本地数据库与资源明细</strong>
          <span>IndexedDB mathboard-v2</span>
        </div>
        <div className="mb-v2-stats-grid">
          <div>笔记本: {counts.notebooks}</div>
          <div>页面数: {counts.pages}</div>
          <div>公式索引: {counts.formulas}</div>
          <div>二进制原件: {counts.assets}</div>
          <div>历史版本: {counts.revisions}</div>
          <div>待同步 Outbox: {counts.outbox}</div>
        </div>
        <div className="mb-v2-card-actions">
          <button
            type="button"
            onClick={async () => {
              const res = await gcUnreferencedAssets(getV2Db());
              setMsg(`已检查 ${res.checked} 项资源，安全清理无引用孤立资源 ${res.removed.length} 项`);
              await refreshStats();
            }}
          >
            清理无引用资源
          </button>
        </div>
      </div>

      <div className="mb-v2-card">
        <div className="mb-v2-card-head">
          <strong>完整归档备份与灾难恢复 (.mathpack ZIP)</strong>
          <span>含页面、公式索引、原件与历史版本</span>
        </div>
        <div className="mb-v2-card-actions">
          <button
            type="button"
            className="primary"
            disabled={busy || !doc}
            onClick={handleExportMathPack}
          >
            导出 .mathpack 备份包
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleImportMathPack}
          >
            从 .mathpack 完整恢复
          </button>
        </div>
      </div>

      {msg && <div className="mb-v2-notice">{msg}</div>}
    </div>
  );
}
