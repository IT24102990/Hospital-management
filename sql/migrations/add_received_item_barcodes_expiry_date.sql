-- Optional expiry date for received purchase items.
-- This remains nullable because not all items have an expiry date.

ALTER TABLE IF EXISTS received_item_barcodes
    ADD COLUMN IF NOT EXISTS expiry_date DATE;
