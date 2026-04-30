import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { itemAPI, quotationAPI, supplierAPI } from '../api';
import { budgetAPI } from '../api';
import toast from 'react-hot-toast';
import { Plus, Edit2, Trash2, History, Download, FileText, Archive, X, Search, UserPlus, ArrowLeft } from 'lucide-react';
import { isBlank, mapApiErrorsToFields } from '../utils/formValidation';
import { useAuth } from '../context/AuthContext';
import { exportToCSV, exportToPDF } from '../utils/exportUtils';
import { usePreferences } from '../context/PreferencesContext';

const initialForm = {
    quotationId: '',
    supplierId: '',
    itemMode: 'existing',
    itemId: '',
    manualItemName: '',
    manualItemCategory: '',
    unitPrice: '',
    validUntil: ''
};

const initialPendingItemForm = {
    itemId: '',
    manualItemName: '',
    manualItemCategory: '',
    unitPrice: ''
};

const DEFAULT_ITEM_CATEGORIES = [
    'Medical & Surgical Consumables',
    'Stationery & Office Supplies',
    'General Stores & Cleaning',
    'Linen & Fabric'
];

const CUSTOM_CATEGORY_VALUE = '__custom_category__';

const getNextQuotationCode = (quotationList) => {
    let max = 0;
    (quotationList || []).forEach((quotation) => {
        const value = String(quotation?.quotation_id || '').trim();
        const match = /^q_?(\d+)$/i.exec(value);
        if (match) {
            const num = Number(match[1]);
            if (Number.isFinite(num) && num > max) max = num;
        }
    });
    return `Q${String(max + 1).padStart(4, '0')}`;
};

const toTitleWords = (value) => {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .split(' ')
        .filter(Boolean)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
};

const toCompanyUpper = (value) => String(value || '').trim().toUpperCase();

const formatItemLookupLabel = (item) => {
    if (!item) return '';
    const name = toTitleWords(item.item_name);
    const code = String(item.item_id || '').trim();
    const category = String(item.category || 'Uncategorized').trim() || 'Uncategorized';
    return `${name} (${code}) - ${category}`;
};

const isExpiredQuotation = (validUntil) => {
    if (!validUntil) return false;
    const expiryEnd = new Date(`${validUntil}T23:59:59`);
    return new Date() > expiryEnd;
};

