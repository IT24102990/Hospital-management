-- Hospital Inventory System - Purchase Order Management Schema
-- Depends on: schema.sql (users), future_budget_schema.sql, supplier_quotation_schema.sql

-- ============================================================
-- 0. Drop existing objects to allow clean re-run
--    Drop tables first (CASCADE removes their triggers too),
--    then functions, sequence, and types.
-- ============================================================

DROP TABLE IF EXISTS purchase_order_audit_logs CASCADE;
DROP TABLE IF EXISTS purchase_order_items      CASCADE;
DROP TABLE IF EXISTS purchase_orders           CASCADE;
DROP TABLE IF EXISTS received_item_barcodes    CASCADE;

DROP FUNCTION IF EXISTS set_po_number()      CASCADE;
DROP FUNCTION IF EXISTS generate_po_number() CASCADE;
DROP FUNCTION IF EXISTS update_po_total()    CASCADE;

DROP SEQUENCE IF EXISTS purchase_order_seq;

DROP TYPE IF EXISTS purchase_order_action CASCADE;
DROP TYPE IF EXISTS purchase_order_status CASCADE;

-- ============================================================
-- 1. Enums
-- ============================================================

CREATE TYPE purchase_order_status AS ENUM ('Draft', 'Pending', 'Approved', 'Sent', 'Rejected', 'Received', 'Cancelled');
CREATE TYPE purchase_order_action AS ENUM ('CREATE', 'UPDATE', 'STATUS_CHANGE', 'DELETE');

-- ============================================================
-- 2. Purchase Orders Table
--    One PO per supplier (name stored directly, sourced from
--    quotations.supplier_name for that group of items)
-- ============================================================

CREATE TABLE purchase_orders (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    po_number       TEXT UNIQUE NOT NULL,          -- e.g. "PO-2026-0001"
    supplier_name   TEXT NOT NULL,                 -- denormalised from quotations.supplier_name
    supplier_email  TEXT NOT NULL,                 -- required contact email for the supplier
    company_name    TEXT,                          -- company name of supplier
    budget_id       UUID REFERENCES future_budget(id) ON DELETE SET NULL,
    status          purchase_order_status NOT NULL DEFAULT 'Draft',
    total_amount    DECIMAL(15, 2) DEFAULT 0.00,
    purchase_date   DATE,                          -- intended purchase / delivery date
    purchase_due_date DATE,                        -- when items should arrive / be due
    special_note    TEXT,                          -- any special instruction for this PO
    notes           TEXT,
    created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 3. Purchase Order Items Table
--    Each row is one budget_item included in the PO
-- ============================================================

CREATE TABLE purchase_order_items (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_order_id   UUID REFERENCES purchase_orders(id) ON DELETE CASCADE,
    budget_item_id      UUID,
    future_budget_id    UUID REFERENCES future_budget(id) ON DELETE SET NULL,
    item_name           TEXT NOT NULL,             -- snapshot at time of PO creation
    quantity            INTEGER NOT NULL,
    unit_price          DECIMAL(15, 2) NOT NULL,
    total_cost          DECIMAL(15, 2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
    validity_date       DATE,                      -- snapshot from winning quotation
    remarks             TEXT,                      -- snapshot from winning quotation
    created_at          TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 4. Purchase Order Audit Logs Table
-- ============================================================

CREATE TABLE purchase_order_audit_logs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_order_id   UUID REFERENCES purchase_orders(id) ON DELETE SET NULL,
    action              purchase_order_action NOT NULL,
    description         TEXT,
    performed_by        UUID REFERENCES users(id) ON DELETE SET NULL,
    timestamp           TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE received_item_barcodes (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_order_id       UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    purchase_order_item_id  UUID NOT NULL UNIQUE REFERENCES purchase_order_items(id) ON DELETE CASCADE,
    item_id                 UUID REFERENCES items(id) ON DELETE SET NULL,
    barcode_value           TEXT UNIQUE NOT NULL,
    item_code               TEXT NOT NULL,
    item_name               TEXT NOT NULL,
    item_type               TEXT,
    supplier_name           TEXT NOT NULL,
    created_at              TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_po_items_future_budget_id ON purchase_order_items(future_budget_id);
CREATE INDEX IF NOT EXISTS idx_received_item_barcodes_po_id ON received_item_barcodes(purchase_order_id);
CREATE INDEX IF NOT EXISTS idx_received_item_barcodes_item_id ON received_item_barcodes(item_id);

-- ============================================================
-- 5. Auto-increment PO number sequence
-- ============================================================

CREATE SEQUENCE purchase_order_seq START 1 INCREMENT 1;

CREATE OR REPLACE FUNCTION generate_po_number()
RETURNS TEXT AS $$
BEGIN
    RETURN 'PO-' || TO_CHAR(NOW(), 'YYYY') || '-' || LPAD(nextval('purchase_order_seq')::TEXT, 4, '0');
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 6. Trigger: auto-set po_number on INSERT if not provided
-- ============================================================

CREATE OR REPLACE FUNCTION set_po_number()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.po_number IS NULL OR NEW.po_number = '' THEN
        NEW.po_number := generate_po_number();
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_set_po_number
BEFORE INSERT ON purchase_orders
FOR EACH ROW
EXECUTE PROCEDURE set_po_number();

-- ============================================================
-- 7. Trigger: keep total_amount in sync with items
-- ============================================================

CREATE OR REPLACE FUNCTION update_po_total()
RETURNS TRIGGER AS $$
BEGIN
    IF (TG_OP = 'DELETE') THEN
        UPDATE purchase_orders
        SET total_amount = (
            SELECT COALESCE(SUM(total_cost), 0)
            FROM purchase_order_items
            WHERE purchase_order_id = OLD.purchase_order_id
        )
        WHERE id = OLD.purchase_order_id;
        RETURN OLD;
    ELSE
        UPDATE purchase_orders
        SET total_amount = (
            SELECT COALESCE(SUM(total_cost), 0)
            FROM purchase_order_items
            WHERE purchase_order_id = NEW.purchase_order_id
        )
        WHERE id = NEW.purchase_order_id;
        RETURN NEW;
    END IF;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_update_po_total
AFTER INSERT OR UPDATE OR DELETE ON purchase_order_items
FOR EACH ROW
EXECUTE PROCEDURE update_po_total();

-- ============================================================
-- 8. Trigger: updated_at on purchase_orders
-- ============================================================

CREATE TRIGGER update_purchase_orders_updated_at
BEFORE UPDATE ON purchase_orders
FOR EACH ROW
EXECUTE PROCEDURE update_updated_at_column();  -- reuses function from schema.sql

-- ============================================================
-- 9. Security
--    RLS is intentionally NOT enabled on these tables.
--    Authorization is enforced at the Express API layer
--    (authenticateToken + authorizeRole middleware),
--    consistent with all other tables in this system.
-- ============================================================

-- ============================================================
-- 10. Existing DB Compatibility Patch (Optional)
--     Keep this section in the same file so one script contains
--     both fresh setup and upgrade-safe statements.
-- ============================================================

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_type t
        JOIN pg_enum e ON e.enumtypid = t.oid
        WHERE t.typname = 'purchase_order_status' AND e.enumlabel = 'Approved'
    ) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'purchase_order_status') THEN
        ALTER TYPE purchase_order_status ADD VALUE 'Approved' AFTER 'Draft';
    END IF;
END $$;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_type t
        JOIN pg_enum e ON e.enumtypid = t.oid
        WHERE t.typname = 'purchase_order_status' AND e.enumlabel = 'Rejected'
    ) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'purchase_order_status') THEN
        ALTER TYPE purchase_order_status ADD VALUE 'Rejected' AFTER 'Sent';
    END IF;
