-- GovtMatch Migration 007: Autonomous Recruitment Intelligence Engine (v5.0.0)
-- Idempotent, additive, preserves existing production tables and data.

ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS ews_status TEXT NOT NULL DEFAULT '';

ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS languages_json JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE user_qualifications ADD COLUMN IF NOT EXISTS subjects_json JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE user_qualifications ADD COLUMN IF NOT EXISTS accreditation TEXT NOT NULL DEFAULT '';

ALTER TABLE user_qualifications ADD COLUMN IF NOT EXISTS final_year_expected_date TEXT NOT NULL DEFAULT '';

ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS industry TEXT NOT NULL DEFAULT '';

ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS experience_domains_json JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS skills_json JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS pay_scale TEXT NOT NULL DEFAULT '';

ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS grade TEXT NOT NULL DEFAULT '';

ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS supervisory_experience BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS managerial_experience BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS teaching_experience BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS research_experience BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS full_time BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS experience_certificate_available BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS preferred_recruitment_types_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE VIEW candidate_qualifications AS
   SELECT qualification_id, user_id, qualification_type, degree_name, specialisation, institution,
          completion_status, passing_year, completion_date, percentage, cgpa, cgpa_scale,
          study_mode, recognition_status, subjects_json, accreditation, final_year_expected_date,
          created_at, updated_at
   FROM user_qualifications;

CREATE OR REPLACE VIEW candidate_experiences AS
   SELECT experience_id, user_id, organisation, designation, employment_sector, employment_type,
          experience_domain, industry, experience_domains_json, skills_json, pay_scale, grade,
          supervisory_experience, managerial_experience, teaching_experience, research_experience,
          full_time, experience_certificate_available, start_date, end_date, currently_working,
          description, created_at, updated_at
   FROM user_experience;

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS source_id TEXT NOT NULL DEFAULT '';

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS document_id TEXT NOT NULL DEFAULT '';

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS recruitment_record_id TEXT NOT NULL DEFAULT '';

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS recruitment_type TEXT NOT NULL DEFAULT '';

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS employment_type TEXT NOT NULL DEFAULT 'Permanent';

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS application_mode TEXT NOT NULL DEFAULT 'Online';

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS ministry_department TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS post_code TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS recruitment_record_id TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS recruitment_post_id TEXT NOT NULL DEFAULT '';

ALTER TABLE job_posts ADD COLUMN IF NOT EXISTS last_verified_at TEXT NOT NULL DEFAULT '';

ALTER TABLE recruitment_revisions ADD COLUMN IF NOT EXISTS document_id TEXT NOT NULL DEFAULT '';

