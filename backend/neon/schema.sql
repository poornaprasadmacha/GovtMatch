-- GovtMatch — Consolidated Neon PostgreSQL Schema (4.0.0)
-- Execute in the Neon SQL Editor or via scripts/neon-init.mjs. Single source of truth.

CREATE TABLE IF NOT EXISTS users (
    user_id TEXT PRIMARY KEY,
    clerk_user_id TEXT UNIQUE,
    google_subject TEXT,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'USER',
    account_status TEXT NOT NULL DEFAULT 'ACTIVE',
    onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_login_at TEXT NOT NULL,
    deleted_at TEXT NOT NULL DEFAULT ''
  );

CREATE INDEX IF NOT EXISTS idx_users_email ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS user_profiles (
    profile_id TEXT PRIMARY KEY,
    user_id TEXT UNIQUE NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    date_of_birth TEXT NOT NULL DEFAULT '',
    gender TEXT NOT NULL DEFAULT '',
    nationality TEXT NOT NULL DEFAULT 'Indian',
    domicile_state TEXT NOT NULL DEFAULT '',
    central_category TEXT NOT NULL DEFAULT '',
    state_category TEXT NOT NULL DEFAULT '',
    obc_ncl_status TEXT NOT NULL DEFAULT '',
    pwbd_status TEXT NOT NULL DEFAULT 'NO',
    disability_category TEXT NOT NULL DEFAULT '',
    ex_serviceman TEXT NOT NULL DEFAULT 'NO',
    government_employee TEXT NOT NULL DEFAULT 'NO',
    departmental_candidate TEXT NOT NULL DEFAULT 'NO',
    other_conditions_json TEXT NOT NULL DEFAULT '{}',
    profile_version INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS user_qualifications (
    qualification_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    qualification_type TEXT NOT NULL DEFAULT '',
    degree_name TEXT NOT NULL DEFAULT '',
    specialisation TEXT NOT NULL DEFAULT '',
    institution TEXT NOT NULL DEFAULT '',
    completion_status TEXT NOT NULL DEFAULT 'Completed',
    passing_year TEXT NOT NULL DEFAULT '',
    completion_date TEXT NOT NULL DEFAULT '',
    percentage TEXT NOT NULL DEFAULT '',
    cgpa TEXT NOT NULL DEFAULT '',
    cgpa_scale TEXT NOT NULL DEFAULT '',
    study_mode TEXT NOT NULL DEFAULT 'Full-time',
    recognition_status TEXT NOT NULL DEFAULT 'Recognised',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE INDEX IF NOT EXISTS idx_qual_user ON user_qualifications (user_id);

CREATE TABLE IF NOT EXISTS user_experience (
    experience_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    organisation TEXT NOT NULL DEFAULT '',
    designation TEXT NOT NULL DEFAULT '',
    employment_sector TEXT NOT NULL DEFAULT '',
    employment_type TEXT NOT NULL DEFAULT 'Regular',
    experience_domain TEXT NOT NULL DEFAULT '',
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    currently_working BOOLEAN NOT NULL DEFAULT FALSE,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE INDEX IF NOT EXISTS idx_exp_user ON user_experience (user_id);

CREATE TABLE IF NOT EXISTS user_certifications (
    certification_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    certification_type TEXT NOT NULL DEFAULT '',
    certification_name TEXT NOT NULL DEFAULT '',
    score TEXT NOT NULL DEFAULT '',
    paper TEXT NOT NULL DEFAULT '',
    examination_year TEXT NOT NULL DEFAULT '',
    issue_date TEXT NOT NULL DEFAULT '',
    expiry_date TEXT NOT NULL DEFAULT '',
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT ''
  );

CREATE INDEX IF NOT EXISTS idx_cert_user ON user_certifications (user_id);

CREATE TABLE IF NOT EXISTS user_preferences (
    user_id TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    preferred_states_json TEXT NOT NULL DEFAULT '[]',
    recruitment_categories_json TEXT NOT NULL DEFAULT '[]',
    selection_process_json TEXT NOT NULL DEFAULT '[]',
    employment_types_json TEXT NOT NULL DEFAULT '[]',
    salary_preference TEXT NOT NULL DEFAULT '',
    email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    email_frequency TEXT NOT NULL DEFAULT 'DAILY',
    deadline_alerts BOOLEAN NOT NULL DEFAULT FALSE,
    saved_job_alerts BOOLEAN NOT NULL DEFAULT FALSE,
    applied_job_alerts BOOLEAN NOT NULL DEFAULT FALSE,
    consent_version TEXT NOT NULL DEFAULT '1.0',
    consent_at TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS organisations (
    organisation_id TEXT PRIMARY KEY,
    organisation_name TEXT NOT NULL,
    abbreviation TEXT NOT NULL DEFAULT '',
    recruitment_category TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT 'All India',
    official_website TEXT NOT NULL DEFAULT '',
    recruitment_page_url TEXT NOT NULL DEFAULT '',
    organisation_status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS notifications (
    notification_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL DEFAULT '',
    advertisement_number TEXT NOT NULL DEFAULT '',
    notification_title TEXT NOT NULL,
    recruitment_year TEXT NOT NULL DEFAULT '',
    notification_pdf_url TEXT NOT NULL DEFAULT '',
    official_source_url TEXT NOT NULL DEFAULT '',
    application_url TEXT NOT NULL DEFAULT '',
    notification_date TEXT NOT NULL DEFAULT '',
    application_start_date TEXT NOT NULL DEFAULT '',
    application_end_date TEXT NOT NULL DEFAULT '',
    application_end_time TEXT NOT NULL DEFAULT '23:59',
    publication_status TEXT NOT NULL DEFAULT 'DRAFT',
    source_verified_at TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS job_posts (
    job_id TEXT PRIMARY KEY,
    notification_id TEXT NOT NULL DEFAULT '',
    organisation_id TEXT NOT NULL DEFAULT '',
    job_title TEXT NOT NULL,
    department TEXT NOT NULL DEFAULT '',
    recruitment_category TEXT NOT NULL DEFAULT '',
    recruitment_scope TEXT NOT NULL DEFAULT 'CENTRAL',
    employment_type TEXT NOT NULL DEFAULT 'Permanent',
    locations_json TEXT NOT NULL DEFAULT '["All India"]',
    total_vacancies INTEGER NOT NULL DEFAULT 0,
    category_vacancies_json TEXT NOT NULL DEFAULT '{}',
    minimum_age INTEGER,
    maximum_age INTEGER,
    age_cutoff_date TEXT NOT NULL DEFAULT '',
    qualification_summary TEXT NOT NULL DEFAULT '',
    experience_summary TEXT NOT NULL DEFAULT 'Fresher eligible',
    salary_min NUMERIC,
    salary_max NUMERIC,
    salary_type TEXT NOT NULL DEFAULT 'Pay Level',
    pay_level TEXT NOT NULL DEFAULT '',
    selection_process_json TEXT NOT NULL DEFAULT '[]',
    application_fee_json TEXT NOT NULL DEFAULT '{}',
    application_start_date TEXT NOT NULL DEFAULT '',
    application_end_date TEXT NOT NULL DEFAULT '',
    application_end_time TEXT NOT NULL DEFAULT '23:59',
    additional_conditions TEXT NOT NULL DEFAULT '',
    eligibility_rule_version INTEGER NOT NULL DEFAULT 1,
    publication_status TEXT NOT NULL DEFAULT 'DRAFT',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE INDEX IF NOT EXISTS idx_jobs_status ON job_posts (publication_status, application_end_date);

CREATE INDEX IF NOT EXISTS idx_jobs_notif ON job_posts (notification_id);

CREATE TABLE IF NOT EXISTS eligibility_rules (
    rule_id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL,
    rule_version INTEGER NOT NULL DEFAULT 1,
    rule_group_json TEXT NOT NULL DEFAULT '{}',
    source_page_reference TEXT NOT NULL DEFAULT '',
    mandatory BOOLEAN NOT NULL DEFAULT TRUE,
    verification_status TEXT NOT NULL DEFAULT 'VERIFIED',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE INDEX IF NOT EXISTS idx_rules_job ON eligibility_rules (job_id);

CREATE TABLE IF NOT EXISTS age_relaxations (
    relaxation_id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL,
    applicable_category TEXT NOT NULL DEFAULT '',
    applicable_conditions_json TEXT NOT NULL DEFAULT '{}',
    relaxation_years INTEGER NOT NULL DEFAULT 0,
    maximum_relaxed_age INTEGER,
    combination_rules_json TEXT NOT NULL DEFAULT '{}',
    source_reference TEXT NOT NULL DEFAULT ''
  );

CREATE INDEX IF NOT EXISTS idx_relax_job ON age_relaxations (job_id);

CREATE TABLE IF NOT EXISTS job_updates (
    update_id TEXT PRIMARY KEY,
    notification_id TEXT NOT NULL DEFAULT '',
    job_id TEXT NOT NULL DEFAULT '',
    update_type TEXT NOT NULL DEFAULT '',
    update_title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    official_url TEXT NOT NULL DEFAULT '',
    effective_date TEXT NOT NULL DEFAULT '',
    published_at TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT ''
  );

CREATE TABLE IF NOT EXISTS saved_jobs (
    saved_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    job_id TEXT NOT NULL,
    saved_at TEXT NOT NULL,
    UNIQUE(user_id, job_id)
  );

CREATE TABLE IF NOT EXISTS applications (
    application_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    job_id TEXT NOT NULL,
    application_status TEXT NOT NULL DEFAULT 'INTERESTED',
    applied_date TEXT NOT NULL DEFAULT '',
    application_reference TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE INDEX IF NOT EXISTS idx_apps_user ON applications (user_id);

CREATE TABLE IF NOT EXISTS plans (
    plan_id TEXT PRIMARY KEY,
    plan_name TEXT NOT NULL,
    price_paise INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    duration_value INTEGER NOT NULL DEFAULT 1,
    duration_unit TEXT NOT NULL DEFAULT 'YEAR',
    features_json TEXT NOT NULL DEFAULT '[]',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS subscriptions (
    subscription_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    plan_id TEXT NOT NULL,
    payment_id TEXT NOT NULL DEFAULT '',
    start_date TEXT NOT NULL,
    expiry_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE INDEX IF NOT EXISTS idx_subs_user ON subscriptions (user_id, status, expiry_date);

CREATE TABLE IF NOT EXISTS payments (
    payment_record_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    plan_id TEXT NOT NULL,
    razorpay_order_id TEXT UNIQUE NOT NULL,
    razorpay_payment_id TEXT NOT NULL DEFAULT '',
    amount_paise INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    payment_status TEXT NOT NULL DEFAULT 'CREATED',
    verification_status TEXT NOT NULL DEFAULT 'PENDING',
    refund_status TEXT NOT NULL DEFAULT 'NONE',
    created_at TEXT NOT NULL,
    verified_at TEXT NOT NULL DEFAULT ''
  );

CREATE TABLE IF NOT EXISTS payment_events (
    event_id TEXT PRIMARY KEY,
    provider TEXT NOT NULL DEFAULT 'razorpay',
    event_type TEXT NOT NULL,
    provider_payment_id TEXT NOT NULL DEFAULT '',
    provider_order_id TEXT NOT NULL DEFAULT '',
    payload_hash TEXT NOT NULL,
    processing_status TEXT NOT NULL DEFAULT 'RECEIVED',
    received_at TEXT NOT NULL,
    processed_at TEXT NOT NULL DEFAULT ''
  );

CREATE TABLE IF NOT EXISTS email_queue (
    queue_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    email_type TEXT NOT NULL,
    job_ids_json TEXT NOT NULL DEFAULT '[]',
    deduplication_key TEXT UNIQUE NOT NULL,
    scheduled_at TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 5,
    processing_status TEXT NOT NULL DEFAULT 'PENDING',
    retry_count INTEGER NOT NULL DEFAULT 0,
    next_retry_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    processed_at TEXT NOT NULL DEFAULT ''
  );

CREATE INDEX IF NOT EXISTS idx_email_queue_status ON email_queue (processing_status, priority, scheduled_at);

CREATE TABLE IF NOT EXISTS email_logs (
    email_log_id TEXT PRIMARY KEY,
    queue_id TEXT NOT NULL DEFAULT '',
    user_id TEXT NOT NULL DEFAULT '',
    email_type TEXT NOT NULL DEFAULT '',
    delivery_status TEXT NOT NULL DEFAULT '',
    provider_message_id TEXT NOT NULL DEFAULT '',
    error_code TEXT NOT NULL DEFAULT '',
    sent_at TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS admins (
    admin_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL DEFAULT '',
    email TEXT UNIQUE NOT NULL,
    admin_role TEXT NOT NULL DEFAULT 'ADMIN',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS audit_logs (
    audit_id TEXT PRIMARY KEY,
    actor_user_id TEXT NOT NULL DEFAULT '',
    actor_role TEXT NOT NULL DEFAULT '',
    action_type TEXT NOT NULL,
    target_type TEXT NOT NULL DEFAULT '',
    target_id TEXT NOT NULL DEFAULT '',
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS reports (
    report_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL DEFAULT '',
    job_id TEXT NOT NULL DEFAULT '',
    report_type TEXT NOT NULL DEFAULT 'INCORRECT_INFO',
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'OPEN',
    created_at TEXT NOT NULL,
    resolved_at TEXT NOT NULL DEFAULT ''
  );

CREATE TABLE IF NOT EXISTS sessions (
    session_id_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT NOT NULL DEFAULT ''
  );

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS clerk_session_id TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_sessions_clerk ON sessions (clerk_session_id) WHERE clerk_session_id <> '';

CREATE TABLE IF NOT EXISTS clerk_session_revocations (
    clerk_session_id TEXT PRIMARY KEY, revoked_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_clerk_revocations_time ON clerk_session_revocations (revoked_at);

CREATE TABLE IF NOT EXISTS settings (
    setting_key TEXT PRIMARY KEY,
    setting_value TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

INSERT INTO plans (plan_id, plan_name, price_paise, currency, duration_value, duration_unit, features_json, active, created_at, updated_at)
   VALUES (
     'PLAN_ANNUAL_49',
     'GovtMatch Premium',
     4900,
     'INR',
     1,
     'YEAR',
     '["Personalised eligible job matching","Detailed condition-by-condition eligibility explanations","Advanced multi-filter job search","Automated daily or weekly email digests","7/3/1-day saved and tracked deadline reminders","Unlimited saved jobs and application tracking","Personalised recruitment calendar and exam updates"]',
     TRUE,
     NOW()::TEXT,
     NOW()::TEXT
   ) ON CONFLICT (plan_id) DO NOTHING;

INSERT INTO settings (setting_key, setting_value, description, updated_at) VALUES
     ('SCHEMA_VERSION', '4.0.0', 'Relational schema version', NOW()::TEXT),
     ('TIMEZONE', 'Asia/Kolkata', 'Platform timezone', NOW()::TEXT),
     ('EMAIL_PROVIDER', 'sendpulse', 'Transactional email provider', NOW()::TEXT),
     ('PAYMENT_MODE', 'test', 'Razorpay payment mode', NOW()::TEXT),
     ('MEMBERSHIP_PRICE_PAISE', '4900', 'Default annual plan price in paise', NOW()::TEXT),
     ('GOOGLE_INDEXING_DAILY_QUOTA', '200', 'Daily Google Indexing API request budget', NOW()::TEXT)
   ON CONFLICT (setting_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    description TEXT NOT NULL,
    applied_at TEXT NOT NULL
  );

ALTER TABLE organisations ADD COLUMN IF NOT EXISTS slug TEXT NOT NULL DEFAULT '';

ALTER TABLE organisations ADD COLUMN IF NOT EXISTS seo_title TEXT NOT NULL DEFAULT '';

ALTER TABLE organisations ADD COLUMN IF NOT EXISTS meta_description TEXT NOT NULL DEFAULT '';

ALTER TABLE organisations ADD COLUMN IF NOT EXISTS overview TEXT NOT NULL DEFAULT '';

ALTER TABLE organisations ADD COLUMN IF NOT EXISTS indexable BOOLEAN NOT NULL DEFAULT TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orgs_slug ON organisations (slug) WHERE slug <> '';

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS slug TEXT NOT NULL DEFAULT '';

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS seo_title TEXT NOT NULL DEFAULT '';

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS meta_description TEXT NOT NULL DEFAULT '';

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS indexable BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS published_at TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS slug TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS seo_title TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS meta_description TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS og_title TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS og_description TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS og_image_url TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS indexable BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS published_at TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS source_verified_at TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS job_description TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS official_source_url TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS accepted_qualifications_json TEXT NOT NULL DEFAULT '[]';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS accepted_branches_json TEXT NOT NULL DEFAULT '[]';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS gate_required BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS interview_required BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS cbt_only BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_slug ON job_posts (slug) WHERE slug <> '';

CREATE INDEX IF NOT EXISTS idx_jobs_pub_updated ON job_posts (publication_status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_jobs_org ON job_posts (organisation_id, publication_status);

CREATE INDEX IF NOT EXISTS idx_jobs_scope ON job_posts (recruitment_scope, publication_status);

ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS slug TEXT NOT NULL DEFAULT '';

ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS seo_title TEXT NOT NULL DEFAULT '';

ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS meta_description TEXT NOT NULL DEFAULT '';

ALTER TABLE job_updates ADD COLUMN IF NOT EXISTS indexable BOOLEAN NOT NULL DEFAULT TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_updates_slug ON job_updates (slug) WHERE slug <> '';

CREATE TABLE IF NOT EXISTS seo_landing_pages (
    landing_id TEXT PRIMARY KEY,
    page_type TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    canonical_path TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    seo_title TEXT NOT NULL DEFAULT '',
    meta_description TEXT NOT NULL DEFAULT '',
    h1_title TEXT NOT NULL DEFAULT '',
    intro_summary TEXT NOT NULL DEFAULT '',
    filter_criteria_json TEXT NOT NULL DEFAULT '{}',
    language TEXT NOT NULL DEFAULT 'en',
    indexable BOOLEAN NOT NULL DEFAULT TRUE,
    published_at TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS url_redirects (
    redirect_id TEXT PRIMARY KEY,
    source_path TEXT UNIQUE NOT NULL,
    target_path TEXT NOT NULL,
    status_code INTEGER NOT NULL DEFAULT 301,
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS indexing_events (
    event_id TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    entity_type TEXT NOT NULL DEFAULT 'JOB',
    entity_id TEXT NOT NULL DEFAULT '',
    action_type TEXT NOT NULL DEFAULT 'URL_UPDATED',
    provider TEXT NOT NULL DEFAULT 'google',
    deduplication_key TEXT UNIQUE NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    http_status INTEGER,
    response_json TEXT NOT NULL DEFAULT '{}',
    error_message TEXT NOT NULL DEFAULT '',
    retry_count INTEGER NOT NULL DEFAULT 0,
    next_retry_at TEXT NOT NULL DEFAULT '',
    submitted_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE INDEX IF NOT EXISTS idx_indexing_status ON indexing_events (status, created_at DESC);

CREATE TABLE IF NOT EXISTS recruitment_revisions (
    revision_id TEXT PRIMARY KEY,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    revision_number INTEGER NOT NULL DEFAULT 1,
    changed_fields_json TEXT NOT NULL DEFAULT '{}',
    snapshot_json TEXT NOT NULL DEFAULT '{}',
    changed_by TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS official_sources (
    source_id TEXT PRIMARY KEY,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    source_title TEXT NOT NULL DEFAULT '',
    source_url TEXT NOT NULL,
    source_type TEXT NOT NULL DEFAULT 'OFFICIAL_NOTIFICATION',
    verified_at TEXT NOT NULL DEFAULT '',
    verified_by TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'VERIFIED',
    created_at TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS content_verifications (
    verification_id TEXT PRIMARY KEY,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    verification_status TEXT NOT NULL DEFAULT 'VERIFIED',
    notes TEXT NOT NULL DEFAULT '',
    verified_by TEXT NOT NULL DEFAULT '',
    verified_at TEXT NOT NULL,
    next_review_at TEXT NOT NULL DEFAULT ''
  );

CREATE TABLE IF NOT EXISTS seo_guides (
    guide_id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    seo_title TEXT NOT NULL DEFAULT '',
    meta_description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Recruitment Guide',
    summary TEXT NOT NULL DEFAULT '',
    body_html TEXT NOT NULL DEFAULT '',
    sources_json TEXT NOT NULL DEFAULT '[]',
    related_paths_json TEXT NOT NULL DEFAULT '[]',
    language TEXT NOT NULL DEFAULT 'en',
    indexable BOOLEAN NOT NULL DEFAULT TRUE,
    published_at TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS analytics_events (
    event_id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    path TEXT NOT NULL DEFAULT '',
    entity_type TEXT NOT NULL DEFAULT '',
    entity_id TEXT NOT NULL DEFAULT '',
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );

CREATE INDEX IF NOT EXISTS idx_jobs_fts ON job_posts USING GIN (to_tsvector('english', COALESCE(job_title,'') || ' ' || COALESCE(department,'') || ' ' || COALESCE(qualification_summary,'') || ' ' || COALESCE(recruitment_category,'') || ' ' || COALESCE(experience_summary,'') || ' ' || COALESCE(locations_json,'')));

CREATE INDEX IF NOT EXISTS idx_orgs_abbr ON organisations (LOWER(abbreviation));

CREATE TABLE IF NOT EXISTS exams (
    exam_id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, exam_name TEXT NOT NULL,
    organisation_name TEXT NOT NULL DEFAULT '', recruitment_year INTEGER NOT NULL DEFAULT 0,
    official_page_url TEXT NOT NULL DEFAULT '', stage TEXT NOT NULL DEFAULT '', normalisation_method_json JSONB NOT NULL DEFAULT '{}',
    description TEXT NOT NULL DEFAULT '', seo_title TEXT NOT NULL DEFAULT '', meta_description TEXT NOT NULL DEFAULT '',
    parser_key TEXT NOT NULL DEFAULT '', allowed_hostnames_json JSONB NOT NULL DEFAULT '[]',
    allowed_url_prefixes_json JSONB NOT NULL DEFAULT '[]', ranking_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    minimum_sample_size INTEGER NOT NULL DEFAULT 10, publication_status TEXT NOT NULL DEFAULT 'DRAFT',
    created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

ALTER TABLE exams ADD COLUMN IF NOT EXISTS normalisation_method_json JSONB NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS exam_instances (
    exam_instance_id TEXT PRIMARY KEY, exam_id TEXT NOT NULL REFERENCES exams(exam_id) ON DELETE CASCADE,
    recruitment_year INTEGER NOT NULL, stage TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'DRAFT',
    expected_question_count INTEGER, maximum_marks NUMERIC(18,10), created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (exam_id, recruitment_year, stage)
  );

ALTER TABLE exam_instances ADD COLUMN IF NOT EXISTS maximum_marks NUMERIC(18,10);

ALTER TABLE exam_instances ALTER COLUMN maximum_marks TYPE NUMERIC(18,10);

CREATE TABLE IF NOT EXISTS exam_shifts (
    shift_id TEXT PRIMARY KEY, exam_instance_id TEXT NOT NULL REFERENCES exam_instances(exam_instance_id) ON DELETE CASCADE,
    shift_name TEXT NOT NULL, exam_date DATE, start_time TEXT NOT NULL DEFAULT '', end_time TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ACTIVE', UNIQUE (exam_instance_id, shift_name, exam_date)
  );

CREATE TABLE IF NOT EXISTS exam_disciplines (
    discipline_id TEXT PRIMARY KEY, exam_instance_id TEXT NOT NULL REFERENCES exam_instances(exam_instance_id) ON DELETE CASCADE,
    discipline_name TEXT NOT NULL, branch_name TEXT NOT NULL DEFAULT '', paper_name TEXT NOT NULL DEFAULT '',
    expected_question_count INTEGER, status TEXT NOT NULL DEFAULT 'ACTIVE', UNIQUE (exam_instance_id, discipline_name, branch_name, paper_name)
  );

CREATE TABLE IF NOT EXISTS exam_sections (
    section_id TEXT PRIMARY KEY, exam_instance_id TEXT NOT NULL REFERENCES exam_instances(exam_instance_id) ON DELETE CASCADE,
    discipline_id TEXT REFERENCES exam_disciplines(discipline_id) ON DELETE CASCADE,
    section_name TEXT NOT NULL, section_order INTEGER NOT NULL DEFAULT 0, question_count INTEGER,
    UNIQUE (exam_instance_id, discipline_id, section_name)
  );

CREATE TABLE IF NOT EXISTS exam_marking_schemes (
    marking_scheme_id TEXT PRIMARY KEY, exam_instance_id TEXT NOT NULL REFERENCES exam_instances(exam_instance_id) ON DELETE CASCADE,
    discipline_id TEXT REFERENCES exam_disciplines(discipline_id) ON DELETE CASCADE,
    version_label TEXT NOT NULL, scheme_json JSONB NOT NULL, status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (exam_instance_id, discipline_id, version_label)
  );

CREATE TABLE IF NOT EXISTS exam_answer_key_versions (
    answer_key_version_id TEXT PRIMARY KEY, exam_instance_id TEXT NOT NULL REFERENCES exam_instances(exam_instance_id) ON DELETE CASCADE,
    discipline_id TEXT REFERENCES exam_disciplines(discipline_id) ON DELETE CASCADE,
    version_label TEXT NOT NULL, answers_json JSONB NOT NULL, source_url TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'PROVISIONAL', release_date DATE, published_at TIMESTAMPTZ,
    created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (exam_instance_id, discipline_id, version_label)
  );

ALTER TABLE exam_answer_key_versions ADD COLUMN IF NOT EXISTS release_date DATE;

CREATE TABLE IF NOT EXISTS exam_parser_configs (
    parser_config_id TEXT PRIMARY KEY, exam_id TEXT NOT NULL REFERENCES exams(exam_id) ON DELETE CASCADE,
    parser_key TEXT NOT NULL, parser_version TEXT NOT NULL DEFAULT '1', enabled BOOLEAN NOT NULL DEFAULT FALSE,
    allowed_hostnames_json JSONB NOT NULL DEFAULT '[]', allowed_url_prefixes_json JSONB NOT NULL DEFAULT '[]',
    usage_review_status TEXT NOT NULL DEFAULT 'PENDING', updated_by TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (exam_id, parser_key, parser_version)
  );

CREATE TABLE IF NOT EXISTS exam_submissions (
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
  );

ALTER TABLE exam_submissions ALTER COLUMN positive_marks TYPE NUMERIC(18,10), ALTER COLUMN negative_marks TYPE NUMERIC(18,10), ALTER COLUMN bonus_marks TYPE NUMERIC(18,10), ALTER COLUMN raw_score TYPE NUMERIC(18,10), ALTER COLUMN maximum_score TYPE NUMERIC(18,10);

DROP INDEX IF EXISTS uq_exam_candidate_submission;

CREATE UNIQUE INDEX uq_exam_candidate_submission ON exam_submissions
    (exam_instance_id, COALESCE(discipline_id, ''), answer_key_version_id, candidate_fingerprint)
    WHERE candidate_fingerprint IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_exam_rank_pool ON exam_submissions
    (exam_instance_id, discipline_id, shift_id, answer_key_version_id, marking_scheme_id, raw_score DESC)
    WHERE ranking_consent = TRUE AND verification_status = 'VERIFIED';

CREATE INDEX IF NOT EXISTS idx_exam_submission_owner ON exam_submissions (user_id, submitted_at DESC);

CREATE TABLE IF NOT EXISTS exam_section_scores (
    section_score_id TEXT PRIMARY KEY, submission_id TEXT NOT NULL REFERENCES exam_submissions(submission_id) ON DELETE CASCADE,
    section_name TEXT NOT NULL, total_questions INTEGER NOT NULL, correct_count INTEGER NOT NULL,
    incorrect_count INTEGER NOT NULL, unattempted_count INTEGER NOT NULL, unresolved_count INTEGER NOT NULL,
    attempted_count INTEGER NOT NULL, accuracy NUMERIC(7,3) NOT NULL DEFAULT 0,
    positive_marks NUMERIC(18,10) NOT NULL DEFAULT 0, negative_marks NUMERIC(18,10) NOT NULL DEFAULT 0,
    bonus_marks NUMERIC(18,10) NOT NULL DEFAULT 0, raw_score NUMERIC(18,10) NOT NULL DEFAULT 0,
    maximum_score NUMERIC(18,10) NOT NULL DEFAULT 0, analysis_json JSONB NOT NULL DEFAULT '{}',
    UNIQUE (submission_id, section_name)
  );

ALTER TABLE exam_section_scores ALTER COLUMN positive_marks TYPE NUMERIC(18,10), ALTER COLUMN negative_marks TYPE NUMERIC(18,10), ALTER COLUMN bonus_marks TYPE NUMERIC(18,10), ALTER COLUMN raw_score TYPE NUMERIC(18,10), ALTER COLUMN maximum_score TYPE NUMERIC(18,10);

CREATE TABLE IF NOT EXISTS exam_rank_snapshots (
    snapshot_id TEXT PRIMARY KEY, submission_id TEXT NOT NULL REFERENCES exam_submissions(submission_id) ON DELETE CASCADE,
    overall_rank INTEGER, shift_rank INTEGER, category_rank INTEGER, participant_count INTEGER NOT NULL DEFAULT 0,
    percentile NUMERIC(7,3), captured_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_exam_rank_snapshot_history ON exam_rank_snapshots (submission_id, captured_at DESC);

CREATE TABLE IF NOT EXISTS exam_aggregates (
    aggregate_id TEXT PRIMARY KEY, pool_key TEXT UNIQUE NOT NULL, exam_instance_id TEXT NOT NULL,
    discipline_id TEXT NOT NULL DEFAULT '', shift_id TEXT NOT NULL DEFAULT '', answer_key_version_id TEXT NOT NULL,
    marking_scheme_id TEXT NOT NULL, participant_count INTEGER NOT NULL DEFAULT 0,
    aggregates_json JSONB NOT NULL DEFAULT '{}', refreshed_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE TABLE IF NOT EXISTS exam_analysis_events (
    event_id TEXT PRIMARY KEY, submission_id TEXT REFERENCES exam_submissions(submission_id) ON DELETE SET NULL,
    event_type TEXT NOT NULL, request_fingerprint TEXT NOT NULL DEFAULT '', metadata_json JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_exam_analysis_event_type ON exam_analysis_events (event_type, created_at DESC);

CREATE TABLE IF NOT EXISTS exam_update_subscriptions (
    subscription_id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    exam_instance_id TEXT NOT NULL REFERENCES exam_instances(exam_instance_id) ON DELETE CASCADE,
    active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, exam_instance_id)
  );

CREATE INDEX IF NOT EXISTS idx_exam_update_subscriptions_active ON exam_update_subscriptions (exam_instance_id, user_id) WHERE active=TRUE;

CREATE TABLE IF NOT EXISTS cbt_community_scores (
    cohort_hash TEXT NOT NULL, candidate_hash TEXT NOT NULL,
    score INTEGER NOT NULL CHECK (score >= 0), total_questions INTEGER NOT NULL CHECK (total_questions > 0),
    category TEXT NOT NULL, horizontal_category TEXT NOT NULL, gender TEXT NOT NULL,
    paper_language TEXT NOT NULL DEFAULT '', state TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (cohort_hash, candidate_hash)
  );

CREATE INDEX IF NOT EXISTS idx_cbt_community_score ON cbt_community_scores (cohort_hash, score DESC);

CREATE INDEX IF NOT EXISTS idx_jobs_notification_published ON job_posts (publication_status,published_at,job_id);

CREATE INDEX IF NOT EXISTS idx_updates_notification_published ON job_updates (published_at,update_id);

CREATE TABLE IF NOT EXISTS notification_settings (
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
  );

ALTER TABLE notification_settings ADD COLUMN IF NOT EXISTS phase_errors_json TEXT NOT NULL DEFAULT '{}';

INSERT INTO notification_settings (id) VALUES ('main') ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    push_enabled BOOLEAN NOT NULL DEFAULT FALSE, email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    all_notifications BOOLEAN NOT NULL DEFAULT FALSE, categories_json TEXT NOT NULL DEFAULT '[]',
    departments_json TEXT NOT NULL DEFAULT '[]', scopes_json TEXT NOT NULL DEFAULT '[]',
    consent_at TIMESTAMPTZ, push_consent_at TIMESTAMPTZ, email_consent_at TIMESTAMPTZ, digest_checked_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE TABLE IF NOT EXISTS push_devices (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    token_ciphertext TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_push_user ON push_devices (user_id, active);

CREATE TABLE IF NOT EXISTS notification_events (
    event_id TEXT PRIMARY KEY, category TEXT NOT NULL, job_id TEXT NOT NULL DEFAULT '', exam_instance_id TEXT NOT NULL DEFAULT '',
    notification_id TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL, organisation TEXT NOT NULL DEFAULT '', path TEXT NOT NULL,
    relevant_date TEXT NOT NULL DEFAULT '', vacancies INTEGER NOT NULL DEFAULT 0,
    published_at TIMESTAMPTZ NOT NULL, fanout_cursor TEXT NOT NULL DEFAULT '',
    fanout_done BOOLEAN NOT NULL DEFAULT FALSE
  );

ALTER TABLE notification_events ADD COLUMN IF NOT EXISTS notification_id TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_notification_events_time ON notification_events (published_at, event_id);

CREATE INDEX IF NOT EXISTS idx_notification_events_pending ON notification_events (fanout_done, published_at);

CREATE TABLE IF NOT EXISTS notification_jobs (
    delivery_id TEXT PRIMARY KEY, dedupe_key TEXT UNIQUE NOT NULL,
    user_id TEXT REFERENCES users(user_id) ON DELETE CASCADE, token_hash TEXT,
    kind TEXT NOT NULL, payload_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'PENDING',
    attempts INTEGER NOT NULL DEFAULT 0, next_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    lease_until TIMESTAMPTZ, lease_owner TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at TIMESTAMPTZ, clicked_at TIMESTAMPTZ, error_code TEXT NOT NULL DEFAULT ''
  );

CREATE INDEX IF NOT EXISTS idx_notification_jobs_due ON notification_jobs (status, next_at, kind);

CREATE TABLE IF NOT EXISTS notification_attempts (
    attempt_id TEXT PRIMARY KEY, delivery_id TEXT NOT NULL REFERENCES notification_jobs(delivery_id) ON DELETE CASCADE,
    status TEXT NOT NULL, error_code TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE TABLE IF NOT EXISTS notification_digests (
    digest_id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    window_start TIMESTAMPTZ NOT NULL, window_end TIMESTAMPTZ NOT NULL,
    event_ids_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'REVIEW',
    provider_reference TEXT NOT NULL DEFAULT '', exported_at TIMESTAMPTZ, confirmed_at TIMESTAMPTZ, export_credits INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (user_id, window_end)
  );

ALTER TABLE notification_digests ADD COLUMN IF NOT EXISTS export_credits INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_digest_one_review ON notification_digests (user_id) WHERE status = 'REVIEW';

CREATE TABLE IF NOT EXISTS notification_usage (
    provider TEXT NOT NULL, period_key TEXT NOT NULL, amount BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (provider, period_key)
  );

CREATE TABLE IF NOT EXISTS mailrelay_recipients (
    month_key TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE, PRIMARY KEY (month_key,user_id)
  );

CREATE TABLE IF NOT EXISTS stored_files (
    file_id TEXT PRIMARY KEY, object_key TEXT UNIQUE NOT NULL, sha256 TEXT NOT NULL,
    content_type TEXT NOT NULL, size_bytes BIGINT NOT NULL, visibility TEXT NOT NULL,
    owner_id TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'RESERVED', cleanup_until TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_jobs_title_trgm ON job_posts USING GIN (job_title gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_orgs_name_trgm ON organisations USING GIN (organisation_name gin_trgm_ops);

INSERT INTO schema_migrations (version, description, applied_at) VALUES ('4.0.0', 'GovtMatch PostgreSQL schema', NOW()::TEXT) ON CONFLICT (version) DO NOTHING;
