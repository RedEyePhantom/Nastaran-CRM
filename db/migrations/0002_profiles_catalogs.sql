-- NASTARAN CRM Migration 0002: Profiles & Academic Catalogs

CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  national_id VARCHAR(10) UNIQUE NULL CHECK (national_id IS NULL OR national_id ~ '^[0-9]{10}$'),
  avatar_path TEXT NULL,
  specialty_track VARCHAR(40) NULL CHECK (
    specialty_track IS NULL OR specialty_track IN ('math_physics', 'experimental_science', 'humanities', 'general')
  ),
  max_capacity INTEGER NULL CHECK (max_capacity IS NULL OR max_capacity > 0),
  bio TEXT NULL,
  preferred_currency CHAR(3) NOT NULL DEFAULT 'IRT' CHECK (preferred_currency IN ('IRR', 'IRT')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_profiles_user_id ON profiles (user_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS academic_years (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(20) NOT NULL UNIQUE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_academic_year_dates CHECK (end_date > start_date)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_academic_year ON academic_years (is_active) WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS grade_levels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) NOT NULL UNIQUE,
  track VARCHAR(32) NOT NULL CHECK (track IN ('math_physics', 'experimental_science', 'humanities', 'general')),
  sort_order INTEGER NOT NULL CHECK (sort_order >= 0)
);

CREATE TABLE IF NOT EXISTS subjects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(48) NOT NULL UNIQUE,
  track VARCHAR(32) NOT NULL CHECK (track IN ('math_physics', 'experimental_science', 'humanities', 'general')),
  is_specialized BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS organization_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_name VARCHAR(120) NOT NULL,
  active_academic_year_id UUID NULL REFERENCES academic_years(id) ON DELETE SET NULL,
  default_currency CHAR(3) NOT NULL DEFAULT 'IRR' CHECK (default_currency IN ('IRR', 'IRT')),
  session_ttl_minutes INTEGER NOT NULL DEFAULT 480 CHECK (session_ttl_minutes >= 15 AND session_ttl_minutes <= 10080),
  backup_retention_days INTEGER NOT NULL DEFAULT 30 CHECK (backup_retention_days > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
