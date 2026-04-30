-- Receipt barcode records for items received from purchase orders.

CREATE TABLE IF NOT EXISTS received_item_barcodes (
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

ALTER TABLE IF EXISTS received_item_barcodes
    DROP COLUMN IF EXISTS quantity;

CREATE INDEX IF NOT EXISTS idx_received_item_barcodes_po_id ON received_item_barcodes(purchase_order_id);
CREATE INDEX IF NOT EXISTS idx_received_item_barcodes_item_id ON received_item_barcodes(item_id);