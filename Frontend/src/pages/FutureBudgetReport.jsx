import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { aiAPI, budgetAPI, itemAPI, quotationAPI, supplierAPI } from '../api';
import { useAuth } from '../context/AuthContext';
import { Download, FileText, Plus, RefreshCw, Save, Trash2, X, Pencil, Search, Clock, CheckCircle, History } from 'lucide-react';
import { exportToCSV, exportToPDF } from '../utils/exportUtils';
import { mapApiErrorsToFields } from '../utils/formValidation';
import { usePreferences } from '../context/PreferencesContext';

const initialAddForm = {
    itemId: '',
    quantity: '',
    modifiedReason: ''
};

const toNumber = (value, fallback = 0) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
};

const toNonNegativeInt = (value) => {
    const n = Math.floor(toNumber(value, 0));
    return n < 0 ? 0 : n;
};

const toMoney = (value) => {
    const n = toNumber(value, 0);
    return n < 0 ? 0 : Number(n.toFixed(2));
};

const isActiveQuotation = (validUntil) => {
    if (!validUntil) return true;
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const expiry = new Date(`${validUntil}T23:59:59`);
    if (Number.isNaN(expiry.getTime())) return true;
    return expiry >= todayStart;
};

const formatSupplierDisplay = (name, company, t) => {
    const supplierName = String(name || '').trim();
    const companyName = String(company || '').trim();

    if (supplierName && companyName) return `${supplierName} (${companyName})`;
    if (supplierName) return supplierName;
    if (companyName) return companyName;
    return t ? t('noSupplier') : 'No Supplier';
};

const formatForecastMonth = (value) => {
    const text = String(value || '').trim();
    if (!text) return '-';
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(text)) return text;

    const parsed = new Date(text);
    if (Number.isNaN(parsed.getTime())) return text;

    const year = parsed.getFullYear();
    const month = String(parsed.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
};

const normalizeBudgetRows = (rows, t) => {
    return (rows || []).map((row) => ({
        ...row,
        itemName: row?.items?.item_name || 'Unknown Item',
        itemCode: row?.items?.item_id || '-',
        supplierName: formatSupplierDisplay(row?.suppliers?.name, row?.suppliers?.company, t),
        supplierCode: row?.suppliers?.supplier_id || '-',
        forecastMonth: formatForecastMonth(row?.forecast_month),
        predictedQuantity: toNonNegativeInt(row?.predicted_quantity),
        currentStock: toNonNegativeInt(row?.current_stock),
        requiredQuantity: toNonNegativeInt(row?.required_quantity),
        unitPrice: toMoney(row?.unit_price),
        totalPrice: toMoney(row?.total_price),
        statusLabel: row?.status || 'Generated'
    }));
};

const mergeGeneratedBudgetRows = (rows) => {
    const mergedRows = [];
    const mergedByKey = new Map();

    (rows || []).forEach((row) => {
        const statusText = String(row?.statusLabel || '').trim().toLowerCase();
        if (statusText === 'manual' || !row?.item_id) {
            mergedRows.push(row);
            return;
        }

        const key = `${row.item_id}::${row.supplier_id || ''}::${statusText}`;
        const existing = mergedByKey.get(key);

        if (!existing) {
            mergedByKey.set(key, {
                ...row,
                predictedQuantity: toNonNegativeInt(row.predictedQuantity),
                requiredQuantity: toNonNegativeInt(row.requiredQuantity),
                totalPrice: toMoney(row.totalPrice)
            });
            return;
        }

        existing.predictedQuantity += toNonNegativeInt(row.predictedQuantity);
        existing.requiredQuantity += toNonNegativeInt(row.requiredQuantity);
        existing.totalPrice = toMoney(existing.totalPrice + toMoney(row.totalPrice));
        existing.currentStock = Math.max(toNonNegativeInt(existing.currentStock), toNonNegativeInt(row.currentStock));
        existing.forecastMonth = existing.forecastMonth || row.forecastMonth;
    });

    return [...mergedByKey.values(), ...mergedRows];
};

const isCustomBudgetRow = (row) => String(row?.statusLabel || '').trim().toLowerCase() === 'manual';

const formatItemLookupLabel = (item) => {
    const code = String(item?.item_id || '').trim();
    const name = String(item?.item_name || '').trim();
    const category = String(item?.category || 'Uncategorized').trim();
    return `${name} (${code}) - ${category}`;
};

