const supabase = require('../config/supabase');

const toTitleCase = (value) => {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .split(' ')
        .filter(Boolean)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
};

const extractNumericSuffix = (value, prefix) => {
    const text = String(value || '').trim();
    const regex = new RegExp(`^${prefix}_?(\\d+)$`, 'i');
    const match = regex.exec(text);
    if (!match) return null;
    const num = Number(match[1]);
    return Number.isFinite(num) ? num : null;
};

const getNextItemId = async () => {
    const { data, error } = await supabase.from('items').select('item_id');
    if (error) throw error;

    let max = 0;
    (data || []).forEach((row) => {
        const num = extractNumericSuffix(row?.item_id, 'IT');
        if (num !== null && num > max) max = num;
    });

    return `IT${String(max + 1).padStart(4, '0')}`;
};

const logAudit = async ({ entityId, action, description, performedBy, metadata = null }) => {
    try {
        await supabase.from('management_audit_logs').insert([{
            module_name: 'item',
            entity_id: entityId || null,
            action,
            description,
            performed_by: performedBy || null,
            metadata
        }]);
    } catch (err) {
        console.error('Item audit log failed:', err.message);
    }
};

const parseMonthInput = (value) => {
    const text = String(value || '').trim();
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(text);
    if (!match) return null;
    return { year: Number(match[1]), month: Number(match[2]) };
};

const getMonthRange = (startMonth, endMonth) => {
    const startParsed = parseMonthInput(startMonth);
    const endParsed = parseMonthInput(endMonth);

    if (!startParsed || !endParsed) {
        return null;
    }

    const startDate = new Date(Date.UTC(startParsed.year, startParsed.month - 1, 1, 0, 0, 0, 0));
    const endDate = new Date(Date.UTC(endParsed.year, endParsed.month, 0, 23, 59, 59, 999));

    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || startDate.getTime() > endDate.getTime()) {
        return null;
    }

    return { startDate, endDate };
};

const getMonthStartDate = (monthValue) => {
    const parsed = parseMonthInput(monthValue);
    if (!parsed) return null;
    return new Date(Date.UTC(parsed.year, parsed.month - 1, 1, 0, 0, 0, 0));
};

const isDateExpired = (dateValue) => {
    const text = String(dateValue || '').trim();
    if (!text) return false;

    const expiryDate = new Date(`${text}T00:00:00Z`);
    if (Number.isNaN(expiryDate.getTime())) return false;

    const now = new Date();
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return expiryDate.getTime() < todayUtc;
};

