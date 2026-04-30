const supabase = require('../config/supabase');
const { logAudit } = require('../utils/requestAuditLogger');

const ROLE_ALIASES = {
    admin: ['admin', 'Admin'],
    store_manager: ['store_manager', 'Store Manager', 'stock_manager', 'stock manager'],
    department_head: ['department_head', 'Department Head'],
    department_staff: ['department_staff', 'Department Staff']
};

const normalizeRole = (role) => String(role || '').trim().toLowerCase().replace(/\s+/g, '_');

const hasAnyRole = (role, expectedNormalizedRoles) => {
    const normalized = normalizeRole(role);
    return expectedNormalizedRoles.includes(normalized);
};

const isDepartmentUser = (role) => hasAnyRole(role, ['department_staff', 'department_head']);
const canApprove = (role) => hasAnyRole(role, ['store_manager', 'stock_manager', 'admin']);
const canViewAll = (role) => hasAnyRole(role, ['store_manager', 'stock_manager', 'admin']);
const canAddRequestNotes = (role) => hasAnyRole(role, ['store_manager', 'stock_manager', 'admin']);
const isAdmin = (role) => hasAnyRole(role, ['admin']);

const requestSelect = `
    *,
    requester:requested_by(id,name,username,role,department),
    stock_request_items(
        id,
        request_id,
        item_id,
        quantity,
        need_date,
        reason,
        item:item_id(id,item_id,item_name,quantity,category)
    )
`;

const getUserProfile = async (userId) => {
    const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('id', userId)
        .single();

    if (error || !data) throw new Error('Unable to resolve current user profile');
    return data;
};

const getDepartmentFromProfile = (profile) => {
    const candidate = String(profile.department || profile.epartment || '').trim();
    return candidate || null;
};

const mapRequestBodyToItems = (body) => {
    if (Array.isArray(body.items) && body.items.length > 0) {
        return body.items;
    }

    if (body.itemId && body.quantity && body.needDate && body.reason) {
        return [{
            itemId: body.itemId,
            quantity: body.quantity,
            needDate: body.needDate,
            reason: body.reason
        }];
    }

    return [];
};

const sanitizeItems = (items) => {
    return (items || []).map((item) => ({
        item_id: item.itemId,
        quantity: Number(item.quantity),
        need_date: item.needDate,
        reason: String(item.reason || '').trim()
    }));
};

const buildRequestedQuantityByItem = (request) => {
    const items = Array.isArray(request?.stock_request_items) ? request.stock_request_items : [];
    const requestedQuantityByItem = new Map();

    for (const item of items) {
        const itemId = item?.item_id;
        const quantity = Number(item?.quantity || 0);
        if (!itemId || !Number.isFinite(quantity) || quantity <= 0) continue;
        requestedQuantityByItem.set(itemId, (requestedQuantityByItem.get(itemId) || 0) + quantity);
    }

    return requestedQuantityByItem;
};

const deductInventoryForApprovedRequest = async (request) => {
    const requestedQuantityByItem = buildRequestedQuantityByItem(request);
    if (requestedQuantityByItem.size === 0) {
        return { updatedRows: [], requestedQuantityByItem };
    }

    const itemIds = Array.from(requestedQuantityByItem.keys());
    const { data: stockRows, error: stockError } = await supabase
        .from('items')
        .select('id,item_name,quantity')
        .in('id', itemIds);

    if (stockError) throw stockError;

    const stockByItemId = new Map((stockRows || []).map((row) => [row.id, row]));
    const insufficientItems = [];

    for (const [itemId, requestedQty] of requestedQuantityByItem.entries()) {
        const stockRow = stockByItemId.get(itemId);
        const availableQty = Number(stockRow?.quantity || 0);
        if (!stockRow || availableQty < requestedQty) {
            insufficientItems.push({
                itemId,
                itemName: stockRow?.item_name || 'Unknown Item',
                requested: requestedQty,
                available: availableQty
            });
        }
    }

    if (insufficientItems.length > 0) {
        const details = insufficientItems
            .map((item) => `${item.itemName} (requested: ${item.requested}, available: ${item.available})`)
            .join(', ');
        throw new Error(`Insufficient stock to approve request: ${details}`);
    }

    const updatedRows = [];
    try {
        for (const [itemId, requestedQty] of requestedQuantityByItem.entries()) {
            const current = stockByItemId.get(itemId);
            const currentQty = Number(current?.quantity || 0);
            const nextQty = currentQty - requestedQty;

            const { data: updatedRow, error: updateError } = await supabase
                .from('items')
                .update({ quantity: nextQty })
                .eq('id', itemId)
                .eq('quantity', currentQty)
                .select('id,item_name,quantity')
                .single();

            if (updateError || !updatedRow) {
                throw new Error(`Stock changed while approving ${current?.item_name || 'an item'}. Please retry approval.`);
            }

            updatedRows.push({
                id: itemId,
                item_name: current?.item_name,
                previous_quantity: currentQty,
                new_quantity: Number(updatedRow.quantity || 0)
            });
        }

        return { updatedRows, requestedQuantityByItem };
    } catch (err) {
        for (const row of updatedRows) {
            await supabase
                .from('items')
                .update({ quantity: row.previous_quantity })
                .eq('id', row.id);
        }
        throw err;
    }
};

