import React, { useEffect, useMemo, useState } from 'react';
import { itemAPI, quotationAPI } from '../api';
import toast from 'react-hot-toast';
import { Plus, Edit2, Trash2, History, Download, FileText, List, Search, BarChart3, PackageCheck, AlertTriangle, X, Eye, Printer } from 'lucide-react';
import { isBlank, mapApiErrorsToFields } from '../utils/formValidation';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { exportToCSV, exportToPDF } from '../utils/exportUtils';
import { BarcodeLabelCard } from '../components/BarcodeLabel';
import { renderToStaticMarkup } from 'react-dom/server';

const initialForm = {
    itemId: '',
    itemName: '',
    category: '',
    quantity: 0
};

const DEFAULT_ITEM_CATEGORIES = [
    'Medical & Surgical Consumables',
    'Stationery & Office Supplies',
    'General Stores & Cleaning',
    'Linen & Fabric'
];

const CUSTOM_CATEGORY_VALUE = '__custom_category__';
const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const isDateExpired = (dateText) => {
    const raw = String(dateText || '').trim();
    if (!raw) return false;
    const parsed = new Date(`${raw}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime())) return false;

    const now = new Date();
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return parsed.getTime() < todayUtc;
};

const getCurrentMonth = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
};

const getNextItemCode = (itemList) => {
    let max = 0;
    (itemList || []).forEach((item) => {
        const value = String(item?.item_id || '').trim();
        const match = /^it_?(\d+)$/i.exec(value);
        if (match) {
            const num = Number(match[1]);
            if (Number.isFinite(num) && num > max) max = num;
        }
    });
    return `IT${String(max + 1).padStart(4, '0')}`;
};

const ItemManagement = () => {
    const { user, permissions, fetchMyPermissions } = useAuth();
    const { t } = usePreferences();
    const [items, setItems] = useState([]);
    const [formData, setFormData] = useState(initialForm);
    const [editingId, setEditingId] = useState(null);
    const [errors, setErrors] = useState({});
    const [loading, setLoading] = useState(true);
    const [showAuditHistory, setShowAuditHistory] = useState(false);
    const [auditLogs, setAuditLogs] = useState([]);
    const [auditLoading, setAuditLoading] = useState(false);
    const [showCurrentItems, setShowCurrentItems] = useState(false);
    const [currentItemsSearch, setCurrentItemsSearch] = useState('');
    const [showReceivedPurchases, setShowReceivedPurchases] = useState(false);
    const [showExpiredItems, setShowExpiredItems] = useState(false);
    const [receivedPurchasesLoading, setReceivedPurchasesLoading] = useState(false);
    const [receivedPurchaseRows, setReceivedPurchaseRows] = useState([]);
    const [expiryDraftById, setExpiryDraftById] = useState({});
    const [expiryEnabledById, setExpiryEnabledById] = useState({});
    const [expiryEditingById, setExpiryEditingById] = useState({});
    const [expirySavingId, setExpirySavingId] = useState(null);
    const [selectedBarcodeEntry, setSelectedBarcodeEntry] = useState(null);
    const [pendingBarcodePrintId, setPendingBarcodePrintId] = useState(null);
    const [showMonthlyUsage, setShowMonthlyUsage] = useState(false);
    const [usageLoading, setUsageLoading] = useState(false);
    const [usageRows, setUsageRows] = useState([]);
    const [usageTotalQuantity, setUsageTotalQuantity] = useState(0);
    const [usageEntriesLoading, setUsageEntriesLoading] = useState(false);
    const [usageEntries, setUsageEntries] = useState([]);
    const [usageFilter, setUsageFilter] = useState({
        startMonth: getCurrentMonth(),
        endMonth: getCurrentMonth()
    });
    const [receivedSearch, setReceivedSearch] = useState('');
    const [expiredSearch, setExpiredSearch] = useState('');
    const [auditSearch, setAuditSearch] = useState('');
    const [useCustomCategory, setUseCustomCategory] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [deleteTargetItem, setDeleteTargetItem] = useState(null);
    const [deleteReason, setDeleteReason] = useState('');
    const [deleteErrors, setDeleteErrors] = useState({});
    const currentMonth = getCurrentMonth();
    const nextItemCode = useMemo(() => getNextItemCode(items), [items]);

    const canRead = permissions?.can_read === true;
    const canCreate = permissions?.can_create === true;
    const canUpdate = permissions?.can_update === true;
    const canDelete = permissions?.can_delete === true;
    const isAdmin = user?.role === 'Admin';
    const canManageItemExpiry = isAdmin || permissions?.can_manage_item_expiry === true;

    useEffect(() => {
        if (fetchMyPermissions) fetchMyPermissions();
        fetchItems();
        fetchReceivedPurchases();
    }, []);

    useEffect(() => {
        if (!editingId) {
            setFormData((prev) => ({ ...prev, itemId: nextItemCode }));
        }
    }, [nextItemCode, editingId]);

    const categoryOptions = useMemo(() => {
        const categories = items.map((item) => String(item.category || '').trim()).filter(Boolean);
        return [...new Set([...DEFAULT_ITEM_CATEGORIES, ...categories])].sort();
    }, [items]);

    useEffect(() => {
        if (useCustomCategory) {
            if (categoryOptions.includes(formData.category)) {
                setUseCustomCategory(false);
            }
            return;
        }

        setUseCustomCategory(!categoryOptions.includes(formData.category) && formData.category !== '');
    }, [formData.category, categoryOptions]);

    useEffect(() => {
        if (!pendingBarcodePrintId || selectedBarcodeEntry?.id !== pendingBarcodePrintId) return;

        window.print();
        setPendingBarcodePrintId(null);
    }, [pendingBarcodePrintId, selectedBarcodeEntry]);

    const fetchItems = async () => {
        setLoading(true);
        try {
            const [{ data: itemData }, { data: quotationData }] = await Promise.all([
                itemAPI.getAll(),
                quotationAPI.getAll()
            ]);

            const itemRows = Array.isArray(itemData?.data) ? itemData.data : [];
            const quotationRows = Array.isArray(quotationData?.data) ? quotationData.data : [];

            const usageByItemId = new Map();
            quotationRows.forEach((row) => {
                const key = row?.item_id;
                if (!key) return;
                usageByItemId.set(key, (usageByItemId.get(key) || 0) + 1);
            });

            const mergedItems = itemRows.map((item) => {
                const localQuotationCount = usageByItemId.get(item.id) || 0;
                const apiQuotationCount = Number(item?.quotation_count || 0);
                const quotationCount = Math.max(localQuotationCount, apiQuotationCount);
                const isInUse = Boolean(item?.is_in_use) || quotationCount > 0;

                return {
                    ...item,
                    quotation_count: quotationCount,
                    is_in_use: isInUse
                };
            });

            setItems(mergedItems);
        } catch {
            toast.error(t('operationFailed'));
        } finally {
            setLoading(false);
        }
    };

    const validate = () => {
        const nextErrors = {};
        if (isBlank(formData.itemName)) nextErrors.itemName = t('requiredField');
        if (isBlank(formData.category)) nextErrors.category = t('requiredField');
        setErrors(nextErrors);
        return Object.keys(nextErrors).length === 0;
    };

    const resetForm = () => {
        setFormData({ ...initialForm, itemId: nextItemCode });
        setEditingId(null);
        setUseCustomCategory(false);
        setErrors({});
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (editingId && !canUpdate) {
            toast.error(t('operationFailed'));
            return;
        }
        if (!editingId && !canCreate) {
            toast.error(t('operationFailed'));
            return;
        }
        if (!validate()) return;

        try {
            const payload = { ...formData };
            if (editingId) {
                await itemAPI.update(editingId, payload);
                toast.success(t('approved'));
            } else {
                await itemAPI.create(payload);
                toast.success(t('approved'));
            }
            resetForm();
            fetchItems();
        } catch (error) {
            const fieldErrors = mapApiErrorsToFields(error);
            if (Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
            toast.error(error?.response?.data?.error || t('operationFailed'));
        }
    };

    const handleEdit = (item) => {
        if (!canUpdate) return;
        setShowCurrentItems(false);
        setEditingId(item.id);
        setFormData({
            itemId: item.item_id || '',
            itemName: item.item_name || '',
            category: item.category || '',
            quantity: item.quantity || 0
        });
        setErrors({});
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const handleDelete = async (id) => {
        if (!canDelete) return;
        const targetItem = items.find((item) => item.id === id) || null;
        setDeleteTargetItem(targetItem);
        setDeleteReason('');
        setDeleteErrors({});
        setShowDeleteModal(true);
    };

    const closeDeleteModal = () => {
        setShowDeleteModal(false);
        setDeleteTargetItem(null);
        setDeleteReason('');
        setDeleteErrors({});
    };

    const confirmDelete = async () => {
        if (!deleteTargetItem?.id) return;
        const reason = String(deleteReason || '').trim();
        if (!reason) {
            setDeleteErrors({ reason: t('requiredField') });
            return;
        }
        try {
            await itemAPI.delete(deleteTargetItem.id, { reason });
            toast.success(t('delete') + ' ' + t('approved'));
            closeDeleteModal();
            fetchItems();
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        }
    };

    const openAuditHistory = async () => {
        setShowAuditHistory(true);
        setAuditLoading(true);
        try {
            const { data } = await itemAPI.getAuditLogs();
            setAuditLogs(Array.isArray(data?.data) ? data.data : []);
        } catch {
            toast.error(t('operationFailed'));
        } finally {
            setAuditLoading(false);
        }
    };

    const openCurrentItems = async () => {
        setShowCurrentItems(true);
        setCurrentItemsSearch('');
        await fetchItems();
    };

    const fetchReceivedPurchases = async () => {
        setReceivedPurchasesLoading(true);
        try {
            const { data } = await itemAPI.getReceivedPurchases();
            const rows = Array.isArray(data?.data) ? data.data : [];
            setReceivedPurchaseRows(rows);
            setExpiryDraftById(
                rows.reduce((acc, row) => {
                    if (row?.id) {
                        acc[row.id] = row.expiry_date || '';
                    }
                    return acc;
                }, {})
            );
            setExpiryEnabledById(
                rows.reduce((acc, row) => {
                    if (row?.id) {
                        acc[row.id] = Boolean(row.expiry_date);
                    }
                    return acc;
                }, {})
            );
            setExpiryEditingById(
                rows.reduce((acc, row) => {
                    if (row?.id) {
                        acc[row.id] = false;
                    }
                    return acc;
                }, {})
            );
        } catch {
            setReceivedPurchaseRows([]);
            setExpiryDraftById({});
            setExpiryEnabledById({});
            setExpiryEditingById({});
            toast.error(t('operationFailed'));
        } finally {
            setReceivedPurchasesLoading(false);
        }
    };

    const handleExpiryDraftChange = (rowId, value) => {
        if (!rowId) return;
        setExpiryDraftById((prev) => ({ ...prev, [rowId]: value }));
    };

    const handleExpiryAvailableToggle = (rowId, checked) => {
        if (!rowId || !canManageItemExpiry) return;
        setExpiryEnabledById((prev) => ({ ...prev, [rowId]: checked }));

        if (!checked) {
            setExpiryEditingById((prev) => ({ ...prev, [rowId]: false }));
            setExpiryDraftById((prev) => ({ ...prev, [rowId]: '' }));
            setReceivedPurchaseRows((prev) => prev.map((row) => {
                if (row.id !== rowId) return row;
                return { ...row, expiry_date: null };
            }));
        }
    };

    const handleStartExpiryEdit = (rowId) => {
        if (!rowId || !canManageItemExpiry) return;
        setExpiryEditingById((prev) => ({ ...prev, [rowId]: true }));
    };

    const handleCancelExpiryEdit = (rowId) => {
        if (!rowId) return;
        const row = receivedPurchaseRows.find((entry) => entry.id === rowId);
        setExpiryDraftById((prev) => ({ ...prev, [rowId]: row?.expiry_date || '' }));
        setExpiryEditingById((prev) => ({ ...prev, [rowId]: false }));
    };

    const handleSaveReceivedExpiryDate = async (rowId) => {
        if (!rowId || !canManageItemExpiry) return;

        const draftValue = String(expiryDraftById[rowId] || '').trim();

        setExpirySavingId(rowId);
        try {
            await itemAPI.updateReceivedPurchaseExpiryDate(rowId, { expiryDate: draftValue || null });

            setReceivedPurchaseRows((prev) => prev.map((row) => {
                if (row.id !== rowId) return row;
                return { ...row, expiry_date: draftValue || null };
            }));

            setExpiryDraftById((prev) => ({ ...prev, [rowId]: draftValue || '' }));
            setExpiryEnabledById((prev) => ({ ...prev, [rowId]: true }));
            setExpiryEditingById((prev) => ({ ...prev, [rowId]: false }));
            toast.success(t('approved'));
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setExpirySavingId(null);
        }
    };

    const openReceivedPurchases = async () => {
        setShowReceivedPurchases(true);
        setReceivedSearch('');
        await fetchReceivedPurchases();
    };

    const openExpiredItems = async () => {
        setShowExpiredItems(true);
        setExpiredSearch('');
        await fetchReceivedPurchases();
    };

    const openBarcodeModal = (entry) => {
        setSelectedBarcodeEntry(entry);
    };

    const openBarcodeForPrint = (entry) => {
        setSelectedBarcodeEntry(entry);
        setPendingBarcodePrintId(entry?.id || null);
    };

    const closeBarcodeModal = () => {
        setSelectedBarcodeEntry(null);
        setPendingBarcodePrintId(null);
    };

    const handlePrintBarcode = () => {
        if (!selectedBarcodeEntry) return;

                const printWindow = window.open('', '_blank', 'width=520,height=720');
                if (!printWindow) {
                        window.print();
                        return;
                }

                const printMarkup = renderToStaticMarkup(
                        <BarcodeLabelCard entry={selectedBarcodeEntry} showActions={false} printMode />
                );

                printWindow.document.open();
                printWindow.document.write(`<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>QR Label Print</title>
    <style>
        @page {
            size: A4;
            margin: 10mm;
        }
        :root {
            --border: #e2e8f0;
            --surface: #ffffff;
            --text: #0f172a;
            --text-muted: #64748b;
        }
        * { box-sizing: border-box; }
        body {
            margin: 0;
            padding: 0;
            background: #ffffff;
            font-family: Arial, sans-serif;
            color: var(--text);
        }
    </style>
</head>
<body>
    ${printMarkup}
</body>
</html>`);
                printWindow.document.close();
                printWindow.focus();

                setTimeout(() => {
                        printWindow.print();
                        printWindow.close();
                }, 250);
    };

    const loadMonthlyUsage = async (startMonth, endMonth) => {
        if (!startMonth || !endMonth) {
            toast.error(t('operationFailed'));
            return;
        }

        if (startMonth > currentMonth || endMonth > currentMonth) {
            toast.error(t('operationFailed'));
            return;
        }

        if (startMonth > endMonth) {
            toast.error(t('operationFailed'));
            return;
        }

        setUsageLoading(true);
        setUsageEntriesLoading(true);
        try {
            const [{ data }, { data: entryData }] = await Promise.all([
                itemAPI.getMonthlyUsage({ startMonth, endMonth }),
                itemAPI.getMonthlyUsageEntries({ startMonth, endMonth })
            ]);
            setUsageRows(Array.isArray(data?.data) ? data.data : []);
            setUsageTotalQuantity(Number(data?.totalQuantity || 0));
            setUsageEntries(Array.isArray(entryData?.data) ? entryData.data : []);
        } catch (error) {
            setUsageRows([]);
            setUsageTotalQuantity(0);
            setUsageEntries([]);
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setUsageLoading(false);
            setUsageEntriesLoading(false);
        }
    };

    const openMonthlyUsage = async () => {
        setShowMonthlyUsage(true);
        await loadMonthlyUsage(usageFilter.startMonth, usageFilter.endMonth);
    };

    const exportRows = items.map((item) => ({
        Item_ID: item.item_id,
        Item_Name: item.item_name,
        Category: item.category || '-',
        Available_Quantity: item.quantity || 0
    }));

    const handleExportCSV = () => {
        try {
            exportToCSV(exportRows, 'Items', t('itemManagement').toUpperCase() + ' REPORT');
            toast.success(t('exportCsv') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleExportPDF = () => {
        try {
            exportToPDF(exportRows, 'Items', t('itemManagement').toUpperCase() + ' REPORT');
            toast.success(t('exportPdf') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleAuditExportCSV = () => {
        if (auditLogs.length === 0) {
            toast.error(t('noDataFound'));
            return;
        }
        try {
            const exportData = auditLogs.map((log) => ({
                Time: new Date(log.timestamp).toLocaleString(),
                Action: log.action,
                Description: log.description,
                Performed_By: log.users?.name || log.users?.username || log.users?.email || '-'
            }));
            exportToCSV(exportData, 'Item_Audit_History', t('itemAuditHistory').toUpperCase() + ' REPORT');
            toast.success(t('exportCsv') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleAuditExportPDF = () => {
        if (auditLogs.length === 0) {
            toast.error(t('noDataFound'));
            return;
        }
        try {
            const exportData = auditLogs.map((log) => ({
                Time: new Date(log.timestamp).toLocaleString(),
                Action: log.action,
                Description: log.description,
                Performed_By: log.users?.name || log.users?.username || log.users?.email || '-'
            }));
            exportToPDF(exportData, 'Item_Audit_History', t('itemAuditHistory').toUpperCase() + ' REPORT');
            toast.success(t('exportPdf') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const filteredCurrentItems = useMemo(() => {
        const term = currentItemsSearch.trim().toLowerCase();
        if (!term) return items;
        return items.filter((item) => {
            const idText = String(item?.item_id || '').toLowerCase();
            const nameText = String(item?.item_name || '').toLowerCase();
            return idText.includes(term) || nameText.includes(term);
        });
    }, [items, currentItemsSearch]);

    const filteredReceivedPurchases = useMemo(() => {
        const q = receivedSearch.trim().toLowerCase();
        if (!q) return receivedPurchaseRows;
        return receivedPurchaseRows.filter((row) =>
            (row.po_number || '').toLowerCase().includes(q) ||
            (row.item_code || '').toLowerCase().includes(q) ||
            (row.item_name || '').toLowerCase().includes(q) ||
            (row.item_type || '').toLowerCase().includes(q) ||
            (row.supplier_name || '').toLowerCase().includes(q) ||
            (row.barcode_value || '').toLowerCase().includes(q) ||
            (row.received_at ? new Date(row.received_at).toLocaleDateString() : '').toLowerCase().includes(q)
        );
    }, [receivedPurchaseRows, receivedSearch]);

    const filteredAuditLogs = useMemo(() => {
        const q = auditSearch.trim().toLowerCase();
        if (!q) return auditLogs;
        return auditLogs.filter((log) =>
            (log.action || '').toLowerCase().includes(q) ||
            (log.description || '').toLowerCase().includes(q) ||
            (log.users?.name || '').toLowerCase().includes(q) ||
            (log.users?.username || '').toLowerCase().includes(q) ||
            (log.users?.email || '').toLowerCase().includes(q) ||
            (log.timestamp ? new Date(log.timestamp).toLocaleString() : '').toLowerCase().includes(q)
        );
    }, [auditLogs, auditSearch]);

    const groupedCurrentItems = useMemo(() => {
        const grouped = filteredCurrentItems.reduce((acc, item) => {
            const category = String(item?.category || 'Uncategorized').trim() || 'Uncategorized';
            if (!acc[category]) acc[category] = [];
            acc[category].push(item);
            return acc;
        }, {});

        return Object.entries(grouped)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([category, categoryItems]) => ({ category, items: categoryItems }));
    }, [filteredCurrentItems]);

    const recentReceivedRows = useMemo(() => {
        const now = Date.now();
        return receivedPurchaseRows.filter((row) => {
            if (!row.received_at) return false;
            const diff = now - new Date(row.received_at).getTime();
            return diff <= ONE_WEEK_MS;
        });
    }, [receivedPurchaseRows]);

    const oldReceivedRows = useMemo(() => {
        const now = Date.now();
        return receivedPurchaseRows.filter((row) => {
            if (!row.received_at) return false;
            const diff = now - new Date(row.received_at).getTime();
            return diff > ONE_WEEK_MS;
        });
    }, [receivedPurchaseRows]);

    const expiredReceivedRows = useMemo(() => {
        return receivedPurchaseRows
            .filter((row) => isDateExpired(row.expiry_date))
            .sort((a, b) => {
                const aTime = new Date(`${a.expiry_date}T00:00:00Z`).getTime();
                const bTime = new Date(`${b.expiry_date}T00:00:00Z`).getTime();
                return aTime - bTime;
            });
    }, [receivedPurchaseRows]);

    const filteredExpiredRows = useMemo(() => {
        const q = expiredSearch.trim().toLowerCase();
        if (!q) return expiredReceivedRows;
        return expiredReceivedRows.filter((row) =>
            (row.po_number || '').toLowerCase().includes(q) ||
            (row.item_code || '').toLowerCase().includes(q) ||
            (row.item_name || '').toLowerCase().includes(q) ||
            (row.item_type || '').toLowerCase().includes(q) ||
            (row.supplier_name || '').toLowerCase().includes(q) ||
            (row.expiry_date || '').toLowerCase().includes(q) ||
            (row.received_at ? new Date(row.received_at).toLocaleDateString() : '').toLowerCase().includes(q)
        );
    }, [expiredReceivedRows, expiredSearch]);

    return (
        <div>
            <div style={{ marginBottom: '2rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'center' }}>
                    <div>
                        <h1 style={{ fontSize: '1.875rem', fontWeight: 700 }}>{t('itemManagement')}</h1>
                        <p style={{ color: 'var(--text-muted)' }}>{t('itemManagementSubtitle')}</p>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button disabled={!canRead} className="btn btn-ghost" type="button" onClick={openExpiredItems} style={{ border: '1px solid #fecaca', color: '#b91c1c', backgroundColor: '#fef2f2' }}>
                            <AlertTriangle size={20} />
                            {t('expired')} Items
                        </button>
                        <button disabled={!canRead} className="btn btn-ghost" type="button" onClick={openCurrentItems} style={{ border: '1px solid var(--border)', color: 'var(--accent)' }}>
                            <List size={20} />
                            {t('currentItems')}
                        </button>
                        <button disabled={!canRead} className="btn btn-ghost" type="button" onClick={openMonthlyUsage} style={{ border: '1px solid var(--border)', color: 'var(--accent)' }}>
                            <BarChart3 size={20} />
                            {t('monthlyUsage')}
                        </button>
                        <button disabled={!canRead} className="btn btn-ghost" type="button" onClick={openReceivedPurchases} style={{ border: '1px solid var(--border)', color: '#0f766e' }}>
                            <PackageCheck size={20} />
                            {t('oldReceivedItems')}
                        </button>
                        {isAdmin && canRead && (
                            <button className="btn btn-ghost" type="button" onClick={openAuditHistory} style={{ border: '1px solid var(--border)', color: 'var(--accent)' }}>
                                <History size={20} />
                                {t('auditHistory')}
                            </button>
                        )}
                    </div>
                </div>
            </div>

            <div className="card" style={{ marginBottom: '1rem' }}>
                <h2 style={{ marginBottom: '0.75rem' }}>{editingId ? t('editItem') : t('addNewItem')}</h2>
                <form onSubmit={handleSubmit}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1.5rem', marginBottom: '1.5rem', alignItems: 'start' }}>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('itemCode')}</label>
                            <input
                                className="input"
                                value={formData.itemId}
                                readOnly
                                style={{ backgroundColor: 'var(--input-bg)', cursor: 'not-allowed' }}
                                placeholder="e.g. IT0001"
                            />
                        </div>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('itemName')}</label>
                            <input className={`input ${errors.itemName ? 'input-error' : ''}`} value={formData.itemName} onChange={(e) => setFormData({ ...formData, itemName: e.target.value })} />
                            {errors.itemName && <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.25rem' }}>{errors.itemName}</p>}
                        </div>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('category')}</label>
                            <select
                                className={`input ${errors.category ? 'input-error' : ''}`}
                                value={useCustomCategory ? CUSTOM_CATEGORY_VALUE : formData.category}
                                onChange={(e) => {
                                    const selectedCategory = e.target.value;
                                    if (selectedCategory === CUSTOM_CATEGORY_VALUE) {
                                        setUseCustomCategory(true);
                                        setFormData((prev) => ({
                                            ...prev,
                                            category: categoryOptions.includes(prev.category) ? '' : prev.category
                                        }));
                                    } else {
                                        setUseCustomCategory(false);
                                        setFormData((prev) => ({ ...prev, category: selectedCategory }));
                                    }
                                }}
                            >
                                <option value="">Select Category</option>
                                {categoryOptions.map((cat) => (
                                    <option key={cat} value={cat}>{cat}</option>
                                ))}
                                <option value={CUSTOM_CATEGORY_VALUE}>+ Add New Category</option>
                            </select>
                            {useCustomCategory && (
                                <input
                                    className={`input ${errors.category ? 'input-error' : ''}`}
                                    style={{ marginTop: '0.5rem' }}
                                    value={formData.category}
                                    onChange={(e) => setFormData((prev) => ({ ...prev, category: e.target.value }))}
                                    placeholder="Enter new category"
                                />
                            )}
                            {errors.category && <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.25rem' }}>{errors.category}</p>}
                        </div>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('quantity')}</label>
                            <input
                                type="number"
                                className="input"
                                value={formData.quantity}
                                onChange={(e) => setFormData({ ...formData, quantity: e.target.value })}
                                min="0"
                            />
                        </div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.75rem' }}>
                        <button className="btn btn-primary" type="submit" disabled={!((editingId && canUpdate) || (!editingId && canCreate))}>
                            <Plus size={18} /> {editingId ? t('update') : t('add')}
                        </button>
                        {editingId && <button className="btn btn-ghost" type="button" onClick={resetForm}>{t('cancel')}</button>}
                    </div>
                </form>
            </div>

            <div className="card" style={{ marginBottom: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                    <h2 style={{ margin: 0 }}>{t('last7DaysReceived')}</h2>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button onClick={handleExportCSV} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>
                            <Download size={18} /> CSV
                        </button>
                        <button onClick={handleExportPDF} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>
                            <FileText size={18} /> PDF
                        </button>
                    </div>
                </div>
                <div style={{ overflowX: 'auto' }}>
                    <table>
                        <thead>
                            <tr>
                                <th>{t('timestamp')}</th>
                                <th>{t('poNumber')}</th>
                                <th>{t('itemName')}</th>
                                <th>{t('supplier')}</th>
                                <th>{t('expiryDate')}</th>
                                <th>Label</th>
                            </tr>
                        </thead>
                        <tbody>
                            {receivedPurchasesLoading ? (
                                <tr><td colSpan={6} style={{ textAlign: 'center' }}>{t('loading')}...</td></tr>
                            ) : recentReceivedRows.length === 0 ? (
                                <tr><td colSpan={6} style={{ textAlign: 'center' }}>{t('noDataFound')}</td></tr>
                            ) : recentReceivedRows.map((row, idx) => (
                                <tr key={row.id || idx}>
                                    <td>{new Date(row.received_at).toLocaleDateString()}</td>
                                    <td>{row.po_number}</td>
                                    <td style={{ fontWeight: 600 }}>{row.item_name}</td>
                                    <td>{row.supplier_name}</td>
                                    <td>
                                        {canManageItemExpiry ? (
                                            <div style={{ display: 'grid', gap: '0.45rem' }}>
                                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', fontSize: '0.78rem', color: expiryEnabledById[row.id] === true ? '#6b7280' : 'var(--danger)', fontWeight: 700 }}>
                                                    <input
                                                        type="checkbox"
                                                        checked={expiryEnabledById[row.id] === true}
                                                        onChange={(e) => handleExpiryAvailableToggle(row.id, e.target.checked)}
                                                        disabled={expirySavingId === row.id}
                                                    />
                                                    {t('expiryDateAvailable')}
                                                </label>

                                                {expiryEnabledById[row.id] === true && (
                                                    expiryEditingById[row.id] === true ? (
                                                        <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                                            <input
                                                                type="date"
                                                                className="input"
                                                                style={{ minWidth: '150px', height: '34px', padding: '0.35rem 0.5rem' }}
                                                                value={expiryDraftById[row.id] ?? row.expiry_date ?? ''}
                                                                onChange={(e) => handleExpiryDraftChange(row.id, e.target.value)}
                                                                disabled={expirySavingId === row.id}
                                                            />
                                                            <button
                                                                type="button"
                                                                className="btn btn-ghost"
                                                                style={{ border: '1px solid var(--border)', padding: '0.35rem 0.5rem', minWidth: '64px' }}
                                                                onClick={() => handleCancelExpiryEdit(row.id)}
                                                                disabled={expirySavingId === row.id}
                                                            >
                                                                {t('cancel')}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="btn btn-ghost"
                                                                style={{ border: '1px solid var(--border)', padding: '0.35rem 0.5rem', minWidth: '64px' }}
                                                                onClick={() => handleSaveReceivedExpiryDate(row.id)}
                                                                disabled={expirySavingId === row.id}
                                                            >
                                                                {expirySavingId === row.id ? '...' : t('save')}
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                                            {row.expiry_date ? (
                                                                <>
                                                                    <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>{row.expiry_date}</span>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-ghost"
                                                                        style={{ border: '1px solid #d1d5db', backgroundColor: '#f3f4f6', color: '#111827', padding: '0.35rem 0.5rem' }}
                                                                        onClick={() => handleStartExpiryEdit(row.id)}
                                                                    >
                                                                        <Edit2 size={16} />
                                                                        {t('edit')}
                                                                    </button>
                                                                </>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-ghost"
                                                                    style={{ border: '1px solid var(--danger)', backgroundColor: 'var(--danger)', color: '#ffffff', padding: '0.35rem 0.5rem' }}
                                                                    onClick={() => handleStartExpiryEdit(row.id)}
                                                                >
                                                                    <Plus size={16} />
                                                                    {t('addExpiryDate')}
                                                                </button>
                                                            )}
                                                        </div>
                                                    )
                                                )}
                                            </div>
                                        ) : (
                                            <span>{row.expiry_date || '-'}</span>
                                        )}
                                    </td>
                                    <td>
                                        <button
                                            type="button"
                                            className="btn btn-ghost"
                                            style={{ border: '1px solid #d1d5db', backgroundColor: '#f3f4f6', color: '#111827', padding: '0.35rem 0.55rem' }}
                                            onClick={() => openBarcodeModal(row)}
                                        >
                                            <Eye size={16} />
                                            {t('view')}
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {showCurrentItems && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
                    <div className="card" style={{ width: '1000px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0 }}>
                        <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <List size={22} color="var(--accent)" />
                                <h2 style={{ margin: 0 }}>{t('currentItems')}</h2>
                            </div>
                            <button onClick={() => setShowCurrentItems(false)} className="btn btn-ghost"><X size={24} /></button>
                        </div>
                        <div style={{ padding: '1rem', borderBottom: '1px solid var(--border)' }}>
                            <div style={{ position: 'relative' }}>
                                <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={18} />
                                <input
                                    className="input"
                                    style={{ paddingLeft: '2.5rem' }}
                                    placeholder={t('searchItems')}
                                    value={currentItemsSearch}
                                    onChange={(e) => setCurrentItemsSearch(e.target.value)}
                                />
                            </div>
                        </div>
                        <div style={{ flex: 1, overflowY: 'auto', padding: '1rem' }}>
                            {groupedCurrentItems.map(group => (
                                <div key={group.category} style={{ marginBottom: '1.5rem' }}>
                                    <h3 style={{ fontSize: '1rem', padding: '0.5rem 0', borderBottom: '2px solid var(--accent)', color: 'var(--accent)', marginBottom: '1rem' }}>
                                        {group.category} ({group.items.length})
                                    </h3>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '1rem' }}>
                                        {group.items.map(item => (
                                            <div key={item.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.75rem 1rem' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flex: 1 }}>
                                                    <div>
                                                        <div style={{ fontWeight: 700 }}>{item.item_name}</div>
                                                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{item.item_id}</div>
                                                    </div>
                                                </div>
                                                <div style={{ textAlign: 'right', padding: '0 1rem', minWidth: '100px' }}>
                                                    <div style={{ fontWeight: 700, color: 'var(--accent)', fontSize: '1.1rem' }}>{item.quantity || 0}</div>
                                                    <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('quantity')}</div>
                                                </div>
                                                <div style={{ display: 'flex', gap: '0.5rem' }}>
                                                    {canUpdate && <button onClick={() => handleEdit(item)} className="btn btn-ghost" style={{ padding: '0.4rem' }}><Edit2 size={16} /></button>}
                                                    {canDelete && !item.is_in_use && <button onClick={() => handleDelete(item.id)} className="btn btn-ghost" style={{ padding: '0.4rem', color: 'var(--danger)' }}><Trash2 size={16} /></button>}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {showExpiredItems && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
                    <div className="card" style={{ width: '900px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0 }}>
                        <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <AlertTriangle size={22} color="#b91c1c" />
                                <h2 style={{ margin: 0, color: '#b91c1c' }}>{t('expired')} Items</h2>
                                <span style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    minWidth: '34px',
                                    height: '24px',
                                    padding: '0 0.5rem',
                                    borderRadius: '9999px',
                                    backgroundColor: '#fee2e2',
                                    color: '#b91c1c',
                                    fontWeight: 800,
                                    border: '1px solid #fecaca',
                                    fontSize: '0.8rem'
                                }}>
                                    {expiredReceivedRows.length}
                                </span>
                            </div>
                            <button onClick={() => { setShowExpiredItems(false); setExpiredSearch(''); }} className="btn btn-ghost"><X size={24} /></button>
                        </div>
                        <div style={{ padding: '0.9rem 1.25rem', borderBottom: '1px solid var(--border)', backgroundColor: 'var(--surface)' }}>
                            <div style={{ position: 'relative', width: '300px' }}>
                                <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                                <input
                                    className="input"
                                    style={{ paddingLeft: '2.5rem', height: '36px', fontSize: '0.85rem' }}
                                    placeholder={t('searchPlaceholder')}
                                    value={expiredSearch}
                                    onChange={(e) => setExpiredSearch(e.target.value)}
                                />
                            </div>
                        </div>
                        <div style={{ flex: 1, overflowY: 'auto' }}>
                            <table>
                                <thead style={{ position: 'sticky', top: 0, zIndex: 10 }}>
                                    <tr>
                                        <th>{t('timestamp')}</th>
                                        <th>{t('poNumber')}</th>
                                        <th>{t('itemCode')}</th>
                                        <th>{t('itemName')}</th>
                                        <th>Supplier</th>
                                        <th>{t('expiryDate')}</th>
                                        <th>Label</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {receivedPurchasesLoading ? (
                                        <tr><td colSpan={7} style={{ textAlign: 'center' }}>{t('loading')}...</td></tr>
                                    ) : filteredExpiredRows.length === 0 ? (
                                        <tr><td colSpan={7} style={{ textAlign: 'center' }}>{t('noDataFound')}</td></tr>
                                    ) : filteredExpiredRows.map((row, idx) => (
                                        <tr key={row.id || idx}>
                                            <td>{new Date(row.received_at).toLocaleDateString()}</td>
                                            <td>{row.po_number || '-'}</td>
                                            <td style={{ fontWeight: 600 }}>{row.item_code || '-'}</td>
                                            <td style={{ fontWeight: 600 }}>{row.item_name || '-'}</td>
                                            <td>{row.supplier_name || '-'}</td>
                                            <td>
                                                <span style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    padding: '0.2rem 0.55rem',
                                                    borderRadius: '9999px',
                                                    backgroundColor: '#dc2626',
                                                    color: '#ffffff',
                                                    fontWeight: 800,
                                                    fontSize: '0.74rem'
                                                }}>
                                                    {row.expiry_date}
                                                </span>
                                            </td>
                                            <td>
                                                <button
                                                    type="button"
                                                    className="btn btn-ghost"
                                                    style={{ border: '1px solid #d1d5db', backgroundColor: '#f3f4f6', color: '#111827', padding: '0.35rem 0.55rem' }}
                                                    onClick={() => openBarcodeModal(row)}
                                                >
                                                    <Eye size={16} />
                                                    {t('view')}
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {showAuditHistory && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
                    <div className="card" style={{ width: '900px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0 }}>
                        <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <History size={22} color="var(--accent)" />
                                <h2 style={{ margin: 0 }}>{t('itemAuditHistory')}</h2>
                            </div>
                            <button onClick={() => setShowAuditHistory(false)} className="btn btn-ghost"><X size={24} /></button>
                        </div>
                        <div style={{ padding: '0.9rem 1.25rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--surface)' }}>
                            <div style={{ position: 'relative', width: '300px' }}>
                                <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                                <input
                                    className="input"
                                    style={{ paddingLeft: '2.5rem', height: '36px', fontSize: '0.85rem' }}
                                    placeholder={t('searchPlaceholder')}
                                    value={auditSearch}
                                    onChange={(e) => setAuditSearch(e.target.value)}
                                />
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                <button onClick={handleAuditExportCSV} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}><Download size={18} /> CSV</button>
                                <button onClick={handleAuditExportPDF} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}><FileText size={18} /> PDF</button>
                            </div>
                        </div>
                        <div style={{ flex: 1, overflowY: 'auto' }}>
                            <table>
                                <thead style={{ position: 'sticky', top: 0, zIndex: 10 }}>
                                    <tr>
                                        <th>{t('timestamp')}</th>
                                        <th>{t('action')}</th>
                                        <th>{t('description')}</th>
                                        <th>{t('performedBy')}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {auditLoading ? (
                                        <tr><td colSpan={4} style={{ textAlign: 'center' }}>{t('loading')}...</td></tr>
                                    ) : filteredAuditLogs.length === 0 ? (
                                        <tr><td colSpan={4} style={{ textAlign: 'center' }}>{t('noDataFound')}</td></tr>
                                    ) : filteredAuditLogs.map((log, idx) => (
                                        <tr key={idx}>
                                            <td style={{ whiteSpace: 'nowrap' }}>{new Date(log.timestamp).toLocaleString()}</td>
                                            <td><span style={{ padding: '0.2rem 0.5rem', borderRadius: '0.25rem', fontSize: '0.75rem', fontWeight: 700, backgroundColor: 'var(--input-bg)' }}>{log.action}</span></td>
                                            <td>{log.description}</td>
                                            <td style={{ fontWeight: 600 }}>{log.users?.name || log.users?.username || 'System'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
            {showReceivedPurchases && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
                    <div className="card" style={{ width: '900px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0 }}>
                        <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <PackageCheck size={22} color="#0f766e" />
                                <h2 style={{ margin: 0 }}>{t('oldReceivedItems')}</h2>
                            </div>
                            <button onClick={() => { setShowReceivedPurchases(false); setReceivedSearch(''); }} className="btn btn-ghost"><X size={24} /></button>
                        </div>
                        <div style={{ padding: '0.9rem 1.25rem', borderBottom: '1px solid var(--border)', backgroundColor: 'var(--surface)' }}>
                            <div style={{ position: 'relative', width: '300px' }}>
                                <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                                <input
                                    className="input"
                                    style={{ paddingLeft: '2.5rem', height: '36px', fontSize: '0.85rem' }}
                                    placeholder={t('searchPlaceholder')}
                                    value={receivedSearch}
                                    onChange={(e) => setReceivedSearch(e.target.value)}
                                />
                            </div>
                        </div>
                        <div style={{ flex: 1, overflowY: 'auto' }}>
                            <table>
                                <thead style={{ position: 'sticky', top: 0, zIndex: 10 }}>
                                    <tr>
                                        <th>{t('timestamp')}</th>
                                        <th>{t('poNumber')}</th>
                                        <th>{t('itemCode')}</th>
                                        <th>{t('itemName')}</th>
                                        <th>Type</th>
                                        <th>Supplier</th>
                                        <th>{t('expiryDate')}</th>
                                        <th>Label</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {receivedPurchasesLoading ? (
                                        <tr><td colSpan={8} style={{ textAlign: 'center' }}>{t('loading')}...</td></tr>
                                    ) : oldReceivedRows.length === 0 ? (
                                        <tr><td colSpan={8} style={{ textAlign: 'center' }}>{t('noDataFound')}</td></tr>
                                    ) : oldReceivedRows.map((row, idx) => (
                                        <tr key={idx}>
                                            <td>{new Date(row.received_at).toLocaleDateString()}</td>
                                            <td>{row.po_number}</td>
                                            <td style={{ fontWeight: 600 }}>{row.item_code || '-'}</td>
                                            <td style={{ fontWeight: 600 }}>{row.item_name}</td>
                                            <td>{row.item_type || '-'}</td>
                                            <td>{row.supplier_name}</td>
                                            <td>
                                                {row.expiry_date ? (
                                                    <div style={{ display: 'grid', gap: '0.35rem' }}>
                                                        <span style={{ fontWeight: 700 }}>{row.expiry_date}</span>
                                                        {isDateExpired(row.expiry_date) ? (
                                                            <span style={{ display: 'inline-flex', alignItems: 'center', width: 'fit-content', padding: '0.2rem 0.55rem', borderRadius: '9999px', backgroundColor: '#fee2e2', color: '#b91c1c', fontWeight: 800, fontSize: '0.72rem' }}>
                                                                {t('expired')}
                                                            </span>
                                                        ) : (
                                                            <span style={{ display: 'inline-flex', alignItems: 'center', width: 'fit-content', padding: '0.2rem 0.55rem', borderRadius: '9999px', backgroundColor: '#dcfce7', color: '#166534', fontWeight: 800, fontSize: '0.72rem' }}>
                                                                Active
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : (
                                                    '-'
                                                )}
                                            </td>
                                            <td>
                                                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                                    <button
                                                        type="button"
                                                        className="btn btn-ghost"
                                                        style={{ border: '1px solid #d1d5db', backgroundColor: '#f3f4f6', color: '#111827', padding: '0.35rem 0.55rem' }}
                                                        onClick={() => openBarcodeModal(row)}
                                                    >
                                                        <Eye size={16} />
                                                        {t('view')}
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {selectedBarcodeEntry && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '1rem' }}>
                    <div className="card" style={{ width: '920px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0 }}>
                        <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                                <h2 style={{ margin: 0 }}>{t('itemManagement')} QR</h2>
                                <p style={{ margin: '0.25rem 0 0', color: 'var(--text-muted)' }}>{selectedBarcodeEntry.po_number || '-'} | {selectedBarcodeEntry.item_code || '-'}</p>
                            </div>
                            <button onClick={closeBarcodeModal} className="btn btn-ghost"><X size={24} /></button>
                        </div>
                        <div style={{ padding: '1.25rem', overflowY: 'auto' }}>
                            <BarcodeLabelCard entry={selectedBarcodeEntry} onPrint={handlePrintBarcode} />
                        </div>
                    </div>
                </div>
            )}

            <div className="barcode-print-sheet" aria-hidden="true">
                {selectedBarcodeEntry && <BarcodeLabelCard entry={selectedBarcodeEntry} showActions={false} printMode />}
            </div>

            {showMonthlyUsage && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
                    <div className="card" style={{ width: '1000px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0 }}>
                        <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <BarChart3 size={22} color="var(--accent)" />
                                <h2 style={{ margin: 0 }}>{t('monthlyUsage')}</h2>
                            </div>
                            <button onClick={() => setShowMonthlyUsage(false)} className="btn btn-ghost"><X size={24} /></button>
                        </div>
                        <div style={{ padding: '1rem', borderBottom: '1px solid var(--border)', display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '1rem', alignItems: 'end' }}>
                            <div>
                                <label style={{ fontSize: '0.75rem', fontWeight: 600, display: 'block', marginBottom: '0.4rem' }}>{t('startMonth')}</label>
                                <input type="month" className="input" value={usageFilter.startMonth} max={currentMonth} onChange={(e) => {
                                    const val = e.target.value;
                                    setUsageFilter({ ...usageFilter, startMonth: val });
                                    loadMonthlyUsage(val, usageFilter.endMonth);
                                }} />
                            </div>
                            <div>
                                <label style={{ fontSize: '0.75rem', fontWeight: 600, display: 'block', marginBottom: '0.4rem' }}>{t('endMonth')}</label>
                                <input type="month" className="input" value={usageFilter.endMonth} max={currentMonth} onChange={(e) => {
                                    const val = e.target.value;
                                    setUsageFilter({ ...usageFilter, endMonth: val });
                                    loadMonthlyUsage(usageFilter.startMonth, val);
                                }} />
                            </div>
                            <div style={{ padding: '0.75rem 1.5rem', backgroundColor: 'var(--input-bg)', borderRadius: '0.5rem' }}>
                                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t('totalQuantity')}</div>
                                <div style={{ fontSize: '1.1rem', fontWeight: 700 }}>{usageTotalQuantity}</div>
                            </div>
                        </div>
                        <div style={{ flex: 1, overflowY: 'auto' }}>
                            <table>
                                <thead style={{ position: 'sticky', top: 0, zIndex: 10 }}>
                                    <tr>
                                        <th>{t('itemName')}</th>
                                        <th>{t('itemCode')}</th>
                                        <th style={{ textAlign: 'right' }}>{t('totalUsage')}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {usageLoading ? (
                                        <tr><td colSpan={3} style={{ textAlign: 'center' }}>{t('loading')}...</td></tr>
                                    ) : usageRows.length === 0 ? (
                                        <tr><td colSpan={3} style={{ textAlign: 'center' }}>{t('noDataFound')}</td></tr>
                                    ) : usageRows.map((row, idx) => (
                                        <tr key={idx}>
                                            <td style={{ fontWeight: 600 }}>{row.item_name}</td>
                                            <td>{row.item_id}</td>
                                            <td style={{ textAlign: 'right', fontWeight: 700 }}>{row.total_quantity}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {showDeleteModal && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '1rem' }}>
                    <div className="card" style={{ width: '520px', maxWidth: '100%', padding: 0 }}>
                        <div style={{ padding: '1.1rem 1.25rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                                <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Delete Item</h2>
                                <p style={{ margin: '0.25rem 0 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                                    {deleteTargetItem?.item_name || '-'} ({deleteTargetItem?.item_id || '-'})
                                </p>
                            </div>
                            <button onClick={closeDeleteModal} className="btn btn-ghost"><X size={20} /></button>
                        </div>
                        <div style={{ padding: '1.25rem', display: 'grid', gap: '1rem' }}>
                            <div>
                                <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('reason')}</label>
                                <textarea
                                    className={`input ${deleteErrors.reason ? 'input-error' : ''}`}
                                    value={deleteReason}
                                    onChange={(e) => {
                                        setDeleteReason(e.target.value);
                                        if (deleteErrors.reason) setDeleteErrors({});
                                    }}
                                    rows={4}
                                    placeholder={t('enterReason')}
                                />
                                {deleteErrors.reason && <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.25rem' }}>{deleteErrors.reason}</p>}
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                                <button type="button" className="btn btn-ghost" onClick={closeDeleteModal}>{t('cancel')}</button>
                                <button type="button" className="btn btn-primary" onClick={confirmDelete} style={{ backgroundColor: 'var(--danger)' }}>
                                    {t('delete')}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ItemManagement;
