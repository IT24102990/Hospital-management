const supabase = require('../config/supabase');
const { sendFutureBudgetReminderEmail } = require('../utils/email');
const { forecastFutureBudgetDemand } = require('../services/futureBudgetForecastService');

const BUDGET_WINDOW_MONTHS = 2;
const HISTORY_WINDOW_MONTHS = 24;
const REMINDER_SETTINGS_ID = 1;

const allowedBudgetRoles = ['Admin', 'Store Manager'];

const logAudit = async ({ entityId, action, description, performedBy, metadata = null }) => {
    try {
        const { error } = await supabase.from('management_audit_logs').insert([{
            module_name: 'budget',
            entity_id: entityId || null,
            action,
            description,
            performed_by: performedBy || null,
            metadata
        }]);
        if (error) throw error;
    } catch (err) {
        console.error('Budget audit log failed:', err.message || err);
    }
};

const toNumber = (value, fallback = 0) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};

const nonNegativeInt = (value) => {
    const n = Math.floor(toNumber(value, 0));
    return n < 0 ? 0 : n;
};

const nonNegativeMoney = (value) => {
    const n = toNumber(value, 0);
    return n < 0 ? 0 : Number(n.toFixed(2));
};

const formatMonthKey = (value) => {
    if (!value) return null;
    const text = String(value).trim();
    if (!text) return null;
    if (/^\d{4}-\d{2}$/.test(text)) return `${text}-01`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;

    const parsed = new Date(text);
    if (Number.isNaN(parsed.getTime())) return null;

    const year = parsed.getFullYear();
    const month = String(parsed.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}-01`;
};

const normalizeText = (value) => String(value || '').trim().toLowerCase();

const isActiveQuotationDate = (validUntil) => {
    if (!validUntil) return true;
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const expiry = new Date(`${validUntil}T23:59:59`);
    if (Number.isNaN(expiry.getTime())) return true;
    return expiry >= todayStart;
};

const monthStartUtc = (date = new Date()) => {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0, 0));
};

const monthsAgoStartUtc = (monthsAgo) => {
    const nowStart = monthStartUtc(new Date());
    return new Date(Date.UTC(nowStart.getUTCFullYear(), nowStart.getUTCMonth() - monthsAgo, 1, 0, 0, 0, 0));
};

const getLastDayOfMonth = (year, monthIndex) => {
    return new Date(year, monthIndex + 1, 0).getDate();
};

const normalizeReminderDay = (value) => {
    const day = Number(value);
    if (!Number.isInteger(day) || day < 1 || day > 31) return null;
    return day;
};

const toMonthKey = (date = new Date()) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
};

const toDateKey = (date = new Date()) => {
    const y = String(date.getFullYear());
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

const parseDateKey = (value) => {
    const text = String(value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;

    const parsed = new Date(`${text}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed;
};

const toTimeKey = (hour, minute) => {
    const h = String(Math.max(0, Math.min(23, Number(hour) || 0))).padStart(2, '0');
    const m = String(Math.max(0, Math.min(59, Number(minute) || 0))).padStart(2, '0');
    return `${h}:${m}`;
};

const getEffectiveReminderDayForDate = (reminderDay, date = new Date()) => {
    const lastDay = getLastDayOfMonth(date.getFullYear(), date.getMonth());
    return Math.min(reminderDay, lastDay);
};

const getNextReminderDate = (reminderDay, fromDate = new Date()) => {
    let year = fromDate.getFullYear();
    let month = fromDate.getMonth();

    const currentMonthEffectiveDay = Math.min(reminderDay, getLastDayOfMonth(year, month));
    const candidate = new Date(year, month, currentMonthEffectiveDay, 0, 0, 0, 0);

    if (candidate < new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate(), 0, 0, 0, 0)) {
        month += 1;
        if (month > 11) {
            month = 0;
            year += 1;
        }
    }

    const day = Math.min(reminderDay, getLastDayOfMonth(year, month));
    return new Date(year, month, day, 0, 0, 0, 0);
};

const getResolvedNextReminderDate = (settings, fromDate = new Date()) => {
    const reminderDay = Number(settings?.reminder_day || 1);
    const lastSentDate = parseDateKey(settings?.last_auto_sent_date);

    if (lastSentDate && toMonthKey(lastSentDate) === toMonthKey(fromDate)) {
        // Auto reminder for current month is already sent, so show next month's schedule.
        return getNextReminderDate(reminderDay, new Date(fromDate.getFullYear(), fromDate.getMonth() + 1, 1, 0, 0, 0, 0));
    }

    return getNextReminderDate(reminderDay, fromDate);
};

