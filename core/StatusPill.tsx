import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  AlertTriangle,
  RefreshCw,
  HardDrive,
} from "lucide-react";
import {
  SaveSyncStatusSnapshot,
  getStatusSnapshot,
  subscribeStatus,
} from "./status";
import "./status.css";

export interface StatusPillProps {
  compact?: boolean;
  prefix?: string;
  onClick?: () => void;
}

export default function StatusPill({
  compact = false,
  prefix = "",
  onClick,
}: StatusPillProps) {
  const [status, setStatus] = useState<SaveSyncStatusSnapshot>(() =>
    getStatusSnapshot(),
  );

  useEffect(() => {
    return subscribeStatus(setStatus);
  }, []);

  const icon = (() => {
    switch (status.state) {
      case "saving":
      case "syncing":
        return <RefreshCw size={13} className="mb-v2-spin" aria-hidden="true" />;
      case "offline":
        return <CloudOff size={13} aria-hidden="true" />;
      case "synced":
        return <Cloud size={13} aria-hidden="true" />;
      case "conflict":
      case "error":
        return <AlertTriangle size={13} aria-hidden="true" />;
      case "pending_sync":
        return <HardDrive size={13} aria-hidden="true" />;
      default:
        return <CheckCircle2 size={13} aria-hidden="true" />;
    }
  })();

  const title = [
    status.label,
    status.detail,
    status.pendingCount > 0 ? `待同步 ${status.pendingCount} 项` : "",
    status.conflictCount > 0 ? `冲突 ${status.conflictCount} 项` : "",
    status.offlineReady ? "支持离线使用" : "",
    "点击管理检查点、离线备份与多端同步",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <button
      type="button"
      className={`mb-v2-status${compact ? " compact" : ""}`}
      data-state={status.state}
      title={title}
      aria-label={`保存与同步状态：${status.label}`}
      onClick={onClick}
    >
      {icon}
      <span className="mb-v2-status-label">
        {prefix ? `${prefix} ` : ""}
        {status.label}
      </span>
      {status.conflictCount > 0 && (
        <span className="mb-v2-badge conflict">{status.conflictCount}</span>
      )}
      {status.conflictCount === 0 && status.pendingCount > 0 && (
        <span className="mb-v2-badge">{status.pendingCount}</span>
      )}
    </button>
  );
}
