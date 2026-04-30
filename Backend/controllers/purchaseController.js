const crypto = require('crypto');
const supabase = require('../config/supabase');
const nodemailer = require('nodemailer');

const isPastDate = (dateText) => {
    if (!dateText) return false;

    const selected = new Date(`${dateText}T00:00:00`);
    if (Number.isNaN(selected.getTime())) return false;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return selected < today;
};

const createTransporter = () => nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT) || 587,
    secure: false,
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
    },
});

const RESPONSE_TOKEN_TTL_SECONDS = Math.max(300, parseInt(process.env.SUPPLIER_RESPONSE_TOKEN_TTL_SECONDS || '604800', 10));

const getSupplierResponseSecret = () => {
    const secret = process.env.SUPPLIER_RESPONSE_SECRET || process.env.JWT_SECRET || process.env.SMTP_PASS;
    if (!secret) {
        throw new Error('SUPPLIER_RESPONSE_SECRET (or JWT_SECRET) is required to generate supplier response links');
    }
    return secret;
};

const base64UrlEncode = (value) => Buffer.from(value).toString('base64url');
const base64UrlDecode = (value) => Buffer.from(value, 'base64url').toString('utf8');

const buildSupplierResponseToken = ({ purchaseId, supplierEmail, action }) => {
    const expiresAtUnix = Math.floor(Date.now() / 1000) + RESPONSE_TOKEN_TTL_SECONDS;
    const payload = {
        purchase_id: purchaseId,
        supplier_email: String(supplierEmail || '').trim().toLowerCase(),
        action,
        exp: expiresAtUnix
    };

    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    const signature = crypto
        .createHmac('sha256', getSupplierResponseSecret())
        .update(encodedPayload)
        .digest('base64url');

    return `${encodedPayload}.${signature}`;
};

const verifySupplierResponseToken = (token) => {
    if (!token || typeof token !== 'string' || !token.includes('.')) {
        throw new Error('Invalid token format');
    }

    const [encodedPayload, signature] = token.split('.');
    if (!encodedPayload || !signature) {
        throw new Error('Invalid token');
    }

    const expectedSignature = crypto
        .createHmac('sha256', getSupplierResponseSecret())
        .update(encodedPayload)
        .digest('base64url');

    if (signature.length !== expectedSignature.length) {
        throw new Error('Token signature mismatch');
    }

    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))) {
        throw new Error('Token signature mismatch');
    }

    const payload = JSON.parse(base64UrlDecode(encodedPayload));
    const nowUnix = Math.floor(Date.now() / 1000);

    if (!payload?.purchase_id || !payload?.supplier_email || !payload?.action || !payload?.exp) {
        throw new Error('Invalid token payload');
    }

    if (payload.exp < nowUnix) {
        throw new Error('Token has expired');
    }

    return payload;
};

const getSupplierResponseBaseUrl = (req) => {
    const configuredBase = String(
        process.env.PURCHASE_RESPONSE_PUBLIC_BASE_URL
        || process.env.BACKEND_PUBLIC_URL
        || process.env.BARCODE_PUBLIC_BASE_URL
        || process.env.APP_PUBLIC_URL
        || ''
    ).trim();

    if (configuredBase) {
        return configuredBase.replace(/\/+$/, '');
    }

    return `${req.protocol}://${req.get('host')}`;
};

const isLocalBaseUrl = (urlText) => {
    const value = String(urlText || '').toLowerCase();
    return value.includes('://localhost') || value.includes('://127.0.0.1') || value.includes('://0.0.0.0');
};

