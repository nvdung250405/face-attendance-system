-- ==============================================================================
-- Rollback Script: U14__rollback_v1_sync_schema.sql
-- Reverses V14__v1_sync_schema_and_indexes.sql.
-- Note: Before executing on a populated database, ensure no rows in users have
-- password_hash IS NULL.
-- ==============================================================================

DROP INDEX IF EXISTS idx_payroll_periods_unlocked_by;
DROP INDEX IF EXISTS idx_offline_conflicts_resolved_by;
DROP INDEX IF EXISTS idx_password_reset_tokens_expires_at;
DROP INDEX IF EXISTS idx_password_reset_tokens_user_id;
DROP TABLE IF EXISTS password_reset_tokens;

ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL;