const rollbackInventoryDeduction = async ({ updatedRows }) => {
    if (!Array.isArray(updatedRows) || updatedRows.length === 0) return;

    for (const row of updatedRows) {
        await supabase
            .from('items')
            .update({ quantity: row.previous_quantity })
            .eq('id', row.id);
    }
};

const recordUsageForApprovedRequest = async ({ request, approvedBy }) => {
    const items = Array.isArray(request?.stock_request_items) ? request.stock_request_items : [];
    if (items.length === 0) return;

    const rows = items
        .filter((item) => item?.id && item?.item_id && Number(item?.quantity) > 0)
        .map((item) => ({
            item_id: item.item_id,
            request_id: request.id,
            request_item_id: item.id,
            department: request.department,
            quantity_used: Number(item.quantity),
            // Track usage in the month requested by the item row.
            usage_date: item.need_date ? `${item.need_date}T00:00:00.000Z` : new Date().toISOString(),
            created_by: approvedBy || null
        }));

    if (rows.length === 0) return;

    const { error } = await supabase
        .from('item_usage_logs')
        .upsert(rows, { onConflict: 'request_item_id' });

    if (error) {
        console.error('[Usage Log] Error recording usage:', error.message);
    }
};

/**
 * Persist approved requests into the separate 'approved_requests' table
 * used for the "Old Approved Requests" archive and report generation.
 */
const saveToApprovedRequestsTable = async ({ request, approverProfile }) => {
    try {
        const items = Array.isArray(request?.stock_request_items) ? request.stock_request_items : [];
        if (items.length === 0) return;

        // Map the normalized stock_request + items into the flat approved_requests schema
        // The user specified request_id must match the Request ID (e.g., R0001) if available.
        // Fallback to hex ID for safety.
        const baseId = request.request_no || request.id.toString().slice(0, 8).toUpperCase();
        
        const rows = items.map((item, idx) => ({
            request_id: items.length > 1 ? `${baseId}-${idx + 1}` : baseId,
            status: 'Approved',
            department: request.department || 'N/A',
            requester: request.requester?.name || 'Unknown',
            item_name: item.item?.item_name || 'N/A',
            type: item.item?.category || 'General',
            quantity: Number(item.quantity) || 0,
            need_date: item.need_date,
            created_date: request.created_at || new Date().toISOString(),
            approved_by: approverProfile?.name || 'Store Manager',
            approved_date: new Date().toISOString()
        }));

        const { error } = await supabase.from('approved_requests').insert(rows);
        if (error) {
            console.error('[Archive] Failed to insert into approved_requests:', error.message);
        } else {
            console.log(`[Archive] Successfully synced ${rows.length} item(s) to approved_requests table`);
        }
    } catch (err) {
        console.error('[Archive] Logic error during persistence:', err.message);
    }
};

const getRequestById = async (id) => {
    const { data, error } = await supabase
        .from('stock_requests')
        .select(requestSelect)
        .eq('id', id)
        .single();

    if (error || !data) return null;
    return data;
};

const canAccessRequest = (role, userDepartment, requestDepartment) => {
    if (canViewAll(role)) return true;
    return String(userDepartment || '') === String(requestDepartment || '');
};

