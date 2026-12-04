-- NASTARAN CRM Migration 0004: Educational Study Plans & Daily Study Logs

CREATE TABLE IF NOT EXISTS study_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  counselor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title VARCHAR(140) NOT NULL,
  week_start_date DATE NOT NULL,
  week_end_date DATE NOT NULL,
  revision_number INTEGER NOT NULL DEFAULT 1 CHECK (revision_number >= 1),
  status VARCHAR(20) NOT NULL DEFAULT 'published' CHECK (
    status IN ('draft', 'published', 'archived')
  ),
  counselor_notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_study_plan_week CHECK (week_end_date >= week_start_date)
);

CREATE INDEX IF NOT EXISTS idx_study_plans_student_week
  ON study_plans (student_id, week_start_date DESC);

CREATE TABLE IF NOT EXISTS study_plan_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  study_plan_id UUID NOT NULL REFERENCES study_plans(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  scheduled_date DATE NOT NULL,
  topic VARCHAR(200) NOT NULL,
  planned_minutes INTEGER NOT NULL CHECK (planned_minutes > 0 AND planned_minutes <= 720),
  planned_test_count INTEGER NOT NULL DEFAULT 0 CHECK (planned_test_count >= 0),
  priority VARCHAR(16) NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_study_plan_items_plan_date
  ON study_plan_items (study_plan_id, scheduled_date);

CREATE TABLE IF NOT EXISTS study_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  study_plan_item_id UUID NULL REFERENCES study_plan_items(id) ON DELETE SET NULL,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  study_date DATE NOT NULL,
  actual_minutes INTEGER NOT NULL CHECK (actual_minutes >= 0 AND actual_minutes <= 960),
  completed_test_count INTEGER NOT NULL DEFAULT 0 CHECK (completed_test_count >= 0),
  completion_percentage SMALLINT NOT NULL CHECK (completion_percentage BETWEEN 0 AND 100),
  quality_score SMALLINT NOT NULL CHECK (quality_score BETWEEN 1 AND 5),
  student_note TEXT NULL,
  counselor_feedback TEXT NULL,
  reviewed_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_study_logs_student_date
  ON study_logs (student_id, study_date DESC);
