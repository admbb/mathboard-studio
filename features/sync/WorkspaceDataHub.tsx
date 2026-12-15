import React, { useState } from "react";
import HistoryModal from "../history/HistoryModal";
import OfflineModal from "../storage/OfflineModal";
import ConflictModal from "./ConflictModal";
import "./data-hub.css";

export interface WorkspaceDataHubProps {
  initialTab?: "history" | "offline" | "sync";
  documentId: string;
  activePageId?: string;
  doc: any;
  hasUnsavedEdits?: boolean;
  readLegacySource?: (id: string) => Promise<ArrayBuffer | Uint8Array | undefined>;
  writeLegacySource?: (id: string, buf: ArrayBuffer) => Promise<void>;
  onRestoreSnapshot: (snapshot: any, scope: string) => Promise<void> | void;
  onSaveAsNewNotebook?: (newNotebook: any, snapshot: any) => Promise<void> | void;
  onRestoreTrashItem?: (item: any) => Promise<void> | void;
  onImportMathPack?: (restoredDoc: any, report: any) => Promise<void> | void;
  onApplyResolvedDoc?: (nextDoc: any) => Promise<void> | void;
  onClose: () => void;
}

export default function WorkspaceDataHub({
  initialTab = "history",
  documentId,
  activePageId,
  doc,
  hasUnsavedEdits = false,
  readLegacySource,
  writeLegacySource,
  onRestoreSnapshot,
  onSaveAsNewNotebook,
  onRestoreTrashItem,
  onImportMathPack,
  onApplyResolvedDoc,
  onClose,
}: WorkspaceDataHubProps) {
  const [tab, setTab] = useState<"history" | "offline" | "sync">(initialTab);

  return (
    <div
      className="veil mb-v2-hub-veil"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}
    >
      <section
        className="mb-v2-hub-modal"
        role="dialog"
        aria-label="版本历史与离线同步中心"
        aria-modal="true"
      >
        <div className="mb-v2-hub-header">
          <h2>数据安全、版本恢复与同步</h2>
          <button type="button" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="mb-v2-hub-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "history"}
            aria-pressed={tab === "history"}
            onClick={() => setTab("history")}
          >
            版本历史与回收站
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "offline"}
            aria-pressed={tab === "offline"}
            onClick={() => setTab("offline")}
          >
            离线存储与 .mathpack 备份
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "sync"}
            aria-pressed={tab === "sync"}
            onClick={() => setTab("sync")}
          >
            多设备同步与冲突
          </button>
        </div>

        <div className="mb-v2-hub-body">
          {tab === "history" && (
            <HistoryModal
              documentId={documentId}
              activePageId={activePageId}
              currentSnapshot={doc}
              onRestoreSnapshot={onRestoreSnapshot}
              onSaveAsNewNotebook={onSaveAsNewNotebook}
              onRestoreTrashItem={onRestoreTrashItem}
            />
          )}
          {tab === "offline" && (
            <OfflineModal
              doc={doc}
              hasUnsavedEdits={hasUnsavedEdits}
              readLegacySource={readLegacySource}
              writeLegacySource={writeLegacySource}
              onImportMathPack={onImportMathPack}
            />
          )}
          {tab === "sync" && (
            <ConflictModal
              documentId={documentId}
              currentDoc={doc}
              onApplyResolvedDoc={onApplyResolvedDoc}
            />
          )}
        </div>
      </section>
    </div>
  );
}