const getResubmittedSourceIdSet = async (requestIds) => {
    const ids = Array.isArray(requestIds) ? requestIds.filter(Boolean) : [];
    if (ids.length === 0) return new Set();

    const { data, error } = await supabase
        .from('audit_request')
        .select('record_id')
        .eq('action', 'resubmit_request')
        .in('record_id', ids);

    if (error) throw error;

    return new Set((data || []).map((row) => row.record_id).filter(Boolean));
};

const hasBeenResubmittedSource = async (requestId) => {
    if (!requestId) return false;

    const { data, error } = await supabase
        .from('audit_request')
        .select('id')
        .eq('action', 'resubmit_request')
        .eq('record_id', requestId)
        .limit(1);

    if (error) throw error;
    return Array.isArray(data) && data.length > 0;
};

const getRequestNoteMap = async (requestIds) => {
    const ids = Array.isArray(requestIds) ? requestIds.filter(Boolean) : [];
    if (ids.length === 0) return new Map();

    const { data, error } = await supabase
        .from('audit_request')
        .select('record_id,new_value,timestamp')
        .eq('action', 'request_note')
        .in('record_id', ids)
        .order('timestamp', { ascending: false });

    if (error) throw error;

    const map = new Map();
    (data || []).forEach((row) => {
        const requestId = row?.record_id;
        if (!requestId || map.has(requestId)) return;

        const note = String(row?.new_value?.note || '').trim();
        map.set(requestId, note || null);
    });

    return map;
};

const getRequestNoteListMap = async (requestIds) => {
    const ids = Array.isArray(requestIds) ? requestIds.filter(Boolean) : [];
    if (ids.length === 0) return new Map();

    const { data, error } = await supabase
        .from('audit_request')
        .select('record_id,new_value,timestamp')
        .eq('action', 'request_note')
        .in('record_id', ids)
        .order('timestamp', { ascending: false });

    if (error) throw error;

    const map = new Map();
    (data || []).forEach((row) => {
        const requestId = row?.record_id;
        if (!requestId) return;

        const note = String(row?.new_value?.note || '').trim();
        if (!note) return;

        if (!map.has(requestId)) map.set(requestId, []);
        map.get(requestId).push(note);
    });

    return map;
};

const deriveRequestStatusLabel = ({ status, hasResubmitReason, hasRequestNote }) => {
    const normalizedStatus = String(status || '').trim().toLowerCase();
    if (normalizedStatus !== 'pending') return status;

    if (hasRequestNote) return 'consider';
    if (hasResubmitReason) return 'resubmitted';
    return status;
};

const getResubmitReasonByRequestIdMap = async (requestIds) => {
    const ids = Array.isArray(requestIds) ? requestIds.filter(Boolean) : [];
    if (ids.length === 0) return new Map();

    const { data, error } = await supabase
        .from('audit_request')
        .select('record_id,new_value,timestamp')
        .in('action', ['resubmit_reason', 'resubmit_request'])
        .in('record_id', ids)
        .order('timestamp', { ascending: false });

    if (error) throw error;

    const map = new Map();
    (data || []).forEach((row) => {
        const requestId = row?.record_id;
        if (!requestId || map.has(requestId)) return;

        const reason = String(row?.new_value?.resubmit_reason || '').trim();
        map.set(requestId, reason || null);
    });

    // Backward-compatible fallback: derive reason from resubmit_request logs
    // where new_value.new_request_id references the resubmitted request.
    const unresolvedIds = ids.filter((id) => !map.has(id));
    if (unresolvedIds.length > 0) {
        const { data: fallbackRows, error: fallbackError } = await supabase
            .from('audit_request')
            .select('new_value,timestamp')
            .eq('action', 'resubmit_request')
            .order('timestamp', { ascending: false })
            .limit(5000);

        if (fallbackError) throw fallbackError;

        const unresolvedSet = new Set(unresolvedIds.map(String));
        (fallbackRows || []).forEach((row) => {
            const newRequestId = String(row?.new_value?.new_request_id || '').trim();
            if (!newRequestId || !unresolvedSet.has(newRequestId) || map.has(newRequestId)) return;

            const reason = String(row?.new_value?.resubmit_reason || '').trim();
            if (reason) {
                map.set(newRequestId, reason);
            }
        });
    }

    return map;
};

