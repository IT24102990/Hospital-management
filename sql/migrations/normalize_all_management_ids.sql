-- One-time migration: normalize IDs to S0001 / IT0001 / Q0001

-- Quotations
WITH q_current_max AS (
    SELECT COALESCE(MAX((regexp_match(quotation_id, '^Q_?(\d+)$'))[1]::INT), 0) AS max_num
    FROM quotations
    WHERE quotation_id ~ '^Q_?(\d+)$'
),
q_old_rows AS (
    SELECT
        q.id,
        ROW_NUMBER() OVER (ORDER BY q.created_at, q.id) AS rn,
        m.max_num
    FROM quotations q
    CROSS JOIN q_current_max m
    WHERE q.quotation_id !~ '^Q_?(\d+)$'
),
q_to_reformat AS (
    SELECT
        q.id,
        (regexp_match(q.quotation_id, '^Q_?(\d+)$'))[1]::INT AS existing_num
    FROM quotations q
    WHERE q.quotation_id ~ '^Q_?(\d+)$'
)
UPDATE quotations q
SET quotation_id = 'Q' || LPAD(COALESCE(r.existing_num, o.max_num + o.rn)::TEXT, 4, '0')
FROM q_to_reformat r
FULL OUTER JOIN q_old_rows o ON r.id = o.id
WHERE q.id = COALESCE(r.id, o.id);

-- Items
WITH i_current_max AS (
    SELECT COALESCE(MAX((regexp_match(item_id, '^IT_?(\d+)$'))[1]::INT), 0) AS max_num
    FROM items
    WHERE item_id ~ '^IT_?(\d+)$'
),
i_old_rows AS (
    SELECT
        i.id,
        ROW_NUMBER() OVER (ORDER BY i.created_at, i.id) AS rn,
        m.max_num
    FROM items i
    CROSS JOIN i_current_max m
    WHERE i.item_id !~ '^IT_?(\d+)$'
),
i_to_reformat AS (
    SELECT
        i.id,
        (regexp_match(i.item_id, '^IT_?(\d+)$'))[1]::INT AS existing_num
    FROM items i
    WHERE i.item_id ~ '^IT_?(\d+)$'
)
UPDATE items i
SET item_id = 'IT' || LPAD(COALESCE(r.existing_num, o.max_num + o.rn)::TEXT, 4, '0')
FROM i_to_reformat r
FULL OUTER JOIN i_old_rows o ON r.id = o.id
WHERE i.id = COALESCE(r.id, o.id);

-- Suppliers
WITH s_current_max AS (
    SELECT COALESCE(MAX((regexp_match(supplier_id, '^S_?(\d+)$'))[1]::INT), 0) AS max_num
    FROM suppliers
    WHERE supplier_id ~ '^S_?(\d+)$'
),
s_old_rows AS (
    SELECT
        s.id,
        ROW_NUMBER() OVER (ORDER BY s.created_at, s.id) AS rn,
        m.max_num
    FROM suppliers s
    CROSS JOIN s_current_max m
    WHERE s.supplier_id !~ '^S_?(\d+)$'
),
s_to_reformat AS (
    SELECT
        s.id,
        (regexp_match(s.supplier_id, '^S_?(\d+)$'))[1]::INT AS existing_num
    FROM suppliers s
    WHERE s.supplier_id ~ '^S_?(\d+)$'
)
UPDATE suppliers s
SET supplier_id = 'S' || LPAD(COALESCE(r.existing_num, o.max_num + o.rn)::TEXT, 4, '0')
FROM s_to_reformat r
FULL OUTER JOIN s_old_rows o ON r.id = o.id
WHERE s.id = COALESCE(r.id, o.id);
