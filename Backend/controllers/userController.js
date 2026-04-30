const supabase = require('../config/supabase');
const bcrypt = require('bcrypt');
const { logAudit } = require('../utils/logger');
const { sendUserCredentialEmail } = require('../utils/email');

const normalizeRole = (role) => String(role || '').trim().toLowerCase().replace(/_/g, ' ');
const normalizeDepartment = (department) => String(department || '').trim();
const isGlobalUserViewer = (role) => {
    const normalizedRole = normalizeRole(role);
    return normalizedRole === 'admin' || normalizedRole === 'store manager' || normalizedRole === 'stock manager';
};
const isDepartmentScopedUserViewer = (role) => {
    const normalizedRole = normalizeRole(role);
    return normalizedRole === 'department staff' || normalizedRole === 'department head';
};

const normalizeDepartmentForRole = (role, department) => {
    const normalizedRole = String(role || '').trim().toLowerCase().replace(/_/g, ' ');
    const normalizedDepartment = String(department || '').trim();

    if (normalizedRole === 'admin') {
        return 'Administration';
    }

    if (normalizedRole === 'store manager' || normalizedRole === 'stock manager') {
        return 'Store';
    }

    if (normalizedDepartment.toLowerCase() === 'administation') {
        return 'Administration';
    }

    return normalizedDepartment;
};