const escapeHtml = (value) => String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const sendSupplierResponsePage = (res, { title, message, tone = 'info', includeHome = false }) => {
    const palette = {
        info: { accent: '#1d4ed8', bg: '#eff6ff' },
        success: { accent: '#166534', bg: '#ecfdf3' },
        error: { accent: '#991b1b', bg: '#fef2f2' }
    }[tone] || { accent: '#1d4ed8', bg: '#eff6ff' };

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:Arial,sans-serif;color:#0f172a;">
  <div style="max-width:640px;margin:48px auto;padding:24px;">
    <div style="background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;box-shadow:0 10px 30px rgba(15,23,42,.08);">
      <div style="background:${palette.bg};border-bottom:1px solid #e5e7eb;padding:18px 22px;">
        <h1 style="margin:0;font-size:1.2rem;color:${palette.accent};">${escapeHtml(title)}</h1>
      </div>
      <div style="padding:22px;line-height:1.6;">
        <p style="margin:0;color:#334155;">${escapeHtml(message)}</p>
        ${includeHome ? '<p style="margin:14px 0 0;color:#64748b;font-size:.92rem;">You may close this page now.</p>' : ''}
      </div>
    </div>
  </div>
</body>
</html>`;

    return res.status(200).type('html').send(html);
};

const upsertSupplierTrackingResponse = async (po, { responseStatus, rejectReason = null }) => {
    const nowIso = new Date().toISOString();
    const { data: existingRow, error: existingError } = await supabase
        .from('supplier_tracking')
        .select('supplier_reject_reason')
        .eq('purchase_id', po.id)
        .maybeSingle();

    if (existingError) throw existingError;

    const normalizedRejectReason = rejectReason || existingRow?.supplier_reject_reason || null;
    const payload = {
        purchase_id: po.id,
        supplier_name: po.supplier_name || 'Unknown Supplier',
        company_name: po.company_name || null,
        email: po.supplier_email || null,
        purchase_order_number: po.po_number || null,
        purchase_datetime: po.purchase_date || po.created_at || nowIso,
        supplier_response_status: responseStatus,
        supplier_response_datetime: nowIso,
        supplier_reject_reason: normalizedRejectReason
    };

    const { error } = await supabase
        .from('supplier_tracking')
        .upsert([payload], { onConflict: 'purchase_id' });

    if (error) throw error;
};

const getPurchaseOrderForSupplierResponse = async (purchaseId) => {
    const { data: po, error } = await supabase
        .from('purchase_orders')
        .select('id, po_number, supplier_name, supplier_email, company_name, status, purchase_date, created_at')
        .eq('id', purchaseId)
        .single();

    if (error) throw error;
    return po;
};

const logPOAudit = async (purchaseOrderId, action, description, performedBy) => {
    try {
        await supabase.from('purchase_order_audit_logs').insert([{
            purchase_order_id: purchaseOrderId,
            action,
            description,
            performed_by: performedBy
        }]);
    } catch (err) {
        console.error('PO Audit Log Error:', err);
    }
};

const getSupplierCompanyMap = async () => {
    const { data, error } = await supabase
        .from('suppliers')
        .select('name, company');

    if (error) throw error;

    return new Map(
        (data || []).map((supplier) => [
            String(supplier?.name || '').trim().toLowerCase(),
            supplier?.company || null
        ])
    );
};

const getSupplierResponseMap = async (purchaseIds = []) => {
    const ids = Array.isArray(purchaseIds) ? purchaseIds.filter(Boolean) : [];
    if (ids.length === 0) return new Map();

    const { data, error } = await supabase
        .from('supplier_tracking')
        .select('purchase_id, supplier_response_status, supplier_response_datetime, supplier_reject_reason')
        .in('purchase_id', ids);

    if (error) throw error;

    return new Map((data || []).map((row) => [row.purchase_id, row]));
};

const attachSupplierResponse = (po, supplierResponseMap) => {
    const response = supplierResponseMap.get(po.id) || null;
    return {
        ...po,
        supplier_response_status: response?.supplier_response_status || null,
        supplier_response_datetime: response?.supplier_response_datetime || null,
        supplier_reject_reason: response?.supplier_reject_reason || null
    };
};

const enrichCompanyName = (po, supplierCompanyMap) => {
    const existingCompany = String(po?.company_name || '').trim();
    if (existingCompany) return po;

    const key = String(po?.supplier_name || '').trim().toLowerCase();
    const fallbackCompany = supplierCompanyMap.get(key) || null;

    return {
        ...po,
        company_name: fallbackCompany
    };
};

const resolveCompanyName = async (supplierName, companyNameInput) => {
    const providedCompany = String(companyNameInput || '').trim();
    if (providedCompany) return providedCompany;

    const supplierNameText = String(supplierName || '').trim();
    if (!supplierNameText) return null;

    const { data, error } = await supabase
        .from('suppliers')
        .select('company')
        .ilike('name', supplierNameText)
        .limit(1)
        .maybeSingle();

    if (error) throw error;

    const resolved = String(data?.company || '').trim();
    return resolved || null;
};

const normalizeBarcodeToken = (value) => String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');

const buildReceivedBarcodeValue = ({ poNumber, itemCode, purchaseOrderItemId }) => {
    const poToken = normalizeBarcodeToken(poNumber).slice(-4) || 'PO00';
    const itemToken = normalizeBarcodeToken(itemCode).slice(-4) || 'IT00';
    const itemTokenId = normalizeBarcodeToken(purchaseOrderItemId || crypto.randomUUID()).slice(-8) || '00000000';
    const compactToken = `R${poToken}${itemToken}${itemTokenId}`;
    const publicBaseUrl = String(process.env.BARCODE_PUBLIC_BASE_URL || process.env.APP_PUBLIC_URL || '')
        .trim()
        .replace(/\/+$/, '');

    // If a public URL is configured (for example ngrok URL), scan opens detail page directly.
    if (publicBaseUrl) {
        return `${publicBaseUrl}/b/${compactToken}`;
    }

    return compactToken;
};

// GET all purchase orders
exports.getPurchaseOrders = async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('purchase_orders')
            .select('*, purchase_order_items(*)')
            .order('created_at', { ascending: false });
        if (error) throw error;

        // Get all budget IDs that exist
        const budgetIds = [...new Set((data || []).map(po => po.budget_id).filter(Boolean))];

        // If there are budgets, fetch their approved_dates
        let approvedDateMap = new Map();
        if (budgetIds.length > 0) {
            const { data: budgets, error: budgetError } = await supabase
                .from('future_budget')
                .select('id, approved_date')
                .in('id', budgetIds);

            if (!budgetError && budgets) {
                approvedDateMap = new Map(budgets.map(b => [b.id, b.approved_date]));
            }
        }

        // Attach approved_date and supplier response metadata to each PO
        const supplierCompanyMap = await getSupplierCompanyMap();
        const supplierResponseMap = await getSupplierResponseMap((data || []).map((po) => po.id));

        const withApprovedDates = (data || []).map(po => ({
            ...po,
            approved_date: po.budget_id ? (approvedDateMap.get(po.budget_id) || null) : null
        })).map((po) => enrichCompanyName(po, supplierCompanyMap))
            .map((po) => attachSupplierResponse(po, supplierResponseMap));

        res.json({ data: withApprovedDates });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// GET single purchase order
exports.getPurchaseOrder = async (req, res) => {
    try {
        const { id } = req.params;
        const { data, error } = await supabase
            .from('purchase_orders')
            .select('*, purchase_order_items(*)')
            .eq('id', id)
            .single();
        if (error) throw error;

        const supplierCompanyMap = await getSupplierCompanyMap();
        const supplierResponseMap = await getSupplierResponseMap([data.id]);
        const enrichedData = attachSupplierResponse(
            enrichCompanyName(data, supplierCompanyMap),
            supplierResponseMap
        );

        // If this PO has a budget_id, fetch the approved_date
        if (enrichedData.budget_id) {
            try {
                const { data: budget } = await supabase
                    .from('future_budget')
                    .select('approved_date')
                    .eq('id', enrichedData.budget_id)
                    .single();
                if (budget) {
                    enrichedData.approved_date = budget.approved_date;
                }
            } catch {
                // Silent fail
            }
        }

        res.json({ data: enrichedData });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// POST create purchase order
exports.createPurchaseOrder = async (req, res) => {
    const { supplier_name, supplier_email, company_name, budget_id, items, purchase_date, purchase_due_date, special_note, notes } = req.body;

    if (!supplier_name) {
        return res.status(400).json({ error: 'supplier_name is required' });
    }
    if (!supplier_email || supplier_email.trim() === '') {
        return res.status(400).json({ error: 'supplier_email is required' });
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(supplier_email.trim())) {
        return res.status(400).json({ error: 'supplier_email must be a valid email address' });
    }
    if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'items array is required and must not be empty' });
    }
    if (purchase_date && isPastDate(purchase_date)) {
        return res.status(400).json({ error: 'purchase_date cannot be in the past' });
    }
    if (purchase_due_date && isPastDate(purchase_due_date)) {
        return res.status(400).json({ error: 'purchase_due_date cannot be in the past' });
    }

    try {
        const resolvedCompanyName = await resolveCompanyName(supplier_name, company_name);

        // Insert PO header — po_number is set by the BEFORE INSERT trigger
        const { data: po, error: poError } = await supabase
            .from('purchase_orders')
            .insert([{
                supplier_name,
                supplier_email: supplier_email.trim(),
                company_name: resolvedCompanyName,
                budget_id: budget_id || null,
                purchase_date: purchase_date || null,
                purchase_due_date: purchase_due_date || null,
                special_note: special_note || null,
                notes: notes || null,
                status: 'Pending',
                created_by: req.user.id
            }])
            .select()
            .single();
        if (poError) throw poError;

        // Insert items
        if (items && items.length > 0) {
            const itemsToInsert = items.map(item => ({
                purchase_order_id: po.id,
                budget_item_id: item.budget_item_id || null,
                item_name: item.item_name,
                quantity: item.quantity,
                unit_price: item.unit_price,
                validity_date: item.validity_date || null,
                remarks: item.remarks || null
            }));
            const { error: itemsError } = await supabase
                .from('purchase_order_items')
                .insert(itemsToInsert);
            if (itemsError) throw itemsError;
        }

        await logPOAudit(po.id, 'CREATE', `Purchase order created for ${supplier_name}`, req.user.id);
        res.status(201).json({ data: po, message: 'Purchase order created successfully' });
    } catch (err) {
        console.error('Create PO Error:', err);
        res.status(500).json({ error: err.message || 'Failed to create purchase order' });
    }
};

// PATCH update purchase order (date, note, status, supplier_email)
exports.updatePurchaseOrder = async (req, res) => {
    const { id } = req.params;
    const { purchase_date, purchase_due_date, special_note, notes, status, supplier_email } = req.body;

    if (supplier_email !== undefined) {
        if (!supplier_email || supplier_email.trim() === '') {
            return res.status(400).json({ error: 'supplier_email is required' });
        }
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(supplier_email.trim())) {
            return res.status(400).json({ error: 'supplier_email must be a valid email address' });
        }
    }
    if (purchase_date !== undefined && purchase_date && isPastDate(purchase_date)) {
        return res.status(400).json({ error: 'purchase_date cannot be in the past' });
    }
    if (purchase_due_date !== undefined && purchase_due_date && isPastDate(purchase_due_date)) {
        return res.status(400).json({ error: 'purchase_due_date cannot be in the past' });
    }

    try {
        const updateFields = {};
        if (purchase_date !== undefined) updateFields.purchase_date = purchase_date || null;
        if (purchase_due_date !== undefined) updateFields.purchase_due_date = purchase_due_date || null;
        if (special_note !== undefined) updateFields.special_note = special_note || null;
        if (notes !== undefined) updateFields.notes = notes || null;
        if (status !== undefined) updateFields.status = status;
        if (supplier_email !== undefined) updateFields.supplier_email = supplier_email.trim();

        const { error: updateError } = await supabase
            .from('purchase_orders')
            .update(updateFields)
            .eq('id', id);
        if (updateError) throw updateError;

        const { data, error: fetchError } = await supabase
            .from('purchase_orders')
            .select('*, purchase_order_items(*)')
            .eq('id', id)
            .single();
        if (fetchError) throw fetchError;

        const supplierCompanyMap = await getSupplierCompanyMap();
        const enrichedData = enrichCompanyName(data, supplierCompanyMap);

        await logPOAudit(id, 'UPDATE', `Purchase order updated`, req.user.id);
        res.json({ data: enrichedData, message: 'Purchase order updated successfully' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// POST send purchase order email
exports.sendPurchaseOrderEmail = async (req, res) => {
    const { id } = req.params;
    try {
        const { data: po, error } = await supabase
            .from('purchase_orders')
            .select('*, purchase_order_items(*)')
            .eq('id', id)
            .single();
        if (error) throw error;
        if (!po.supplier_email) {
            return res.status(400).json({ error: 'No supplier email on this purchase order' });
        }

        // Resolve company name from suppliers table if not set on the PO
        const resolvedCompany = String(po.company_name || '').trim() || await (async () => {
            const { data: sup } = await supabase
                .from('suppliers')
                .select('company')
                .ilike('name', String(po.supplier_name || '').trim())
                .limit(1)
                .maybeSingle();
            return String(sup?.company || '').trim() || null;
        })();

        const itemRows = (po.purchase_order_items || []).map((item, idx) => `
            <tr style="background:${idx % 2 === 0 ? '#f9fafb' : '#ffffff'};">
                <td style="padding:10px 4px;color:#718096;border-bottom:1px solid #f1f5f9;">${idx + 1}</td>
                <td style="padding:10px 4px;color:#2d3748;font-weight:500;border-bottom:1px solid #f1f5f9;word-break:break-word;">${escapeHtml(item.item_name)}</td>
                <td style="padding:10px 4px;text-align:center;color:#2d3748;border-bottom:1px solid #f1f5f9;">${item.quantity}</td>
                <td style="padding:10px 4px;text-align:right;color:#4a5568;border-bottom:1px solid #f1f5f9;">${parseFloat(item.unit_price).toFixed(2)}</td>
                <td style="padding:10px 4px;text-align:right;font-weight:700;color:#1e3a8a;border-bottom:1px solid #f1f5f9;">${parseFloat(item.total_cost).toFixed(2)}</td>
            </tr>`).join('');

        const responseBaseUrl = getSupplierResponseBaseUrl(req);
        if (isLocalBaseUrl(responseBaseUrl)) {
            return res.status(400).json({
                error: 'Supplier response link is using localhost. Set PURCHASE_RESPONSE_PUBLIC_BASE_URL to your ngrok/public backend URL before sending email.'
            });
        }

        const acceptToken = buildSupplierResponseToken({
            purchaseId: po.id,
            supplierEmail: po.supplier_email,
            action: 'accept'
        });
        const rejectToken = buildSupplierResponseToken({
            purchaseId: po.id,
            supplierEmail: po.supplier_email,
            action: 'reject'
        });

        const acceptUrl = `${responseBaseUrl}/api/public/purchase-response/accept?token=${encodeURIComponent(acceptToken)}`;
        const rejectUrl = `${responseBaseUrl}/api/public/purchase-response/reject?token=${encodeURIComponent(rejectToken)}`;

        const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Purchase Order ${po.po_number}</title>
</head>
<body style="margin:0;padding:0;background:#f0f4f8;font-family:'Segoe UI',Arial,sans-serif;color:#1a202c;">
  <div style="max-width:660px;margin:40px auto;padding:0 16px 40px;">

    <!-- Header -->
    <div style="background:linear-gradient(135deg,#1e3a8a 0%,#2563eb 100%);border-radius:16px 16px 0 0;padding:32px 36px;">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px;">
        <div style="width:40px;height:40px;background:rgba(255,255,255,0.18);border-radius:10px;display:flex;align-items:center;justify-content:center;">
          <svg width="22" height="22" fill="none" viewBox="0 0 24 24"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>
        <div>
          <p style="margin:0;color:rgba(255,255,255,0.7);font-size:0.78rem;letter-spacing:0.08em;text-transform:uppercase;">Hospital Inventory System</p>
          <h1 style="margin:2px 0 0;color:#fff;font-size:1.35rem;font-weight:700;">Purchase Order — ${po.po_number}</h1>
        </div>
      </div>
    </div>

    <!-- Card Body -->
    <div style="background:#ffffff;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 16px 16px;padding:24px 20px;box-shadow:0 4px 24px rgba(0,0,0,0.07);">

      <!-- Order Details -->
      <table style="width:100%;border-collapse:collapse;margin-bottom:24px;table-layout:fixed;">
        <tr>
          <td style="padding:6px 0;color:#718096;font-size:0.8rem;width:110px;vertical-align:top;">Supplier</td>
          <td style="padding:6px 0;font-weight:600;color:#1a202c;font-size:0.9rem;word-break:break-word;">${escapeHtml(po.supplier_name)}</td>
        </tr>
        <tr>
          <td style="padding:6px 0;color:#718096;font-size:0.8rem;border-top:1px solid #f7fafc;">Company</td>
          <td style="padding:6px 0;font-weight:600;color:#1a202c;border-top:1px solid #f7fafc;word-break:break-word;">${escapeHtml(resolvedCompany || '—')}</td>
        </tr>
        <tr>
          <td style="padding:6px 0;color:#718096;font-size:0.8rem;border-top:1px solid #f7fafc;">Due Date</td>
          <td style="padding:6px 0;font-weight:600;color:#1a202c;border-top:1px solid #f7fafc;">${po.purchase_due_date ? new Date(po.purchase_due_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }) : 'Not specified'}</td>
        </tr>
        ${po.special_note ? `<tr>
          <td style="padding:6px 0;color:#718096;font-size:0.8rem;border-top:1px solid #f7fafc;">Special Note</td>
          <td style="padding:6px 0;font-weight:500;color:#c05621;font-style:italic;border-top:1px solid #f7fafc;word-break:break-word;">${escapeHtml(po.special_note)}</td>
        </tr>` : ''}
      </table>

      <!-- Items Table -->
      <h3 style="margin:0 0 12px;font-size:0.9rem;font-weight:700;color:#2d3748;padding-bottom:8px;border-bottom:1px solid #edf2f7;">Order Items</h3>
      <table style="width:100%;border-collapse:collapse;margin:0;table-layout:fixed;font-size:0.8rem;">
        <thead>
          <tr style="background-color:#1e3a8a;">
            <th style="padding:10px 4px;color:#ffffff;text-align:left;width:25px;border-radius:6px 0 0 0;">#</th>
            <th style="padding:10px 4px;color:#ffffff;text-align:left;width:auto;">Item</th>
            <th style="padding:10px 4px;color:#ffffff;text-align:center;width:35px;">Qty</th>
            <th style="padding:10px 4px;color:#ffffff;text-align:right;width:65px;">Price</th>
            <th style="padding:10px 4px;color:#ffffff;text-align:right;width:75px;border-radius:0 6px 0 0;">Total</th>
          </tr>
        </thead>
        <tbody>${itemRows}</tbody>
        <tfoot>
          <tr style="background-color:#f8fafc;">
            <td colspan="4" style="padding:10px 4px;font-weight:700;color:#1e3a8a;text-align:right;border-top:1px solid #e2e8f0;">Grand Total</td>
            <td style="padding:10px 4px;font-weight:700;color:#1e3a8a;text-align:right;border-top:1px solid #e2e8f0;">Rs. ${parseFloat(po.total_amount || 0).toFixed(2)}</td>
          </tr>
        </tfoot>
      </table>

      <!-- Action Section -->
      <div style="margin-top:28px;background-color:#eff6ff;border-radius:16px;padding:32px 24px;text-align:center;">
        <p style="margin:0 0 10px;font-size:1.25rem;font-weight:700;color:#000000;">Action Required</p>
        <p style="margin:0 0 24px;font-size:0.95rem;color:#000000;line-height:1.6;max-width:480px;margin-left:auto;margin-right:auto;">
          Please review and respond to this purchase order. Your response will be recorded immediately.
        </p>
        <table style="border-collapse:collapse;width:100%;table-layout:fixed;">
          <tr>
            <td style="padding-right:10px;">
              <a href="${acceptUrl}" style="display:block;text-align:center;background:linear-gradient(135deg,#166534,#16a34a);color:#ffffff;text-decoration:none;padding:14px 10px;border-radius:12px;font-weight:700;font-size:0.95rem;box-shadow:0 4px 10px rgba(22,101,52,0.2);">&#10003; Accept Order</a>
            </td>
            <td style="padding-left:10px;">
              <a href="${rejectUrl}" style="display:block;text-align:center;background:linear-gradient(135deg,#991b1b,#dc2626);color:#ffffff;text-decoration:none;padding:14px 10px;border-radius:12px;font-weight:700;font-size:0.95rem;box-shadow:0 4px 10px rgba(153,27,27,0.2);">&#10007; Reject Order</a>
            </td>
          </tr>
        </table>
        <p style="margin:18px 0 0;font-size:0.75rem;color:#718096;">Note: This link is valid for a single response only.</p>
      </div>

    </div>

    <!-- Footer -->
    <div style="text-align:center;padding:20px 0 0;">
      <p style="margin:0;font-size:0.75rem;color:#a0aec0;">This email was sent automatically by the Hospital Inventory System. Do not reply.</p>
    </div>

  </div>
</body>
</html>`;

        const transporter = createTransporter();
        await transporter.sendMail({
            from: `"Hospital Inventory" <${process.env.SMTP_FROM}>`,
            to: po.supplier_email,
            subject: `Purchase Order ${po.po_number} — ${po.supplier_name}`,
            html,
        });

        // Update PO status to 'Sent' and fail fast if DB update does not succeed.
        const { data: statusUpdatedPo, error: statusUpdateError } = await supabase
            .from('purchase_orders')
            .update({ status: 'Sent' })
            .eq('id', id)
            .select('id, status')
            .single();

        if (statusUpdateError) throw statusUpdateError;
        if (!statusUpdatedPo || statusUpdatedPo.status !== 'Sent') {
            throw new Error('Failed to update purchase order status to Sent');
        }

        await logPOAudit(id, 'STATUS_CHANGE', `Purchase order email sent to ${po.supplier_email} — status changed to Sent`, req.user.id);
        res.json({ message: `Email sent to ${po.supplier_email}`, status: statusUpdatedPo.status });
    } catch (err) {
        console.error('Send PO Email Error:', err);
        res.status(500).json({ error: err.message || 'Failed to send email' });
    }
};