let requestNoSchemaReady = false;

const ensureRequestNoSchema = async () => {
    if (requestNoSchemaReady) return;

    // Probe the real table instead of querying information_schema through PostgREST.
    const { error } = await supabase
        .from('stock_requests')
        .select('request_no')
        .limit(1);

    if (error) {
        const msg = String(error.message || '').toLowerCase();
        const missingRequestNo =
            msg.includes('request_no') ||
            msg.includes('column') ||
            error.code === '42703' ||
            error.code === 'PGRST204';

        if (missingRequestNo) {
            throw new Error('Database column public.stock_requests.request_no is missing. Please run stock_request_schema.sql migration.');
        }

        throw error;
    }

    requestNoSchemaReady = true;
};

const buildRequestNo = (value) => `R${String(value).padStart(4, '0')}`;

const getNextRequestNo = async () => {
    await ensureRequestNoSchema();

    const { data, error } = await supabase
        .from('stock_requests')
        .select('request_no, created_at')
        .not('request_no', 'is', null)
        .order('created_at', { ascending: false })
        .limit(1);

    if (error) throw error;

    const latest = Array.isArray(data) && data.length > 0 ? String(data[0].request_no || '') : '';
    const match = latest.match(/^R(\d+)$/i);
    const nextValue = match ? Number(match[1]) + 1 : 1;
    return buildRequestNo(nextValue);
};

const createRequestRow = async ({ department, requestedBy }) => {
    await ensureRequestNoSchema();

    for (let attempt = 0; attempt < 5; attempt += 1) {
        const requestNo = await getNextRequestNo();
        const { data, error } = await supabase
            .from('stock_requests')
            .insert([{
                request_no: requestNo,
                department,
                requested_by: requestedBy,
                status: 'pending',
                reject_reason: null
            }])
            .select('*')
            .single();

        if (!error && data) return data;

        const duplicateRequestNo = String(error?.message || '').toLowerCase().includes('request_no') || error?.code === '23505';
        if (!duplicateRequestNo) throw error;
    }

    throw new Error('Failed to generate request number');
};

exports.getItemsForRequests = async (_req, res) => {
    try {
        const { data, error } = await supabase
            .from('items')
            .select('id,item_id,item_name,category,quantity')
            .order('item_name', { ascending: true });

        if (error) throw error;
        return res.json({ data: data || [] });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to load items' });
    }
};

exports.getDepartments = async (_req, res) => {
    try {
        const { data: requestData, error: requestError } = await supabase
            .from('stock_requests')
            .select('department')
            .neq('department', null);

        if (requestError) throw requestError;

        const { data: userData, error: userError } = await supabase
            .from('users')
            .select('department')
            .neq('department', null);

        if (userError) throw userError;

        const departments = new Set();
        
        if (Array.isArray(requestData)) {
            requestData.forEach((r) => {
                if (r.department) departments.add(String(r.department).trim());
            });
        }

        if (Array.isArray(userData)) {
            userData.forEach((u) => {
                if (u.department) departments.add(String(u.department).trim());
            });
        }

        const uniqueDepartments = Array.from(departments).sort();
        return res.json({ data: uniqueDepartments });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to load departments' });
    }
};

exports.createRequest = async (req, res) => {
    try {
        const profile = await getUserProfile(req.user.id);
        const role = req.user.role;
        const roleIsDepartment = isDepartmentUser(role);

        const requestedItems = mapRequestBodyToItems(req.body);
        if (requestedItems.length === 0) {
            return res.status(400).json({ error: 'At least one request item is required' });
        }

        const sanitizedItems = sanitizeItems(requestedItems);
        const invalid = sanitizedItems.some((x) => !x.item_id || !x.need_date || !x.reason || !Number.isFinite(x.quantity) || x.quantity <= 0);
        if (invalid) {
            return res.status(400).json({ error: 'Each item must include itemId, quantity (>0), needDate, and reason' });
        }

        let department = req.body.departmentId || req.body.department;
        if (roleIsDepartment) {
            department = getDepartmentFromProfile(profile);
        }

        if (!department) {
            return res.status(400).json({ error: 'Department is not configured for your account' });
        }

        const createdRequest = await createRequestRow({
            department,
            requestedBy: req.user.id
        });

        const itemsPayload = sanitizedItems.map((x) => ({ ...x, request_id: createdRequest.id }));
        const { error: itemInsertError } = await supabase.from('stock_request_items').insert(itemsPayload);

        if (itemInsertError) {
            await supabase.from('stock_requests').delete().eq('id', createdRequest.id);
            throw itemInsertError;
        }

        const fullRequest = await getRequestById(createdRequest.id);

        await logAudit(
            req.user.id,
            'create_request',
            'stock_requests',
            createdRequest.id,
            null,
            fullRequest
        );

        return res.status(201).json({ data: fullRequest });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to create request' });
    }
};

