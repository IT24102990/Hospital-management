import React, { useState, useEffect, useRef } from 'react';
import { Globe } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { LogIn, Eye, EyeOff } from 'lucide-react';
import { isBlank, mapApiErrorsToFields } from '../utils/formValidation';

const Login = () => {
    const [credentials, setCredentials] = useState({ username: '', password: '' });
    const [errors, setErrors] = useState({});
    const [showPassword, setShowPassword] = useState(false);
    const { login } = useAuth();
    const { t, theme, toggleTheme, language, setLanguage } = usePreferences();
    const [loading, setLoading] = useState(false);
    const [showFaceId, setShowFaceId] = useState(false);
    const [showQrCode, setShowQrCode] = useState(false);
    const [qrSessionId, setQrSessionId] = useState(null);
    const [qrBaseUrl, setQrBaseUrl] = useState(
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
            ? 'https://kera-unponderous-estela.ngrok-free.dev'
            : window.location.origin
    );
    const [qrPollingInterval, setQrPollingInterval] = useState(null);
    const [cameraStream, setCameraStream] = useState(null);
    const [capturedImage, setCapturedImage] = useState(null);
    const videoRef = useRef(null);
    const canvasRef = useRef(null);

    const validate = () => {
        const nextErrors = {};
        if (isBlank(credentials.username)) nextErrors.username = t('usernameRequired');
        if (isBlank(credentials.password)) nextErrors.password = t('passwordRequired');
        setErrors(nextErrors);
        return Object.keys(nextErrors).length === 0;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!validate()) return;
        setLoading(true);
        try {
            await login(credentials);
            setErrors({});
        } catch (error) {
            const fieldErrors = mapApiErrorsToFields(error);
            if (Object.keys(fieldErrors).length > 0) {
                setErrors(fieldErrors);
            } else if (error?.response?.data?.error) {
                // Handle backend error keys for username/password
                if (error.response.data.error === 'invalidCredentials') {
                    setErrors({
                        username: t('invalidCredentials'),
                        password: t('invalidCredentials'),
                        bothInvalid: true
                    });
                } else if (error.response.data.error === 'passwordIncorrect') {
                    setErrors({ password: t('passwordIncorrect') });
                } else {
                    setErrors({ password: error.response.data.error });
                }
            }
            // Show Face ID fallback if password fails
            if (error?.response?.status === 401 && credentials.username) {
                setShowFaceId(true);
            }
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (cameraStream && videoRef.current) {
            videoRef.current.srcObject = cameraStream;
        }
    }, [cameraStream]);

    const startCamera = async () => {
        try {
            setErrors({});
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
            setCameraStream(stream);
            // srcObject will be set by useEffect after re-render
        } catch (err) {
            console.error('Camera access failed:', err);
            setErrors({ camera: 'Could not access camera. Please check permissions.' });
        }
    };

    const stopCamera = () => {
        if (cameraStream) {
            cameraStream.getTracks().forEach(track => track.stop());
            setCameraStream(null);
        }
    };

    const handleGenerateQr = async () => {
        setLoading(true);
        setErrors({});
        try {
            const { authAPI } = await import('../api');
            const { data } = await authAPI.generateQrSession(credentials.username);
            setQrSessionId(data.sessionId);
            
            // If on localhost, default to provided ngrok URL or local IP
            if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
                setQrBaseUrl(qrBaseUrl || (data.localIp ? `http://${data.localIp}:5173` : 'https://kera-unponderous-estela.ngrok-free.dev'));
            } else {
                setQrBaseUrl(window.location.origin);
            }
            
            setShowQrCode(true);
            
            // Start polling
            const interval = setInterval(async () => {
                try {
                    const statusRes = await authAPI.checkQrSession(data.sessionId);
                    if (statusRes.data.status === 'Verified') {
                        clearInterval(interval);
                        localStorage.setItem('user', JSON.stringify(statusRes.data.user));
                        localStorage.setItem('token', statusRes.data.token);
                        window.location.href = '/dashboard';
                    }
                } catch (pollErr) {
                    if (pollErr.response?.status === 410) {
                        clearInterval(interval);
                        setErrors({ qr: 'QR code expired. Please generate a new one.' });
                        setQrSessionId(null);
                        setShowQrCode(false);
                    }
                }
            }, 3000);
            
            setQrPollingInterval(interval);
        } catch (error) {
            setErrors({ qr: 'Failed to generate QR code. Try again.' });
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        return () => {
            if (qrPollingInterval) clearInterval(qrPollingInterval);
        };
    }, [qrPollingInterval]);

    const capturePhoto = () => {
        if (videoRef.current && canvasRef.current) {
            const video = videoRef.current;
            const canvas = canvasRef.current;
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
            setCapturedImage(dataUrl);
            stopCamera();
        }
    };

    const handleFaceLogin = async () => {
        if (!capturedImage) return;
        setLoading(true);
        try {
            // We need faceLogin in AuthContext or call it here
            // For simplicity, let's use the login function if we update it, or call authAPI directly
            const { authAPI } = await import('../api');
            const { data } = await authAPI.faceLogin({
                username: credentials.username,
                liveImage: capturedImage
            });

            // Re-use logic from AuthContext login
            localStorage.setItem('user', JSON.stringify(data.user));
            localStorage.setItem('token', data.token);
            window.location.href = '/dashboard'; // Force reload to keep it simple OR use navigate if accessible
        } catch (error) {
            const msg = error.response?.data?.error || 'Face ID verification failed';
            setErrors({ faceId: msg });
        } finally {
            setLoading(false);
            setCapturedImage(null);
        }
    };

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                height: '100vh',
                background: (document.documentElement.getAttribute('data-theme') === 'dark') ? 'var(--background)' : '#1e293b',
            }}
        >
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
            <div className="card" style={{ width: '100%', maxWidth: '400px' }}>
                <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
                    <h1 style={{ color: 'var(--primary)', marginBottom: '0.5rem' }}>{t('hospitalSystem')}</h1>
                    <p style={{ color: 'var(--text-muted)' }}>{t('inventoryUserManagement')}</p>
                </div>

                <form onSubmit={handleSubmit} autoComplete="off">
                    <div style={{ marginBottom: '1.5rem' }}>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('username')}</label>
                        <input
                            type="text"
                            name="login_username"
                            autoComplete="off"
                            className={`input ${(errors.username || errors.bothInvalid) ? 'input-error' : ''}`}
                            placeholder={t('enterUsername')}
                            value={credentials.username}
                            onChange={(e) => {
                                setCredentials({ ...credentials, username: e.target.value });
                                if (errors.username || errors.bothInvalid) setErrors((prev) => ({ ...prev, username: '', bothInvalid: false }));
                            }}
                            required
                        />
                        {(errors.username || errors.bothInvalid) && <p className="field-error">{errors.username || t('invalidCredentials')}</p>}
                    </div>
                    <div style={{ marginBottom: '2rem' }}>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('password')}</label>
                        <div style={{ position: 'relative' }}>
                            <input
                                type={showPassword ? 'text' : 'password'}
                                name="login_password"
                                autoComplete="new-password"
                                className={`input ${(errors.password || errors.bothInvalid) ? 'input-error' : ''}`}
                                style={{ paddingRight: '2.75rem' }}
                                placeholder="••••••••"
                                value={credentials.password}
                                onChange={(e) => {
                                    setCredentials({ ...credentials, password: e.target.value });
                                    if (errors.password || errors.bothInvalid) setErrors((prev) => ({ ...prev, password: '', bothInvalid: false }));
                                }}
                                required
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword((prev) => !prev)}
                                style={{
                                    position: 'absolute',
                                    right: '0.6rem',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    border: 'none',
                                    background: 'transparent',
                                    cursor: 'pointer',
                                    color: 'var(--text-muted)'
                                }}
                                aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                            >
                                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                            </button>
                        </div>
                        {(errors.password || errors.bothInvalid) && <p className="field-error">{errors.password || t('invalidCredentials')}</p>}
                    </div>

                    <button type="submit" className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }} disabled={loading}>
                        <LogIn size={20} />
                        {loading ? t('loggingIn') : t('signIn')}
                    </button>
                </form>

                {showFaceId && (
                    <div style={{ marginTop: '1.5rem', textAlign: 'center', borderTop: '1px solid var(--border)', paddingTop: '1.5rem' }}>
                        <p style={{ marginBottom: '1rem', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                            Password incorrect? Try Face ID instead.
                        </p>
                        {!cameraStream && !capturedImage && (
                            <button
                                type="button"
                                className="btn btn-ghost"
                                style={{ width: '100%', border: '1px solid var(--primary)', color: 'var(--primary)' }}
                                onClick={startCamera}
                            >
                                Verify Face ID
                            </button>
                        )}

                        {cameraStream && (
                            <div style={{ position: 'relative', width: '100%', borderRadius: '0.5rem', overflow: 'hidden', background: '#000' }}>
                                <video ref={videoRef} autoPlay playsInline style={{ width: '100%', transform: 'scaleX(-1)' }} />
                                <button
                                    type="button"
                                    className="btn btn-primary"
                                    style={{ position: 'absolute', bottom: '1rem', left: '50%', transform: 'translateX(-50%)' }}
                                    onClick={capturePhoto}
                                >
                                    Scan Face
                                </button>
                            </div>
                        )}

                        {capturedImage && (
                            <div style={{ textAlign: 'center' }}>
                                <img src={capturedImage} alt="Captured" style={{ width: '100%', borderRadius: '0.5rem', transform: 'scaleX(-1)', marginBottom: '1rem' }} />
                                <div style={{ display: 'flex', gap: '1rem' }}>
                                    <button
                                        type="button"
                                        className="btn btn-ghost"
                                        style={{ flex: 1, border: '1px solid var(--border)' }}
                                        onClick={() => { setCapturedImage(null); startCamera(); }}
                                    >
                                        Retake
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-primary"
                                        style={{ flex: 2 }}
                                        onClick={handleFaceLogin}
                                        disabled={loading}
                                    >
                                        {loading ? 'Verifying...' : 'Login with Face ID'}
                                    </button>
                                </div>
                            </div>
                        )}

                        {errors.faceId && <p className="field-error" style={{ marginTop: '1rem' }}>{errors.faceId}</p>}
                        {errors.camera && (
                            <div style={{ marginTop: '1rem' }}>
                                <p className="field-error" style={{ marginBottom: '1rem' }}>{errors.camera}</p>
                                {!showQrCode && (
                                    <button
                                        type="button"
                                        className="btn btn-ghost"
                                        style={{ width: '100%', border: '1px solid var(--primary)', color: 'var(--primary)' }}
                                        onClick={handleGenerateQr}
                                        disabled={loading}
                                    >
                                        {loading ? 'Generating...' : 'Verify through QR code'}
                                    </button>
                                )}
                            </div>
                        )}

                        {showQrCode && qrSessionId && (
                            <div style={{ marginTop: '1.5rem', background: 'var(--card-bg)', padding: '1.5rem', borderRadius: '1rem', border: '1px solid var(--border)' }}>
                                <p style={{ marginBottom: '1rem', fontWeight: 600 }}>Scan with your mobile phone</p>
                                
                                <div style={{ marginBottom: '1rem' }}>
                                    <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block', marginBottom: '0.25rem' }}>
                                        Verification URL (e.g. ngrok):
                                    </label>
                                    <input 
                                        type="text" 
                                        value={qrBaseUrl || ''} 
                                        onChange={(e) => setQrBaseUrl(e.target.value)}
                                        placeholder="https://your-ngrok-url.dev"
                                        style={{ 
                                            background: 'transparent', 
                                            border: '1px solid var(--border)', 
                                            borderRadius: '0.25rem', 
                                            padding: '0.5rem', 
                                            fontSize: '0.85rem',
                                            textAlign: 'center',
                                            width: '100%',
                                            maxWidth: '300px',
                                            color: 'var(--primary)',
                                            fontWeight: '600'
                                        }}
                                    />
                                    <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.5rem', lineHeight: '1.4' }}>
                                        Using ngrok? Paste your <b>https://...</b> URL here.<br/>
                                        Using Wi-Fi? Use <b>http://192.168.x.x:5173</b>
                                    </p>
                                </div>

                                <div style={{ background: 'white', padding: '1rem', display: 'inline-block', borderRadius: '0.5rem' }}>
                                    <img 
                                        src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(`${qrBaseUrl}/verify-face-mobile/${qrSessionId}`)}`} 
                                        alt="QR Code" 
                                    />
                                </div>
                                <p style={{ marginTop: '1rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                                    Waiting for mobile verification...
                                </p>
                                <button 
                                    type="button" 
                                    className="btn btn-ghost" 
                                    style={{ marginTop: '1rem', fontSize: '0.8rem' }}
                                    onClick={() => {
                                        if (qrPollingInterval) clearInterval(qrPollingInterval);
                                        setShowQrCode(false);
                                        setQrSessionId(null);
                                    }}
                                >
                                    Cancel
                                </button>
                            </div>
                        )}
                        {errors.qr && <p className="field-error" style={{ marginTop: '1rem' }}>{errors.qr}</p>}

                        <canvas ref={canvasRef} style={{ display: 'none' }} />
                    </div>
                )}
            </div>
        </div>
    );
};

export default Login;