const normalizeExpiryDateInput = (value) => {
    if (value === undefined || value === null) return null;
    const text = String(value).trim();
    if (!text) return null;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
        return null;
    }

    const parsed = new Date(`${text}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime())) {
        return null;
    }

    return text;
};

const normalizeBarcodeValue = (value) => String(value || '').trim();

const extractBarcodeToken = (value) => {
    const normalized = normalizeBarcodeValue(value);
    if (!normalized) return '';

    const shortMatch = normalized.match(/\/b\/([^/?#]+)/i);
    if (shortMatch?.[1]) return decodeURIComponent(shortMatch[1]);

    const legacyMatch = normalized.match(/\/barcode\/([^/?#]+)\/view/i);
    if (legacyMatch?.[1]) return decodeURIComponent(legacyMatch[1]);

    return normalized;
};

const escapeHtml = (value) => String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const findReceivedBarcodeRow = async (barcodeValue) => {
    const normalized = normalizeBarcodeValue(barcodeValue);
    const token = extractBarcodeToken(barcodeValue);
    if (!normalized) return null;

    const { data: exactMatch, error: exactError } = await supabase
        .from('received_item_barcodes')
        .select('id,barcode_value,item_code,item_name,item_type,supplier_name,created_at,purchase_order_id,expiry_date')
        .eq('barcode_value', normalized)
        .maybeSingle();

    if (exactError) throw exactError;
    if (exactMatch) return exactMatch;

    if (token && token !== normalized) {
        const { data: tokenExactMatch, error: tokenExactError } = await supabase
            .from('received_item_barcodes')
            .select('id,barcode_value,item_code,item_name,item_type,supplier_name,created_at,purchase_order_id,expiry_date')
            .eq('barcode_value', token)
            .maybeSingle();

        if (tokenExactError) throw tokenExactError;
        if (tokenExactMatch) return tokenExactMatch;
    }

    const { data: tokenMatch, error: tokenError } = await supabase
        .from('received_item_barcodes')
        .select('id,barcode_value,item_code,item_name,item_type,supplier_name,created_at,purchase_order_id,expiry_date')
        .or(`barcode_value.ilike.%/b/${token || normalized},barcode_value.ilike.%/barcode/${token || normalized}/view,barcode_value.ilike.%/${token || normalized}`)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

    if (tokenError) throw tokenError;
    return tokenMatch || null;
};

exports.viewReceivedBarcodePublic = async (req, res) => {
    try {
        const barcodeValue = req.params.barcodeValue;
        const row = await findReceivedBarcodeRow(barcodeValue);

        if (!row) {
            return res.status(404).send(`<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Not Found</title><style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:'Segoe UI',system-ui,sans-serif;min-height:100vh;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#0f172a 0%,#1e3a5f 100%);color:#e2e8f0}.box{text-align:center;padding:2.5rem}.icon{font-size:4rem;margin-bottom:1rem}.title{font-size:1.5rem;font-weight:800;margin-bottom:.5rem}.sub{color:#94a3b8;font-size:.95rem}</style></head><body><div class="box"><div class="icon">🔍</div><div class="title">Barcode Not Found</div><div class="sub">This barcode does not match any received item.</div></div></body></html>`);
        }

        let poNumber = '-';
        if (row.purchase_order_id) {
            const { data: poData } = await supabase
                .from('purchase_orders')
                .select('po_number')
                .eq('id', row.purchase_order_id)
                .maybeSingle();
            poNumber = poData?.po_number || '-';
        }

        const receivedAt = row.created_at
            ? new Date(row.created_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
            : '-';
        const expiryDateText = row.expiry_date ? String(row.expiry_date) : '-';
        const expired = isDateExpired(row.expiry_date);
        const statusBlock = expired
            ? '<div class="expired-banner">EXPIRED ITEM</div>'
            : '<div class="status-ok">Verified Receipt</div>';

        const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="theme-color" content="#0f172a" />
  <title>${escapeHtml(row.item_name || 'Item')} – Barcode Details</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet" />
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    :root {
      --bg: #f0f4f8;
      --surface: #ffffff;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #64748b;
      --accent: #3b82f6;
      --accent-light: #eff6ff;
      --success: #10b981;
      --success-light: #ecfdf5;
      --radius: 1rem;
      --shadow: 0 4px 24px -4px rgba(0,0,0,0.12), 0 2px 8px -2px rgba(0,0,0,0.08);
    }
    body {
      font-family: 'Inter', system-ui, -apple-system, sans-serif;
      background: linear-gradient(160deg, #0f172a 0%, #1e3a5f 45%, #0f172a 100%);
      min-height: 100vh;
      min-height: 100dvh;
      padding: env(safe-area-inset-top, 0) env(safe-area-inset-right, 0) env(safe-area-inset-bottom, 0) env(safe-area-inset-left, 0);
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    /* Header */
    .header {
      width: 100%;
      padding: 1.25rem 1.25rem 1rem;
      display: flex;
      align-items: center;
      gap: 0.75rem;
      max-width: 520px;
      margin: 0 auto;
    }
    .header-icon {
      width: 42px; height: 42px;
      background: rgba(59,130,246,0.18);
      border: 1.5px solid rgba(59,130,246,0.35);
      border-radius: 0.75rem;
      display: flex; align-items: center; justify-content: center;
      font-size: 1.3rem;
      flex-shrink: 0;
    }
    .header-title { color: #f1f5f9; font-size: 1.05rem; font-weight: 800; line-height: 1.2; }
    .header-sub { color: #94a3b8; font-size: 0.78rem; margin-top: 0.15rem; }
    /* Main card */
    .wrap {
      width: calc(100% - 1.5rem);
      max-width: 500px;
      margin: 0 0.75rem 1.5rem;
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }
    .card {
      background: var(--surface);
      border-radius: var(--radius);
      padding: 1.1rem 1.25rem;
      box-shadow: var(--shadow);
      border: 1px solid var(--border);
    }
        .status-ok {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 100%;
            padding: 0.6rem 0.9rem;
            border-radius: 0.75rem;
            background: #ecfdf5;
            border: 1px solid #a7f3d0;
            color: #047857;
            font-size: 0.8rem;
            font-weight: 800;
            letter-spacing: 0.06em;
            text-transform: uppercase;
        }
        .expired-banner {
            width: 100%;
            background: #dc2626;
            border: 1px solid #b91c1c;
            color: #ffffff;
            border-radius: 0.8rem;
            padding: 0.7rem 0.9rem;
            text-align: center;
            font-size: 1rem;
            font-weight: 900;
            letter-spacing: 0.14em;
            text-transform: uppercase;
            box-shadow: 0 8px 24px -10px rgba(220, 38, 38, 0.8);
        }
    /* Hero item name */
    .item-hero {
      display: flex; flex-direction: column; gap: 0.4rem;
    }
    .item-label {
      font-size: 0.7rem; font-weight: 700; text-transform: uppercase;
      letter-spacing: 0.1em; color: var(--muted);
    }
    .item-name {
      font-size: 1.45rem; font-weight: 900; color: var(--text); line-height: 1.2;
    }
    .item-code-chip {
      display: inline-flex; align-items: center;
      background: var(--accent-light); color: var(--accent);
      border: 1px solid #bfdbfe;
      border-radius: 0.5rem;
      padding: 0.25rem 0.65rem;
      font-size: 0.8rem; font-weight: 700; letter-spacing: 0.04em;
      align-self: flex-start;
      margin-top: 0.25rem;
    }
    /* Grid for details */
    .detail-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.75rem;
    }
    .detail-item {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 0.85rem;
      padding: 0.85rem 1rem;
      box-shadow: 0 1px 3px rgba(0,0,0,0.05);
    }
    .detail-item-label {
      font-size: 0.68rem; font-weight: 700; text-transform: uppercase;
      letter-spacing: 0.1em; color: var(--muted); margin-bottom: 0.3rem;
    }
    .detail-item-val {
      font-size: 0.95rem; font-weight: 700; color: var(--text);
      word-break: break-word;
    }
    .detail-item-val.mono {
      font-family: 'Courier New', monospace; font-size: 0.85rem;
    }
    /* Full-width detail */
    .detail-full { grid-column: 1 / -1; }
    /* Footer */
    .footer {
      color: #475569; font-size: 0.72rem; text-align: center;
      padding: 0 1.25rem 2rem;
      max-width: 500px; margin: 0 auto;
    }
    /* Animations */
    @keyframes fadeUp {
      from { opacity: 0; transform: translateY(16px); }
      to   { opacity: 1; transform: translateY(0); }
    }
    .header { animation: fadeUp 0.4s ease both; }
    .status-ok, .expired-banner { animation: fadeUp 0.45s 0.05s ease both; }
    .card-main { animation: fadeUp 0.45s 0.1s ease both; }
    .card-details { animation: fadeUp 0.45s 0.15s ease both; }
    .footer { animation: fadeUp 0.45s 0.2s ease both; }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #020617; --surface: #0f172a; --border: #1e293b; --text: #e2e8f0; --muted: #94a3b8; --accent-light: #172554; --success-light: #022c22; }
      body { background: linear-gradient(160deg, #020617 0%, #0f1f3d 45%, #020617 100%); }
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="header-icon">📦</div>
    <div>
      <div class="header-title">Item Receipt Details</div>
            <div class="header-sub">Scanned Item Details</div>
    </div>
  </div>

  <div class="wrap">
        ${statusBlock}

    <!-- Item name hero -->
    <div class="card card-main">
      <div class="item-hero">
        <div class="item-label">Item Name</div>
        <div class="item-name">${escapeHtml(row.item_name || '-')}</div>
        <div class="item-code-chip"># ${escapeHtml(row.item_code || '-')}</div>
      </div>
    </div>

    <!-- Details grid -->
    <div class="card card-details" style="padding: 1.1rem; background: var(--bg, #f0f4f8); border: 1.5px solid var(--border);">
      <div class="detail-grid">
        <div class="detail-item">
          <div class="detail-item-label">Type</div>
          <div class="detail-item-val">${escapeHtml(row.item_type || '-')}</div>
        </div>
        <div class="detail-item">
          <div class="detail-item-label">Supplier</div>
          <div class="detail-item-val">${escapeHtml(row.supplier_name || '-')}</div>
        </div>
        <div class="detail-item">
          <div class="detail-item-label">PO Number</div>
          <div class="detail-item-val mono">${escapeHtml(poNumber)}</div>
        </div>
        <div class="detail-item">
          <div class="detail-item-label">Received At</div>
          <div class="detail-item-val" style="font-size:0.82rem">${escapeHtml(receivedAt)}</div>
        </div>
                <div class="detail-item detail-full">
                    <div class="detail-item-label">Expiry Date</div>
                    <div class="detail-item-val">${escapeHtml(expiryDateText)}</div>
                </div>
      </div>
    </div>
  </div>

  <div class="footer">Inventory Management System &mdash; Item Receipt Verification</div>

</body>
</html>`;

        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.send(html);
    } catch (err) {
        return res.status(500).send(`<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Error</title><style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:system-ui,sans-serif;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f172a;color:#e2e8f0}.box{text-align:center;padding:2rem}.icon{font-size:3.5rem;margin-bottom:1rem}.title{font-size:1.3rem;font-weight:800;margin-bottom:.5rem}.sub{color:#94a3b8;font-size:.85rem}</style></head><body><div class="box"><div class="icon">⚠️</div><div class="title">Failed to Load Details</div><div class="sub">${escapeHtml(err.message || 'Unknown error')}</div></div></body></html>`);
    }
};

exports.getBarcodePublicJson = async (req, res) => {
    try {
        const barcodeValue = req.params.barcodeValue;
        const row = await findReceivedBarcodeRow(barcodeValue);

        if (!row) {
            return res.status(404).json({ error: 'Barcode not found' });
        }

        let poNumber = null;
        if (row.purchase_order_id) {
            const { data: poData } = await supabase
                .from('purchase_orders')
                .select('po_number')
                .eq('id', row.purchase_order_id)
                .maybeSingle();
            poNumber = poData?.po_number || null;
        }

        return res.json({
            data: {
                id: row.id,
                barcode_value: row.barcode_value,
                item_code: row.item_code || null,
                item_name: row.item_name || null,
                item_type: row.item_type || null,
                supplier_name: row.supplier_name || null,
                po_number: poNumber,
                purchase_order_id: row.purchase_order_id || null,
                received_at: row.created_at || null,
                expiry_date: row.expiry_date || null
            }
        });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch barcode details' });
    }
};

exports.getItems = async (_req, res) => {
    try {
        const { data, error } = await supabase
            .from('items')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) throw error;

        const itemRows = Array.isArray(data) ? data : [];
        if (itemRows.length === 0) {
            return res.json({ data: [] });
        }

        const itemIds = itemRows.map((row) => row.id).filter(Boolean);
        const [
            { data: quotationRows, error: quotationError },
            { data: stockRequestItemRows, error: stockRequestItemError }
        ] = await Promise.all([
            supabase
                .from('quotations')
                .select('item_id')
                .in('item_id', itemIds),
            supabase
                .from('stock_request_items')
                .select('item_id')
                .in('item_id', itemIds)
        ]);

        if (quotationError) throw quotationError;
        if (stockRequestItemError) throw stockRequestItemError;

        const usageByItemId = new Map();
        (quotationRows || []).forEach((row) => {
            const key = row?.item_id;
            if (!key) return;
            usageByItemId.set(key, (usageByItemId.get(key) || 0) + 1);
        });
        (stockRequestItemRows || []).forEach((row) => {
            const key = row?.item_id;
            if (!key) return;
            usageByItemId.set(key, (usageByItemId.get(key) || 0) + 1);
        });

        const itemsWithUsage = itemRows.map((row) => {
            const quotationCount = usageByItemId.get(row.id) || 0;
            return {
                ...row,
                quotation_count: quotationCount,
                is_in_use: quotationCount > 0
            };
        });

        return res.json({ data: itemsWithUsage });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch items' });
    }
};

exports.getReceivedPurchaseItems = async (_req, res) => {
    try {
        const { data, error } = await supabase
            .from('received_item_barcodes')
            .select('id,barcode_value,item_code,item_name,item_type,supplier_name,created_at,purchase_order_id,expiry_date')
            .order('created_at', { ascending: false });

        if (error) throw error;

        const purchaseOrderIds = [...new Set((data || []).map((row) => row.purchase_order_id).filter(Boolean))];
        let purchaseOrderMap = new Map();

        if (purchaseOrderIds.length > 0) {
            const { data: purchaseOrders, error: purchaseOrderError } = await supabase
                .from('purchase_orders')
                .select('id,po_number,updated_at')
                .in('id', purchaseOrderIds);

            if (purchaseOrderError) throw purchaseOrderError;

            purchaseOrderMap = new Map((purchaseOrders || []).map((po) => [po.id, po]));
        }

        const rows = (data || []).map((row) => ({
            id: row.id,
            barcode_value: row.barcode_value,
            item_code: row.item_code,
            item_name: row.item_name,
            item_type: row.item_type,
            supplier_name: row.supplier_name,
            purchase_order_id: row.purchase_order_id,
            po_number: purchaseOrderMap.get(row.purchase_order_id)?.po_number || null,
            received_at: row.created_at,
            expiry_date: row.expiry_date || null,
            purchase_order_updated_at: purchaseOrderMap.get(row.purchase_order_id)?.updated_at || null
        }));

        return res.json({ data: rows });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch received purchase items' });
    }
};

exports.updateReceivedPurchaseExpiryDate = async (req, res) => {
    const { id } = req.params;
    const rawExpiryDate = req.body?.expiryDate ?? req.body?.expiry_date ?? null;

    const hasValue = rawExpiryDate !== undefined && rawExpiryDate !== null && String(rawExpiryDate).trim() !== '';
    const normalizedExpiryDate = normalizeExpiryDateInput(rawExpiryDate);

    if (hasValue && !normalizedExpiryDate) {
        return res.status(400).json({ error: 'expiryDate must be in YYYY-MM-DD format' });
    }

    try {
        const { data, error } = await supabase
            .from('received_item_barcodes')
            .update({ expiry_date: normalizedExpiryDate })
            .eq('id', id)
            .select('id,expiry_date')
            .maybeSingle();

        if (error) throw error;

        if (!data) {
            return res.status(404).json({ error: 'Received item not found' });
        }

        return res.json({
            message: 'Expiry date updated',
            data
        });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to update expiry date' });
    }
};

exports.createItem = async (req, res) => {
    const { itemName, quantity, category } = req.body;

    try {
        const resolvedItemId = await getNextItemId();
        const payload = {
            item_id: resolvedItemId,
            item_name: toTitleCase(itemName),
            category: toTitleCase(category),
            quantity: quantity === undefined || quantity === null || quantity === '' ? 0 : Number(quantity),
            created_by: req.user.id
        };

        const { data, error } = await supabase
            .from('items')
            .insert([payload])
            .select()
            .single();

        if (error) throw error;
        await logAudit({
            entityId: data.id,
            action: 'CREATE',
            description: `Created item ${data.item_id} (${data.item_name})`,
            performedBy: req.user.id,
            metadata: { item_id: data.item_id }
        });
        return res.status(201).json({ data });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to create item' });
    }
};

exports.updateItem = async (req, res) => {
    const { id } = req.params;
    const { itemName, quantity, category } = req.body;

    try {
        const updates = {};
        if (itemName !== undefined) updates.item_name = toTitleCase(itemName);
        if (quantity !== undefined) updates.quantity = Number(quantity);
        if (category !== undefined) updates.category = toTitleCase(category);

        const { data, error } = await supabase
            .from('items')
            .update(updates)
            .eq('id', id)
            .select()
            .single();

        if (error) throw error;
        await logAudit({
            entityId: data.id,
            action: 'UPDATE',
            description: `Updated item ${data.item_id} (${data.item_name})`,
            performedBy: req.user.id
        });
        return res.json({ data });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to update item' });
    }
};

exports.deleteItem = async (req, res) => {
    const { id } = req.params;
    const { reason } = req.body || {};
    const reasonText = String(reason || '').trim();

    if (!reasonText) {
        return res.status(400).json({ error: 'Reason is required' });
    }

    try {
        const { data: existing } = await supabase.from('items').select('item_id,item_name').eq('id', id).maybeSingle();
        if (!existing) {
            return res.status(404).json({ error: 'Item not found' });
        }

        const { error: auditError } = await supabase
            .from('management_audit_logs')
            .insert([{
                module_name: 'item',
                entity_id: id,
                action: 'DELETE',
                description: `Deleted item ${existing?.item_id || id} (${existing?.item_name || 'N/A'}). Reason: ${reasonText}`,
                performed_by: req.user.id,
                metadata: {
                    reason: reasonText,
                    delete_reason: reasonText,
                    item_id: existing?.item_id || null,
                    item_name: existing?.item_name || null
                }
            }]);

        if (auditError) throw auditError;

        const { error } = await supabase.from('items').delete().eq('id', id);
        if (error) throw error;

        return res.json({ message: 'Item deleted successfully' });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to delete item' });
    }
};

exports.getAuditLogs = async (_req, res) => {
    try {
        const { data, error } = await supabase
            .from('management_audit_logs')
            .select('*, users:performed_by(name,username,email)')
            .eq('module_name', 'item')
            .order('timestamp', { ascending: false });

        if (error) throw error;
        return res.json({ data: data || [] });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch item audit logs' });
    }
};

exports.getMonthlyUsage = async (req, res) => {
    const { startMonth, endMonth } = req.query;
    const range = getMonthRange(startMonth, endMonth);

    if (!range) {
        return res.status(400).json({ error: 'Invalid month range. Use YYYY-MM and ensure startMonth <= endMonth' });
    }

    try {
        const { data, error } = await supabase
            .from('item_usage_logs')
            .select('item_id,quantity_used,item:item_id(item_id,item_name)')
            .gte('usage_date', range.startDate.toISOString())
            .lte('usage_date', range.endDate.toISOString());

        if (error) throw error;

        const grouped = new Map();
        (data || []).forEach((row) => {
            const key = row.item_id;
            if (!key) return;

            const current = grouped.get(key) || {
                item_id: row.item?.item_id || '-',
                item_name: row.item?.item_name || 'Unknown item',
                total_quantity: 0
            };

            current.total_quantity += Number(row.quantity_used || 0);
            grouped.set(key, current);
        });

        const usageRows = Array.from(grouped.values())
            .sort((a, b) => b.total_quantity - a.total_quantity || a.item_name.localeCompare(b.item_name));

        const totalQuantity = usageRows.reduce((sum, row) => sum + Number(row.total_quantity || 0), 0);

        return res.json({
            startMonth,
            endMonth,
            totalQuantity,
            data: usageRows
        });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch monthly item usage' });
    }
};

exports.getMonthlyUsageEntries = async (req, res) => {
    const { startMonth, endMonth } = req.query;
    const range = getMonthRange(startMonth, endMonth);

    if (!range) {
        return res.status(400).json({ error: 'Invalid month range. Use YYYY-MM and ensure startMonth <= endMonth' });
    }

    try {
        const { data, error } = await supabase
            .from('item_usage_logs')
            .select('id,item_id,request_id,request_item_id,department,quantity_used,usage_date,created_at,item:item_id(item_id,item_name)')
            .gte('usage_date', range.startDate.toISOString())
            .lte('usage_date', range.endDate.toISOString())
            .order('usage_date', { ascending: false })
            .order('created_at', { ascending: false });

        if (error) throw error;

        const rows = (data || []).map((row) => ({
            id: row.id,
            item_uuid: row.item_id,
            item_id: row.item?.item_id || '-',
            item_name: row.item?.item_name || 'Unknown item',
            quantity_used: Number(row.quantity_used || 0),
            department: row.department || '-',
            usage_date: row.usage_date,
            request_id: row.request_id,
            request_item_id: row.request_item_id,
            source: row.request_item_id ? 'request_approval' : 'manual'
        }));

        return res.json({ data: rows });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch monthly usage entries' });
    }
};

exports.createMonthlyUsageEntry = async (req, res) => {
    const { itemId, quantityUsed, usageMonth, department } = req.body;

    const usageStart = getMonthStartDate(usageMonth);
    if (!usageStart) {
        return res.status(400).json({ error: 'usageMonth must be in YYYY-MM format' });
    }

    try {
        const { data: itemExists, error: itemError } = await supabase
            .from('items')
            .select('id')
            .eq('id', itemId)
            .maybeSingle();

        if (itemError) throw itemError;
        if (!itemExists) {
            return res.status(404).json({ error: 'Item not found' });
        }

        const payload = {
            item_id: itemId,
            request_id: null,
            request_item_id: null,
            department: String(department || req.user.department || '').trim() || 'Unknown',
            quantity_used: Number(quantityUsed),
            usage_date: usageStart.toISOString(),
            created_by: req.user.id
        };

        const { data, error } = await supabase
            .from('item_usage_logs')
            .insert([payload])
            .select('id,item_id,department,quantity_used,usage_date,item:item_id(item_id,item_name)')
            .single();

        if (error) throw error;

        return res.status(201).json({
            data: {
                id: data.id,
                item_uuid: data.item_id,
                item_id: data.item?.item_id || '-',
                item_name: data.item?.item_name || 'Unknown item',
                department: data.department,
                quantity_used: Number(data.quantity_used || 0),
                usage_date: data.usage_date,
                source: 'manual'
            }
        });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to create monthly usage entry' });
    }
};

exports.deleteMonthlyUsageEntry = async (req, res) => {
    const { id } = req.params;

    try {
        const { data: existing, error: fetchError } = await supabase
            .from('item_usage_logs')
            .select('id')
            .eq('id', id)
            .maybeSingle();

        if (fetchError) throw fetchError;
        if (!existing) {
            return res.status(404).json({ error: 'Monthly usage entry not found' });
        }

        const { error } = await supabase
            .from('item_usage_logs')
            .delete()
            .eq('id', id);

        if (error) throw error;

        return res.json({ message: 'Monthly usage entry deleted successfully' });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to delete monthly usage entry' });
    }
};
