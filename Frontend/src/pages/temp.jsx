import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowLeft, Plus, Search, Trash2 } from 'lucide-react';
import { requestAPI } from '../api';
import { useAuth } from '../context/AuthContext';
import { isDepartmentRole } from '../utils/requestUtils';
import { usePreferences } from '../context/PreferencesContext';

const formatItemLookupLabel = (item) => {
    if (!item) return '';
    const name = String(item.item_name || '').trim();
    const code = String(item.item_id || '').trim();
    const category = String(item.category || 'Uncategorized').trim() || 'Uncategorized';
    return `${name} (${code}) - ${category}`;
};

const CreateStockRequest = () => {
    const navigate = useNavigate();
    const { user } = useAuth();
    const { t } = usePreferences();

    const [items, setItems] = useState([]);
    const [departments, setDepartments] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedCategory, setSelectedCategory] = useState('');
    const [itemLookupValue, setItemLookupValue] = useState('');
    const [showItemLookupDropdown, setShowItemLookupDropdown] = useState(false);
    const [requestItems, setRequestItems] = useState([]);
    const [submitting, setSubmitting] = useState(false);
    const [errors, setErrors] = useState({});

    const [form, setForm] = useState({
        itemId: '',
        quantity: 1,
        needDate: '',
        reason: '',
        departmentId: ''
    });

    const departmentUser = isDepartmentRole(user?.role);

    const todayDate = useMemo(() => {
        const today = new Date();
        const year = today.getFullYear();
        const month = String(today.getMonth() + 1).padStart(2, '0');
        const day = String(today.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }, []);

    useEffect(() => {
        loadData();
    }, []);

    useEffect(() => {
        if (departmentUser) {
            setForm((prev) => ({ ...prev, departmentId: user?.department || '' }));
        }
    }, [departmentUser, user]);

    const loadData = async () => {
        setLoading(true);
        try {
            const [itemsRes, departmentsRes] = await Promise.all([
                requestAPI.getItems(),
                requestAPI.getDepartments()
            ]);
            setItems(Array.isArray(itemsRes.data?.data) ? itemsRes.data.data : []);
            setDepartments(Array.isArray(departmentsRes.data?.data) ? departmentsRes.data.data : []);
        } catch (error) {
            if (error.response?.status !== 401) {
                toast.error('Failed to load data');
            }
        } finally {
            setLoading(false);
        }
    };

    const filteredItems = useMemo(() => {
        return items.filter((item) => {
            const categoryText = String(item.category || 'Uncategorized').trim() || 'Uncategorized';
            const matchesCategory = !selectedCategory || categoryText === selectedCategory;
            return matchesCategory;
        });
    }, [items, selectedCategory]);

    const categoryOptions = useMemo(() => {
        const categories = items
            .map((item) => String(item.category || 'Uncategorized').trim() || 'Uncategorized')
            .filter(Boolean);

        return [...new Set(categories)].sort((a, b) => a.localeCompare(b));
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

    const selectedItem = useMemo(() => items.find((x) => x.id === form.itemId), [items, form.itemId]);

    const itemById = useMemo(() => {
        const lookup = new Map();
        items.forEach((item) => lookup.set(item.id, item));
        return lookup;
    }, [items]);

    useEffect(() => {
        if (!form.itemId) {
            setItemLookupValue('');
            return;
        }

        const selected = items.find((item) => item.id === form.itemId);
        if (selected) {
            setItemLookupValue(formatItemLookupLabel(selected));
        }
    }, [form.itemId, items]);

    const submit = async (e) => {
        e.preventDefault();

        const nextErrors = {};
        if (requestItems.length === 0) nextErrors.requestItems = t('addAllRequiredItemsTip');
        if (!form.needDate) nextErrors.needDate = t('requiredField');
        if (!form.reason.trim()) nextErrors.reason = t('requiredField');
        const hasInvalidRows = requestItems.some((item) => Number(item.quantity) <= 0);
        if (hasInvalidRows) nextErrors.requestItems = t('requiredField');
        if (!departmentUser && !form.departmentId.trim()) nextErrors.departmentId = t('requiredField');

        setErrors(nextErrors);
        if (Object.keys(nextErrors).length > 0) return;

        setSubmitting(true);
        try {
            await requestAPI.create({
                departmentId: departmentUser ? undefined : form.departmentId,
                items: requestItems.map((item) => ({
                    itemId: item.itemId,
                    quantity: Number(item.quantity),
                    needDate: form.needDate,
                    reason: form.reason.trim()
                }))
            });

            toast.success('Stock request created');
            navigate('/stock-requests');
        } catch (error) {
            toast.error(error?.response?.data?.error || 'Failed to create request');
        } finally {
            setSubmitting(false);
        }
    };

    const addItemToRequest = () => {
        const nextErrors = {};
        if (!form.itemId) nextErrors.itemId = t('requiredField');
        if (!form.quantity || Number(form.quantity) <= 0) nextErrors.quantity = t('requiredField');

        if (Object.keys(nextErrors).length > 0) {
            setErrors((prev) => ({ ...prev, ...nextErrors }));
            return;
        }

        setRequestItems((prev) => ([
            ...prev,
            {
                id: `${form.itemId}-${Date.now()}`,
                itemId: form.itemId,
                quantity: Number(form.quantity)
            }
        ]));

        setForm((prev) => ({
            ...prev,
            itemId: '',
            quantity: 1
        }));
        setItemLookupValue('');
        setShowItemLookupDropdown(false);
        setErrors((prev) => ({ ...prev, itemId: '', quantity: '', requestItems: '' }));
    };

    const removeRequestItem = (id) => {
        setRequestItems((prev) => prev.filter((item) => item.id !== id));
    };

    const updateRequestItemQuantity = (id, quantity) => {
        setRequestItems((prev) => prev.map((item) => (item.id === id ? { ...item, quantity } : item)));
        if (errors.requestItems) setErrors((prev) => ({ ...prev, requestItems: '' }));
    };

    return (
        <div style={{ maxWidth: '820px', margin: '0 auto' }}>
            <button onClick={() => navigate(-1)} className="btn btn-ghost" style={{ marginBottom: '1rem' }}>
                <ArrowLeft size={18} /> {t('back')}
            </button>

            <div className="card">
                <h1 style={{ fontSize: '1.75rem', marginBottom: '0.3rem' }}>{t('createStockRequest')}</h1>
                <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem' }}>
                    {t('createStockRequestSubtitle')}
                </p>

                <form onSubmit={submit}>
                    <div style={{ marginBottom: '1rem' }}>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('itemName')}</label>
                        <div style={{ marginBottom: '0.6rem' }}>
                            <select
                                className="input"
                                value={selectedCategory}
                                onChange={(e) => setSelectedCategory(e.target.value)}
                                disabled={loading}
                            >
                                <option value="">{t('allCategories')}</option>
                                {categoryOptions.map((category) => (
                                    <option key={category} value={category}>{category}</option>
                                ))}
                            </select>
                        </div>
                        <div style={{ position: 'relative', marginBottom: '0.6rem' }}>
                            <Search size={16} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text)' }} />
                            <input
                                className={`input ${errors.itemId ? 'input-error' : ''}`}
                                style={{ paddingLeft: '2.3rem' }}
                                value={itemLookupValue}
                                onFocus={() => setShowItemLookupDropdown(true)}
                                onBlur={() => setTimeout(() => setShowItemLookupDropdown(false), 120)}
                                onChange={(e) => {
                                    const inputValue = e.target.value;
                                    setItemLookupValue(inputValue);
                                    setShowItemLookupDropdown(true);

                                    const lowerValue = inputValue.trim().toLowerCase();
                                    const matchedItem = filteredItems.find((item) => {
                                        const label = formatItemLookupLabel(item).toLowerCase();
                                        const itemCode = String(item.item_id || '').trim().toLowerCase();
                                        return label === lowerValue || itemCode === lowerValue;
                                    });

                                    setForm((prev) => ({ ...prev, itemId: matchedItem?.id || '' }));
                                    if (errors.itemId) setErrors((prev) => ({ ...prev, itemId: '' }));
                                }}
                                placeholder={t('searchItemPlaceholder')}
                            />
                        </div>

                        {showItemLookupDropdown && (
                            <div className="card" style={{ marginBottom: '0.75rem', maxHeight: '180px', overflowY: 'auto', padding: '0.35rem' }}>
                                {itemLookupOptions.length === 0 ? (
                                    <p style={{ margin: 0, padding: '0.5rem', color: 'var(--text-muted)' }}>{t('noMatchingItemsFound')}</p>
                                ) : (
                                    itemLookupOptions.map((option) => (
                                        <button
                                            key={`search-${option.id}`}
                                            type="button"
                                            className="btn btn-ghost"
                                            onMouseDown={(e) => e.preventDefault()}
                                            style={{ width: '100%', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.3rem', border: option.id === form.itemId ? '1px solid var(--accent)' : '1px solid var(--border)' }}
                                            onClick={() => {
                                                setForm((prev) => ({ ...prev, itemId: option.id }));
                                                setItemLookupValue(option.label);
                                                setShowItemLookupDropdown(false);
                                                if (errors.itemId) setErrors((prev) => ({ ...prev, itemId: '' }));
                                            }}
                                        >
                                            <span style={{ fontWeight: 600 }}>{option.item.item_name}</span>
                                            <span style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                                <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{option.item.category || 'Uncategorized'}</span>
                                                <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{option.item.item_id}</span>
                                                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent)' }}>Qty: {option.item.quantity ?? 0}</span>
                                            </span>
                                        </button>
                                    ))
                                )}
                            </div>
                        )}
                        {errors.itemId && <p className="field-error">{errors.itemId}</p>}
                    </div>

                    <div style={{ marginBottom: '1rem', maxWidth: '280px' }}>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('itemDetails')}</label>
                        <div className="card" style={{ background: 'var(--background)', border: '1px dashed var(--border)' }}>
                            {selectedItem ? (
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem' }}>
                                    <div>
                                        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('itemCode')}</p>
                                        <p style={{ fontWeight: 700 }}>{selectedItem.item_id}</p>
                                    </div>
                                    <div>
                                        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('name')}</p>
                                        <p style={{ fontWeight: 700 }}>{selectedItem.item_name}</p>
                                    </div>
                                    <div>
                                        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('category')}</p>
                                        <p style={{ fontWeight: 700 }}>{selectedItem.category || t('otherEnterManually')}</p>
                                    </div>
                                    <div>
                                        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('currentStock')}</p>
                                        <p style={{ fontWeight: 700 }}>{selectedItem.quantity ?? 0}</p>
                                    </div>
                                </div>
                            ) : (
                                <p style={{ color: 'var(--text-muted)' }}>{t('searchItemPlaceholder')}</p>
                            )}
                        </div>
                    </div>

                    <div style={{ marginBottom: '1rem', maxWidth: '280px' }}>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('quantity')}</label>
                            <input
                                type="number"
                                min="1"
                                className={`input ${errors.quantity ? 'input-error' : ''}`}
                                value={form.quantity}
                                onChange={(e) => {
                                    setForm((prev) => ({ ...prev, quantity: e.target.value }));
                                    if (errors.quantity) setErrors((prev) => ({ ...prev, quantity: '' }));
                                }}
                            />
                            {errors.quantity && <p className="field-error">{errors.quantity}</p>}
                        </div>
                    </div>

                    <div style={{ marginBottom: '1rem' }}>
                        <button
                            type="button"
                            className="btn"
                            onClick={addItemToRequest}
                            style={{
                                background: 'var(--accent)',
                                color: '#ffffff',
                                fontWeight: 600,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.6rem',
                                border: 'none'
                            }}
                        >
                            <Plus size={18} />
                            {t('addItemToRequest')}
                            <span
                                style={{
                                    background: '#ffffff',
                                    color: 'var(--accent)',
                                    borderRadius: '999px',
                                    padding: '0.08rem 0.6rem',
                                    fontSize: '0.82rem',
                                    fontWeight: 800,
                                    lineHeight: 1.5,
                                    marginLeft: '0.2rem'
                                }}
                            >
                                {requestItems.length}
                            </span>
                        </button>
                        <p style={{ marginTop: '0.4rem', marginBottom: 0, color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                            {t('faceForwardHint')}
                        </p>
                        {errors.requestItems && <p className="field-error">{errors.requestItems}</p>}
                    </div>

                    <div style={{ marginBottom: '1rem' }}>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('itemsInThisRequest')}</label>
                        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                            <table>
                                <thead>
                                    <tr>
                                        <th>{t('itemName')}</th>
                                        <th>{t('category')}</th>
                                        <th style={{ textAlign: 'right' }}>{t('quantity')}</th>
                                        <th style={{ textAlign: 'right' }}>{t('actions')}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {requestItems.length === 0 ? (
                                        <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{t('noItemsFound')}</td></tr>
                                    ) : requestItems.map((row) => {
                                        const rowItem = itemById.get(row.itemId);
                                        return (
                                            <tr key={row.id}>
                                                <td>{rowItem?.item_name || '-'} ({rowItem?.item_id || '-'})</td>
                                                <td>{rowItem?.category || t('otherEnterManually')}</td>
                                                <td style={{ textAlign: 'right', minWidth: '100px' }}>
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        className="input"
                                                        value={row.quantity}
                                                        onChange={(e) => updateRequestItemQuantity(row.id, Number(e.target.value || 0))}
                                                    />
                                                </td>
                                                <td style={{ textAlign: 'right' }}>
                                                    <button type="button" className="btn btn-ghost" style={{ color: 'var(--danger)' }} onClick={() => removeRequestItem(row.id)}>
                                                        <Trash2 size={16} />
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '1rem', marginBottom: '1rem' }}>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('needDate')}</label>
                            <input
                                type="date"
                                min={todayDate}
                                className={`input ${errors.needDate ? 'input-error' : ''}`}
                                value={form.needDate}
                                onChange={(e) => {
                                    setForm((prev) => ({ ...prev, needDate: e.target.value }));
                                    if (errors.needDate) setErrors((prev) => ({ ...prev, needDate: '' }));
                                }}
                            />
                            {errors.needDate && <p className="field-error">{errors.needDate}</p>}
                        </div>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('reason')}</label>
                            <input
                                className={`input ${errors.reason ? 'input-error' : ''}`}
                                value={form.reason}
                                onChange={(e) => {
                                    setForm((prev) => ({ ...prev, reason: e.target.value }));
                                    if (errors.reason) setErrors((prev) => ({ ...prev, reason: '' }));
                                }}
                                placeholder={t('enterUsername')}
                            />
                            {errors.reason && <p className="field-error">{errors.reason}</p>}
                        </div>
                    </div>

                    <p style={{ marginBottom: '1rem', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                        {t('needDate')} සහ {t('reason')} සියලුම අයිතම සඳහා අදාළ වේ.
                    </p>

                    <div style={{ marginBottom: '1.2rem' }}>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('department')}</label>
                        {departmentUser ? (
                            <input className="input" value={user?.department || t('appName')} readOnly style={{ background: 'var(--background)' }} />
                        ) : (
                            <>
                                <select
                                    className={`input ${errors.departmentId ? 'input-error' : ''}`}
                                    value={form.departmentId}
                                    onChange={(e) => {
                                        setForm((prev) => ({ ...prev, departmentId: e.target.value }));
                                        if (errors.departmentId) setErrors((prev) => ({ ...prev, departmentId: '' }));
                                    }}
                                    disabled={loading || departments.length === 0}
                                >
                                    <option value="">{t('selectDepartment')}</option>
                                    {departments.map((dept) => (
                                        <option key={dept} value={dept}>{dept}</option>
                                    ))}
                                </select>
                                {errors.departmentId && <p className="field-error">{errors.departmentId}</p>}
                            </>
                        )}
                    </div>

                    <button type="submit" className="btn btn-primary" disabled={submitting}>
                        <Plus size={18} />
                        {submitting ? t('loading') : `${t('createStockRequest')} (${requestItems.length} ${t('quantity')})`}
                    </button>
                </form>
            </div>
        </div>
    );
};


export default CreateStockRequest;