exports.getRequests = async (req, res) => {
    try {
        const profile = await getUserProfile(req.user.id);
        const department = getDepartmentFromProfile(profile);
        const role = req.user.role;

        let query = supabase
            .from('stock_requests')
            .select(requestSelect)
            .order('created_at', { ascending: false });

        if (!canViewAll(role)) {
            if (!department) return res.json({ data: [] });
            query = query.eq('department', department);
        } else if (req.query.departmentId) {
            query = query.eq('department', req.query.departmentId);
        } else if (req.query.department) {
            query = query.eq('department', req.query.department);
        }

        if (req.query.status) {
            query = query.eq('status', String(req.query.status).toLowerCase());
        }

        const { data, error } = await query;
        if (error) throw error;

        const rows = data || [];
        const resubmittedSourceIds = await getResubmittedSourceIdSet(rows.map((row) => row.id));
        const resubmitReasonMap = await getResubmitReasonByRequestIdMap(rows.map((row) => row.id));
        const requestNoteMap = await getRequestNoteMap(rows.map((row) => row.id));
        const requestNoteListMap = await getRequestNoteListMap(rows.map((row) => row.id));
        const mapped = rows.map((row) => ({
            ...row,
            is_resubmitted_source: resubmittedSourceIds.has(row.id),
            resubmit_reason: resubmitReasonMap.get(row.id) || null,
            request_note: requestNoteMap.get(row.id) || null,
            request_notes: requestNoteListMap.get(row.id) || [],
            status_label: deriveRequestStatusLabel({
                status: row.status,
                hasResubmitReason: Boolean(resubmitReasonMap.get(row.id)),
                hasRequestNote: Boolean(requestNoteMap.get(row.id))
            })
        }));

        return res.json({ data: mapped });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch requests' });
    }
};

exports.getRequestById = async (req, res) => {
    try {
        const profile = await getUserProfile(req.user.id);
        const department = getDepartmentFromProfile(profile);

        const record = await getRequestById(req.params.id);
        if (!record) return res.status(404).json({ error: 'Request not found' });

        if (!canAccessRequest(req.user.role, department, record.department)) {
            return res.status(403).json({ error: 'Access denied for this request' });
        }

        const resubmittedSource = await hasBeenResubmittedSource(record.id);
        const resubmitReasonMap = await getResubmitReasonByRequestIdMap([record.id]);
        const requestNoteMap = await getRequestNoteMap([record.id]);
        const requestNoteListMap = await getRequestNoteListMap([record.id]);
        return res.json({
            data: {
                ...record,
                is_resubmitted_source: resubmittedSource,
                resubmit_reason: resubmitReasonMap.get(record.id) || null,
                request_note: requestNoteMap.get(record.id) || null,
                request_notes: requestNoteListMap.get(record.id) || [],
                status_label: deriveRequestStatusLabel({
                    status: record.status,
                    hasResubmitReason: Boolean(resubmitReasonMap.get(record.id)),
                    hasRequestNote: Boolean(requestNoteMap.get(record.id))
                })
            }
        });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch request' });
    }
};