const formatReminderDateText = (reminderDay, reminderHour, reminderMinute) => {
    const dayStr = String(reminderDay).padStart(2, '0');
    const hourStr = String(reminderHour); // No leading zero for hour
    const minuteStr = String(reminderMinute).padStart(2, '0');
    return `Day ${dayStr} of each month at ${hourStr}.${minuteStr}`;
};

const getOrCreateReminderSettings = async () => {
    const { data: existing, error } = await supabase
        .from('future_budget_reminder_settings')
        .select('id,reminder_day,reminder_hour,reminder_minute,enabled,last_auto_sent_date,updated_by,created_at,updated_at')
        .eq('id', REMINDER_SETTINGS_ID)
        .maybeSingle();

    if (error) throw error;

    if (existing) return existing;

    const { data: inserted, error: insertError } = await supabase
        .from('future_budget_reminder_settings')
        .insert([{ id: REMINDER_SETTINGS_ID, reminder_day: 1, reminder_hour: 9, reminder_minute: 0, enabled: true }])
        .select('id,reminder_day,reminder_hour,reminder_minute,enabled,last_auto_sent_date,updated_by,created_at,updated_at')
        .single();

    if (insertError) throw insertError;
    return inserted;
};

const getActiveAdminRecipients = async () => {
    const { data, error } = await supabase
        .from('users')
        .select('email,role,status');

    if (error) throw error;

    const allowedRoles = new Set(['admin', 'store manager']);

    return (data || [])
        .filter((row) => {
            const role = String(row?.role || '').trim().toLowerCase();
            const status = String(row?.status || '').trim().toLowerCase();
            return allowedRoles.has(role) && status === 'active';
        })
        .map((row) => String(row?.email || '').trim())
        .filter((email) => email.length > 0);
};

const sendFutureBudgetReminderInternal = async ({ triggeredBy, markAsAutoSent = false, nowDate = new Date() }) => {
    const settings = await getOrCreateReminderSettings();
    const recipients = await getActiveAdminRecipients();

    if (recipients.length === 0) {
        throw new Error('No active admin or store manager email addresses found for reminder');
    }

    await sendFutureBudgetReminderEmail({
        to: recipients.join(', '),
        reminderDateText: formatReminderDateText(settings.reminder_day, settings.reminder_hour, settings.reminder_minute),
        triggeredBy
    });

    if (markAsAutoSent) {
        const dateKey = toDateKey(nowDate);
        const { error: updateError } = await supabase
            .from('future_budget_reminder_settings')
            .update({
                last_auto_sent_date: dateKey,
                updated_at: new Date().toISOString()
            })
            .eq('id', REMINDER_SETTINGS_ID);

        if (updateError) throw updateError;
    }

    return {
        reminderDay: settings.reminder_day,
        reminderHour: settings.reminder_hour,
        reminderMinute: settings.reminder_minute,
        recipients
    };
};

const getLowestQuotationMap = async () => {
    const { data, error } = await supabase
        .from('quotations')
        .select('item_id,unit_price,supplier_id,valid_until,created_at,suppliers(name,status)');

    if (error) throw error;

    const lowestByItem = new Map();

    const activeRows = (data || []).filter((row) => isActiveQuotationDate(row?.valid_until));

    // Keep latest quotation per item + supplier pair.
    const latestByItemSupplier = new Map();
    activeRows.forEach((row) => {
        const itemId = row?.item_id;
        const supplierId = row?.supplier_id;
        if (!itemId || !supplierId) return;

        const key = `${itemId}::${supplierId}`;
        const existing = latestByItemSupplier.get(key);
        const rowTime = new Date(row?.created_at || 0).getTime();
        const existingTime = new Date(existing?.created_at || 0).getTime();

        if (!existing || rowTime >= existingTime) {
            latestByItemSupplier.set(key, row);
        }
    });

    latestByItemSupplier.forEach((row) => {
        const itemId = row?.item_id;
        if (!itemId) return;

        const price = nonNegativeMoney(row?.unit_price);
        const existing = lowestByItem.get(itemId);

        if (!existing || price < existing.unitPrice) {
            lowestByItem.set(itemId, {
                unitPrice: price,
                supplierId: row?.supplier_id || null,
                supplierName: row?.suppliers?.name || null,
                supplierStatus: row?.suppliers?.status || null
            });
        }
    });

    return lowestByItem;
};

const getItems = async () => {
    const { data, error } = await supabase
        .from('items')
        .select('id,item_id,item_name,quantity,category')
        .order('item_name', { ascending: true });

    if (error) throw error;
    return data || [];
};

