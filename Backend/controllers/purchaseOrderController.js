const supabase = require('../config/supabase');

const logPOAudit = async (poId, action, description, performedBy) => {
    try {
        await supabase.from('purchase_order_audit_logs').insert([{
            purchase_order_id: poId,
            action,
            description,
            performed_by: performedBy
        }]);
    } catch (err) {
        console.error('PO Audit Log Error:', err);
    }
};

// GET /api/purchase-orders  — list all POs (with items)
exports.getPurchaseOrders = async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('purchase_orders')
            .select('*, purchase_order_items(*)')
            .order('created_at', { ascending: false });

        if (error) throw error;
        return res.json({ data });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: err.message });
    }
};

// GET /api/purchase-orders/:id  — single PO with items
exports.getPurchaseOrderById = async (req, res) => {
    const { id } = req.params;
    try {
        const { data, error } = await supabase
            .from('purchase_orders')
            .select('*, purchase_order_items(*)')
            .eq('id', id)
            .single();

        if (error) throw error;
        return res.json({ data });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: err.message });
    }
};

// POST /api/purchase-orders  — create a new PO
exports.createPurchaseOrder = async (req, res) => {
    const { supplier_name, supplier_email, budget_id, purchase_date, special_note, notes, items } = req.body;
    const userId = req.user.id;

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

    try {
        // Insert purchase order (DEFAULT generate_po_number() on po_number column)
        const { data: po, error: poError } = await supabase
            .from('purchase_orders')
            .insert([{
                supplier_name,
                supplier_email: supplier_email.trim(),
                budget_id: budget_id || null,
                purchase_date: purchase_date || null,
                special_note: special_note || null,
                notes: notes || null,
                created_by: userId
            }])
            .select()
            .single();

        if (poError) throw poError;

        // Insert items snapshot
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

        await logPOAudit(po.id, 'CREATE', `Purchase order created for ${supplier_name}`, userId);

        // Return full PO with items
        const { data: fullPO, error: fetchErr } = await supabase
            .from('purchase_orders')
            .select('*, purchase_order_items(*)')
            .eq('id', po.id)
            .single();

        if (fetchErr) throw fetchErr;
        return res.status(201).json({ data: fullPO });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: err.message });
    }
};

// PATCH /api/purchase-orders/:id  — update purchase_date, special_note, notes, status, supplier_email
exports.updatePurchaseOrder = async (req, res) => {
    const { id } = req.params;
    const { purchase_date, special_note, notes, status, supplier_email } = req.body;
    const userId = req.user.id;

    if (supplier_email !== undefined) {
        if (!supplier_email || supplier_email.trim() === '') {
            return res.status(400).json({ error: 'supplier_email is required' });
        }
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(supplier_email.trim())) {
            return res.status(400).json({ error: 'supplier_email must be a valid email address' });
        }
    }

    try {
        const updates = {};
        if (purchase_date !== undefined) updates.purchase_date = purchase_date || null;
        if (special_note !== undefined) updates.special_note = special_note || null;
        if (notes !== undefined) updates.notes = notes || null;
        if (status !== undefined) updates.status = status;
        if (supplier_email !== undefined) updates.supplier_email = supplier_email.trim();

        const { error: updateError } = await supabase
            .from('purchase_orders')
            .update(updates)
            .eq('id', id);

        if (updateError) throw updateError;

        const { data, error: fetchError } = await supabase
            .from('purchase_orders')
            .select('*, purchase_order_items(*)')
            .eq('id', id)
            .single();

        if (fetchError) throw fetchError;

        await logPOAudit(id, 'UPDATE', `Purchase order updated`, userId);
        return res.json({ data });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: err.message });
    }
};
