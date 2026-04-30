const supabase = require('../config/supabase');

const logAudit = async (userId, action, tableName, recordId, oldValue, newValue) => {
    try {
        const { error } = await supabase.from('audit_request').insert([{
            user_id: userId || null,
            action,
            table_name: tableName,
            record_id: recordId || null,
            old_value: oldValue || null,
            new_value: newValue || null
        }]);

        if (error) {
            console.error('Request audit log failed:', error.message);
        }
    } catch (err) {
        console.error('Request audit logger exception:', err.message);
    }
};

module.exports = { logAudit };
