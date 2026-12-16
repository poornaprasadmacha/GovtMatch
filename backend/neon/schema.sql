-- GovtMatch by CEERAS — Complete PostgreSQL Schema for Neon Serverless Postgres
-- Idempotent: Safe to execute multiple times in Neon SQL Editor.
-- Also auto-bootstrapped automatically by functions/_shared/neonSchema.js on first request.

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
  ('SCHEMA_VERSION', '2.0.0-neon', 'Neon PostgreSQL schema version', NOW()::TEXT),
  ('TIMEZONE', 'Asia/Kolkata', 'Platform timezone', NOW()::TEXT),
  ('EMAIL_PROVIDER', 'resend', 'Primary transactional email provider', NOW()::TEXT),
  ('PAYMENT_MODE', 'test', 'Razorpay payment mode', NOW()::TEXT),
  ('MEMBERSHIP_PRICE_PAISE', '4900', 'Default annual plan price in paise', NOW()::TEXT)
ON CONFLICT (setting_key) DO NOTHING;
