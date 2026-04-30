-- Future budget table for next 2 months projection

CREATE TABLE IF NOT EXISTS future_budget (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
    predicted_quantity INTEGER NOT NULL DEFAULT 0 CHECK (predicted_quantity >= 0),
    current_stock INTEGER NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
    required_quantity INTEGER NOT NULL DEFAULT 0 CHECK (required_quantity >= 0),
    unit_price NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
    total_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_price >= 0),
    supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
    forecast_month DATE,
    modified_reason TEXT,
    status TEXT DEFAULT 'Generated',
    approved_date DATE,                        -- date when admin approved the budget
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_future_budget_item_id ON future_budget(item_id);
CREATE INDEX IF NOT EXISTS idx_future_budget_supplier_id ON future_budget(supplier_id);
CREATE INDEX IF NOT EXISTS idx_future_budget_forecast_month ON future_budget(forecast_month);
CREATE INDEX IF NOT EXISTS idx_future_budget_created_at ON future_budget(created_at DESC);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'update_updated_at_column') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'update_future_budget_updated_at') THEN
            CREATE TRIGGER update_future_budget_updated_at
            BEFORE UPDATE ON future_budget
            FOR EACH ROW
            EXECUTE PROCEDURE update_updated_at_column();
        END IF;
    END IF;
END $$;

-- ============================================================
-- Compatibility Patch: Add approved_date column if not exists
-- ============================================================
ALTER TABLE IF EXISTS public.future_budget
    ADD COLUMN IF NOT EXISTS approved_date DATE;

ALTER TABLE IF EXISTS public.future_budget
    ADD COLUMN IF NOT EXISTS forecast_month DATE;

-- ============================================================
-- Future budget reminder scheduler settings (single-row table)
-- ============================================================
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