const getHistoricalUsageLogs = async (items = []) => {
    const historyStart = monthsAgoStartUtc(HISTORY_WINDOW_MONTHS);

    const byNameType = new Map();
    const byName = new Map();
    (items || []).forEach((item) => {
        const itemId = item?.id;
        const itemName = normalizeText(item?.item_name);
        const itemType = normalizeText(item?.category);
        if (!itemId || !itemName) return;

        byNameType.set(`${itemName}::${itemType}`, itemId);
        if (!byName.has(itemName)) byName.set(itemName, itemId);
    });

    const pageSize = 1000;
    const rows = [];
    let offset = 0;

    while (true) {
        const { data, error } = await supabase
            .from('approved_requests')
            .select('item_name,type,quantity,department,approved_date,status')
            .eq('status', 'Approved')
            .gte('approved_date', historyStart.toISOString())
            .order('approved_date', { ascending: true })
            .range(offset, offset + pageSize - 1);

        if (error) throw error;

        const batch = Array.isArray(data) ? data : [];
        rows.push(...batch);

        if (batch.length < pageSize) {
            break;
        }

        offset += pageSize;
    }

    return rows.map((row) => ({
        item_id: (() => {
            const itemName = normalizeText(row?.item_name);
            const itemType = normalizeText(row?.type);
            if (!itemName) return null;
            return byNameType.get(`${itemName}::${itemType}`) || byName.get(itemName) || null;
        })(),
        department: row?.department || null,
        quantity_used: toNumber(row?.quantity, 0),
        usage_date: row?.approved_date || null,
        item_name: row?.item_name || null,
        type: row?.type || null
    }));
};

const buildBudgetRow = ({ item, predictedQuantity, quotationInfo, createdBy, requiredQuantityOverride, modifiedReason, status }) => {
    const currentStock = nonNegativeInt(item?.quantity || 0);
    const predicted = nonNegativeInt(predictedQuantity);

    let requiredQuantity = requiredQuantityOverride === undefined
        ? nonNegativeInt(predicted - currentStock)
        : nonNegativeInt(requiredQuantityOverride);

    if (requiredQuantity < 0) requiredQuantity = 0;

    const unitPrice = nonNegativeMoney(quotationInfo?.unitPrice || 0);

    return {
        item_id: item.id,
        predicted_quantity: predicted,
        current_stock: currentStock,
        required_quantity: requiredQuantity,
        unit_price: unitPrice,
        total_price: Number((requiredQuantity * unitPrice).toFixed(2)),
        supplier_id: quotationInfo?.supplierId || null,
        modified_reason: modifiedReason || null,
        status: status || 'Generated',
        forecast_month: formatMonthKey(item?.forecastMonth),
        created_by: createdBy || null,
        updated_by: createdBy || null
    };
};

const mergePredictedBudgetRows = (predictedRows = [], itemById, quotationMap, createdBy) => {
    const rowsByItemId = new Map();

    (predictedRows || []).forEach((prediction) => {
        const itemId = prediction?.item_id;
        const item = itemById.get(itemId);
        if (!item) return;

        const predictedQuantity = nonNegativeInt(prediction?.predicted_quantity || 0);
        const currentStock = nonNegativeInt(item.quantity || 0);
        if (predictedQuantity <= currentStock) return;

        const quotationInfo = quotationMap.get(item.id) || null;
        const forecastMonth = formatMonthKey(prediction?.forecast_month || null);
        const existing = rowsByItemId.get(item.id);

        if (!existing) {
            rowsByItemId.set(item.id, {
                item: {
                    ...item,
                    quantity: currentStock,
                    forecastMonth
                },
                predictedQuantity,
                requiredQuantity: nonNegativeInt(predictedQuantity - currentStock),
                quotationInfo,
                forecastMonth
            });
            return;
        }

        existing.item = {
            ...existing.item,
            quantity: currentStock,
            forecastMonth: existing.forecastMonth || forecastMonth
        };
        existing.predictedQuantity += predictedQuantity;
        existing.requiredQuantity += nonNegativeInt(predictedQuantity - currentStock);
        existing.quotationInfo = quotationInfo || existing.quotationInfo;
        existing.forecastMonth = existing.forecastMonth || forecastMonth;
    });

    return Array.from(rowsByItemId.values()).map((entry) => buildBudgetRow({
        item: entry.item,
        predictedQuantity: entry.predictedQuantity,
        quotationInfo: entry.quotationInfo,
        createdBy,
        requiredQuantityOverride: entry.requiredQuantity,
        modifiedReason: null,
        status: 'Generated'
    }));
};

