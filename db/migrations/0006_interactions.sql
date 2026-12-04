-- NASTARAN CRM Migration 0006: Counseling Calls, Sessions & Parent Interactions

CREATE TABLE IF NOT EXISTS interactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  counselor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  guardian_id UUID NULL REFERENCES guardians(id) ON DELETE SET NULL,
  channel VARCHAR(24) NOT NULL CHECK (
    channel IN ('phone_call', 'in_person', 'online_video', 'parent_meeting')
  ),
  occurred_at TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes >= 0 AND duration_minutes <= 360),
  summary TEXT NOT NULL,
  private_notes TEXT NULL,
  follow_up_date DATE NULL,
  reminder_at TIMESTAMPTZ NULL,
  reminder_dispatched_at TIMESTAMPTZ NULL,
  follow_up_status VARCHAR(20) NOT NULL DEFAULT 'none' CHECK (
    follow_up_status IN ('none', 'pending', 'completed', 'cancelled')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_interactions_student_occurred
  ON interactions (student_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_interactions_pending_followup
  ON interactions (counselor_user_id, follow_up_date)
  WHERE follow_up_status = 'pending';
