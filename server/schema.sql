-- 双人窝 · 正式版数据库结构（Phase 1）
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS messages (
  id BIGSERIAL PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL DEFAULT 'text',
  text TEXT,
  attachment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS room_state (
  id INTEGER PRIMARY KEY,
  media_id TEXT,
  media_type TEXT,
  media_title TEXT,
  media_artist TEXT,
  media_duration_ms BIGINT,
  playing BOOLEAN NOT NULL DEFAULT false,
  position_ms BIGINT NOT NULL DEFAULT 0,
  playback_rate REAL NOT NULL DEFAULT 1,
  anchor_server_time_ms BIGINT NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 0,
  host_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS danmaku (
  id BIGSERIAL PRIMARY KEY,
  media_id TEXT NOT NULL,
  author_id TEXT NOT NULL REFERENCES users(id),
  author_name TEXT NOT NULL,
  text TEXT NOT NULL,
  position_ms BIGINT NOT NULL,
  color TEXT NOT NULL DEFAULT '#ffffff',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_danmaku_media ON danmaku(media_id, position_ms);

CREATE TABLE IF NOT EXISTS download_tasks (
  id BIGSERIAL PRIMARY KEY,
  hash TEXT UNIQUE,
  name TEXT,
  source TEXT,
  source_type TEXT NOT NULL DEFAULT 'magnet',
  media_type TEXT NOT NULL DEFAULT 'movie',
  status TEXT NOT NULL DEFAULT 'queued',
  progress REAL NOT NULL DEFAULT 0,
  size BIGINT,
  save_path TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rss_rules (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  feed_url TEXT NOT NULL,
  keywords TEXT NOT NULL DEFAULT '',
  exclude TEXT NOT NULL DEFAULT '',
  media_type TEXT NOT NULL DEFAULT 'movie',
  enabled BOOLEAN NOT NULL DEFAULT true,
  last_checked TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rss_seen (
  rule_id BIGINT NOT NULL REFERENCES rss_rules(id) ON DELETE CASCADE,
  guid TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (rule_id, guid)
);

CREATE TABLE IF NOT EXISTS game_state (
  id INTEGER PRIMARY KEY,
  game TEXT,
  state JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Phase 2（开发周期 003）：拍照分享与回忆
CREATE TABLE IF NOT EXISTS photos (
  id BIGSERIAL PRIMARY KEY,
  url TEXT NOT NULL,
  caption TEXT,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS couple_dates (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  date_text TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'custom',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wishes (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  done BOOLEAN NOT NULL DEFAULT false,
  done_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  done_at TIMESTAMPTZ,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS diaries (
  id BIGSERIAL PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mood TEXT NOT NULL DEFAULT '😊',
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
