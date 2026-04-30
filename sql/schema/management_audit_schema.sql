-- Audit table for Supplier / Item / Quotation management modules

CREATE TABLE IF NOT EXISTS management_audit_logs (
    id BIGSERIAL PRIMARY KEY,
    module_name TEXT NOT NULL CHECK (module_name IN ('supplier', 'item', 'quotation', 'budget')),
    entity_id UUID,
    action TEXT NOT NULL CHECK (action IN ('CREATE', 'UPDATE', 'DELETE', 'STATUS_CHANGE', 'GENERATE', 'DISCARD', 'APPROVE')),
    description TEXT NOT NULL,
    performed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    metadata JSONB,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_management_audit_module ON management_audit_logs(module_name);
CREATE INDEX IF NOT EXISTS idx_management_audit_entity ON management_audit_logs(entity_id);
CREATE INDEX IF NOT EXISTS idx_management_audit_timestamp ON management_audit_logs(timestamp DESC);
