// Applied explicitly by the database migration tool. Delivery starts paused.
export const NOTIFICATION_DDL = [
  `CREATE INDEX IF NOT EXISTS idx_jobs_notification_published ON job_posts (publication_status,published_at,job_id)`,
  `CREATE INDEX IF NOT EXISTS idx_updates_notification_published ON job_updates (published_at,update_id)`,
  `CREATE TABLE IF NOT EXISTS notification_settings (
    id TEXT PRIMARY KEY, paused BOOLEAN NOT NULL DEFAULT TRUE,
    activated_at TIMESTAMPTZ, digest_hour INTEGER NOT NULL DEFAULT 7,
    digest_minute INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 5,
    enabled_categories_json TEXT NOT NULL DEFAULT '[]',
    quota_config_json TEXT NOT NULL DEFAULT '{}',
    jobs_cursor_at TEXT NOT NULL DEFAULT '', jobs_cursor_id TEXT NOT NULL DEFAULT '',
    updates_cursor_at TEXT NOT NULL DEFAULT '', updates_cursor_id TEXT NOT NULL DEFAULT '',
    keys_cursor_at TEXT NOT NULL DEFAULT '', keys_cursor_id TEXT NOT NULL DEFAULT '',
    digest_boundary TIMESTAMPTZ, digest_cursor TEXT NOT NULL DEFAULT '', digest_complete BOOLEAN NOT NULL DEFAULT FALSE,
    mailrelay_cycle_day INTEGER NOT NULL DEFAULT 1, mailrelay_review_mode BOOLEAN NOT NULL DEFAULT TRUE,
    last_tick_at TIMESTAMPTZ, last_error TEXT NOT NULL DEFAULT '', phase_errors_json TEXT NOT NULL DEFAULT '{}',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE notification_settings ADD COLUMN IF NOT EXISTS phase_errors_json TEXT NOT NULL DEFAULT '{}'`,
  `INSERT INTO notification_settings (id) VALUES ('main') ON CONFLICT (id) DO NOTHING`,
  `CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    push_enabled BOOLEAN NOT NULL DEFAULT FALSE, email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    all_notifications BOOLEAN NOT NULL DEFAULT FALSE, categories_json TEXT NOT NULL DEFAULT '[]',
    departments_json TEXT NOT NULL DEFAULT '[]', scopes_json TEXT NOT NULL DEFAULT '[]',
    consent_at TIMESTAMPTZ, push_consent_at TIMESTAMPTZ, email_consent_at TIMESTAMPTZ, digest_checked_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS push_devices (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    token_ciphertext TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_push_user ON push_devices (user_id, active)`,
  `CREATE TABLE IF NOT EXISTS notification_events (
    event_id TEXT PRIMARY KEY, category TEXT NOT NULL, job_id TEXT NOT NULL DEFAULT '', exam_instance_id TEXT NOT NULL DEFAULT '',
    notification_id TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL, organisation TEXT NOT NULL DEFAULT '', path TEXT NOT NULL,
    relevant_date TEXT NOT NULL DEFAULT '', vacancies INTEGER NOT NULL DEFAULT 0,
    published_at TIMESTAMPTZ NOT NULL, fanout_cursor TEXT NOT NULL DEFAULT '',
    fanout_done BOOLEAN NOT NULL DEFAULT FALSE
  )`,
  `ALTER TABLE notification_events ADD COLUMN IF NOT EXISTS notification_id TEXT NOT NULL DEFAULT ''`,
  `CREATE INDEX IF NOT EXISTS idx_notification_events_time ON notification_events (published_at, event_id)`,
  `CREATE INDEX IF NOT EXISTS idx_notification_events_pending ON notification_events (fanout_done, published_at)`,
  `CREATE TABLE IF NOT EXISTS notification_jobs (
    delivery_id TEXT PRIMARY KEY, dedupe_key TEXT UNIQUE NOT NULL,
    user_id TEXT REFERENCES users(user_id) ON DELETE CASCADE, token_hash TEXT,
    kind TEXT NOT NULL, payload_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'PENDING',
    attempts INTEGER NOT NULL DEFAULT 0, next_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    lease_until TIMESTAMPTZ, lease_owner TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at TIMESTAMPTZ, clicked_at TIMESTAMPTZ, error_code TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notification_jobs_due ON notification_jobs (status, next_at, kind)`,
  `CREATE TABLE IF NOT EXISTS notification_attempts (
    attempt_id TEXT PRIMARY KEY, delivery_id TEXT NOT NULL REFERENCES notification_jobs(delivery_id) ON DELETE CASCADE,
    status TEXT NOT NULL, error_code TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS notification_digests (
    digest_id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    window_start TIMESTAMPTZ NOT NULL, window_end TIMESTAMPTZ NOT NULL,
    event_ids_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'REVIEW',
    provider_reference TEXT NOT NULL DEFAULT '', exported_at TIMESTAMPTZ, confirmed_at TIMESTAMPTZ, export_credits INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (user_id, window_end)
  )`,
  `ALTER TABLE notification_digests ADD COLUMN IF NOT EXISTS export_credits INTEGER NOT NULL DEFAULT 0`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_digest_one_review ON notification_digests (user_id) WHERE status = 'REVIEW'`,
  `CREATE TABLE IF NOT EXISTS notification_usage (
    provider TEXT NOT NULL, period_key TEXT NOT NULL, amount BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (provider, period_key)
  )`,
  `CREATE TABLE IF NOT EXISTS mailrelay_recipients (
    month_key TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE, PRIMARY KEY (month_key,user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS stored_files (
    file_id TEXT PRIMARY KEY, object_key TEXT UNIQUE NOT NULL, sha256 TEXT NOT NULL,
    content_type TEXT NOT NULL, size_bytes BIGINT NOT NULL, visibility TEXT NOT NULL,
    owner_id TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'RESERVED', cleanup_until TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`
];
