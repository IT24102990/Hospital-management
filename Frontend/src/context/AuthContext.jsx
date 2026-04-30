import React, { createContext, useContext, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { authAPI, permissionAPI } from '../api';
import toast from 'react-hot-toast';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [permissions, setPermissions] = useState(null);
    const [loading, setLoading] = useState(true);
    const navigate = useNavigate();

    useEffect(() => {
        const initAuth = async () => {
            const savedUser = localStorage.getItem('user');
            const savedToken = localStorage.getItem('token');
            if (savedUser && savedToken) {
                const parsedUser = JSON.parse(savedUser);
                setUser(parsedUser);
                // Verify token is still valid by fetching permissions
                try {
                    const { data } = await permissionAPI.getMyPermissions();
                    setPermissions(data);
                } catch (e) {
                    const status = e?.response?.status;
                    if (status === 401 || status === 403) {
                        // Token expired or invalid — clear stale session
                        console.warn('Session expired. Clearing stale token.');
                        localStorage.removeItem('user');
                        localStorage.removeItem('token');
                        setUser(null);
                        setPermissions(null);
                    } else {
                        console.error('Initial permission fetch failed:', e?.message);
                    }
                }
            }
            setLoading(false);
        };
        initAuth();
    }, []);

    const fetchMyPermissions = async () => {
        try {
            const { data } = await permissionAPI.getMyPermissions();
            setPermissions(data);
        } catch (error) {
            console.error('Failed to fetch permissions');
        }
    };

    const login = async (credentials) => {
        try {
            const { data } = await authAPI.login(credentials);
            setUser(data.user);
            localStorage.setItem('user', JSON.stringify(data.user));
            localStorage.setItem('token', data.token);

            // Fetch permissions immediately after login
            try {
                const permRes = await permissionAPI.getMyPermissions();
                setPermissions(permRes.data);
            } catch (e) {
                console.error('Login permission fetch failed');
            }

            toast.success('Login successful!');
            navigate('/dashboard');
        } catch (error) {
            toast.error(error.response?.data?.error || 'Login failed');
            throw error;
        }
    };

    const logout = () => {
        setUser(null);
        setPermissions(null);
        localStorage.removeItem('user');
        localStorage.removeItem('token');
        navigate('/');
        toast.success('Logged out');
    };

    // Auto-logout after 5 minutes of inactivity
    useEffect(() => {
        if (!user) return;

        let timer;
        const resetTimer = () => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
                logout();
                toast.error('Session expired due to inactivity');
            }, 5 * 60 * 1000); // 5 minutes
        };

        // Events to monitor for activity
        const events = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart'];
        events.forEach(event => document.addEventListener(event, resetTimer));

        // Initial timer setup
        resetTimer();

        // Cleanup
        return () => {
            if (timer) clearTimeout(timer);
            events.forEach(event => document.removeEventListener(event, resetTimer));
        };
    }, [user, logout]);

    const hasPermission = (requiredRoles) => {
        return user && requiredRoles.includes(user.role);
    };

    const updateCurrentUser = (nextUser) => {
        setUser(nextUser);
        localStorage.setItem('user', JSON.stringify(nextUser));
    };

    return (
        <AuthContext.Provider value={{ user, permissions, fetchMyPermissions, login, logout, hasPermission, updateCurrentUser, loading }}>
            {!loading && children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);