exports.supplierAcceptFromEmail = async (req, res) => {
    try {
        const token = String(req.query.token || '').trim();
        const payload = verifySupplierResponseToken(token);

        if (payload.action !== 'accept') {
            return sendSupplierResponsePage(res, {
                title: 'Invalid Response Link',
                message: 'This link is not valid for accepting the purchase order.',
                tone: 'error'
            });
        }

        const po = await getPurchaseOrderForSupplierResponse(payload.purchase_id);
        const tokenEmail = String(payload.supplier_email || '').trim().toLowerCase();
        const poEmail = String(po.supplier_email || '').trim().toLowerCase();

        if (!poEmail || tokenEmail !== poEmail) {
            return sendSupplierResponsePage(res, {
                title: 'Unauthorized Email',
                message: 'This link does not match the supplier email on record.',
                tone: 'error'
            });
        }

        if (po.status === 'Cancelled' || po.status === 'Received') {
            return sendSupplierResponsePage(res, {
                title: 'Purchase Order Locked',
                message: `Purchase Order ${po.po_number} cannot be accepted because it is already ${po.status}.`,
                tone: 'error',
                includeHome: true
            });
        }

        if (po.status === 'Approved' || po.status === 'Rejected') {
            return sendSupplierResponsePage(res, {
                title: 'Response Already Submitted',
                message: `A response has already been submitted for Purchase Order ${po.po_number}. No further action is needed.`,
                tone: po.status === 'Approved' ? 'success' : 'info',
                includeHome: true
            });
        }

        const { error: updateError } = await supabase
            .from('purchase_orders')
            .update({ status: 'Approved' })
            .eq('id', po.id);

        if (updateError) throw updateError;

        await upsertSupplierTrackingResponse(po, {
            responseStatus: 'Accepted',
            rejectReason: null
        });

        await logPOAudit(po.id, 'STATUS_CHANGE', `Supplier accepted purchase order via email (${po.supplier_email})`, null);

        return sendSupplierResponsePage(res, {
            title: 'Purchase Order Accepted',
            message: `Thank you. Purchase Order ${po.po_number} has been accepted successfully.`,
            tone: 'success',
            includeHome: true
        });
    } catch (err) {
        return sendSupplierResponsePage(res, {
            title: 'Unable to Process Request',
            message: err.message || 'The accept link is invalid or expired.',
            tone: 'error'
        });
    }
};

