export const CBT_COMMUNITY_DDL = [
  `CREATE TABLE IF NOT EXISTS cbt_community_scores (
    cohort_hash TEXT NOT NULL, candidate_hash TEXT NOT NULL,
    score INTEGER NOT NULL CHECK (score >= 0), total_questions INTEGER NOT NULL CHECK (total_questions > 0),
    category TEXT NOT NULL, horizontal_category TEXT NOT NULL, gender TEXT NOT NULL,
    paper_language TEXT NOT NULL DEFAULT '', state TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (cohort_hash, candidate_hash)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_cbt_community_score ON cbt_community_scores (cohort_hash, score DESC)`,
];
