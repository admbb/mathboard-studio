# 数据库与备份结构

## 浏览器 IndexedDB

`core/db.ts` 中数据库名为 `mathboard-v2`，版本为 1。下表列出全部 14 个 object store；索引名与 keyPath 相同，除标注 unique 外均不唯一，未列出表示没有索引。

| Store | keyPath | 索引 | 主要内容 |
|---|---|---|---|
| notebooks | id | updatedAt | 笔记本元数据及页面引用 |
| pages | id | documentId、updatedAt | 页面、画布内容和所属文档 |
| assets | assetId | uploadState | SHA-256 资源元数据和可选内容 |
| formulas | id | documentId、pageId | 页面中的公式索引 |
| operations | operationId | documentId、createdAt | 本地画布操作 |
| revisions | id | documentId、createdAt | 历史修订及快照 |
| outbox | id | operationId（unique）、status、documentId | 待同步操作 |
| syncState | key | — | 同步游标与状态 |
| conflicts | id | documentId、status | 版本冲突及处理状态 |
| devices | deviceId | — | 设备记录 |
| agentTasks | taskId | status、updatedAt | Agent 任务 |
| settings | key | — | 设置 |
| migrations | id | — | 迁移进度与备份引用 |
| trash | id | documentId、deletedAt | 删除项 |

`getV2Db()` 在没有 IndexedDB 全局对象时使用内存适配器；内存模式不具持久性。`core/assets.ts` 以 SHA-256 作为 assetId，对不少于 `512 * 1024` 字节的资源，在 `opfsAssets` 开启且 OPFS 可用时尝试保存至 `mathboard-assets/<assetId>`；元数据仍在 assets store。小资源、OPFS 未启用或写入失败时，字节存于 assets 记录的 `blob`。已有 assetId 增加引用计数；资产记录和 OPFS 文件都需在备份范围中。

## 旧版迁移与恢复

`core/migrate.ts` 从旧 `idb-keyval` 的 catalog、book、page 和 source 读取数据，不删除或修改旧键。先在 revisions 中写入 `trigger: pre-migration` 的备份，记录旧目录、书页和 source ID，再填充 V2 表；migrations 记录阶段和 fingerprint。fingerprint 相同时已完成迁移会跳过。

注意：迁移前快照保存的是 PDF 原件 **引用**，迁移时 assets 记录也只登记原件元数据，没有把读取的 PDF 字节写入该记录。因此不能把 V2 中的备份修订单独视为包含所有原件的完整离线备份；保留旧库和原件，并导出、验证独立备份后才考虑清理。跨中断与损坏场景仍应实测恢复，不应无条件承诺无损。

## `.mathpack` ZIP

`features/backup/zip.ts` 导出以下结构：

```text
manifest.json                # 格式、版本、文档 ID、计数
notebook.json                # 笔记元数据和 pageIds
checksums.json               # 其余已打包条目的 SHA-256
pages/<pageId>.json
formulas/index.json
assets/<assetId>.bin         # 找到资源字节时
assets/<assetId>.meta.json   # 有对应元数据时
revisions/<revisionId>.json  # 默认包含，可选择不包含
```

导出从 V2 资源读取字节，找不到时可使用调用者提供的旧资源读取器；找不到的资源不打包。导入要求 manifest、notebook、checksums，校验 checksums 中列出的文件；目标已有文档时先创建 `pre-import` 修订，缺失页面或背景资源会产生警告。应检查警告和恢复结果，单独测试备份完整性。

## PostgreSQL 结构（未接入当前运行服务）

下方为 `services/sync-server/schema.sql` 完整定义，包括全部表、列、主键、外键、检查和索引。`operations.operation_id` 唯一约束支持幂等，`server_seq BIGSERIAL` 是服务器序号主键；`sync_cursors` 以 `(device_id, document_id)` 为联合主键。当前 `server.cjs` 使用本地 JSON/JSONL 和 LocalFs，并不读写这些表；实际文件模式以 `appliedOpIds` 检测重复操作。

```sql
-- Excalidraw Math Workspace V2.0 — PostgreSQL Sync Server Schema
-- Compatible with PostgreSQL 14+ (UUID / JSONB / monotonic BIGSERIAL server_seq)

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'teacher',
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  device_id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  device_name TEXT NOT NULL,
  platform TEXT NOT NULL,
  last_seen_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS notebooks (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('a4', 'infinite')),
  subject TEXT,
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  active_page_id TEXT,
  page_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  server_revision BIGINT NOT NULL DEFAULT 1,
  deleted_at BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  page_order INTEGER NOT NULL,
  paper TEXT NOT NULL DEFAULT '空白',
  format TEXT,
  landscape BOOLEAN NOT NULL DEFAULT FALSE,
  rotation INTEGER NOT NULL DEFAULT 0,
  source_asset_id TEXT,
  pdf_page INTEGER,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  server_revision BIGINT NOT NULL DEFAULT 1,
  deleted_at BIGINT,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pages_doc ON pages(document_id);

CREATE TABLE IF NOT EXISTS revisions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  revision BIGINT NOT NULL,
  title TEXT NOT NULL,
  trigger_type TEXT NOT NULL,
  actor TEXT NOT NULL,
  summary TEXT NOT NULL,
  parent_revision_id TEXT,
  snapshot JSONB NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_revisions_doc_rev ON revisions(document_id, revision DESC);

CREATE TABLE IF NOT EXISTS operations (
  server_seq BIGSERIAL PRIMARY KEY,
  operation_id TEXT NOT NULL UNIQUE,
  task_id TEXT,
  document_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  page_id TEXT NOT NULL,
  device_id TEXT,
  base_revision BIGINT NOT NULL,
  resulting_revision BIGINT NOT NULL,
  action TEXT NOT NULL,
  payload JSONB NOT NULL,
  source TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  applied_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_operations_doc_seq ON operations(document_id, server_seq ASC);

CREATE TABLE IF NOT EXISTS assets (
  asset_id TEXT PRIMARY KEY, -- SHA-256 hex digest
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  storage_backend TEXT NOT NULL DEFAULT 's3',
  object_key TEXT NOT NULL,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  ref_count INTEGER NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS conflicts (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  page_id TEXT,
  element_id TEXT,
  scenario TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'resolved')),
  description TEXT NOT NULL,
  local_version JSONB NOT NULL,
  remote_version JSONB NOT NULL,
  base_version JSONB,
  resolution TEXT,
  created_at BIGINT NOT NULL,
  resolved_at BIGINT
);

CREATE INDEX IF NOT EXISTS idx_conflicts_doc_status ON conflicts(document_id, status);

CREATE TABLE IF NOT EXISTS sync_cursors (
  device_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  last_server_seq BIGINT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (device_id, document_id)
);

```
