import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { supplierAPI } from '../api';
import toast from 'react-hot-toast';
import { Plus, Edit2, Trash2, Search, Power, History, Download, FileText, Timer, ArrowLeft, UserPlus } from 'lucide-react';
import { isBlank, isValidEmail, mapApiErrorsToFields } from '../utils/formValidation';
import { useAuth } from '../context/AuthContext';
import { exportToCSV, exportToPDF } from '../utils/exportUtils';
import { usePreferences } from '../context/PreferencesContext';

const initialForm = {
    supplierId: '',
    name: '',
    company: '',
    email: '',
    phoneNumber: '',
    status: 'Active'
};

const getNextSupplierCode = (supplierList) => {
    let max = 0;
    (supplierList || []).forEach((supplier) => {
        const value = String(supplier?.supplier_id || '').trim();
        const match = /^s_?(\d+)$/i.exec(value);
        if (match) {
            const num = Number(match[1]);
            if (Number.isFinite(num) && num > max) max = num;
        }
    });
    return `S${String(max + 1).padStart(4, '0')}`;
};

const SupplierManagement = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const { user, permissions, fetchMyPermissions } = useAuth();
    const { t } = usePreferences();
    const [suppliers, setSuppliers] = useState([]);
    const [formData, setFormData] = useState(initialForm);
    const [editingId, setEditingId] = useState(null);
    const [errors, setErrors] = useState({});
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [showAuditHistory, setShowAuditHistory] = useState(false);
    const [auditLogs, setAuditLogs] = useState([]);
    const [auditLoading, setAuditLoading] = useState(false);
    const [auditSearch, setAuditSearch] = useState('');

    // ── Conditional Quotation Flow state ──────────────────────────────────────
    const fromQuotation  = !!location.state?.fromQuotation;
    const budgetItem     = location.state?.budgetItem     || null;
    const quotationDraft = location.state?.quotationDraft || null;
    // ─────────────────────────────────────────────────────────────────────────

    useEffect(() => {
        fetchSuppliers();
    }, []);

    useEffect(() => {
        if (fetchMyPermissions) fetchMyPermissions();
    }, []);

    const isAdmin = user?.role === 'Admin';
    const canRead = isAdmin || !!permissions?.can_read;
    const canCreate = isAdmin || !!permissions?.can_create;
    const canUpdate = isAdmin || !!permissions?.can_update;
    const canDelete = isAdmin || !!permissions?.can_delete;
    const formDisabled = editingId ? !canUpdate : !canCreate;

    const fetchSuppliers = async () => {
        setLoading(true);
        try {
            const { data } = await supplierAPI.getAll();
            setSuppliers(Array.isArray(data?.data) ? data.data : []);
        } catch {
            toast.error(t('operationFailed'));
        } finally {
            setLoading(false);
        }
    };

    const filteredSuppliers = useMemo(() => {
        return suppliers.filter((s) => {
            const matchesSearch = !search || [s.supplier_id, s.name, s.company, s.email].some((value) => String(value || '').toLowerCase().includes(search.toLowerCase()));
            const matchesStatus = !statusFilter || s.status === statusFilter;
            return matchesSearch && matchesStatus;
        });
    }, [suppliers, search, statusFilter]);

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

    const nextSupplierCode = useMemo(() => getNextSupplierCode(suppliers), [suppliers]);

    useEffect(() => {
        if (!editingId) {
            setFormData((prev) => ({ ...prev, supplierId: nextSupplierCode }));
        }
    }, [nextSupplierCode, editingId]);

    const validate = () => {
        const nextErrors = {};
        if (isBlank(formData.name)) nextErrors.name = t('requiredField');
        if (isBlank(formData.company)) nextErrors.company = t('requiredField');
        if (isBlank(formData.email)) nextErrors.email = t('requiredField');
        if (!isBlank(formData.email) && !isValidEmail(formData.email)) nextErrors.email = t('invalidEmailAddress');
        if (isBlank(formData.phoneNumber)) nextErrors.phoneNumber = t('requiredField');
        if (!isBlank(formData.phoneNumber) && !/^\d{10}$/.test(formData.phoneNumber)) nextErrors.phoneNumber = t('invalidPhoneNumber');
        setErrors(nextErrors);
        return Object.keys(nextErrors).length === 0;
    };

    const resetForm = () => {
        setFormData({ ...initialForm, supplierId: nextSupplierCode });
        setEditingId(null);
        setErrors({});
    };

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
        if (!validate()) return;

        try {
            if (editingId) {
                await supplierAPI.update(editingId, formData);
                toast.success(t('update') + ' ' + t('approved'));
                resetForm();
                fetchSuppliers();
            } else {
                const { data: responseData } = await supplierAPI.create(formData);
                toast.success(t('add') + ' ' + t('approved'));
                resetForm();

                // ── Conditional Quotation Flow: redirect back with new supplier ────
                if (fromQuotation) {
                    const createdSupplier = responseData?.data || responseData;
                    navigate('/quotations', {
                        replace: true,
                        state: {
                            fromBudget: true,
                            budgetItem,
                            quotationDraft,
                            newSupplier: {
                                id: createdSupplier?.id,
                                name: createdSupplier?.name || formData.name,
                                company: createdSupplier?.company || formData.company
                            }
                        }
                    });
                    return;
                }
                // ─────────────────────────────────────────────────────────────────

                fetchSuppliers();
            }
        } catch (error) {
            const fieldErrors = mapApiErrorsToFields(error);
            const translatedFieldErrors = Object.fromEntries(
                Object.entries(fieldErrors).map(([key, value]) => [key, t(value)])
            );
            const hasFieldErrors = Object.keys(translatedFieldErrors).length > 0;
            if (hasFieldErrors) setErrors(translatedFieldErrors);
            if (!(hasFieldErrors && !editingId)) {
                toast.error(error?.response?.data?.error || t('operationFailed'));
            }
        }
    };

    const handleEdit = (supplier) => {
        if (!canUpdate) return;
        setEditingId(supplier.id);
        setFormData({
            supplierId: supplier.supplier_id || '',
            name: supplier.name || '',
            company: supplier.company || '',
            email: supplier.email || '',
            phoneNumber: supplier.phone_number || '',
            status: supplier.status || 'Active'
        });
        setErrors({});
    };

    const handleDelete = async (supplier) => {
        if (!canDelete) return;

        const normalizedStatus = String(supplier?.status || '').trim().toLowerCase();
        const isActive = normalizedStatus === 'active';
        const isInactiveOrDeactivated = normalizedStatus === 'inactive' || normalizedStatus === 'deactivated';

        if (isActive) {
            toast.error(t('cannotDeleteActiveSupplier'));
            return;
        }

        if (!isInactiveOrDeactivated) {
            toast.error(t('operationFailed'));
            return;
        }

        if (!window.confirm(t('confirmDelete'))) return;
        try {
            await supplierAPI.delete(supplier.id);
            toast.success(t('delete') + ' ' + t('approved'));
            fetchSuppliers();
        } catch (error) {
            const apiError = error?.response?.data?.error;
            toast.error(apiError ? t(apiError) : t('operationFailed'));
        }
    };

    const toggleStatus = async (supplier) => {
        if (!canUpdate) return;
        const nextStatus = supplier.status === 'Active' ? 'Deactivated' : 'Active';
        try {
            await supplierAPI.updateStatus(supplier.id, nextStatus);
            toast.success(t('update') + ' ' + t('approved'));
            fetchSuppliers();
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        }
    };

    const openAuditHistory = async () => {
        setShowAuditHistory(true);
        setAuditLoading(true);
        setAuditSearch('');
        try {
            const { data } = await supplierAPI.getAuditLogs();
            setAuditLogs(Array.isArray(data?.data) ? data.data : []);
        } catch {
            toast.error(t('operationFailed'));
        } finally {
            setAuditLoading(false);
        }
    };

    const handleExportCSV = () => {
        try {
            const exportData = filteredSuppliers.map((supplier) => ({
                Supplier_ID: supplier.supplier_id,
                Name: supplier.name,
                Company: supplier.company,
                Email: supplier.email,
                Phone: supplier.phone_number,
                Status: supplier.status
            }));
            exportToCSV(exportData, 'Suppliers', 'SUPPLIER MANAGEMENT REPORT');
            toast.success(t('exportCsv') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleExportPDF = () => {
        try {
            const exportData = filteredSuppliers.map((supplier) => ({
                Supplier_ID: supplier.supplier_id,
                Name: supplier.name,
                Company: supplier.company,
                Email: supplier.email,
                Phone: supplier.phone_number,
                Status: supplier.status
            }));
            exportToPDF(exportData, 'Suppliers', 'SUPPLIER MANAGEMENT REPORT');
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
            exportToCSV(exportData, 'Supplier_Audit_History', 'SUPPLIER AUDIT HISTORY REPORT');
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
            exportToPDF(exportData, 'Supplier_Audit_History', 'SUPPLIER AUDIT HISTORY REPORT');
            toast.success(t('exportPdf') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    return (
        <div>
            <div style={{ marginBottom: '2rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        {fromQuotation && (
                            <button
                                className="btn btn-ghost"
                                style={{ border: '1px solid var(--border)', padding: '0.4rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}
                                onClick={() => navigate('/quotations', { state: { fromBudget: true, budgetItem, quotationDraft } })}
                            >
                                <ArrowLeft size={16} />
                                {t('quotationManagement') || 'Quotations'}
                            </button>
                        )}
                        <div>
                            <h1 style={{ fontSize: '1.875rem', fontWeight: 700 }}>{t('supplierManagement')}</h1>
                            <p style={{ color: 'var(--text-muted)' }}>{t('supplierManagementSubtitle')}</p>
                        </div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button className="btn btn-ghost" type="button" onClick={handleExportCSV} style={{ border: '1px solid var(--border)' }}>
                            <Download size={20} />
                            CSV
                        </button>
                        <button className="btn btn-ghost" type="button" onClick={handleExportPDF} style={{ border: '1px solid var(--border)' }}>
                            <FileText size={20} />
                            PDF
                        </button>
                        {isAdmin && canRead && (
                            <button className="btn btn-ghost" type="button" onClick={openAuditHistory} style={{ border: '1px solid var(--border)', color: 'var(--accent)' }}>
                                <History size={20} />
                                {t('auditHistory')}
                            </button>
                        )}
                        {canRead && (
                            <button className="btn btn-ghost" type="button" onClick={() => navigate('/supplier-tracking')} style={{ border: '1px solid var(--border)' }}>
                                <Timer size={20} />
                                {t('supplierTracking')}
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* ── Conditional Quotation Flow: context banner ── */}
            {fromQuotation && (
                <div style={{ marginBottom: '1.25rem', padding: '0.85rem 1.1rem', borderRadius: '0.5rem', backgroundColor: 'color-mix(in srgb, var(--warning) 8%, var(--surface))', border: '1px solid color-mix(in srgb, var(--warning) 30%, transparent)', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <UserPlus size={18} color="var(--warning)" style={{ flexShrink: 0 }} />
                    <div style={{ flex: 1 }}>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: '0.9rem' }}>You're adding a new supplier for a quotation</p>
                        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                            {budgetItem?.itemName ? <>For budget item: <strong>{budgetItem.itemName}</strong> &nbsp;·&nbsp;</> : null}
                            After saving, you will be automatically returned to the Quotation page.
                        </p>
                    </div>
                </div>
            )}

            <div className="card" style={{ marginBottom: '1.5rem' }}>
                <h2 style={{ marginBottom: '1rem' }}>{editingId ? t('editSupplier') : t('addSupplier')}</h2>
                <form onSubmit={handleSubmit}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem', marginBottom: '1rem' }}>
                        <div>
                            <label>{t('supplierIdAuto')}</label>
                            <input
                                className="input"
                                value={formData.supplierId}
                                readOnly
                                style={{ backgroundColor: 'var(--input-bg)', cursor: 'not-allowed' }}
                                disabled={formDisabled}
                            />
                        </div>
                        <div>
                            <label>{t('name')}</label>
                            <input disabled={formDisabled} className={`input ${errors.name ? 'input-error' : ''}`} value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} />
                            {errors.name && <p className="field-error">{errors.name}</p>}
                        </div>
                        <div>
                            <label>{t('company')}</label>
                            <input disabled={formDisabled} className={`input ${errors.company ? 'input-error' : ''}`} value={formData.company} onChange={(e) => setFormData({ ...formData, company: e.target.value })} />
                            {errors.company && <p className="field-error">{errors.company}</p>}
                        </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem', marginBottom: '1rem' }}>
                        <div>
                            <label>{t('email')}</label>
                            <input disabled={formDisabled} type="email" className={`input ${errors.email ? 'input-error' : ''}`} value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} />
                            {errors.email && <p className="field-error">{errors.email}</p>}
                        </div>
                        <div>
                            <label>{t('phoneNumber')}</label>
                            <input
                                disabled={formDisabled}
                                className={`input ${errors.phoneNumber ? 'input-error' : ''}`}
                                value={formData.phoneNumber}
                                inputMode="numeric"
                                maxLength={10}
                                onChange={(e) => {
                                    const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 10);
                                    setFormData({ ...formData, phoneNumber: digitsOnly });
                                }}
                            />
                            {errors.phoneNumber && <p className="field-error">{errors.phoneNumber}</p>}
                        </div>
                        <div>
                            <label>{t('status')}</label>
                            <select disabled={formDisabled} className="input" value={formData.status} onChange={(e) => setFormData({ ...formData, status: e.target.value })}>
                                <option value="Active">{t('active')}</option>
                                <option value="Deactivated">{t('deactivated')}</option>
                            </select>
                        </div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.75rem' }}>
                        {((editingId && canUpdate) || (!editingId && canCreate)) && (
                            <button className="btn btn-primary" type="submit">
                                <Plus size={18} />
                                {editingId ? t('updateSupplier') : t('addSupplier')}
                            </button>
                        )}
                        {editingId && <button className="btn btn-ghost" type="button" onClick={resetForm}>{t('cancelEdit')}</button>}
                    </div>
                </form>
            </div>

            <div className="card" style={{ marginBottom: '1rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '1rem' }}>
                    <div style={{ position: 'relative' }}>
                        <Search size={16} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text)' }} />
                        <input className="input" style={{ paddingLeft: '2.25rem' }} placeholder={t('searchSuppliers')} value={search} onChange={(e) => setSearch(e.target.value)} />
                    </div>
                    <select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                        <option value="">{t('allStatuses')}</option>
                        <option value="Active">{t('active')}</option>
                        <option value="Deactivated">{t('deactivated')}</option>
                    </select>
                </div>
            </div>

            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                {!canRead ? (
                    <div style={{ padding: '1rem', color: 'var(--text-muted)' }}>{t('authorizedOnly')}</div>
                ) : (
                    <table>
                        <thead>
                            <tr>
                                <th>{t('requestId')} ID</th>
                                <th>{t('name')}</th>
                                <th>{t('company')}</th>
                                <th>{t('email')}</th>
                                <th>{t('phone')}</th>
                                <th>{t('status')}</th>
                                <th style={{ textAlign: 'right' }}>{t('actions')}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr><td colSpan={7} style={{ textAlign: 'center' }}>{t('loading')}...</td></tr>
                            ) : filteredSuppliers.length === 0 ? (
                                <tr><td colSpan={7} style={{ textAlign: 'center' }}>{t('noDataFound')}</td></tr>
                            ) : filteredSuppliers.map((supplier) => (
                                <tr key={supplier.id}>
                                    <td>{supplier.supplier_id}</td>
                                    <td>{supplier.name}</td>
                                    <td>{supplier.company}</td>
                                    <td>{supplier.email}</td>
                                    <td>{supplier.phone_number}</td>
                                    <td>
                                        <span className={`badge badge-${supplier.status === 'Active' ? 'active' : 'inactive'}`}>
                                            {supplier.status === 'Active' ? t('active') : t('deactivated')}
                                        </span>
                                    </td>
                                    <td style={{ textAlign: 'right' }}>
                                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                                            {canUpdate && <button className="btn btn-ghost" onClick={() => handleEdit(supplier)}><Edit2 size={16} /></button>}
                                            {canUpdate && <button className="btn btn-ghost" onClick={() => toggleStatus(supplier)} title={t('update')}><Power size={16} /></button>}
                                            {canDelete && (
                                                <button
                                                    className="btn btn-ghost"
                                                    style={{
                                                        color: 'var(--danger)',
                                                        opacity: supplier.status === 'Active' ? 0.45 : 1,
                                                        cursor: supplier.status === 'Active' ? 'not-allowed' : 'pointer'
                                                    }}
                                                    onClick={() => handleDelete(supplier)}
                                                    disabled={supplier.status === 'Active'}
                                                    title={supplier.status === 'Active' ? t('cannotDeleteActiveSupplier') : t('delete')}
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>

            {showAuditHistory && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
                    <div className="card" style={{ width: 'min(980px, 100%)', maxHeight: '80vh', overflow: 'auto' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '1rem' }}>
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
                                <button className="btn btn-ghost" type="button" onClick={handleAuditExportCSV} style={{ border: '1px solid var(--border)' }}>
                                    <Download size={18} />
                                    CSV
                                </button>
                                <button className="btn btn-ghost" type="button" onClick={handleAuditExportPDF} style={{ border: '1px solid var(--border)' }}>
                                    <FileText size={18} />
                                    PDF
                                </button>
                                <button className="btn btn-ghost" type="button" onClick={() => { setShowAuditHistory(false); setAuditSearch(''); }}>{t('close')}</button>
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


export default SupplierManagement;
