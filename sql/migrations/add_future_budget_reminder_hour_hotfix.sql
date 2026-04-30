-- Hotfix: ensure reminder scheduling columns exist on legacy databases
-- Some environments created this table before reminder_hour/reminder_minute were introduced.

ALTER TABLE IF EXISTS future_budget_reminder_settings
    ADD COLUMN IF NOT EXISTS reminder_hour INTEGER,
    ADD COLUMN IF NOT EXISTS reminder_minute INTEGER,
    ADD COLUMN IF NOT EXISTS last_auto_sent_date DATE;

UPDATE future_budget_reminder_settings
SET reminder_hour = COALESCE(reminder_hour, 9),
    reminder_minute = COALESCE(reminder_minute, 0)
WHERE reminder_hour IS NULL OR reminder_minute IS NULL;

ALTER TABLE IF EXISTS future_budget_reminder_settings
    ALTER COLUMN reminder_hour SET DEFAULT 9,
    ALTER COLUMN reminder_minute SET DEFAULT 0,
    ALTER COLUMN reminder_hour SET NOT NULL,
    ALTER COLUMN reminder_minute SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'future_budget_reminder_settings_reminder_hour_check'
    ) THEN
        ALTER TABLE future_budget_reminder_settings
            ADD CONSTRAINT future_budget_reminder_settings_reminder_hour_check
            CHECK (reminder_hour BETWEEN 0 AND 23);
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'future_budget_reminder_settings_reminder_minute_check'
    ) THEN
        ALTER TABLE future_budget_reminder_settings
            ADD CONSTRAINT future_budget_reminder_settings_reminder_minute_check
            CHECK (reminder_minute BETWEEN 0 AND 59);
    END IF;
END $$;
