import React, { useEffect, useState } from 'react';
import { userAPI } from '../api';
import { UserPlus, Search, Edit2, Trash2, Shield, Download, FileText, Users as UsersIcon, Activity, AlertCircle, History, X, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { exportToCSV, exportToPDF } from '../utils/exportUtils';

const UserList = () => {
    const { permissions, fetchMyPermissions, user } = useAuth();
    const { t } = usePreferences();
    const isAdmin = user?.role === 'Admin';
    const isStoreManager = user?.role === 'Store Manager';
    const isDepartmentHead = user?.role === 'Department Head';
    const isDepartmentStaff = user?.role === 'Department Staff';
    const canChangeDepartmentFilter = isAdmin || isStoreManager;
    
    const [users, setUsers] = useState([]);
    const [stats, setStats] = useState({ totalUsers: 0, activeSessions: 0, auditLogCount: 0 });
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState({ role: '', department: '' });
    const [searchTerm, setSearchTerm] = useState('');
    const [departments, setDepartments] = useState([]);
    const [departmentsLoading, setDepartmentsLoading] = useState(true);
    const [showAudit, setShowAudit] = useState(false);
    const [auditLogs, setAuditLogs] = useState([]);
    const [auditLoading, setAuditLoading] = useState(false);
    const [auditSearch, setAuditSearch] = useState('');
    const [selectedUser, setSelectedUser] = useState(null);
    const [showUserDetails, setShowUserDetails] = useState(false);
    const [credentialPassword, setCredentialPassword] = useState('');
    const [sendingCredentials, setSendingCredentials] = useState(false);

    const getApiErrorMessage = (error, fallbackText) => {
        const responseData = error?.response?.data;
        if (responseData?.error) return responseData.error;
        if (Array.isArray(responseData?.errors) && responseData.errors.length > 0) {
            return responseData.errors[0]?.msg || fallbackText;
        }
        return fallbackText;
    };

    useEffect(() => {
        fetchData();
        if (fetchMyPermissions) fetchMyPermissions();
    }, [filter]);

    const fetchDepartments = async () => {
        try {
            const response = await userAPI.getDepartments();
            const payload = response?.data?.data ?? response?.data ?? [];
            setDepartments(Array.isArray(payload) ? payload : []);
        } catch (error) {
            console.error('Failed to fetch departments:', error);
            setDepartments([]);
        } finally {
            setDepartmentsLoading(false);
        }
    };

    useEffect(() => {
        fetchDepartments();
    }, []);

    const fetchData = async () => {
        try {
            const [usersRes, statsRes] = await Promise.all([
                userAPI.getAll(filter),
                userAPI.getStats()
            ]);
            setUsers(usersRes.data);
            setStats(statsRes.data);
        } catch (error) {
            toast.error(t('operationFailed'));
        } finally {
            setLoading(false);
        }
    };

    const fetchAuditLogs = async () => {
        setAuditLoading(true);
        try {
            const { data } = await userAPI.getAuditLogs();
            setAuditLogs(data || []);
        } catch (error) {
            toast.error(error?.response?.data?.error || t('operationFailed'));
        } finally {
            setAuditLoading(false);
        }
    };

    const handleAuditExportCSV = () => {
        try {
            const exportData = auditLogs.map(log => ({
                Timestamp: new Date(log.timestamp).toLocaleString(),
                Action: log.action_type,
                Description: log.description,
                Performed_By: log.users?.username || 'System'
            }));
            exportToCSV(exportData, 'User_Audit_Logs', t('userManagementAuditReport'));
            toast.success(t('exportCsv') + ' ' + t('approved'));
        } catch (error) {
            toast.error(t('operationFailed'));
        }
    };

    const handleAuditExportPDF = () => {
        try {
            const pdfData = auditLogs.map(log => ({
                Timestamp: new Date(log.timestamp).toLocaleString(),
                Action: log.action_type,
                Description: log.description,
                Performed_By: log.users?.username || 'System'
            }));
            exportToPDF(pdfData, 'User_Audit_Logs', t('userManagementAuditReport'));
            toast.success(t('exportPdf') + ' ' + t('approved'));
        } catch (error) {
            toast.error(t('operationFailed'));
        }
    };

    useEffect(() => {
        if (showAudit) fetchAuditLogs();
    }, [showAudit]);

    const handleDelete = async (u) => {
        const normalizedStatus = String(u?.status || '').trim().toLowerCase();
        const isActive = normalizedStatus === 'active';
        const isInactiveOrDeactivated = normalizedStatus === 'inactive' || normalizedStatus === 'deactivated';

        if (isActive) {
            toast.error(t('cannotDeleteActiveUser'));
            return;
        }

        if (!isInactiveOrDeactivated) {
            toast.error(t('operationFailed'));
            return;
        }

        if (window.confirm(t('confirmPermanentDelete'))) {
            try {
                await userAPI.delete(u.id);
                toast.success(t('userPermanentlyRemoved'));
                fetchData();
            } catch (error) {
                const apiError = error?.response?.data?.error;
                toast.error(apiError ? t(apiError) : t('operationFailed'));
            }
        }
    };

    const handleExportCSV = () => {
        try {
            exportToCSV(users, 'User_List', t('userManagement').toUpperCase() + ' REPORT');
            toast.success(t('exportCsv') + ' ' + t('approved'));
        } catch (error) {
            toast.error(t('operationFailed'));
        }
    };

    const handleExportPDF = () => {
        try {
            const pdfData = users.map(u => ({
                Name: u.name,
                Username: u.username,
                Email: u.email,
                Role: u.role,
                Department: u.department || 'N/A',
                Status: u.status
            }));
            exportToPDF(pdfData, 'User_List', t('userManagement').toUpperCase() + ' REPORT');
            toast.success(t('exportPdf') + ' ' + t('approved'));
        } catch (error) {
            toast.error(t('operationFailed'));
        }
    };

    const handleSendCredentialsEmail = async () => {
        if (!selectedUser?.id) return;
        if (!credentialPassword.trim()) {
            toast.error(t('passwordRequiredForEmail'));
            return;
        }

        setSendingCredentials(true);
        try {
            await userAPI.sendCredentialsEmail(selectedUser.id, { password: credentialPassword });
            toast.success(t('userCredentialsEmailSent'));
            setCredentialPassword('');
        } catch (error) {
            toast.error(getApiErrorMessage(error, t('operationFailed')));
        } finally {
            setSendingCredentials(false);
        }
    };

    const canCreate = permissions?.can_create || false;
    const canDelete = permissions?.can_delete || false;
    const canUpdate = permissions?.can_update || false;

    const activeCount = users.filter(u => u.status === 'Active').length;
    const inactiveCount = users.filter(u => u.status === 'Inactive').length;

    const filteredUsers = users.filter(u =>
        u.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        u.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        u.username?.toLowerCase().includes(searchTerm.toLowerCase())
    );

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
                <div>
                    <h1 style={{ fontSize: '1.875rem', fontWeight: 700 }}>{t('userManagement')}</h1>
                    <p style={{ color: 'var(--text-muted)' }}>{t('userManagementSubtitle')}</p>
                </div>
                <div style={{ display: 'flex', gap: '0.75rem' }}>
                    <button onClick={handleExportCSV} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>
                        <Download size={20} />
                        CSV
                    </button>
                    <button onClick={handleExportPDF} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>
                        <FileText size={20} />
                        PDF
                    </button>
                    {isAdmin && (
                        <button onClick={() => setShowAudit(true)} className="btn btn-ghost" style={{ border: '1px solid var(--border)', color: 'var(--accent)' }}>
                            <History size={20} />
                            {t('auditHistory')}
                        </button>
                    )}
                    {canCreate && (
                        <Link to="/users/new" className="btn btn-primary">
                            <UserPlus size={20} />
                            {t('addNewUser')}
                        </Link>
                    )}
                </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1.5rem', marginBottom: '2.5rem' }}>
                <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', borderLeft: '4px solid #3b82f6' }}>
                    <div style={{ backgroundColor: '#eff6ff', padding: '0.75rem', borderRadius: '0.75rem', color: '#3b82f6' }}>
                        <UsersIcon size={24} />
                    </div>
                    <div>
                        <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('totalStaff')}</p>
                        <h3 style={{ fontSize: '1.5rem', fontWeight: 800 }}>{loading ? '...' : users.length}</h3>
                    </div>
                </div>
                <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', borderLeft: '4px solid #10b981' }}>
                    <div style={{ backgroundColor: '#ecfdf5', padding: '0.75rem', borderRadius: '0.75rem', color: '#10b981' }}>
                        <Activity size={24} />
                    </div>
                    <div>
                        <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('activeNow')}</p>
                        <h3 style={{ fontSize: '1.5rem', fontWeight: 800 }}>{loading ? '...' : activeCount}</h3>
                    </div>
                </div>
                <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', borderLeft: '4px solid #f59e0b' }}>
                    <div style={{ backgroundColor: '#fffbeb', padding: '0.75rem', borderRadius: '0.75rem', color: '#f59e0b' }}>
                        <AlertCircle size={24} />
                    </div>
                    <div>
                        <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('inactiveUsers')}</p>
                        <h3 style={{ fontSize: '1.5rem', fontWeight: 800 }}>{loading ? '...' : inactiveCount}</h3>
                    </div>
                </div>
                <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', borderLeft: '4px solid #8b5cf6' }}>
                    <div style={{ backgroundColor: '#f5f3ff', padding: '0.75rem', borderRadius: '0.75rem', color: '#8b5cf6' }}>
                        <Shield size={24} />
                    </div>
                    <div>
                        <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('systemRoles')}</p>
                        <h3 style={{ fontSize: '1.5rem', fontWeight: 800 }}>{loading ? '...' : stats.rolesDefined}</h3>
                    </div>
                </div>
            </div>

            <div className="card" style={{ marginBottom: '2rem' }}>
                <div style={{ display: 'flex', gap: '1rem' }}>
                    <div style={{ flex: 1, position: 'relative' }}>
                        <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={18} />
                        <input
                            type="text"
                            className="input"
                            style={{ paddingLeft: '2.5rem' }}
                            placeholder={t('searchUsersPlaceholder')}
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                    <select className="input" style={{ width: '200px' }} onChange={(e) => setFilter({ ...filter, role: e.target.value })}>
                        <option value="">{t('allRoles')}</option>
                        <option value="Admin">Admin</option>
                        <option value="Store Manager">Store Manager</option>
                        <option value="Department Staff">Department Staff</option>
                        <option value="Department Head">Department Head</option>
                    </select>
                    {canChangeDepartmentFilter && (
                        <select className="input" style={{ width: '200px' }} onChange={(e) => setFilter({ ...filter, department: e.target.value })}>
                            <option value="">{t('allDepartments') || 'All Departments'}</option>
                            {departmentsLoading ? (
                                <option disabled>{t('loading')}...</option>
                            ) : (
                                departments.map((dept) => (
                                    <option key={dept} value={dept}>
                                        {dept}
                                    </option>
                                ))
                            )}
                        </select>
                    )}
                </div>
            </div>

            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                {loading ? (
                    <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('loading')}...</div>
                ) : (
                    <table>
                        <thead>
                            <tr>
                                <th>{t('user')}</th>
                                <th>{t('username')}</th>
                                <th>{t('role')}</th>
                                <th>{t('department')}</th>
                                <th>{t('status')}</th>
                                <th style={{ textAlign: 'right' }}>{t('actions')}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredUsers.length === 0 ? (
                                <tr>
                                    <td colSpan={6} style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>{t('noDataFound')}</td>
                                </tr>
                            ) : (
                                filteredUsers.map((u) => (
                                    <tr key={u.id}>
                                        <td>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                                <div style={{ width: '30px', height: '30px', borderRadius: '50%', backgroundColor: 'var(--accent)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.8rem' }}>
                                                    {u.name.charAt(0).toUpperCase()}
                                                </div>
                                                <div>
                                                    <div style={{ fontWeight: 600 }}>{u.name}</div>
                                                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{u.email}</div>
                                                </div>
                                            </div>
                                        </td>
                                        <td>{u.username}</td>
                                        <td>
                                            <span style={{ padding: '0.25rem 0.5rem', borderRadius: '1rem', backgroundColor: 'var(--input-bg)', fontSize: '0.75rem', fontWeight: 600 }}>
                                                {u.role}
                                            </span>
                                        </td>
                                        <td>{u.department || '-'}</td>
                                        <td>
                                            <span style={{
                                                padding: '0.25rem 0.75rem',
                                                borderRadius: '1rem',
                                                fontSize: '0.75rem',
                                                fontWeight: 700,
                                                backgroundColor: u.status === 'Active' ? '#ecfdf5' : '#fef2f2',
                                                color: u.status === 'Active' ? '#10b981' : '#ef4444'
                                            }}>
                                                {u.status}
                                            </span>
                                        </td>
                                        <td style={{ textAlign: 'right' }}>
                                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                                                {canUpdate && (
                                                    <Link to={`/users/edit/${u.id}`} className="btn btn-ghost" style={{ padding: '0.4rem' }}>
                                                        <Edit2 size={16} />
                                                    </Link>
                                                )}
                                                {canDelete && (
                                                    <button
                                                        onClick={() => handleDelete(u)}
                                                        className="btn btn-ghost"
                                                        style={{
                                                            padding: '0.4rem',
                                                            color: 'var(--danger)',
                                                            opacity: u.status === 'Active' ? 0.45 : 1,
                                                            cursor: u.status === 'Active' ? 'not-allowed' : 'pointer'
                                                        }}
                                                        disabled={u.status === 'Active'}
                                                        title={u.status === 'Active' ? t('cannotDeleteActiveUser') : t('delete')}
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                )}
            </div>

            {showAudit && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
                    <div className="card" style={{ width: '900px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 0 }}>
                        <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <History size={20} color="var(--accent)" />
                                <h2 style={{ margin: 0, fontSize: '1.25rem' }}>{t('userManagementAuditReport')}</h2>
                            </div>
                            <button onClick={() => setShowAudit(false)} className="btn btn-ghost" style={{ padding: '0.4rem' }}>
                                <X size={24} />
                            </button>
                        </div>
                        <div style={{ padding: '1rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
                            <div style={{ flex: 1, position: 'relative' }}>
                                <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} size={16} />
                                <input
                                    type="text"
                                    className="input"
                                    style={{ paddingLeft: '2.5rem' }}
                                    placeholder={t('searchPoPlaceholder')}
                                    value={auditSearch}
                                    onChange={(e) => setAuditSearch(e.target.value)}
                                />
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                <button onClick={handleAuditExportCSV} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>
                                    <Download size={18} />
                                    CSV
                                </button>
                                <button onClick={handleAuditExportPDF} className="btn btn-ghost" style={{ border: '1px solid var(--border)' }}>
                                    <FileText size={18} />
                                    PDF
                                </button>
                            </div>
                        </div>
                        <div style={{ flex: 1, overflowY: 'auto' }}>
                            {auditLoading ? (
                                <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('loading')}...</div>
                            ) : (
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
                                        {auditLogs.filter(log =>
                                            log.action_type?.toLowerCase().includes(auditSearch.toLowerCase()) ||
                                            log.description?.toLowerCase().includes(auditSearch.toLowerCase())
                                        ).map((log, idx) => (
                                            <tr key={idx}>
                                                <td style={{ whiteSpace: 'nowrap', fontSize: '0.85rem' }}>{new Date(log.timestamp).toLocaleString()}</td>
                                                <td>
                                                    <span style={{
                                                        padding: '0.2rem 0.5rem',
                                                        borderRadius: '0.25rem',
                                                        fontSize: '0.7rem',
                                                        fontWeight: 700,
                                                        backgroundColor: 'var(--input-bg)'
                                                    }}>
                                                        {log.action_type}
                                                    </span>
                                                </td>
                                                <td style={{ fontSize: '0.85rem' }}>{log.description}</td>
                                                <td style={{ fontSize: '0.85rem', fontWeight: 600 }}>{log.users?.username || 'System'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {showUserDetails && selectedUser && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '1rem' }}>
                    <div className="card" style={{ width: '620px', maxWidth: '100%', padding: 0, display: 'flex', flexDirection: 'column' }}>
                        <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <h2 style={{ margin: 0, fontSize: '1.2rem' }}>{t('userDetails')}</h2>
                            <button
                                onClick={() => {
                                    setShowUserDetails(false);
                                    setSelectedUser(null);
                                    setCredentialPassword('');
                                }}
                                className="btn btn-ghost"
                                style={{ padding: '0.4rem' }}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div style={{ padding: '1.25rem', display: 'grid', gap: '0.75rem' }}>
                            <div><strong>{t('name')}:</strong> {selectedUser.name || '-'}</div>
                            <div><strong>{t('username')}:</strong> {selectedUser.username || '-'}</div>
                            <div><strong>{t('email')}:</strong> {selectedUser.email || '-'}</div>
                            <div><strong>{t('department')}:</strong> {selectedUser.department || '-'}</div>
                            <div><strong>{t('role')}:</strong> {selectedUser.role || '-'}</div>

                            <div style={{ marginTop: '0.5rem' }}>
                                <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('password')}</label>
                                <input
                                    type="password"
                                    className="input"
                                    placeholder={t('enterPasswordForPrivateEmail')}
                                    value={credentialPassword}
                                    onChange={(e) => setCredentialPassword(e.target.value)}
                                />
                            </div>

                            <div style={{ backgroundColor: '#fff7ed', border: '1px solid #fed7aa', color: '#9a3412', padding: '0.75rem', borderRadius: '0.5rem', fontSize: '0.85rem' }}>
                                {t('privateCredentialsWarning')}
                            </div>
                        </div>

                        <div style={{ padding: '1.25rem', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                            <button
                                type="button"
                                className="btn btn-ghost"
                                onClick={() => {
                                    setShowUserDetails(false);
                                    setSelectedUser(null);
                                    setCredentialPassword('');
                                }}
                            >
                                {t('close')}
                            </button>
                            {canUpdate ? (
                                <button
                                    type="button"
                                    className="btn btn-primary"
                                    onClick={handleSendCredentialsEmail}
                                    disabled={sendingCredentials}
                                >
                                    <Send size={16} />
                                    {sendingCredentials ? `${t('loading')}` : t('sendEmail')}
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    className="btn btn-ghost"
                                    disabled
                                    title={t('noPermissionToSendCredentials')}
                                >
                                    <Send size={16} />
                                    {t('sendEmail')}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default UserList;