ALTER TABLE recruitment_revisions ADD COLUMN IF NOT EXISTS summary TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS recruitment_sources (
    source_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL DEFAULT '',
    organisation_name TEXT NOT NULL,
    abbreviation TEXT NOT NULL DEFAULT '',
    organisation_type TEXT NOT NULL DEFAULT 'GOVERNMENT_BODY',
    recruitment_scope TEXT NOT NULL DEFAULT 'CENTRAL',
    recruitment_category TEXT NOT NULL DEFAULT 'Central Government',
    ministry_department TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT 'All India',
    official_website TEXT NOT NULL DEFAULT '',
    recruitment_page_url TEXT NOT NULL,
    careers_page_url TEXT NOT NULL DEFAULT '',
    results_page_url TEXT NOT NULL DEFAULT '',
    admit_card_page_url TEXT NOT NULL DEFAULT '',
    feed_url TEXT NOT NULL DEFAULT '',
    source_kind TEXT NOT NULL DEFAULT 'official',
    priority TEXT NOT NULL DEFAULT 'NORMAL',
    monitoring_frequency_minutes INTEGER NOT NULL DEFAULT 60 CHECK (monitoring_frequency_minutes >= 5),
    extraction_rules_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_checked_at TIMESTAMPTZ,
    next_check_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_success_at TIMESTAMPTZ,
    last_change_at TIMESTAMPTZ,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    health_status TEXT NOT NULL DEFAULT 'HEALTHY',
    lease_owner TEXT NOT NULL DEFAULT '',
    lease_until TIMESTAMPTZ,
    last_error TEXT NOT NULL DEFAULT '',
    last_etag TEXT NOT NULL DEFAULT '',
    last_modified TEXT NOT NULL DEFAULT '',
    last_content_hash TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_sources_due ON recruitment_sources (active, next_check_at, priority);

CREATE INDEX IF NOT EXISTS idx_sources_org ON recruitment_sources (organisation_id);

CREATE INDEX IF NOT EXISTS idx_sources_scope_state ON recruitment_sources (recruitment_scope, state);

CREATE TABLE IF NOT EXISTS source_monitoring_runs (
    run_id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES recruitment_sources(source_id) ON DELETE CASCADE,
    trigger_type TEXT NOT NULL DEFAULT 'CRON',
    status TEXT NOT NULL DEFAULT 'RUNNING',
    pages_fetched INTEGER NOT NULL DEFAULT 0,
    links_discovered INTEGER NOT NULL DEFAULT 0,
    new_documents INTEGER NOT NULL DEFAULT 0,
    changed_documents INTEGER NOT NULL DEFAULT 0,
    errors_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ,
    duration_ms INTEGER NOT NULL DEFAULT 0
  );

CREATE INDEX IF NOT EXISTS idx_source_runs_source_time ON source_monitoring_runs (source_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_source_runs_started ON source_monitoring_runs (started_at DESC);

CREATE TABLE IF NOT EXISTS discovered_documents (
    document_id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES recruitment_sources(source_id) ON DELETE CASCADE,
    organisation_id TEXT NOT NULL DEFAULT '',
    canonical_url TEXT UNIQUE NOT NULL,
    alternate_urls_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    document_type TEXT NOT NULL DEFAULT 'RECRUITMENT',
    event_type TEXT NOT NULL DEFAULT 'New recruitment',
    title TEXT NOT NULL,
    normalised_title TEXT NOT NULL DEFAULT '',
    advertisement_number TEXT NOT NULL DEFAULT '',
    recruitment_year TEXT NOT NULL DEFAULT '',
    official_page_url TEXT NOT NULL DEFAULT '',
    official_pdf_url TEXT NOT NULL DEFAULT '',
    application_url TEXT NOT NULL DEFAULT '',
    official_website TEXT NOT NULL DEFAULT '',
    notification_date TEXT NOT NULL DEFAULT '',
    content_hash TEXT NOT NULL DEFAULT '',
    document_fingerprint TEXT NOT NULL DEFAULT '',
    etag TEXT NOT NULL DEFAULT '',
    last_modified TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'DISCOVERED',
    linked_record_id TEXT NOT NULL DEFAULT '',
    linked_notification_id TEXT NOT NULL DEFAULT '',
    last_verified_at TIMESTAMPTZ,
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_docs_fingerprint ON discovered_documents (document_fingerprint) WHERE document_fingerprint <> '';

CREATE INDEX IF NOT EXISTS idx_docs_content_hash ON discovered_documents (content_hash) WHERE content_hash <> '';

CREATE INDEX IF NOT EXISTS idx_docs_advt ON discovered_documents (organisation_id, LOWER(advertisement_number), recruitment_year);

CREATE INDEX IF NOT EXISTS idx_docs_status ON discovered_documents (status, updated_at DESC);

CREATE TABLE IF NOT EXISTS recruitment_records (
    record_id TEXT PRIMARY KEY,
    notification_id TEXT UNIQUE NOT NULL DEFAULT '',
    document_id TEXT NOT NULL DEFAULT '',
    source_id TEXT NOT NULL DEFAULT '',
    organisation_id TEXT NOT NULL DEFAULT '',
    organisation_name TEXT NOT NULL,
    organisation_abbreviation TEXT NOT NULL DEFAULT '',
    ministry_department TEXT NOT NULL DEFAULT '',
    advertisement_number TEXT NOT NULL DEFAULT '',
    recruitment_title TEXT NOT NULL,
    recruitment_year TEXT NOT NULL DEFAULT '',
    recruitment_type TEXT NOT NULL DEFAULT 'Direct Recruitment',
    employment_type TEXT NOT NULL DEFAULT 'Permanent',
    recruitment_scope TEXT NOT NULL DEFAULT 'CENTRAL',
    organisation_category TEXT NOT NULL DEFAULT 'Central Government',
    application_mode TEXT NOT NULL DEFAULT 'Online',
    official_notification_url TEXT NOT NULL DEFAULT '',
    notification_pdf_url TEXT NOT NULL DEFAULT '',
    official_application_url TEXT NOT NULL DEFAULT '',
    official_website TEXT NOT NULL DEFAULT '',
    recruitment_status TEXT NOT NULL DEFAULT 'OPEN',
    publication_status TEXT NOT NULL DEFAULT 'DRAFT',
    total_advertised_vacancies INTEGER,
    important_dates_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    document_fingerprint TEXT NOT NULL DEFAULT '',
    version_number INTEGER NOT NULL DEFAULT 1,
    last_verified_at TIMESTAMPTZ,
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_rec_records_org_advt ON recruitment_records (organisation_id, LOWER(advertisement_number), recruitment_year);

CREATE INDEX IF NOT EXISTS idx_rec_records_pub ON recruitment_records (publication_status, updated_at DESC);

CREATE TABLE IF NOT EXISTS recruitment_posts (
    post_id TEXT PRIMARY KEY,
    record_id TEXT NOT NULL REFERENCES recruitment_records(record_id) ON DELETE CASCADE,
    job_id TEXT NOT NULL DEFAULT '',
    post_name TEXT NOT NULL,
    post_code TEXT NOT NULL DEFAULT '',
    discipline TEXT NOT NULL DEFAULT '',
    department TEXT NOT NULL DEFAULT '',
    grade TEXT NOT NULL DEFAULT '',
    group_classification TEXT NOT NULL DEFAULT '',
    pay_level TEXT NOT NULL DEFAULT '',
    employment_type TEXT NOT NULL DEFAULT 'Permanent',
    total_vacancies INTEGER,
    job_location TEXT NOT NULL DEFAULT 'All India',
    posting_region TEXT NOT NULL DEFAULT '',
    training_period TEXT NOT NULL DEFAULT '',
    probation_period TEXT NOT NULL DEFAULT '',
    contract_duration TEXT NOT NULL DEFAULT '',
    service_bond TEXT NOT NULL DEFAULT '',
    promotion_info TEXT NOT NULL DEFAULT '',
    salary_benefits_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    selection_process_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    exam_pattern_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    eligibility_summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_rec_posts_record ON recruitment_posts (record_id);

CREATE INDEX IF NOT EXISTS idx_rec_posts_job ON recruitment_posts (job_id) WHERE job_id <> '';

CREATE TABLE IF NOT EXISTS post_vacancies (
    vacancy_id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES recruitment_posts(post_id) ON DELETE CASCADE,
    reservation_type TEXT NOT NULL DEFAULT 'VERTICAL',
    vacancy_drive TEXT NOT NULL DEFAULT 'FRESH',
    category_code TEXT NOT NULL DEFAULT 'UR',
    subcategory_code TEXT NOT NULL DEFAULT '',
    branch_discipline TEXT NOT NULL DEFAULT '',
    state_region_zone TEXT NOT NULL DEFAULT 'All India',
    district TEXT NOT NULL DEFAULT '',
    gender_scope TEXT NOT NULL DEFAULT 'ALL',
    vacancy_count INTEGER,
    is_additional_to_vertical BOOLEAN NOT NULL DEFAULT FALSE,
    disability_suitability_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    source_excerpt TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_post_vac_post ON post_vacancies (post_id);

CREATE TABLE IF NOT EXISTS qualification_rules (
    qual_rule_id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES recruitment_posts(post_id) ON DELETE CASCADE,
    rule_tree_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    higher_qualification_allowed BOOLEAN,
    branch_equivalence_explicit BOOLEAN NOT NULL DEFAULT FALSE,
    final_year_allowed BOOLEAN NOT NULL DEFAULT FALSE,
    completion_cutoff_date TEXT NOT NULL DEFAULT '',
    min_percentage NUMERIC(6,2),
    min_cgpa NUMERIC(5,2),
    category_marks_relaxation_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    mandatory_subjects_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    study_mode_restriction TEXT NOT NULL DEFAULT '',
    accreditation_requirement TEXT NOT NULL DEFAULT '',
    original_wording TEXT NOT NULL DEFAULT '',
    source_reference TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_qual_rules_post ON qualification_rules (post_id);

CREATE TABLE IF NOT EXISTS experience_rules (
    exp_rule_id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES recruitment_posts(post_id) ON DELETE CASCADE,
    experience_mandatory BOOLEAN NOT NULL DEFAULT FALSE,
    freshers_eligible BOOLEAN NOT NULL DEFAULT TRUE,
    min_experience_months INTEGER NOT NULL DEFAULT 0,
    max_experience_months INTEGER,
    post_qualification_only BOOLEAN NOT NULL DEFAULT FALSE,
    experience_cutoff_date TEXT NOT NULL DEFAULT '',
    full_time_only BOOLEAN NOT NULL DEFAULT TRUE,
    internship_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    apprenticeship_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    freelance_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    contractual_accepted BOOLEAN NOT NULL DEFAULT TRUE,
    self_employment_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    certificate_required BOOLEAN NOT NULL DEFAULT FALSE,
    rules_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    original_wording TEXT NOT NULL DEFAULT '',
    source_reference TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_exp_rules_post ON experience_rules (post_id);

CREATE TABLE IF NOT EXISTS age_rules (
    age_rule_id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES recruitment_posts(post_id) ON DELETE CASCADE,
    minimum_age INTEGER,
    maximum_age INTEGER,
    age_cutoff_date TEXT NOT NULL DEFAULT '',
    dob_min TEXT NOT NULL DEFAULT '',
    dob_max TEXT NOT NULL DEFAULT '',
    relaxations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    max_cumulative_relaxation_years INTEGER,
    original_wording TEXT NOT NULL DEFAULT '',
    source_reference TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_age_rules_post ON age_rules (post_id);

CREATE TABLE IF NOT EXISTS additional_eligibility_rules (
    additional_rule_id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES recruitment_posts(post_id) ON DELETE CASCADE,
    nationality TEXT NOT NULL DEFAULT 'Indian',
    domicile_states_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    local_candidate_requirement TEXT NOT NULL DEFAULT '',
    languages_required_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    gender_restriction TEXT NOT NULL DEFAULT '',
    physical_medical_standards_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    gate_requirement_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    net_set_requirement_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    conditions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    manual_verification_notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_add_rules_post ON additional_eligibility_rules (post_id);

CREATE TABLE IF NOT EXISTS application_fee_rules (
    fee_rule_id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES recruitment_posts(post_id) ON DELETE CASCADE,
    record_id TEXT NOT NULL DEFAULT '',
    currency TEXT NOT NULL DEFAULT 'INR',
    fee_by_category_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    processing_charges TEXT NOT NULL DEFAULT '',
    exemption_conditions TEXT NOT NULL DEFAULT '',
    refund_conditions TEXT NOT NULL DEFAULT '',
    payment_methods_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    source_reference TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_fee_rules_post ON application_fee_rules (post_id);

CREATE TABLE IF NOT EXISTS recruitment_events (
    recruitment_event_id TEXT PRIMARY KEY,
    record_id TEXT NOT NULL DEFAULT '',
    notification_id TEXT NOT NULL DEFAULT '',
    job_id TEXT NOT NULL DEFAULT '',
    update_id TEXT NOT NULL DEFAULT '',
    document_id TEXT NOT NULL DEFAULT '',
    source_id TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL,
    event_title TEXT NOT NULL,
    advertisement_number TEXT NOT NULL DEFAULT '',
    organisation_id TEXT NOT NULL DEFAULT '',
    recruitment_year TEXT NOT NULL DEFAULT '',
    effective_date TEXT NOT NULL DEFAULT '',
    official_url TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    changed_fields_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    resolution_status TEXT NOT NULL DEFAULT 'LINKED',
    event_fingerprint TEXT UNIQUE NOT NULL,
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_rec_events_record ON recruitment_events (record_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_rec_events_unresolved ON recruitment_events (resolution_status, created_at DESC);

CREATE TABLE IF NOT EXISTS extraction_jobs (
    extraction_job_id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES discovered_documents(document_id) ON DELETE CASCADE,
    source_id TEXT NOT NULL DEFAULT '',
    extraction_mode TEXT NOT NULL DEFAULT 'HYBRID',
    priority INTEGER NOT NULL DEFAULT 50,
    status TEXT NOT NULL DEFAULT 'PENDING',
    idempotency_key TEXT UNIQUE NOT NULL,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 4,
    next_retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    lease_owner TEXT NOT NULL DEFAULT '',
    lease_until TIMESTAMPTZ,
    model_used TEXT NOT NULL DEFAULT '',
    error_code TEXT NOT NULL DEFAULT '',
    error_message TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ
  );

CREATE INDEX IF NOT EXISTS idx_extract_jobs_due ON extraction_jobs (status, priority, next_retry_at);

CREATE INDEX IF NOT EXISTS idx_extract_jobs_doc ON extraction_jobs (document_id);

CREATE TABLE IF NOT EXISTS extraction_results (
    extraction_result_id TEXT PRIMARY KEY,
    extraction_job_id TEXT NOT NULL REFERENCES extraction_jobs(extraction_job_id) ON DELETE CASCADE,
    document_id TEXT NOT NULL DEFAULT '',
    record_id TEXT NOT NULL DEFAULT '',
    schema_version TEXT NOT NULL DEFAULT '1.0',
    extraction_source TEXT NOT NULL DEFAULT 'GEMINI',
    model_id TEXT NOT NULL DEFAULT '',
    content_hash TEXT NOT NULL DEFAULT '',
    extracted_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    validation_status TEXT NOT NULL DEFAULT 'WARNINGS',
    validation_flags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    publish_recommendation TEXT NOT NULL DEFAULT 'MANUAL_REVIEW',
    reviewer_id TEXT NOT NULL DEFAULT '',
    reviewed_at TIMESTAMPTZ,
    review_notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_extract_res_status ON extraction_results (publish_recommendation, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_extract_res_hash ON extraction_results (content_hash) WHERE content_hash <> '';

CREATE TABLE IF NOT EXISTS extraction_evidence (
    evidence_id TEXT PRIMARY KEY,
    extraction_result_id TEXT NOT NULL REFERENCES extraction_results(extraction_result_id) ON DELETE CASCADE,
    document_id TEXT NOT NULL DEFAULT '',
    field_path TEXT NOT NULL,
    source_url TEXT NOT NULL DEFAULT '',
    page_number INTEGER,
    section_heading TEXT NOT NULL DEFAULT '',
    excerpt TEXT NOT NULL DEFAULT '',
    confidence NUMERIC(4,3),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_extract_evidence_result ON extraction_evidence (extraction_result_id);

CREATE TABLE IF NOT EXISTS candidate_match_results (
    match_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    job_id TEXT NOT NULL REFERENCES job_posts(job_id) ON DELETE CASCADE,
    record_id TEXT NOT NULL DEFAULT '',
    post_id TEXT NOT NULL DEFAULT '',
    profile_version INTEGER NOT NULL DEFAULT 1,
    rule_version INTEGER NOT NULL DEFAULT 1,
    overall_status TEXT NOT NULL,
    status_label TEXT NOT NULL DEFAULT '',
    preference_matched BOOLEAN NOT NULL DEFAULT TRUE,
    applicable_pathway TEXT NOT NULL DEFAULT '',
    applicable_category TEXT NOT NULL DEFAULT '',
    applicable_vacancies_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    experience_months_calculated INTEGER NOT NULL DEFAULT 0,
    satisfied_requirements_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    unsatisfied_requirements_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    missing_profile_info_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    explanation TEXT NOT NULL DEFAULT '',
    result_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    recalculated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, job_id)
  );

CREATE INDEX IF NOT EXISTS idx_match_results_user ON candidate_match_results (user_id, overall_status, recalculated_at DESC);

CREATE INDEX IF NOT EXISTS idx_match_results_job ON candidate_match_results (job_id, overall_status);

CREATE TABLE IF NOT EXISTS ai_usage_logs (
    usage_log_id TEXT PRIMARY KEY,
    extraction_job_id TEXT NOT NULL DEFAULT '',
    provider TEXT NOT NULL DEFAULT 'gemini',
    model_id TEXT NOT NULL DEFAULT '',
    period_day TEXT NOT NULL,
    period_month TEXT NOT NULL,
    period_minute TEXT NOT NULL,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    candidate_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    estimated_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
    http_status INTEGER,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'SUCCESS',
    error_code TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_ai_usage_periods ON ai_usage_logs (provider, period_day, period_minute);

CREATE INDEX IF NOT EXISTS idx_ai_usage_month ON ai_usage_logs (provider, period_month);

CREATE TABLE IF NOT EXISTS automation_settings (
    id TEXT PRIMARY KEY,
    automation_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    publishing_mode TEXT NOT NULL DEFAULT 'MANUAL_APPROVAL',
    auto_publish_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    gemini_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    gemini_model TEXT NOT NULL DEFAULT 'AUTO_FLASH_LITE',
    free_tier_only BOOLEAN NOT NULL DEFAULT TRUE,
    requests_per_minute INTEGER NOT NULL DEFAULT 15,
    requests_per_day INTEGER NOT NULL DEFAULT 500,
    tokens_per_minute INTEGER NOT NULL DEFAULT 250000,
    monthly_budget_usd NUMERIC(10,2) NOT NULL DEFAULT 0,
    max_input_bytes INTEGER NOT NULL DEFAULT 4194304,
    max_output_tokens INTEGER NOT NULL DEFAULT 8192,
    max_concurrent_jobs INTEGER NOT NULL DEFAULT 2,
    retry_limit INTEGER NOT NULL DEFAULT 4,
    extraction_timeout_ms INTEGER NOT NULL DEFAULT 25000,
    default_frequency_minutes INTEGER NOT NULL DEFAULT 60,
    max_sources_per_tick INTEGER NOT NULL DEFAULT 6,
    notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_scheduler_run_at TIMESTAMPTZ,
    last_scheduler_status TEXT NOT NULL DEFAULT 'IDLE',
    last_scheduler_summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

INSERT INTO automation_settings (id) VALUES ('main') ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS notification_delivery_logs (
    log_id TEXT PRIMARY KEY,
    delivery_id TEXT NOT NULL DEFAULT '',
    event_id TEXT NOT NULL DEFAULT '',
    recruitment_event_id TEXT NOT NULL DEFAULT '',
    user_id TEXT NOT NULL DEFAULT '',
    job_id TEXT NOT NULL DEFAULT '',
    channel TEXT NOT NULL DEFAULT 'FCM_PUSH',
    event_category TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'QUEUED',
    deep_link TEXT NOT NULL DEFAULT '',
    provider_message_id TEXT NOT NULL DEFAULT '',
    error_code TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS idx_notif_deliv_logs_user ON notification_delivery_logs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notif_deliv_logs_event ON notification_delivery_logs (event_id, created_at DESC);

CREATE TABLE IF NOT EXISTS failed_processing_jobs (
    failed_job_id TEXT PRIMARY KEY,
    job_stage TEXT NOT NULL,
    source_id TEXT NOT NULL DEFAULT '',
    document_id TEXT NOT NULL DEFAULT '',
    extraction_job_id TEXT NOT NULL DEFAULT '',
    idempotency_key TEXT NOT NULL DEFAULT '',
    payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_code TEXT NOT NULL DEFAULT '',
    error_message TEXT NOT NULL DEFAULT '',
    attempt_count INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'FAILED',
    next_retry_at TIMESTAMPTZ,
    last_failed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_at TIMESTAMPTZ
  );

CREATE INDEX IF NOT EXISTS idx_failed_jobs_stage_status ON failed_processing_jobs (status, job_stage, last_failed_at DESC);

INSERT INTO schema_migrations (version, description, applied_at) VALUES ('5.0.0', 'Autonomous Recruitment Intelligence Engine schema', NOW()::TEXT) ON CONFLICT (version) DO NOTHING;
