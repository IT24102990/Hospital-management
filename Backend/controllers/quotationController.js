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

const getNextQuotationId = async () => {
    const { data, error } = await supabase.from('quotations').select('quotation_id');
    if (error) throw error;

    let max = 0;
    (data || []).forEach((row) => {
        const num = extractNumericSuffix(row?.quotation_id, 'Q');
        if (num !== null && num > max) max = num;
    });

    return `Q${String(max + 1).padStart(4, '0')}`;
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
            module_name: 'quotation',
            entity_id: entityId || null,
            action,
            description,
            performed_by: performedBy || null,
            metadata
        }]);
    } catch (err) {
        console.error('Quotation audit log failed:', err.message);
    }
};

const ensureItem = async ({ itemId, manualItemName, manualItemCategory, userId }) => {
    if (itemId) {
        const { data, error } = await supabase.from('items').select('id').eq('id', itemId).single();
        if (error || !data) throw new Error('Selected item not found');
        return data.id;
    }

    const normalizedName = toTitleCase(manualItemName);
    const normalizedCategory = toTitleCase(manualItemCategory);
    if (!normalizedName) throw new Error('Either itemId or manualItemName is required');
    if (!normalizedCategory) throw new Error('manualItemCategory is required when creating a new item');

    const { data: existing } = await supabase
        .from('items')
        .select('id')
        .ilike('item_name', normalizedName)
        .maybeSingle();

    if (existing?.id) return existing.id;

    const resolvedItemId = await getNextItemId();

    const { data: inserted, error: insertError } = await supabase
        .from('items')
        .insert([{
            item_id: resolvedItemId,
            item_name: normalizedName,
            category: normalizedCategory,
            quantity: 0,
            created_by: userId
        }])
        .select('id')
        .single();

    if (insertError) throw insertError;
    return inserted.id;
};

exports.getQuotations = async (req, res) => {
    const { supplierId } = req.query;

    try {
        let query = supabase
            .from('quotations')
            .select('*, suppliers(id,supplier_id,name,company,email,phone_number,status), items(id,item_id,item_name,quantity)')
            .order('created_at', { ascending: false });

        if (supplierId) query = query.eq('supplier_id', supplierId);

        const { data, error } = await query;
        if (error) throw error;

        return res.json({ data: data || [] });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch quotations' });
    }
};

exports.createQuotation = async (req, res) => {
    const { supplierId, itemId, manualItemName, manualItemCategory, unitPrice, validUntil } = req.body;

    try {
        const resolvedItemId = await ensureItem({ itemId, manualItemName, manualItemCategory, userId: req.user.id });
        const resolvedQuotationId = await getNextQuotationId();

        const payload = {
            quotation_id: resolvedQuotationId,
            supplier_id: supplierId,
            item_id: resolvedItemId,
            unit_price: Number(unitPrice),
            valid_until: validUntil,
            created_by: req.user.id
        };

        const { data, error } = await supabase
            .from('quotations')
            .insert([payload])
            .select('*, suppliers(id,supplier_id,name,company,email,phone_number,status), items(id,item_id,item_name,quantity)')
            .single();

        if (error) throw error;
        await logAudit({
            entityId: data.id,
            action: 'CREATE',
            description: `Created quotation ${data.quotation_id}`,
            performedBy: req.user.id,
            metadata: { quotation_id: data.quotation_id, supplier_id: data.supplier_id, item_id: data.item_id }
        });
        return res.status(201).json({ data });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to create quotation' });
    }
};

exports.updateQuotation = async (req, res) => {
    const { id } = req.params;
    const { supplierId, itemId, manualItemName, manualItemCategory, unitPrice, validUntil } = req.body;

    try {
        const updates = {};
        if (supplierId !== undefined) updates.supplier_id = supplierId;
        if (unitPrice !== undefined) updates.unit_price = Number(unitPrice);
        if (validUntil !== undefined) updates.valid_until = validUntil;

        if (itemId || manualItemName) {
            updates.item_id = await ensureItem({ itemId, manualItemName, manualItemCategory, userId: req.user.id });
        }

        const { data, error } = await supabase
            .from('quotations')
            .update(updates)
            .eq('id', id)
            .select('*, suppliers(id,supplier_id,name,company,email,phone_number,status), items(id,item_id,item_name,quantity)')
            .single();

        if (error) throw error;
        await logAudit({
            entityId: data.id,
            action: 'UPDATE',
            description: `Updated quotation ${data.quotation_id}`,
            performedBy: req.user.id
        });
        return res.json({ data });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to update quotation' });
    }
};

exports.deleteQuotation = async (req, res) => {
    const { id } = req.params;

    try {
        const { data: existing } = await supabase.from('quotations').select('quotation_id').eq('id', id).maybeSingle();
        const { error } = await supabase.from('quotations').delete().eq('id', id);
        if (error) throw error;

        await logAudit({
            entityId: id,
            action: 'DELETE',
            description: `Deleted quotation ${existing?.quotation_id || id}`,
            performedBy: req.user.id
        });

        return res.json({ message: 'Quotation deleted successfully' });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to delete quotation' });
    }
};

exports.getAuditLogs = async (_req, res) => {
    try {
        const { data, error } = await supabase
            .from('management_audit_logs')
            .select('*, users:performed_by(name,username,email)')
            .eq('module_name', 'quotation')
            .order('timestamp', { ascending: false });

        if (error) throw error;
        return res.json({ data: data || [] });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch quotation audit logs' });
    }
};
