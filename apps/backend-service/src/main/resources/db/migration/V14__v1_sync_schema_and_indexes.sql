-- ==============================================================================
-- Migration Script: V14__v1_sync_schema_and_indexes.sql
-- V1 spec sync: nullable password_hash for bulk import (FR-22),
-- one-time password reset tokens (FR-23), and portable B-Tree FK indexes
-- (compatible with both PostgreSQL 16 and H2 2.3.232 MODE=PostgreSQL).
-- ==============================================================================

-- 1. Allow NULL password_hash on users for bulk-imported accounts awaiting activation (FR-22)
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

-- 2. One-Time Password Reset & Account Activation Tokens (FR-23)
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(128) NOT NULL UNIQUE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    requested_ip VARCHAR(45),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_password_reset_expires CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id ON password_reset_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires_at ON password_reset_tokens(expires_at);

-- 3. Portable B-Tree Foreign Key Indexes
CREATE INDEX IF NOT EXISTS idx_offline_conflicts_resolved_by ON offline_sync_conflicts(resolved_by);
CREATE INDEX IF NOT EXISTS idx_payroll_periods_unlocked_by ON payroll_periods(unlocked_by);
