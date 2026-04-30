const express = require('express');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const supabase = require('../config/supabase');

const router = express.Router();

// GET /approved-requests/ping — public health check (no auth needed)
router.get('/ping', async (_req, res) => {
    try {
        const { count, error } = await supabase
            .from('approved_requests')
            .select('*', { count: 'exact', head: true });

        if (error) {
            return res.json({ ok: false, error: error.message });
        }
        return res.json({ ok: true, count, message: `Found ${count} row(s) in approved_requests` });
    } catch (err) {
        return res.json({ ok: false, error: err.message });
    }
});

// GET /approved-requests — fetch all rows from the approved_requests table
router.get('/', authenticateToken, authorizeRole(['admin', 'store_manager', 'stock_manager', 'Admin', 'Store Manager', 'stock manager']), async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('approved_requests')
            .select('*')
            .order('approved_date', { ascending: false });

        if (error) {
            console.error('[approved-requests] Supabase error:', error);
            throw error;
        }

        const rows = Array.isArray(data) ? data : [];
        console.log(`[approved-requests] Returning ${rows.length} rows from approved_requests table`);
        return res.json({ data: rows });

    } catch (err) {
        console.error('[approved-requests] Handler error:', err);
        return res.status(500).json({ error: err.message || 'Failed to fetch approved requests' });
    }
});

module.exports = router;
