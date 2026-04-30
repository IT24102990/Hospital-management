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

    const toUpperCaseText = (value) => {
        return String(value || '')
        .trim()
        .replace(/\s+/g, ' ')
        .toUpperCase();
    };

const extractNumericSuffix = (value, prefix) => {
    const text = String(value || '').trim();
    const regex = new RegExp(`^${prefix}_?(\\d+)$`, 'i');
    const match = regex.exec(text);
    if (!match) return null;
    const num = Number(match[1]);
    return Number.isFinite(num) ? num : null;
};

const getNextSupplierId = async () => {
    const { data, error } = await supabase.from('suppliers').select('supplier_id');
    if (error) throw error;

    let max = 0;
    (data || []).forEach((row) => {
        const num = extractNumericSuffix(row?.supplier_id, 'S');
        if (num !== null && num > max) max = num;
    });

    return `S${String(max + 1).padStart(4, '0')}`;
};

const logAudit = async ({ entityId, action, description, performedBy, metadata = null }) => {
    try {
        await supabase.from('management_audit_logs').insert([{
            module_name: 'supplier',
            entity_id: entityId || null,
            action,
            description,
            performed_by: performedBy || null,
            metadata
        }]);
    } catch (err) {
        console.error('Supplier audit log failed:', err.message);
    }
};

exports.getSuppliers = async (req, res) => {
    const { status, search } = req.query;

    try {
        let query = supabase.from('suppliers').select('*').order('created_at', { ascending: false });

        if (status) query = query.eq('status', status);
        if (search) query = query.or(`name.ilike.%${search}%,company.ilike.%${search}%,email.ilike.%${search}%,supplier_id.ilike.%${search}%`);

        const { data, error } = await query;
        if (error) throw error;

        return res.json({ data: data || [] });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch suppliers' });
    }
};

exports.createSupplier = async (req, res) => {
    const { name, company, email, phoneNumber, status } = req.body;

    try {
        const resolvedSupplierId = await getNextSupplierId();
        const payload = {
            supplier_id: resolvedSupplierId,
            name: toTitleCase(name),
            company: toUpperCaseText(company),
            email: email.trim().toLowerCase(),
            phone_number: String(phoneNumber).trim(),
            status: status || 'Active',
            created_by: req.user.id
        };

        const { data, error } = await supabase
            .from('suppliers')
            .insert([payload])
            .select()
            .single();

        if (error) throw error;
        await logAudit({
            entityId: data.id,
            action: 'CREATE',
            description: `Created supplier ${data.supplier_id} (${data.name})`,
            performedBy: req.user.id,
            metadata: { supplier_id: data.supplier_id }
        });
        return res.status(201).json({ data });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to create supplier' });
    }
};

exports.updateSupplier = async (req, res) => {
    const { id } = req.params;
    const { name, company, email, phoneNumber, status } = req.body;

    try {
        const updates = {};
        if (name !== undefined) updates.name = toTitleCase(name);
        if (company !== undefined) updates.company = toUpperCaseText(company);
        if (email !== undefined) updates.email = email.trim().toLowerCase();
        if (phoneNumber !== undefined) updates.phone_number = String(phoneNumber).trim();
        if (status !== undefined) updates.status = status;

        const { data, error } = await supabase
            .from('suppliers')
            .update(updates)
            .eq('id', id)
            .select()
            .single();

        if (error) throw error;
        await logAudit({
            entityId: data.id,
            action: 'UPDATE',
            description: `Updated supplier ${data.supplier_id} (${data.name})`,
            performedBy: req.user.id
        });
        return res.json({ data });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to update supplier' });
    }
};

exports.deleteSupplier = async (req, res) => {
    const { id } = req.params;

    try {
        const { data: existing } = await supabase
            .from('suppliers')
            .select('supplier_id,name,status')
            .eq('id', id)
            .maybeSingle();

        if (!existing) {
            return res.status(404).json({ error: 'Supplier not found.' });
        }

        const normalizedStatus = String(existing.status || '').trim().toLowerCase();
        if (normalizedStatus === 'active') {
            return res.status(409).json({ error: 'Cannot delete active supplier.' });
        }

        const { error } = await supabase.from('suppliers').delete().eq('id', id);
        if (error) throw error;

        await logAudit({
            entityId: id,
            action: 'DELETE',
            description: `Deleted supplier ${existing?.supplier_id || id} (${existing?.name || 'N/A'})`,
            performedBy: req.user.id
        });

        return res.json({ message: 'Supplier deleted successfully' });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to delete supplier' });
    }
};

exports.updateSupplierStatus = async (req, res) => {
    const { id } = req.params;
    const { status } = req.body;

    try {
        const { data, error } = await supabase
            .from('suppliers')
            .update({ status })
            .eq('id', id)
            .select()
            .single();

        if (error) throw error;
        await logAudit({
            entityId: data.id,
            action: 'STATUS_CHANGE',
            description: `Changed supplier ${data.supplier_id} status to ${status}`,
            performedBy: req.user.id,
            metadata: { status }
        });
        return res.json({ data });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to update supplier status' });
    }
};

exports.getAuditLogs = async (_req, res) => {
    try {
        const { data, error } = await supabase
            .from('management_audit_logs')
            .select('*, users:performed_by(name,username,email)')
            .eq('module_name', 'supplier')
            .order('timestamp', { ascending: false });

        if (error) throw error;
        return res.json({ data: data || [] });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch supplier audit logs' });
    }
};
