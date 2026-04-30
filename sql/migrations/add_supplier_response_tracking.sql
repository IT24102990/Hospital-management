-- Add supplier email response tracking fields and rejected purchase status support.

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'purchase_order_status')
       AND NOT EXISTS (
            SELECT 1
            FROM pg_type t
            JOIN pg_enum e ON e.enumtypid = t.oid
            WHERE t.typname = 'purchase_order_status'
              AND e.enumlabel = 'Rejected'
       ) THEN
        ALTER TYPE purchase_order_status ADD VALUE 'Rejected' AFTER 'Sent';
    END IF;
END $$;

ALTER TABLE IF EXISTS public.supplier_tracking
    ADD COLUMN IF NOT EXISTS supplier_response_status TEXT;

ALTER TABLE IF EXISTS public.supplier_tracking
    ADD COLUMN IF NOT EXISTS supplier_response_datetime TIMESTAMPTZ;

ALTER TABLE IF EXISTS public.supplier_tracking
    ADD COLUMN IF NOT EXISTS supplier_reject_reason TEXT;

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

CREATE INDEX IF NOT EXISTS idx_supplier_tracking_response_status
    ON public.supplier_tracking(supplier_response_status);