END $$;

ALTER TABLE IF EXISTS public.purchase_orders
    ADD COLUMN IF NOT EXISTS budget_id UUID;

ALTER TABLE IF EXISTS public.purchase_orders
    ADD COLUMN IF NOT EXISTS purchase_due_date DATE;

ALTER TABLE IF EXISTS public.purchase_orders
    ADD COLUMN IF NOT EXISTS company_name TEXT;

UPDATE public.purchase_orders po
SET company_name = s.company
FROM public.suppliers s
WHERE po.company_name IS NULL
    AND LOWER(TRIM(po.supplier_name)) = LOWER(TRIM(s.name));

DO $$
DECLARE
    con RECORD;
BEGIN
    FOR con IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        WHERE t.relname = 'purchase_orders'
          AND c.contype = 'f'
          AND ARRAY_TO_STRING(c.conkey, ',') = (
            SELECT ARRAY_TO_STRING(ARRAY_AGG(attnum ORDER BY attnum), ',')
            FROM pg_attribute
            WHERE attrelid = t.oid AND attname = 'budget_id'
          )
    LOOP
        EXECUTE format('ALTER TABLE public.purchase_orders DROP CONSTRAINT IF EXISTS %I', con.conname);
    END LOOP;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_purchase_orders_budget_id'
    ) THEN
        ALTER TABLE IF EXISTS public.purchase_orders
            ADD CONSTRAINT fk_purchase_orders_budget_id
            FOREIGN KEY (budget_id) REFERENCES public.future_budget(id) ON DELETE SET NULL;
    END IF;
END $$;

ALTER TABLE IF EXISTS public.purchase_order_items
    ADD COLUMN IF NOT EXISTS future_budget_id UUID;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_po_items_future_budget'
    ) THEN
        ALTER TABLE IF EXISTS public.purchase_order_items
            ADD CONSTRAINT fk_po_items_future_budget
            FOREIGN KEY (future_budget_id) REFERENCES public.future_budget(id) ON DELETE SET NULL;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_po_items_future_budget_id
    ON public.purchase_order_items(future_budget_id);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_type t
        JOIN pg_enum e ON e.enumtypid = t.oid
        WHERE t.typname = 'purchase_order_status' AND e.enumlabel = 'Pending'
    ) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'purchase_order_status') THEN
        ALTER TYPE purchase_order_status ADD VALUE 'Pending' AFTER 'Draft';
    END IF;
END $$;
