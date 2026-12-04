-- NASTARAN CRM Migration 0008: Notifications & Database Row-Level Security Policies

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category VARCHAR(32) NOT NULL CHECK (
    category IN ('follow_up', 'study_plan', 'payment_due', 'announcement', 'exam')
  ),
  title_key VARCHAR(120) NOT NULL,
  message_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  action_url VARCHAR(255) NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
  ON notifications (recipient_user_id, created_at DESC)
  WHERE is_read = FALSE;

-- Enable Row-Level Security across all domain tables
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE counselor_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_plan_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE interactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tuition_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

-- Recursion-safe SECURITY DEFINER helper functions for RLS checks
CREATE OR REPLACE FUNCTION rls_is_student_owner(p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM students s
    WHERE s.id = p_student_id
      AND s.user_id::text = current_setting('app.current_user_id', true)
  );
$$;

CREATE OR REPLACE FUNCTION rls_is_counselor_assigned(p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM counselor_assignments ca
    WHERE ca.student_id = p_student_id
      AND ca.counselor_user_id::text = current_setting('app.current_user_id', true)
      AND ca.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION rls_is_guardian_linked(p_student_id UUID, p_require_finance BOOLEAN DEFAULT FALSE)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM student_guardians sg
    INNER JOIN guardians g ON g.id = sg.guardian_id
    WHERE sg.student_id = p_student_id
      AND g.user_id::text = current_setting('app.current_user_id', true)
      AND (NOT p_require_finance OR sg.can_view_finance = TRUE)
  );
$$;

CREATE OR REPLACE FUNCTION rls_is_guardian_owner(p_guardian_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM guardians g
    WHERE g.id = p_guardian_id
      AND g.user_id::text = current_setting('app.current_user_id', true)
  );
$$;

-- Profiles policy: admin full, supervisor non-admin, counselor assigned students, everyone self
DROP POLICY IF EXISTS profiles_isolation ON profiles;
CREATE POLICY profiles_isolation ON profiles
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('admin', 'supervisor')
    OR user_id::text = current_setting('app.current_user_id', true)
    OR (
      current_setting('app.current_role', true) = 'counselor'
      AND EXISTS (
        SELECT 1 FROM students s
        WHERE s.user_id = profiles.user_id
          AND rls_is_counselor_assigned(s.id)
      )
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'admin'
    OR (
      current_setting('app.current_role', true) = 'supervisor'
      AND EXISTS (
        SELECT 1 FROM users u
        WHERE u.id = profiles.user_id
          AND u.role_code IN ('counselor', 'student', 'parent')
      )
    )
    OR user_id::text = current_setting('app.current_user_id', true)
  );

-- Students policy: admin/supervisor full; counselor active assigned only; student self; parent linked child; finance identity read-only
DROP POLICY IF EXISTS students_select_policy ON students;
CREATE POLICY students_select_policy ON students
  FOR SELECT
  USING (
    current_setting('app.current_role', true) IN ('admin', 'supervisor', 'finance')
    OR user_id::text = current_setting('app.current_user_id', true)
    OR (
      current_setting('app.current_role', true) = 'counselor'
      AND rls_is_counselor_assigned(students.id)
    )
    OR (
      current_setting('app.current_role', true) = 'parent'
      AND rls_is_guardian_linked(students.id, FALSE)
    )
  );

DROP POLICY IF EXISTS students_write_policy ON students;
CREATE POLICY students_write_policy ON students
  FOR INSERT
  WITH CHECK (current_setting('app.current_role', true) IN ('admin', 'supervisor'));

DROP POLICY IF EXISTS students_update_policy ON students;
CREATE POLICY students_update_policy ON students
  FOR UPDATE
  USING (current_setting('app.current_role', true) IN ('admin', 'supervisor'))
  WITH CHECK (current_setting('app.current_role', true) IN ('admin', 'supervisor'));

DROP POLICY IF EXISTS students_delete_policy ON students;
CREATE POLICY students_delete_policy ON students
  FOR DELETE
  USING (current_setting('app.current_role', true) = 'admin');