exports.updateRequest = async (req, res) => {
    try {
        const current = await getRequestById(req.params.id);
        if (!current) return res.status(404).json({ error: 'Request not found' });

        const profile = await getUserProfile(req.user.id);
        const department = getDepartmentFromProfile(profile);
        const role = req.user.role;

        if (!canAccessRequest(role, department, current.department)) {
            return res.status(403).json({ error: 'Access denied for this request' });
        }

        if (current.status === 'approved') {
            return res.status(400).json({ error: 'Approved requests cannot be edited' });
        }

        if (isDepartmentUser(role) && !['pending', 'rejected'].includes(current.status)) {
            return res.status(400).json({ error: 'You can only edit pending or rejected requests' });
        }

        if (canViewAll(role) && current.status === 'rejected') {
            return res.status(400).json({ error: 'Rejected requests cannot be edited by admin or store manager' });
        }

        if (current.status === 'rejected') {
            const alreadyResubmitted = await hasBeenResubmittedSource(current.id);
            if (alreadyResubmitted) {
                return res.status(400).json({ error: 'This rejected request is locked after resubmission and can only be viewed' });
            }
        }

        const requestedItems = mapRequestBodyToItems(req.body);
        const sanitizedItems = sanitizeItems(requestedItems);

        const invalid = sanitizedItems.some((x) => !x.item_id || !x.need_date || !x.reason || !Number.isFinite(x.quantity) || x.quantity <= 0);
        if (requestedItems.length > 0 && invalid) {
            return res.status(400).json({ error: 'Each item must include itemId, quantity (>0), needDate, and reason' });
        }

        const updates = { updated_at: new Date().toISOString() };

        if (canViewAll(role) && (req.body.departmentId || req.body.department)) {
            updates.department = req.body.departmentId || req.body.department;
        }

        const { error: requestUpdateError } = await supabase
            .from('stock_requests')
            .update(updates)
            .eq('id', req.params.id);

        if (requestUpdateError) throw requestUpdateError;

        if (requestedItems.length > 0) {
            const { error: deleteItemsError } = await supabase
                .from('stock_request_items')
                .delete()
                .eq('request_id', req.params.id);

            if (deleteItemsError) throw deleteItemsError;

            const itemsPayload = sanitizedItems.map((x) => ({ ...x, request_id: req.params.id }));
            const { error: insertItemsError } = await supabase
                .from('stock_request_items')
                .insert(itemsPayload);

            if (insertItemsError) throw insertItemsError;
        }

        const updated = await getRequestById(req.params.id);

        await logAudit(
            req.user.id,
            'update_request',
            'stock_requests',
            req.params.id,
            current,
            updated
        );

        return res.json({ data: updated });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to update request' });
    }
};

exports.deleteRequest = async (req, res) => {
    try {
        const current = await getRequestById(req.params.id);
        if (!current) return res.status(404).json({ error: 'Request not found' });

        const profile = await getUserProfile(req.user.id);
        const department = getDepartmentFromProfile(profile);
        const role = req.user.role;

        if (!canAccessRequest(role, department, current.department)) {
            return res.status(403).json({ error: 'Access denied for this request' });
        }

        if (current.status === 'approved') {
            return res.status(400).json({ error: 'Approved requests cannot be deleted' });
        }

        if (!isAdmin(role) && !isDepartmentUser(role)) {
            return res.status(403).json({ error: 'Only department users or admin can delete requests' });
        }

        if (canViewAll(role) && current.status === 'rejected') {
            return res.status(400).json({ error: 'Rejected requests cannot be deleted by admin or store manager' });
        }

        if (current.status === 'rejected') {
            const alreadyResubmitted = await hasBeenResubmittedSource(current.id);
            if (alreadyResubmitted) {
                return res.status(400).json({ error: 'This rejected request is locked after resubmission and can only be viewed' });
            }
        }

        const { error } = await supabase.from('stock_requests').delete().eq('id', req.params.id);
        if (error) throw error;

        await logAudit(
            req.user.id,
            'delete_request',
            'stock_requests',
            req.params.id,
            current,
            null
        );

        return res.json({ message: 'Request deleted successfully' });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to delete request' });
    }
};

