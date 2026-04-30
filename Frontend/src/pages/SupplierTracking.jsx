import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileText, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { usePreferences } from '../context/PreferencesContext';
import { exportToCSV, exportToPDF } from '../utils/exportUtils';
import { supplierTrackingAPI } from '../supplierTrackingApi';

const formatDateTime = (value) => {
    if (!value) return '-';
    const dt = new Date(value);
    if (Number.isNaN(dt.getTime())) return '-';
    return dt.toLocaleString();
};

const SupplierTracking = () => {
    const { t } = usePreferences();
    const [groupedData, setGroupedData] = useState([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');

    const fetchTrackingData = async () => {
        setLoading(true);
        try {
            const { data } = await supplierTrackingAPI.getAll();
            const grouped = Array.isArray(data?.data?.grouped) ? data.data.grouped : [];
            setGroupedData(grouped);
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchTrackingData();
    }, []);

    const filteredGroups = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return groupedData;

        return groupedData
            .map((group) => ({
                ...group,
                records: (group.records || []).filter((record) => {
                    return [
                        group.supplier_name,
                        group.company_name,
                        group.email,
                        record.purchase_datetime,
                        record.received_datetime,
                        record.delivery_duration,
                        record.po_number,
                        record.supplier_response_status,
                        record.supplier_response_datetime,
                        record.supplier_reject_reason
                    ].some((field) => String(field || '').toLowerCase().includes(q));
                })
            }))
            .filter((group) => group.records.length > 0);
    }, [groupedData, search]);

    const toExportRows = (group) => {
        return (group.records || []).map((record) => ({
            Supplier_Name: group.supplier_name || '-',
            Company_Name: group.company_name || '-',
            Email: group.email || '-',
            Purchase_Date_Time: formatDateTime(record.purchase_datetime),
            Received_Date_Time: formatDateTime(record.received_datetime),
            Delivery_Duration: record.delivery_duration || '-',
            Supplier_Response_Status: record.supplier_response_status || '-',
            Supplier_Response_Time: formatDateTime(record.supplier_response_datetime),
            Reject_Reason: record.supplier_reject_reason || '-'
        }));
    };

    const exportGroupCsv = (group) => {
        try {
            const rows = toExportRows(group);
            if (!rows.length) {
                toast.error(t('noDataFound'));
                return;
            }

            const safeName = String(group.supplier_name || 'supplier').replace(/\s+/g, '_');
            exportToCSV(rows, `Supplier_Tracking_${safeName}`, t('supplierTrackingReportTitle'));
            toast.success(`${t('exportCsv')} ${t('approved')}`);
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    const exportGroupPdf = (group) => {
        try {
            const rows = toExportRows(group);
            if (!rows.length) {
                toast.error(t('noDataFound'));
                return;
            }

            const safeName = String(group.supplier_name || 'supplier').replace(/\s+/g, '_');
            exportToPDF(rows, `Supplier_Tracking_${safeName}`, t('supplierTrackingReportTitle'));
            toast.success(`${t('exportPdf')} ${t('approved')}`);
        } catch {
            toast.error(t('operationFailed'));
        }
    };

    return (
        <div>
            <div style={{ marginBottom: '1.5rem' }}>
                <h1 style={{ fontSize: '1.875rem', fontWeight: 700 }}>{t('supplierTracking')}</h1>
                <p style={{ color: 'var(--text-muted)' }}>
                    {t('supplierTrackingSubtitle')}
                </p>
            </div>

            <div className="card" style={{ marginBottom: '1rem' }}>
                <div style={{ position: 'relative' }}>
                    <Search size={16} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                    <input
                        className="input"
                        style={{ paddingLeft: '2.25rem' }}
                        placeholder={t('supplierTrackingSearchPlaceholder')}
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                    />
                </div>
            </div>

            {loading ? (
                <div className="card">{t('loading')}...</div>
            ) : filteredGroups.length === 0 ? (
                <div className="card">{t('noDataFound')}</div>
            ) : (
                filteredGroups.map((group, idx) => (
                    <div key={`${group.supplier_name}-${group.email}-${idx}`} className="card" style={{ marginBottom: '1rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
                            <div>
                                <h2 style={{ marginBottom: '0.25rem' }}>{group.supplier_name || '-'}</h2>
                                <p style={{ color: 'var(--text-muted)' }}>{group.company_name || '-'} | {group.email || '-'}</p>
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                <button className="btn btn-ghost" onClick={() => exportGroupCsv(group)} style={{ border: '1px solid var(--border)' }}>
                                    <Download size={18} />
                                    {t('exportCsv')}
                                </button>
                                <button className="btn btn-ghost" onClick={() => exportGroupPdf(group)} style={{ border: '1px solid var(--border)' }}>
                                    <FileText size={18} />
                                    {t('exportPdf')}
                                </button>
                            </div>
                        </div>

                        <div style={{ overflowX: 'auto' }}>
                            <table>
                                <thead>
                                    <tr>
                                        <th>{t('supplierName')}</th>
                                        <th>{t('company')}</th>
                                        <th>{t('email')}</th>
                                        <th>{t('purchaseDateTime')}</th>
                                        <th>{t('receivedDateTime')}</th>
                                        <th>{t('deliveryDuration')}</th>
                                        <th>Supplier Response</th>
                                        <th>Response Time</th>
                                        <th>Reject Reason</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {group.records.map((record) => (
                                        <tr key={record.id}>
                                            <td>{group.supplier_name || '-'}</td>
                                            <td>{group.company_name || '-'}</td>
                                            <td>{group.email || '-'}</td>
                                            <td>{formatDateTime(record.purchase_datetime)}</td>
                                            <td>{formatDateTime(record.received_datetime)}</td>
                                            <td>{record.delivery_duration || '-'}</td>
                                            <td>{record.supplier_response_status || '-'}</td>
                                            <td>{formatDateTime(record.supplier_response_datetime)}</td>
                                            <td>{record.supplier_reject_reason || '-'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                ))
            )}
        </div>
    );
};

export default SupplierTracking;
