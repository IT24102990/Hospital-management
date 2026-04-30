import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Download, FileText, Table, Plus, Check, X, Search, History } from 'lucide-react';
import { requestAPI, auditRequestAPI, approvedRequestAPI } from '../api';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { exportToCSV, exportToPDF } from '../utils/exportUtils';
import { canApproveOrReject, canUpdateRequest, statusBadgeStyle, isStockManagerOrAdmin, isDepartmentRole } from '../utils/requestUtils';

const MyDepartmentRequests = () => {
    const { user } = useAuth();
    const { t } = usePreferences();
    const [requests, setRequests] = useState([]);
    const [showOldRequests, setShowOldRequests] = useState(false);
    const [approvedRows, setApprovedRows] = useState([]);
    const [approvedLoading, setApprovedLoading] = useState(false);
    const [approvedSearch, setApprovedSearch] = useState('');
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [showAuditHistory, setShowAuditHistory] = useState(false);
    const [auditRows, setAuditRows] = useState([]);
    const [auditLoading, setAuditLoading] = useState(false);
    const [auditSearch, setAuditSearch] = useState('');
    const [rejectingId, setRejectingId] = useState(null);
    const [rejectReason, setRejectReason] = useState('');
    const [rejectReasonError, setRejectReasonError] = useState('');

    useEffect(() => {
        loadRequests();
    }, []);

    const loadRequests = async () => {
        setLoading(true);
        try {
            const { data } = await requestAPI.getAll();
            setRequests(Array.isArray(data?.data) ? data.data : []);
        } catch {
            toast.error(t('loading') + ' ' + t('stockRequests') + ' failed');
        } finally {
            setLoading(false);
        }
    };


    // Fetch approved requests from approved_requests table
    useEffect(() => {
        if (showOldRequests) {
            setApprovedLoading(true);
            approvedRequestAPI.getAll()
                .then(res => {
                    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
                    setApprovedRows(rows);
                    if (rows.length === 0) {
                        toast(t('noDataFound'), { icon: 'ℹ️' });
                    }
                })
                .catch((err) => {
                    const msg = err?.response?.data?.error || err?.message || t('noDataFound');
                    console.error('[Old Requests] Error:', err);
                    toast.error(msg);
                    setApprovedRows([]);
                })
                .finally(() => setApprovedLoading(false));
        }
    }, [showOldRequests, t]);

    // Search/filter + sort by approved_date (latest first)
    const filteredApprovedRows = useMemo(() => {
        let rows = [...approvedRows];
        const q = approvedSearch.trim().toLowerCase();
        if (q) {
            rows = rows.filter(row =>
                String(row.request_id || '').toLowerCase().includes(q) ||
                String(row.status || '').toLowerCase().includes(q) ||
                String(row.department || '').toLowerCase().includes(q) ||
                String(row.requester || '').toLowerCase().includes(q) ||
                String(row.item_name || '').toLowerCase().includes(q) ||
                String(row.type || '').toLowerCase().includes(q) ||
                String(row.approved_by || '').toLowerCase().includes(q)
            );
        }
        // Latest approved date first
        rows.sort((a, b) => {
            const da = new Date(a.approved_date || 0).getTime();
            const db = new Date(b.approved_date || 0).getTime();
            return db - da;
        });
        return rows;
    }, [approvedRows, approvedSearch]);

    // Export for approved requests
    const handleApprovedExportCSV = () => {
        if (filteredApprovedRows.length === 0) {
            toast.error(t('noDataFound'));
            return;
        }
        try {
            const exportData = filteredApprovedRows.map(row => ({
                Request_ID: row.request_id,
                Status: row.status,
                Department: row.department,
                Requester: row.requester,
                Item_Name: row.item_name,
                Type: row.type,
                Quantity: row.quantity,
                Need_Date: row.need_date,
                Created_Date: row.created_date,
                Approved_By: row.approved_by,
                Approved_Date: row.approved_date
            }));
            exportToCSV(exportData, 'Old_Approved_Requests', 'OLD APPROVED REQUESTS');
            toast.success(t('exportCsv') + ' success');
        } catch {
            toast.error(t('exportCsv') + ' error');
        }
    };

    const handleApprovedExportPDF = () => {
        if (filteredApprovedRows.length === 0) {
            toast.error(t('noDataFound'));
            return;
        }
        try {
            const exportData = filteredApprovedRows.map(row => ({
                Request_ID: row.request_id,
                Status: row.status,
                Department: row.department,
                Requester: row.requester,
                Item_Name: row.item_name,
                Type: row.type,
                Quantity: row.quantity,
                Need_Date: row.need_date,
                Created_Date: row.created_date,
                Approved_By: row.approved_by,
                Approved_Date: row.approved_date
            }));
            exportToPDF(exportData, 'Old_Approved_Requests', 'OLD APPROVED REQUESTS');
            toast.success(t('exportPdf') + ' success');
        } catch {
            toast.error(t('exportPdf') + ' error');
        }
    };
    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return requests.filter((r) => {
            const isOwn = String(r.requested_by) === String(user?.id) || String(r.requester?.id) === String(user?.id);
            const isDeptRole = isDepartmentRole(user?.role);
            const isAdminOrManager = isStockManagerOrAdmin(user?.role);

            // Logic for request visibility:
            if (r.status === 'approved') {
                // 1. Admin/Stock Managers: Always HIDE approved from here (they use the "Old Requests" button).
                if (isAdminOrManager) return false;
                // 2. Department Staff/Heads: Show ONLY their own approved requests.
                if (isDeptRole && isOwn) return true;
                return false;
            } else {
                // 3. Pending/Rejected: Show to authorized roles or if it's their own.
                if (!(isDeptRole || isAdminOrManager || isOwn)) return false;
            }

            if (!q) return true;

            return (
                String(r.request_no || '').toLowerCase().includes(q) ||
                String(r.id || '').toLowerCase().includes(q) ||
                String(r.status || '').toLowerCase().includes(q) ||
                String(r.requester?.name || '').toLowerCase().includes(q)
            );
        });
    }, [requests, search, user]);

    const filteredAuditRows = useMemo(() => {
        const q = auditSearch.trim().toLowerCase();
        if (!q) return auditRows;
        return auditRows.filter((row) =>
            String(row.action || '').toLowerCase().includes(q) ||
            String(row.table_name || '').toLowerCase().includes(q) ||
            String(row.record_id || '').toLowerCase().includes(q) ||
            String(row.user?.name || row.user?.username || '').toLowerCase().includes(q)
        );
    }, [auditRows, auditSearch]);

    const exportRows = filtered.map((r) => ({
        Request_ID: r.request_no || r.id,
        Status: r.status,
        Department: r.department || r.department_id || '-',
        Requested_By: r.requester?.name || r.requested_by,
        Reject_Reason: r.reject_reason || '-',
        Item_Count: Array.isArray(r.stock_request_items) ? r.stock_request_items.length : 0,
        Created_At: r.created_at ? new Date(r.created_at).toLocaleString() : '-'
    }));

    const formatRequestItems = (request) => {
        const rows = Array.isArray(request?.stock_request_items) ? request.stock_request_items : [];
        if (rows.length === 0) return '-';

        return rows
            .map((item) => item?.item?.item_name || item?.item?.item_id || 'Unknown item')
            .join(', ');
    };

    const handleApprove = async (id) => {
        try {
            await requestAPI.approve(id);
            toast.success(t('approved'));
            loadRequests();
        } catch (error) {
            toast.error(error?.response?.data?.error || t('approve') + ' error');
        }
    };

    const handleReject = async (id) => {
        setRejectingId(id);
        setRejectReason('');
        setRejectReasonError('');
    };

    const submitReject = async () => {
        if (!rejectReason.trim()) {
            setRejectReasonError(t('requiredField'));
            return;
        }

        setRejectReasonError('');

        try {
            await requestAPI.reject(rejectingId, rejectReason.trim());
            toast.success(t('reject') + ' success');
            setRejectingId(null);
            setRejectReason('');
            setRejectReasonError('');
            loadRequests();
        } catch (error) {
            toast.error(error?.response?.data?.error || t('reject') + ' error');
        }
    };

    const openAuditHistory = async () => {
        setShowAuditHistory(true);
        setAuditLoading(true);
        setAuditSearch('');
        try {
            const response = await auditRequestAPI.getAll();
            const auditData = Array.isArray(response.data?.data) ? response.data.data : Array.isArray(response.data) ? response.data : [];
            setAuditRows(auditData);
        } catch (error) {
            console.error('Audit history error:', error);
            const errorMsg = error?.response?.data?.error || error?.message || t('auditHistory') + ' error';
            toast.error(errorMsg);
            setAuditRows([]);
        } finally {
            setAuditLoading(false);
        }
    };

    const handleAuditExportCSV = () => {
        if (auditRows.length === 0) {
            toast.error(t('noDataFound'));
            return;
        }
        try {
            const exportData = filteredAuditRows.map((row) => ({
                Timestamp: row.timestamp ? new Date(row.timestamp).toLocaleString() : '-',
                Action: row.action,
                Table: row.table_name,
                Record_ID: row.record_id,
                User: row.user?.name || row.user?.username || row.user_id || '-'
            }));
            exportToCSV(exportData, 'Request_Audit_History', 'REQUEST AUDIT HISTORY');
            toast.success(t('exportCsv') + ' success');
        } catch {
            toast.error(t('exportCsv') + ' error');
        }
    };

    const handleAuditExportPDF = () => {
        if (auditRows.length === 0) {
            toast.error(t('noDataFound'));
            return;
        }
        try {
            const exportData = filteredAuditRows.map((row) => ({
                Timestamp: row.timestamp ? new Date(row.timestamp).toLocaleString() : '-',
                Action: row.action,
                Table: row.table_name,
                Record_ID: row.record_id,
                User: row.user?.name || row.user?.username || row.user_id || '-'
            }));
            exportToPDF(exportData, 'Request_Audit_History', 'REQUEST AUDIT HISTORY');
            toast.success(t('exportPdf') + ' success');
        } catch {
            toast.error(t('exportPdf') + ' error');
        }
    };


    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', gap: '1rem', flexWrap: 'wrap' }}>
                <div>
                    <h1 style={{ fontSize: '1.75rem', marginBottom: '0.2rem' }}>{t('stockRequests')}</h1>
                    <p style={{ color: 'var(--text-muted)' }}>{t('trackRequestsSubtitle')}</p>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <Link to="/stock-requests/create" className="btn btn-primary">
                        <Plus size={18} /> {t('newRequest')}
                    </Link>
                    <button className="btn btn-ghost" onClick={() => exportToCSV(exportRows, 'Stock_Requests', 'STOCK REQUESTS')}>
                        <Download size={16} /> CSV
                    </button>
                    <button className="btn btn-ghost" onClick={() => exportToPDF(exportRows, 'Stock_Requests', 'STOCK REQUESTS')}>
                        <FileText size={16} /> PDF
                    </button>
                    {isStockManagerOrAdmin(user?.role) && (
                        <button className="btn btn-ghost" onClick={() => setShowOldRequests(true)} style={{ border: '1px solid var(--border)', color: 'var(--accent)' }}>
                            {t('oldRequests')}
                        </button>
                    )}
                    {user?.role === 'Admin' && (
                        <button className="btn btn-ghost" onClick={openAuditHistory} style={{ border: '1px solid var(--border)', color: 'var(--accent)' }}>
                            <History size={20} /> {t('auditHistory')}
                        </button>
                    )}
                </div>
            </div>

            <div className="card" style={{ marginBottom: '1rem' }}>
                <div style={{ position: 'relative', maxWidth: '380px' }}>
                    <Search size={16} style={{ position: 'absolute', top: '50%', left: '0.75rem', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                    <input
                        className="input"
                        style={{ paddingLeft: '2.25rem' }}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder={t('searchRequestsPlaceholder')}
                    />
                </div>
            </div>


            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <table>
                    <thead>
                        <tr>
                            <th>{t('requestId')}</th>
                            <th>{t('status')}</th>
                            <th>{t('department')}</th>
                            <th>{t('requester')}</th>
                            <th>{t('items')}</th>
                            <th>{t('created')}</th>
                            <th style={{ textAlign: 'right' }}>{t('actions')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr><td colSpan={7} style={{ textAlign: 'center' }}>{t('loading')}</td></tr>
                        ) : filtered.length === 0 ? (
                            <tr><td colSpan={7} style={{ textAlign: 'center' }}>{t('noItemsFound')}</td></tr>
                        ) : filtered.map((request) => (
                            <tr key={request.id}>
                                <td>{request.request_no || `${request.id.slice(0, 8)}...`}</td>
                                <td>
                                    <span className="badge" style={statusBadgeStyle(request.status)}>{request.status_label || request.status}</span>
                                </td>
                                <td>{request.department || request.department_id || '-'}</td>
                                <td>{request.requester?.name || '-'}</td>
                                <td style={{ maxWidth: '260px' }} title={formatRequestItems(request)}>
                                    <span style={{ display: 'inline-block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {formatRequestItems(request)}
                                    </span>
                                </td>
                                <td>{request.created_at ? new Date(request.created_at).toLocaleString() : '-'}</td>
                                <td style={{ textAlign: 'right' }}>
                                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.35rem', flexWrap: 'wrap' }}>
                                        <Link to={`/stock-requests/${request.id}`} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>{t('viewProfile')}</Link>

                                        {canUpdateRequest(user?.role, request) && (
                                            <Link to={`/stock-requests/${request.id}`} className="btn btn-ghost" style={{ color: 'var(--accent)', border: '1px solid var(--border)' }}>
                                                {String(request.status || '').toLowerCase() === 'rejected' ? t('resubmit') : t('edit')}
                                            </Link>
                                        )}

                                        {/* Approve/Reject buttons removed from management view */}

                                        {/* Rejected requests are now edited/resubmitted from details page only */}
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {/* Old Requests Modal - now uses approved_requests table */}
            {showOldRequests && (
                <div style={{
                    position: 'fixed',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    backgroundColor: 'rgba(0,0,0,0.5)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 1000,
                    padding: '2rem'
                }}>
                    <div className="card" style={{ width: '1100px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden' }}>
                        <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                                <h2 style={{ fontSize: '1.25rem', fontWeight: 700 }}>{t('oldApprovedRequests')}</h2>
                                <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>{t('approvedRequestsSubtitle')}</p>
                            </div>
                            <button onClick={() => setShowOldRequests(false)} className="btn btn-ghost" style={{ padding: '0.5rem' }}>
                                <X size={24} />
                            </button>
                        </div>
                        <div style={{ padding: '1rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
                            <div style={{ position: 'relative', flex: 1 }}>
                                <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                                <input
                                    type="text"
                                    className="input"
                                    style={{ paddingLeft: '2.5rem' }}
                                    placeholder={t('searchByAnyField')}
                                    value={approvedSearch}
                                    onChange={(e) => setApprovedSearch(e.target.value)}
                                />
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                <button onClick={handleApprovedExportCSV} className="btn btn-ghost" style={{ border: '1px solid var(--border)', fontSize: '0.8rem' }} title="Download CSV">
                                    <Download size={16} />
                                    CSV
                                </button>
                                <button onClick={handleApprovedExportPDF} className="btn btn-ghost" style={{ border: '1px solid var(--border)', fontSize: '0.8rem' }} title="Download PDF">
                                    <FileText size={16} />
                                    PDF
                                </button>
                            </div>
                        </div>
                        <div style={{ flex: 1, overflowY: 'auto', padding: '1rem' }}>
                            {approvedLoading ? (
                                <div style={{ textAlign: 'center', padding: '2rem' }}>{t('loading')}</div>
                            ) : (
                                <table>
                                    <thead>
                                        <tr>
                                            <th>{t('requestId')}</th>
                                            <th>{t('status')}</th>
                                            <th>{t('department')}</th>
                                            <th>{t('requester')}</th>
                                            <th>{t('itemName')}</th>
                                            <th>{t('type')}</th>
                                            <th>{t('quantity')}</th>
                                            <th>{t('needDate')}</th>
                                            <th>{t('created')}</th>
                                            <th>{t('approvedBy')}</th>
                                            <th>{t('approvedDate')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredApprovedRows.length === 0 ? (
                                            <tr><td colSpan={11} style={{ textAlign: 'center' }}>{t('noItemsFound')}</td></tr>
                                        ) : filteredApprovedRows.map((row) => (
                                            <tr key={row.request_id}>
                                                <td>{row.request_id}</td>
                                                <td>{row.status}</td>
                                                <td>{row.department}</td>
                                                <td>{row.requester}</td>
                                                <td>{row.item_name}</td>
                                                <td>{row.type}</td>
                                                <td>{row.quantity}</td>
                                                <td>{row.need_date}</td>
                                                <td>{row.created_date ? new Date(row.created_date).toLocaleString() : '-'}</td>
                                                <td>{row.approved_by}</td>
                                                <td>{row.approved_date ? new Date(row.approved_date).toLocaleString() : '-'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {showAuditHistory && (
                <div style={{
                    position: 'fixed',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    backgroundColor: 'rgba(0,0,0,0.5)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 1000,
                    padding: '2rem'
                }}>
                    <div className="card" style={{ width: '1000px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden' }}>
                        <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                                <h2 style={{ fontSize: '1.25rem', fontWeight: 700 }}>{t('requestAuditHistory')}</h2>
                                <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>{t('activityLogsSubtitle')}</p>
                            </div>
                            <button onClick={() => setShowAuditHistory(false)} className="btn btn-ghost" style={{ padding: '0.5rem' }}>
                                <X size={24} />
                            </button>
                        </div>

                        <div style={{ padding: '1rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
                            <div style={{ position: 'relative', flex: 1 }}>
                                <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                                <input
                                    type="text"
                                    className="input"
                                    style={{ paddingLeft: '2.5rem' }}
                                    placeholder={t('searchLogsPlaceholder')}
                                    value={auditSearch}
                                    onChange={(e) => setAuditSearch(e.target.value)}
                                />
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                <button onClick={handleAuditExportCSV} className="btn btn-ghost" style={{ border: '1px solid var(--border)', fontSize: '0.8rem' }} title="Download CSV">
                                    <Download size={16} />
                                    CSV
                                </button>
                                <button onClick={handleAuditExportPDF} className="btn btn-ghost" style={{ border: '1px solid var(--border)', fontSize: '0.8rem' }} title="Download PDF">
                                    <FileText size={16} />
                                    PDF
                                </button>
                            </div>
                        </div>

                        <div style={{ flex: 1, overflowY: 'auto', padding: '1rem' }}>
                            {auditLoading ? (
                                <div style={{ textAlign: 'center', padding: '2rem' }}>{t('loading')}...</div>
                            ) : (
                                <table>
                                    <thead>
                                        <tr>
                                            <th>{t('timestamp')}</th>
                                            <th>{t('action')}</th>
                                            <th>{t('table')}</th>
                                            <th>{t('recordId')}</th>
                                            <th>{t('user')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredAuditRows.length === 0 ? (
                                            <tr><td colSpan={5} style={{ textAlign: 'center' }}>{t('noDataFound')}</td></tr>
                                        ) : filteredAuditRows.map((row) => (
                                            <tr key={row.id}>
                                                <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>{row.timestamp ? new Date(row.timestamp).toLocaleString() : '-'}</td>
                                                <td>
                                                    <span style={{
                                                        fontWeight: 700,
                                                        fontSize: '0.65rem',
                                                        color: String(row.action || '').includes('delete') ? 'var(--danger)' : String(row.action || '').includes('create') ? 'var(--success)' : 'var(--accent)',
                                                        border: '1px solid currentColor',
                                                        padding: '0.1rem 0.4rem',
                                                        borderRadius: '4px'
                                                    }}>
                                                        {row.action}
                                                    </span>
                                                </td>
                                                <td>{row.table_name}</td>
                                                <td>{row.record_id ? `${String(row.record_id).slice(0, 8)}...` : '-'}</td>
                                                <td style={{ fontWeight: 600, fontSize: '0.85rem' }}>{row.user?.name || row.user?.username || '-'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {rejectingId && (
                <div style={{
                    position: 'fixed',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    backgroundColor: 'rgba(0,0,0,0.5)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 1000,
                    padding: '1rem'
                }}>
                    <div className="card" style={{ width: '100%', maxWidth: '500px' }}>
                        <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.5rem' }}>{t('reject')} {t('stockRequest')}</h2>
                        <p style={{ color: 'var(--text-muted)', marginBottom: '1rem' }}>{t('reason')}:</p>

                        <textarea
                            className={`input ${rejectReasonError ? 'input-error' : ''}`}
                            placeholder={t('reason')}
                            value={rejectReason}
                            onChange={(e) => {
                                setRejectReason(e.target.value);
                                if (rejectReasonError) setRejectReasonError('');
                            }}
                            style={{ minHeight: '100px', marginBottom: '1rem', resize: 'vertical' }}
                        />
                        {rejectReasonError && <p className="field-error">{rejectReasonError}</p>}

                        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                            <button
                                className="btn btn-ghost"
                                onClick={() => {
                                    setRejectingId(null);
                                    setRejectReason('');
                                    setRejectReasonError('');
                                }}
                            >
                                {t('cancel')}
                            </button>
                            <button
                                className="btn btn-primary"
                                style={{ backgroundColor: '#991b1b' }}
                                onClick={submitReject}
                            >
                                {t('reject')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default MyDepartmentRequests;