exports.approveRequest = async (req, res) => {
    try {
        if (!canApprove(req.user.role)) {
            return res.status(403).json({ error: 'Only store manager or admin can approve requests' });
        }

        const current = await getRequestById(req.params.id);
        if (!current) return res.status(404).json({ error: 'Request not found' });

        if (!['pending', 'consider'].includes(String(current.status || '').toLowerCase())) {
            return res.status(400).json({ error: 'Only pending or consider requests can be approved' });
        }

        let inventoryUpdate = null;
        try {
            inventoryUpdate = await deductInventoryForApprovedRequest(current);
        } catch (stockErr) {
            return res.status(400).json({ error: stockErr.message || 'Insufficient stock to approve request' });
        }

        const { error } = await supabase
            .from('stock_requests')
            .update({ status: 'approved', reject_reason: null })
            .eq('id', req.params.id);

        if (error) {
            await rollbackInventoryDeduction(inventoryUpdate || {});
            throw error;
        }

        // Fetch everything again so we have item details and requester name
        const updated = await getRequestById(req.params.id);
        const approverProfile = await getUserProfile(req.user.id);

        try {
            // 1. Record in usage logs (for dashboard charts)
            await recordUsageForApprovedRequest({ request: updated, approvedBy: req.user.id });
            
            // 2. Archive to approved_requests table (for "Old Requests" view and PDF/CSV reports)
            await saveToApprovedRequestsTable({ request: updated, approverProfile });
        } catch (postApprovalErr) {
            console.error('[Approval Workflow] Background task failed:', postApprovalErr.message);
            // We don't roll back the approval if archiving fails, to avoid confusing the user,
            // but we log it for admin investigation.
        }

        await logAudit(
            req.user.id,
            'approve_request',
            'stock_requests',
            req.params.id,
            current,
            updated
        );

        return res.json({ data: updated });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to approve request' });
    }
};

exports.rejectRequest = async (req, res) => {
    try {
        if (!canApprove(req.user.role)) {
            return res.status(403).json({ error: 'Only store manager or admin can reject requests' });
        }

        const rejectReason = String(req.body.rejectReason || '').trim();
        if (!rejectReason) {
            return res.status(400).json({ error: 'Reject reason is required' });
        }

        const current = await getRequestById(req.params.id);
        if (!current) return res.status(404).json({ error: 'Request not found' });

        if (!['pending', 'consider'].includes(String(current.status || '').toLowerCase())) {
            return res.status(400).json({ error: 'Only pending or consider requests can be rejected' });
        }

        const { error } = await supabase
            .from('stock_requests')
            .update({ status: 'rejected', reject_reason: rejectReason })
            .eq('id', req.params.id);

        if (error) throw error;

        const updated = await getRequestById(req.params.id);

        await logAudit(
            req.user.id,
            'reject_request',
            'stock_requests',
            req.params.id,
            current,
            updated
        );

        return res.json({ data: updated });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to reject request' });
    }
};

exports.resubmitRequest = async (req, res) => {
    try {
        if (!isDepartmentUser(req.user.role)) {
            return res.status(403).json({ error: 'Only department users can resubmit rejected requests' });
        }

        const resubmitReason = String(req.body?.resubmitReason || '').trim();
        if (!resubmitReason) {
            return res.status(400).json({ error: 'Resubmit reason is required' });
        }

        const current = await getRequestById(req.params.id);
        if (!current) return res.status(404).json({ error: 'Request not found' });

        if (current.status !== 'rejected') {
            return res.status(400).json({ error: 'Only rejected requests can be resubmitted' });
        }

        const alreadyResubmitted = await hasBeenResubmittedSource(current.id);
        if (alreadyResubmitted) {
            return res.status(400).json({ error: 'This rejected request has already been resubmitted once' });
        }

        const profile = await getUserProfile(req.user.id);
        const department = getDepartmentFromProfile(profile);

        if (String(department || '') !== String(current.department || '')) {
            return res.status(403).json({ error: 'Access denied for this request' });
        }

        const requestedItems = mapRequestBodyToItems(req.body);
        let itemsToUse = [];
        if (requestedItems.length > 0) {
            itemsToUse = sanitizeItems(requestedItems);
        } else {
            itemsToUse = (current.stock_request_items || []).map((item) => ({
                item_id: item.item_id,
                quantity: Number(item.quantity),
                need_date: item.need_date,
                reason: String(item.reason || '').trim()
            }));
        }

        const invalid = itemsToUse.some((x) => !x.item_id || !x.need_date || !x.reason || !Number.isFinite(x.quantity) || x.quantity <= 0);
        if (itemsToUse.length === 0 || invalid) {
            return res.status(400).json({ error: 'Each item must include itemId, quantity (>0), needDate, and reason' });
        }

        const newRequest = await createRequestRow({
            department: current.department,
            requestedBy: req.user.id
        });

        const itemsPayload = itemsToUse.map((x) => ({ ...x, request_id: newRequest.id }));
        const { error: insertItemsError } = await supabase
            .from('stock_request_items')
            .insert(itemsPayload);
        if (insertItemsError) throw insertItemsError;

        const createdRequest = await getRequestById(newRequest.id);

        await logAudit(
            req.user.id,
            'create_request',
            'stock_requests',
            newRequest.id,
            null,
            createdRequest
        );

        await logAudit(
            req.user.id,
            'resubmit_request',
            'stock_requests',
            req.params.id,
            current,
            {
                source_request_id: current.id,
                new_request_id: newRequest.id,
                department: current.department,
                item_count: itemsPayload.length,
                status: 'pending',
                resubmit_reason: resubmitReason
            }
        );

        await logAudit(
            req.user.id,
            'resubmit_reason',
            'stock_requests',
            newRequest.id,
            null,
            {
                source_request_id: current.id,
                resubmit_reason: resubmitReason
            }
        );

        return res.json({ data: createdRequest, sourceRequestId: current.id });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to resubmit request' });
    }
};

