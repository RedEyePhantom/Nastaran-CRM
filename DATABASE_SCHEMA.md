# NASTARAN CRM — Relational Database Schema & ERD

**Database Engine:** PostgreSQL 16  
**ORM / Migration Strategy:** Drizzle ORM + Versioned SQL Migrations (`db/migrations/`)  
**Primary Keys:** `UUID` (`gen_random_uuid()`) across all domain tables  
**Timestamps:** UTC `timestamptz` (`created_at`, `updated_at`, and `deleted_at` for soft-deletable entities)  
**Currency Standard:** Financial amounts stored strictly as integer `bigint` in `IRR` (Iranian Rial) with explicit `currency_code` (`CHAR(3)`, default `'IRR'`).  
**Calendar Standard:** All temporal columns use PostgreSQL `date` or `timestamptz` (Gregorian ISO-8601). Jalali rendering is performed exclusively in the UI presentation layer.

---

## 1. Entity Relationship Diagram (Mermaid)

```mermaid
erDiagram
    users ||--o{ user_sessions : "has"
    users ||--o{ password_reset_tokens : "requests"
    roles ||--o{ users : "assigned_to"
    roles ||--o{ role_permissions : "grants"
    permissions ||--o{ role_permissions : "mapped_in"

    users ||--o| profiles : "extends"
    users ||--o| students : "enrolls_as"
    users ||--o| guardians : "acts_as"

    academic_years ||--o{ students : "enrolls_in"
    grade_levels ||--o{ students : "attends"

    students ||--o{ student_guardians : "linked_via"
    guardians ||--o{ student_guardians : "supervises"

    students ||--o{ counselor_assignments : "assigned_to"
    users ||--o{ counselor_assignments : "counsels"

    students ||--o{ study_plans : "receives"
    users ||--o{ study_plans : "authors"
    study_plans ||--o{ study_plan_items : "contains"
    subjects ||--o{ study_plan_items : "categorizes"

    students ||--o{ study_logs : "submits"
    study_plan_items ||--o{ study_logs : "fulfills"
    subjects ||--o{ study_logs : "logged_for"

    academic_years ||--o{ exams : "contains"
    grade_levels ||--o{ exams : "targets"
    exams ||--o{ exam_scores : "records"
    students ||--o{ exam_scores : "achieves"
    subjects ||--o{ exam_scores : "measured_in"

    students ||--o{ interactions : "participates"
    users ||--o{ interactions : "conducts"
    guardians ||--o{ interactions : "may_attend"

    students ||--o{ tuition_contracts : "signs"
    academic_years ||--o{ tuition_contracts : "covers"
    tuition_contracts ||--o{ invoices : "generates"
    invoices ||--o{ payments : "settled_by"

    users ||--o{ notifications : "receives"
    users ||--o{ audit_logs : "performs"
```

---

## 2. Migration Plan (Implemented Versioned SQL Migrations in `db/migrations/`)

| Migration | Scope | Core Tables & Policies |
| :---: | :--- | :--- |
| `0001_identity_rbac_rls` | Identity, RBAC, sessions, resets, append-only audit & RLS | `roles`, `permissions`, `role_permissions`, `users`, `user_sessions`, `password_reset_tokens`, `audit_logs` |
| `0002_profiles_catalogs` | User profiles, organization settings & academic catalogs | `profiles`, `academic_years`, `grade_levels`, `subjects`, `organization_settings` |
| `0003_students_guardians_assignments` | Students, guardians, parent links & counselor assignments | `students`, `guardians`, `student_guardians`, `counselor_assignments` |
| `0004_study_plans_logs` | Weekly study plans, plan items, and daily study logs | `study_plans`, `study_plan_items`, `study_logs` |
| `0005_exams_scores` | Exams and per-subject / overall exam scores | `exams`, `exam_scores` |
| `0006_interactions` | Counseling calls, sessions, private notes & follow-up reminders | `interactions` |
| `0007_invoices_payments` | Financial contracts, invoices, payments & anti-delete ledger triggers | `tuition_contracts`, `invoices`, `payments` |
| `0008_notifications_and_rls_policies` | Notifications, recursion-safe RLS helper functions & domain RLS policies | `notifications`, `rls_is_*` functions, table RLS policies |

