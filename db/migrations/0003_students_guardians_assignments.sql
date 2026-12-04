-- NASTARAN CRM Migration 0003: Students, Guardians & Counselor Assignments

CREATE TABLE IF NOT EXISTS students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  student_code VARCHAR(24) NOT NULL UNIQUE,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  grade_level_id UUID NOT NULL REFERENCES grade_levels(id) ON DELETE RESTRICT,
  school_name VARCHAR(150) NULL,
  target_major VARCHAR(120) NULL,
  enrollment_status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (
    enrollment_status IN ('active', 'paused', 'graduated', 'withdrawn')
  ),
  daily_study_goal_minutes INTEGER NOT NULL DEFAULT 360 CHECK (
    daily_study_goal_minutes >= 0 AND daily_study_goal_minutes <= 960
  ),
  enrollment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_students_status_grade ON students (enrollment_status, grade_level_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS guardians (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  occupation VARCHAR(120) NULL,
  emergency_phone VARCHAR(20) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS student_guardians (
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  guardian_id UUID NOT NULL REFERENCES guardians(id) ON DELETE CASCADE,
  relationship_type VARCHAR(24) NOT NULL CHECK (
    relationship_type IN ('father', 'mother', 'legal_guardian')
  ),
  is_primary_contact BOOLEAN NOT NULL DEFAULT FALSE,
  can_view_finance BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (student_id, guardian_id)
);

CREATE INDEX IF NOT EXISTS idx_student_guardians_guardian ON student_guardians (guardian_id);

CREATE TABLE IF NOT EXISTS counselor_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  counselor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  unassigned_at TIMESTAMPTZ NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT NULL,
  CONSTRAINT chk_assignment_dates CHECK (unassigned_at IS NULL OR unassigned_at >= assigned_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_student_counselor
  ON counselor_assignments (student_id)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_counselor_assignments_counselor
  ON counselor_assignments (counselor_user_id)
  WHERE is_active = TRUE;