-- Guardians & links
DROP POLICY IF EXISTS guardians_policy ON guardians;
CREATE POLICY guardians_policy ON guardians
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('admin', 'supervisor', 'finance')
    OR user_id::text = current_setting('app.current_user_id', true)
  )
  WITH CHECK (current_setting('app.current_role', true) IN ('admin', 'supervisor'));

DROP POLICY IF EXISTS student_guardians_policy ON student_guardians;
CREATE POLICY student_guardians_policy ON student_guardians
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('admin', 'supervisor', 'finance')
    OR rls_is_guardian_owner(student_guardians.guardian_id)
    OR rls_is_student_owner(student_guardians.student_id)
  )
  WITH CHECK (current_setting('app.current_role', true) IN ('admin', 'supervisor'));

-- Counselor assignments
DROP POLICY IF EXISTS counselor_assignments_policy ON counselor_assignments;
CREATE POLICY counselor_assignments_policy ON counselor_assignments
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('admin', 'supervisor')
    OR counselor_user_id::text = current_setting('app.current_user_id', true)
    OR rls_is_student_owner(counselor_assignments.student_id)
  )
  WITH CHECK (current_setting('app.current_role', true) IN ('admin', 'supervisor'));

-- Study plans & items
DROP POLICY IF EXISTS study_plans_policy ON study_plans;
CREATE POLICY study_plans_policy ON study_plans
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('admin', 'supervisor')
    OR (
      current_setting('app.current_role', true) = 'counselor'
      AND rls_is_counselor_assigned(study_plans.student_id)
    )
    OR rls_is_student_owner(study_plans.student_id)
    OR (
      current_setting('app.current_role', true) = 'parent'
      AND rls_is_guardian_linked(study_plans.student_id, FALSE)
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) IN ('admin', 'supervisor')
    OR (
      current_setting('app.current_role', true) = 'counselor'
      AND rls_is_counselor_assigned(study_plans.student_id)
    )
  );

DROP POLICY IF EXISTS study_plan_items_policy ON study_plan_items;
CREATE POLICY study_plan_items_policy ON study_plan_items
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM study_plans sp WHERE sp.id = study_plan_items.study_plan_id)
  )
  WITH CHECK (
    current_setting('app.current_role', true) IN ('admin', 'supervisor')
    OR (
      current_setting('app.current_role', true) = 'counselor'
      AND EXISTS (
        SELECT 1 FROM study_plans sp
        WHERE sp.id = study_plan_items.study_plan_id
          AND rls_is_counselor_assigned(sp.student_id)
      )
    )
  );

-- Study logs
DROP POLICY IF EXISTS study_logs_policy ON study_logs;
CREATE POLICY study_logs_policy ON study_logs
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('admin', 'supervisor')
    OR (
      current_setting('app.current_role', true) = 'counselor'
      AND rls_is_counselor_assigned(study_logs.student_id)
    )
    OR rls_is_student_owner(study_logs.student_id)
    OR (
      current_setting('app.current_role', true) = 'parent'
      AND rls_is_guardian_linked(study_logs.student_id, FALSE)
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) IN ('admin', 'supervisor')
    OR (
      current_setting('app.current_role', true) = 'counselor'
      AND rls_is_counselor_assigned(study_logs.student_id)
    )
    OR (
      current_setting('app.current_role', true) = 'student'
      AND rls_is_student_owner(study_logs.student_id)
    )
  );

-- Exams & exam scores (finance blocked)
DROP POLICY IF EXISTS exams_policy ON exams;
CREATE POLICY exams_policy ON exams
  FOR ALL
  USING (current_setting('app.current_role', true) IN ('admin', 'supervisor', 'counselor', 'student', 'parent'))
  WITH CHECK (current_setting('app.current_role', true) IN ('admin', 'supervisor'));

