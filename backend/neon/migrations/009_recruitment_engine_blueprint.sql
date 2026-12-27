-- GovtMatch Migration 009: Precision Recruitment Engine Blueprint (v7.0.0)
-- 9-Gate Statutory Rule Engine, Tier 3 Candidate Ledgers & Dual-Vector Stage 2 Matching
-- Safe, additive, idempotent migration. Preserves all existing data and production tables.

-- 1. Tier 3A: Serving Government / PSU / Contractual Employment Ledger
CREATE TABLE IF NOT EXISTS user_govt_employment (
  govt_emp_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  employer_type TEXT NOT NULL DEFAULT 'CENTRAL_GOVT', -- CENTRAL_GOVT, STATE_GOVT, PSU, AUTONOMOUS, ARMED_FORCES
  department_ministry TEXT NOT NULL DEFAULT '',
  cadre_designation TEXT NOT NULL DEFAULT '',
  substantive_pay_level TEXT NOT NULL DEFAULT '',
  substantive_pay_scale_type TEXT NOT NULL DEFAULT '7TH_CPC_CDA', -- 7TH_CPC_CDA, DPE_IDA, IBA_BPS, STATE_PAY
  macp_pay_level TEXT NOT NULL DEFAULT '',
  service_nature TEXT NOT NULL DEFAULT 'REGULAR', -- REGULAR, PROBATION, CONTRACTUAL, AD_HOC
  regular_service_start_date TEXT NOT NULL DEFAULT '',
  service_end_date TEXT NOT NULL DEFAULT '',
  currently_serving BOOLEAN NOT NULL DEFAULT TRUE,
  deputation_active BOOLEAN NOT NULL DEFAULT FALSE,
  parent_department TEXT NOT NULL DEFAULT '',
  cooling_off_end_date TEXT NOT NULL DEFAULT '',
  noc_available BOOLEAN NOT NULL DEFAULT FALSE,
  disciplinary_cases_pending BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_govt_emp_user ON user_govt_employment (user_id);

-- 2. Extended Profile Attributes for Medical, Physical, Zonal, and Service Status
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS substantive_pay_level TEXT NOT NULL DEFAULT '';
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS substantive_pay_scale_type TEXT NOT NULL DEFAULT '';
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS macp_pay_level TEXT NOT NULL DEFAULT '';
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS regular_service_start_date TEXT NOT NULL DEFAULT '';
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS pwbd_percentage NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS pwbd_benchmark BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS lasik_surgery TEXT NOT NULL DEFAULT 'NO';
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS lasik_date TEXT NOT NULL DEFAULT '';
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS color_blindness TEXT NOT NULL DEFAULT 'NO';
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS chest_unexpanded_cm NUMERIC;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS chest_expanded_cm NUMERIC;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS height_cm NUMERIC;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS ap_ts_local_zone TEXT NOT NULL DEFAULT '';
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS ap_ts_local_district TEXT NOT NULL DEFAULT '';
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS study_mode_default TEXT NOT NULL DEFAULT 'Full-time Regular';
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS tier3_details_json JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 3. Educational Qualifications: Accreditations, AMIE cutoffs, Truncation & Conversion
ALTER TABLE user_qualifications ADD COLUMN IF NOT EXISTS ugc_deemed_approved BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE user_qualifications ADD COLUMN IF NOT EXISTS aicte_approved BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE user_qualifications ADD COLUMN IF NOT EXISTS amie_enrolment_date TEXT NOT NULL DEFAULT '';
ALTER TABLE user_qualifications ADD COLUMN IF NOT EXISTS percentage_truncated NUMERIC;
ALTER TABLE user_qualifications ADD COLUMN IF NOT EXISTS university_conversion_factor NUMERIC;

-- 4. Work Experience: Feeder Grades, Private Turnover & CTC Thresholds
ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS company_turnover_cr NUMERIC;
ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS annual_ctc_paise BIGINT;
ALTER TABLE user_experience ADD COLUMN IF NOT EXISTS is_feeder_grade BOOLEAN NOT NULL DEFAULT FALSE;

-- 5. Certifications & Exam Scores: Councils, GATE, NET Categories
ALTER TABLE user_certifications ADD COLUMN IF NOT EXISTS registration_council TEXT NOT NULL DEFAULT '';
ALTER TABLE user_certifications ADD COLUMN IF NOT EXISTS registration_number TEXT NOT NULL DEFAULT '';
ALTER TABLE user_certifications ADD COLUMN IF NOT EXISTS registration_valid_until TEXT NOT NULL DEFAULT '';
ALTER TABLE user_certifications ADD COLUMN IF NOT EXISTS gate_score NUMERIC;
ALTER TABLE user_certifications ADD COLUMN IF NOT EXISTS gate_marks NUMERIC;
ALTER TABLE user_certifications ADD COLUMN IF NOT EXISTS gate_all_india_rank INTEGER;
ALTER TABLE user_certifications ADD COLUMN IF NOT EXISTS ugc_net_category TEXT NOT NULL DEFAULT '';

-- 6. Match Persistence: Stage 1 Verdicts, Stage 2 Relevance Scoring & Unlock Questions
ALTER TABLE candidate_match_results ADD COLUMN IF NOT EXISTS stage1_verdict TEXT NOT NULL DEFAULT 'ELIGIBLE';
ALTER TABLE candidate_match_results ADD COLUMN IF NOT EXISTS stage2_relevance_score NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE candidate_match_results ADD COLUMN IF NOT EXISTS score_breakdown_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE candidate_match_results ADD COLUMN IF NOT EXISTS unlock_questions_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE candidate_match_results ADD COLUMN IF NOT EXISTS almost_eligible_reasons_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE candidate_match_results ADD COLUMN IF NOT EXISTS failed_gates_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_match_results_stage2 ON candidate_match_results (user_id, stage1_verdict, stage2_relevance_score DESC);

-- Record migration version
INSERT INTO schema_migrations (version, description, applied_at)
VALUES ('7.0.0', 'Precision Recruitment Engine Blueprint (Stage 1 9-Gate, Stage 2 Scorer, Tier 3 Ledgers)', NOW()::TEXT)
ON CONFLICT (version) DO NOTHING;