const selectBudgetRows = () => {
    return supabase
        .from('future_budget')
        .select('id,item_id,predicted_quantity,current_stock,required_quantity,unit_price,total_price,supplier_id,modified_reason,status,forecast_month,created_at,updated_at,items(id,item_id,item_name,category,quantity),suppliers(id,supplier_id,name,company,status)')
        .gt('required_quantity', 0)
        .order('forecast_month', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false });
};

const selectApprovedBudgetRows = () => {
    return supabase
        .from('future_budget')
        .select('id,item_id,predicted_quantity,current_stock,required_quantity,unit_price,total_price,supplier_id,modified_reason,status,forecast_month,approved_date,created_at,updated_at,items(id,item_id,item_name,category,quantity),suppliers(id,supplier_id,name,company,status)')
        .gt('required_quantity', 0)
        .eq('status', 'Approved')
        .order('forecast_month', { ascending: false, nullsFirst: false })
        .order('approved_date', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false });
};

const createPurchaseOrderFromSupplierRows = async ({ supplier, rows, userId }) => {
    const approvalDate = new Date().toISOString().slice(0, 10);

    // Use the first budget row's ID as the PO's budget_id (all rows in this group have same approved_date)
    const firstBudgetId = rows.length > 0 ? rows[0].id : null;

    const { data: po, error: poError } = await supabase
        .from('purchase_orders')
        .insert([{
            supplier_name: supplier.name,
            supplier_email: String(supplier.email || '').trim(),
            company_name: supplier.company || null,
            budget_id: firstBudgetId,
            purchase_date: null,
            status: 'Pending',
            notes: `Auto-created from approved future budget on ${approvalDate}. Set purchase date before sending email.`,
            created_by: userId
        }])
        .select('id,po_number,supplier_name')
        .single();

    if (poError) throw poError;

    const itemsPayload = rows.map((row) => ({
        purchase_order_id: po.id,
        budget_item_id: null,
        future_budget_id: row.id,
        item_name: row.items?.item_name || 'Unknown Item',
        quantity: nonNegativeInt(row.required_quantity),
        unit_price: nonNegativeMoney(row.unit_price),
        validity_date: null,
        remarks: `From future budget row ${row.id}`
    }));

    const { error: poItemsError } = await supabase
        .from('purchase_order_items')
        .insert(itemsPayload);

    if (poItemsError) throw poItemsError;

    const { error: auditError } = await supabase
        .from('purchase_order_audit_logs')
        .insert([{
            purchase_order_id: po.id,
            action: 'CREATE',
            description: `Purchase order auto-created from approved future budget for ${supplier.name} on ${approvalDate}`,
            performed_by: userId
        }]);

    if (auditError) {
        // Do not fail approval due to audit failure.
        console.error('Failed to write purchase order audit log:', auditError.message || auditError);
    }

    return po;
};

exports.allowedBudgetRoles = allowedBudgetRoles;

exports.generateBudget = async (req, res) => {
    try {
        const [items, quotationMap] = await Promise.all([
            getItems(),
            getLowestQuotationMap()
        ]);

        const usageLogs = await getHistoricalUsageLogs(items);

        const itemById = new Map(items.map((item) => [item.id, item]));

        const predictedRows = await forecastFutureBudgetDemand({
            items: items.map((item) => ({
                id: item.id,
                item_id: item.item_id,
                item_name: item.item_name,
                category: item.category,
                current_stock: item.quantity
            })),
            usageLogs,
            horizonMonths: BUDGET_WINDOW_MONTHS
        });

        const rowsToInsert = mergePredictedBudgetRows(predictedRows, itemById, quotationMap, req.user.id);

        const { error: clearError } = await supabase
            .from('future_budget')
            .delete()
            .neq('status', 'Approved');

        if (clearError) throw clearError;

        if (rowsToInsert.length > 0) {
            const { error: insertError } = await supabase
                .from('future_budget')
                .insert(rowsToInsert);

            if (insertError) throw insertError;
        }

        const { data, error } = await selectBudgetRows();
        if (error) throw error;

        await logAudit({
            action: 'GENERATE',
            description: `Generated future budget from AI demand forecast. ${rowsToInsert.length} items projected.`,
            performedBy: req.user.id
        });

        return res.json({
            message: `Future budget generated from AI demand forecast successfully`,
            data: data || []
        });
    } catch (error) {
        return res.status(500).json({ error: error.message || 'Failed to generate future budget' });
    }
};

