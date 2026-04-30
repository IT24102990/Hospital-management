const supabase = require('../config/supabase');

const logAudit = async (userId, actionType, description, performedBy) => {
    try {
        const { error } = await supabase
            .from('audit_logs')
            .insert([
                {
                    user_id: userId,
                    action_type: actionType,
                    description: description,
                    performed_by: performedBy
                }
            ]);

        if (error) console.error('Audit Log Error:', error);
    } catch (err) {
        console.error('Audit Log Exception:', err);
    }
};

const logLoginHistory = async (userId, ipAddress, status) => {
    try {
        const { error } = await supabase
            .from('login_history')
            .insert([
                {
                    user_id: userId,
                    ip_address: ipAddress,
                    status: status
                }
            ]);

        if (error) console.error('Login History Error:', error);
    } catch (err) {
        console.error('Login History Exception:', err);
    }
};

module.exports = { logAudit, logLoginHistory };
