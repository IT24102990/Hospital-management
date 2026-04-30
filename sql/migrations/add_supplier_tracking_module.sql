-- Supplier Tracking module
-- Adds supplier_tracking table and DB triggers to automatically capture
-- first email sent time and received time without changing existing code paths.

CREATE TABLE IF NOT EXISTS public.supplier_tracking (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
    supplier_name TEXT NOT NULL,
    company_name TEXT,
    email TEXT,
    purchase_order_number TEXT,
    purchase_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
    purchase_datetime TIMESTAMPTZ NOT NULL,
    received_datetime TIMESTAMPTZ,
    delivery_duration INTERVAL GENERATED ALWAYS AS (
        CASE
            WHEN received_datetime IS NULL THEN NULL
            WHEN received_datetime < purchase_datetime THEN NULL
            ELSE received_datetime - purchase_datetime
        END
    ) STORED,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_supplier_tracking_purchase UNIQUE (purchase_id)
);

DO $$
DECLARE
    col_type TEXT;
    col_generated TEXT;
BEGIN
    SELECT c.data_type, c.is_generated
    INTO col_type, col_generated
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'supplier_tracking'
      AND c.column_name = 'delivery_duration';

    IF col_type IS NULL THEN
        ALTER TABLE public.supplier_tracking
            ADD COLUMN delivery_duration INTERVAL GENERATED ALWAYS AS (
                CASE
                    WHEN received_datetime IS NULL THEN NULL
                    WHEN received_datetime < purchase_datetime THEN NULL
                    ELSE received_datetime - purchase_datetime
                END
            ) STORED;
    ELSIF col_type <> 'interval' OR col_generated <> 'ALWAYS' THEN
        ALTER TABLE public.supplier_tracking DROP COLUMN delivery_duration;
        ALTER TABLE public.supplier_tracking
            ADD COLUMN delivery_duration INTERVAL GENERATED ALWAYS AS (
                CASE
                    WHEN received_datetime IS NULL THEN NULL
                    WHEN received_datetime < purchase_datetime THEN NULL
                    ELSE received_datetime - purchase_datetime
                END
            ) STORED;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_supplier_tracking_supplier_id ON public.supplier_tracking(supplier_id);
CREATE INDEX IF NOT EXISTS idx_supplier_tracking_purchase_datetime ON public.supplier_tracking(purchase_datetime DESC);

ALTER TABLE IF EXISTS public.supplier_tracking
    ADD COLUMN IF NOT EXISTS purchase_order_number TEXT;

ALTER TABLE IF EXISTS public.supplier_tracking
    ADD COLUMN IF NOT EXISTS supplier_response_status TEXT;

ALTER TABLE IF EXISTS public.supplier_tracking
    ADD COLUMN IF NOT EXISTS supplier_response_datetime TIMESTAMPTZ;

ALTER TABLE IF EXISTS public.supplier_tracking
    ADD COLUMN IF NOT EXISTS supplier_reject_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_supplier_tracking_response_status ON public.supplier_tracking(supplier_response_status);

UPDATE public.supplier_tracking st
SET purchase_order_number = po.po_number
FROM public.purchase_orders po
WHERE st.purchase_id = po.id
    AND (st.purchase_order_number IS NULL OR trim(st.purchase_order_number) = '');

UPDATE public.supplier_tracking st
SET supplier_response_status = CASE
    WHEN po.status::TEXT = 'Rejected' THEN 'Rejected'
    WHEN po.status::TEXT IN ('Approved', 'Received') THEN 'Accepted'
    WHEN po.status::TEXT = 'Sent' THEN 'Pending'
    ELSE COALESCE(st.supplier_response_status, 'Pending')
END,
supplier_response_datetime = CASE
    WHEN st.supplier_response_datetime IS NOT NULL THEN st.supplier_response_datetime
    WHEN po.status::TEXT IN ('Rejected', 'Approved', 'Received') THEN NOW()
    ELSE NULL
END
FROM public.purchase_orders po
WHERE st.purchase_id = po.id;