DROP POLICY IF EXISTS exam_scores_policy ON exam_scores;
CREATE POLICY exam_scores_policy ON exam_scores
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('admin', 'supervisor')
    OR (
      current_setting('app.current_role', true) = 'counselor'
      AND rls_is_counselor_assigned(exam_scores.student_id)
    )
    OR rls_is_student_owner(exam_scores.student_id)
    OR (
      current_setting('app.current_role', true) = 'parent'
      AND rls_is_guardian_linked(exam_scores.student_id, FALSE)
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) IN ('admin', 'supervisor')
    OR (
      current_setting('app.current_role', true) = 'counselor'
      AND rls_is_counselor_assigned(exam_scores.student_id)
    )
  );

-- Counseling interactions (finance strictly excluded)
DROP POLICY IF EXISTS interactions_policy ON interactions;
CREATE POLICY interactions_policy ON interactions
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('admin', 'supervisor')
    OR (
      current_setting('app.current_role', true) = 'counselor'
      AND rls_is_counselor_assigned(interactions.student_id)
    )
    OR rls_is_student_owner(interactions.student_id)
    OR (
      current_setting('app.current_role', true) = 'parent'
      AND rls_is_guardian_linked(interactions.student_id, FALSE)
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) IN ('admin', 'supervisor')
    OR (
      current_setting('app.current_role', true) = 'counselor'
      AND rls_is_counselor_assigned(interactions.student_id)
    )
  );

-- Financial Isolation: strictly admin, finance, and linked guardian (read-only if can_view_finance = true)
-- Counselor, supervisor, and student have zero access.
DROP POLICY IF EXISTS contracts_policy ON tuition_contracts;
CREATE POLICY contracts_policy ON tuition_contracts
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('admin', 'finance')
    OR (
      current_setting('app.current_role', true) = 'parent'
      AND rls_is_guardian_linked(tuition_contracts.student_id, TRUE)
    )
  )
  WITH CHECK (current_setting('app.current_role', true) IN ('admin', 'finance'));

DROP POLICY IF EXISTS invoices_policy ON invoices;
CREATE POLICY invoices_policy ON invoices
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('admin', 'finance')
    OR (
      current_setting('app.current_role', true) = 'parent'
      AND rls_is_guardian_linked(invoices.student_id, TRUE)
    )
  )
  WITH CHECK (current_setting('app.current_role', true) IN ('admin', 'finance'));

DROP POLICY IF EXISTS payments_policy ON payments;
CREATE POLICY payments_policy ON payments
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('admin', 'finance')
    OR (
      current_setting('app.current_role', true) = 'parent'
      AND EXISTS (
        SELECT 1 FROM invoices i
        WHERE i.id = payments.invoice_id
          AND rls_is_guardian_linked(i.student_id, TRUE)
      )
    )
  )
  WITH CHECK (current_setting('app.current_role', true) IN ('admin', 'finance'));

-- Notifications: recipient-only read/update; staff dispatch via INSERT
DROP POLICY IF EXISTS notifications_policy ON notifications;
DROP POLICY IF EXISTS notifications_select_policy ON notifications;
CREATE POLICY notifications_select_policy ON notifications
  FOR SELECT
  USING (
    recipient_user_id::text = current_setting('app.current_user_id', true)
    OR current_setting('app.current_role', true) = 'admin'
  );

DROP POLICY IF EXISTS notifications_insert_policy ON notifications;
CREATE POLICY notifications_insert_policy ON notifications
  FOR INSERT
  WITH CHECK (
    current_setting('app.current_role', true) IN ('admin', 'supervisor', 'counselor', 'finance')
    OR recipient_user_id::text = current_setting('app.current_user_id', true)
  );

DROP POLICY IF EXISTS notifications_update_policy ON notifications;
CREATE POLICY notifications_update_policy ON notifications
  FOR UPDATE
  USING (
    recipient_user_id::text = current_setting('app.current_user_id', true)
    OR current_setting('app.current_role', true) = 'admin'
  )
  WITH CHECK (
    recipient_user_id::text = current_setting('app.current_user_id', true)
    OR current_setting('app.current_role', true) = 'admin'
  );