exports.getUserById = async (req, res) => {
    const { id } = req.params;
    try {
        const currentUser = req.user;
        const currentUserRole = normalizeRole(currentUser?.role);
        const currentUserDepartment = normalizeDepartment(currentUser?.department);
        const canViewAllUsers = isGlobalUserViewer(currentUserRole);
        const mustBeDepartmentScoped = isDepartmentScopedUserViewer(currentUserRole);

        if (mustBeDepartmentScoped && !currentUserDepartment) {
            return res.status(404).json({ error: 'User not found or access denied' });
        }
        
        let query = supabase
            .from('users')
            .select('id, name, username, email, role, department, status, profile_image_url')
            .eq('id', id);

        // Department-based access control for Department Staff/Head roles.
        if (!canViewAllUsers && mustBeDepartmentScoped) {
            query = query.eq('department', currentUserDepartment);
        }

        const { data, error } = await query.single();

        if (error) {
            if (error.code === 'PGRST116') {
                return res.status(404).json({ error: 'User not found or access denied' });
            }
            throw error;
        }
        
        if (!data) return res.status(404).json({ error: 'User not found or access denied' });

        res.json({
            ...data,
            profileImage: data.profile_image_url || ''
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getAllUsers = async (req, res) => {
    try {
        const { role, department } = req.query;
        const currentUser = req.user;
        const currentUserRole = normalizeRole(currentUser?.role);
        const currentUserDepartment = normalizeDepartment(currentUser?.department);
        
        let query = supabase.from('users').select('id, name, username, email, profile_image_url, role, department, status, created_at');

        const canViewAllUsers = isGlobalUserViewer(currentUserRole);
        const mustBeDepartmentScoped = isDepartmentScopedUserViewer(currentUserRole);

        if (mustBeDepartmentScoped && !currentUserDepartment) {
            // Keep access restricted but avoid hard-failing the view.
            return res.json([]);
        }

        if (!canViewAllUsers && mustBeDepartmentScoped) {
            // Department Head and Staff can only view users from their own department.
            query = query.eq('department', currentUserDepartment);
        } else if (department) {
            // Admin and Store Manager can filter by department if requested.
            query = query.eq('department', department);
        }

        // Role filtering (applies to everyone)
        if (role) query = query.eq('role', role);

        const { data, error } = await query;
        if (error) throw error;
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateUser = async (req, res) => {
    const { id } = req.params;
    const updates = req.body;
    const rawPasswordForEmail = Object.prototype.hasOwnProperty.call(updates, 'password') ? String(updates.password || '') : '';
    const currentUser = req.user;
    const currentUserRole = String(currentUser?.role || '').trim();
    const currentUserDepartment = String(currentUser?.department || '').trim();
    const isAdminOrStoreManager = currentUserRole === 'Admin' || currentUserRole === 'Store Manager';

    try {
        // Department-based access control for non-admin users
        if (!isAdminOrStoreManager) {
            const { data: targetUser, error: fetchError } = await supabase
                .from('users')
                .select('department')
                .eq('id', id)
                .single();

            if (fetchError || !targetUser) {
                return res.status(404).json({ error: 'User not found' });
            }

            if (String(targetUser.department || '').trim() !== currentUserDepartment) {
                return res.status(403).json({ error: 'You can only update users within your department.' });
            }
        }

        // Enforce profile image for user update
        if (Object.prototype.hasOwnProperty.call(updates, 'profileImage')) {
            if (!updates.profileImage) {
                return res.status(400).json({ error: 'Profile image is required for user update.' });
            }
            // AI Human Verification (same as registration)
            try {
                const axios = require('axios');
                const aiUrl = process.env.AI_SERVICE_URL || 'http://localhost:8000';
                const aiRes = await axios.post(`${aiUrl}/check-human`, { image: updates.profileImage }, { timeout: 3000 });
                if (aiRes.data && aiRes.data.is_human === false) {
                    return res.status(400).json({ error: 'Faces not detected correctly. Please upload a clear face-forward photo.' });
                }
            } catch (aiErr) {
                console.error('AI Human Check skipped (Service unavailable):', aiErr.message);
                // Allow to proceed if AI is down, as in registration
            }
            updates.profile_image_url = updates.profileImage || null;
            delete updates.profileImage;
        }

        if (updates.password && req.user.role !== 'Admin') {
            return res.status(403).json({ error: 'Only Admin can reset user passwords directly.' });
        }

        // If password is being updated
        if (updates.password) {
            // Prevent reusing current password
            const { data: existingUser, error: fetchError } = await supabase
                .from('users')
                .select('password_hash')
                .eq('id', id)
                .single();

            if (fetchError || !existingUser) {
                return res.status(404).json({ error: 'User not found' });
            }

            const isSamePassword = await bcrypt.compare(updates.password, existingUser.password_hash);
            if (isSamePassword) {
                return res.status(400).json({ 
                    error: 'New password cannot be the same as the current password.',
                    errors: [{ path: 'password', msg: 'New password cannot be the same as the current password.' }]
                });
            }

            const salt = await bcrypt.genSalt(10);
            updates.password_hash = await bcrypt.hash(updates.password, salt);
            delete updates.password;
        }

        if (Object.prototype.hasOwnProperty.call(updates, 'role') || Object.prototype.hasOwnProperty.call(updates, 'department')) {
            const nextRole = Object.prototype.hasOwnProperty.call(updates, 'role') ? updates.role : undefined;
            const nextDepartment = Object.prototype.hasOwnProperty.call(updates, 'department') ? updates.department : undefined;
            updates.department = normalizeDepartmentForRole(nextRole, nextDepartment);
        }

        const { data, error } = await supabase
            .from('users')
            .update(updates)
            .eq('id', id)
            .select()
            .single();

        if (error) {
            if (error.code === '23505') {
                const errors = [];
                if ((error.message || '').includes('users_username_key')) errors.push({ path: 'username', msg: 'Username already exists' });
                if ((error.message || '').includes('users_email_key')) errors.push({ path: 'email', msg: 'Email already exists' });
                return res.status(400).json({
                    errors,
                    error: 'Username or Email already exists.'
                });
            }
            throw error;
        }

        let credentialsEmailSent = false;
        try {
            const userEmail = String(data?.email || '').trim();
            const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail);
            if (isValidEmail) {
                await sendUserCredentialEmail({
                    to: userEmail,
                    name: data?.name || data?.username || 'User',
                    username: data?.username || '',
                    password: rawPasswordForEmail || 'Not changed',
                    department: data?.department || '',
                    role: data?.role || ''
                });
                credentialsEmailSent = true;
            }
        } catch (mailError) {
            console.error('Updated user credentials email send failed:', mailError?.message || mailError);
        }

        await logAudit(id, 'UPDATE', `User details updated: ${JSON.stringify(Object.keys(updates))}`, req.user.id);
        res.json({
            message: credentialsEmailSent
                ? 'User updated successfully and details email sent.'
                : 'User updated successfully. Details email could not be sent.',
            credentialsEmailSent,
            user: data
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateAdminProfile = async (req, res) => {
    const adminId = req.user.id;

    try {
        const allowedUpdates = {};

        if (Object.prototype.hasOwnProperty.call(req.body, 'name')) {
            allowedUpdates.name = req.body.name;
        }
        if (Object.prototype.hasOwnProperty.call(req.body, 'email')) {
            allowedUpdates.email = req.body.email;
        }
        if (Object.prototype.hasOwnProperty.call(req.body, 'profileImage')) {
            allowedUpdates.profile_image_url = req.body.profileImage || null;
        }

        if (Object.keys(allowedUpdates).length === 0) {
            return res.status(400).json({ error: 'No valid fields provided for update.' });
        }

        const { data, error } = await supabase
            .from('users')
            .update(allowedUpdates)
            .eq('id', adminId)
            .eq('role', 'Admin')
            .select('id, name, username, email, role, department, status, profile_image_url')
            .single();

        if (error) {
            if (error.code === '23505') {
                const msg = String(error.message || '');
                if (msg.includes('users_email_key')) {
                    return res.status(400).json({
                        errors: [{ path: 'email', msg: 'Email already exists' }],
                        error: 'Email already exists.'
                    });
                }
            }
            throw error;
        }

        await logAudit(adminId, 'UPDATE', `Admin profile updated: ${JSON.stringify(Object.keys(allowedUpdates))}`, adminId);

        return res.json({
            message: 'Admin profile updated successfully',
            user: {
                id: data.id,
                name: data.name,
                username: data.username,
                email: data.email,
                role: data.role,
                department: data.department,
                status: data.status,
                profileImage: data.profile_image_url || null
            }
        });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

exports.deleteUser = async (req, res) => {
    const { id } = req.params;
    const currentUser = req.user;
    const currentUserRole = String(currentUser?.role || '').trim();
    const currentUserDepartment = String(currentUser?.department || '').trim();
    const isAdminOrStoreManager = currentUserRole === 'Admin' || currentUserRole === 'Store Manager';

    try {
        // Enforce status validation server-side even if client-side checks are bypassed.
        const { data: userData, error: fetchError } = await supabase
            .from('users')
            .select('status, department')
            .eq('id', id)
            .single();

        if (fetchError) throw fetchError;

        if (!userData) {
            return res.status(404).json({ error: 'User not found.' });
        }

        // Department-based access control for non-admin users
        if (!isAdminOrStoreManager) {
            if (String(userData.department || '').trim() !== currentUserDepartment) {
                return res.status(403).json({ error: 'You can only delete users within your department.' });
            }
        }

        const normalizedStatus = String(userData.status || '').trim().toLowerCase();

        if (normalizedStatus === 'active') {
            return res.status(409).json({ error: 'Cannot delete active user.' });
        }

        // Only inactive/deactivated users are eligible for permanent deletion.
        await logAudit(id, 'DELETE', 'User permanently deleted from system', req.user.id);

        const { error: deleteError } = await supabase.from('users').delete().eq('id', id);
        if (deleteError) throw deleteError;

        return res.json({ message: 'User permanently deleted' });
    } catch (error) {
        console.error('Delete Error:', error);
        res.status(400).json({ error: error?.message || 'Cannot delete user.' });
    }
};

exports.getAuditLogs = async (req, res) => {
    try {
        const { data: logs, error } = await supabase
            .from('audit_logs')
            .select('id, user_id, action_type, description, performed_by, timestamp')
            .order('timestamp', { ascending: false });
        if (error) {
            const msg = String(error.message || '');
            const missingTable = msg.includes("Could not find the table 'public.audit_logs' in the schema cache")
                || msg.includes('relation "public.audit_logs" does not exist')
                || msg.includes('relation "audit_logs" does not exist');

            if (missingTable) {
                console.warn('audit_logs table is missing. Returning empty user audit history.');
                return res.json([]);
            }

            throw error;
        }

        const rows = logs || [];
        const performedByIds = [...new Set(rows.map((row) => row.performed_by).filter(Boolean))];

        let usersById = {};
        if (performedByIds.length > 0) {
            const { data: users, error: usersError } = await supabase
                .from('users')
                .select('id, username, name, email')
                .in('id', performedByIds);

            if (!usersError && Array.isArray(users)) {
                usersById = users.reduce((acc, user) => {
                    acc[user.id] = user;
                    return acc;
                }, {});
            }
        }

        const mapped = rows.map((row) => ({
            ...row,
            users: row.performed_by ? (usersById[row.performed_by] || null) : null
        }));

        res.json(mapped);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getLoginHistory = async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('login_history')
            .select('*, users:user_id(username)')
            .order('login_time', { ascending: false });
        if (error) throw error;
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getStats = async (req, res) => {
    console.log('--- Dashboard Stats Request Received ---');
    try {
        // Individual queries with error handling for each
        const totalUsersResult = await supabase.from('users').select('*', { count: 'exact', head: true });
        if (totalUsersResult.error) console.error('Error fetching totalUsers:', totalUsersResult.error);

        const activeUsersResult = await supabase.from('users').select('*', { count: 'exact', head: true }).eq('status', 'Active');
        if (activeUsersResult.error) console.error('Error fetching activeUsers:', activeUsersResult.error);

        const auditLogsResult = await supabase.from('audit_logs').select('*', { count: 'exact', head: true });
        if (auditLogsResult.error) console.error('Error fetching auditLogs:', auditLogsResult.error);

        const rolesCountResult = await supabase.from('permissions').select('*', { count: 'exact', head: true });
        if (rolesCountResult.error) console.error('Error fetching rolesCount:', rolesCountResult.error);

        // Even if some fail, try to return partial results instead of 500
        res.json({
            totalUsers: totalUsersResult.count || 0,
            activeSessions: activeUsersResult.count || 0,
            auditLogCount: auditLogsResult.count || 0,
            rolesDefined: rolesCountResult.count || 0,
            _debug: {
                hasErrors: !!(totalUsersResult.error || activeUsersResult.error || auditLogsResult.error || rolesCountResult.error)
            }
        });
    } catch (error) {
        console.error('Stats Exception:', error);
        res.status(500).json({ error: error.message });
    }
};

exports.sendUserCredentialsEmail = async (req, res) => {
    const { id } = req.params;
    const password = String(req.body?.password || '').trim();

    if (!password) {
        return res.status(400).json({ error: 'Password is required' });
    }

    try {
        const { data: targetUser, error } = await supabase
            .from('users')
            .select('id, name, username, email, role, department')
            .eq('id', id)
            .single();

        if (error || !targetUser) {
            return res.status(404).json({ error: 'User not found' });
        }

        const userEmail = String(targetUser.email || '').trim();
        const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail);
        if (!isValidEmail) {
            return res.status(400).json({ error: 'No valid email is linked to this user.' });
        }

        await sendUserCredentialEmail({
            to: userEmail,
            name: targetUser.name || targetUser.username || 'User',
            username: targetUser.username,
            password,
            department: targetUser.department,
            role: targetUser.role
        });

        await logAudit(id, 'SEND_CREDENTIALS_EMAIL', `Private credentials email sent to ${targetUser.username} without password reset`, req.user.id);

        return res.json({ message: 'User credentials email sent successfully' });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Unable to send email' });
    }
};