exports.discardPrediction = async (req, res) => {
    try {
        const { data: existingRows, error: fetchError } = await supabase
            .from('future_budget')
            .select('id')
            .neq('status', 'Approved');

        if (fetchError) throw fetchError;

        const ids = (existingRows || []).map((row) => row.id).filter(Boolean);
        if (ids.length === 0) {
            return res.json({ message: 'No pending predictions to discard', deletedCount: 0 });
        }

        const { error: deleteError } = await supabase
            .from('future_budget')
            .delete()
            .in('id', ids);

        if (deleteError) throw deleteError;

        await logAudit({
            action: 'DISCARD',
            description: `Discarded all pending budget predictions (${ids.length} items).`,
            performedBy: req.user.id
        });

        return res.json({
            message: 'Prediction discarded successfully',
            deletedCount: ids.length
        });
    } catch (error) {
        return res.status(500).json({ error: error.message || 'Failed to discard prediction' });
    }
};

exports.getBudget = async (_req, res) => {
    try {
        const { data, error } = await selectBudgetRows();
        if (error) throw error;

        return res.json({ data: data || [] });
    } catch (error) {
        return res.status(500).json({ error: error.message || 'Failed to fetch future budget' });
    }
};

exports.getApprovedBudgetHistory = async (_req, res) => {
    try {
        const { data, error } = await selectApprovedBudgetRows();
        if (error) throw error;

        return res.json({ data: data || [] });
    } catch (error) {
        return res.status(500).json({ error: error.message || 'Failed to fetch approved future budget history' });
    }
};

exports.getReminderSettings = async (_req, res) => {
    try {
        const settings = await getOrCreateReminderSettings();
        const nextReminderDate = getResolvedNextReminderDate(settings, new Date());
        const nextReminderDateKey = toDateKey(nextReminderDate);
        const reminderTimeKey = toTimeKey(settings.reminder_hour || 9, settings.reminder_minute || 0);

        return res.json({
            data: {
                reminderDay: settings.reminder_day,
                reminderHour: settings.reminder_hour || 9,
                reminderMinute: settings.reminder_minute || 0,
                enabled: Boolean(settings.enabled),
                nextReminderDate: nextReminderDateKey,
                nextReminderDateTime: `${nextReminderDateKey}T${reminderTimeKey}:00`,
                lastAutoSentDate: settings.last_auto_sent_date || null
            }
        });
    } catch (error) {
        return res.status(500).json({ error: error.message || 'Failed to fetch reminder settings' });
    }
};

exports.updateReminderSettings = async (req, res) => {
    const { reminderDate, reminderDay, reminderTime } = req.body || {};

    const resolvedDay = reminderDate
        ? normalizeReminderDay(String(reminderDate).split('-')[2])
        : normalizeReminderDay(reminderDay);

    if (!resolvedDay) {
        return res.status(400).json({ error: 'A valid reminder date/day is required (1-31)' });
    }

    // Parse time (HH:mm format)
    let reminderHour = 9;
    let reminderMinute = 0;

    if (reminderTime) {
        const timeParts = String(reminderTime).split(':');
        const hour = parseInt(timeParts[0], 10);
        const minute = parseInt(timeParts[1], 10);

        if (Number.isInteger(hour) && hour >= 0 && hour <= 23) reminderHour = hour;
        if (Number.isInteger(minute) && minute >= 0 && minute <= 59) reminderMinute = minute;
    }

    try {
        const now = new Date();
        const effectiveDay = getEffectiveReminderDayForDate(resolvedDay, now);
        const scheduleTimeMinutes = reminderHour * 60 + reminderMinute;
        const currentTimeMinutes = now.getHours() * 60 + now.getMinutes();

        // If the newly set schedule for the current month is already in the past,
        // we mark this month as 'sent' so the background service doesn't trigger an immediate "catch-up" email.
        let initialLastSentDate = null;
        if (now.getDate() > effectiveDay) {
            initialLastSentDate = toDateKey(now);
        } else if (now.getDate() === effectiveDay && currentTimeMinutes >= scheduleTimeMinutes) {
            initialLastSentDate = toDateKey(now);
        }

        const upsertPayload = {
            id: REMINDER_SETTINGS_ID,
            reminder_day: resolvedDay,
            reminder_hour: reminderHour,
            reminder_minute: reminderMinute,
            enabled: true,
            updated_by: req.user.id
        };

        if (initialLastSentDate) {
            upsertPayload.last_auto_sent_date = initialLastSentDate;
        }

        const { data, error } = await supabase
            .from('future_budget_reminder_settings')
            .upsert([upsertPayload], { onConflict: 'id' })
            .select('id,reminder_day,reminder_hour,reminder_minute,enabled,last_auto_sent_date')
            .single();

        if (error) throw error;

        const nextReminderDate = getResolvedNextReminderDate(data, new Date());
        const nextReminderDateKey = toDateKey(nextReminderDate);
        const reminderTimeKey = toTimeKey(data.reminder_hour, data.reminder_minute);

        return res.json({
            message: 'Future budget reminder date and time saved',
            data: {
                reminderDay: data.reminder_day,
                reminderHour: data.reminder_hour,
                reminderMinute: data.reminder_minute,
                enabled: Boolean(data.enabled),
                nextReminderDate: nextReminderDateKey,
                nextReminderDateTime: `${nextReminderDateKey}T${reminderTimeKey}:00`,
                lastAutoSentDate: data.last_auto_sent_date || null
            }
        });
    } catch (error) {
        return res.status(500).json({ error: error.message || 'Failed to save reminder settings' });
    }
};

