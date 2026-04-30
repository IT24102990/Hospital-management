-- Migration: allow consider status on stock_requests
-- This supports admin/store manager notes on resubmitted requests.

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'stock_requests_status_check'
    ) THEN
        ALTER TABLE stock_requests
            DROP CONSTRAINT stock_requests_status_check;
    END IF;
END $$;

ALTER TABLE stock_requests
    ADD CONSTRAINT stock_requests_status_check
    CHECK (status IN ('pending', 'consider', 'approved', 'rejected'));
