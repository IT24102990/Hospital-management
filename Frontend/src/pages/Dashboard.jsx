import React from 'react';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { Shield } from 'lucide-react';

const Dashboard = () => {
    const { user } = useAuth();
    const { t, theme } = usePreferences();
    const isDark = theme === 'dark';

    // Using assets from public folder for reliability
    const hospitalBgPath = '/Image/Hospital image.jpg';

    return (
        <div className="dashboard-page" style={{
            minHeight: 'calc(100dvh - 52px)',
            display: 'flex',
            flexDirection: 'column',
            backgroundColor: isDark ? 'var(--surface)' : 'white',
            color: isDark ? 'var(--text)' : '#0f172a',
            transition: 'background-color 0.3s ease, color 0.3s ease'
        }}>
            {/* Hero Section with Top-Left Info */}
            <div style={{
                flex: 1,
                position: 'relative',
                display: 'flex',
                overflow: 'hidden'
            }}>
                {/* Hospital Background */}
                <div style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    backgroundImage: `url("${hospitalBgPath}")`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                    zIndex: 0
                }}></div>

                {/* Information in Top-Left Corner */}
                <div style={{
                    zIndex: 1,
                    padding: '4rem 5rem',
                    width: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    justifyContent: 'flex-start'
                }}>
                    <div style={{
                        backgroundColor: isDark ? 'color-mix(in srgb, var(--surface) 20%, transparent)' : 'rgba(255, 255, 255, 0.15)',
                        padding: '2.5rem 3.5rem',
                        borderRadius: '24px',
                        backdropFilter: 'blur(12px)',
                        border: isDark ? '1px solid color-mix(in srgb, var(--border) 55%, transparent)' : '1px solid rgba(255, 255, 255, 0.3)',
                        textAlign: 'left',
                        boxShadow: isDark ? 'var(--shadow)' : '0 8px 32px 0 rgba(31, 38, 135, 0.15)'
                    }}>
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '1.5rem',
                            marginBottom: '1rem'
                        }}>
                            <div style={{
                                backgroundColor: isDark ? 'var(--accent)' : '#1a237e',
                                padding: '0.75rem',
                                borderRadius: '14px',
                                color: 'white'
                            }}>
                                <Shield size={28} />
                            </div>
                            <h2 style={{
                                fontSize: '2.75rem',
                                fontWeight: 900,
                                color: isDark ? 'var(--text)' : '#00227b',
                                margin: 0,
                                fontFamily: "'Georgia', serif",
                                letterSpacing: '-0.01em'
                            }}>
                                {t('welcomeBack')}, {user?.name}
                            </h2>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginLeft: '4.75rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                <div style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#10b981', boxShadow: '0 0 8px #10b981' }}></div>
                                <span style={{ fontSize: '1.15rem', fontWeight: 600, color: isDark ? 'var(--text)' : '#1e293b' }}>
                                    {t('systemStatusOperational')}
                                </span>
                            </div>

                            <div style={{
                                fontSize: '1.1rem',
                                fontWeight: 700,
                                color: isDark ? 'var(--accent)' : '#7c4dff',
                                textTransform: 'uppercase',
                                letterSpacing: '0.05em'
                            }}>
                                {t('loggedInAs')}: {user?.role}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Simplified Footer */}
            <div style={{
                padding: '1rem',
                backgroundColor: 'var(--footer-bg)',
                textAlign: 'center',
                fontSize: '0.85rem',
                color: 'var(--footer-text)',
                fontWeight: 700,
                borderTop: '2px solid var(--footer-border)',
                zIndex: 10
            }}>
                {t('dashboardFooterText')}
            </div>
        </div>
    );
};

export default Dashboard;
