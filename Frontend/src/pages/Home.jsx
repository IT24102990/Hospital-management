import React from 'react';
import { Globe } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { usePreferences } from '../context/PreferencesContext';

const Home = () => {
    const navigate = useNavigate();
    const { t, theme, toggleTheme, language, setLanguage } = usePreferences();
    const isDark = theme === 'dark';

    // Use absolute paths for public folder assets
    const logoPath = '/Image/logo-round.png';
    const hospitalBgPath = '/Image/Hospital image.jpg';

    return (
        <div style={{
            minHeight: '100vh',
            display: 'flex',
            flexDirection: 'column',
            backgroundColor: 'var(--background)',
            color: 'var(--text)',
            fontFamily: "'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
        }}>
            {/* Theme and Language Controls */}
            <div style={{
                display: 'flex',
                gap: '1rem',
                position: 'absolute',
                top: '1.5rem',
                right: '2rem',
                zIndex: 10,
            }}>
                <button
                    type="button"
                    style={{
                        border: '1px solid var(--toggle-border)',
                        background: 'var(--toggle-bg)',
                        color: 'var(--text)',
                        borderRadius: '0.65rem',
                        padding: '0.55rem 0.8rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.45rem',
                        fontSize: '1rem',
                        boxShadow: '0 2px 8px rgba(0,0,0,0.08)'
                    }}
                    onClick={toggleTheme}
                    title={t('toggleTheme')}
                    aria-label={t('toggleTheme')}
                >
                    {theme === 'light' ? t('lightMode') : t('darkMode')}
                    {theme === 'light' ? <span role="img" aria-label="sun">🌞</span> : <span role="img" aria-label="moon">🌙</span>}
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Globe size={18} />
                    <select
                        className="lang-select"
                        value={language}
                        onChange={e => setLanguage(e.target.value)}
                        style={{
                            border: '1px solid var(--dropdown-border)',
                            background: 'var(--dropdown-bg)',
                            color: 'var(--dropdown-text)',
                            borderRadius: '0.5rem',
                            padding: '0.35rem 0.7rem',
                            fontWeight: 600,
                            fontSize: '1rem',
                        }}
                        aria-label={t('selectLanguage')}
                    >
                        <option value="en">English</option>
                        <option value="si">සිංහල</option>
                        <option value="ta">தமிழ்</option>
                    </select>
                </div>
            </div>
            {/* Top Header Section */}
            <div style={{
                display: 'flex',
                alignItems: 'center',
                padding: '1.5rem 2.5rem',
                borderBottom: '1px solid var(--border)',
                backgroundColor: 'var(--surface)',
                boxShadow: '0 2px 4px rgba(0,0,0,0.02)'
            }}>
                <div
                    style={{
                        height: '115px',
                        width: '115px',
                        borderRadius: '50%',
                        overflow: 'hidden',
                        border: '2px solid #1a237e',
                        marginRight: '2rem',
                        flexShrink: 0,
                        backgroundColor: isDark ? 'var(--surface)' : 'white'
                    }}
                >
                    <img
                        src={logoPath}
                        alt="Hospital Logo"
                        style={{
                            height: '100%',
                            width: '100%',
                            objectFit: 'cover'
                        }}
                    />
                </div>
                <div style={{ flex: 1 }}>
                    <h1 style={{
                        fontSize: '2.5rem',
                        fontWeight: 700,
                        color: 'var(--text)',
                        margin: 0,
                        letterSpacing: '-0.01em',
                        fontFamily: "'Georgia', serif"
                    }}>
                        {t('hospitalStoresManagementSystem')}
                    </h1>
                    <p style={{
                        fontSize: '1.2rem',
                        color: 'var(--accent)',
                        margin: 0,
                        fontWeight: 500,
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em'
                    }}>
                        {t('welcomeHospitalStores')}
                    </p>
                </div>
            </div>

            {/* Main Hero Section */}
            <div style={{
                flex: 1,
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden'
            }}>
                {/* Background Image */}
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

                {/* Slight Content Overlay for contrast if needed, but keeping it minimal as requested */}

                {/* Login Button Container */}
                <div style={{ zIndex: 1, textAlign: 'center' }}>
                    <button
                        onClick={() => navigate('/login')}
                        style={{
                            padding: '1.25rem 4.5rem',
                            fontSize: '1.75rem',
                            fontWeight: 700,
                            color: 'white',
                            backgroundColor: isDark ? 'var(--accent)' : '#00227b',
                            border: 'none',
                            borderRadius: '16px',
                            cursor: 'pointer',
                            boxShadow: isDark ? '0 10px 30px color-mix(in srgb, var(--accent) 55%, transparent)' : '0 10px 30px rgba(0, 34, 123, 0.5)',
                            transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                            letterSpacing: '0.05em'
                        }}
                        onMouseOver={(e) => {
                            e.currentTarget.style.transform = 'scale(1.05)';
                            e.currentTarget.style.backgroundColor = isDark ? 'var(--accent-hover)' : '#001a5e';
                            e.currentTarget.style.boxShadow = isDark ? '0 15px 40px color-mix(in srgb, var(--accent) 65%, transparent)' : '0 15px 40px rgba(0, 34, 123, 0.6)';
                        }}
                        onMouseOut={(e) => {
                            e.currentTarget.style.transform = 'scale(1)';
                            e.currentTarget.style.backgroundColor = isDark ? 'var(--accent)' : '#00227b';
                            e.currentTarget.style.boxShadow = isDark ? '0 10px 30px color-mix(in srgb, var(--accent) 55%, transparent)' : '0 10px 30px rgba(0, 34, 123, 0.5)';
                        }}
                    >
                        {t('login')}
                    </button>

                    {/* Floating Text below button if needed */}
                    <p style={{
                        marginTop: '1.5rem',
                        color: 'white',
                        fontWeight: 600,
                        fontSize: '1rem',
                        textShadow: '0 2px 4px rgba(0,0,0,0.5)',
                        opacity: 0.8
                    }}>
                        {t('secureAdministrativeAccessPortal')}
                    </p>
                </div>
            </div>

            {/* Footer */}
            <div style={{
                padding: '1rem',
                backgroundColor: 'var(--footer-bg)',
                textAlign: 'center',
                fontSize: '0.85rem',
                color: 'var(--footer-text)',
                fontWeight: 700,
                borderTop: '2px solid var(--footer-border)'
            }}>
                {t('allRightsReserved')}
            </div>
        </div>
    );
};

export default Home;
