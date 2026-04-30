-- Stock Request Management + Audit Request Schema
-- Uses existing users, departments, and items tables.

CREATE TABLE IF NOT EXISTS stock_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    request_no TEXT UNIQUE,
    department TEXT NOT NULL,
    requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'consider', 'approved', 'rejected')),
    reject_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_request_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    request_id UUID NOT NULL REFERENCES stock_requests(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    need_date DATE NOT NULL,
    reason TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS item_usage_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
    request_id UUID REFERENCES stock_requests(id) ON DELETE SET NULL,
    request_item_id UUID UNIQUE REFERENCES stock_request_items(id) ON DELETE SET NULL,
    department TEXT NOT NULL,
    quantity_used INTEGER NOT NULL CHECK (quantity_used > 0),
    usage_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_request (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL CHECK (
        action IN (
            'create_request',
            'update_request',
            'delete_request',
            'approve_request',
            'reject_request',
            'resubmit_request',
            'resubmit_reason',
            'request_note'
        )
    ),
    table_name TEXT NOT NULL,
    record_id UUID,
    old_value JSONB,
    new_value JSONB,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE stock_requests ADD COLUMN IF NOT EXISTS request_no TEXT;

CREATE INDEX IF NOT EXISTS idx_stock_requests_department ON stock_requests(department);
CREATE INDEX IF NOT EXISTS idx_stock_requests_request_no ON stock_requests(request_no);
CREATE INDEX IF NOT EXISTS idx_stock_requests_status ON stock_requests(status);
CREATE INDEX IF NOT EXISTS idx_stock_requests_created_at ON stock_requests(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_request_items_request_id ON stock_request_items(request_id);
CREATE INDEX IF NOT EXISTS idx_stock_request_items_item_id ON stock_request_items(item_id);
CREATE INDEX IF NOT EXISTS idx_item_usage_logs_item_id ON item_usage_logs(item_id);
CREATE INDEX IF NOT EXISTS idx_item_usage_logs_request_id ON item_usage_logs(request_id);
CREATE INDEX IF NOT EXISTS idx_item_usage_logs_department ON item_usage_logs(department);
CREATE INDEX IF NOT EXISTS idx_item_usage_logs_usage_date ON item_usage_logs(usage_date DESC);
CREATE INDEX IF NOT EXISTS idx_audit_request_record ON audit_request(record_id);
CREATE INDEX IF NOT EXISTS idx_audit_request_action ON audit_request(action);
CREATE INDEX IF NOT EXISTS idx_audit_request_timestamp ON audit_request(timestamp DESC);

WITH numbered AS (
        SELECT
                id,
                ('R' || LPAD(ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC)::text, 4, '0')) AS generated_request_no
        FROM stock_requests
)
UPDATE stock_requests s
SET request_no = n.generated_request_no
FROM numbered n
WHERE s.id = n.id
    AND (s.request_no IS NULL OR s.request_no = '');

CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_requests_request_no ON stock_requests(request_no);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'update_updated_at_column') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'update_stock_requests_updated_at') THEN
            CREATE TRIGGER update_stock_requests_updated_at
            BEFORE UPDATE ON stock_requests
            FOR EACH ROW
            EXECUTE PROCEDURE update_updated_at_column();
        END IF;
    END IF;
END $$;
