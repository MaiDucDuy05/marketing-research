-- Migration: Kotler & Armstrong (17e) Ch.4 — 4-Step Marketing Research Workflow
-- Persists research briefs, secondary data audits, sampling plans, anonymized primary survey responses, and generated STP/4Ps reports.

BEGIN;

CREATE TABLE IF NOT EXISTS research_projects (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  problem_statement TEXT NOT NULL DEFAULT '',
  research_type TEXT NOT NULL DEFAULT 'descriptive'
    CHECK (research_type IN ('exploratory', 'descriptive', 'causal')),
  business_goal TEXT NOT NULL DEFAULT 'new_store'
    CHECK (business_goal IN ('new_store', 'pricing', 'competitor', 'expansion', 'campaign')),
  target_poi_category TEXT NOT NULL DEFAULT 'all',
  target_keyword TEXT NOT NULL DEFAULT '',
  demographic_focus TEXT NOT NULL DEFAULT 'all',
  unit_filter TEXT NOT NULL DEFAULT 'all'
    CHECK (unit_filter IN ('all', 'Phường', 'Xã')),
  target_segment TEXT NOT NULL DEFAULT '',
  mpi_weights JSONB NOT NULL DEFAULT '{"pop":35,"rwi":35,"gap":20,"road":10}'::jsonb,
  hypotheses JSONB NOT NULL DEFAULT '[]'::jsonb,
  secondary_audit JSONB NOT NULL DEFAULT '{}'::jsonb,
  sampling_plan JSONB NOT NULL DEFAULT '{"confidence":95,"margin_error":5,"proportion":0.5,"method":"Phân tầng theo Phường/Xã","contact_method":"Online Survey + QR tại điểm bán"}'::jsonb,
  survey_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  report_markdown TEXT,
  report_model TEXT,
  report_snapshot JSONB,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('draft', 'active', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS research_survey_responses (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES research_projects(id) ON DELETE CASCADE,
  respondent_code TEXT NOT NULL,
  ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
  ward_name_raw TEXT,
  age_group TEXT,
  willingness_to_pay INTEGER,
  satisfaction_score SMALLINT CHECK (satisfaction_score IS NULL OR (satisfaction_score BETWEEN 1 AND 5)),
  nps_score SMALLINT CHECK (nps_score IS NULL OR (nps_score BETWEEN 0 AND 10)),
  preferred_channel TEXT,
  top_barrier TEXT,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_research_survey_project ON research_survey_responses (project_id);
CREATE INDEX IF NOT EXISTS idx_research_survey_ward ON research_survey_responses (ward_osm_id);

COMMENT ON TABLE research_projects IS 'Dự án nghiên cứu thị trường theo quy trình 4 bước Kotler & Armstrong (17e) Chương 4';
COMMENT ON TABLE research_survey_responses IS 'Phản hồi khảo sát sơ cấp ẩn danh (tuân thủ Kotler Ethics & Privacy tr.147–148; không lưu SĐT/CCCD)';

COMMIT;