exports.getSupplierRejectForm = async (req, res) => {
    try {
        const token = String(req.query.token || '').trim();
        const payload = verifySupplierResponseToken(token);

        if (payload.action !== 'reject') {
            return sendSupplierResponsePage(res, {
                title: 'Invalid Response Link',
                message: 'This link is not valid for rejecting the purchase order.',
                tone: 'error'
            });
        }

        const po = await getPurchaseOrderForSupplierResponse(payload.purchase_id);
        const tokenEmail = String(payload.supplier_email || '').trim().toLowerCase();
        const poEmail = String(po.supplier_email || '').trim().toLowerCase();

        if (!poEmail || tokenEmail !== poEmail) {
            return sendSupplierResponsePage(res, {
                title: 'Unauthorized Email',
                message: 'This link does not match the supplier email on record.',
                tone: 'error'
            });
        }

        if (po.status === 'Cancelled' || po.status === 'Received') {
            return sendSupplierResponsePage(res, {
                title: 'Purchase Order Locked',
                message: `Purchase Order ${po.po_number} cannot be rejected because it is already ${po.status}.`,
                tone: 'error',
                includeHome: true
            });
        }

        if (po.status === 'Approved' || po.status === 'Rejected') {
            return sendSupplierResponsePage(res, {
                title: 'Response Already Submitted',
                message: `A response has already been submitted for Purchase Order ${po.po_number}. No further action is needed.`,
                tone: po.status === 'Approved' ? 'success' : 'info',
                includeHome: true
            });
        }

        const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Reject Purchase Order</title>
</head>
<body style="margin:0;padding:0;background:#f0f4f8;font-family:'Segoe UI',Arial,sans-serif;color:#1a202c;">
  <div style="max-width:560px;margin:48px auto;padding:0 16px 40px;">
    <div style="background:linear-gradient(135deg,#7f1d1d 0%,#dc2626 100%);border-radius:16px 16px 0 0;padding:28px 32px;">
      <p style="margin:0 0 4px;color:rgba(255,255,255,0.7);font-size:0.78rem;letter-spacing:0.08em;text-transform:uppercase;">Hospital Inventory System</p>
      <h1 style="margin:0;color:#fff;font-size:1.25rem;font-weight:700;">Reject Purchase Order</h1>
      <p style="margin:6px 0 0;color:rgba(255,255,255,0.8);font-size:0.9rem;">${escapeHtml(po.po_number)}</p>
    </div>
    <div style="background:#fff;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 16px 16px;padding:28px 32px;box-shadow:0 4px 24px rgba(0,0,0,0.07);">
      <p style="margin:0 0 18px;color:#4a5568;font-size:0.9rem;line-height:1.6;">Please explain why you are rejecting this purchase order. Your reason will be recorded and shared with the hospital.</p>
      <form method="POST" action="/api/public/purchase-response/reject?token=${encodeURIComponent(token)}">
        <label style="display:block;margin-bottom:8px;font-size:0.85rem;font-weight:600;color:#2d3748;">Rejection Reason <span style="color:#e53e3e;">*</span></label>
        <textarea name="reason" required maxlength="1000" placeholder="e.g. Item not in stock, pricing issue, unable to fulfil quantity..." style="width:100%;min-height:140px;padding:14px;border:1px solid #cbd5e1;border-radius:10px;resize:vertical;font-size:0.9rem;color:#2d3748;background:#f7fafc;box-sizing:border-box;outline:none;transition:border 0.2s;" onfocus="this.style.borderColor='#3182ce'" onblur="this.style.borderColor='#cbd5e1'"></textarea>
        <div style="margin-top:18px;">
          <button type="submit" style="width:100%;background:linear-gradient(135deg,#991b1b,#dc2626);color:#fff;border:none;padding:14px 20px;border-radius:10px;font-weight:700;font-size:1rem;cursor:pointer;box-shadow:0 4px 12px rgba(153,27,27,0.3);letter-spacing:0.01em;">&#10007;&nbsp; Submit Rejection</button>
        </div>
        <p style="margin:12px 0 0;text-align:center;font-size:0.76rem;color:#a0aec0;">This action is final. Once submitted, it cannot be undone.</p>
      </form>
    </div>
  </div>
</body>
</html>`;

        return res.status(200).type('html').send(html);
    } catch (err) {
        return sendSupplierResponsePage(res, {
            title: 'Unable to Open Rejection Form',
            message: err.message || 'The reject link is invalid or expired.',
            tone: 'error'
        });
    }
};

exports.submitSupplierRejectFromEmail = async (req, res) => {
    try {
        const token = String(req.query.token || '').trim();
        const payload = verifySupplierResponseToken(token);

        if (payload.action !== 'reject') {
            return sendSupplierResponsePage(res, {
                title: 'Invalid Response Link',
                message: 'This link is not valid for rejecting the purchase order.',
                tone: 'error'
            });
        }

        const reason = String(req.body.reason || '').trim();
        if (!reason) {
            return sendSupplierResponsePage(res, {
                title: 'Reason Required',
                message: 'Please provide a rejection reason.',
                tone: 'error'
            });
        }

        const po = await getPurchaseOrderForSupplierResponse(payload.purchase_id);
        const tokenEmail = String(payload.supplier_email || '').trim().toLowerCase();
        const poEmail = String(po.supplier_email || '').trim().toLowerCase();

        if (!poEmail || tokenEmail !== poEmail) {
            return sendSupplierResponsePage(res, {
                title: 'Unauthorized Email',
                message: 'This link does not match the supplier email on record.',
                tone: 'error'
            });
        }

        if (po.status === 'Cancelled' || po.status === 'Received') {
            return sendSupplierResponsePage(res, {
                title: 'Purchase Order Locked',
                message: `Purchase Order ${po.po_number} cannot be rejected because it is already ${po.status}.`,
                tone: 'error',
                includeHome: true
            });
        }

        if (po.status === 'Approved' || po.status === 'Rejected') {
            return sendSupplierResponsePage(res, {
                title: 'Response Already Submitted',
                message: `A response has already been submitted for Purchase Order ${po.po_number}. No further action is needed.`,
                tone: po.status === 'Approved' ? 'success' : 'info',
                includeHome: true
            });
        }

        const { error: updateError } = await supabase
            .from('purchase_orders')
            .update({ status: 'Rejected' })
            .eq('id', po.id);

        if (updateError) throw updateError;

        await upsertSupplierTrackingResponse(po, {
            responseStatus: 'Rejected',
            rejectReason: reason
        });

        await logPOAudit(po.id, 'STATUS_CHANGE', `Supplier rejected purchase order via email (${po.supplier_email}). Reason: ${reason}`, null);

        return sendSupplierResponsePage(res, {
            title: 'Rejection Submitted',
            message: `Your rejection for Purchase Order ${po.po_number} has been recorded.`,
            tone: 'success',
            includeHome: true
        });
    } catch (err) {
        return sendSupplierResponsePage(res, {
            title: 'Unable to Submit Rejection',
            message: err.message || 'The reject link is invalid or expired.',
            tone: 'error'
        });
    }
};

// POST mark purchase order as received and update item stock
exports.markPurchaseOrderReceived = async (req, res) => {
    const { id } = req.params;

    try {
        const { data: po, error: poError } = await supabase
            .from('purchase_orders')
            .select('*, purchase_order_items(*)')
            .eq('id', id)
            .single();

        if (poError) throw poError;

        if (po.status === 'Received') {
            return res.status(400).json({ error: 'Purchase order is already marked as received' });
        }

        if (po.status !== 'Approved') {
            return res.status(400).json({ error: 'Only accepted purchase orders can be marked as received' });
        }

        const poItems = Array.isArray(po.purchase_order_items) ? po.purchase_order_items : [];
        if (poItems.length === 0) {
            return res.status(400).json({ error: 'Purchase order has no items to receive' });
        }

        const futureBudgetIds = [...new Set(
            poItems
                .map((row) => row?.future_budget_id || row?.budget_item_id)
                .filter(Boolean)
        )];

        let budgetRows = [];
        if (futureBudgetIds.length > 0) {
            const { data: budgetData, error: budgetError } = await supabase
                .from('future_budget')
                .select('id,item_id')
                .in('id', futureBudgetIds);

            if (budgetError) throw budgetError;
            budgetRows = Array.isArray(budgetData) ? budgetData : [];
        }

        const budgetItemByFutureBudgetId = new Map(
            budgetRows.map((row) => [row.id, row.item_id]).filter((entry) => entry[0] && entry[1])
        );

        const fallbackNames = [...new Set(
            poItems
                .filter((row) => {
                    const refId = row?.future_budget_id || row?.budget_item_id;
                    return !budgetItemByFutureBudgetId.get(refId);
                })
                .map((row) => String(row?.item_name || '').trim())
                .filter(Boolean)
        )];

        let fallbackItems = [];
        if (fallbackNames.length > 0) {
            const { data: fallbackData, error: fallbackError } = await supabase
                .from('items')
                .select('id,item_id,item_name,category,quantity')
                .in('item_name', fallbackNames);

            if (fallbackError) throw fallbackError;
            fallbackItems = Array.isArray(fallbackData) ? fallbackData : [];
        }

        const fallbackItemByName = new Map(
            fallbackItems.map((item) => [String(item.item_name || '').trim().toLowerCase(), item])
        );

        const itemQuantityToAdd = new Map();
        const receiptLineItems = [];
        const unresolvedItems = [];

        poItems.forEach((row) => {
            const qty = Number(row?.quantity || 0);
            if (!Number.isFinite(qty) || qty <= 0) return;

            const mappingRefId = row?.future_budget_id || row?.budget_item_id;
            const mappedItemId = budgetItemByFutureBudgetId.get(mappingRefId) || null;
            if (mappedItemId) {
                itemQuantityToAdd.set(mappedItemId, (itemQuantityToAdd.get(mappedItemId) || 0) + qty);
                receiptLineItems.push({
                    purchase_order_item_id: row.id,
                    item_id: mappedItemId,
                    quantity: qty,
                    source_item_name: row?.item_name || '',
                    validity_date: row?.validity_date || null
                });
                return;
            }

            const itemNameKey = String(row?.item_name || '').trim().toLowerCase();
            const fallbackItem = itemNameKey ? fallbackItemByName.get(itemNameKey) : null;

            if (fallbackItem?.id) {
                itemQuantityToAdd.set(fallbackItem.id, (itemQuantityToAdd.get(fallbackItem.id) || 0) + qty);
                receiptLineItems.push({
                    purchase_order_item_id: row.id,
                    item_id: fallbackItem.id,
                    quantity: qty,
                    source_item_name: fallbackItem.item_name || row?.item_name || '',
                    validity_date: row?.validity_date || null
                });
                return;
            }

            unresolvedItems.push(row?.item_name || 'Unknown Item');
        });

        if (itemQuantityToAdd.size === 0) {
            return res.status(400).json({
                error: 'Could not map purchase order items to inventory items',
                unresolvedItems
            });
        }

        const targetItemIds = Array.from(itemQuantityToAdd.keys());
        const { data: currentItems, error: currentItemsError } = await supabase
            .from('items')
            .select('id,item_id,item_name,category,quantity')
            .in('id', targetItemIds);

        if (currentItemsError) throw currentItemsError;

        const currentItemMap = new Map((currentItems || []).map((item) => [item.id, item]));
        const receiptBarcodeRows = receiptLineItems
            .map((lineItem) => {
                const currentItem = currentItemMap.get(lineItem.item_id);
                if (!currentItem) return null;

                return {
                    purchase_order_id: po.id,
                    purchase_order_item_id: lineItem.purchase_order_item_id,
                    item_id: currentItem.id,
                    barcode_value: buildReceivedBarcodeValue({
                        poNumber: po.po_number,
                        itemCode: currentItem.item_id,
                        purchaseOrderItemId: lineItem.purchase_order_item_id
                    }),
                    item_code: currentItem.item_id,
                    item_name: currentItem.item_name || lineItem.source_item_name || '',
                    item_type: currentItem.category || null,
                    supplier_name: po.supplier_name,
                    expiry_date: lineItem.validity_date || null
                };
            })
            .filter(Boolean);

        if (receiptBarcodeRows.length > 0) {
            const { error: barcodeInsertError } = await supabase
                .from('received_item_barcodes')
                .insert(receiptBarcodeRows);

            if (barcodeInsertError) throw barcodeInsertError;
        }

        for (const [itemId, addQty] of itemQuantityToAdd.entries()) {
            const existing = currentItemMap.get(itemId);
            if (!existing) continue;

            const updatedQty = Number(existing.quantity || 0) + Number(addQty || 0);

            const { error: updateItemError } = await supabase
                .from('items')
                .update({ quantity: updatedQty })
                .eq('id', itemId);

            if (updateItemError) throw updateItemError;

            await supabase.from('management_audit_logs').insert([{
                module_name: 'item',
                entity_id: itemId,
                action: 'UPDATE',
                description: `Stock increased by ${addQty} from received PO ${po.po_number}`,
                performed_by: req.user.id,
                metadata: {
                    source: 'purchase_receive',
                    purchase_order_id: po.id,
                    po_number: po.po_number,
                    supplier_name: po.supplier_name,
                    added_quantity: addQty,
                    new_quantity: updatedQty,
                    item_code: existing.item_id,
                    item_name: existing.item_name,
                    item_type: existing.category || null
                }
            }]);
        }

        const { error: statusError } = await supabase
            .from('purchase_orders')
            .update({ status: 'Received' })
            .eq('id', id);

        if (statusError) throw statusError;

        await logPOAudit(id, 'STATUS_CHANGE', `Purchase order marked as received and stock updated`, req.user.id);

        const { data: updatedPo, error: fetchUpdatedError } = await supabase
            .from('purchase_orders')
            .select('*, purchase_order_items(*)')
            .eq('id', id)
            .single();

        if (fetchUpdatedError) throw fetchUpdatedError;

        return res.json({
            message: 'Purchase order marked as received and inventory updated',
            data: updatedPo,
            unresolvedItems
        });
    } catch (err) {
        console.error('Mark PO Received Error:', err);
        return res.status(500).json({ error: err.message || 'Failed to mark purchase order as received' });
    }
};

// GET audit logs for a single purchase order
exports.getAuditLogs = async (req, res) => {
    const { id } = req.params;
    try {
        const { data, error } = await supabase
            .from('purchase_order_audit_logs')
            .select('*, users:performed_by(name, email), purchase_orders(po_number, supplier_name, company_name)')
            .eq('purchase_order_id', id)
            .order('timestamp', { ascending: false });
        if (error) throw error;
        res.json({ data });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// GET all purchase order audit logs
exports.getAllAuditLogs = async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('purchase_order_audit_logs')
            .select('*, users:performed_by(name, email), purchase_orders(po_number, supplier_name, company_name)')
            .order('timestamp', { ascending: false });
        if (error) throw error;
        res.json({ data });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// DELETE purchase order
exports.deletePurchaseOrder = async (req, res) => {
    const { id } = req.params;
    try {
        // Log before delete (cascade will remove items + audit rows referencing this PO)
        await logPOAudit(id, 'DELETE', `Purchase order deleted`, req.user.id);

        const { error } = await supabase
            .from('purchase_orders')
            .delete()
            .eq('id', id);
        if (error) throw error;

        res.json({ message: 'Purchase order deleted successfully' });
    } catch (err) {
        console.error('Delete PO Error:', err);
        res.status(500).json({ error: err.message || 'Failed to delete purchase order' });
    }
};
