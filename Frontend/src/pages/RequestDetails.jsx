import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowLeft, Check, Pencil, RefreshCcw, Save, Trash2, X } from 'lucide-react';
import { requestAPI } from '../api';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import {
    canApproveOrReject,
    canDeleteRequest,
    canResubmitRequest,
    canUpdateRequest,
    statusBadgeStyle
} from '../utils/requestUtils';

const normalizeRequestItems = (request, t) => {
    if (!request || !Array.isArray(request.stock_request_items)) return [];

    return request.stock_request_items.map((item) => ({
        itemId: item.item_id,
        quantity: item.quantity,
        needDate: item.need_date,
        reason: item.reason,
        itemName: item.item?.item_name || t('noDataFound'),
        itemCode: item.item?.item_id || '-'
    }));
};

const RequestDetails = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const { t } = usePreferences();

    const [request, setRequest] = useState(null);
    const [items, setItems] = useState([]); // All items from /requests/items (for select)
    const [currentItems, setCurrentItems] = useState([]); // All current items with available quantity
    const [loading, setLoading] = useState(true);
    const [editMode, setEditMode] = useState(false);
    const [saving, setSaving] = useState(false);
    const [rejectReason, setRejectReason] = useState('');
    const [resubmitReason, setResubmitReason] = useState('');
    const [noteText, setNoteText] = useState('');
    const [showNoteForm, setShowNoteForm] = useState(false);
    const [showOldNotes, setShowOldNotes] = useState(false);
    const [showRejectForm, setShowRejectForm] = useState(false);
    const [savingNote, setSavingNote] = useState(false);
    const [rejectReasonError, setRejectReasonError] = useState('');

    const [editableItems, setEditableItems] = useState([]);
    const [itemErrors, setItemErrors] = useState([]);

    useEffect(() => {
        loadRequest();
        loadItems();
        loadCurrentItems();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    const loadCurrentItems = async () => {
        try {
            const { data } = await requestAPI.getItems();
            setCurrentItems(Array.isArray(data?.data) ? data.data : []);
        } catch {
            toast.error(t('loading') + ' current items failed');
        }
    };

    const loadRequest = async () => {
        setLoading(true);
        try {
            const { data } = await requestAPI.getOne(id);
            const found = data?.data || null;
            setRequest(found);
            setEditableItems(normalizeRequestItems(found, t));
            setNoteText('');
            setShowNoteForm(false);
            setShowOldNotes(false);
            setShowRejectForm(false);
            setRejectReason('');
            setRejectReasonError('');
        } catch (error) {
            toast.error(error?.response?.data?.error || t('loading') + ' ' + t('stockRequest') + ' failed');
            navigate('/stock-requests');
        } finally {
            setLoading(false);
        }
    };

    const loadItems = async () => {
        try {
            const { data } = await requestAPI.getItems();
            setItems(Array.isArray(data?.data) ? data.data : []);
        } catch {
            toast.error(t('loading') + ' item catalog failed');
        }
    };

    const canEdit = useMemo(() => canUpdateRequest(user?.role, request), [user, request]);
    const canDelete = useMemo(() => canDeleteRequest(user?.role, request), [user, request]);
    // Compute available quantity for each item
    // Use currentItems for available quantity
    const itemsWithAvailable = useMemo(() => {
        return editableItems.map((row) => {
            const found = currentItems.find((i) => String(i.id) === String(row.itemId));
            return {
                ...row,
                availableQuantity: found?.quantity ?? '-',
            };
        });
    }, [editableItems, currentItems]);

    const canReview = useMemo(() => canApproveOrReject(user?.role, request), [user, request]);
    // Only enforce stock availability while the request is still reviewable.
    const unavailable = useMemo(() => {
        if (!canReview) return [];
        return itemsWithAvailable.filter(
            (row) => row.availableQuantity !== '-' && Number(row.quantity) > Number(row.availableQuantity)
        );
    }, [itemsWithAvailable, canReview]);

    const canApprove = useMemo(() => canReview && unavailable.length === 0, [canReview, unavailable]);
    const canResubmit = useMemo(() => canResubmitRequest(user?.role, request), [user, request]);
    const canViewRequestNotes = useMemo(() => Boolean(request), [request]);
    const canAddConsiderNote = useMemo(() => {
        if (!request) return false;
        const status = String(request.status_label || request.status || '').toLowerCase();
        const normalizedRole = String(user?.role || '').trim().toLowerCase().replace(/\s+/g, '_');
        const canAddNoteRole = normalizedRole === 'admin' || normalizedRole === 'store_manager';
        return canAddNoteRole && (status === 'resubmitted' || status === 'consider');
    }, [user, request]);
    const requestNotes = useMemo(() => {
        if (!request) return [];
        if (Array.isArray(request.request_notes) && request.request_notes.length > 0) {
            return request.request_notes.filter((n) => String(n || '').trim());
        }
        return request.request_note ? [request.request_note] : [];
    }, [request]);
    const latestRequestNote = useMemo(() => requestNotes[0] || '', [requestNotes]);
    const olderRequestNotes = useMemo(() => requestNotes.slice(1), [requestNotes]);
    const requestDisplayStatus = useMemo(() => {
        if (!request) return '';
        const noteExists = requestNotes.length > 0;
        if (noteExists) return 'consider';
        return request.status_label || request.status;
    }, [request, requestNotes]);

    const onChangeItem = (index, field, value) => {
        setEditableItems((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
        setItemErrors((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: '' } : row)));
    };

    const validateEditableItems = (rows) => {
        const nextErrors = rows.map((row) => {
            const rowErrors = {};
            if (!row.itemId) rowErrors.itemId = t('requiredField');
            if (!row.quantity || Number(row.quantity) <= 0) rowErrors.quantity = t('quantity') + ' > 0';
            if (!row.needDate) rowErrors.needDate = t('requiredField');
            if (!String(row.reason || '').trim()) rowErrors.reason = t('requiredField');
            return rowErrors;
        });

        setItemErrors(nextErrors);
        return nextErrors.some((row) => Object.keys(row).length > 0);
    };

    const onSave = async () => {
        if (!request) return;

        const hasValidationErrors = validateEditableItems(editableItems);
        if (hasValidationErrors) {
            toast.error(t('addAllRequiredItemsTip'));
            return;
        }

        const payloadItems = editableItems.map((item) => ({
            itemId: item.itemId,
            quantity: Number(item.quantity),
            needDate: item.needDate,
            reason: String(item.reason || '').trim()
        }));

        if (payloadItems.length === 0) {
            toast.error(t('addAllRequiredItemsTip'));
            return;
        }

        setSaving(true);
        try {
            await requestAPI.update(request.id, { items: payloadItems });
            toast.success(t('save') + ' success');
            setEditMode(false);
            setItemErrors([]);
            await loadRequest();
        } catch (error) {
            toast.error(error?.response?.data?.error || t('save') + ' error');
        } finally {
            setSaving(false);
        }
    };

    const onDelete = async () => {
        if (!request) return;
        if (!window.confirm(t('confirmDelete'))) return;

        try {
            await requestAPI.delete(request.id);
            toast.success(t('delete') + ' success');
            navigate('/stock-requests');
        } catch (error) {
            toast.error(error?.response?.data?.error || t('delete') + ' error');
        }
    };

    const onApprove = async () => {
        if (!request) return;
        if (unavailable.length > 0) {
            toast.error(t('notEnoughStock'));
            return;
        }
        try {
            await requestAPI.approve(request.id);
            toast.success(t('approved'));
            await Promise.all([loadRequest(), loadCurrentItems()]);
        } catch (error) {
            toast.error(error?.response?.data?.error || t('approve') + ' error');
        }
    };

    const onReject = async () => {
        if (!request) return;

        const reason = rejectReason.trim();
        if (!reason) {
            setRejectReasonError(t('requiredField'));
            return;
        }

        setRejectReasonError('');

        try {
            await requestAPI.reject(request.id, reason);
            toast.success(t('reject') + ' success');
            setRejectReason('');
            setShowRejectForm(false);
            setRejectReasonError('');
            await loadRequest();
        } catch (error) {
            toast.error(error?.response?.data?.error || t('reject') + ' error');
        }
    };

    const onResubmit = async () => {
        if (!request) return;

        const reasonText = String(resubmitReason || '').trim();
        if (!reasonText) {
            toast.error(t('requiredField'));
            return;
        }

        const hasValidationErrors = validateEditableItems(editableItems);
        if (hasValidationErrors) {
            toast.error(t('addAllRequiredItemsTip'));
            return;
        }

        const payloadItems = editableItems.map((item) => ({
            itemId: item.itemId,
            quantity: Number(item.quantity),
            needDate: item.needDate,
            reason: String(item.reason || '').trim()
        }));

        try {
            const { data } = await requestAPI.resubmit(request.id, { items: payloadItems, resubmitReason: reasonText });
            const newRequestId = data?.data?.id;
            toast.success(t('resubmit') + ' success');
            setResubmitReason('');
            if (newRequestId) {
                navigate(`/stock-requests/${newRequestId}`);
                return;
            }
            await loadRequest();
        } catch (error) {
            toast.error(error?.response?.data?.error || t('resubmit') + ' error');
        }
    };

    const onSaveNote = async () => {
        if (!request) return;

        const text = String(noteText || '').trim();
        if (!text) {
            toast.error(t('requiredField'));
            return;
        }

        setSavingNote(true);
        try {
            const { data } = await requestAPI.addNote(request.id, { note: text });
            const updated = data?.data || null;
            if (updated) {
                setRequest({
                    ...updated,
                    request_note: Array.isArray(updated.request_notes) && updated.request_notes.length > 0
                        ? updated.request_notes[0]
                        : (updated.request_note || text),
                    request_notes: Array.isArray(updated.request_notes)
                        ? updated.request_notes
                        : [text],
                    status_label: 'consider'
                });
                setEditableItems(normalizeRequestItems(updated, t));
            } else {
                setRequest((prev) => prev ? {
                    ...prev,
                    request_note: text,
                    request_notes: [text, ...(Array.isArray(prev.request_notes) ? prev.request_notes : [])],
                    status_label: 'consider'
                } : prev);
                await loadRequest();
            }
            setNoteText('');
            setShowNoteForm(false);
            toast.success('Note saved');
        } catch (error) {
            toast.error(error?.response?.data?.error || 'Failed to save note');
        } finally {
            setSavingNote(false);
        }
    };

    if (loading) {
        return <div className="card">{t('loading')}...</div>;
    }

    if (!request) {
        return <div className="card">{t('noDataFound')}</div>;
    }

    return (
        <div>
            <button onClick={() => navigate(-1)} className="btn btn-ghost" style={{ marginBottom: '1rem' }}>
                <ArrowLeft size={16} /> {t('back')}
            </button>

            <div className="card" style={{ marginBottom: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                    <div>
                        <h1 style={{ fontSize: '1.6rem' }}>{t('requestDetails')}</h1>
                        <p style={{ color: 'var(--text-muted)' }}>ID: {request.request_no || request.id}</p>
                    </div>
                    <span className="badge" style={statusBadgeStyle(requestDisplayStatus || request.status)}>{requestDisplayStatus || request.status}</span>
                </div>

                {request.reject_reason && (
                    <p style={{ marginTop: '0.8rem', color: 'var(--danger)' }}>
                        {t('rejectReason')}: {request.reject_reason}
                    </p>
                )}
                {request.resubmit_reason && (
                    <p style={{ marginTop: '0.8rem', color: 'var(--accent)' }}>
                        {t('resubmitReason')}: {request.resubmit_reason}
                    </p>
                )}

                {canViewRequestNotes && requestNotes.length > 0 && (
                    <div style={{ marginTop: '0.6rem', padding: '0.75rem 1rem', borderRadius: '0.5rem', backgroundColor: 'color-mix(in srgb, var(--accent) 10%, white)', border: '1px solid color-mix(in srgb, var(--accent) 25%, white)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                            <p style={{ margin: 0, fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent)' }}>Notes</p>
                            {olderRequestNotes.length > 0 && (
                                <button
                                    type="button"
                                    className="btn btn-ghost"
                                    style={{
                                        padding: '0.35rem 0.8rem',
                                        minHeight: 'unset',
                                        borderRadius: '999px',
                                        fontSize: '0.8rem',
                                        fontWeight: 600,
                                        lineHeight: 1,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '0.35rem',
                                        backgroundColor: '#374151',
                                        border: '1px solid #374151',
                                        color: '#ffffff',
                                        boxShadow: '0 6px 16px rgba(55, 65, 81, 0.24)'
                                    }}
                                    onClick={() => setShowOldNotes((prev) => !prev)}
                                >
                                    {showOldNotes ? 'Hide old note' : `Old note (${olderRequestNotes.length})`}
                                </button>
                            )}
                        </div>
                        <div style={{ marginTop: '0.65rem' }}>
                            <p style={{ margin: 0, color: 'var(--text)', fontWeight: 500 }}>
                                Latest note: <span style={{ fontWeight: 400 }}>{latestRequestNote}</span>
                            </p>
                            {showOldNotes && olderRequestNotes.length > 0 && (
                                <div style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid color-mix(in srgb, var(--accent) 20%, white)', display: 'grid', gap: '0.35rem' }}>
                                    <p style={{ margin: 0, fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>Old notes</p>
                                    {olderRequestNotes.map((note, idx) => (
                                        <p key={`${idx}-${note}`} style={{ margin: 0, color: 'var(--text-muted)' }}>
                                            {idx + 1}. {note}
                                        </p>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>

            <div className="card" style={{ marginBottom: '1rem' }}>
                <h3 style={{ marginBottom: '0.8rem' }}>{t('requestedItems')}</h3>
                <div style={{ display: 'grid', gap: '0.75rem' }}>
                    {itemsWithAvailable.map((row, index) => (
                        <div key={`${row.itemId}-${index}`} className="card" style={{ margin: 0, background: 'var(--input-bg)' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                                <div>
                                    <label style={{ display: 'block', marginBottom: '0.4rem', fontWeight: 600 }}>{t('item')}</label>
                                    {editMode ? (
                                        <select
                                            className={`input ${itemErrors[index]?.itemId ? 'input-error' : ''}`}
                                            value={row.itemId}
                                            onChange={(e) => onChangeItem(index, 'itemId', e.target.value)}
                                        >
                                            <option value="">{t('selectItem')}</option>
                                            {items.map((item) => (
                                                <option key={item.id} value={item.id}>{item.item_name} ({item.item_id})</option>
                                            ))}
                                        </select>
                                    ) : (
                                        <p>{row.itemName} ({row.itemCode})</p>
                                    )}
                                    {editMode && itemErrors[index]?.itemId && <p className="field-error">{itemErrors[index].itemId}</p>}
                                </div>

                                <div>
                                    <label style={{ display: 'block', marginBottom: '0.4rem', fontWeight: 600 }}>{t('quantity')}</label>
                                    {editMode ? (
                                        <input
                                            type="number"
                                            min="1"
                                            className={`input ${itemErrors[index]?.quantity ? 'input-error' : ''}`}
                                            value={row.quantity}
                                            onChange={(e) => onChangeItem(index, 'quantity', e.target.value)}
                                        />
                                    ) : (
                                        <p>{row.quantity}</p>
                                    )}
                                    {editMode && itemErrors[index]?.quantity && <p className="field-error">{itemErrors[index].quantity}</p>}
                                </div>

                                <div>
                                    <label style={{ display: 'block', marginBottom: '0.4rem', fontWeight: 600 }}>{t('availableQuantity')}</label>
                                    <p>{row.availableQuantity}</p>
                                </div>

                                <div>
                                    <label style={{ display: 'block', marginBottom: '0.4rem', fontWeight: 600 }}>{t('needDate')}</label>
                                    {editMode ? (
                                        <input
                                            type="date"
                                            className={`input ${itemErrors[index]?.needDate ? 'input-error' : ''}`}
                                            value={row.needDate}
                                            onChange={(e) => onChangeItem(index, 'needDate', e.target.value)}
                                        />
                                    ) : (
                                        <p>{row.needDate}</p>
                                    )}
                                    {editMode && itemErrors[index]?.needDate && <p className="field-error">{itemErrors[index].needDate}</p>}
                                </div>
                            </div>

                            <div>
                                <label style={{ display: 'block', marginBottom: '0.4rem', fontWeight: 600 }}>{t('reason')}</label>
                                {editMode ? (
                                    <textarea
                                        className={`input ${itemErrors[index]?.reason ? 'input-error' : ''}`}
                                        rows={2}
                                        value={row.reason}
                                        onChange={(e) => onChangeItem(index, 'reason', e.target.value)}
                                    />
                                ) : (
                                    <p>{row.reason}</p>
                                )}
                                {editMode && itemErrors[index]?.reason && <p className="field-error">{itemErrors[index].reason}</p>}
                            </div>
                        </div>
                    ))}
                </div>
                {/* Show unavailable items error if any */}
                {unavailable.length > 0 && (
                    <div className="card" style={{ background: '#fee2e2', color: '#991b1b', marginTop: '1rem' }}>
                        <strong>{t('notEnoughStock')}</strong>
                        <ul style={{ margin: '0.5rem 0 0 1.5rem' }}>
                            {unavailable.map((item, idx) => (
                                <li key={idx}>
                                    {item.itemName} ({item.itemCode}): {t('requested')}: {item.quantity}, {t('available')}: {item.availableQuantity}
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </div>

            <div className="card">
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {canEdit && !editMode && (
                        <button
                            className="btn btn-ghost"
                            style={{
                                backgroundColor: '#1e3a8a',
                                border: '1px solid #1e3a8a',
                                color: '#ffffff',
                                boxShadow: '0 6px 16px rgba(30, 58, 138, 0.24)'
                            }}
                            onClick={() => {
                                setItemErrors([]);
                                setEditMode(true);
                            }}
                        >
                            <Pencil size={16} /> {t('edit')}
                        </button>
                    )}

                    {canEdit && editMode && (
                        <>
                            <button className="btn btn-primary" onClick={canResubmit ? onResubmit : onSave} disabled={saving}>
                                {canResubmit ? <RefreshCcw size={16} /> : <Save size={16} />} {saving ? t('saving') : (canResubmit ? t('resubmit') : t('save'))}
                            </button>
                            <button
                                className="btn btn-ghost"
                                onClick={() => {
                                    setEditMode(false);
                                    setEditableItems(normalizeRequestItems(request, t));
                                    setItemErrors([]);
                                }}
                            >
                                <X size={16} /> {t('cancel')}
                            </button>
                        </>
                    )}

                    {canDelete && !canResubmit && (
                        <button
                            className="btn btn-ghost"
                            style={{
                                backgroundColor: '#7f1d1d',
                                border: '1px solid #7f1d1d',
                                color: '#ffffff',
                                boxShadow: '0 6px 16px rgba(127, 29, 29, 0.24)'
                            }}
                            onClick={onDelete}
                        >
                            <Trash2 size={16} /> {t('delete')}
                        </button>
                    )}

                    {canAddConsiderNote && (
                        <button
                            className="btn btn-ghost"
                            style={{
                                backgroundColor: '#1e3a8a',
                                border: '1px solid #1e3a8a',
                                color: '#ffffff',
                                boxShadow: '0 6px 16px rgba(30, 58, 138, 0.24)'
                            }}
                            onClick={() => setShowNoteForm((prev) => !prev)}
                        >
                            <Pencil size={16} /> Add Note
                        </button>
                    )}

                    {canApprove && (
                        <button
                            className="btn btn-ghost"
                            style={{
                                backgroundColor: '#14532d',
                                border: '1px solid #14532d',
                                color: '#ffffff',
                                boxShadow: '0 6px 16px rgba(20, 83, 45, 0.24)'
                            }}
                            onClick={onApprove}
                        >
                            <Check size={16} /> {t('approve')}
                        </button>
                    )}

                    {canReview && (
                        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                            {!showRejectForm ? (
                                <button
                                    className="btn btn-ghost"
                                    style={{
                                        backgroundColor: '#7f1d1d',
                                        border: '1px solid #7f1d1d',
                                        color: '#ffffff',
                                        boxShadow: '0 6px 16px rgba(127, 29, 29, 0.24)'
                                    }}
                                    onClick={() => setShowRejectForm(true)}
                                >
                                    <X size={16} /> {t('reject')}
                                </button>
                            ) : (
                                <>
                                    <div style={{ minWidth: '260px', flex: 1 }}>
                                        <textarea
                                            className={`input ${rejectReasonError ? 'input-error' : ''}`}
                                            style={{ minHeight: '42px', resize: 'vertical', width: '100%' }}
                                            value={rejectReason}
                                            onChange={(e) => {
                                                setRejectReason(e.target.value);
                                                if (rejectReasonError) setRejectReasonError('');
                                            }}
                                            placeholder={t('rejectReasonPlaceholder')}
                                        />
                                        {rejectReasonError && <p className="field-error" style={{ fontWeight: 700 }}>{rejectReasonError}</p>}
                                    </div>
                                    <button
                                        className="btn btn-ghost"
                                        style={{
                                            backgroundColor: '#7f1d1d',
                                            border: '1px solid #7f1d1d',
                                            color: '#ffffff',
                                            boxShadow: '0 6px 16px rgba(127, 29, 29, 0.24)'
                                        }}
                                        onClick={onReject}
                                    >
                                        <X size={16} /> {t('reject')}
                                    </button>
                                </>
                            )}
                        </div>
                    )}

                    {canResubmit && !editMode && (
                        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                            <textarea
                                className="input"
                                style={{ minWidth: '260px', minHeight: '42px', resize: 'vertical' }}
                                value={resubmitReason}
                                onChange={(e) => setResubmitReason(e.target.value)}
                                placeholder="Enter reason for resubmit"
                            />
                            <button className="btn btn-primary" onClick={onResubmit}>
                                <RefreshCcw size={16} /> {t('resubmit')}
                            </button>
                        </div>
                    )}

                    {canAddConsiderNote && showNoteForm && (
                        <div style={{ width: '100%', marginTop: '0.75rem', display: 'flex', gap: '0.5rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                            <textarea
                                className="input"
                                style={{ minWidth: '280px', minHeight: '42px', resize: 'vertical', flex: 1 }}
                                value={noteText}
                                onChange={(e) => setNoteText(e.target.value)}
                                placeholder="Add note for this resubmitted request"
                            />
                            <button className="btn btn-primary" onClick={onSaveNote} disabled={savingNote}>
                                <Check size={16} /> {savingNote ? t('saving') : 'Save Note'}
                            </button>
                            <button className="btn btn-ghost" onClick={() => { setShowNoteForm(false); setNoteText(''); }}>
                                <X size={16} /> {t('cancel')}
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default RequestDetails;
