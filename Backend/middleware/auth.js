const jwt = require('jsonwebtoken');
const supabase = require('../config/supabase');
require('dotenv').config();

const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) return res.status(401).json({ error: 'Access denied. No token provided.' });

    try {
        const verified = jwt.verify(token, process.env.JWT_SECRET);
        req.user = verified;
        next();
    } catch (error) {
        res.status(403).json({ error: 'Invalid token.' });
    }
};

const authorizeRole = (roles) => {
    return (req, res, next) => {
        if (!roles.includes(req.user.role)) {
            return res.status(403).json({ error: 'Access denied. Insufficient permissions.' });
        }
        next();
    };
};

/**
 * Middleware to check dynamic permissions from the database
 * @param {string} permissionName - The permission to check (can_create, can_read, can_update, can_delete)
 */
const checkPermission = (permissionName) => {
    return async (req, res, next) => {
        // Admin always has all permissions
        if (req.user.role === 'Admin') return next();

        try {
            const { data, error } = await supabase
                .from('permissions')
                .select(permissionName)
                .eq('role', req.user.role)
                .single();

            if (error || !data || !data[permissionName]) {
                return res.status(403).json({
                    error: `Access denied. Your role (${req.user.role}) does not have permission to perform this action.`
                });
            }
            next();
        } catch (error) {
            res.status(500).json({ error: 'Internal server error checking permissions.' });
        }
    };
};

module.exports = { authenticateToken, authorizeRole, checkPermission };
