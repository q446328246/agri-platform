-- 092：事件持久死信与人工重放
-- 消费者重试耗尽后先落死信再提交位点；管理端登记重放请求，由原消费者组本地执行。

CREATE TABLE IF NOT EXISTS event_dead_letters (
  id TEXT PRIMARY KEY,
  consumer_group TEXT NOT NULL,
  event_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  event_version INTEGER NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  producer TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  trace_id TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  error_message TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'REPLAY_REQUESTED', 'REPLAYED')),
  replay_count INTEGER NOT NULL DEFAULT 0 CHECK (replay_count >= 0),
  replay_owner TEXT,
  replay_until TIMESTAMPTZ,
  replay_requested_at TIMESTAMPTZ,
  replay_requested_by TEXT,
  replayed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (consumer_group, event_id)
);

CREATE INDEX IF NOT EXISTS idx_event_dead_letters_group_status_created
  ON event_dead_letters (consumer_group, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_event_dead_letters_tenant_created
  ON event_dead_letters (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_event_dead_letters_topic_created
  ON event_dead_letters (topic, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_event_dead_letters_replay
  ON event_dead_letters (consumer_group, status, replay_until)
  WHERE status = 'REPLAY_REQUESTED';
