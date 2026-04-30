import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Download, FileText, Search, Table } from 'lucide-react';
import { auditRequestAPI } from '../api';
import { exportToCSV, exportToPDF } from '../utils/exportUtils';

const AuditRequestHistory = () => {
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');

    useEffect(() => {
        loadAuditRows();
    }, []);

    const loadAuditRows = async () => {
        setLoading(true);
        try {
            const response = await auditRequestAPI.getAll();
            const auditData = Array.isArray(response.data?.data) ? response.data.data : Array.isArray(response.data) ? response.data : [];
            setRows(auditData);
        } catch (error) {
            console.error('Audit history error:', error);
            const errorMsg = error?.response?.data?.error || error?.message || 'Failed to load request audit history';
            toast.error(errorMsg);
            setRows([]);
        } finally {
            setLoading(false);
        }
    };

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return rows;

        return rows.filter((row) =>
            String(row.action || '').toLowerCase().includes(q) ||
            String(row.table_name || '').toLowerCase().includes(q) ||
            String(row.record_id || '').toLowerCase().includes(q) ||
            String(row.user?.name || row.user?.username || '').toLowerCase().includes(q)
        );
    }, [rows, search]);

    const exportRows = filtered.map((row) => ({
        Audit_ID: row.id,
        Action: row.action,
        Table_Name: row.table_name,
        Record_ID: row.record_id,
        User: row.user?.name || row.user?.username || row.user_id || '-',
        Timestamp: row.timestamp ? new Date(row.timestamp).toLocaleString() : '-'
    }));

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '1rem', flexWrap: 'wrap' }}>
                <div>
                    <h1 style={{ fontSize: '1.7rem' }}>Request Audit History</h1>
                    <p style={{ color: 'var(--text-muted)' }}>Immutable request activity logs</p>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button className="btn btn-ghost" onClick={() => exportToCSV(exportRows, 'Request_Audit_History', 'REQUEST AUDIT HISTORY')}>
                        <Download size={16} /> CSV
                    </button>
                    <button className="btn btn-ghost" onClick={() => exportToPDF(exportRows, 'Request_Audit_History', 'REQUEST AUDIT HISTORY')}>
                        <FileText size={16} /> PDF
                    </button>
                </div>
            </div>

            <div className="card" style={{ marginBottom: '1rem' }}>
                <div style={{ position: 'relative', maxWidth: '380px' }}>
                    <Search size={16} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                    <input
                        className="input"
                        style={{ paddingLeft: '2.2rem' }}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search by action, table, record, user"
                    />
                </div>
            </div>

            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <table>
                    <thead>
                        <tr>
                            <th>ID</th>
                            <th>Action</th>
                            <th>Table</th>
                            <th>Record ID</th>
                            <th>User</th>
                            <th>Timestamp</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr><td colSpan={6} style={{ textAlign: 'center' }}>Loading...</td></tr>
                        ) : filtered.length === 0 ? (
                            <tr><td colSpan={6} style={{ textAlign: 'center' }}>No audit logs found</td></tr>
                        ) : filtered.map((row) => (
                            <tr key={row.id}>
                                <td>{row.id}</td>
                                <td>{row.action}</td>
                                <td>{row.table_name}</td>
                                <td>{row.record_id ? `${String(row.record_id).slice(0, 8)}...` : '-'}</td>
                                <td>{row.user?.name || row.user?.username || '-'}</td>
                                <td>{row.timestamp ? new Date(row.timestamp).toLocaleString() : '-'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export default AuditRequestHistory;