exports.sendReminderManual = async (req, res) => {
    try {
        const roleText = String(req.user?.role || 'User').trim();
        const result = await sendFutureBudgetReminderInternal({
            triggeredBy: `Manual reminder by ${roleText}`,
            markAsAutoSent: false
        });

        return res.json({
            message: `Reminder email sent to ${result.recipients.length} admin recipient(s)`,
            data: {
                recipientCount: result.recipients.length,
                reminderDay: result.reminderDay
            }
        });
    } catch (error) {
        return res.status(500).json({ error: error.message || 'Failed to send reminder email' });
    }
};

exports.processMonthlyReminderSchedule = async () => {
    try {
        const settings = await getOrCreateReminderSettings();

        if (!settings.enabled) return;

        const now = new Date();
        const today = now.getDate();
        const currentHour = now.getHours();
        const currentMinute = now.getMinutes();

        // Calculate reminder day for this month (handles months with fewer days).
        const effectiveReminderDay = getEffectiveReminderDayForDate(settings.reminder_day, now);
        if (today < effectiveReminderDay) return;

        // On the configured day, wait until configured time. On later days, send catch-up.
        const reminderHour = Number(settings.reminder_hour || 0);
        const reminderMinute = Number(settings.reminder_minute || 0);

        const currentTimeInMinutes = currentHour * 60 + currentMinute;
        const reminderTimeInMinutes = reminderHour * 60 + reminderMinute;

        if (today === effectiveReminderDay && currentTimeInMinutes < reminderTimeInMinutes) return;

        // Only one auto reminder should be sent per month.
        const thisMonthKey = toMonthKey(now);
        const lastSentDate = parseDateKey(settings.last_auto_sent_date);
        if (lastSentDate && toMonthKey(lastSentDate) === thisMonthKey) return;

        const todayKey = toDateKey(now);

        const result = await sendFutureBudgetReminderInternal({
            triggeredBy: 'System Auto Reminder',
            markAsAutoSent: true,
            nowDate: now
        });

        console.log(`Future budget auto reminder sent to ${result.recipients.length} admin/manager recipient(s) for ${todayKey}.`);
    } catch (error) {
        console.error('Future budget auto reminder failed:', error.message || error);
    }
};

exports.approveBudgetAndPassToPurchase = async (req, res) => {
    try {
        const { data: rows, error: fetchError } = await supabase
            .from('future_budget')
            .select('id,required_quantity,unit_price,supplier_id,status,items(id,item_name),suppliers(id,name,email)')
            .gt('required_quantity', 0);

        if (fetchError) throw fetchError;

        const candidates = (rows || []).filter((row) => String(row.status || '').toLowerCase() !== 'approved');
        if (candidates.length === 0) {
            return res.status(400).json({
                error: 'No pending budget rows with required quantity to pass into purchase orders'
            });
        }

        const groupedBySupplier = new Map();
        const skipped = [];

        candidates.forEach((row) => {
            const supplierId = row?.supplier_id;
            const supplier = row?.suppliers;

            if (!supplierId || !supplier || !String(supplier.email || '').trim()) {
                skipped.push({
                    budgetRowId: row.id,
                    reason: 'Missing supplier or supplier email'
                });
                return;
            }

            const existing = groupedBySupplier.get(supplierId) || { supplier, rows: [] };
            existing.rows.push(row);
            groupedBySupplier.set(supplierId, existing);
        });

        const createdPurchaseOrders = [];
        const approvedBudgetRowIds = [];

        for (const [, group] of groupedBySupplier.entries()) {
            const po = await createPurchaseOrderFromSupplierRows({
                supplier: group.supplier,
                rows: group.rows,
                userId: req.user.id
            });

            createdPurchaseOrders.push(po);
            group.rows.forEach((row) => approvedBudgetRowIds.push(row.id));
        }

        if (approvedBudgetRowIds.length > 0) {
            const today = new Date().toISOString().slice(0, 10);
            const { error: updateError } = await supabase
                .from('future_budget')
                .update({
                    status: 'Approved',
                    approved_date: today,
                    updated_by: req.user.id
                })
                .in('id', approvedBudgetRowIds);

            if (updateError) throw updateError;
        }

        await logAudit({
            action: 'APPROVE',
            description: `Approved budget and passed to purchase. Created ${createdPurchaseOrders.length} POs for ${approvedBudgetRowIds.length} budget items.`,
            performedBy: req.user.id,
            metadata: {
                approved_count: approvedBudgetRowIds.length,
                po_count: createdPurchaseOrders.length
            }
        });

        return res.json({
            message: 'Budget approved and passed to purchase successfully',
            createdPurchaseOrders,
            approvedBudgetRowCount: approvedBudgetRowIds.length,
            skipped
        });
    } catch (error) {
        return res.status(500).json({ error: error.message || 'Failed to approve budget and pass to purchase' });
    }
};

