import React, { useEffect, useState } from "react";
import { getV2Db } from "../../core/db";
import { ConflictRecord, OutboxEntry } from "../../core/schemas";
import { applyConflictResolution } from "./conflicts";
import {
  getSyncConfig,
  runSyncCycle,
  setSyncConfig,
} from "./engine";

export interface ConflictModalProps {
  documentId: string;
  currentDoc: any;
  onApplyResolvedDoc?: (nextDoc: any) => Promise<void> | void;
}

export default function ConflictModal({
  documentId,
  currentDoc,
  onApplyResolvedDoc,
}: ConflictModalProps) {
  const [cfg, setCfg] = useState(() => getSyncConfig());
  const [conflicts, setConflicts] = useState<ConflictRecord[]>([]);
  const [outbox, setOutbox] = useState<OutboxEntry[]>([]);
  const [mergeLatexMap, setMergeLatexMap] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [syncing, setSyncing] = useState(false);

  async function refresh() {
    const db = getV2Db();
    const [allC, allO] = await Promise.all([
      db.getAll<ConflictRecord>("conflicts"),
      db.getAll<OutboxEntry>("outbox"),
    ]);
    setConflicts(
      allC.filter((c) => c.status === "open" && (!documentId || c.documentId === documentId)),
    );
    setOutbox(allO.filter((o) => o.status !== "acknowledged"));
  }

  useEffect(() => {
    refresh().catch(() => {});
  }, [documentId]);

  async function resolve(
    c: ConflictRecord,
    choice: "keep_local" | "keep_remote" | "keep_both" | "manual_merge",
  ) {
    const db = getV2Db();
    let manualPayload: any;
    if (choice === "manual_merge") {
      const customTex = mergeLatexMap[c.id];
      if (!customTex?.trim()) {
        setMsg("请先输入合并后的公式 LaTeX");
        return;
      }
      manualPayload = {
        customData: {
          ...(c.localVersion?.customData || {}),
          excalimath_latex: customTex.trim(),
          mathObjectV2: {
            ...(c.localVersion?.customData?.mathObjectV2 || {
              id: c.elementId || "merged",
              schemaVersion: 2,
              type: "math-formula",
              renderMode: "display",
              renderEngine: "mathjax",
              createdAt: Date.now(),
            }),
            latex: customTex.trim(),
            revision: (c.localVersion?.customData?.mathObjectV2?.revision || 1) + 1,
            updatedAt: Date.now(),
          },
        },
      };
    }

    const nextDoc = applyConflictResolution(currentDoc, c, choice, manualPayload);
    await onApplyResolvedDoc?.(nextDoc);
    await db.put("conflicts", {
      ...c,
      status: "resolved",
      resolution: choice,
      resolvedAt: Date.now(),
    });
    setMsg(`已解决冲突 (${choice})`);
    await refresh();
  }

  return (
    <div className="mb-v2-hub-section">
      <div className="mb-v2-card">
        <div className="mb-v2-card-head">
          <strong>多设备 Sync Server 配置与队列</strong>
          <span>待同步: {outbox.length} 项</span>
        </div>
        <div className="mb-v2-inline-form">
          <label>
            <input
              type="checkbox"
              checked={cfg.enabled}
              onChange={(e) => {
                const next = setSyncConfig({ enabled: e.target.checked });
                setCfg(next);
              }}
            />
            启用远端同步
          </label>
          <input
            type="text"
            aria-label="Sync Server 地址"
            placeholder="/api/sync 或 https://sync.example.com/api/sync"
            value={cfg.endpointUrl}
            onChange={(e) => {
              const next = setSyncConfig({ endpointUrl: e.target.value });
              setCfg(next);
            }}
          />
          <button
            type="button"
            className="primary"
            disabled={syncing}
            onClick={async () => {
              setSyncing(true);
              try {
                const report = await runSyncCycle(getV2Db(), { force: true });
                setMsg(
                  `同步完成：推送 ${report.pushed} 条，拉取 ${report.pulledOps} 条，冲突 ${report.conflicts} 项 (seq=${report.serverSeq})`,
                );
                await refresh();
              } catch (e: any) {
                setMsg(e?.message || "同步请求失败，已保留本地 Outbox 等待重试");
              } finally {
                setSyncing(false);
              }
            }}
          >
            {syncing ? "同步中…" : "立即同步"}
          </button>
        </div>
      </div>

      {msg && <div className="mb-v2-notice">{msg}</div>}

      <div className="mb-v2-list">
        {!conflicts.length ? (
          <p className="mb-v2-muted">当前无待解决冲突。</p>
        ) : (
          conflicts.map((c) => {
            const localTex =
              c.localVersion?.customData?.mathObjectV2?.latex ||
              c.localVersion?.customData?.excalimath_latex;
            const remoteTex =
              c.remoteVersion?.customData?.mathObjectV2?.latex ||
              c.remoteVersion?.customData?.excalimath_latex;
            return (
              <div key={c.id} className="mb-v2-card">
                <div className="mb-v2-card-head">
                  <strong>场景 {c.scenario} 冲突</strong>
                  <span>{new Date(c.createdAt).toLocaleTimeString("zh-CN")}</span>
                </div>
                <p>{c.description}</p>
                {(localTex || remoteTex) && (
                  <div className="mb-v2-conflict-diff">
                    <div>本地: <code>{localTex || "(已删除/无)"}</code></div>
                    <div>远端: <code>{remoteTex || "(已删除/无)"}</code></div>
                    <input
                      type="text"
                      placeholder="手动合并后的 LaTeX…"
                      value={mergeLatexMap[c.id] ?? (localTex || "")}
                      onChange={(e) =>
                        setMergeLatexMap((m) => ({ ...m, [c.id]: e.target.value }))
                      }
                    />
                  </div>
                )}
                <div className="mb-v2-card-actions">
                  <button type="button" onClick={() => resolve(c, "keep_local")}>
                    保留本地
                  </button>
                  <button type="button" onClick={() => resolve(c, "keep_remote")}>
                    采用远端
                  </button>
                  <button type="button" onClick={() => resolve(c, "keep_both")}>
                    两者都保留
                  </button>
                  {c.scenario === "D" && (
                    <button
                      type="button"
                      className="primary"
                      onClick={() => resolve(c, "manual_merge")}
                    >
                      手动合并公式
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
