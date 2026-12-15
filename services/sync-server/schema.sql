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
