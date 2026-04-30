import React from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import {
    Globe,
    LayoutDashboard,
    Moon,
    Sun,
    Users,
    Package,
    ClipboardList,
    Truck,
    FileText,
    ShoppingCart,
    ShieldCheck,
    Calculator,
    LogOut
} from 'lucide-react';

const normalizeRole = (role) => String(role || '').trim().toLowerCase().replace(/\s+/g, '_');

const getInitials = (name) => {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'U';
    if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
    return `${parts[0].slice(0, 1)}${parts[1].slice(0, 1)}`.toUpperCase();
};

const languageLabels = {
    en: 'English',
    si: 'සිංහල',
    ta: 'தமிழ்'
};

const TopBar = () => {
    const { theme, language, toggleTheme, setLanguage, t } = usePreferences();

    return (
        <div className="top-bar">
            <div className="top-bar-controls">
                <div className="theme-toggle-wrapper">
                    <span className="theme-label">{theme === 'light' ? 'Light Mode' : 'Dark Mode'}</span>
                    <button
                        type="button"
                        className={`theme-pill ${theme}`}
                        onClick={toggleTheme}
                        title={t('toggleTheme')}
                        aria-label={t('toggleTheme')}
                    >
                        <div className="theme-pill-thumb">
                            {theme === 'light' ? '🌞' : '🌙'}
                        </div>
                    </button>
                </div>

                <div className="lang-dropdown" title={t('selectLanguage')}>
                    <Globe size={16} />
                    <select
                        className="lang-select"
                        value={language}
                        onChange={(event) => setLanguage(event.target.value)}
                        aria-label={t('selectLanguage')}
                    >
                        <option value="en">{languageLabels.en}</option>
                        <option value="si">{languageLabels.si}</option>
                        <option value="ta">{languageLabels.ta}</option>
                    </select>
                </div>
            </div>
        </div>
    );
};

const Sidebar = () => {
    const { user, logout } = useAuth();
    const { t } = usePreferences();
    const navigate = useNavigate();
    const location = useLocation();

    const menuItems = [
        { name: t('dashboard'), path: '/dashboard', icon: <LayoutDashboard size={20} />, roles: ['Admin', 'Store Manager', 'Department Staff', 'Department Head'] },
        { name: t('users'), path: '/users', icon: <Users size={20} />, roles: ['Admin', 'Store Manager', 'Department Staff', 'Department Head'] },
        { name: t('itemManagement'), path: '/items', icon: <Package size={20} />, roles: ['Admin', 'Store Manager'] },
        { name: t('stockRequests'), path: '/stock-requests', icon: <ClipboardList size={20} />, roles: ['Admin', 'Store Manager', 'Department Staff', 'Department Head'] },
        { name: t('suppliers'), path: '/suppliers', icon: <Truck size={20} />, roles: ['Admin', 'Store Manager'] },
        { name: t('quotations'), path: '/quotations', icon: <FileText size={20} />, roles: ['Admin', 'Store Manager'] },
        { name: t('purchaseOrders'), path: '/purchase-orders', icon: <ShoppingCart size={20} />, roles: ['Admin', 'Store Manager'] },
        { name: t('futureBudget'), path: '/future-budget', icon: <Calculator size={20} />, roles: ['Admin', 'Store Manager'] },
        { name: t('permissions'), path: '/permissions', icon: <ShieldCheck size={20} />, roles: ['Admin'] },
    ];

    return (
        <div className="sidebar">
            <div style={{ marginBottom: '3rem' }}>
                <h2 style={{ fontSize: '1.5rem', fontWeight: 700 }}>{t('appName')}</h2>
                <p style={{ fontSize: '0.75rem', color: 'var(--sidebar-muted)' }}>{t('authorizedOnly')}</p>
            </div>

            <nav style={{ flex: 1 }}>
                {menuItems.map((item) => (
                    item.roles.map(normalizeRole).includes(normalizeRole(user.role)) && (
                        <Link
                            key={item.path}
                            to={item.path}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.75rem',
                                padding: '0.75rem 1rem',
                                borderRadius: '0.5rem',
                                color: location.pathname === item.path ? 'white' : 'var(--sidebar-muted)',
                                backgroundColor: location.pathname === item.path ? 'var(--accent)' : 'transparent',
                                textDecoration: 'none',
                                marginBottom: '0.5rem',
                                transition: 'all 0.2s',
                            }}
                        >
                            {item.icon}
                            {item.name}
                        </Link>
                    )
                ))}
            </nav>

            <div style={{ borderTop: '1px solid color-mix(in srgb, var(--sidebar-muted) 30%, transparent)', paddingTop: '1.5rem' }}>
                <div
                    onClick={() => navigate('/profile')}
                    style={{
                        marginBottom: '1rem',
                        cursor: 'pointer',
                        padding: '0.5rem',
                        borderRadius: '0.5rem',
                        transition: 'background 0.2s'
                    }}
                    onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--sidebar-muted) 22%, transparent)'}
                    onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                    title={t('viewProfile')}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <div style={{ width: '40px', height: '40px', borderRadius: '50%', overflow: 'hidden', background: 'var(--primary-light)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--sidebar-text)', fontSize: '0.7rem', fontWeight: 700, flexShrink: 0 }}>
                            {(user.profileImage || user.profile_image_url) ? (
                                <img src={user.profileImage || user.profile_image_url} alt="User" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            ) : (
                                <span>{getInitials(user.name)}</span>
                            )}
                        </div>
                        <div>
                            <p style={{ fontWeight: 600 }}>{user.name}</p>
                            <p style={{ fontSize: '0.75rem', color: 'var(--sidebar-muted)' }}>{user.role}</p>
                        </div>
                    </div>
                </div>
                <button onClick={logout} className="btn btn-ghost" style={{ width: '100%', justifyContent: 'flex-start', color: '#f87171' }}>
                    <LogOut size={20} />
                    {t('logout')}
                </button>
            </div>
        </div>
    );
};

const Layout = ({ children }) => {
    return (
        <div className="app-container">
            <style>
                {`
                    @media (max-width: 768px) {
                        .hide-mobile { display: none !important; }
                    }
                `}
            </style>
            <Sidebar />
            <main className="main-content">
                <TopBar />
                <section className="page-content">
                    {children}
                </section>
            </main>
        </div>
    );
};

export default Layout;
