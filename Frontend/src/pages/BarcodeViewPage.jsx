import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';

// ─── Loading Skeleton ─────────────────────────────────────────────────────────
function Skeleton({ h = '1.1rem', w = '100%', radius = '0.5rem', mb = '0' }) {
    return (
        <div style={{
            height: h, width: w, borderRadius: radius,
            background: 'linear-gradient(90deg, #e2e8f0 25%, #f1f5f9 50%, #e2e8f0 75%)',
            backgroundSize: '200% 100%',
            animation: 'shimmer 1.4s infinite',
            marginBottom: mb,
        }} />
    );
}

// ─── Detail chip ──────────────────────────────────────────────────────────────
function DetailChip({ label, value, mono = false, fullWidth = false }) {
    return (
        <div style={{
            background: 'var(--bv-surface)',
            border: '1px solid var(--bv-border)',
            borderRadius: '0.85rem',
            padding: '0.8rem 1rem',
            boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
            gridColumn: fullWidth ? '1 / -1' : undefined,
        }}>
            <div style={{
                fontSize: '0.65rem', fontWeight: 700, textTransform: 'uppercase',
                letterSpacing: '0.1em', color: 'var(--bv-muted)', marginBottom: '0.3rem',
            }}>
                {label}
            </div>
            <div style={{
                fontSize: mono ? '0.88rem' : '0.95rem',
                fontWeight: 700,
                color: 'var(--bv-text)',
                fontFamily: mono ? "'Courier New', monospace" : undefined,
                wordBreak: 'break-word',
            }}>
                {value || '—'}
            </div>
        </div>
    );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function BarcodeViewPage() {
    const { barcodeValue } = useParams();
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    useEffect(() => {
        if (!barcodeValue) { setError('No barcode specified.'); setLoading(false); return; }
        setLoading(true);
        fetch(`/api/items/barcode/${encodeURIComponent(barcodeValue)}/json`)
            .then(async (res) => {
                if (!res.ok) {
                    const body = await res.json().catch(() => ({}));
                    throw new Error(body.error || `HTTP ${res.status}`);
                }
                return res.json();
            })
            .then((json) => { setData(json.data); setLoading(false); })
            .catch((err) => { setError(err.message || 'Failed to load details.'); setLoading(false); });
    }, [barcodeValue]);

    const receivedAt = data?.received_at
        ? new Date(data.received_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
        : null;

    const isExpired = (() => {
        const text = String(data?.expiry_date || '').trim();
        if (!text) return false;
        const expiry = new Date(`${text}T00:00:00Z`);
        if (Number.isNaN(expiry.getTime())) return false;
        const now = new Date();
        const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
        return expiry.getTime() < todayUtc;
    })();

    return (
        <>
            <style>{`
                :root {
                    --bv-bg: #f0f4f8;
                    --bv-surface: #ffffff;
                    --bv-border: #e2e8f0;
                    --bv-text: #0f172a;
                    --bv-muted: #64748b;
                    --bv-accent: #3b82f6;
                    --bv-accent-bg: #eff6ff;
                    --bv-accent-border: #bfdbfe;
                    --bv-success: #10b981;
                    --bv-success-bg: #ecfdf5;
                    --bv-success-border: #a7f3d0;
                }
                [data-theme='dark'] {
                    --bv-bg: #020617;
                    --bv-surface: #0f172a;
                    --bv-border: #1e293b;
                    --bv-text: #e2e8f0;
                    --bv-muted: #94a3b8;
                    --bv-accent-bg: #172554;
                    --bv-accent-border: #1e3a8a;
                    --bv-success-bg: #022c22;
                    --bv-success-border: #064e3b;
                }
                @keyframes shimmer {
                    0%   { background-position: -200% 0; }
                    100% { background-position:  200% 0; }
                }
                @keyframes bv-fadeUp {
                    from { opacity: 0; transform: translateY(18px); }
                    to   { opacity: 1; transform: translateY(0); }
                }
                .bv-anim { animation: bv-fadeUp 0.45s ease both; }
                .bv-anim-1 { animation-delay: 0.05s; }
                .bv-anim-2 { animation-delay: 0.1s; }
                .bv-anim-3 { animation-delay: 0.15s; }
                .bv-anim-4 { animation-delay: 0.2s; }
            `}</style>

            <div style={{
                minHeight: '100dvh',
                background: 'linear-gradient(160deg, #0f172a 0%, #1e3a5f 45%, #0f172a 100%)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                paddingBottom: 'env(safe-area-inset-bottom, 1.5rem)',
            }}>
                {/* ── Header ── */}
                <div className="bv-anim" style={{
                    width: '100%', maxWidth: 520,
                    padding: '1.25rem 1.25rem 0.75rem',
                    display: 'flex', alignItems: 'center', gap: '0.75rem',
                }}>
                    <div style={{
                        width: 44, height: 44, flexShrink: 0,
                        background: 'rgba(59,130,246,0.18)',
                        border: '1.5px solid rgba(59,130,246,0.35)',
                        borderRadius: '0.75rem',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: '1.4rem',
                    }}>📦</div>
                    <div>
                        <div style={{ color: '#f1f5f9', fontSize: '1.05rem', fontWeight: 800, lineHeight: 1.2 }}>
                            Item Receipt Details
                        </div>
                        <div style={{ color: '#94a3b8', fontSize: '0.78rem', marginTop: '0.15rem' }}>
                            Scanned Item Details
                        </div>
                    </div>
                </div>

                {/* ── Content ── */}
                <div style={{
                    width: 'calc(100% - 1.5rem)', maxWidth: 500,
                    margin: '0 0.75rem',
                    display: 'flex', flexDirection: 'column', gap: '0.85rem',
                }}>

                    {/* Error */}
                    {error && (
                        <div className="bv-anim bv-anim-1" style={{
                            background: '#fef2f2', border: '1px solid #fecaca',
                            borderRadius: '1rem', padding: '2rem 1.5rem',
                            textAlign: 'center', boxShadow: '0 4px 16px -4px rgba(0,0,0,0.15)',
                        }}>
                            <div style={{ fontSize: '3rem', marginBottom: '0.75rem' }}>🔍</div>
                            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#991b1b', marginBottom: '0.4rem' }}>
                                Item Not Found
                            </div>
                            <div style={{ fontSize: '0.85rem', color: '#b91c1c' }}>{error}</div>
                        </div>
                    )}

                    {/* Loading skeleton */}
                    {loading && !error && (
                        <>
                            <div style={{
                                background: 'linear-gradient(135deg,#1e293b,#0f172a)',
                                borderRadius: '1rem', padding: '1.5rem',
                                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem',
                            }}>
                                <Skeleton h="2.1rem" w="85%" radius="0.65rem" />
                            </div>
                            <div style={{
                                background: '#fff', borderRadius: '1rem', padding: '1.25rem',
                                display: 'flex', flexDirection: 'column', gap: '0.6rem',
                            }}>
                                <Skeleton h="0.65rem" w="60px" radius="0.3rem" />
                                <Skeleton h="1.6rem" w="75%" radius="0.5rem" />
                                <Skeleton h="1.5rem" w="100px" radius="0.5rem" />
                            </div>
                            <div style={{
                                background: 'var(--bv-bg, #f0f4f8)', borderRadius: '1rem', padding: '1rem',
                                display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem',
                            }}>
                                {[1,2,3,4].map(i => (
                                    <div key={i} style={{
                                        background: '#fff', borderRadius: '0.85rem', padding: '0.85rem',
                                        border: '1px solid #e2e8f0',
                                    }}>
                                        <Skeleton h="0.6rem" w="50px" radius="0.3rem" mb="0.4rem" />
                                        <Skeleton h="0.9rem" w="80%" radius="0.4rem" />
                                    </div>
                                ))}
                            </div>
                        </>
                    )}

                    {/* Data */}
                    {data && !loading && (
                        <>
                            {/* Status banner */}
                            <div className="bv-anim bv-anim-1" style={{
                                background: 'linear-gradient(135deg, #1e293b, #0f172a)',
                                border: '1px solid rgba(59,130,246,0.25)',
                                borderRadius: '1rem',
                                padding: '1rem 1.1rem',
                                display: 'flex', flexDirection: 'column', alignItems: 'center',
                                gap: '0.45rem',
                                boxShadow: '0 8px 32px -8px rgba(0,0,0,0.5)',
                            }}>
                                {isExpired ? (
                                    <div style={{
                                        width: '100%',
                                        background: '#dc2626',
                                        border: '1px solid #b91c1c',
                                        color: '#ffffff',
                                        borderRadius: '0.8rem',
                                        padding: '0.7rem 0.9rem',
                                        textAlign: 'center',
                                        fontSize: '1rem',
                                        fontWeight: 900,
                                        letterSpacing: '0.12em',
                                        textTransform: 'uppercase',
                                    }}>
                                        Expired Item
                                    </div>
                                ) : (
                                    <div style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
                                        padding: '0.45rem 0.9rem',
                                        borderRadius: '0.75rem',
                                        background: 'var(--bv-success-bg, #ecfdf5)',
                                        border: '1px solid var(--bv-success-border, #a7f3d0)',
                                        color: 'var(--bv-success, #10b981)',
                                        fontSize: '0.76rem', fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase',
                                    }}>
                                        Verified Receipt
                                    </div>
                                )}
                            </div>

                            {/* Item name hero */}
                            <div className="bv-anim bv-anim-2" style={{
                                background: 'var(--bv-surface)',
                                borderRadius: '1rem',
                                padding: '1.1rem 1.25rem',
                                boxShadow: '0 4px 24px -4px rgba(0,0,0,0.12)',
                                border: '1px solid var(--bv-border)',
                            }}>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                                    <div style={{
                                        fontSize: '0.65rem', fontWeight: 700, textTransform: 'uppercase',
                                        letterSpacing: '0.1em', color: 'var(--bv-muted)',
                                    }}>Item Name</div>
                                    <div style={{
                                        fontSize: '1.5rem', fontWeight: 900,
                                        color: 'var(--bv-text)', lineHeight: 1.2,
                                    }}>
                                        {data.item_name || '—'}
                                    </div>
                                    <div style={{
                                        display: 'inline-flex', alignItems: 'center',
                                        background: 'var(--bv-accent-bg)',
                                        color: 'var(--bv-accent)',
                                        border: '1px solid var(--bv-accent-border)',
                                        borderRadius: '0.5rem',
                                        padding: '0.25rem 0.65rem',
                                        fontSize: '0.82rem', fontWeight: 700,
                                        alignSelf: 'flex-start', marginTop: '0.2rem',
                                        fontFamily: "'Courier New', monospace",
                                    }}>
                                        # {data.item_code || '—'}
                                    </div>
                                </div>
                            </div>

                            {/* Details grid */}
                            <div className="bv-anim bv-anim-3" style={{
                                background: 'var(--bv-bg, #f0f4f8)',
                                border: '1.5px solid var(--bv-border)',
                                borderRadius: '1rem',
                                padding: '1rem',
                                display: 'grid',
                                gridTemplateColumns: '1fr 1fr',
                                gap: '0.75rem',
                            }}>
                                <DetailChip label="Type" value={data.item_type} />
                                <DetailChip label="Supplier" value={data.supplier_name} />
                                <DetailChip label="PO Number" value={data.po_number} mono />
                                <DetailChip label="Received At" value={receivedAt} />
                                <DetailChip label="Expiry Date" value={data.expiry_date || '-'} fullWidth />
                            </div>
                        </>
                    )}
                </div>

                {/* Footer */}
                <div className="bv-anim bv-anim-4" style={{
                    color: '#475569', fontSize: '0.72rem',
                    textAlign: 'center',
                    padding: '1.25rem 1.25rem 1.5rem',
                    maxWidth: 500, width: '100%',
                }}>
                    Inventory Management System — Item Receipt Verification
                </div>
            </div>
        </>
    );
}