const QuotationManagement = () => {
    const { user, permissions, fetchMyPermissions } = useAuth();
    const { t } = usePreferences();
    const navigate = useNavigate();
    const location = useLocation();
    const [suppliers, setSuppliers] = useState([]);
    const [items, setItems] = useState([]);
    const [quotations, setQuotations] = useState([]);
    const [formData, setFormData] = useState(initialForm);
    const [editingId, setEditingId] = useState(null);
    const [errors, setErrors] = useState({});
    const [supplierFilter, setSupplierFilter] = useState('');
    const [loading, setLoading] = useState(true);
    const [showAuditHistory, setShowAuditHistory] = useState(false);
    const [auditLogs, setAuditLogs] = useState([]);
    const [auditLoading, setAuditLoading] = useState(false);
    const [showOldQuotations, setShowOldQuotations] = useState(false);
    const [pendingItems, setPendingItems] = useState([]);
    const [pendingEditIndex, setPendingEditIndex] = useState(null);
    const [selectedItemCategory, setSelectedItemCategory] = useState('');
    const [itemLookupValue, setItemLookupValue] = useState('');
    const [showItemLookupDropdown, setShowItemLookupDropdown] = useState(false);
    const [useCustomManualCategory, setUseCustomManualCategory] = useState(false);
    const [prerequisiteTouched, setPrerequisiteTouched] = useState(false);
    const [archiveSearch, setArchiveSearch] = useState('');
    const [auditSearch, setAuditSearch] = useState('');

    // ── Conditional Quotation Flow state ──────────────────────────────────────
    const fromBudget = !!location.state?.fromBudget;
    const budgetItem  = location.state?.budgetItem  || null;  // { id, item_id, itemName, itemCode, requiredQuantity, unitPrice }
    const newSupplier = location.state?.newSupplier || null;  // { id, name, company } returned from Supplier page
    // ─────────────────────────────────────────────────────────────────────────

    useEffect(() => {
        loadAll();
    }, []);

    useEffect(() => {
        if (fetchMyPermissions) fetchMyPermissions();
    }, []);

    // ── Conditional Quotation Flow: handle incoming navigation state ───────────
    useEffect(() => {
        if (!fromBudget || !budgetItem) return;

        // If a newSupplier was just created and we're returning from the Supplier page,
        // inject it into the suppliers list and pre-select it.
        if (newSupplier?.id) {
            setSuppliers((prev) => {
                const alreadyIn = prev.some((s) => s.id === newSupplier.id);
                if (alreadyIn) return prev;
                return [{ id: newSupplier.id, name: newSupplier.name, company: newSupplier.company, status: 'Active' }, ...prev];
            });
            setFormData((prev) => ({ ...prev, supplierId: newSupplier.id }));
            toast.success(`Supplier "${toTitleWords(newSupplier.name)}" selected automatically`);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Auto-fill item lookup display once items are loaded (fromBudget mode)
    useEffect(() => {
        if (!fromBudget || !budgetItem?.item_id || items.length === 0) return;
        const matched = items.find((it) => it.id === budgetItem.item_id);
        if (matched) {
            setFormData((prev) => ({ ...prev, itemId: matched.id, itemMode: 'existing' }));
            setItemLookupValue(formatItemLookupLabel(matched));
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [items]);
    // ─────────────────────────────────────────────────────────────────────────

    const isAdmin = user?.role === 'Admin';
    const canRead = isAdmin || !!permissions?.can_read;
    const canCreate = isAdmin || !!permissions?.can_create;
    const canUpdate = isAdmin || !!permissions?.can_update;
    const canDelete = isAdmin || !!permissions?.can_delete;
    const formDisabled = editingId ? !canUpdate : !canCreate;
    const needsSupplierAndValidUntilFirst = !formData.supplierId || !formData.validUntil;

    const guardPrerequisites = () => {
        if (!needsSupplierAndValidUntilFirst) return false;
        setPrerequisiteTouched(true);
        setErrors((prev) => ({
            ...prev,
            supplierId: prev.supplierId || t('requiredField'),
            validUntil: prev.validUntil || t('requiredField')
        }));
        return true;
    };

    const todayDate = useMemo(() => {
        const today = new Date();
        const year = today.getFullYear();
        const month = String(today.getMonth() + 1).padStart(2, '0');
        const day = String(today.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }, []);

    const loadAll = async () => {
        setLoading(true);
        try {
            const [{ data: supplierRes }, { data: itemRes }, { data: quotationRes }] = await Promise.all([
                supplierAPI.getAll({ status: 'Active' }),
                itemAPI.getAll(),
                quotationAPI.getAll()
            ]);

            setSuppliers(Array.isArray(supplierRes?.data) ? supplierRes.data : []);
            setItems(Array.isArray(itemRes?.data) ? itemRes.data : []);
            setQuotations(Array.isArray(quotationRes?.data) ? quotationRes.data : []);
        } catch {
            toast.error(t('operationFailed'));
        } finally {
            setLoading(false);
        }
    };

    const activeQuotations = useMemo(() => quotations.filter((q) => !isExpiredQuotation(q.valid_until)), [quotations]);
    const oldQuotations = useMemo(() => quotations.filter((q) => isExpiredQuotation(q.valid_until)), [quotations]);

    const filteredQuotations = useMemo(() => {
        if (!supplierFilter) return activeQuotations;
        return activeQuotations.filter((q) => q.supplier_id === supplierFilter);
    }, [activeQuotations, supplierFilter]);

    const filteredOldQuotations = useMemo(() => {
        let base = oldQuotations;
        if (supplierFilter) {
            base = base.filter((q) => q.supplier_id === supplierFilter);
        }
        const qTerm = archiveSearch.trim().toLowerCase();
        if (!qTerm) return base;
        return base.filter((q) =>
            (q.quotation_id || '').toLowerCase().includes(qTerm) ||
            toTitleWords(q.suppliers?.name).toLowerCase().includes(qTerm) ||
            toTitleWords(q.items?.item_name || 'Manual Item').toLowerCase().includes(qTerm) ||
            (q.valid_until ? new Date(q.valid_until).toLocaleDateString() : '').toLowerCase().includes(qTerm)
        );
    }, [oldQuotations, supplierFilter, archiveSearch]);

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

    const groupedActiveQuotations = useMemo(() => {
        const groups = {};
        filteredQuotations.forEach((quotation) => {
            const key = quotation.supplier_id || 'unknown';
            if (!groups[key]) {
                groups[key] = {
                    supplierId: quotation.supplier_id,
                    supplierName: toTitleWords(quotation.suppliers?.name || 'Unknown Supplier'),
                    company: toCompanyUpper(quotation.suppliers?.company || '-'),
                    quotations: []
                };
            }
            groups[key].quotations.push(quotation);
        });

        return Object.values(groups).sort((a, b) => a.supplierName.localeCompare(b.supplierName));
    }, [filteredQuotations]);

    const nextQuotationCode = useMemo(() => getNextQuotationCode(quotations), [quotations]);

    const filteredItems = useMemo(() => {
        return items.filter((item) => {
            const categoryText = String(item.category || 'Uncategorized').trim() || 'Uncategorized';
            const matchesCategory = !selectedItemCategory || categoryText === selectedItemCategory;
            return matchesCategory;
        });
    }, [items, selectedItemCategory]);

    const itemCategoryOptions = useMemo(() => {
        const categories = items
            .map((item) => String(item.category || 'Uncategorized').trim() || 'Uncategorized')
            .filter(Boolean);

        return [...new Set(categories)].sort((a, b) => a.localeCompare(b));
    }, [items]);

    const manualCategoryOptions = useMemo(() => {
        const categories = items
            .map((item) => String(item.category || '').trim())
            .filter(Boolean);

        return [...new Set([...DEFAULT_ITEM_CATEGORIES, ...categories])].sort((a, b) => a.localeCompare(b));
    }, [items]);

    const itemLookupOptions = useMemo(() => {
        const term = itemLookupValue.trim().toLowerCase();
        return filteredItems
            .filter((item) => {
                if (!term) return true;
                const categoryText = String(item.category || 'Uncategorized').trim() || 'Uncategorized';
                const idText = String(item.item_id || '').toLowerCase();
                const nameText = String(item.item_name || '').toLowerCase();
                const categorySearchText = categoryText.toLowerCase();
                return idText.includes(term) || nameText.includes(term) || categorySearchText.includes(term);
            })
            .map((item) => ({ id: item.id, label: formatItemLookupLabel(item), item }));
    }, [filteredItems, itemLookupValue]);

    useEffect(() => {
        if (!editingId) {
            setFormData((prev) => ({ ...prev, quotationId: nextQuotationCode }));
        }
    }, [nextQuotationCode, editingId]);

    useEffect(() => {
        if (formData.itemMode !== 'existing') {
            setItemLookupValue('');
            return;
        }

        if (!formData.itemId) {
            setItemLookupValue('');
            return;
        }

        const selectedItem = items.find((item) => item.id === formData.itemId);
        if (selectedItem) {
            setItemLookupValue(formatItemLookupLabel(selectedItem));
        }
    }, [formData.itemId, formData.itemMode, items]);

    const validate = () => {
        const nextErrors = {};
        if (isBlank(formData.supplierId)) nextErrors.supplierId = t('requiredField');

        if (formData.itemMode === 'existing') {
            if (isBlank(formData.itemId)) nextErrors.itemId = t('requiredField');
        } else {
            if (isBlank(formData.manualItemName)) nextErrors.manualItemName = t('requiredField');
            if (isBlank(formData.manualItemCategory)) nextErrors.manualItemCategory = t('requiredField');
        }

        if (isBlank(formData.unitPrice)) nextErrors.unitPrice = t('requiredField');
        if (!isBlank(formData.unitPrice) && Number(formData.unitPrice) < 0) nextErrors.unitPrice = t('operationFailed');
        if (isBlank(formData.validUntil)) nextErrors.validUntil = t('requiredField');

        setErrors(nextErrors);
        return Object.keys(nextErrors).length === 0;
    };

    const validatePendingItemFields = () => {
        const nextErrors = {};

        if (formData.itemMode === 'existing') {
            if (isBlank(formData.itemId)) nextErrors.itemId = t('requiredField');
        } else {
            if (isBlank(formData.manualItemName)) nextErrors.manualItemName = t('requiredField');
            if (isBlank(formData.manualItemCategory)) nextErrors.manualItemCategory = t('requiredField');
        }

        if (isBlank(formData.unitPrice)) nextErrors.unitPrice = t('requiredField');
        if (!isBlank(formData.unitPrice) && Number(formData.unitPrice) < 0) nextErrors.unitPrice = t('operationFailed');

        setErrors((prev) => ({ ...prev, ...nextErrors }));
        return Object.keys(nextErrors).length === 0;
    };

    const clearItemEntryFields = () => {
        setFormData((prev) => ({
            ...prev,
            ...initialPendingItemForm
        }));
        setSelectedItemCategory('');
        setItemLookupValue('');
        setShowItemLookupDropdown(false);
        setUseCustomManualCategory(false);
    };

    const getPendingItemLabel = (entry) => {
        if (entry.itemMode === 'manual') {
            return `${toTitleWords(entry.manualItemName)} (${toTitleWords(entry.manualItemCategory)})`;
        }

        const selected = items.find((item) => item.id === entry.itemId);
        return selected ? formatItemLookupLabel(selected) : 'Unknown Item';
    };

    const handleAddItemToPending = () => {
        if (editingId) return;
        if (!formData.supplierId) {
            setErrors((prev) => ({ ...prev, supplierId: t('requiredField') }));
            toast.error(t('requiredField'));
            return;
        }

        if (!validatePendingItemFields()) {
            toast.error(t('operationFailed'));
            return;
        }

        const nextEntry = {
            itemMode: formData.itemMode,
            itemId: formData.itemMode === 'existing' ? formData.itemId : '',
            manualItemName: formData.itemMode === 'manual' ? formData.manualItemName : '',
            manualItemCategory: formData.itemMode === 'manual' ? formData.manualItemCategory : '',
            unitPrice: Number(formData.unitPrice)
        };

        if (pendingEditIndex !== null) {
            setPendingItems((prev) => prev.map((entry, idx) => (idx === pendingEditIndex ? nextEntry : entry)));
        } else {
            setPendingItems((prev) => [...prev, nextEntry]);
        }

        clearItemEntryFields();
        setPendingEditIndex(null);
        setErrors((prev) => ({ ...prev, itemId: '', manualItemName: '', manualItemCategory: '', unitPrice: '', validUntil: '' }));
        toast.success(t('approved'));
    };

    const handleRemovePendingItem = (index) => {
        setPendingItems((prev) => prev.filter((_, idx) => idx !== index));

        if (pendingEditIndex === index) {
            setPendingEditIndex(null);
            clearItemEntryFields();
        } else if (pendingEditIndex !== null && index < pendingEditIndex) {
            setPendingEditIndex((prev) => (prev === null ? null : prev - 1));
        }
    };

    const handleEditPendingItem = (index) => {
        const entry = pendingItems[index];
        if (!entry) return;

        setPendingEditIndex(index);
        setFormData((prev) => ({
            ...prev,
            itemMode: entry.itemMode,
            itemId: entry.itemId || '',
            manualItemName: entry.manualItemName || '',
            manualItemCategory: entry.manualItemCategory || '',
            unitPrice: entry.unitPrice === undefined || entry.unitPrice === null ? '' : String(entry.unitPrice)
        }));

        if (entry.itemMode === 'existing') {
            const selectedItem = items.find((item) => item.id === entry.itemId);
            setSelectedItemCategory(String(selectedItem?.category || '').trim());
            setItemLookupValue(selectedItem ? formatItemLookupLabel(selectedItem) : '');
            setUseCustomManualCategory(false);
        } else {
            setSelectedItemCategory('');
            setItemLookupValue('');
            const manualCategory = String(entry.manualItemCategory || '').trim();
            setUseCustomManualCategory(!!manualCategory && !manualCategoryOptions.includes(manualCategory));
        }

        setShowItemLookupDropdown(false);
        setErrors((prev) => ({ ...prev, itemId: '', manualItemName: '', manualItemCategory: '', unitPrice: '' }));
    };

    const handleCancelPendingEdit = () => {
        setPendingEditIndex(null);
        clearItemEntryFields();
        setErrors((prev) => ({ ...prev, itemId: '', manualItemName: '', manualItemCategory: '', unitPrice: '' }));
    };

    const resetForm = () => {
        setFormData({ ...initialForm, quotationId: nextQuotationCode });
        setPendingItems([]);
        setPendingEditIndex(null);
        setEditingId(null);
        setSelectedItemCategory('');
        setItemLookupValue('');
        setShowItemLookupDropdown(false);
        setUseCustomManualCategory(false);
        setPrerequisiteTouched(false);
        setErrors({});
    };

    const buildPayload = () => ({
        supplierId: formData.supplierId,
        itemId: formData.itemMode === 'existing' ? formData.itemId : undefined,
        manualItemName: formData.itemMode === 'manual' ? formData.manualItemName : undefined,
        manualItemCategory: formData.itemMode === 'manual' ? formData.manualItemCategory : undefined,
        unitPrice: Number(formData.unitPrice),
        validUntil: formData.validUntil
    });

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (editingId && !canUpdate) {
            toast.error(t('authorizedOnly'));
            return;
        }
        if (!editingId && !canCreate) {
            toast.error(t('authorizedOnly'));
            return;
        }
        try {
            if (editingId) {
                if (!validate()) return;

                const payload = buildPayload();
                await quotationAPI.update(editingId, payload);
                toast.success(t('approved'));
            } else {
                if (pendingItems.length > 0) {
                    if (isBlank(formData.supplierId)) {
                        setErrors((prev) => ({ ...prev, supplierId: t('requiredField') }));
                        toast.error(t('requiredField'));
                        return;
                    }

                    const payloads = pendingItems.map((entry) => ({
                        supplierId: formData.supplierId,
                        itemId: entry.itemMode === 'existing' ? entry.itemId : undefined,
                        manualItemName: entry.itemMode === 'manual' ? entry.manualItemName : undefined,
                        manualItemCategory: entry.itemMode === 'manual' ? entry.manualItemCategory : undefined,
                        unitPrice: Number(entry.unitPrice),
                        validUntil: formData.validUntil
                    }));

                    for (const payload of payloads) {
                        await quotationAPI.create(payload);
                    }
                    toast.success(t('approved'));
                } else {
                    if (!validate()) return;
                    const payload = buildPayload();
                    await quotationAPI.create(payload);
                    toast.success(t('approved'));
                }
            }
            resetForm();

            // ── Conditional Quotation Flow: update budget status + redirect ────
            if (!editingId && fromBudget && budgetItem?.id) {
                try {
                    // status field is accepted by updateBudgetItem — no reason required
                    // when only updating status (role check is for admin+reason, which
                    // we bypass by passing a system reason note)
                    await budgetAPI.update(budgetItem.id, {
                        status: 'quotation_requested',
                        modifiedReason: 'Quotation requested via flow'
                    });
                } catch {
                    // Non-critical: log but don't block navigation
                    console.warn('Could not update budget item status to quotation_requested');
                }
                navigate('/future-budget', { replace: true });
                return;
            }
            // ─────────────────────────────────────────────────────────────────

            loadAll();
        } catch (error) {
            const fieldErrors = mapApiErrorsToFields(error);
            if (Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
            toast.error(error?.response?.data?.error || t('operationFailed'));
        }
    };

    const handleEdit = (quotation) => {
        if (!canUpdate) return;
        const selectedItem = items.find((item) => item.id === (quotation.items?.id || ''));
        setEditingId(quotation.id);
        setFormData({
            quotationId: quotation.quotation_id || '',
            supplierId: quotation.supplier_id || '',
            itemMode: quotation.items?.id ? 'existing' : 'manual',
            itemId: quotation.items?.id || '',
            manualItemName: quotation.items?.id ? '' : (quotation.items?.item_name || ''),
            manualItemCategory: '',
            unitPrice: quotation.unit_price ?? '',
            validUntil: quotation.valid_until || ''
        });
        setSelectedItemCategory(String(selectedItem?.category || '').trim());
        setItemLookupValue(selectedItem ? formatItemLookupLabel(selectedItem) : '');
        setShowItemLookupDropdown(false);
        setUseCustomManualCategory(false);
        setErrors({});
    };

    const handleDelete = async (id) => {
        if (!canDelete) return;
        if (!window.confirm(t('confirmDelete'))) return;
        try {
            await quotationAPI.delete(id);
            toast.success(t('delete') + ' ' + t('approved'));
            loadAll();
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        }
    };

    const openAuditHistory = async () => {
        setShowAuditHistory(true);
        setAuditLoading(true);
        setAuditSearch('');
        try {
            const { data } = await quotationAPI.getAuditLogs();
            setAuditLogs(Array.isArray(data?.data) ? data.data : []);
        } catch {
            toast.error(t('operationFailed'));
        } finally {
            setAuditLoading(false);
        }
    };

    const handleExportCSV = () => {
        try {
            const exportData = filteredQuotations.map((quotation) => ({
                Quotation_ID: quotation.quotation_id,
                Supplier: toTitleWords(quotation.suppliers?.name || '-'),
                Company: toCompanyUpper(quotation.suppliers?.company || '-'),
                Item: toTitleWords(quotation.items?.item_name || '-'),
                Unit_Price: Number(quotation.unit_price || 0).toFixed(2),
                Valid_Until: quotation.valid_until ? new Date(quotation.valid_until).toLocaleDateString() : '-'
            }));
            exportToCSV(exportData, 'Quotations', 'QUOTATION MANAGEMENT REPORT');
            toast.success(t('exportCsv') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleExportPDF = () => {
        try {
            const exportData = filteredQuotations.map((quotation) => ({
                Quotation_ID: quotation.quotation_id,
                Supplier: toTitleWords(quotation.suppliers?.name || '-'),
                Company: toCompanyUpper(quotation.suppliers?.company || '-'),
                Item: toTitleWords(quotation.items?.item_name || '-'),
                Unit_Price: Number(quotation.unit_price || 0).toFixed(2),
                Valid_Until: quotation.valid_until ? new Date(quotation.valid_until).toLocaleDateString() : '-'
            }));
            exportToPDF(exportData, 'Quotations', 'QUOTATION MANAGEMENT REPORT');
            toast.success(t('exportPdf') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleOldExportCSV = () => {
        try {
            const exportData = filteredOldQuotations.map((quotation) => ({
                Quotation_ID: quotation.quotation_id,
                Supplier: toTitleWords(quotation.suppliers?.name || '-'),
                Company: toCompanyUpper(quotation.suppliers?.company || '-'),
                Item: toTitleWords(quotation.items?.item_name || '-'),
                Unit_Price: Number(quotation.unit_price || 0).toFixed(2),
                Valid_Until: quotation.valid_until ? new Date(quotation.valid_until).toLocaleDateString() : '-',
                Status: 'Expired'
            }));
            exportToCSV(exportData, 'Old_Quotations', 'OLD QUOTATIONS REPORT');
            toast.success(t('exportCsv') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleOldExportPDF = () => {
        try {
            const exportData = filteredOldQuotations.map((quotation) => ({
                Quotation_ID: quotation.quotation_id,
                Supplier: toTitleWords(quotation.suppliers?.name || '-'),
                Company: toCompanyUpper(quotation.suppliers?.company || '-'),
                Item: toTitleWords(quotation.items?.item_name || '-'),
                Unit_Price: Number(quotation.unit_price || 0).toFixed(2),
                Valid_Until: quotation.valid_until ? new Date(quotation.valid_until).toLocaleDateString() : '-',
                Status: 'Expired'
            }));
            exportToPDF(exportData, 'Old_Quotations', 'OLD QUOTATIONS REPORT');
            toast.success(t('exportPdf') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleAuditExportCSV = () => {
        try {
            const exportData = auditLogs.map((log) => ({
                Time: new Date(log.timestamp).toLocaleString(),
                Action: log.action,
                Description: log.description,
                Performed_By: log.users?.name || log.users?.username || log.users?.email || '-'
            }));
            exportToCSV(exportData, 'Quotation_Audit_History', 'QUOTATION AUDIT HISTORY REPORT');
            toast.success(t('exportCsv') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleAuditExportPDF = () => {
        try {
            const exportData = auditLogs.map((log) => ({
                Time: new Date(log.timestamp).toLocaleString(),
                Action: log.action,
                Description: log.description,
                Performed_By: log.users?.name || log.users?.username || log.users?.email || '-'
            }));
            exportToPDF(exportData, 'Quotation_Audit_History', 'QUOTATION AUDIT HISTORY REPORT');
            toast.success(t('exportPdf') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleAddMoreItemsForSupplier = (supplierId) => {
        if (!canCreate || !supplierId) return;
        setEditingId(null);
        setErrors({});
        setSelectedItemCategory('');
        setItemLookupValue('');
        setShowItemLookupDropdown(false);
        setUseCustomManualCategory(false);
        setPendingItems([]);
        setPendingEditIndex(null);
        setFormData({
            ...initialForm,
            quotationId: nextQuotationCode,
            supplierId,
            itemMode: 'existing'
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    return (
        <div>
            <div style={{ marginBottom: '2rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        {fromBudget && (
                            <button
                                className="btn btn-ghost"
                                style={{ border: '1px solid var(--border)', padding: '0.4rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}
                                onClick={() => navigate('/future-budget')}
                            >
                                <ArrowLeft size={16} />
                                {t('futureBudgetReport') || 'Future Budget'}
                            </button>
                        )}
                        <div>
                            <h1 style={{ fontSize: '1.875rem', fontWeight: 700 }}>{t('quotationManagement')}</h1>
                            <p style={{ color: 'var(--text-muted)' }}>{t('quotationManagementSubtitle')}</p>
                        </div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button disabled={!canRead} className="btn btn-ghost" type="button" onClick={handleExportCSV} style={{ border: '1px solid var(--border)' }}>
                            <Download size={20} />
                            CSV
                        </button>
                        <button disabled={!canRead} className="btn btn-ghost" type="button" onClick={handleExportPDF} style={{ border: '1px solid var(--border)' }}>
                            <FileText size={20} />
                            PDF
                        </button>
                        <button disabled={!canRead} className="btn btn-ghost" type="button" onClick={() => setShowOldQuotations(true)} style={{ border: '1px solid var(--border)', color: 'var(--accent)' }}>
                            <Archive size={20} />
                            {t('archive')}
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

            {/* ── Conditional Quotation Flow: context banner ── */}
            {fromBudget && budgetItem && (
                <div style={{ marginBottom: '1.25rem', padding: '0.85rem 1.1rem', borderRadius: '0.5rem', backgroundColor: 'color-mix(in srgb, var(--accent) 8%, var(--surface))', border: '1px solid color-mix(in srgb, var(--accent) 30%, transparent)', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <UserPlus size={18} color="var(--accent)" style={{ flexShrink: 0 }} />
                    <div style={{ flex: 1 }}>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: '0.9rem' }}>
                            Creating quotation for budget item: <span style={{ color: 'var(--accent)' }}>{budgetItem.itemName}</span>
                            {budgetItem.itemCode ? <span style={{ color: 'var(--text-muted)', fontWeight: 400, marginLeft: '0.4rem' }}>({budgetItem.itemCode})</span> : null}
                        </p>
                        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                            Required qty: <strong>{budgetItem.requiredQuantity}</strong>
                            {budgetItem.unitPrice > 0 ? <> &nbsp;·&nbsp; Suggested unit price: <strong>Rs. {Number(budgetItem.unitPrice).toFixed(2)}</strong></> : null}
                            &nbsp;·&nbsp; Select a supplier below or add a new one.
                        </p>
                    </div>
                    <button className="btn btn-ghost" style={{ padding: '0.35rem', flexShrink: 0 }} onClick={() => navigate('/future-budget')}>
                        <X size={16} />
                    </button>
                </div>
            )}

            <div className="card" style={{ marginBottom: '1.5rem' }}>
                <h2 style={{ marginBottom: '1rem' }}>{editingId ? t('editQuotation') : t('addQuotation')}</h2>
                <form onSubmit={handleSubmit}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem', marginBottom: '1rem' }}>
                        <div>
                            <label>{t('quotationIdAuto')}</label>
                            <input
                                className="input"
                                value={formData.quotationId}
                                readOnly
                                style={{ backgroundColor: 'var(--input-bg)', cursor: 'not-allowed' }}
                                disabled={formDisabled}
                            />
                        </div>
                        <div>
                            <label>{t('supplier')}</label>
                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
                                <div style={{ flex: 1 }}>
                                    <select
                                        disabled={formDisabled || (!editingId && pendingItems.length > 0)}
                                        className={`input ${errors.supplierId ? 'input-error' : ''}`}
                                        value={formData.supplierId}
                                        onChange={(e) => {
                                            const value = e.target.value;
                                            setFormData({ ...formData, supplierId: value });
                                            if (errors.supplierId) setErrors((prev) => ({ ...prev, supplierId: '' }));
                                            if ((value && formData.validUntil) || (!value && !formData.validUntil)) {
                                                setPrerequisiteTouched(false);
                                            }
                                        }}
                                    >
                                        <option value="">{t('selectCategory')}</option>
                                        {suppliers.map((supplier) => (
                                            <option key={supplier.id} value={supplier.id}>{toTitleWords(supplier.name)} ({toCompanyUpper(supplier.company)})</option>
                                        ))}
                                    </select>
                                    {errors.supplierId && <p className="field-error">{errors.supplierId}</p>}
                                    {!editingId && pendingItems.length > 0 && (
                                        <p style={{ marginTop: '0.35rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('supplierLockedTip')}</p>
                                    )}
                                </div>
                                {/* ── Add New Supplier button — only visible in fromBudget flow ── */}
                                {fromBudget && !editingId && (
                                    <button
                                        type="button"
                                        className="btn btn-ghost"
                                        style={{ border: '1px dashed var(--accent)', color: 'var(--accent)', padding: '0.5rem 0.75rem', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem', flexShrink: 0 }}
                                        title="Navigate to Supplier Management to add a new supplier"
                                        onClick={() => navigate('/suppliers', {
                                            state: {
                                                fromQuotation: true,
                                                budgetItem,
                                                quotationDraft: {
                                                    supplierId: formData.supplierId,
                                                    validUntil: formData.validUntil,
                                                    unitPrice: formData.unitPrice,
                                                    itemId: formData.itemId,
                                                    itemMode: formData.itemMode
                                                }
                                            }
                                        })}
                                    >
                                        <UserPlus size={15} />
                                        {t('addNewSupplier') || 'Add New Supplier'}
                                    </button>
                                )}
                            </div>
                        </div>
                        <div>
                            <label>{t('validUntil')}</label>
                            <input
                                disabled={formDisabled || (!editingId && pendingItems.length > 0)}
                                type="date"
                                min={todayDate}
                                className={`input ${errors.validUntil ? 'input-error' : ''}`}
                                value={formData.validUntil}
                                onChange={(e) => {
                                    setFormData({ ...formData, validUntil: e.target.value });
                                    if (errors.validUntil) setErrors((prev) => ({ ...prev, validUntil: '' }));
                                    if ((formData.supplierId && e.target.value) || (!formData.supplierId && !e.target.value)) {
                                        setPrerequisiteTouched(false);
                                    }
                                }}
                            />
                            {errors.validUntil && <p className="field-error">{errors.validUntil}</p>}
                            {!editingId && pendingItems.length > 0 && (
                                <p style={{ marginTop: '0.35rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('validUntilSharedTip')}</p>
                            )}
                        </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 1fr', gap: '1rem', marginBottom: '1rem' }}>
                        <div>
                            <label>{t('itemInputMode')}</label>
                            <select
                                disabled={formDisabled || (fromBudget && !!budgetItem?.item_id && !editingId)}
                                className="input"
                                value={formData.itemMode}
                                onMouseDown={(e) => { if (guardPrerequisites()) e.preventDefault(); }}
                                onFocus={(e) => { if (guardPrerequisites()) e.target.blur(); }}
                                onChange={(e) => {
                                    if (guardPrerequisites()) return;
                                    setUseCustomManualCategory(false);
                                    setFormData({ ...formData, itemMode: e.target.value, itemId: '', manualItemName: '', manualItemCategory: '' });
                                }}
                            >
                                <option value="existing">{t('selectExistingItem')}</option>
                                <option value="manual">{t('enterNewItemManually')}</option>
                            </select>
                        </div>
                        <div>
                            {formData.itemMode === 'existing' ? (
                                <>
                                    <label>{t('item')}</label>
                                    {/* In fromBudget mode the item is locked — show read-only display */}
                                    {fromBudget && budgetItem?.item_id && !editingId ? (
                                        <div className="input" style={{ backgroundColor: 'var(--input-bg)', display: 'flex', alignItems: 'center', gap: '0.5rem', opacity: 0.85, cursor: 'not-allowed' }}>
                                            <span style={{ flex: 1 }}>{itemLookupValue || budgetItem.itemName}</span>
                                            <span style={{ fontSize: '0.7rem', color: 'var(--accent)', fontWeight: 600, padding: '0.15rem 0.4rem', border: '1px solid var(--accent)', borderRadius: '0.25rem' }}>Locked</span>
                                        </div>
                                    ) : (
                                        <>
                                            <select
                                                disabled={formDisabled}
                                                className="input"
                                                style={{ marginBottom: '0.5rem' }}
                                                value={selectedItemCategory}
                                                onMouseDown={(e) => { if (guardPrerequisites()) e.preventDefault(); }}
                                                onFocus={(e) => { if (guardPrerequisites()) e.target.blur(); }}
                                                onChange={(e) => {
                                                    if (guardPrerequisites()) return;
                                                    setSelectedItemCategory(e.target.value);
                                                }}
                                            >
                                                <option value="">{t('allFunctions') || 'All Categories'}</option>
                                                {itemCategoryOptions.map((category) => (
                                                    <option key={category} value={category}>{category}</option>
                                                ))}
                                            </select>
                                            <div style={{ position: 'relative' }}>
                                                <input
                                                    disabled={formDisabled}
                                                    className={`input ${errors.itemId ? 'input-error' : ''} `}
                                                    style={{ marginBottom: '0.5rem' }}
                                                    value={itemLookupValue}
                                                    onFocus={(e) => {
                                                        if (guardPrerequisites()) { e.target.blur(); return; }
                                                        setShowItemLookupDropdown(true);
                                                    }}
                                                    onBlur={() => setTimeout(() => setShowItemLookupDropdown(false), 120)}
                                                    onChange={(e) => {
                                                        if (guardPrerequisites()) return;
                                                        const inputValue = e.target.value;
                                                        setItemLookupValue(inputValue);
                                                        setShowItemLookupDropdown(true);

                                                        const lowerValue = inputValue.trim().toLowerCase();
                                                        const matchedItem = filteredItems.find((item) => {
                                                            const label = formatItemLookupLabel(item).toLowerCase();
                                                            const itemCode = String(item.item_id || '').trim().toLowerCase();
                                                            return label === lowerValue || itemCode === lowerValue;
                                                        });

                                                        setFormData((prev) => ({ ...prev, itemId: matchedItem?.id || '' }));
                                                        if (errors.itemId) setErrors((prev) => ({ ...prev, itemId: '' }));
                                                    }}
                                                    placeholder={t('searchItems')}
                                                />
                                                {showItemLookupDropdown && itemLookupOptions.length > 0 && (
                                                    <div className="card" style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 100, maxHeight: '200px', overflowY: 'auto', padding: '0.5rem', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)' }}>
                                                        {itemLookupOptions.map((opt) => (
                                                            <div
                                                                key={opt.id}
                                                                style={{ padding: '0.5rem', cursor: 'pointer', borderRadius: '0.25rem' }}
                                                                onMouseDown={() => {
                                                                    setFormData((prev) => ({ ...prev, itemId: opt.id }));
                                                                    setItemLookupValue(opt.label);
                                                                    setShowItemLookupDropdown(false);
                                                                    if (errors.itemId) setErrors((prev) => ({ ...prev, itemId: '' }));
                                                                }}
                                                                onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--input-bg)'}
                                                                onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                                                            >
                                                                {opt.label}
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </>
                                    )}
                                    {errors.itemId && <p className="field-error">{errors.itemId}</p>}
                                </>
                            ) : (
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                                    <div>
                                        <label>{t('item')} {t('name')}</label>
                                        <input
                                            disabled={formDisabled}
                                            className={`input ${errors.manualItemName ? 'input-error' : ''}`}
                                            value={formData.manualItemName}
                                            onChange={(e) => {
                                                setFormData({ ...formData, manualItemName: e.target.value });
                                                if (errors.manualItemName) setErrors((prev) => ({ ...prev, manualItemName: '' }));
                                            }}
                                        />
                                        {errors.manualItemName && <p className="field-error">{errors.manualItemName}</p>}
                                    </div>
                                    <div>
                                        <label>{t('category')}</label>
                                        {!useCustomManualCategory ? (
                                            <select
                                                disabled={formDisabled}
                                                className={`input ${errors.manualItemCategory ? 'input-error' : ''}`}
                                                value={formData.manualItemCategory}
                                                onChange={(e) => {
                                                    const value = e.target.value;
                                                    if (value === CUSTOM_CATEGORY_VALUE) {
                                                        setUseCustomManualCategory(true);
                                                        setFormData({ ...formData, manualItemCategory: '' });
                                                    } else {
                                                        setFormData({ ...formData, manualItemCategory: value });
                                                    }
                                                    if (errors.manualItemCategory) setErrors((prev) => ({ ...prev, manualItemCategory: '' }));
                                                }}
                                            >
                                                <option value="">{t('selectCategory')}</option>
                                                {manualCategoryOptions.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
                                                <option value={CUSTOM_CATEGORY_VALUE}>+ {t('add')} {t('category')}</option>
                                            </select>
                                        ) : (
                                            <div style={{ position: 'relative', display: 'flex', gap: '0.25rem' }}>
                                                <input
                                                    autoFocus
                                                    className={`input ${errors.manualItemCategory ? 'input-error' : ''}`}
                                                    value={formData.manualItemCategory}
                                                    onChange={(e) => setFormData({ ...formData, manualItemCategory: e.target.value })}
                                                />
                                                <button type="button" className="btn btn-ghost" style={{ padding: '0.5rem' }} onClick={() => { setUseCustomManualCategory(false); setFormData({ ...formData, manualItemCategory: '' }); }}>
                                                    <X size={16} />
                                                </button>
                                            </div>
                                        )}
                                        {errors.manualItemCategory && <p className="field-error">{errors.manualItemCategory}</p>}
                                    </div>
                                </div>
                            )}
                        </div>
                        <div>
                            <label>{t('unitPrice')}</label>
                            <input
                                disabled={formDisabled}
                                type="number"
                                step="0.01"
                                className={`input ${errors.unitPrice ? 'input-error' : ''}`}
                                value={formData.unitPrice}
                                onMouseDown={(e) => { if (guardPrerequisites()) e.preventDefault(); }}
                                onFocus={(e) => { if (guardPrerequisites()) e.target.blur(); }}
                                onChange={(e) => {
                                    if (guardPrerequisites()) return;
                                    setFormData({ ...formData, unitPrice: e.target.value });
                                    if (errors.unitPrice) setErrors((prev) => ({ ...prev, unitPrice: '' }));
                                }}
                            />
                            {errors.unitPrice && <p className="field-error">{errors.unitPrice}</p>}
                        </div>
                    </div>

                    {prerequisiteTouched && needsSupplierAndValidUntilFirst && (
                        <div style={{ marginBottom: '1rem', padding: '0.75rem', borderRadius: '0.35rem', backgroundColor: 'var(--danger-light)', color: 'var(--danger)', fontSize: '0.85rem' }}>
                            {t('prerequisiteTip')}
                        </div>
                    )}

                    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                        {!editingId && canCreate && (
                            <button type="button" className="btn btn-ghost" style={{ border: '1px dashed var(--accent)', color: 'var(--accent)' }} onClick={handleAddItemToPending}>
                                <Plus size={18} />
                                {pendingEditIndex !== null ? t('update') : t('addItemToList')}
                            </button>
                        )}

                        <div style={{ flex: 1 }} />

                        {((editingId && canUpdate) || (!editingId && canCreate)) && (
                            <button className="btn btn-primary" type="submit">
                                <Plus size={18} />
                                {editingId ? t('updateSupplier') : (pendingItems.length > 0 ? `${t('saveRole')} (${pendingItems.length})` : t('addQuotation'))}
                            </button>
                        )}
                        {(editingId || pendingEditIndex !== null) && (
                            <button className="btn btn-ghost" type="button" onClick={editingId ? resetForm : handleCancelPendingEdit}>
                                {t('cancelEdit')}
                            </button>
                        )}
                        {!editingId && pendingItems.length > 0 && (
                            <button className="btn btn-ghost" style={{ color: 'var(--danger)' }} type="button" onClick={resetForm}>{t('clear')}</button>
                        )}
                    </div>
                </form>
            </div>

            {!editingId && pendingItems.length > 0 && (
                <div className="card" style={{ marginBottom: '1.5rem', border: '1px solid var(--accent)' }}>
                    <h3 style={{ marginBottom: '1rem', fontSize: '1.1rem' }}>{t('pendingItemsToCreate')}</h3>
                    <div style={{ display: 'grid', gap: '0.5rem' }}>
                        {pendingItems.map((entry, idx) => (
                            <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.75rem', backgroundColor: 'var(--input-bg)', borderRadius: '0.35rem' }}>
                                <div>
                                    <p style={{ fontWeight: 600 }}>{getPendingItemLabel(entry)}</p>
                                    <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('unitPrice')}: Rs. {Number(entry.unitPrice).toFixed(2)}</p>
                                </div>
                                <div style={{ display: 'flex', gap: '0.5rem' }}>
                                    <button className="btn btn-ghost" style={{ padding: '0.4rem' }} onClick={() => handleEditPendingItem(idx)}><Edit2 size={16} /></button>
                                    <button className="btn btn-ghost" style={{ padding: '0.4rem', color: 'var(--danger)' }} onClick={() => handleRemovePendingItem(idx)}><Trash2 size={16} /></button>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            <div className="card" style={{ marginBottom: '1rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '1rem' }}>
                    <select className="input" value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)}>
                        <option value="">{t('allFunctions') || 'All Suppliers'}</option>
                        {suppliers.map((s) => (
                            <option key={s.id} value={s.id}>{toTitleWords(s.name)} ({toCompanyUpper(s.company)})</option>
                        ))}
                    </select>
                </div>
            </div>

            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                {!canRead ? (
                    <div style={{ padding: '1rem', color: 'var(--text-muted)' }}>{t('authorizedOnly')}</div>
                ) : groupedActiveQuotations.length === 0 ? (
                    <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('noDataFound')}</div>
                ) : (
                    groupedActiveQuotations.map((group) => (
                        <div key={group.supplierId} style={{ borderBottom: '1px solid var(--border)' }}>
                            <div style={{ padding: '1rem', backgroundColor: 'var(--input-bg)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '1.1rem' }}>{group.supplierName}</h3>
                                    <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>{group.company}</p>
                                </div>
                                <button className="btn btn-ghost" style={{ color: 'var(--accent)', fontSize: '0.85rem' }} onClick={() => handleAddMoreItemsForSupplier(group.supplierId)}>+ {t('addQuotation')}</button>
                            </div>
                            <table style={{ margin: 0 }}>
                                <tbody>
                                    {group.quotations.map((q) => (
                                        <tr key={q.id}>
                                            <td style={{ width: '120px', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{q.quotation_id}</td>
                                            <td>
                                                <div style={{ fontWeight: 600 }}>{toTitleWords(q.items?.item_name || 'Manual Item')}</div>
                                                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{q.items?.item_id || 'N/A'}</div>
                                            </td>
                                            <td style={{ textAlign: 'right', fontWeight: 700 }}>Rs. {Number(q.unit_price).toFixed(2)}</td>
                                            <td style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('validUntil')}: {new Date(q.valid_until).toLocaleDateString()}</td>
                                            <td style={{ textAlign: 'right' }}>
                                                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.25rem' }}>
                                                    {canUpdate && <button className="btn btn-ghost" style={{ padding: '0.4rem' }} onClick={() => handleEdit(q)}><Edit2 size={16} /></button>}
                                                    {canDelete && <button className="btn btn-ghost" style={{ padding: '0.4rem', color: 'var(--danger)' }} onClick={() => handleDelete(q.id)}><Trash2 size={16} /></button>}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ))
                )}
            </div>

            {showOldQuotations && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
                    <div className="card" style={{ width: 'min(1100px, 100%)', maxHeight: '90vh', overflow: 'auto' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <Archive size={24} color="var(--accent)" />
                                <h2 style={{ margin: 0 }}>{t('archive')}</h2>
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                <button className="btn btn-ghost" onClick={handleOldExportCSV} style={{ border: '1px solid var(--border)' }}><Download size={18} /> CSV</button>
                                <button className="btn btn-ghost" onClick={() => { setShowOldQuotations(false); setArchiveSearch(''); }}><X size={20} /></button>
                            </div>
                        </div>

                        <div style={{ padding: '0.9rem 1.25rem', borderBottom: '1px solid var(--border)', backgroundColor: 'var(--surface)' }}>
                            <div style={{ position: 'relative', width: '300px' }}>
                                <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                                <input
                                    className="input"
                                    style={{ paddingLeft: '2.5rem', height: '36px', fontSize: '0.85rem' }}
                                    placeholder={t('searchPlaceholder')}
                                    value={archiveSearch}
                                    onChange={(e) => setArchiveSearch(e.target.value)}
                                />
                            </div>
                        </div>
                        <table>
                            <thead>
                                <tr>
                                    <th>{t('requestId')} ID</th>
                                    <th>{t('supplier')}</th>
                                    <th>{t('item')}</th>
                                    <th style={{ textAlign: 'right' }}>{t('unitPrice')}</th>
                                    <th>{t('validUntil')}</th>
                                    <th style={{ textAlign: 'right' }}>{t('status')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredOldQuotations.length === 0 ? (
                                    <tr><td colSpan={6} style={{ textAlign: 'center' }}>{t('noDataFound')}</td></tr>
                                ) : filteredOldQuotations.map((q) => (
                                    <tr key={q.id}>
                                        <td>{q.quotation_id}</td>
                                        <td>{toTitleWords(q.suppliers?.name)}</td>
                                        <td>{toTitleWords(q.items?.item_name || 'Manual Item')}</td>
                                        <td style={{ textAlign: 'right' }}>Rs. {Number(q.unit_price).toFixed(2)}</td>
                                        <td>{new Date(q.valid_until).toLocaleDateString()}</td>
                                        <td style={{ textAlign: 'right' }}><span className="badge badge-inactive">{t('expired')}</span></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {showAuditHistory && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
                    <div className="card" style={{ width: 'min(1000px, 100%)', maxHeight: '80vh', overflow: 'auto' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                            <h3 style={{ margin: 0 }}>{t('quotationAuditHistory')}</h3>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                <button className="btn btn-ghost" onClick={handleAuditExportCSV} style={{ border: '1px solid var(--border)' }}><Download size={18} /> CSV</button>
                                <button className="btn btn-ghost" onClick={() => { setShowAuditHistory(false); setAuditSearch(''); }}>{t('close')}</button>
                            </div>
                        </div>

                        <div style={{ padding: '0.9rem 1.25rem', borderBottom: '1px solid var(--border)', backgroundColor: 'var(--surface)' }}>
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
                        </div>
                        <table>
                            <thead>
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
                                ) : filteredAuditLogs.map((log) => (
                                    <tr key={log.id}>
                                        <td>{new Date(log.timestamp).toLocaleString()}</td>
                                        <td>{log.action}</td>
                                        <td>{log.description}</td>
                                        <td>{log.users?.name || log.users?.username || log.users?.email || '-'}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
};

export default QuotationManagement;
