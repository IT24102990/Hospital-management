import React, { useEffect, useState } from 'react';
import { permissionAPI } from '../api';
import { Shield, Save, Trash2, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import { isBlank, mapApiErrorsToFields } from '../utils/formValidation';
import { usePreferences } from '../context/PreferencesContext';

const Permissions = () => {
    const { t } = usePreferences();
    const [permissions, setPermissions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [isAdding, setIsAdding] = useState(false);
    const [newPermission, setNewPermission] = useState({
        role: '',
        can_create: false,
        can_read: true,
        can_update: false,
        can_delete: false,
        can_manage_item_expiry: false
    });
    const [errors, setErrors] = useState({});

    useEffect(() => {
        fetchPermissions();
    }, []);

    const fetchPermissions = async () => {
        try {
            const { data } = await permissionAPI.getAll();
            setPermissions(data);
        } catch (error) {
            toast.error(t('operationFailed') || 'Failed to fetch permissions');
        } finally {
            setLoading(false);
        }
    };

    const handleToggle = async (id, field, value) => {
        try {
            await permissionAPI.update(id, { [field]: value });
            setPermissions(permissions.map(p => p.id === id ? { ...p, [field]: value } : p));
            toast.success(t('update') + ' ' + t('approved'));
        } catch (error) {
            toast.error(t('operationFailed'));
        }
    };

    const handleAdd = async (e) => {
        e.preventDefault();
        if (isBlank(newPermission.role)) {
            setErrors({ role: t('requiredField') });
            return;
        }
        try {
            await permissionAPI.create(newPermission);
            toast.success(t('add') + ' ' + t('approved'));
            setIsAdding(false);
            setNewPermission({ role: '', can_create: false, can_read: true, can_update: false, can_delete: false, can_manage_item_expiry: false });
            setErrors({});
            fetchPermissions();
        } catch (error) {
            const fieldErrors = mapApiErrorsToFields(error);
            if (Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
            toast.error(t('operationFailed'));
        }
    };

    const handleDelete = async (id) => {
        if (window.confirm(t('confirmDelete'))) {
            try {
                await permissionAPI.delete(id);
                toast.success(t('delete') + ' ' + t('approved'));
                fetchPermissions();
            } catch (error) {
                toast.error(t('operationFailed'));
            }
        }
    };

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
                <div>
                    <h1 style={{ fontSize: '1.875rem', fontWeight: 700 }}>{t('rolePermissions')}</h1>
                    <p style={{ color: 'var(--text-muted)' }}>{t('permissionsSubtitle')}</p>
                </div>
                {!isAdding && (
                    <button onClick={() => setIsAdding(true)} className="btn btn-primary">
                        <Plus size={20} />
                        {t('addNewRole')}
                    </button>
                )}
            </div>

            {isAdding && (
                <div className="card" style={{ marginBottom: '2rem' }}>
                    <form onSubmit={handleAdd}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem', alignItems: 'end' }}>
                            <div>
                                <label className="label">{t('roleName')}</label>
                                <input
                                    type="text"
                                    className={`input ${errors.role ? 'input-error' : ''}`}
                                    required
                                    value={newPermission.role}
                                    onChange={(e) => {
                                        setNewPermission({ ...newPermission, role: e.target.value });
                                        if (errors.role) setErrors((prev) => ({ ...prev, role: '' }));
                                    }}
                                    placeholder={t('rolePlaceholder')}
                                />
                                {errors.role && <p className="field-error">{errors.role}</p>}
                            </div>
                            <div style={{ display: 'flex', gap: '1rem', paddingBottom: '0.5rem' }}>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                                    <input type="checkbox" checked={newPermission.can_create} onChange={(e) => setNewPermission({ ...newPermission, can_create: e.target.checked })} />
                                    {t('createCaps')}
                                </label>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                                    <input type="checkbox" checked={newPermission.can_update} onChange={(e) => setNewPermission({ ...newPermission, can_update: e.target.checked })} />
                                    {t('updateCaps')}
                                </label>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                                    <input type="checkbox" checked={newPermission.can_delete} onChange={(e) => setNewPermission({ ...newPermission, can_delete: e.target.checked })} />
                                    {t('deleteCaps')}
                                </label>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                                    <input type="checkbox" checked={newPermission.can_manage_item_expiry} onChange={(e) => setNewPermission({ ...newPermission, can_manage_item_expiry: e.target.checked })} />
                                    {t('expiryAccess')}
                                </label>
                            </div>
                            <div style={{ display: 'flex', gap: '1rem' }}>
                                <button type="submit" className="btn btn-primary">{t('saveRole')}</button>
                                <button type="button" onClick={() => setIsAdding(false)} className="btn btn-ghost">{t('cancel')}</button>
                            </div>
                        </div>
                    </form>
                </div>
            )}

            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                {loading ? (
                    <div style={{ padding: '2rem', textAlign: 'center' }}>{t('loading')}...</div>
                ) : (
                    <table>
                        <thead>
                            <tr>
                                <th>{t('role')}</th>
                                <th style={{ textAlign: 'center' }}>{t('createCaps')}</th>
                                <th style={{ textAlign: 'center' }}>{t('readCaps')}</th>
                                <th style={{ textAlign: 'center' }}>{t('updateCaps')}</th>
                                <th style={{ textAlign: 'center' }}>{t('deleteCaps')}</th>
                                <th style={{ textAlign: 'center' }}>{t('expiryAccess')}</th>
                                <th style={{ textAlign: 'right' }}>{t('actions')}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {permissions.map((p) => (
                                <tr key={p.id}>
                                    <td>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}>
                                            <Shield size={18} color="var(--accent)" />
                                            {p.role}
                                        </div>
                                    </td>
                                    <td style={{ textAlign: 'center' }}>
                                        <input
                                            type="checkbox"
                                            checked={p.can_create}
                                            onChange={(e) => handleToggle(p.id, 'can_create', e.target.checked)}
                                        />
                                    </td>
                                    <td style={{ textAlign: 'center' }}>
                                        <input
                                            type="checkbox"
                                            checked={p.can_read}
                                            disabled // Read is usually default
                                        />
                                    </td>
                                    <td style={{ textAlign: 'center' }}>
                                        <input
                                            type="checkbox"
                                            checked={p.can_update}
                                            onChange={(e) => handleToggle(p.id, 'can_update', e.target.checked)}
                                        />
                                    </td>
                                    <td style={{ textAlign: 'center' }}>
                                        <input
                                            type="checkbox"
                                            checked={p.can_delete}
                                            onChange={(e) => handleToggle(p.id, 'can_delete', e.target.checked)}
                                        />
                                    </td>
                                    <td style={{ textAlign: 'center' }}>
                                        <input
                                            type="checkbox"
                                            checked={p.can_manage_item_expiry === true}
                                            onChange={(e) => handleToggle(p.id, 'can_manage_item_expiry', e.target.checked)}
                                        />
                                    </td>
                                    <td style={{ textAlign: 'right' }}>
                                        {p.role !== 'Admin' && (
                                            <button onClick={() => handleDelete(p.id)} className="btn btn-ghost" style={{ padding: '0.5rem', color: 'var(--danger)' }}>
                                                <Trash2 size={18} />
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
};

export default Permissions;
