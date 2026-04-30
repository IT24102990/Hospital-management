-- Add settings table for future budget reminder automation

CREATE TABLE IF NOT EXISTS future_budget_reminder_settings (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    reminder_day INTEGER NOT NULL DEFAULT 1 CHECK (reminder_day BETWEEN 1 AND 31),
    reminder_hour INTEGER NOT NULL DEFAULT 9 CHECK (reminder_hour BETWEEN 0 AND 23),
    reminder_minute INTEGER NOT NULL DEFAULT 0 CHECK (reminder_minute BETWEEN 0 AND 59),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_auto_sent_date DATE,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO future_budget_reminder_settings (id, reminder_day, reminder_hour, reminder_minute, enabled)
VALUES (1, 1, 9, 0, TRUE)
ON CONFLICT (id) DO NOTHING;

-- Add columns if table already exists (backward compatibility)
ALTER TABLE IF EXISTS future_budget_reminder_settings
    ADD COLUMN IF NOT EXISTS reminder_hour INTEGER DEFAULT 9 CHECK (reminder_hour BETWEEN 0 AND 23),
    ADD COLUMN IF NOT EXISTS reminder_minute INTEGER DEFAULT 0 CHECK (reminder_minute BETWEEN 0 AND 59),
    ADD COLUMN IF NOT EXISTS last_auto_sent_date DATE;

-- Migrate old last_auto_sent_month to last_auto_sent_date if needed
UPDATE future_budget_reminder_settings
SET last_auto_sent_date = (CURRENT_DATE - INTERVAL '1 day')::DATE
WHERE last_auto_sent_date IS NULL AND id = 1;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'update_updated_at_column') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'update_future_budget_reminder_settings_updated_at') THEN
            CREATE TRIGGER update_future_budget_reminder_settings_updated_at
            BEFORE UPDATE ON future_budget_reminder_settings
            FOR EACH ROW
            EXECUTE PROCEDURE update_updated_at_column();
        END IF;
    END IF;
END $$;
