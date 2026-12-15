import React, { useEffect, useState } from "react";
import { getV2Db } from "../../core/db";
import {
  createRevision,
  diffRevisions,
  listRevisions,
  listTrash,
  pruneExpiredTrash,
  purgeTrash,
  restoreFromTrash,
  restoreRevision,
  saveRevisionAsNewNotebook,
} from "../../core/history";
import { RevisionRecord, TrashRecord } from "../../core/schemas";

export interface HistoryModalProps {
  documentId: string;
  activePageId?: string;
  currentSnapshot: any;
  onRestoreSnapshot: (snapshot: any, scope: string) => Promise<void> | void;
  onSaveAsNewNotebook?: (newNotebook: any, snapshot: any) => Promise<void> | void;
  onRestoreTrashItem?: (item: TrashRecord) => Promise<void> | void;
}

export default function HistoryModal({
  documentId,
  activePageId,
  currentSnapshot,
  onRestoreSnapshot,
  onSaveAsNewNotebook,
  onRestoreTrashItem,
}: HistoryModalProps) {
  const [subTab, setSubTab] = useState<"revisions" | "trash">("revisions");
  const [revs, setRevs] = useState<RevisionRecord[]>([]);
  const [trash, setTrash] = useState<TrashRecord[]>([]);
  const [titleInput, setTitleInput] = useState("");
  const [retentionDays, setRetentionDays] = useState(30);
  const [msg, setMsg] = useState("");

  async function refresh() {
    const db = getV2Db();
    await pruneExpiredTrash(db);
    const [r, t] = await Promise.all([
      listRevisions(db, documentId),
      listTrash(db),
    ]);
    setRevs(r);
    setTrash(t);
  }

  useEffect(() => {
    refresh().catch(() => {});
  }, [documentId]);

  return (
    <div className="mb-v2-hub-section">
      <div className="mb-v2-subtabs">
        <button
          type="button"
          aria-pressed={subTab === "revisions"}
          onClick={() => setSubTab("revisions")}
        >
          历史版本 ({revs.length})
        </button>
        <button
          type="button"
          aria-pressed={subTab === "trash"}
          onClick={() => setSubTab("trash")}
        >
          回收站 ({trash.length})
        </button>
      </div>

      {subTab === "revisions" ? (
        <>
          <div className="mb-v2-inline-form">
            <input
              type="text"
              placeholder="输入版本备注（如：期中讲义定稿）"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
            />
            <button
              type="button"
              className="primary"
              onClick={async () => {
                const db = getV2Db();
                const created = await createRevision(db, {
                  documentId,
                  trigger: "manual",
                  title: titleInput || "教师手动保存版本",
                  summary: "主动保留版本快照",
                  snapshot: currentSnapshot,
                });
                setTitleInput("");
                setMsg(`已保存版本 #${created.revision}（${created.title}）`);
                await refresh();
              }}
            >
              保存命名版本
            </button>
          </div>
          {msg && <div className="mb-v2-notice">{msg}</div>}
          <div className="mb-v2-list">
            {!revs.length ? (
              <p className="mb-v2-muted">暂无持久历史快照，点击上方按钮可随时创建。</p>
            ) : (
              revs.map((rev, i) => {
                const prev = revs[i + 1];
                const diff = prev ? diffRevisions(prev, rev) : null;
                return (
                  <div key={rev.id} className="mb-v2-card">
                    <div className="mb-v2-card-head">
                      <strong>
                        #{rev.revision} · {rev.title}
                      </strong>
                      <span>
                        {new Date(rev.createdAt).toLocaleString("zh-CN", {
                          hour12: false,
                        })}
                      </span>
                    </div>
                    <div className="mb-v2-card-meta">
                      <span>类型: {rev.trigger}</span>
                      <span>操作者: {rev.actor}</span>
                      {diff && <span>差异: {diff.summaryText}</span>}
                    </div>
                    <div className="mb-v2-card-actions">
                      <button
                        type="button"
                        onClick={async () => {
                          const db = getV2Db();
                          const res = await restoreRevision(db, {
                            revisionId: rev.id,
                            currentSnapshot,
                            scope: "notebook",
                          });
                          await onRestoreSnapshot(res.restoredSnapshot, "notebook");
                          setMsg(
                            `已恢复整本笔记（原现场已备份至 #${res.backupRevision?.revision || ""}）`,
                          );
                          await refresh();
                        }}
                      >
                        恢复整本
                      </button>
                      {activePageId && Array.isArray(rev.snapshot?.pages) && (
                        <button
                          type="button"
                          onClick={async () => {
                            const db = getV2Db();
                            const res = await restoreRevision(db, {
                              revisionId: rev.id,
                              currentSnapshot,
                              scope: "page",
                              targetPageId: activePageId,
                            });
                            await onRestoreSnapshot(res.restoredSnapshot, "page");
                            setMsg("已恢复当前页（保留备份版本）");
                            await refresh();
                          }}
                        >
                          恢复本页
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          const db = getV2Db();
                          const copy = await saveRevisionAsNewNotebook(db, rev.id);
                          await onSaveAsNewNotebook?.(copy.notebook, copy.snapshot);
                          setMsg(`已另存为新笔记「${copy.notebook.title}」`);
                          await refresh();
                        }}
                      >
                        另存为新笔记
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      ) : (
        <>
          <div className="mb-v2-inline-form">
            <label>
              默认保留天数:
              <select
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value))}
              >
                <option value={7}>7 天</option>
                <option value={30}>30 天</option>
                <option value={90}>90 天</option>
              </select>
            </label>
          </div>
          <div className="mb-v2-list">
            {!trash.length ? (
              <p className="mb-v2-muted">回收站为空。</p>
            ) : (
              trash.map((item) => (
                <div key={item.id} className="mb-v2-card">
                  <div className="mb-v2-card-head">
                    <strong>
                      [{item.kind}] {item.title}
                    </strong>
                    <span>
                      删除于{" "}
                      {new Date(item.deletedAt).toLocaleString("zh-CN", {
                        hour12: false,
                      })}
                    </span>
                  </div>
                  <div className="mb-v2-card-actions">
                    <button
                      type="button"
                      className="primary"
                      onClick={async () => {
                        const db = getV2Db();
                        const restored = await restoreFromTrash(db, item.id);
                        await onRestoreTrashItem?.(restored);
                        setMsg(`已从回收站恢复「${item.title}」`);
                        await refresh();
                      }}
                    >
                      还原
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={async () => {
                        const db = getV2Db();
                        await purgeTrash(db, item.id);
                        setMsg(`已彻底清除「${item.title}」`);
                        await refresh();
                      }}
                    >
                      彻底删除
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}
