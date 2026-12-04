-- NASTARAN CRM Migration 0005: Exams & Exam Scores

CREATE TABLE IF NOT EXISTS exams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  grade_level_id UUID NOT NULL REFERENCES grade_levels(id) ON DELETE RESTRICT,
  title VARCHAR(160) NOT NULL,
  exam_provider VARCHAR(80) NULL,
  exam_date DATE NOT NULL,
  max_t_score INTEGER NOT NULL DEFAULT 10000 CHECK (max_t_score > 0),
  created_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_exams_year_date ON exams (academic_year_id, exam_date DESC);

CREATE TABLE IF NOT EXISTS exam_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  subject_id UUID NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  correct_count INTEGER NOT NULL DEFAULT 0 CHECK (correct_count >= 0),
  wrong_count INTEGER NOT NULL DEFAULT 0 CHECK (wrong_count >= 0),
  blank_count INTEGER NOT NULL DEFAULT 0 CHECK (blank_count >= 0),
  percentage NUMERIC(5, 2) NOT NULL CHECK (percentage BETWEEN -33.33 AND 100.00),
  t_score INTEGER NULL CHECK (t_score IS NULL OR t_score >= 0),
  cohort_rank INTEGER NULL CHECK (cohort_rank IS NULL OR cohort_rank > 0),
  national_rank INTEGER NULL CHECK (national_rank IS NULL OR national_rank > 0),
  is_weak_subject BOOLEAN NOT NULL DEFAULT FALSE,
  counselor_analysis TEXT NULL,
  recorded_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_exam_student_overall
  ON exam_scores (exam_id, student_id)
  WHERE subject_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_exam_student_subject
  ON exam_scores (exam_id, student_id, subject_id)
  WHERE subject_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_exam_scores_student ON exam_scores (student_id, exam_id);
