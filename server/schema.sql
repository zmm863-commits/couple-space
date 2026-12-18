-- 双人小窝 · 正式版数据库结构（Phase 1）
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

-- Phase 3（开发周期 004）：时间胶囊 / 每日一问 / 活动卡 / 爱情树 / Web Push
ALTER TABLE photos ADD COLUMN IF NOT EXISTS favorite BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS media_type TEXT NOT NULL DEFAULT 'image';

CREATE TABLE IF NOT EXISTS time_capsules (
  id BIGSERIAL PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  photo_url TEXT,
  unlock_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS daily_answers (
  id BIGSERIAL PRIMARY KEY,
  question_date TEXT NOT NULL,
  question_index INTEGER NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answer TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (question_date, user_id)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS activity_draws (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_id TEXT NOT NULL,
  pile TEXT NOT NULL,
  title TEXT NOT NULL,
  favorite BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS love_tree (
  id INTEGER PRIMARY KEY,
  growth INTEGER NOT NULL DEFAULT 0,
  water_count INTEGER NOT NULL DEFAULT 0,
  last_watered_by TEXT,
  last_watered_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS love_tree_waterings (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  watered_on TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (watered_on, user_id)
);

INSERT INTO love_tree(id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 周期 011：哄哄急救站（台阶卡）
CREATE TABLE IF NOT EXISTS soothe_cards (
  id BIGSERIAL PRIMARY KEY,
  from_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scene TEXT NOT NULL DEFAULT '',
  tone TEXT NOT NULL DEFAULT 'gentle',
  apology TEXT NOT NULL,
  gift_emoji TEXT NOT NULL DEFAULT '🧋',
  gift TEXT NOT NULL DEFAULT '',
  gift_claimed BOOLEAN NOT NULL DEFAULT false,
  reaction TEXT,
  reply TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reacted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS soothe_cards_created_idx ON soothe_cards (created_at DESC);

-- 周期 014：甜窝同款 2.0（滤镜/自由贴纸/互动）
CREATE TABLE IF NOT EXISTS photo_likes (
  photo_id BIGINT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (photo_id, user_id)
);

CREATE TABLE IF NOT EXISTS photo_comments (
  id BIGSERIAL PRIMARY KEY,
  photo_id BIGINT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS photo_comments_photo_idx ON photo_comments (photo_id, id);

CREATE TABLE IF NOT EXISTS studio_uses (
  id BIGSERIAL PRIMARY KEY,
  template_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