const getCountdownText = (targetDate, t) => {
    if (!(targetDate instanceof Date) || Number.isNaN(targetDate.getTime())) return '';

    const diffMs = targetDate.getTime() - Date.now();
    if (diffMs <= 0) return t ? t('dueNow') : 'Due now';

    const totalSeconds = Math.floor(diffMs / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    return `${days}d ${hours}h ${minutes}m ${seconds}s ${t ? t('remaining') : 'remaining'}`;
};

const toDateKey = (date = new Date()) => {
    const y = String(date.getFullYear());
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

const AUTO_REMINDER_TOAST_STORAGE_KEY = 'future_budget_auto_reminder_toast_date';

const formatReminderDateTimeDisplay = (value, fallbackDate, fallbackTime) => {
    const text = String(value || '').trim();
    if (text) {
        return text.includes('T') ? text.replace('T', ' T') : text;
    }

    return `${fallbackDate || '-'} T${fallbackTime || '00:00'}:00`;
};

const FutureBudgetReport = () => {
    const { user } = useAuth();
    const { t } = usePreferences();
    const navigate = useNavigate();
    const [rows, setRows] = useState([]);
    const [items, setItems] = useState([]);
    const [suppliers, setSuppliers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [generating, setGenerating] = useState(false);
    const [refreshingModel, setRefreshingModel] = useState(false);
    const [discarding, setDiscarding] = useState(false);
    const [approving, setApproving] = useState(false);
    const [saving, setSaving] = useState(false);
    const [adding, setAdding] = useState(false);
    const [showOldApprovedModal, setShowOldApprovedModal] = useState(false);
    const [oldApprovedRows, setOldApprovedRows] = useState([]);
    const [loadingOldApproved, setLoadingOldApproved] = useState(false);
    const [oldApprovedSearch, setOldApprovedSearch] = useState('');
    const [reminderDay, setReminderDay] = useState('1');
    const [reminderTime, setReminderTime] = useState('09:00');
    const [nextReminderDate, setNextReminderDate] = useState('');
    const [nextReminderDateTime, setNextReminderDateTime] = useState('');
    const [nextReminderCountdown, setNextReminderCountdown] = useState('');
    const [lastAutoSentDate, setLastAutoSentDate] = useState('');
    const [reminderSaving, setReminderSaving] = useState(false);
    const [manualSending, setManualSending] = useState(false);
    const [showAuditHistory, setShowAuditHistory] = useState(false);
    const [auditLogs, setAuditLogs] = useState([]);
    const [auditLoading, setAuditLoading] = useState(false);
    const [auditSearch, setAuditSearch] = useState('');

    const [supplierFilter, setSupplierFilter] = useState('all');
    const [sortBy, setSortBy] = useState('total_desc');
    const [searchTerm, setSearchTerm] = useState('');

    const [editingId, setEditingId] = useState(null);
    const [editForm, setEditForm] = useState({
        predictedQuantity: 0,
        currentStock: 0,
        requiredQuantity: 0,
        unitPrice: 0,
        status: 'Generated',
        supplierId: '',
        modifiedReason: ''
    });

    const [showAddPanel, setShowAddPanel] = useState(false);
    const [addForm, setAddForm] = useState(initialAddForm);
    const [addErrors, setAddErrors] = useState({});
    const [editErrors, setEditErrors] = useState({});
    const [deleteTargetRow, setDeleteTargetRow] = useState(null);
    const [deleteReason, setDeleteReason] = useState('');
    const [deleteErrors, setDeleteErrors] = useState({});
    const [deleting, setDeleting] = useState(false);
    const [lowestQuotationByItem, setLowestQuotationByItem] = useState({});
    const [quotationSuppliersByItem, setQuotationSuppliersByItem] = useState({});
    const [selectedItemCategory, setSelectedItemCategory] = useState('');
    const [itemLookupValue, setItemLookupValue] = useState('');
    const [showItemLookupDropdown, setShowItemLookupDropdown] = useState(false);

    useEffect(() => {
        loadAll();
    }, []);

    const isAdmin = String(user?.role || '').trim().toLowerCase() === 'admin';

    const maybeShowAutoReminderToast = (sentDate) => {
        const dateKey = String(sentDate || '').trim();
        if (!dateKey || dateKey !== toDateKey(new Date())) return;

        const shownForDate = localStorage.getItem(AUTO_REMINDER_TOAST_STORAGE_KEY);
        if (shownForDate === dateKey) return;

        toast.success(t('autoReminderEmailSent'));
        localStorage.setItem(AUTO_REMINDER_TOAST_STORAGE_KEY, dateKey);
    };

    const loadOldApproved = async () => {
        setLoadingOldApproved(true);
        try {
            const res = await budgetAPI.getApprovedAll();
            setOldApprovedRows(normalizeBudgetRows(res.data?.data || [], t));
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setLoadingOldApproved(false);
        }
    };

    const loadAll = async () => {
        setLoading(true);
        try {
            const [budgetRes, itemRes, supplierRes, quotationRes, reminderRes] = await Promise.all([
                budgetAPI.getAll(),
                itemAPI.getAll(),
                supplierAPI.getAll({ status: 'Active' }),
                quotationAPI.getAll(),
                budgetAPI.getReminderSettings()
            ]);

            const normalizedRows = mergeGeneratedBudgetRows(normalizeBudgetRows(budgetRes.data?.data || [], t))
                .filter((row) => String(row.statusLabel || '').trim().toLowerCase() !== 'approved');

            setRows(normalizedRows);
            setItems(Array.isArray(itemRes.data?.data) ? itemRes.data.data : []);
            setSuppliers(Array.isArray(supplierRes.data?.data) ? supplierRes.data.data : []);

            const reminderPayload = reminderRes.data?.data || {};
            const nextDate = String(reminderPayload.nextReminderDate || '');
            const nextDateTime = String(reminderPayload.nextReminderDateTime || '');
            const hour = String(reminderPayload.reminderHour || 9).padStart(2, '0');
            const minute = String(reminderPayload.reminderMinute || 0).padStart(2, '0');
            setReminderDay(String(reminderPayload.reminderDay || 1));
            setReminderTime(`${hour}:${minute}`);
            setNextReminderDate(nextDate);
            setNextReminderDateTime(nextDateTime);
            setLastAutoSentDate(String(reminderPayload.lastAutoSentDate || ''));
            maybeShowAutoReminderToast(reminderPayload.lastAutoSentDate);

            const quotationListRaw = Array.isArray(quotationRes.data?.data) ? quotationRes.data.data : [];
            const quotationList = quotationListRaw.filter((q) => isActiveQuotation(q?.valid_until));

            const latestByItemSupplier = new Map();
            quotationList.forEach((q) => {
                const itemId = q?.item_id || q?.items?.id;
                const supplierId = q?.supplier_id;
                if (!itemId || !supplierId) return;

                const key = `${itemId}::${supplierId}`;
                const existing = latestByItemSupplier.get(key);
                const qTime = new Date(q?.created_at || 0).getTime();
                const existingTime = new Date(existing?.created_at || 0).getTime();

                if (!existing || qTime >= existingTime) {
                    latestByItemSupplier.set(key, q);
                }
            });

            const quoteMap = {};
            const supplierMapByItem = {};
            latestByItemSupplier.forEach((q) => {
                const itemId = q?.item_id || q?.items?.id;
                const supplierId = q?.supplier_id || null;
                if (!itemId || !supplierId) return;

                const supplierName = formatSupplierDisplay(q?.suppliers?.name, q?.suppliers?.company, t);
                const supplierUnitPrice = toMoney(q?.unit_price);

                if (!supplierMapByItem[itemId]) supplierMapByItem[itemId] = [];
                supplierMapByItem[itemId].push({ id: supplierId, name: supplierName, unitPrice: supplierUnitPrice });

                const current = quoteMap[itemId];
                if (!current || supplierUnitPrice < current.unitPrice) {
                    quoteMap[itemId] = {
                        unitPrice: supplierUnitPrice,
                        supplierName,
                        supplierId
                    };
                }
            });

            Object.keys(supplierMapByItem).forEach((itemId) => {
                supplierMapByItem[itemId].sort((a, b) => a.name.localeCompare(b.name));
            });

            setLowestQuotationByItem(quoteMap);
            setQuotationSuppliersByItem(supplierMapByItem);
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setLoading(false);
        }
    };

    const handleRefreshModel = async () => {
        if (!window.confirm(t('confirmRefreshAI') || 'Are you sure you want to refresh the AI intelligence? This will retrain the model with the latest approved data.')) return;
        setRefreshingModel(true);
        try {
            const res = await aiAPI.refreshModel();
            const { rows, items } = res.data?.data || {};
            const message = rows 
                ? `Model Refreshed: Trained on ${rows} rows for ${items} items.` 
                : (t('modelRefreshed') || 'AI model refreshed successfully');
            
            toast.success(message);
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setRefreshingModel(false);
        }
    };

    const handleGenerate = async () => {
        setGenerating(true);
        try {
            const res = await budgetAPI.generate();
            const normalizedRows = mergeGeneratedBudgetRows(normalizeBudgetRows(res.data?.data || [], t))
                .filter((row) => String(row.statusLabel || '').trim().toLowerCase() !== 'approved');

            setRows(normalizedRows);
            toast.success(t('budgetGenerated'));
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setGenerating(false);
        }
    };

    const handleSaveReminderDate = async () => {
        const parsedReminderDay = Number(reminderDay);
        if (!Number.isInteger(parsedReminderDay) || parsedReminderDay < 1 || parsedReminderDay > 31) {
            toast.error(t('operationFailed'));
            return;
        }

        if (!reminderTime) {
            toast.error(t('operationFailed'));
            return;
        }

        setReminderSaving(true);
        try {
            const res = await budgetAPI.updateReminderSettings({ reminderDay: parsedReminderDay, reminderTime });
            const nextDate = String(res.data?.data?.nextReminderDate || nextReminderDate);
            const nextDateTime = String(res.data?.data?.nextReminderDateTime || nextReminderDateTime);
            const hour = String(res.data?.data?.reminderHour || 9).padStart(2, '0');
            const minute = String(res.data?.data?.reminderMinute || 0).padStart(2, '0');
            setReminderDay(String(res.data?.data?.reminderDay || parsedReminderDay));
            setReminderTime(`${hour}:${minute}`);
            setNextReminderDate(nextDate);
            setNextReminderDateTime(nextDateTime);
            toast.success(t('approved'));
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setReminderSaving(false);
        }
    };

    useEffect(() => {
        if (!nextReminderDateTime) {
            setNextReminderCountdown('');
            return;
        }

        const interval = setInterval(() => {
            const text = getCountdownText(new Date(nextReminderDateTime), t);
            setNextReminderCountdown(text);
        }, 1000);

        return () => clearInterval(interval);
    }, [nextReminderDateTime, t]);

    const handleManualReminder = async () => {
        setManualSending(true);
        try {
            await budgetAPI.sendManualReminder();
            toast.success(t('reminderEmailSent'));
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setManualSending(false);
        }
    };

    const handleDiscard = async () => {
        if (!window.confirm(t('confirmDelete'))) return;
        setDiscarding(true);
        try {
            await budgetAPI.discard();
            setRows([]);
            toast.success(t('budgetDiscarded'));
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setDiscarding(false);
        }
    };

    const handleApprove = async () => {
        if (!window.confirm(t('confirmDelete'))) return; // Reusing confirm alert or could add specific Mark as Received alert
        setApproving(true);
        try {
            await budgetAPI.approve();
            await loadAll();
            if (showOldApprovedModal) {
                await loadOldApproved();
            }
            toast.success(t('budgetApproved'));
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setApproving(false);
        }
    };

    const fetchAuditLogs = async () => {
        setAuditLoading(true);
        try {
            const res = await budgetAPI.getAuditLogs();
            setAuditLogs(res.data?.data || []);
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setAuditLoading(false);
        }
    };

    const filteredAuditLogs = useMemo(() => {
        const q = auditSearch.trim().toLowerCase();
        if (!q) return auditLogs;
        return auditLogs.filter(log =>
            log.action.toLowerCase().includes(q) ||
            log.description.toLowerCase().includes(q) ||
            log.users?.name?.toLowerCase().includes(q) ||
            log.users?.username?.toLowerCase().includes(q)
        );
    }, [auditLogs, auditSearch]);

    const filteredOldApprovedRows = useMemo(() => {
        const q = oldApprovedSearch.trim().toLowerCase();
        if (!q) return oldApprovedRows;
        return oldApprovedRows.filter(row =>
            row.itemName.toLowerCase().includes(q) ||
            row.itemCode.toLowerCase().includes(q) ||
            row.supplierName.toLowerCase().includes(q) ||
            row.supplierCode.toLowerCase().includes(q)
        );
    }, [oldApprovedRows, oldApprovedSearch]);

    const handleEdit = (row) => {
        setEditingId(row.id);
        setEditForm({
            predictedQuantity: row.predicted_quantity ?? 0,
            currentStock: row.current_stock ?? 0,
            requiredQuantity: row.required_quantity ?? 0,
            unitPrice: row.unit_price ?? 0,
            status: row.status || 'Generated',
            supplierId: row.supplier_id || '',
            modifiedReason: ''
        });
        setEditErrors({});
    };

    const handleSaveEdit = async () => {
        if (!editingId) return;

        const qty = toNonNegativeInt(editForm.requiredQuantity);
        const reason = String(editForm.modifiedReason || '').trim();

        if (!reason) {
            setEditErrors({ modifiedReason: t('requiredField') });
            toast.error(t('requiredField'));
            return;
        }

        setSaving(true);
        try {
            const payload = {
                requiredQuantity: qty,
                supplierId: editForm.supplierId || null,
                unitPrice: toMoney(editForm.unitPrice),
                modifiedReason: reason
            };
            const res = await budgetAPI.update(editingId, payload);
            const updated = normalizeBudgetRows([res.data?.data], t)[0];

            setRows((prev) => prev.map((r) => (r.id === editingId ? updated : r)));
            setEditingId(null);
            toast.success(t('approved'));
        } catch (error) {
            const fieldErrors = mapApiErrorsToFields(error);
            if (Object.keys(fieldErrors).length > 0) setEditErrors(fieldErrors);
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id) => {
        const targetRow = rows.find((row) => row.id === id) || oldApprovedRows.find((row) => row.id === id);
        if (targetRow && !isCustomBudgetRow(targetRow)) {
            toast.error('Only custom added items can be deleted');
            return;
        }

        setDeleteTargetRow(targetRow || null);
        setDeleteReason('');
        setDeleteErrors({});
    };

    const handleConfirmDelete = async () => {
        if (!deleteTargetRow) return;

        const reason = String(deleteReason || '').trim();
        if (isAdmin && !reason) {
            setDeleteErrors({ modifiedReason: t('requiredField') });
            toast.error(t('requiredField'));
            return;
        }

        setDeleting(true);
        try {
            await budgetAPI.delete(deleteTargetRow.id, { modifiedReason: reason || null });
            setRows((prev) => prev.filter((r) => r.id !== deleteTargetRow.id));
            setDeleteTargetRow(null);
            setDeleteReason('');
            setDeleteErrors({});
            toast.success(t('delete') + ' ' + t('approved'));
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setDeleting(false);
        }
    };

    const handleAdd = async (e) => {
        e.preventDefault();
        const qty = toNonNegativeInt(addForm.quantity);
        const reason = String(addForm.modifiedReason || '').trim();

        const curErrors = {};
        if (!addForm.itemId) curErrors.itemId = t('requiredField');
        if (qty <= 0) curErrors.quantity = t('requiredField');
        if (!reason) curErrors.modifiedReason = t('requiredField');

        if (Object.keys(curErrors).length > 0) {
            setAddErrors(curErrors);
            return;
        }

        setAdding(true);
        try {
            const supplierInfo = lowestQuotationByItem[addForm.itemId] || {};
            const payload = {
                itemId: addForm.itemId,
                requiredQuantity: qty,
                supplierId: supplierInfo.supplierId || null,
                unitPrice: supplierInfo.unitPrice || 0,
                modifiedReason: reason
            };
            const res = await budgetAPI.create(payload);
            const newItem = normalizeBudgetRows([res.data?.data], t)[0];

            setRows((prev) => [...prev, newItem]);
            setAddForm(initialAddForm);
            setItemLookupValue('');
            setShowAddPanel(false);
            setAddErrors({});
            toast.success(t('approved'));
        } catch (error) {
            const fieldErrors = mapApiErrorsToFields(error);
            if (Object.keys(fieldErrors).length > 0) setAddErrors(fieldErrors);
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setAdding(false);
        }
    };

    const itemCategoryOptions = useMemo(() => {
        const categories = items
            .map((item) => String(item.category || 'Uncategorized').trim() || 'Uncategorized')
            .filter(Boolean);
        return [...new Set(categories)].sort((a, b) => a.localeCompare(b));
    }, [items]);

    const filteredItems = useMemo(() => {
        return items.filter((item) => {
            const categoryText = String(item.category || 'Uncategorized').trim() || 'Uncategorized';
            return !selectedItemCategory || categoryText === selectedItemCategory;
        });
    }, [items, selectedItemCategory]);

    const itemLookupOptions = useMemo(() => {
        const term = itemLookupValue.trim().toLowerCase();
        return filteredItems
            .filter((item) => {
                if (!term) return true;
                const idText = String(item.item_id || '').toLowerCase();
                const nameText = String(item.item_name || '').toLowerCase();
                return idText.includes(term) || nameText.includes(term);
            })
            .map((item) => ({ id: item.id, label: formatItemLookupLabel(item), item }));
    }, [filteredItems, itemLookupValue]);

    const filteredRows = useMemo(() => {
        let list = rows;

        if (supplierFilter !== 'all') {
            list = list.filter((r) => r.supplier_id === supplierFilter);
        }

        const q = searchTerm.trim().toLowerCase();
        if (q) {
            list = list.filter(
                (r) =>
                    r.itemName.toLowerCase().includes(q) ||
                    r.itemCode.toLowerCase().includes(q) ||
                    r.supplierName.toLowerCase().includes(q)
            );
        }

        const sorted = [...list];
        if (sortBy === 'total_desc') sorted.sort((a, b) => b.totalPrice - a.totalPrice);
        else if (sortBy === 'total_asc') sorted.sort((a, b) => a.totalPrice - b.totalPrice);
        else if (sortBy === 'item_asc') sorted.sort((a, b) => a.itemName.localeCompare(b.itemName));
        else if (sortBy === 'qty_desc') sorted.sort((a, b) => b.requiredQuantity - a.requiredQuantity);

        return sorted;
    }, [rows, supplierFilter, searchTerm, sortBy]);

    const grandTotal = useMemo(() => filteredRows.reduce((acc, r) => acc + r.totalPrice, 0), [filteredRows]);

    const handleExportCSV = () => {
        const exportData = filteredRows.map((r) => ({
            Item_Code: r.itemCode,
            Item_Name: r.itemName,
            Supplier: r.supplierName,
            Predicted_Qty: r.predictedQuantity,
            Current_Stock: r.currentStock,
            Required_Qty: r.requiredQuantity,
            Unit_Price: r.unitPrice.toFixed(2),
            Total_Price: r.totalPrice.toFixed(2),
            Status: r.statusLabel
        }));
        exportToCSV(exportData, 'FutureBudget', `FUTURE BUDGET MANAGEMENT - ${new Date().toLocaleDateString()}`);
        toast.success(t('exportCsv') + ' ' + t('approved'));
    };

    const handleExportPDF = () => {
        const exportData = filteredRows.map((r) => ({
            Code: r.itemCode,
            Item: r.itemName,
            Supplier: r.supplierName,
            Qty: r.requiredQuantity,
            UnitPrice: r.unitPrice.toFixed(2),
            Total: r.totalPrice.toFixed(2)
        }));
        exportToPDF(exportData, 'FutureBudget', `FUTURE BUDGET MANAGEMENT - ${new Date().toLocaleDateString()}`);
        toast.success(t('exportPdf') + ' ' + t('approved'));
    };

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
                <div>
                    <h1 style={{ fontSize: '1.875rem', fontWeight: 700 }}>{t('futureBudgetReport')}</h1>
                    <p style={{ color: 'var(--text-muted)' }}>{t('next2MonthsBudget')}</p>
                </div>
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                    <button
                        className="btn btn-ghost"
                        style={{ border: '1px solid var(--border)', color: 'var(--text-muted)' }}
                        onClick={() => {
                            setShowAuditHistory(true);
                            fetchAuditLogs();
                        }}
                    >
                        <History size={18} />
                        {t('auditHistory') || 'Audit History'}
                    </button>
                    {isAdmin && (
                        <button
                            className="btn btn-ghost"
                            style={{ border: '1px solid var(--accent)', color: 'var(--accent)' }}
                            disabled={refreshingModel}
                            onClick={handleRefreshModel}
                            title="Retrain AI with latest data"
                        >
                            <RefreshCw size={18} className={refreshingModel ? 'animate-spin' : ''} />
                            {refreshingModel ? 'Refreshing...' : (t('refreshAI') || 'Refresh AI')}
                        </button>
                    )}
                    {rows.length === 0 ? (
                        <button disabled={generating} onClick={handleGenerate} className="btn btn-primary">
                            <RefreshCw size={18} className={generating ? 'animate-spin' : ''} />
                            {generating ? t('loading') + '...' : t('generateBudget')}
                        </button>
                    ) : (
                        <>
                            <button disabled={approving} onClick={handleApprove} className="btn btn-primary" style={{ backgroundColor: 'var(--success)', border: 'none' }}>
                                <Save size={18} />
                                {approving ? t('loading') + '...' : t('approveBudget')}
                            </button>
                            <button disabled={discarding} onClick={handleDiscard} className="btn btn-ghost" style={{ color: 'var(--danger)', border: '1px solid var(--danger)' }}>
                                <Trash2 size={18} />
                                {discarding ? t('loading') + '...' : t('discardBudget')}
                            </button>
                        </>
                    )}
                </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem', marginBottom: '2rem' }}>
                <div className="card" style={{ padding: '1rem', display: 'flex', gap: '1rem', alignItems: 'center' }}>
                    <div style={{ backgroundColor: 'var(--input-bg)', padding: '0.75rem', borderRadius: '0.5rem', color: 'var(--success)' }}>
                        <Save size={20} />
                    </div>
                    <div>
                        <p style={{ fontSize: '0.825rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('items')}</p>
                        <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>{filteredRows.length}</h3>
                    </div>
                </div>
                <div className="card" style={{ padding: '1rem', display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '1rem', alignItems: 'center' }}>
                    <div style={{ backgroundColor: 'var(--input-bg)', padding: '0.75rem', borderRadius: '0.5rem', color: 'var(--warning)' }}>
                        <Clock size={20} />
                    </div>
                    <div>
                        <p style={{ fontSize: '0.825rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('totalAmount')}</p>
                        <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Rs. {grandTotal.toLocaleString()}</h3>
                    </div>
                </div>
                <div className="card" style={{ padding: '1rem', display: 'flex', gap: '1rem', alignItems: 'center', border: '1px dashed var(--accent)', cursor: 'pointer' }} onClick={async () => {
                    setShowOldApprovedModal(true);
                    await loadOldApproved();
                }}>
                    <div style={{ backgroundColor: 'var(--input-bg)', padding: '0.75rem', borderRadius: '0.5rem', color: 'var(--accent)' }}>
                        <FileText size={20} />
                    </div>
                    <div>
                        <p style={{ fontSize: '0.825rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('oldApprovedList') || 'Old List'}</p>
                        <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>{t('view')}</h3>
                    </div>
                </div>
            </div>

            <div className="card" style={{ marginBottom: '2rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', borderBottom: '1px solid var(--border)', paddingBottom: '1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Clock size={20} color="var(--accent)" />
                        <h2 style={{ fontSize: '1.1rem', margin: 0 }}>{t('reminderSettings')}</h2>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                        <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                            {t('lastAutoSent')}: <strong>{lastAutoSentDate || 'Never'}</strong>
                        </div>
                        <button disabled={manualSending} onClick={handleManualReminder} className="btn btn-ghost" style={{ border: '1px solid var(--border)', fontSize: '0.85rem', color: 'var(--accent)' }}>
                            {manualSending ? t('loading') + '...' : t('manuallySendReminder')}
                        </button>
                    </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '1rem', alignItems: 'end' }}>
                    <div>
                        <label style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '0.4rem', display: 'block' }}>{t('monthlyReminderDay')} (1-31)</label>
                        <input className="input" type="number" min="1" max="31" value={reminderDay} onChange={(e) => setReminderDay(e.target.value)} />
                    </div>
                    <div>
                        <label style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '0.4rem', display: 'block' }}>{t('reminderTime')}</label>
                        <input className="input" type="time" value={reminderTime} onChange={(e) => setReminderTime(e.target.value)} />
                    </div>
                    <div style={{ gridColumn: 'span 2' }}>
                        <label style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '0.4rem', display: 'block' }}>{t('nextReminder')}</label>
                        <div style={{ height: '42px', display: 'flex', alignItems: 'center', padding: '0 0.75rem', backgroundColor: 'var(--input-bg)', borderRadius: '0.375rem', border: '1px solid var(--border)', fontSize: '0.9rem', fontWeight: 600 }}>
                            {nextReminderCountdown || 'Not set'}
                        </div>
                    </div>
                    <button disabled={reminderSaving} onClick={handleSaveReminderDate} className="btn btn-ghost" style={{ border: '1px solid var(--accent)', color: 'var(--accent)' }}>
                        {reminderSaving ? '...' : t('saveReminder')}
                    </button>
                </div>
            </div>

            <div className="card" style={{ marginBottom: '1.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
                    <div style={{ display: 'flex', gap: '1rem', flex: 1 }}>
                        <div style={{ position: 'relative', flex: 1, maxWidth: '300px' }}>
                            <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                            <input
                                className="input"
                                style={{ paddingLeft: '2.5rem' }}
                                placeholder={t('searchItems')}
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                        </div>
                        <select className="input" style={{ maxWidth: '200px' }} value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)}>
                            <option value="all">{t('allSuppliers')}</option>
                            {suppliers.map((s) => (
                                <option key={s.id} value={s.id}>{formatSupplierDisplay(s.name, s.company, t)}</option>
                            ))}
                        </select>
                        <select className="input" style={{ maxWidth: '200px' }} value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                            <option value="total_desc">{t('totalAmount')} (High to Low)</option>
                            <option value="total_asc">{t('totalAmount')} (Low to High)</option>
                            <option value="item_asc">{t('itemName')} (A-Z)</option>
                            <option value="qty_desc">{t('requiredQuantity')} (High to Low)</option>
                        </select>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button onClick={() => setShowAddPanel(!showAddPanel)} className="btn btn-ghost" style={{ border: '1px solid var(--border)', color: 'var(--accent)' }}>
                            {showAddPanel ? <X size={20} /> : <Plus size={20} />}
                            {showAddPanel ? t('cancelEdit') : t('addCustomItem')}
                        </button>
                        <button onClick={handleExportCSV} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}><Download size={18} /> CSV</button>
                        <button onClick={handleExportPDF} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}><FileText size={18} /> PDF</button>
                    </div>
                </div>
            </div>

            {showAddPanel && (
                <div className="card" style={{ marginBottom: '1.5rem', border: '2px dashed var(--accent)', backgroundColor: 'color-mix(in srgb, var(--accent) 5%, var(--surface))' }}>
                    <h3 style={{ marginBottom: '1rem' }}>{t('addCustomItem')}</h3>
                    <form onSubmit={handleAdd} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 2fr auto', gap: '1rem', alignItems: 'end' }}>
                        <div>
                            <label>{t('item')}</label>
                            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.4rem' }}>
                                <select className="input" value={selectedItemCategory} onChange={(e) => setSelectedItemCategory(e.target.value)} style={{ fontSize: '0.85rem' }}>
                                    <option value="">{t('allFunctions') || 'All Categories'}</option>
                                    {itemCategoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                                </select>
                            </div>
                            <div style={{ position: 'relative' }}>
                                <input
                                    className={`input ${addErrors.itemId ? 'input-error' : ''}`}
                                    value={itemLookupValue}
                                    onFocus={() => setShowItemLookupDropdown(true)}
                                    onBlur={() => setTimeout(() => setShowItemLookupDropdown(false), 150)}
                                    onChange={(e) => { setItemLookupValue(e.target.value); setShowItemLookupDropdown(true); }}
                                    placeholder={t('searchItems')}
                                />
                                {addErrors.itemId && <p className="field-error">{addErrors.itemId}</p>}
                                {showItemLookupDropdown && itemLookupOptions.length > 0 && (
                                    <div className="card" style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 100, maxHeight: '200px', overflowY: 'auto', padding: '0.5rem' }}>
                                        {itemLookupOptions.map((opt) => (
                                            <div
                                                key={opt.id}
                                                style={{ padding: '0.5rem', cursor: 'pointer', borderRadius: '0.25rem' }}
                                                onMouseDown={() => {
                                                    setAddForm({ ...addForm, itemId: opt.id });
                                                    setItemLookupValue(opt.label);
                                                    setShowItemLookupDropdown(false);
                                                }}
                                                onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--input-bg)'}
                                                onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                                            >{opt.label}</div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                        <div>
                            <label>{t('customQuantity')}</label>
                            <input
                                className={`input ${addErrors.quantity ? 'input-error' : ''}`}
                                type="number"
                                value={addForm.quantity}
                                onChange={(e) => setAddForm({ ...addForm, quantity: e.target.value })}
                            />
                            {addErrors.quantity && <p className="field-error">{addErrors.quantity}</p>}
                        </div>
                        <div>
                            <label>{t('unitPrice')}</label>
                            <div className="input" style={{ backgroundColor: 'var(--input-bg)', display: 'flex', alignItems: 'center', opacity: 0.8 }}>
                                Rs. {(lowestQuotationByItem[addForm.itemId]?.unitPrice || 0).toFixed(2)}
                            </div>
                        </div>
                        <div>
                            <label>{t('modifiedReason')}</label>
                            <input
                                className={`input ${addErrors.modifiedReason ? 'input-error' : ''}`}
                                value={addForm.modifiedReason}
                                onChange={(e) => setAddForm({ ...addForm, modifiedReason: e.target.value })}
                                placeholder="e.g. Bulk order for event"
                            />
                            {addErrors.modifiedReason && <p className="field-error">{addErrors.modifiedReason}</p>}
                        </div>
                        <button disabled={adding} type="submit" className="btn btn-primary" style={{ padding: '0.75rem 1.25rem' }}>
                            {adding ? '...' : t('add')}
                        </button>
                    </form>
                </div>
            )}

            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <table>
                    <thead>
                        <tr>
                            <th>{t('item')}</th>
                            <th style={{ textAlign: 'center' }}>{t('predictedQuantity')}</th>
                            <th style={{ textAlign: 'center' }}>{t('currentStock')}</th>
                            <th style={{ textAlign: 'center' }}>{t('requiredQuantity')}</th>
                            <th style={{ textAlign: 'right' }}>{t('unitPrice')}</th>
                            <th style={{ textAlign: 'right' }}>{t('total')}</th>
                            <th>{t('supplier')}</th>
                            <th style={{ textAlign: 'right' }}>{t('actions')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filteredRows.length === 0 ? (
                            <tr><td colSpan={8} style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>{t('noDataFound')}</td></tr>
                        ) : filteredRows.map((row) => (
                            <React.Fragment key={row.id}>
                                <tr>
                                    <td>
                                        <div style={{ fontWeight: 700 }}>{row.itemName}</div>
                                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{row.itemCode}</div>
                                        {row.modified_reason && (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.35rem', color: 'var(--accent)', fontSize: '0.75rem', backgroundColor: 'color-mix(in srgb, var(--accent) 8%, transparent)', padding: '0.25rem 0.5rem', borderRadius: '0.25rem', width: 'fit-content' }}>
                                                <Pencil size={10} /> <strong>{t('editReason') || 'Edit Reason'}:</strong> {row.modified_reason}
                                            </div>
                                        )}
                                    </td>
                                    <td style={{ textAlign: 'center' }}>{row.predictedQuantity}</td>
                                    <td style={{ textAlign: 'center' }}>{row.currentStock}</td>
                                    <td style={{ textAlign: 'center', fontWeight: 600 }}>{row.requiredQuantity}</td>
                                    <td style={{ textAlign: 'right' }}>Rs. {row.unitPrice.toLocaleString()}</td>
                                    <td style={{ textAlign: 'right', fontWeight: 700 }}>Rs. {row.totalPrice.toLocaleString()}</td>
                                    <td>
                                        <div style={{ fontSize: '0.85rem' }}>{row.supplierName}</div>
                                        {!isCustomBudgetRow(row) && (
                                            <div style={{ marginTop: '0.35rem', fontSize: '0.7rem', color: 'var(--success)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                                                <div style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--success)' }}></div>
                                                AI Generated
                                            </div>
                                        )}
                                    </td>
                                    <td style={{ textAlign: 'right' }}>
                                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                            {/* Conditional Quotation Flow: show button if no supplier is assigned */}
                                            {!row.supplier_id && String(row.statusLabel || '').trim().toLowerCase() !== 'quotation_requested' && !isCustomBudgetRow(row) && (
                                                <button
                                                    className="btn btn-ghost"
                                                    style={{ padding: '0.35rem 0.65rem', fontSize: '0.78rem', border: '1px dashed var(--accent)', color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                                                    title="No supplier assigned — click to create a quotation"
                                                    onClick={() => navigate('/quotations', {
                                                        state: {
                                                            fromBudget: true,
                                                            budgetItem: {
                                                                id: row.id,
                                                                item_id: row.item_id,
                                                                itemName: row.itemName,
                                                                itemCode: row.itemCode,
                                                                requiredQuantity: row.requiredQuantity,
                                                                unitPrice: row.unitPrice
                                                            }
                                                        }
                                                    })}
                                                >
                                                    <Plus size={14} />
                                                    {t('addQuotation') || 'Add Quotation'}
                                                </button>
                                            )}
                                            {/* Badge shown after quotation was requested from this flow */}
                                            {String(row.statusLabel || '').trim().toLowerCase() === 'quotation_requested' && (
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.75rem', fontWeight: 600, color: 'var(--success)', padding: '0.25rem 0.5rem', borderRadius: '0.35rem', backgroundColor: 'color-mix(in srgb, var(--success) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--success) 30%, transparent)' }}>
                                                    <CheckCircle size={13} />
                                                    {t('quotationRequested') || 'Quotation Requested'}
                                                </span>
                                            )}
                                            {isCustomBudgetRow(row) ? (
                                                <>
                                                    <button onClick={() => handleEdit(row)} className="btn btn-ghost" style={{ padding: '0.4rem' }}><Pencil size={16} /></button>
                                                    <button onClick={() => handleDelete(row.id)} className="btn btn-ghost" style={{ padding: '0.4rem', color: 'var(--danger)' }}><Trash2 size={16} /></button>
                                                </>
                                            ) : (
                                                // Generated rows: show edit button (for qty + supplier), and Add Quotation only when supplier exists
                                                <>
                                                    <button
                                                        onClick={() => handleEdit(row)}
                                                        className="btn btn-ghost"
                                                        style={{ padding: '0.4rem', color: editingId === row.id ? 'var(--accent)' : undefined }}
                                                        title="Edit required quantity or assign supplier"
                                                    >
                                                        <Pencil size={16} />
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                                {editingId === row.id && (
                                    <tr>
                                        <td colSpan={8} style={{ backgroundColor: 'color-mix(in srgb, var(--accent) 4%, var(--surface))', padding: '1rem', borderTop: '2px solid color-mix(in srgb, var(--accent) 30%, transparent)' }}>
                                            {!isCustomBudgetRow(row) && (
                                                <p style={{ margin: '0 0 0.75rem 0', fontSize: '0.8rem', color: 'var(--accent)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                                    <Pencil size={13} />
                                                    Editing AI-generated row — you can adjust the required quantity and/or select a supplier from existing quotations. A reason note is required.
                                                </p>
                                            )}
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr 1fr 1fr 1.8fr auto', gap: '1rem', alignItems: 'end' }}>
                                                <div>
                                                    <label style={{ fontSize: '0.75rem', fontWeight: 600 }}>{t('requiredQuantity')}</label>
                                                    <input
                                                        className="input"
                                                        type="number"
                                                        min="0"
                                                        value={editForm.requiredQuantity}
                                                        onChange={(e) => setEditForm({ ...editForm, requiredQuantity: e.target.value })}
                                                    />
                                                </div>
                                                <div>
                                                    <label style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                                                        {t('supplier')}
                                                        {(quotationSuppliersByItem[row.item_id] || []).length === 0 && (
                                                            <span style={{ marginLeft: '0.4rem', fontSize: '0.7rem', color: 'var(--warning)', fontWeight: 400 }}>(No quotations found)</span>
                                                        )}
                                                    </label>
                                                    <select
                                                        className="input"
                                                        value={editForm.supplierId}
                                                        onChange={(e) => {
                                                            const sid = e.target.value;
                                                            const match = (quotationSuppliersByItem[row.item_id] || []).find(s => s.id === sid);
                                                            setEditForm(prev => ({
                                                                ...prev,
                                                                supplierId: sid,
                                                                unitPrice: match ? match.unitPrice : prev.unitPrice
                                                            }));
                                                        }}
                                                    >
                                                        <option value="">{t('noSupplier')}</option>
                                                        {(quotationSuppliersByItem[row.item_id] || []).map(s => (
                                                            <option key={s.id} value={s.id}>
                                                                {s.name} — Rs. {s.unitPrice.toFixed(2)}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div>
                                                    <label style={{ fontSize: '0.75rem', fontWeight: 600 }}>{t('unitPrice')}</label>
                                                    <div className="input" style={{ backgroundColor: 'var(--input-bg)', display: 'flex', alignItems: 'center', opacity: 0.85, cursor: 'not-allowed', fontSize: '0.9rem', fontWeight: 600 }}>
                                                        Rs. {toMoney(editForm.unitPrice).toFixed(2)}
                                                    </div>
                                                </div>
                                                <div>
                                                    <label style={{ fontSize: '0.75rem', fontWeight: 600 }}>{t('total')}</label>
                                                    <div className="input" style={{ backgroundColor: 'var(--input-bg)', display: 'flex', alignItems: 'center', opacity: 0.85, cursor: 'not-allowed', fontSize: '0.9rem', fontWeight: 700, color: 'var(--accent)' }}>
                                                        Rs. {(toMoney(editForm.unitPrice) * toNonNegativeInt(editForm.requiredQuantity)).toFixed(2)}
                                                    </div>
                                                </div>
                                                <div>
                                                    <label style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                                                        {t('editReason')} <span style={{ color: 'var(--danger)' }}>*</span>
                                                    </label>
                                                    <input
                                                        className={`input ${editErrors.modifiedReason ? 'input-error' : ''}`}
                                                        value={editForm.modifiedReason}
                                                        onChange={(e) => {
                                                            setEditForm({ ...editForm, modifiedReason: e.target.value });
                                                            if (editErrors.modifiedReason) setEditErrors(prev => ({ ...prev, modifiedReason: '' }));
                                                        }}
                                                        placeholder="Required — explain why you're changing this"
                                                    />
                                                    {editErrors.modifiedReason && <p className="field-error">{editErrors.modifiedReason}</p>}
                                                </div>
                                                <div style={{ display: 'flex', gap: '0.5rem' }}>
                                                    <button disabled={saving} onClick={handleSaveEdit} className="btn btn-primary" style={{ padding: '0.6rem 1rem' }}>
                                                        {saving ? '...' : t('save')}
                                                    </button>
                                                    <button onClick={() => { setEditingId(null); setEditErrors({}); }} className="btn btn-ghost" style={{ padding: '0.6rem 1rem' }}>
                                                        {t('cancel')}
                                                    </button>
                                                </div>
                                            </div>
                                        </td>
                                    </tr>
                                )}
                            </React.Fragment>
                        ))}
                    </tbody>
                </table>
            </div>

            {deleteTargetRow && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '1rem' }}>
                    <div className="card" style={{ width: '520px', maxWidth: '100%', padding: '1.5rem' }}>
                        <h2 style={{ marginTop: 0, marginBottom: '0.75rem' }}>{t('delete')} {t('approved')}</h2>
                        <p style={{ marginTop: 0, color: 'var(--text-muted)' }}>{deleteTargetRow.itemName} - {deleteTargetRow.itemCode}</p>
                        <div style={{ marginBottom: '1rem' }}>
                            <label style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>
                                Reason note{isAdmin ? ' (required for admin)' : ''}
                            </label>
                            <textarea
                                className={`input ${deleteErrors.modifiedReason ? 'input-error' : ''}`}
                                rows={4}
                                value={deleteReason}
                                onChange={(e) => {
                                    setDeleteReason(e.target.value);
                                    if (deleteErrors.modifiedReason) setDeleteErrors({});
                                }}
                                placeholder="Enter delete reason..."
                                style={{ resize: 'vertical' }}
                            />
                            {deleteErrors.modifiedReason && <p className="field-error">{deleteErrors.modifiedReason}</p>}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                            <button
                                onClick={() => {
                                    setDeleteTargetRow(null);
                                    setDeleteReason('');
                                    setDeleteErrors({});
                                }}
                                className="btn btn-ghost"
                                style={{ padding: '0.6rem 1rem' }}
                                disabled={deleting}
                            >
                                {t('cancel')}
                            </button>
                            <button
                                onClick={handleConfirmDelete}
                                className="btn btn-primary"
                                style={{ padding: '0.6rem 1rem', backgroundColor: 'var(--danger)' }}
                                disabled={deleting}
                            >
                                {deleting ? t('loading') + '...' : t('delete')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showOldApprovedModal && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1.5rem', backdropFilter: 'blur(2px)' }}>
                    <div className="card" style={{ width: '1000px', maxWidth: '100%', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden' }}>
                        <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--surface)' }}>
                            <h2 style={{ margin: 0 }}>{t('oldApprovedList') || 'Approved Budget Details'}</h2>
                            <button onClick={() => { setShowOldApprovedModal(false); setOldApprovedSearch(''); }} className="btn btn-ghost" style={{ padding: '0.5rem' }}><X size={24} /></button>
                        </div>

                        <div style={{ padding: '1rem', borderBottom: '1px solid var(--border)', backgroundColor: 'color-mix(in srgb, var(--input-bg) 30%, var(--surface))' }}>
                            <div style={{ position: 'relative', maxWidth: '450px' }}>
                                <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={18} />
                                <input
                                    className="input"
                                    style={{ paddingLeft: '2.75rem', width: '100%' }}
                                    placeholder={t('searchItems') || 'Search items, suppliers, or codes...'}
                                    value={oldApprovedSearch}
                                    onChange={(e) => setOldApprovedSearch(e.target.value)}
                                />
                            </div>
                        </div>

                        <div style={{ flex: 1, overflowY: 'auto', padding: '1.5rem' }}>
                            {loadingOldApproved ? (
                                <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--text-muted)' }}>
                                    <RefreshCw className="animate-spin" style={{ marginBottom: '1rem' }} size={32} />
                                    <p>{t('loading')}...</p>
                                </div>
                            ) : filteredOldApprovedRows.length === 0 ? (
                                <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--text-muted)' }}>
                                    <Search size={48} style={{ opacity: 0.1, marginBottom: '1rem' }} />
                                    <p>{oldApprovedSearch ? t('noMatchesFound') || 'No matching items found.' : t('noDataFound') + '...'}</p>
                                </div>
                            ) : (
                                <table>
                                    <thead>
                                        <tr>
                                            <th>{t('item')}</th>
                                            <th>{t('supplier')}</th>
                                            <th style={{ textAlign: 'center' }}>{t('requiredQuantity')}</th>
                                            <th style={{ textAlign: 'right' }}>{t('total')}</th>
                                            <th style={{ textAlign: 'center' }}>{t('approvedDate') || 'Approved Date'}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredOldApprovedRows.map((row) => (
                                            <tr key={row.id}>
                                                <td style={{ padding: '1rem 0.75rem' }}>
                                                    <div style={{ fontWeight: 700 }}>{row.itemName}</div>
                                                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{row.itemCode}</div>
                                                    <div style={{ marginTop: '0.35rem', fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                                                        <div>Predicted: {row.predictedQuantity}</div>
                                                        <div>Current Stock: {row.currentStock}</div>
                                                        <div>Required: {row.requiredQuantity}</div>
                                                        <div>Unit Price: Rs. {row.unitPrice.toLocaleString()}</div>
                                                    </div>
                                                    {row.modified_reason && (
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.35rem', color: 'var(--accent)', fontSize: '0.75rem', backgroundColor: 'color-mix(in srgb, var(--accent) 8%, transparent)', padding: '0.25rem 0.5rem', borderRadius: '0.25rem', width: 'fit-content' }}>
                                                            <Pencil size={10} /> <strong>{t('editReason') || 'Edit Reason'}:</strong> {row.modified_reason}
                                                        </div>
                                                    )}
                                                </td>
                                                <td style={{ padding: '1rem 0.75rem' }}>
                                                    <div style={{ fontWeight: 600 }}>{row.supplierName}</div>
                                                    <div style={{ marginTop: '0.35rem', fontSize: '0.7rem', color: 'var(--text-muted)' }}>{row.supplierCode}</div>
                                                </td>
                                                <td style={{ textAlign: 'center', fontWeight: 600 }}>{row.requiredQuantity}</td>
                                                <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--accent)' }}>Rs. {row.totalPrice.toLocaleString()}</td>
                                                <td style={{ textAlign: 'center', fontSize: '0.85rem' }}>{row.approved_date || '-'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>

                        <div style={{ padding: '1.5rem', borderTop: '1px solid var(--border)', backgroundColor: 'var(--surface)', textAlign: 'right' }}>
                            <button onClick={() => { setShowOldApprovedModal(false); setOldApprovedSearch(''); }} className="btn btn-primary" style={{ minWidth: '120px' }}>{t('close')}</button>
                        </div>
                    </div>
                </div>
            )}
            {showAuditHistory && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200, padding: '2rem', backdropFilter: 'blur(4px)' }}>
                    <div className="card" style={{ width: '900px', maxWidth: '100%', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}>
                        <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--surface)' }}>
                            <div>
                                <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                                    <History size={24} color="var(--accent)" />
                                    {t('auditHistory') || 'Audit History'}
                                </h2>
                                <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>Actions performed in the Future Budget module</p>
                            </div>
                            <button onClick={() => setShowAuditHistory(false)} className="btn btn-ghost" style={{ padding: '0.5rem' }}><X size={24} /></button>
                        </div>

                        <div style={{ padding: '1rem', borderBottom: '1px solid var(--border)', backgroundColor: 'color-mix(in srgb, var(--input-bg) 40%, var(--surface))' }}>
                            <div style={{ position: 'relative', maxWidth: '400px' }}>
                                <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                                <input
                                    className="input"
                                    style={{ paddingLeft: '2.5rem' }}
                                    placeholder={t('searchLogs') || 'Search audit logs...'}
                                    value={auditSearch}
                                    onChange={(e) => setAuditSearch(e.target.value)}
                                />
                            </div>
                        </div>

                        <div style={{ flex: 1, overflowY: 'auto', padding: '1rem' }}>
                            {auditLoading ? (
                                <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--text-muted)' }}>
                                    <RefreshCw size={40} className="animate-spin" style={{ marginBottom: '1rem', opacity: 0.5 }} />
                                    <p>{t('loadingLogs') || 'Loading audit logs...'}</p>
                                </div>
                            ) : filteredAuditLogs.length === 0 ? (
                                <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--text-muted)' }}>
                                    <History size={48} style={{ marginBottom: '1rem', opacity: 0.2 }} />
                                    <p>{t('noLogsFound') || 'No audit logs found matching your search.'}</p>
                                </div>
                            ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                                    {filteredAuditLogs.map((log) => (
                                        <div key={log.id} className="card" style={{ padding: '1rem', backgroundColor: 'var(--surface)', border: '1px solid var(--border)', transition: 'transform 0.2s' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                                    <span style={{
                                                        padding: '0.2rem 0.6rem',
                                                        borderRadius: '1rem',
                                                        fontSize: '0.7rem',
                                                        fontWeight: 700,
                                                        backgroundColor: log.action === 'DELETE' ? 'rgba(239,68,68,0.1)' :
                                                                       log.action === 'CREATE' ? 'rgba(34,197,94,0.1)' :
                                                                       log.action === 'APPROVE' ? 'rgba(59,130,246,0.1)' : 'rgba(245,158,11,0.1)',
                                                        color: log.action === 'DELETE' ? '#ef4444' :
                                                              log.action === 'CREATE' ? '#22c55e' :
                                                              log.action === 'APPROVE' ? '#3b82f6' : '#f59e0b',
                                                        border: `1px solid ${log.action === 'DELETE' ? 'rgba(239,68,68,0.2)' :
                                                                            log.action === 'CREATE' ? 'rgba(34,197,94,0.2)' :
                                                                            log.action === 'APPROVE' ? 'rgba(59,130,246,0.2)' : 'rgba(245,158,11,0.2)'}`
                                                    }}>
                                                        {log.action}
                                                    </span>
                                                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                                                        {new Date(log.timestamp).toLocaleString()}
                                                    </span>
                                                </div>
                                                <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                                                    {log.users?.name || log.users?.username || 'System'}
                                                </div>
                                            </div>
                                            <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 500 }}>{log.description}</p>
                                            {log.metadata?.reason && (
                                                <div style={{ marginTop: '0.5rem', padding: '0.5rem', backgroundColor: 'var(--input-bg)', borderRadius: '0.375rem', fontSize: '0.8rem', fontStyle: 'italic' }}>
                                                    "{log.metadata.reason}"
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div style={{ padding: '1rem', borderTop: '1px solid var(--border)', backgroundColor: 'var(--surface)', textAlign: 'right' }}>
                            <button onClick={() => setShowAuditHistory(false)} className="btn btn-primary" style={{ minWidth: '100px' }}>{t('close') || 'Close'}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default FutureBudgetReport;
