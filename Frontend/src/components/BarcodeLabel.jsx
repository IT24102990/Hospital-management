import React from 'react';
import QRCode from 'react-qr-code';

const isHttpUrl = (value) => /^https?:\/\//i.test(String(value || '').trim());

const normalizeBaseUrl = (value) => String(value || '')
    .trim()
    .replace(/\/+$/, '');

const extractTokenFromValue = (rawValue) => {
    const value = String(rawValue || '').trim();
    if (!value) return '';

    const shortMatch = value.match(/\/b\/([^/?#]+)/i);
    if (shortMatch?.[1]) return decodeURIComponent(shortMatch[1]);

    const legacyMatch = value.match(/\/barcode\/([^/?#]+)\/view/i);
    if (legacyMatch?.[1]) return decodeURIComponent(legacyMatch[1]);

    if (!isHttpUrl(value)) return value;
    return '';
};

const isExpiredDate = (dateValue) => {
    const text = String(dateValue || '').trim();
    if (!text) return false;

    const expiryDate = new Date(`${text}T00:00:00Z`);
    if (Number.isNaN(expiryDate.getTime())) return false;

    const now = new Date();
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return expiryDate.getTime() < todayUtc;
};

// Builds the full public URL encoded in the QR code.
// MUST be ngrok/public URL — phones cannot reach localhost.
const getScannableUrl = (rawValue) => {
    const value = String(rawValue || '').trim();
    if (!value) return '';
    const token = extractTokenFromValue(value);

    const configuredBaseUrl = normalizeBaseUrl(import.meta.env.VITE_BARCODE_PUBLIC_BASE_URL);
    const runtimeBaseUrl = typeof window !== 'undefined' ? normalizeBaseUrl(window.location.origin) : '';

    const isLocalhost = (u) => /localhost|127\.0\.0\.1/i.test(u);
    const baseUrl = configuredBaseUrl || (!isLocalhost(runtimeBaseUrl) ? runtimeBaseUrl : '');

    if (!baseUrl) {
        console.warn('[BarcodeLabel] VITE_BARCODE_PUBLIC_BASE_URL not set — QR URL will not work on external devices.');
        return token || value;
    }

    if (token) return `${baseUrl}/b/${encodeURIComponent(token)}`;
    if (isHttpUrl(value)) return value;
    return `${baseUrl}/b/${encodeURIComponent(value)}`;
};

// ─── QR Code graphic ──────────────────────────────────────────────────────────
export const BarcodeGraphic = ({ value, size = 180 }) => {
    const scannableUrl = getScannableUrl(value);

    if (!scannableUrl) return (
        <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.82rem', padding: '1rem' }}>
            ⚠️ Set VITE_BARCODE_PUBLIC_BASE_URL to generate scannable QR code
        </div>
    );

    return (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', width: '100%' }}>
            <div style={{
                background: '#ffffff',
                padding: '0.75rem',
                borderRadius: '0.75rem',
                display: 'inline-flex',
                boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
            }}>
                <QRCode
                    value={scannableUrl}
                    size={size}
                    level="M"
                    style={{ display: 'block' }}
                />
            </div>
                <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', fontStyle: 'italic', letterSpacing: '0.02em' }}>
                Scan label to view item details
            </div>
        </div>
    );
};

// ─── Full label card ──────────────────────────────────────────────────────────
export const BarcodeLabelCard = ({ entry, onPrint, showActions = true, printMode = false }) => {
    if (!entry) return null;
    const scannableUrl = getScannableUrl(entry.barcode_value);
    const token = extractTokenFromValue(entry.barcode_value);
    const expired = isExpiredDate(entry.expiry_date);

    if (printMode) {
        return (
            <div style={{ width: '100%', maxWidth: '780px', margin: '0 auto', display: 'grid', gap: '1rem' }}>
                <div style={{ border: '1px solid var(--border)', borderRadius: '1rem', padding: '1.25rem', backgroundColor: '#ffffff' }}>
                    <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.7rem' }}>
                        <BarcodeGraphic value={scannableUrl || entry.barcode_value} size={300} />
                    </div>

                    <div style={{ display: 'grid', gap: '0.75rem', marginTop: '0.85rem', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                        <div style={{ padding: '0.9rem 1rem', border: '1px solid var(--border)', borderRadius: '0.85rem', backgroundColor: 'var(--surface)' }}>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 700 }}>Item Name</div>
                            <div style={{ fontWeight: 700, marginTop: '0.3rem', fontSize: '1.05rem' }}>{entry.item_name || '-'}</div>
                        </div>
                        <div style={{ padding: '0.9rem 1rem', border: '1px solid var(--border)', borderRadius: '0.85rem', backgroundColor: 'var(--surface)' }}>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 700 }}>Item Code</div>
                            <div style={{ fontWeight: 700, marginTop: '0.3rem', fontSize: '1.05rem' }}>{entry.item_code || '-'}</div>
                        </div>
                        <div style={{ padding: '0.9rem 1rem', border: '1px solid var(--border)', borderRadius: '0.85rem', backgroundColor: 'var(--surface)' }}>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 700 }}>Expiry Date</div>
                            <div style={{ fontWeight: 700, marginTop: '0.3rem', fontSize: '1.05rem', color: expired ? '#b91c1c' : 'var(--text)' }}>{entry.expiry_date || '-'}</div>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div style={{ display: 'grid', gap: '1rem' }}>
            <div style={{ border: '1px solid var(--border)', borderRadius: '1rem', padding: '1rem', backgroundColor: '#ffffff' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', marginBottom: '0.75rem' }}>
                    <div>
                        <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--text-muted)', fontWeight: 700 }}>QR Label</div>
                        <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--text)' }}>{entry.item_code || '-'}</div>
                    </div>
                    <div style={{ textAlign: 'right', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                        <div>{entry.po_number || '-'}</div>
                        <div>{entry.supplier_name || '-'}</div>
                    </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'center', padding: '0.75rem 0 0.5rem' }}>
                    <BarcodeGraphic value={scannableUrl || entry.barcode_value} />
                </div>

                {token && (
                    <div style={{
                        textAlign: 'center', fontSize: '0.68rem',
                        fontFamily: 'monospace', color: 'var(--text-muted)',
                        marginTop: '0.25rem', wordBreak: 'break-all', opacity: 0.7,
                    }}>
                        {token}
                    </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'center', marginTop: '0.5rem' }}>
                    <span
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            padding: '0.3rem 0.75rem',
                            borderRadius: '9999px',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            letterSpacing: '0.04em',
                            border: expired ? '1px solid #fecaca' : '1px solid #a7f3d0',
                            backgroundColor: expired ? '#fef2f2' : '#ecfdf5',
                            color: expired ? '#b91c1c' : '#047857'
                        }}
                    >
                        {expired ? '⚠ Item is Expired' : '✓ Verified Receipt'}
                    </span>
                </div>
            </div>

            <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                <div style={{ padding: '0.85rem 1rem', border: '1px solid var(--border)', borderRadius: '0.9rem', backgroundColor: 'var(--surface)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 700 }}>Item Name</div>
                    <div style={{ fontWeight: 700, marginTop: '0.25rem' }}>{entry.item_name || '-'}</div>
                </div>
                <div style={{ padding: '0.85rem 1rem', border: '1px solid var(--border)', borderRadius: '0.9rem', backgroundColor: 'var(--surface)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 700 }}>Type</div>
                    <div style={{ fontWeight: 700, marginTop: '0.25rem' }}>{entry.item_type || '-'}</div>
                </div>
                <div style={{ padding: '0.85rem 1rem', border: '1px solid var(--border)', borderRadius: '0.9rem', backgroundColor: 'var(--surface)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 700 }}>Item Code</div>
                    <div style={{ fontWeight: 700, marginTop: '0.25rem' }}>{entry.item_code || '-'}</div>
                </div>
                <div style={{ padding: '0.85rem 1rem', border: '1px solid var(--border)', borderRadius: '0.9rem', backgroundColor: 'var(--surface)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 700 }}>Supplier</div>
                    <div style={{ fontWeight: 700, marginTop: '0.25rem' }}>{entry.supplier_name || '-'}</div>
                </div>
            </div>

            <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                <div style={{ padding: '0.85rem 1rem', border: '1px solid var(--border)', borderRadius: '0.9rem', backgroundColor: 'var(--surface)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 700 }}>PO Number</div>
                    <div style={{ fontWeight: 700, marginTop: '0.25rem' }}>{entry.po_number || '-'}</div>
                </div>
                <div style={{ padding: '0.85rem 1rem', border: '1px solid var(--border)', borderRadius: '0.9rem', backgroundColor: 'var(--surface)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 700 }}>Received At</div>
                    <div style={{ fontWeight: 700, marginTop: '0.25rem' }}>
                        {entry.received_at ? new Date(entry.received_at).toLocaleString() : '-'}
                    </div>
                </div>
                <div style={{ padding: '0.85rem 1rem', border: '1px solid var(--border)', borderRadius: '0.9rem', backgroundColor: 'var(--surface)' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 700 }}>Expiry Date</div>
                    <div style={{ fontWeight: 700, marginTop: '0.25rem', color: expired ? '#b91c1c' : 'var(--text)' }}>
                        {entry.expiry_date || '-'}
                    </div>
                </div>
            </div>

            {showActions && onPrint && (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button className="btn btn-primary" type="button" onClick={onPrint}>
                        Print Label
                    </button>
                </div>
            )}
        </div>
    );
};