UPDATE public.supplier_tracking
SET supplier_response_status = 'Pending'
WHERE supplier_response_status IS NULL OR trim(supplier_response_status) = '';

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'update_updated_at_column')
        AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'update_supplier_tracking_updated_at') THEN
        CREATE TRIGGER update_supplier_tracking_updated_at
        BEFORE UPDATE ON public.supplier_tracking
        FOR EACH ROW
        EXECUTE PROCEDURE update_updated_at_column();
    END IF;
END $$;

-- Remove any legacy supplier-tracking triggers/functions that may still
-- attempt to assign text values into delivery_duration.
DO $$
DECLARE
    trg RECORD;
BEGIN
    FOR trg IN
        SELECT t.tgname
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname = 'purchase_orders'
          AND NOT t.tgisinternal
          AND t.tgname ILIKE '%supplier_tracking%'
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.purchase_orders', trg.tgname);
    END LOOP;

    FOR trg IN
        SELECT t.tgname
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname = 'purchase_order_audit_logs'
          AND NOT t.tgisinternal
          AND t.tgname ILIKE '%supplier_tracking%'
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.purchase_order_audit_logs', trg.tgname);
    END LOOP;

    FOR trg IN
        SELECT t.tgname
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname = 'supplier_tracking'
          AND NOT t.tgisinternal
          AND t.tgname ILIKE '%delivery%'
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.supplier_tracking', trg.tgname);
    END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.capture_supplier_tracking_on_email_sent()
RETURNS TRIGGER AS $$
DECLARE
    po_row public.purchase_orders%ROWTYPE;
    supplier_row public.suppliers%ROWTYPE;
BEGIN
    IF NEW.action <> 'STATUS_CHANGE' THEN
        RETURN NEW;
    END IF;

    IF NEW.description IS NULL OR NEW.description NOT ILIKE '%email sent%' THEN
        RETURN NEW;
    END IF;

    SELECT *
    INTO po_row
    FROM public.purchase_orders
    WHERE id = NEW.purchase_order_id;

    IF po_row.id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT *
    INTO supplier_row
    FROM public.suppliers s
    WHERE lower(trim(s.email)) = lower(trim(coalesce(po_row.supplier_email, '')))
       OR lower(trim(s.name)) = lower(trim(coalesce(po_row.supplier_name, '')))
    ORDER BY CASE WHEN lower(trim(s.email)) = lower(trim(coalesce(po_row.supplier_email, ''))) THEN 0 ELSE 1 END
    LIMIT 1;

    INSERT INTO public.supplier_tracking (
        supplier_id,
        supplier_name,
        company_name,
        email,
        purchase_order_number,
        purchase_id,
        purchase_datetime
    ) VALUES (
        supplier_row.id,
        coalesce(po_row.supplier_name, supplier_row.name, 'Unknown Supplier'),
        coalesce(po_row.company_name, supplier_row.company),
        coalesce(po_row.supplier_email, supplier_row.email),
        po_row.po_number,
        po_row.id,
        NEW.timestamp
    )
    ON CONFLICT (purchase_id)
    DO UPDATE SET
        supplier_id = EXCLUDED.supplier_id,
        supplier_name = EXCLUDED.supplier_name,
        company_name = EXCLUDED.company_name,
        email = EXCLUDED.email,
        purchase_order_number = EXCLUDED.purchase_order_number,
        purchase_datetime = COALESCE(public.supplier_tracking.purchase_datetime, EXCLUDED.purchase_datetime),
        updated_at = NOW();

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_capture_supplier_tracking_on_email_sent ON public.purchase_order_audit_logs;
CREATE TRIGGER trigger_capture_supplier_tracking_on_email_sent
AFTER INSERT ON public.purchase_order_audit_logs
FOR EACH ROW
EXECUTE PROCEDURE public.capture_supplier_tracking_on_email_sent();

CREATE OR REPLACE FUNCTION public.capture_supplier_tracking_on_received()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status::TEXT <> 'Received' THEN
        RETURN NEW;
    END IF;

    UPDATE public.supplier_tracking
    SET received_datetime = COALESCE(received_datetime, NOW()),
        updated_at = NOW()
    WHERE purchase_id = NEW.id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_capture_supplier_tracking_on_received ON public.purchase_orders;
CREATE TRIGGER trigger_capture_supplier_tracking_on_received
AFTER UPDATE OF status ON public.purchase_orders
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE PROCEDURE public.capture_supplier_tracking_on_received();