exports.createBudgetItem = async (req, res) => {
    const {
        itemId,
        predictedQuantity,
        currentStock,
        requiredQuantity,
        unitPrice,
        supplierId,
        status,
        modifiedReason
    } = req.body;

    try {
        const { data: item, error: itemError } = await supabase
            .from('items')
            .select('id,item_id,item_name,quantity')
            .eq('id', itemId)
            .single();

        if (itemError || !item) {
            return res.status(404).json({ error: 'Item not found' });
        }

        const quotationMap = await getLowestQuotationMap();
        let quotationInfo = quotationMap.get(itemId) || null;

        if (supplierId) {
            const { data: supplier, error: supplierError } = await supabase
                .from('suppliers')
                .select('id,name,status')
                .eq('id', supplierId)
                .single();

            if (supplierError || !supplier) {
                return res.status(404).json({ error: 'Supplier not found' });
            }

            quotationInfo = {
                unitPrice: unitPrice !== undefined ? unitPrice : (quotationInfo?.unitPrice || 0),
                supplierId: supplier.id,
                supplierName: supplier.name,
                supplierStatus: supplier.status
            };
        }

        const itemWithStock = {
            ...item,
            quantity: currentStock !== undefined ? currentStock : item.quantity
        };

        const predicted = predictedQuantity !== undefined ? predictedQuantity : 0;
        const row = buildBudgetRow({
            item: itemWithStock,
            predictedQuantity: predicted,
            quotationInfo: {
                ...quotationInfo,
                unitPrice: unitPrice !== undefined ? unitPrice : (quotationInfo?.unitPrice || 0)
            },
            createdBy: req.user.id,
            requiredQuantityOverride: requiredQuantity,
            modifiedReason: modifiedReason || null,
            status: status || 'Manual'
        });

        const { data, error } = await supabase
            .from('future_budget')
            .insert([row])
            .select('id,item_id,predicted_quantity,current_stock,required_quantity,unit_price,total_price,supplier_id,modified_reason,status,forecast_month,created_at,updated_at,items(id,item_id,item_name,category,quantity),suppliers(id,supplier_id,name,company,status)')
            .single();

        if (error) throw error;

        await logAudit({
            entityId: data.id,
            action: 'CREATE',
            description: `Added custom budget item ${data.items?.item_id || '-'} (${data.items?.item_name || 'N/A'}). Qty: ${data.required_quantity}`,
            performedBy: req.user.id,
            metadata: {
                item_id: data.item_id,
                required_quantity: data.required_quantity,
                reason: modifiedReason
            }
        });

        return res.status(201).json({ data });
    } catch (error) {
        return res.status(500).json({ error: error.message || 'Failed to add budget item' });
    }
};