> **Implementation Files:** `db/migrations/0001`–`0008`, Drizzle ORM schema in `server/db/schema.ts`, checksum-verified migration runner in `server/db/migrator.ts`, and actor-scoped transactional services in `server/modules/core/coreDataService.ts`.

---

## 3. Detailed Table Specifications

### 3.1 Identity, RBAC & Sessions (`0001_identity_rbac`)

#### `roles`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, default `gen_random_uuid()` | |
| `code` | `varchar(40)` | UNIQUE, NOT NULL | `super_admin`, `executive_manager`, `supervisor`, `counselor`, `student`, `parent`, `finance_operator` |
| `display_key` | `varchar(80)` | NOT NULL | i18n lookup key |
| `theme_key` | `varchar(30)` | NOT NULL | `admin`, `counselor`, `student`, `parent`, `finance` |
| `is_system` | `boolean` | NOT NULL, default `true` | Prevents accidental deletion |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `permissions`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `code` | `varchar(80)` | UNIQUE, NOT NULL | e.g., `students:read`, `finance:write`, `audit:read` |
| `module` | `varchar(40)` | NOT NULL | |
| `description_key` | `varchar(120)` | NOT NULL | |

#### `role_permissions`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `role_id` | `uuid` | FK -> `roles(id)` ON DELETE CASCADE | Composite PK `(role_id, permission_id)` |
| `permission_id` | `uuid` | FK -> `permissions(id)` ON DELETE CASCADE | |

#### `users`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `role_id` | `uuid` | FK -> `roles(id)` NOT NULL | |
| `username` | `varchar(64)` | UNIQUE, NOT NULL | Normalized lowercase ASCII |
| `email` | `varchar(255)` | UNIQUE, NULL | Optional for students |
| `phone` | `varchar(20)` | UNIQUE, NOT NULL | E.164 format (`+989...`) |
| `password_hash` | `text` | NOT NULL | Argon2id PHC string |
| `first_name` | `varchar(100)` | NOT NULL | |
| `last_name` | `varchar(100)` | NOT NULL | |
| `avatar_path` | `text` | NULL | Internal safe storage key |
| `status` | `varchar(20)` | NOT NULL, CHECK IN (`'active'`, `'suspended'`, `'locked'`) | |
| `failed_login_count` | `integer` | NOT NULL, default `0` | |
| `locked_until` | `timestamptz` | NULL | Brute-force lockout timestamp |
| `last_login_at` | `timestamptz` | NULL | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, default `now()` | |
| `deleted_at` | `timestamptz` | NULL | Soft delete |

**Indexes:** `idx_users_role_status (role_id, status)`, `idx_users_phone (phone)`

#### `user_sessions`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `user_id` | `uuid` | FK -> `users(id)` ON DELETE CASCADE | |
| `token_hash` | `char(64)` | UNIQUE, NOT NULL | SHA-256 of opaque random session token |
| `csrf_token_hash` | `char(64)` | NOT NULL | Session-bound CSRF token digest |
| `ip_address` | `inet` | NULL | |
| `user_agent` | `text` | NULL | |
| `expires_at` | `timestamptz` | NOT NULL | |
| `revoked_at` | `timestamptz` | NULL | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

**Indexes:** `idx_sessions_user_active (user_id, expires_at) WHERE revoked_at IS NULL`

#### `password_reset_tokens`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `user_id` | `uuid` | FK -> `users(id)` ON DELETE CASCADE | |
| `token_hash` | `char(64)` | UNIQUE, NOT NULL | Single-use hashed reset token |
| `expires_at` | `timestamptz` | NOT NULL | 15-minute TTL |
| `used_at` | `timestamptz` | NULL | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

---

### 3.2 Organization & Academic Catalogs (`0002_organization_catalogs`)