exports.addRequestNote = async (req, res) => {
    try {
        if (!canAddRequestNotes(req.user.role)) {
            return res.status(403).json({ error: 'Only admin or store manager can add request notes' });
        }

        const note = String(req.body?.note || '').trim();
        if (!note) {
            return res.status(400).json({ error: 'Note is required' });
        }

        const current = await getRequestById(req.params.id);
        if (!current) return res.status(404).json({ error: 'Request not found' });

        const resubmitReasonMap = await getResubmitReasonByRequestIdMap([current.id]);
        if (!resubmitReasonMap.get(current.id)) {
            return res.status(400).json({ error: 'Notes can only be added to resubmitted requests' });
        }

        const { data: previousNotes, error: noteFetchError } = await supabase
            .from('audit_request')
            .select('new_value,timestamp')
            .eq('action', 'request_note')
            .eq('record_id', current.id)
            .order('timestamp', { ascending: false })
            .limit(1);

        if (noteFetchError) throw noteFetchError;

        const { error: statusUpdateError } = await supabase
            .from('stock_requests')
            .update({ status: 'consider' })
            .eq('id', current.id);

        if (statusUpdateError) throw statusUpdateError;

        await logAudit(
            req.user.id,
            'request_note',
            'stock_requests',
            current.id,
            Array.isArray(previousNotes) && previousNotes.length > 0 ? previousNotes[0]?.new_value || null : null,
            {
                note,
                status: 'consider'
            }
        );

        const updated = await getRequestById(req.params.id);
        const requestNoteMap = await getRequestNoteMap([current.id]);
        const requestNoteListMap = await getRequestNoteListMap([current.id]);

        return res.json({
            data: {
                ...updated,
                request_note: requestNoteMap.get(current.id) || null,
                request_notes: requestNoteListMap.get(current.id) || [],
                status_label: 'consider'
            }
        });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to save request note' });
    }
};

exports.getAuditRequests = async (req, res) => {
    try {
        // Check if user is Admin (more flexible role checking)
        if (!isAdmin(req.user.role)) {
            return res.status(403).json({ error: 'Only admin can view request audit logs' });
        }

        // Fetch all audit records with user details
        const { data, error } = await supabase
            .from('audit_request')
            .select(`
                id,
                action,
                table_name,
                record_id,
                timestamp,
                user_id,
                user:user_id(id, name, username, email)
            `)
            .order('timestamp', { ascending: false });

        if (error) {
            console.error('Audit fetch error:', error);
            throw error;
        }

        return res.json({ data: data || [] });
    } catch (err) {
        console.error('Failed to fetch audit logs:', err);
        return res.status(500).json({ error: err.message || 'Failed to fetch request audit logs' });
    }
};

exports.allowedRequestRoles = [
    ...ROLE_ALIASES.admin,
    ...ROLE_ALIASES.store_manager,
    ...ROLE_ALIASES.department_head,
    ...ROLE_ALIASES.department_staff
];

exports.allowedAdminRoles = [...ROLE_ALIASES.admin];
