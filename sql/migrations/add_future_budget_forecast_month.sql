ALTER TABLE IF EXISTS public.future_budget
    ADD COLUMN IF NOT EXISTS forecast_month DATE;

CREATE INDEX IF NOT EXISTS idx_future_budget_forecast_month ON future_budget(forecast_month);