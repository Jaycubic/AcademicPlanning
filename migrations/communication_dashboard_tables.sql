-- =============================================================================
-- Migration: Communication Dashboard Tables
-- Run once on the PostgreSQL server BEFORE starting Node.js or Rust services.
-- Schema: app (same schema used by the rest of the system)
-- =============================================================================

-- Enable pgcrypto for gen_random_uuid() — used by Rust seed queries.
-- Safe to run even if already enabled.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- =============================================================================
-- TABLE 1: app.email_configurations
-- Stores admin-configured Gmail / SMTP sender accounts.
-- Multiple accounts can exist; only one is flagged is_default = true.
-- =============================================================================
CREATE TABLE IF NOT EXISTS app.email_configurations (
    id           UUID          PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Friendly label so admins know which account is which (e.g. "Main Sender")
    label        TEXT          NOT NULL,

    -- Gmail address used as the SMTP login / sender
    email_user   TEXT          NOT NULL UNIQUE,

    -- App Password (16-char Gmail App Password — NOT the account password)
    -- For production: consider encrypting with a server-side key
    email_pass   TEXT          NOT NULL,

    -- Display name shown in the email "From:" header
    from_name    TEXT          DEFAULT 'Academic Planning System',

    -- True = this is the active default sender used when no config_id is provided
    is_default   BOOLEAN       NOT NULL DEFAULT FALSE,

    -- Soft-delete flag — false means the account is disabled but logs are kept
    is_active    BOOLEAN       NOT NULL DEFAULT TRUE,

    -- Username of the admin who created this entry
    created_by   TEXT,

    created_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Ensure only one row can be the default at a time (partial unique index)
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_configs_single_default
    ON app.email_configurations (is_default)
    WHERE is_default = TRUE;

-- =============================================================================
-- TABLE 2: app.communication_message_types
-- Lookup table for all supported email types.
-- New types (e.g. "Suspension Warning") can be added via INSERT without code changes.
-- Seeded automatically by the Rust service on first start.
-- =============================================================================
CREATE TABLE IF NOT EXISTS app.communication_message_types (
    id              UUID     PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Machine-readable code used in logs and templates (e.g. AW, AP, LOA)
    code            TEXT     NOT NULL UNIQUE,

    -- Human label shown in the UI dropdown
    label           TEXT     NOT NULL,

    -- Default email subject — supports {{student_name}}, {{batch}} placeholders
    default_subject TEXT,

    -- Full email body template — supports:
    --   {{student_name}}, {{batch}}, {{shortfall_details}}, {{sender_name}}
    default_body    TEXT,

    -- Controls whether this type appears in the composition modal
    is_active       BOOLEAN  NOT NULL DEFAULT TRUE,

    -- Controls display order in the dropdown
    sort_order      INTEGER  NOT NULL DEFAULT 0,

    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- TABLE 3: app.student_communication_logs
-- Permanent institutional audit trail of every email sent.
-- Written by Rust (on send) and read by both Node.js and Rust (for history).
-- =============================================================================
CREATE TABLE IF NOT EXISTS app.student_communication_logs (
    id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Student identifier (matches student_id / roll_no in the audit tables)
    student_id          TEXT        NOT NULL,
    student_name        TEXT        NOT NULL,
    batch               TEXT        NOT NULL,

    -- Which audit snapshot triggered this communication
    snapshot_id         UUID        NOT NULL
        REFERENCES app.audit_snapshots(id) ON DELETE RESTRICT,

    -- FK to communication_message_types.code (TEXT key for readability in logs)
    message_type_code   TEXT        NOT NULL,
    message_type_label  TEXT,

    -- The exact rendered subject/body sent (after all placeholder substitution)
    email_subject       TEXT        NOT NULL,
    email_body          TEXT        NOT NULL,

    -- Whether the shortfall text was injected into this email
    shortfall_included  BOOLEAN     NOT NULL DEFAULT FALSE,
    shortfall_text      TEXT,

    -- Who clicked "Send" (admin username from session)
    sender              TEXT,

    -- Which email_configurations row was used
    email_config_id     UUID
        REFERENCES app.email_configurations(id) ON DELETE SET NULL,

    -- The actual "From:" email address at send time (denormalised for log integrity)
    sender_email        TEXT,

    -- Recipient address
    recipient_email     TEXT        NOT NULL,

    -- pending | sent | failed
    delivery_status     TEXT        NOT NULL DEFAULT 'pending',

    -- Error message if delivery_status = 'failed'
    delivery_error      TEXT,

    -- Timestamp Rust updates this to after SMTP completes (NULL while pending)
    sent_at             TIMESTAMPTZ,

    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for the main query patterns used by the dashboard
CREATE INDEX IF NOT EXISTS idx_comm_logs_student_id
    ON app.student_communication_logs (student_id);

CREATE INDEX IF NOT EXISTS idx_comm_logs_snapshot_id
    ON app.student_communication_logs (snapshot_id);

CREATE INDEX IF NOT EXISTS idx_comm_logs_message_type
    ON app.student_communication_logs (message_type_code);

CREATE INDEX IF NOT EXISTS idx_comm_logs_sent_at
    ON app.student_communication_logs (sent_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_comm_logs_student_sent
    ON app.student_communication_logs (student_id, sent_at DESC NULLS LAST);

-- =============================================================================
-- SEED: Default message types (Rust also seeds these on startup; this covers
-- the case where Node.js starts before Rust for the first time).
-- =============================================================================
INSERT INTO app.communication_message_types
    (id, code, label, default_subject, default_body, is_active, sort_order, created_at, updated_at)
VALUES
(
    gen_random_uuid(), 'AW', 'Academic Warning',
    'Academic Warning Notice — {{student_name}} (Batch {{batch}})',
    E'Dear {{student_name}},\n\nWe are writing to formally inform you that you have been issued an Academic Warning based on the results of your latest academic audit for Batch {{batch}}.\n\nThe following shortfall(s) have been identified:\n\n{{shortfall_details}}\n\nAn Academic Warning is a serious indicator that your academic progress requires immediate attention. We urge you to:\n  • Meet with your academic advisor at the earliest opportunity.\n  • Review your course completion requirements carefully.\n  • Create a concrete remediation plan to address the identified shortfalls.\n\nPlease be aware that continued academic shortfalls may result in further academic actions, including Academic Probation.\n\nThis notice has been issued by: {{sender_name}}\n\nRegards,\nOffice of Academic Planning',
    TRUE, 1, NOW(), NOW()
),
(
    gen_random_uuid(), 'AP', 'Academic Probation',
    'Academic Probation Notice — {{student_name}} (Batch {{batch}})',
    E'Dear {{student_name}},\n\nThis letter formally notifies you that you have been placed on Academic Probation, effective immediately, based on the academic audit conducted for Batch {{batch}}.\n\nThe following critical shortfall(s) were identified:\n\n{{shortfall_details}}\n\nAcademic Probation is a formal academic status indicating that your standing within the institution is at risk. The following conditions now apply:\n  • You must attend a mandatory meeting with your Dean or Head of Department within 5 working days.\n  • A written remediation plan must be submitted within 7 working days.\n  • Failure to comply or show measurable improvement may result in further disciplinary action, including suspension.\n\nThis notice has been issued by: {{sender_name}}\n\nRegards,\nOffice of Academic Planning',
    TRUE, 2, NOW(), NOW()
),
(
    gen_random_uuid(), 'LOA', 'Leave of Absence',
    'Leave of Absence Communication — {{student_name}} (Batch {{batch}})',
    E'Dear {{student_name}},\n\nWe are writing regarding your Leave of Absence status and its potential impact on your academic progression for Batch {{batch}}.\n\n{{shortfall_details}}\n\nPlease note that a Leave of Absence may affect your ability to complete certain academic requirements within the standard timeline. We strongly encourage you to:\n  • Review your academic plan with your advisor before or upon your return.\n  • Confirm reinstatement requirements with the Registrar''s Office.\n  • Ensure all outstanding shortfalls are addressed upon your return.\n\nThis communication has been issued by: {{sender_name}}\n\nRegards,\nOffice of Academic Planning',
    TRUE, 3, NOW(), NOW()
)
ON CONFLICT (code) DO NOTHING;

-- =============================================================================
-- VERIFY: Run these SELECTs to confirm all tables and seed data exist
-- =============================================================================
-- SELECT table_name FROM information_schema.tables
--   WHERE table_schema = 'app'
--   AND table_name IN ('email_configurations','communication_message_types','student_communication_logs');
--
-- SELECT code, label, sort_order FROM app.communication_message_types ORDER BY sort_order;