#### `organization_settings`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | Singleton configuration row |
| `brand_name` | `varchar(120)` | NOT NULL | Stored via admin settings |
| `logo_path` | `text` | NULL | |
| `active_academic_year_id` | `uuid` | NULL | |
| `default_currency` | `char(3)` | NOT NULL, default `'IRR'` | |
| `backup_retention_days` | `integer` | NOT NULL, default `30`, CHECK > 0 | |
| `session_ttl_minutes` | `integer` | NOT NULL, default `480`, CHECK >= 15 | |
| `updated_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `academic_years`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `code` | `varchar(20)` | UNIQUE, NOT NULL | e.g., `1405-1406` |
| `start_date` | `date` | NOT NULL | Gregorian ISO date |
| `end_date` | `date` | NOT NULL, CHECK (`end_date > start_date`) | |
| `is_active` | `boolean` | NOT NULL, default `false` | |

#### `grade_levels`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `code` | `varchar(30)` | UNIQUE, NOT NULL | e.g., `grade_10`, `grade_11`, `grade_12`, `graduate` |
| `track` | `varchar(30)` | NOT NULL | `math_physics`, `experimental_science`, `humanities`, `general` |
| `sort_order` | `integer` | NOT NULL | |

#### `subjects`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `code` | `varchar(50)` | UNIQUE, NOT NULL | e.g., `mathematics`, `physics`, `biology`, `persian_lit` |
| `track` | `varchar(30)` | NOT NULL | |
| `is_specialized` | `boolean` | NOT NULL, default `true` | |
| `is_active` | `boolean` | NOT NULL, default `true` | |

---

### 3.3 Profiles, Guardians, Assignments & Documents (`0003_profiles_relationships`)

#### `counselors`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `user_id` | `uuid` | UNIQUE, FK -> `users(id)` ON DELETE RESTRICT | |
| `specialty_track` | `varchar(30)` | NOT NULL | |
| `max_capacity` | `integer` | NOT NULL, default `25`, CHECK > 0 | |
| `bio` | `text` | NULL | |
| `hire_date` | `date` | NOT NULL | |
| `is_accepting_students` | `boolean` | NOT NULL, default `true` | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `deleted_at` | `timestamptz` | NULL | |

#### `students`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `user_id` | `uuid` | UNIQUE, FK -> `users(id)` ON DELETE RESTRICT | |
| `student_code` | `varchar(24)` | UNIQUE, NOT NULL | Institutional ID |
| `national_id` | `varchar(10)` | UNIQUE, NULL | Validated 10-digit code |
| `academic_year_id` | `uuid` | FK -> `academic_years(id)` NOT NULL | |
| `grade_level_id` | `uuid` | FK -> `grade_levels(id)` NOT NULL | |
| `school_name` | `varchar(150)` | NULL | |
| `target_major` | `varchar(120)` | NULL | |
| `enrollment_status` | `varchar(20)` | NOT NULL, CHECK IN (`'active'`, `'paused'`, `'graduated'`, `'withdrawn'`) | |
| `daily_study_goal_minutes` | `integer` | NOT NULL, default `360`, CHECK >= 0 | |
| `enrollment_date` | `date` | NOT NULL | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, default `now()` | |
| `deleted_at` | `timestamptz` | NULL | |

**Indexes:** `idx_students_status_grade (enrollment_status, grade_level_id) WHERE deleted_at IS NULL`

#### `guardians`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `user_id` | `uuid` | UNIQUE, FK -> `users(id)` ON DELETE RESTRICT | |
| `national_id` | `varchar(10)` | UNIQUE, NULL | |
| `occupation` | `varchar(120)` | NULL | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `deleted_at` | `timestamptz` | NULL | |

#### `student_guardians`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `student_id` | `uuid` | FK -> `students(id)` ON DELETE CASCADE | Composite PK `(student_id, guardian_id)` |
| `guardian_id` | `uuid` | FK -> `guardians(id)` ON DELETE CASCADE | |
| `relationship_type` | `varchar(20)` | NOT NULL, CHECK IN (`'father'`, `'mother'`, `'legal_guardian'`) | |
| `is_primary_contact` | `boolean` | NOT NULL, default `false` | |
| `can_view_finance` | `boolean` | NOT NULL, default `true` | |

#### `counselor_assignments`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `student_id` | `uuid` | FK -> `students(id)` NOT NULL | |
| `counselor_id` | `uuid` | FK -> `counselors(id)` NOT NULL | |
| `assigned_by_user_id` | `uuid` | FK -> `users(id)` NOT NULL | |
| `assigned_at` | `timestamptz` | NOT NULL, default `now()` | |
| `unassigned_at` | `timestamptz` | NULL | Historical auditability |
| `is_active` | `boolean` | NOT NULL, default `true` | |
| `notes` | `text` | NULL | |

**Unique Constraint:** Partial unique index `uq_active_student_counselor ON counselor_assignments(student_id) WHERE is_active = true` (guarantees one primary active counselor per student).

#### `student_documents`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `student_id` | `uuid` | FK -> `students(id)` ON DELETE CASCADE | |
| `uploaded_by_user_id` | `uuid` | FK -> `users(id)` NOT NULL | |
| `document_type` | `varchar(40)` | NOT NULL | `transcript`, `id_card`, `contract_scan`, `other` |
| `original_filename` | `varchar(255)` | NOT NULL | Sanitized display name |
| `storage_key` | `text` | UNIQUE, NOT NULL | UUID filename outside webroot |
| `mime_type` | `varchar(80)` | NOT NULL | Verified via magic bytes |
| `size_bytes` | `integer` | NOT NULL, CHECK > 0 AND <= 10485760 | Max 10MB |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `deleted_at` | `timestamptz` | NULL | |

---

### 3.4 Educational Planning & Study Logs (`0004_educational_planning`)

#### `study_plans`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `student_id` | `uuid` | FK -> `students(id)` NOT NULL | |
| `counselor_id` | `uuid` | FK -> `counselors(id)` NOT NULL | |
| `title` | `varchar(140)` | NOT NULL | |
| `week_start_date` | `date` | NOT NULL | Saturday-aligned in UI |
| `week_end_date` | `date` | NOT NULL, CHECK (`week_end_date >= week_start_date`) | |
| `revision_number` | `integer` | NOT NULL, default `1` | |
| `status` | `varchar(20)` | NOT NULL, CHECK IN (`'draft'`, `'published'`, `'archived'`) | |
| `counselor_notes` | `text` | NULL | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, default `now()` | |

**Indexes:** `idx_study_plans_student_week (student_id, week_start_date DESC)`

#### `study_plan_items`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `study_plan_id` | `uuid` | FK -> `study_plans(id)` ON DELETE CASCADE | |
| `subject_id` | `uuid` | FK -> `subjects(id)` NOT NULL | |
| `scheduled_date` | `date` | NOT NULL | |
| `topic` | `varchar(200)` | NOT NULL | |
| `planned_minutes` | `integer` | NOT NULL, CHECK (`planned_minutes > 0 AND planned_minutes <= 720`) | |
| `planned_test_count` | `integer` | NOT NULL, default `0`, CHECK >= 0 | |
| `priority` | `varchar(15)` | NOT NULL, default `'normal'`, CHECK IN (`'low'`, `'normal'`, `'high'`) | |
| `sort_order` | `integer` | NOT NULL, default `0` | |

#### `study_logs`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `student_id` | `uuid` | FK -> `students(id)` NOT NULL | |
| `study_plan_item_id` | `uuid` | FK -> `study_plan_items(id)` NULL | Allows ad-hoc extra study logs |
| `subject_id` | `uuid` | FK -> `subjects(id)` NOT NULL | |
| `study_date` | `date` | NOT NULL | |
| `actual_minutes` | `integer` | NOT NULL, CHECK (`actual_minutes >= 0 AND actual_minutes <= 960`) | |
| `completed_test_count` | `integer` | NOT NULL, default `0`, CHECK >= 0 | |
| `completion_percentage` | `smallint` | NOT NULL, CHECK (`completion_percentage BETWEEN 0 AND 100`) | |
| `quality_score` | `smallint` | NOT NULL, CHECK (`quality_score BETWEEN 1 AND 5`) | |
| `student_note` | `text` | NULL | |
| `counselor_feedback` | `text` | NULL | |
| `reviewed_by_counselor_id` | `uuid` | FK -> `counselors(id)` NULL | |
| `reviewed_at` | `timestamptz` | NULL | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

**Indexes:** `idx_study_logs_student_date (student_id, study_date DESC)`

---

### 3.5 Exams & Score Analytics (`0005_exams_analytics`)

#### `exams`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `academic_year_id` | `uuid` | FK -> `academic_years(id)` NOT NULL | |
| `grade_level_id` | `uuid` | FK -> `grade_levels(id)` NOT NULL | |
| `title` | `varchar(160)` | NOT NULL | |
| `exam_provider` | `varchar(80)` | NULL | |
| `exam_date` | `date` | NOT NULL | |
| `max_t_score` | `integer` | NOT NULL, default `10000` | |
| `created_by_user_id` | `uuid` | FK -> `users(id)` NOT NULL | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `exam_results`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `exam_id` | `uuid` | FK -> `exams(id)` ON DELETE CASCADE | |
| `student_id` | `uuid` | FK -> `students(id)` NOT NULL | |
| `total_t_score` | `integer` | NULL, CHECK >= 0 | `taraz` equivalent |
| `overall_percentage` | `numeric(5,2)` | NULL, CHECK (`overall_percentage BETWEEN -33.33 AND 100.00`) | Supports negative marking |
| `cohort_rank` | `integer` | NULL, CHECK > 0 | |
| `national_rank` | `integer` | NULL, CHECK > 0 | |
| `counselor_analysis` | `text` | NULL | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

**Unique Constraint:** `uq_exam_student (exam_id, student_id)`

#### `exam_subject_scores`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `exam_result_id` | `uuid` | FK -> `exam_results(id)` ON DELETE CASCADE | |
| `subject_id` | `uuid` | FK -> `subjects(id)` NOT NULL | |
| `correct_count` | `integer` | NOT NULL, default `0`, CHECK >= 0 | |
| `wrong_count` | `integer` | NOT NULL, default `0`, CHECK >= 0 | |
| `blank_count` | `integer` | NOT NULL, default `0`, CHECK >= 0 | |
| `percentage` | `numeric(5,2)` | NOT NULL, CHECK (`percentage BETWEEN -33.33 AND 100.00`) | |
| `subject_t_score` | `integer` | NULL, CHECK >= 0 | |
| `is_weak_subject` | `boolean` | NOT NULL, default `false` | Computed or flagged |

**Unique Constraint:** `uq_exam_result_subject (exam_result_id, subject_id)`

---

### 3.6 Calls & Counseling Sessions (`0006_counseling_calls`)

#### `counseling_sessions`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `student_id` | `uuid` | FK -> `students(id)` NOT NULL | |
| `counselor_id` | `uuid` | FK -> `counselors(id)` NOT NULL | |
| `guardian_id` | `uuid` | FK -> `guardians(id)` NULL | Set for parent meetings |
| `channel` | `varchar(25)` | NOT NULL, CHECK IN (`'phone_call'`, `'in_person'`, `'online_video'`, `'parent_meeting'`) | |
| `occurred_at` | `timestamptz` | NOT NULL | |
| `duration_minutes` | `integer` | NOT NULL, CHECK >= 0 | |
| `summary` | `text` | NOT NULL | Visible to student/parent |
| `private_notes` | `text` | NULL | Counselor/supervisor only |
| `follow_up_date` | `date` | NULL | |
| `reminder_at` | `timestamptz` | NULL | Scheduled notification trigger time |
| `reminder_dispatched_at` | `timestamptz` | NULL | Idempotency marker for reminder worker |
| `follow_up_status` | `varchar(20)` | NOT NULL, default `'none'`, CHECK IN (`'none'`, `'pending'`, `'completed'`, `'cancelled'`) | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, default `now()` | |

**Indexes:** `idx_counseling_followup (counselor_id, follow_up_date) WHERE follow_up_status = 'pending'`

---

### 3.7 Financial Management (`0007_finance_isolation`)

#### `tuition_contracts`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `contract_number` | `varchar(32)` | UNIQUE, NOT NULL | |
| `student_id` | `uuid` | FK -> `students(id)` NOT NULL | |
| `academic_year_id` | `uuid` | FK -> `academic_years(id)` NOT NULL | |
| `total_amount` | `bigint` | NOT NULL, CHECK > 0 | Integer IRR |
| `discount_amount` | `bigint` | NOT NULL, default `0`, CHECK >= 0 | Integer IRR |
| `currency_code` | `char(3)` | NOT NULL, default `'IRR'` | |
| `signed_date` | `date` | NOT NULL | |
| `status` | `varchar(20)` | NOT NULL, CHECK IN (`'active'`, `'completed'`, `'cancelled'`) | |
| `created_by_user_id` | `uuid` | FK -> `users(id)` NOT NULL | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `invoices`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `invoice_number` | `varchar(32)` | UNIQUE, NOT NULL | |
| `contract_id` | `uuid` | FK -> `tuition_contracts(id)` NOT NULL | |
| `student_id` | `uuid` | FK -> `students(id)` NOT NULL | |
| `total_due` | `bigint` | NOT NULL, CHECK > 0 | |
| `currency_code` | `char(3)` | NOT NULL, default `'IRR'` | |
| `issued_date` | `date` | NOT NULL | |
| `due_date` | `date` | NOT NULL | |
| `status` | `varchar(20)` | NOT NULL, CHECK IN (`'unpaid'`, `'partial'`, `'paid'`, `'overdue'`, `'void'`) | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `invoice_installments`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `invoice_id` | `uuid` | FK -> `invoices(id)` ON DELETE CASCADE | |
| `installment_number` | `smallint` | NOT NULL, CHECK > 0 | |
| `amount_due` | `bigint` | NOT NULL, CHECK > 0 | |
| `due_date` | `date` | NOT NULL | |
| `status` | `varchar(20)` | NOT NULL, CHECK IN (`'pending'`, `'paid'`, `'overdue'`) | |

**Unique Constraint:** `uq_invoice_installment_num (invoice_id, installment_number)`

#### `payments`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `invoice_id` | `uuid` | FK -> `invoices(id)` NOT NULL | |
| `installment_id` | `uuid` | FK -> `invoice_installments(id)` NULL | |
| `amount_paid` | `bigint` | NOT NULL, CHECK > 0 | Integer IRR |
| `currency_code` | `char(3)` | NOT NULL, default `'IRR'` | |
| `payment_method` | `varchar(25)` | NOT NULL, CHECK IN (`'card_to_card'`, `'pos'`, `'bank_transfer'`, `'gateway'`, `'cash'`) | |
| `tracking_code` | `varchar(64)` | UNIQUE, NOT NULL | Bank reference / tracking code |
| `status` | `varchar(20)` | NOT NULL, default `'confirmed'`, CHECK IN (`'confirmed'`, `'reversed'`) | Immutable ledger: corrections use reversal + new entry |
| `paid_at` | `timestamptz` | NOT NULL | |
| `recorded_by_user_id` | `uuid` | FK -> `users(id)` NOT NULL | |
| `notes` | `text` | NULL | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

---

### 3.8 Notifications & Audit Logs (`0008_notifications_audit`)

#### `notifications`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `recipient_user_id` | `uuid` | FK -> `users(id)` ON DELETE CASCADE | |
| `category` | `varchar(30)` | NOT NULL | `follow_up`, `study_plan`, `payment_due`, `announcement`, `exam` |
| `title_key` | `varchar(120)` | NOT NULL | |
| `message_payload` | `jsonb` | NOT NULL, default `'{}'` | Structured params for i18n formatting |
| `action_url` | `varchar(255)` | NULL | Internal route |
| `is_read` | `boolean` | NOT NULL, default `false` | |
| `read_at` | `timestamptz` | NULL | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

**Indexes:** `idx_notifications_recipient_unread (recipient_user_id, created_at DESC) WHERE is_read = false`

#### `audit_logs`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK | |
| `actor_user_id` | `uuid` | FK -> `users(id)` NULL | Null for anonymous failed logins |
| `action` | `varchar(60)` | NOT NULL | e.g., `auth.login.failed`, `student.created`, `payment.recorded` |
| `target_entity` | `varchar(60)` | NOT NULL | Table/domain entity name |
| `target_record_id` | `uuid` | NULL | |
| `correlation_id` | `uuid` | NOT NULL | Ties to HTTP request ID |
| `ip_address` | `inet` | NULL | |
| `metadata` | `jsonb` | NOT NULL, default `'{}'` | Redacted diffs/context; NEVER stores passwords or tokens |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | Append-only; no UPDATE/DELETE privileges for app role |

**Indexes:** `idx_audit_created (created_at DESC)`, `idx_audit_actor (actor_user_id, created_at DESC)`, `idx_audit_entity (target_entity, target_record_id)`
