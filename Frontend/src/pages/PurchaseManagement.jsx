import React, { useEffect, useMemo, useState } from 'react';
import { purchaseAPI } from '../api';
import toast from 'react-hot-toast';
import { Download, FileText, Search, Eye, Clock, X, ClipboardList, History, Send, CheckCircle2, FileEdit, Trash2, Plus } from 'lucide-react';
import { exportToCSV, exportToPDF } from '../utils/exportUtils';
import { usePreferences } from '../context/PreferencesContext';

const formatSupplierDisplay = (name, company) => {
    const supplierName = String(name || '').trim();
    const companyName = String(company || '').trim();

    if (supplierName && companyName) return `${supplierName} (${companyName})`;
    if (supplierName) return supplierName;
    if (companyName) return companyName;
    return '-';
};

const PurchaseManagement = () => {
    const { t } = usePreferences();
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [viewModal, setViewModal] = useState(null);
    const [auditLogs, setAuditLogs] = useState([]);
    const [auditLoading, setAuditLoading] = useState(false);
    const [showFullAuditModal, setShowFullAuditModal] = useState(false);
    const [fullAuditLogs, setFullAuditLogs] = useState([]);
    const [fullAuditLoading, setFullAuditLoading] = useState(false);
    const [detailsModalPo, setDetailsModalPo] = useState(null);
    const [specialNoteValue, setSpecialNoteValue] = useState('');
    const [purchaseDueDateValue, setPurchaseDueDateValue] = useState('');
    const [detailsErrors, setDetailsErrors] = useState({});
    const [savingDetails, setSavingDetails] = useState(false);
    const [clearingDetails, setClearingDetails] = useState(false);
    const [emailModalPo, setEmailModalPo] = useState(null);
    const [sendingFromModal, setSendingFromModal] = useState(false);
    const [sendingPoId, setSendingPoId] = useState(null);
    const [receivingPoId, setReceivingPoId] = useState(null);
    const [showOldPurchasesModal, setShowOldPurchasesModal] = useState(false);
    const [oldPurchaseSearch, setOldPurchaseSearch] = useState('');
    const [fullAuditSearch, setFullAuditSearch] = useState('');

    useEffect(() => {
        fetchOrders();
    }, []);

    const fetchOrders = async () => {
        setLoading(true);
        try {
            const res = await purchaseAPI.getAll();
            setOrders(Array.isArray(res.data?.data) ? res.data.data : []);
        } catch {
            toast.error(t('operationFailed'));
        } finally {
            setLoading(false);
        }
    };

    const openFullAuditHistory = async () => {
        setShowFullAuditModal(true);
        setFullAuditLoading(true);
        setFullAuditLogs([]);
        try {
            const res = await purchaseAPI.getAllAuditLogs();
            setFullAuditLogs(Array.isArray(res.data?.data) ? res.data.data : []);
        } catch {
            toast.error(t('operationFailed'));
        } finally {
            setFullAuditLoading(false);
        }
    };

    const activeOrders = useMemo(() => {
        return orders.filter((po) => String(po?.status || '').toLowerCase() !== 'received');
    }, [orders]);

    const oldPurchaseOrders = useMemo(() => {
        return orders.filter((po) => String(po?.status || '').toLowerCase() === 'received');
    }, [orders]);

    const filteredOrders = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        if (!q) return activeOrders;
        return activeOrders.filter((po) =>
            (po.po_number || '').toLowerCase().includes(q) ||
            (po.supplier_name || '').toLowerCase().includes(q) ||
            (po.company_name || '').toLowerCase().includes(q) ||
            (po.supplier_email || '').toLowerCase().includes(q) ||
            (po.status || '').toLowerCase().includes(q) ||
            (po.supplier_response_status || '').toLowerCase().includes(q) ||
            (po.supplier_reject_reason || '').toLowerCase().includes(q)
        );
    }, [activeOrders, searchTerm]);

    const filteredOldOrders = useMemo(() => {
        const q = oldPurchaseSearch.trim().toLowerCase();
        if (!q) return oldPurchaseOrders;
        return oldPurchaseOrders.filter((po) =>
            (po.po_number || '').toLowerCase().includes(q) ||
            (po.supplier_name || '').toLowerCase().includes(q) ||
            (po.company_name || '').toLowerCase().includes(q) ||
            (po.supplier_email || '').toLowerCase().includes(q) ||
            (po.status || '').toLowerCase().includes(q)
        );
    }, [oldPurchaseOrders, oldPurchaseSearch]);

    const filteredFullAuditLogs = useMemo(() => {
        const q = fullAuditSearch.trim().toLowerCase();
        if (!q) return fullAuditLogs;
        return fullAuditLogs.filter((log) =>
            (log.purchase_orders?.po_number || '').toLowerCase().includes(q) ||
            (log.action || '').toLowerCase().includes(q) ||
            (log.description || '').toLowerCase().includes(q) ||
            (log.users?.name || '').toLowerCase().includes(q) ||
            (log.users?.email || '').toLowerCase().includes(q) ||
            formatSupplierDisplay(log.purchase_orders?.supplier_name, log.purchase_orders?.company_name).toLowerCase().includes(q)
        );
    }, [fullAuditLogs, fullAuditSearch]);

    const totalAmount = filteredOrders.reduce((sum, po) => sum + (parseFloat(po.total_amount) || 0), 0);

    const handleExportCSV = () => {
        try {
            const rows = filteredOrders.map((po) => ({
                PO_Number: po.po_number,
                Supplier: formatSupplierDisplay(po.supplier_name, po.company_name),
                Supplier_Email: po.supplier_email || '',
                Status: po.status,
                Purchase_Date: po.purchase_date ? new Date(po.purchase_date).toLocaleDateString() : '',
                Total_Amount: `Rs. ${(parseFloat(po.total_amount) || 0).toFixed(2)}`,
                Created_At: po.created_at ? new Date(po.created_at).toLocaleString() : ''
                ,
                Supplier_Response: po.supplier_response_status || '-',
                Reject_Reason: po.supplier_reject_reason || ''
            }));
            exportToCSV(rows, 'Purchase_Orders', 'PURCHASE ORDERS');
            toast.success(t('exportCsv') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleExportPDF = () => {
        try {
            const rows = filteredOrders.map((po) => ({
                PO: po.po_number,
                Supplier: formatSupplierDisplay(po.supplier_name, po.company_name),
                Status: po.status,
                Supplier_Response: po.supplier_response_status || '-',
                Purchase_Date: po.purchase_date ? new Date(po.purchase_date).toLocaleDateString() : '-',
                Total: `Rs. ${(parseFloat(po.total_amount) || 0).toFixed(2)}`
            }));
            exportToPDF(rows, 'Purchase_Orders', 'PURCHASE ORDERS');
            toast.success(t('exportPdf') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleOldPurchasesExportCSV = () => {
        if (filteredOldOrders.length === 0) {
            toast.error(t('noDataFound'));
            return;
        }

        try {
            const rows = filteredOldOrders.map((po) => ({
                PO_Number: po.po_number,
                Supplier: formatSupplierDisplay(po.supplier_name, po.company_name),
                Supplier_Email: po.supplier_email || '',
                Status: po.status,
                Total_Amount: `Rs. ${(parseFloat(po.total_amount) || 0).toFixed(2)}`,
                Received_At: po.updated_at ? new Date(po.updated_at).toLocaleString() : ''
            }));
            exportToCSV(rows, 'Old_Purchase_Items', 'OLD PURCHASE ITEMS');
            toast.success(t('exportCsv') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleOldPurchasesExportPDF = () => {
        if (filteredOldOrders.length === 0) {
            toast.error(t('noDataFound'));
            return;
        }

        try {
            const rows = filteredOldOrders.map((po) => ({
                PO: po.po_number,
                Supplier: formatSupplierDisplay(po.supplier_name, po.company_name),
                Status: po.status,
                Total: `Rs. ${(parseFloat(po.total_amount) || 0).toFixed(2)}`,
                Received_At: po.updated_at ? new Date(po.updated_at).toLocaleString() : '-'
            }));
            exportToPDF(rows, 'Old_Purchase_Items', 'OLD PURCHASE ITEMS');
            toast.success(t('exportPdf') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const openViewModal = async (po) => {
        setAuditLoading(true);
        setAuditLogs([]);
        try {
            const [oneRes, logRes] = await Promise.all([
                purchaseAPI.getOne(po.id),
                purchaseAPI.getAuditLogs(po.id)
            ]);
            setViewModal(oneRes.data?.data || po);
            setAuditLogs(Array.isArray(logRes.data?.data) ? logRes.data.data : []);
        } catch {
            setViewModal(po);
            toast.error(t('operationFailed'));
        } finally {
            setAuditLoading(false);
        }
    };

    const handleExportFullAuditCSV = () => {
        if (!Array.isArray(fullAuditLogs) || fullAuditLogs.length === 0) {
            toast.error(t('noDataFound'));
            return;
        }

        try {
            const rows = fullAuditLogs.map((log) => ({
                Time: log.timestamp ? new Date(log.timestamp).toLocaleString() : '-',
                PO_Number: log.purchase_orders?.po_number || '-',
                Supplier: formatSupplierDisplay(log.purchase_orders?.supplier_name, log.purchase_orders?.company_name),
                Action: log.action || '-',
                Description: log.description || '-',
                Performed_By: log.users?.name || log.users?.email || '-'
            }));
            exportToCSV(rows, 'Purchase_Full_Audit_History', 'PURCHASE FULL AUDIT HISTORY');
            toast.success(t('exportCsv') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleExportFullAuditPDF = () => {
        if (!Array.isArray(fullAuditLogs) || fullAuditLogs.length === 0) {
            toast.error(t('noDataFound'));
            return;
        }

        try {
            const rows = fullAuditLogs.map((log) => ({
                Time: log.timestamp ? new Date(log.timestamp).toLocaleString() : '-',
                PO_Number: log.purchase_orders?.po_number || '-',
                Supplier: formatSupplierDisplay(log.purchase_orders?.supplier_name, log.purchase_orders?.company_name),
                Action: log.action || '-',
                Description: log.description || '-',
                Performed_By: log.users?.name || log.users?.email || '-'
            }));
            exportToPDF(rows, 'Purchase_Full_Audit_History', 'PURCHASE FULL AUDIT HISTORY');
            toast.success(t('exportPdf') + ' ' + t('approved'));
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const handleSendEmail = async (po) => {
        if (!po?.id) return;
        if (!window.confirm('Send purchase order email now?')) return;

        setSendingPoId(po.id);
        try {
            await purchaseAPI.sendEmail(po.id);
            toast.success(t('sendEmail'));
            await fetchOrders();
        } catch (err) {
            toast.error(err?.response?.data?.error || t('operationFailed'));
        } finally {
            setSendingPoId(null);
        }
    };

    const handleMarkReceived = async (po) => {
        if (!po?.id) return;
        if (!window.confirm(t('confirmDelete'))) return; 

        setReceivingPoId(po.id);
        try {
            await purchaseAPI.markReceived(po.id);
            toast.success('Received');
            await fetchOrders();
        } catch (err) {
            toast.error(err?.response?.data?.error || t('operationFailed'));
        } finally {
            setReceivingPoId(null);
        }
    };

    const [deletingPoId, setDeletingPoId] = useState(null);
    const handleDeletePO = async (po) => {
        if (!po?.id) return;
        if (!window.confirm(t('confirmDelete'))) return;

        setDeletingPoId(po.id);
        try {
            await purchaseAPI.delete(po.id);
            toast.success(t('delete') + ' ' + t('approved'));
            await fetchOrders();
        } catch (err) {
            toast.error(err?.response?.data?.error || t('operationFailed'));
        } finally {
            setDeletingPoId(null);
        }
    };

    const handleConfirmSendEmail = async () => {
        if (!emailModalPo?.id) return;
        setSendingFromModal(true);
        try {
            const res = await purchaseAPI.sendEmail(emailModalPo.id);
            toast.success(t('sendEmail'));
            await fetchOrders();
            setEmailModalPo(null);
        } catch (err) {
            toast.error(err?.response?.data?.error || t('operationFailed'));
        } finally {
            setSendingFromModal(false);
        }
    };

    const openDetailsModal = (po) => {
        setDetailsModalPo(po);
        setSpecialNoteValue(po?.special_note || '');
        setPurchaseDueDateValue(po?.purchase_due_date || '');
        setDetailsErrors({});
    };

    const handleSaveDetails = async () => {
        if (!detailsModalPo?.id) return;

        const trimmedNote = specialNoteValue.trim();
        const nextErrors = {};

        if (!purchaseDueDateValue) {
            nextErrors.purchase_due_date = t('dueDateRequired');
        }

        if (!trimmedNote) {
            nextErrors.special_note = t('specialNoteRequired');
        }

        setDetailsErrors(nextErrors);
        if (Object.keys(nextErrors).length > 0) {
            return;
        }

        setSavingDetails(true);
        try {
            await purchaseAPI.update(detailsModalPo.id, {
                special_note: trimmedNote,
                purchase_due_date: purchaseDueDateValue
            });
            toast.success(t('detailsUpdated'));
            await fetchOrders();

            if (viewModal?.id === detailsModalPo.id) {
                setViewModal((prev) => ({
                    ...prev,
                    special_note: trimmedNote,
                    purchase_due_date: purchaseDueDateValue
                }));
            }

            setDetailsModalPo(null);
            setSpecialNoteValue('');
            setPurchaseDueDateValue('');
        } catch (err) {
            toast.error(err?.response?.data?.error || t('operationFailed'));
        } finally {
            setSavingDetails(false);
        }
    };

    const handleDeleteDetails = async (po) => {
        if (!po?.id) return;
        if (!window.confirm(t('confirmDelete'))) return;

        setClearingDetails(true);
        try {
            await purchaseAPI.update(po.id, {
                special_note: null,
                purchase_due_date: null
            });
            toast.success(t('delete') + ' ' + t('approved'));
            await fetchOrders();

            if (viewModal?.id === po.id) {
                setViewModal((prev) => ({
                    ...prev,
                    special_note: null,
                    purchase_due_date: null
                }));
            }

            if (detailsModalPo?.id === po.id) {
                setDetailsModalPo(null);
                setSpecialNoteValue('');
                setPurchaseDueDateValue('');
                setDetailsErrors({});
            }
        } catch (err) {
            toast.error(err?.response?.data?.error || t('operationFailed'));
        } finally {
            setClearingDetails(false);
        }
    };

    const handleClearDetails = async () => {
        if (!detailsModalPo?.id) return;
        await handleDeleteDetails(detailsModalPo);
    };

    if (loading) {
        return <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('loading')}...</div>;
    }

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
                <div>
                    <h1 style={{ fontSize: '1.875rem', fontWeight: 700 }}>{t('purchaseOrders')}</h1>
                    <p style={{ color: 'var(--text-muted)' }}>{t('manageExistingPurchaseOrders')}</p>
                </div>
                <div style={{ display: 'flex', gap: '0.75rem' }}>
                    <button onClick={openFullAuditHistory} className="btn btn-ghost" style={{ border: '1px solid var(--border)', color: 'var(--accent)', fontWeight: 700 }}>
                        <History size={18} /> {t('auditHistory')}
                    </button>
                    <button onClick={() => setShowOldPurchasesModal(true)} className="btn btn-ghost" style={{ border: '1px solid var(--border)', color: 'var(--success)', fontWeight: 700 }}>
                        {t('oldPurchaseItems')}
                    </button>
                    <button onClick={handleExportCSV} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>
                        <Download size={18} /> CSV
                    </button>
                    <button onClick={handleExportPDF} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>
                        <FileText size={18} /> PDF
                    </button>
                </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1.5rem', marginBottom: '1.5rem' }}>
                <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', borderLeft: '4px solid #3b82f6' }}>
                    <div style={{ backgroundColor: '#eff6ff', padding: '0.75rem', borderRadius: '0.75rem', color: '#3b82f6' }}>
                        <ClipboardList size={22} />
                    </div>
                    <div>
                        <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('purchaseOrders')}</p>
                        <h3 style={{ fontSize: '1.75rem', fontWeight: 800 }}>{filteredOrders.length}</h3>
                    </div>
                </div>
                <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', borderLeft: '4px solid #10b981' }}>
                    <div style={{ backgroundColor: '#ecfdf5', padding: '0.75rem', borderRadius: '0.75rem', color: '#10b981' }}>
                        <Send size={22} />
                    </div>
                    <div>
                        <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('suppliers')}</p>
                        <h3 style={{ fontSize: '1.75rem', fontWeight: 800 }}>{new Set(filteredOrders.map((p) => formatSupplierDisplay(p.supplier_name, p.company_name))).size}</h3>
                    </div>
                </div>
                <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', borderLeft: '4px solid #8b5cf6' }}>
                    <div style={{ backgroundColor: '#f5f3ff', padding: '0.75rem', borderRadius: '0.75rem', color: '#8b5cf6' }}>
                        <FileText size={22} />
                    </div>
                    <div>
                        <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('totalAmount')}</p>
                        <h3 style={{ fontSize: '1.5rem', fontWeight: 800 }}>Rs. {totalAmount.toLocaleString()}</h3>
                    </div>
                </div>
            </div>

            <div style={{ marginBottom: '1.5rem', maxWidth: '420px' }}>
                <div style={{ position: 'relative' }}>
                    <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={18} />
                    <input
                        type="text"
                        className="input"
                        style={{ paddingLeft: '2.5rem' }}
                        placeholder={t('searchPoPlaceholder')}
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
            </div>

            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <table>
                    <thead>
                        <tr>
                            <th>{t('poNumber')}</th>
                            <th>{t('supplier')}</th>
                            <th>{t('status')}</th>
                            <th>Supplier Response</th>
                            <th>{t('dueDate')}</th>
                            <th>{t('specialNote')}</th>
                            <th>{t('total')}</th>
                            <th style={{ textAlign: 'right' }}>{t('actions')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filteredOrders.length === 0 ? (
                            <tr>
                                <td colSpan={8} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                                    {t('noDataFound')}
                                </td>
                            </tr>
                        ) : (
                            filteredOrders.map((po) => (
                                <tr key={po.id}>
                                    <td style={{ fontWeight: 700 }}>{po.po_number}</td>
                                    <td>
                                        <div style={{ fontWeight: 600 }}>{formatSupplierDisplay(po.supplier_name, po.company_name)}</div>
                                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{po.supplier_email || '-'}</div>
                                    </td>
                                    <td>{po.status}</td>
                                    <td>
                                        <div style={{ fontWeight: 700, color: String(po.supplier_response_status || '').toLowerCase() === 'accepted' ? 'var(--success)' : (String(po.supplier_response_status || '').toLowerCase() === 'rejected' ? 'var(--danger)' : 'inherit') }}>
                                            {String(po.supplier_response_status || '').toLowerCase() === 'accepted' 
                                                ? 'Accept' 
                                                : (String(po.supplier_response_status || '').toLowerCase() === 'rejected' 
                                                    ? (po.supplier_reject_reason || 'Rejected') 
                                                    : (po.supplier_response_status || 'Pending'))}
                                        </div>
                                    </td>
                                    <td>{po.purchase_due_date ? new Date(po.purchase_due_date).toLocaleDateString() : '-'}</td>
                                    <td>{po.special_note || '-'}</td>
                                    <td style={{ fontWeight: 700 }}>Rs. {(parseFloat(po.total_amount) || 0).toLocaleString()}</td>
                                    <td style={{ textAlign: 'right' }}>
                                        <div className="action-btn-group">
                                            <button 
                                                onClick={() => openViewModal(po)} 
                                                className="action-btn action-btn-blue action-btn-shadow" 
                                                title={t('view')}
                                            >
                                                <Eye size={16} />
                                                <span>{t('view')}</span>
                                            </button>
                                            
                                            <button
                                                onClick={() => openDetailsModal(po)}
                                                className="action-btn action-btn-amber action-btn-shadow"
                                                title={po.purchase_due_date || String(po.special_note || '').trim() ? t('editDetails') : t('addDetails')}
                                            >
                                                {po.purchase_due_date || String(po.special_note || '').trim() ? <FileEdit size={16} /> : <Plus size={16} />}
                                                <span>{po.purchase_due_date || String(po.special_note || '').trim() ? t('editDetails') : t('addDetails')}</span>
                                            </button>

                                            {(po.purchase_due_date || String(po.special_note || '').trim())
                                                && !['sent', 'approved'].includes(String(po.status || '').trim().toLowerCase())
                                                && sendingPoId !== po.id && (
                                                <button
                                                    onClick={() => handleDeleteDetails(po)}
                                                    className="action-btn action-btn-red action-btn-shadow"
                                                    title={t('deleteDetails')}
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            )}

                                            {(po.purchase_due_date || String(po.special_note || '').trim()) && (
                                                <button
                                                    onClick={() => handleSendEmail(po)}
                                                    disabled={!po.supplier_email || sendingPoId === po.id}
                                                    className="action-btn action-btn-green action-btn-shadow"
                                                    title={t('sendEmail')}
                                                    style={{ opacity: (!po.supplier_email || sendingPoId === po.id) ? 0.5 : 1 }}
                                                >
                                                    <Send size={16} />
                                                    <span>{sendingPoId === po.id ? '...' : t('sendEmail')}</span>
                                                </button>
                                            )}

                                            {/* Show Receive button if Sent or Approved */}
                                            {(String(po.status || '').trim().toLowerCase() === 'sent' || String(po.status || '').trim().toLowerCase() === 'approved') && (
                                                <button
                                                    onClick={() => handleMarkReceived(po)}
                                                    disabled={receivingPoId === po.id}
                                                    className="action-btn action-btn-sky action-btn-shadow"
                                                    title={t('markReceived')}
                                                >
                                                    <CheckCircle2 size={16} />
                                                    <span>{receivingPoId === po.id ? '...' : t('markReceived')}</span>
                                                </button>
                                            )}

                                            {/* Show Delete button if Rejected */}
                                            {String(po.status || '').trim().toLowerCase() === 'rejected' && (
                                                <button
                                                    onClick={() => handleDeletePO(po)}
                                                    disabled={deletingPoId === po.id}
                                                    className="action-btn action-btn-red action-btn-shadow"
                                                    title={t('delete')}
                                                >
                                                    <Trash2 size={16} />
                                                    <span>{deletingPoId === po.id ? '...' : t('delete')}</span>
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {showOldPurchasesModal && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '1.5rem' }}>
                    <div className="card" style={{ width: '1100px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden' }}>
                        <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--input-bg)' }}>
                            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--success)' }}>{t('oldPurchaseItems')}</h3>
                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                                <button onClick={handleOldPurchasesExportCSV} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>
                                    <Download size={14} /> CSV
                                </button>
                                <button onClick={handleOldPurchasesExportPDF} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>
                                    <FileText size={14} /> PDF
                                </button>
                                <button onClick={() => { setShowOldPurchasesModal(false); setOldPurchaseSearch(''); }} className="btn btn-ghost" style={{ padding: '0.35rem' }}><X size={20} /></button>
                            </div>
                        </div>

                        <div style={{ padding: '0.75rem 1.25rem', borderBottom: '1px solid var(--border)', backgroundColor: 'var(--surface)' }}>
                            <div style={{ position: 'relative', maxWidth: '300px' }}>
                                <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                                <input
                                    type="text"
                                    className="input"
                                    style={{ paddingLeft: '2.5rem', height: '38px', fontSize: '0.85rem' }}
                                    placeholder={t('searchPoPlaceholder')}
                                    value={oldPurchaseSearch}
                                    onChange={(e) => setOldPurchaseSearch(e.target.value)}
                                />
                            </div>
                        </div>

                        <div style={{ overflowY: 'auto', flex: 1, padding: '1rem 1.25rem' }}>
                            {filteredOldOrders.length === 0 ? (
                                <p style={{ color: 'var(--text-muted)' }}>{t('noDataFound')}</p>
                            ) : (
                                <table>
                                    <thead>
                                        <tr>
                                            <th>{t('poNumber')}</th>
                                            <th>{t('supplier')}</th>
                                            <th>{t('status')}</th>
                                            <th>{t('markReceived')} {t('timestamp')}</th>
                                            <th>{t('total')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredOldOrders.map((po) => (
                                            <tr key={po.id}>
                                                <td style={{ fontWeight: 700 }}>{po.po_number}</td>
                                                <td>{formatSupplierDisplay(po.supplier_name, po.company_name)}</td>
                                                <td>{po.status}</td>
                                                <td>{po.updated_at ? new Date(po.updated_at).toLocaleDateString() : '-'}</td>
                                                <td style={{ fontWeight: 700 }}>Rs. {(parseFloat(po.total_amount) || 0).toLocaleString()}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>

                        <div style={{ padding: '0.9rem 1.25rem', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', background: 'var(--input-bg)' }}>
                            <button onClick={() => setShowOldPurchasesModal(false)} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>{t('close')}</button>
                        </div>
                    </div>
                </div>
            )}

            {viewModal && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1.5rem' }}>
                    <div className="card" style={{ width: '920px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden' }}>
                        <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--input-bg)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <div style={{ backgroundColor: 'color-mix(in srgb, var(--accent) 18%, var(--surface))', padding: '0.5rem', borderRadius: '0.5rem', color: 'var(--accent)' }}>
                                    <ClipboardList size={20} />
                                </div>
                                <div>
                                    <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>{viewModal.po_number}</h2>
                                    <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('supplier')}: <strong>{formatSupplierDisplay(viewModal.supplier_name, viewModal.company_name)}</strong></p>
                                </div>
                            </div>
                            <button onClick={() => setViewModal(null)} className="btn btn-ghost" style={{ padding: '0.4rem' }}><X size={22} /></button>
                        </div>

                        <div style={{ padding: '1rem 1.5rem', borderBottom: '1px solid var(--border)', display: 'flex', gap: '2rem', flexWrap: 'wrap', backgroundColor: 'var(--input-bg)' }}>
                            <div>
                                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, marginBottom: '0.2rem' }}>{t('status')}</p>
                                <p style={{ fontWeight: 700 }}>{viewModal.status}</p>
                            </div>
                            <div>
                                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, marginBottom: '0.2rem' }}>{t('dueDate')}</p>
                                <p style={{ fontWeight: 700 }}>{viewModal.purchase_due_date ? new Date(viewModal.purchase_due_date).toLocaleDateString() : '-'}</p>
                            </div>
                            <div>
                                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, marginBottom: '0.2rem' }}>{t('email')}</p>
                                <p style={{ fontWeight: 700 }}>{viewModal.supplier_email || '-'}</p>
                            </div>
                            <div>
                                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, marginBottom: '0.2rem' }}>{t('specialNote')}</p>
                                <p style={{ fontWeight: 700 }}>{viewModal.special_note || '-'}</p>
                            </div>
                            <div>
                                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, marginBottom: '0.2rem' }}>Supplier Response</p>
                                <p style={{ fontWeight: 700, color: String(viewModal.supplier_response_status || '').toLowerCase() === 'accepted' ? 'var(--success)' : (String(viewModal.supplier_response_status || '').toLowerCase() === 'rejected' ? 'var(--danger)' : 'inherit') }}>
                                    {String(viewModal.supplier_response_status || '').toLowerCase() === 'accepted' 
                                        ? 'Accept' 
                                        : (String(viewModal.supplier_response_status || '').toLowerCase() === 'rejected' 
                                            ? (viewModal.supplier_reject_reason || 'Rejected') 
                                            : (viewModal.supplier_response_status || 'Pending'))}
                                </p>
                            </div>
                            <div>
                                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, marginBottom: '0.2rem' }}>{t('total')}</p>
                                <p style={{ fontWeight: 800 }}>Rs. {parseFloat(viewModal.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                            </div>
                        </div>

                        <div style={{ overflowY: 'auto', flex: 1 }}>
                            {(viewModal.purchase_order_items || []).length === 0 ? (
                                <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('noDataFound')}</div>
                            ) : (
                                <table>
                                    <thead>
                                        <tr>
                                            <th>#</th>
                                            <th>{t('itemName')}</th>
                                            <th>{t('quantity')}</th>
                                            <th>{t('unitPrice')}</th>
                                            <th>{t('total')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {(viewModal.purchase_order_items || []).map((item, idx) => (
                                            <tr key={item.id}>
                                                <td>{idx + 1}</td>
                                                <td style={{ fontWeight: 600 }}>{item.item_name}</td>
                                                <td>{item.quantity}</td>
                                                <td>Rs. {parseFloat(item.unit_price || 0).toFixed(2)}</td>
                                                <td style={{ fontWeight: 700 }}>Rs. {parseFloat(item.total_cost || 0).toFixed(2)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>

                        <div style={{ borderTop: '1px solid var(--border)', padding: '1rem 1.5rem', background: 'var(--input-bg)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.6rem' }}>
                                <Clock size={15} color="var(--accent)" />
                                <span style={{ fontSize: '0.82rem', color: 'var(--accent)', fontWeight: 700 }}>{t('auditHistory')}</span>
                            </div>
                            {auditLoading ? (
                                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('loading')}...</p>
                            ) : auditLogs.length === 0 ? (
                                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('noDataFound')}</p>
                            ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', maxHeight: '180px', overflowY: 'auto' }}>
                                    {auditLogs.map((log, idx) => (
                                        <div key={log.id || idx} style={{ border: '1px solid var(--border)', borderRadius: '0.4rem', padding: '0.5rem 0.75rem', background: 'var(--surface)' }}>
                                            <p style={{ margin: 0, fontSize: '0.8rem', fontWeight: 700 }}>{log.action}</p>
                                            <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem' }}>{log.description || '—'}</p>
                                            <p style={{ margin: '0.2rem 0 0', fontSize: '0.72rem', color: 'var(--text-muted)' }}>{new Date(log.timestamp).toLocaleString()}</p>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid var(--border)', backgroundColor: 'var(--input-bg)', display: 'flex', justifyContent: 'flex-end', alignItems: 'center' }}>
                            <button onClick={() => setViewModal(null)} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>{t('close')}</button>
                        </div>
                    </div>
                </div>
            )}

            {detailsModalPo && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1160, padding: '1.5rem' }}>
                    <div className="card" style={{ width: '520px', maxWidth: '100%' }}>
                        <h3 style={{ marginBottom: '0.4rem' }}>{detailsModalPo.purchase_due_date || detailsModalPo.special_note ? t('editDetails') : t('addDetails')}</h3>
                        <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '0.8rem' }}>
                            {detailsModalPo.po_number} - {formatSupplierDisplay(detailsModalPo.supplier_name, detailsModalPo.company_name)}
                        </p>

                        <label style={{ display: 'block', marginBottom: '0.35rem', fontSize: '0.84rem', color: 'var(--text-muted)' }}>{t('dueDate')}</label>
                        <input
                            type="date"
                            className="input"
                            value={purchaseDueDateValue}
                            min={new Date().toISOString().slice(0, 10)}
                            onChange={(e) => {
                                setPurchaseDueDateValue(e.target.value);
                                setDetailsErrors((prev) => ({ ...prev, purchase_due_date: '' }));
                            }}
                            style={{
                                marginBottom: detailsErrors.purchase_due_date ? '0.25rem' : '0.8rem',
                                borderColor: detailsErrors.purchase_due_date ? 'var(--danger)' : undefined,
                                boxShadow: detailsErrors.purchase_due_date ? '0 0 0 1px var(--danger)' : undefined
                            }}
                        />
                        {detailsErrors.purchase_due_date && (
                            <p style={{ margin: '0 0 0.8rem', color: 'var(--danger)', fontSize: '0.78rem' }}>{detailsErrors.purchase_due_date}</p>
                        )}

                        <label style={{ display: 'block', marginBottom: '0.35rem', fontSize: '0.84rem', color: 'var(--text-muted)' }}>{t('specialNote')}</label>
                        <textarea
                            className="input"
                            rows={4}
                            value={specialNoteValue}
                            placeholder={t('specialNote')}
                            onChange={(e) => {
                                setSpecialNoteValue(e.target.value);
                                setDetailsErrors((prev) => ({ ...prev, special_note: '' }));
                            }}
                            style={{
                                resize: 'vertical',
                                minHeight: '110px',
                                borderColor: detailsErrors.special_note ? 'var(--danger)' : undefined,
                                boxShadow: detailsErrors.special_note ? '0 0 0 1px var(--danger)' : undefined
                            }}
                        />
                        {detailsErrors.special_note && (
                            <p style={{ margin: '0.25rem 0 0', color: 'var(--danger)', fontSize: '0.78rem' }}>{detailsErrors.special_note}</p>
                        )}

                        <div style={{ marginTop: '1rem', display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                            <button
                                type="button"
                                className="btn btn-ghost"
                                onClick={handleClearDetails}
                                disabled={savingDetails || clearingDetails}
                                style={{ border: '1px solid var(--border)', color: 'var(--danger)' }}
                            >
                                {clearingDetails ? t('loading') + '...' : t('deleteDetails')}
                            </button>
                            <button
                                type="button"
                                className="btn btn-ghost"
                                onClick={() => {
                                    setDetailsModalPo(null);
                                    setSpecialNoteValue('');
                                    setPurchaseDueDateValue('');
                                    setDetailsErrors({});
                                }}
                                disabled={savingDetails || clearingDetails}
                            >
                                {t('cancel')}
                            </button>
                            <button type="button" className="btn btn-primary" onClick={handleSaveDetails} disabled={savingDetails || clearingDetails}>
                                {savingDetails ? t('loading') + '...' : t('save')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showFullAuditModal && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '1.5rem' }}>
                    <div className="card" style={{ width: '980px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden' }}>
                        <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--input-bg)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                                <History size={18} color="var(--accent)" />
                                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>{t('purchaseFullAuditHistory')}</h3>
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                                <button onClick={handleExportFullAuditCSV} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>
                                    <Download size={14} /> CSV
                                </button>
                                <button onClick={handleExportFullAuditPDF} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>
                                    <FileText size={14} /> PDF
                                </button>
                                <button onClick={() => { setShowFullAuditModal(false); setFullAuditSearch(''); }} className="btn btn-ghost" style={{ padding: '0.35rem' }}><X size={20} /></button>
                            </div>
                        </div>

                        <div style={{ padding: '0.75rem 1.25rem', borderBottom: '1px solid var(--border)', backgroundColor: 'var(--surface)' }}>
                            <div style={{ position: 'relative', maxWidth: '300px' }}>
                                <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                                <input
                                    type="text"
                                    className="input"
                                    style={{ paddingLeft: '2.5rem', height: '38px', fontSize: '0.85rem' }}
                                    placeholder={t('searchPlaceholder')}
                                    value={fullAuditSearch}
                                    onChange={(e) => setFullAuditSearch(e.target.value)}
                                />
                            </div>
                        </div>

                        <div style={{ overflowY: 'auto', flex: 1, padding: '1rem 1.25rem' }}>
                            {fullAuditLoading ? (
                                <p style={{ color: 'var(--text-muted)' }}>{t('loading')}...</p>
                            ) : fullAuditLogs.length === 0 ? (
                                <p style={{ color: 'var(--text-muted)' }}>{t('noDataFound')}</p>
                            ) : (
                                <table>
                                    <thead>
                                        <tr>
                                            <th>{t('timestamp')}</th>
                                            <th>{t('poNumber')}</th>
                                            <th>{t('supplier')}</th>
                                            <th>{t('action')}</th>
                                            <th>{t('description')}</th>
                                            <th>{t('performedBy')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredFullAuditLogs.map((log, idx) => (
                                            <tr key={log.id || idx}>
                                                <td>{log.timestamp ? new Date(log.timestamp).toLocaleString() : '-'}</td>
                                                <td style={{ fontWeight: 700 }}>{log.purchase_orders?.po_number || '-'}</td>
                                                <td>{formatSupplierDisplay(log.purchase_orders?.supplier_name, log.purchase_orders?.company_name)}</td>
                                                <td>{log.action || '-'}</td>
                                                <td>{log.description || '-'}</td>
                                                <td>{log.users?.name || log.users?.email || '-'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>

                        <div style={{ padding: '0.9rem 1.25rem', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', background: 'var(--input-bg)' }}>
                            <button onClick={() => setShowFullAuditModal(false)} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>{t('close')}</button>
                        </div>
                    </div>
                </div>
            )}

            {emailModalPo && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1160, padding: '1.5rem' }}>
                    <div className="card" style={{ width: '700px', maxWidth: '100%', display: 'flex', flexDirection: 'column', maxHeight: '85vh' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '1rem', borderBottom: '1px solid var(--border)' }}>
                            <h3 style={{ margin: 0 }}>{t('emailPreview')}</h3>
                            <button onClick={() => setEmailModalPo(null)} className="btn btn-ghost" style={{ padding: '0.35rem' }}><X size={20} /></button>
                        </div>

                        <div style={{ overflowY: 'auto', flex: 1, marginBottom: '1rem', border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '1.5rem', backgroundColor: 'white' }}>
                            <div style={{ background: '#f8fafc', padding: '1rem', borderRadius: '0.5rem', border: '1px solid #e2e8f0', color: '#1e293b' }}>
                                <p><strong>To:</strong> {emailModalPo.supplier_email}</p>
                                <p><strong>Subject:</strong> Purchase Order Request - {emailModalPo.po_number}</p>
                                <hr style={{ margin: '1rem 0', border: 'none', borderTop: '1px solid #e2e8f0' }} />
                                <p>Dear {emailModalPo.supplier_name || 'Supplier'},</p>
                                <p>Please find the purchase order details below:</p>
                                <p><strong>PO Number:</strong> {emailModalPo.po_number}</p>
                                <p><strong>Due Date:</strong> {emailModalPo.purchase_due_date ? new Date(emailModalPo.purchase_due_date).toLocaleDateString() : '—'}</p>
                                <p><strong>Total Amount:</strong> Rs. {parseFloat(emailModalPo.total_amount).toLocaleString()}</p>
                                {emailModalPo.special_note && (
                                    <div style={{ padding: '0.75rem', backgroundColor: '#fff', borderLeft: '4px solid #3b82f6', marginTop: '1rem' }}>
                                        <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 600 }}>Special Note:</p>
                                        <p style={{ margin: '0.25rem 0 0' }}>{emailModalPo.special_note}</p>
                                    </div>
                                )}
                                <p style={{ marginTop: '1.5rem' }}>Best Regards,<br />Roots Education Center</p>
                            </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                            <button type="button" className="btn btn-ghost" onClick={() => setEmailModalPo(null)} disabled={sendingFromModal}>{t('cancel')}</button>
                            <button type="button" className="btn btn-primary" onClick={handleConfirmSendEmail} disabled={sendingFromModal}>
                                {sendingFromModal ? t('loading') + '...' : t('sendEmail')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PurchaseManagement;