exports.updateBudgetItem = async (req, res) => {
    const { id } = req.params;
    const {
        predictedQuantity,
        currentStock,
        requiredQuantity,
        unitPrice,
        supplierId,
        modifiedReason,
        status
    } = req.body;

    try {
        const isAdmin = String(req.user?.role || '').trim().toLowerCase() === 'admin';

        if (isAdmin && (modifiedReason === undefined || String(modifiedReason).trim() === '')) {
            return res.status(400).json({ error: 'Reason note is required for admin when editing budget items' });
        }

        const { data: existing, error: fetchError } = await supabase
            .from('future_budget')
            .select('*')
            .eq('id', id)
            .single();

        if (fetchError || !existing) {
            return res.status(404).json({ error: 'Budget item not found' });
        }

        if (requiredQuantity !== undefined && (modifiedReason === undefined || String(modifiedReason).trim() === '')) {
            return res.status(400).json({ error: 'Reason is required when updating required quantity' });
        }

        const updates = {};
        const nextPredicted = predictedQuantity !== undefined ? nonNegativeInt(predictedQuantity) : nonNegativeInt(existing.predicted_quantity);
        const nextStock = currentStock !== undefined ? nonNegativeInt(currentStock) : nonNegativeInt(existing.current_stock);

        let nextRequired = requiredQuantity !== undefined
            ? nonNegativeInt(requiredQuantity)
            : nonNegativeInt(nextPredicted - nextStock);

        if (nextRequired < 0) nextRequired = 0;

        updates.predicted_quantity = nextPredicted;
        updates.current_stock = nextStock;
        updates.required_quantity = nextRequired;

        if (unitPrice !== undefined) {
            updates.unit_price = nonNegativeMoney(unitPrice);
        }

        if (supplierId !== undefined) {
            if (supplierId === null || supplierId === '') {
                updates.supplier_id = null;
            } else {
                const { data: supplier, error: supplierError } = await supabase
                    .from('suppliers')
                    .select('id')
                    .eq('id', supplierId)
                    .single();

                if (supplierError || !supplier) {
                    return res.status(404).json({ error: 'Supplier not found' });
                }
                updates.supplier_id = supplier.id;
            }
        }

        const finalUnitPrice = updates.unit_price !== undefined
            ? updates.unit_price
            : nonNegativeMoney(existing.unit_price);

        updates.total_price = Number((nextRequired * finalUnitPrice).toFixed(2));
        updates.updated_by = req.user.id;

        if (modifiedReason !== undefined) {
            updates.modified_reason = String(modifiedReason).trim() || null;
        }

        if (status !== undefined) {
            updates.status = String(status).trim() || null;
        }

        const { data, error } = await supabase
            .from('future_budget')
            .update(updates)
            .eq('id', id)
            .select('id,item_id,predicted_quantity,current_stock,required_quantity,unit_price,total_price,supplier_id,modified_reason,status,forecast_month,created_at,updated_at,items(id,item_id,item_name,category,quantity),suppliers(id,supplier_id,name,company,status)')
            .single();

        if (error) throw error;

        await logAudit({
            entityId: data.id,
            action: 'UPDATE',
            description: `Updated budget item ${data.items?.item_id || '-'} (${data.items?.item_name || 'N/A'}). New Qty: ${data.required_quantity}. Reason: ${modifiedReason || 'N/A'}`,
            performedBy: req.user.id,
            metadata: {
                item_id: data.item_id,
                required_quantity: data.required_quantity,
                reason: modifiedReason
            }
        });

        return res.json({ data });
    } catch (error) {
        return res.status(500).json({ error: error.message || 'Failed to update budget item' });
    }
};

exports.deleteBudgetItem = async (req, res) => {
    const { id } = req.params;
    const { modifiedReason } = req.body || {};

    try {
        const isAdmin = String(req.user?.role || '').trim().toLowerCase() === 'admin';
        if (isAdmin && String(modifiedReason || '').trim() === '') {
            return res.status(400).json({ error: 'Reason note is required for admin when deleting budget items' });
        }

        const { data: existing, error: existingError } = await supabase
            .from('future_budget')
            .select('id,item_id,required_quantity,items(item_id,item_name)')
            .eq('id', id)
            .single();

        if (existingError || !existing) {
            return res.status(404).json({ error: 'Budget item not found' });
        }

        const reasonText = String(modifiedReason || '').trim() || 'No reason provided';

        const { error: auditError } = await supabase
            .from('management_audit_logs')
            .insert([{
                module_name: 'budget',
                entity_id: id,
                action: 'DELETE',
                description: `Deleted budget item ${existing?.items?.item_id || existing?.item_id || '-'} (${existing?.items?.item_name || 'Unknown Item'}). Reason: ${reasonText}`,
                performed_by: req.user.id,
                metadata: {
                    reason: reasonText,
                    required_quantity: Number(existing.required_quantity || 0)
                }
            }]);

        if (auditError) throw auditError;

        const { error } = await supabase
            .from('future_budget')
            .delete()
            .eq('id', id);

        if (error) throw error;

        return res.json({ message: 'Budget item deleted successfully' });
    } catch (error) {
        return res.status(500).json({ error: error.message || 'Failed to delete budget item' });
    }
};

exports.getAuditLogs = async (_req, res) => {
    try {
        const { data, error } = await supabase
            .from('management_audit_logs')
            .select('*, users:performed_by(name,username,email)')
            .eq('module_name', 'budget')
            .order('timestamp', { ascending: false });

        if (error) throw error;
        return res.json({ data: data || [] });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch budget audit logs' });
    }
};
