const supabase = require('../config/supabase');
const { logAudit } = require('../utils/logger');

exports.getAllPermissions = async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('permissions')
            .select('*')
            .order('id', { ascending: true });

        if (error) throw error;
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getMyPermissions = async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('permissions')
            .select('*')
            .eq('role', req.user.role)
            .single();

        if (error) throw error;
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updatePermission = async (req, res) => {
    const { id } = req.params;
    const updates = req.body;

    try {
        const { data, error } = await supabase
            .from('permissions')
            .update(updates)
            .eq('id', id)
            .select()
            .single();

        if (error) throw error;

        await logAudit(null, 'UPDATE', `Permissions updated for role ${data.role}: ${JSON.stringify(updates)}`, req.user.id);
        res.json({ message: 'Permissions updated successfully', permission: data });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createPermission = async (req, res) => {
    const { role, can_create, can_read, can_update, can_delete, can_manage_item_expiry } = req.body;

    try {
        const { data, error } = await supabase
            .from('permissions')
            .insert([{ role, can_create, can_read, can_update, can_delete, can_manage_item_expiry }])
            .select()
            .single();

        if (error) throw error;

        await logAudit(null, 'CREATE', `New permission set created for role: ${role}`, req.user.id);
        res.status(201).json({ message: 'Permission created successfully', permission: data });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deletePermission = async (req, res) => {
    const { id } = req.params;

    try {
        const { data: permission } = await supabase
            .from('permissions')
            .select('role')
            .eq('id', id)
            .single();

        const { error } = await supabase
            .from('permissions')
            .delete()
            .eq('id', id);

        if (error) throw error;

        await logAudit(null, 'DELETE', `Permissions deleted for role: ${permission.role}`, req.user.id);
        res.json({ message: 'Permission deleted successfully' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};
