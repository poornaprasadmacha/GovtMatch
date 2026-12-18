export const EXAM_ANALYZER_DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS exams (
    exam_id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, exam_name TEXT NOT NULL,
    organisation_name TEXT NOT NULL DEFAULT '', recruitment_year INTEGER NOT NULL DEFAULT 0,
    official_page_url TEXT NOT NULL DEFAULT '', stage TEXT NOT NULL DEFAULT '', normalisation_method_json JSONB NOT NULL DEFAULT '{}',
    description TEXT NOT NULL DEFAULT '', seo_title TEXT NOT NULL DEFAULT '', meta_description TEXT NOT NULL DEFAULT '',
    parser_key TEXT NOT NULL DEFAULT '', allowed_hostnames_json JSONB NOT NULL DEFAULT '[]',
    allowed_url_prefixes_json JSONB NOT NULL DEFAULT '[]', ranking_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    minimum_sample_size INTEGER NOT NULL DEFAULT 10, publication_status TEXT NOT NULL DEFAULT 'DRAFT',
    created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE exams ADD COLUMN IF NOT EXISTS normalisation_method_json JSONB NOT NULL DEFAULT '{}'`,
  `CREATE TABLE IF NOT EXISTS exam_instances (
    exam_instance_id TEXT PRIMARY KEY, exam_id TEXT NOT NULL REFERENCES exams(exam_id) ON DELETE CASCADE,
    recruitment_year INTEGER NOT NULL, stage TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'DRAFT',
    expected_question_count INTEGER, maximum_marks NUMERIC(18,10), created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (exam_id, recruitment_year, stage)
  )`,
  `ALTER TABLE exam_instances ADD COLUMN IF NOT EXISTS maximum_marks NUMERIC(18,10)`,
  `ALTER TABLE exam_instances ALTER COLUMN maximum_marks TYPE NUMERIC(18,10)`,
  `CREATE TABLE IF NOT EXISTS exam_shifts (
    shift_id TEXT PRIMARY KEY, exam_instance_id TEXT NOT NULL REFERENCES exam_instances(exam_instance_id) ON DELETE CASCADE,
    shift_name TEXT NOT NULL, exam_date DATE, start_time TEXT NOT NULL DEFAULT '', end_time TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ACTIVE', UNIQUE (exam_instance_id, shift_name, exam_date)
  )`,
  `CREATE TABLE IF NOT EXISTS exam_disciplines (
    discipline_id TEXT PRIMARY KEY, exam_instance_id TEXT NOT NULL REFERENCES exam_instances(exam_instance_id) ON DELETE CASCADE,
    discipline_name TEXT NOT NULL, branch_name TEXT NOT NULL DEFAULT '', paper_name TEXT NOT NULL DEFAULT '',
    expected_question_count INTEGER, status TEXT NOT NULL DEFAULT 'ACTIVE', UNIQUE (exam_instance_id, discipline_name, branch_name, paper_name)
  )`,
  `CREATE TABLE IF NOT EXISTS exam_sections (
    section_id TEXT PRIMARY KEY, exam_instance_id TEXT NOT NULL REFERENCES exam_instances(exam_instance_id) ON DELETE CASCADE,
    discipline_id TEXT REFERENCES exam_disciplines(discipline_id) ON DELETE CASCADE,
    section_name TEXT NOT NULL, section_order INTEGER NOT NULL DEFAULT 0, question_count INTEGER,
    UNIQUE (exam_instance_id, discipline_id, section_name)
  )`,
  `CREATE TABLE IF NOT EXISTS exam_marking_schemes (
    marking_scheme_id TEXT PRIMARY KEY, exam_instance_id TEXT NOT NULL REFERENCES exam_instances(exam_instance_id) ON DELETE CASCADE,
    discipline_id TEXT REFERENCES exam_disciplines(discipline_id) ON DELETE CASCADE,
    version_label TEXT NOT NULL, scheme_json JSONB NOT NULL, status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (exam_instance_id, discipline_id, version_label)
  )`,
  `CREATE TABLE IF NOT EXISTS exam_answer_key_versions (
    answer_key_version_id TEXT PRIMARY KEY, exam_instance_id TEXT NOT NULL REFERENCES exam_instances(exam_instance_id) ON DELETE CASCADE,
    discipline_id TEXT REFERENCES exam_disciplines(discipline_id) ON DELETE CASCADE,
    version_label TEXT NOT NULL, answers_json JSONB NOT NULL, source_url TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'PROVISIONAL', release_date DATE, published_at TIMESTAMPTZ,
    created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (exam_instance_id, discipline_id, version_label)
  )`,
  `ALTER TABLE exam_answer_key_versions ADD COLUMN IF NOT EXISTS release_date DATE`,
  `CREATE TABLE IF NOT EXISTS exam_parser_configs (
    parser_config_id TEXT PRIMARY KEY, exam_id TEXT NOT NULL REFERENCES exams(exam_id) ON DELETE CASCADE,
    parser_key TEXT NOT NULL, parser_version TEXT NOT NULL DEFAULT '1', enabled BOOLEAN NOT NULL DEFAULT FALSE,
    allowed_hostnames_json JSONB NOT NULL DEFAULT '[]', allowed_url_prefixes_json JSONB NOT NULL DEFAULT '[]',
    usage_review_status TEXT NOT NULL DEFAULT 'PENDING', updated_by TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (exam_id, parser_key, parser_version)
  )`,
  `CREATE TABLE IF NOT EXISTS exam_submissions (
    submission_id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(user_id) ON DELETE SET NULL,
    access_token_hash TEXT NOT NULL DEFAULT '', exam_id TEXT NOT NULL REFERENCES exams(exam_id) ON DELETE RESTRICT,
    exam_instance_id TEXT NOT NULL REFERENCES exam_instances(exam_instance_id) ON DELETE RESTRICT,
    shift_id TEXT REFERENCES exam_shifts(shift_id) ON DELETE SET NULL,
    discipline_id TEXT REFERENCES exam_disciplines(discipline_id) ON DELETE SET NULL,
    answer_key_version_id TEXT REFERENCES exam_answer_key_versions(answer_key_version_id) ON DELETE RESTRICT,
    marking_scheme_id TEXT NOT NULL REFERENCES exam_marking_schemes(marking_scheme_id) ON DELETE RESTRICT,
    candidate_fingerprint TEXT, total_questions INTEGER NOT NULL DEFAULT 0, correct_count INTEGER NOT NULL DEFAULT 0,
    incorrect_count INTEGER NOT NULL DEFAULT 0, unattempted_count INTEGER NOT NULL DEFAULT 0,
    unresolved_count INTEGER NOT NULL DEFAULT 0, attempted_count INTEGER NOT NULL DEFAULT 0,
    positive_marks NUMERIC(18,10), negative_marks NUMERIC(18,10), bonus_marks NUMERIC(18,10),
    raw_score NUMERIC(18,10), maximum_score NUMERIC(18,10), accuracy NUMERIC(7,3),
    optional_category TEXT NOT NULL DEFAULT '', horizontal_category TEXT NOT NULL DEFAULT '',
    verification_status TEXT NOT NULL DEFAULT 'NEEDS_VERIFICATION', ranking_consent BOOLEAN NOT NULL DEFAULT FALSE,
    save_consent BOOLEAN NOT NULL DEFAULT FALSE, analysis_json JSONB NOT NULL DEFAULT '{}',
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE exam_submissions ALTER COLUMN positive_marks TYPE NUMERIC(18,10), ALTER COLUMN negative_marks TYPE NUMERIC(18,10), ALTER COLUMN bonus_marks TYPE NUMERIC(18,10), ALTER COLUMN raw_score TYPE NUMERIC(18,10), ALTER COLUMN maximum_score TYPE NUMERIC(18,10)`,
  `DROP INDEX IF EXISTS uq_exam_candidate_submission`,
  `CREATE UNIQUE INDEX uq_exam_candidate_submission ON exam_submissions
    (exam_instance_id, COALESCE(discipline_id, ''), answer_key_version_id, candidate_fingerprint)
    WHERE candidate_fingerprint IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_exam_rank_pool ON exam_submissions
    (exam_instance_id, discipline_id, shift_id, answer_key_version_id, marking_scheme_id, raw_score DESC)
    WHERE ranking_consent = TRUE AND verification_status = 'VERIFIED'`,
  `CREATE INDEX IF NOT EXISTS idx_exam_submission_owner ON exam_submissions (user_id, submitted_at DESC)`,
  `CREATE TABLE IF NOT EXISTS exam_section_scores (
    section_score_id TEXT PRIMARY KEY, submission_id TEXT NOT NULL REFERENCES exam_submissions(submission_id) ON DELETE CASCADE,
    section_name TEXT NOT NULL, total_questions INTEGER NOT NULL, correct_count INTEGER NOT NULL,
    incorrect_count INTEGER NOT NULL, unattempted_count INTEGER NOT NULL, unresolved_count INTEGER NOT NULL,
    attempted_count INTEGER NOT NULL, accuracy NUMERIC(7,3) NOT NULL DEFAULT 0,
    positive_marks NUMERIC(18,10) NOT NULL DEFAULT 0, negative_marks NUMERIC(18,10) NOT NULL DEFAULT 0,
    bonus_marks NUMERIC(18,10) NOT NULL DEFAULT 0, raw_score NUMERIC(18,10) NOT NULL DEFAULT 0,
    maximum_score NUMERIC(18,10) NOT NULL DEFAULT 0, analysis_json JSONB NOT NULL DEFAULT '{}',
    UNIQUE (submission_id, section_name)
  )`,
  `ALTER TABLE exam_section_scores ALTER COLUMN positive_marks TYPE NUMERIC(18,10), ALTER COLUMN negative_marks TYPE NUMERIC(18,10), ALTER COLUMN bonus_marks TYPE NUMERIC(18,10), ALTER COLUMN raw_score TYPE NUMERIC(18,10), ALTER COLUMN maximum_score TYPE NUMERIC(18,10)`,
  `CREATE TABLE IF NOT EXISTS exam_rank_snapshots (
    snapshot_id TEXT PRIMARY KEY, submission_id TEXT NOT NULL REFERENCES exam_submissions(submission_id) ON DELETE CASCADE,
    overall_rank INTEGER, shift_rank INTEGER, category_rank INTEGER, participant_count INTEGER NOT NULL DEFAULT 0,
    percentile NUMERIC(7,3), captured_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_exam_rank_snapshot_history ON exam_rank_snapshots (submission_id, captured_at DESC)`,
  `CREATE TABLE IF NOT EXISTS exam_aggregates (
    aggregate_id TEXT PRIMARY KEY, pool_key TEXT UNIQUE NOT NULL, exam_instance_id TEXT NOT NULL,
    discipline_id TEXT NOT NULL DEFAULT '', shift_id TEXT NOT NULL DEFAULT '', answer_key_version_id TEXT NOT NULL,
    marking_scheme_id TEXT NOT NULL, participant_count INTEGER NOT NULL DEFAULT 0,
    aggregates_json JSONB NOT NULL DEFAULT '{}', refreshed_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS exam_analysis_events (
    event_id TEXT PRIMARY KEY, submission_id TEXT REFERENCES exam_submissions(submission_id) ON DELETE SET NULL,
    event_type TEXT NOT NULL, request_fingerprint TEXT NOT NULL DEFAULT '', metadata_json JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_exam_analysis_event_type ON exam_analysis_events (event_type, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS exam_update_subscriptions (
    subscription_id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    exam_instance_id TEXT NOT NULL REFERENCES exam_instances(exam_instance_id) ON DELETE CASCADE,
    active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, exam_instance_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_exam_update_subscriptions_active ON exam_update_subscriptions (exam_instance_id, user_id) WHERE active=TRUE`,
];
