import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authAPI } from '../api';
import toast from 'react-hot-toast';
import { Lock, Save, ArrowLeft, ShieldCheck, User as UserIcon, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { isBlank, isStrongPassword, mapApiErrorsToFields } from '../utils/formValidation';

const ChangePassword = () => {
    const { user } = useAuth();
    const navigate = useNavigate();
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [otp, setOtp] = useState('');
    const [otpStep, setOtpStep] = useState(false);
    const [otpSent, setOtpSent] = useState(false);
    const [secondsLeft, setSecondsLeft] = useState(0);
    const [otpLoading, setOtpLoading] = useState(false);
    const [showNewPassword, setShowNewPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [errors, setErrors] = useState({});
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (secondsLeft <= 0) return undefined;

        const timer = setInterval(() => {
            setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
        }, 1000);

        return () => clearInterval(timer);
    }, [secondsLeft]);

    const formatCountdown = (seconds) => {
        const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
        const secs = String(seconds % 60).padStart(2, '0');
        return `${mins}:${secs}`;
    };

    const handleRequestOtp = async () => {
        if (otpLoading || secondsLeft > 0) return;

        if (!String(user?.email || '').trim()) {
            toast.error('No valid email is linked to your account. Please contact admin.');
            return;
        }

        setOtpLoading(true);
        try {
            const response = await authAPI.requestPasswordOtp();
            const nextCooldown = response.data?.resendAfterSeconds || 120;

            setOtpStep(true);
            setOtpSent(true);
            setSecondsLeft(nextCooldown);
            toast.success('OTP sent to your email');
        } catch (error) {
            const retryAfter = Number(error.response?.data?.retryAfterSeconds || 0);
            if (retryAfter > 0) {
                setOtpStep(true);
                setOtpSent(true);
                setSecondsLeft(retryAfter);
            }
            const serverMsg = error.response?.data?.error;
            toast.error(serverMsg || 'Unable to send OTP right now. Please contact admin.');
        } finally {
            setOtpLoading(false);
        }
    };

    const handleStartOtpFlow = async (e) => {
        e.preventDefault();

        const nextErrors = {};
        if (isBlank(newPassword)) nextErrors.newPassword = 'New password is required';
        if (!isBlank(newPassword) && !isStrongPassword(newPassword)) {
            nextErrors.newPassword = 'Password must be 8+ chars with uppercase, number, and special character';
        }
        if (isBlank(confirmPassword)) nextErrors.confirmPassword = 'Please confirm your new password';
        if (!isBlank(confirmPassword) && newPassword !== confirmPassword) {
            nextErrors.confirmPassword = 'New passwords do not match';
        }

        setErrors(nextErrors);
        if (Object.keys(nextErrors).length > 0) return;

        setLoading(true);
        try {
            await authAPI.validateNewPassword(newPassword);
            
            // Open OTP step only if validation passes
            setOtpStep(true);
            setOtp('');
            setOtpSent(false);
            setSecondsLeft(0);
            toast.success('Now click Send OTP to get your verification code.');
        } catch (error) {
            const fieldErrors = mapApiErrorsToFields(error);
            if (Object.keys(fieldErrors).length > 0) {
                setErrors(fieldErrors);
            }
            toast.error(error.response?.data?.error || 'Validation failed');
        } finally {
            setLoading(false);
        }
    };

    const handleVerifyAndUpdate = async (e) => {
        e.preventDefault();

        const nextErrors = {};
        if (isBlank(otp)) nextErrors.otp = 'OTP is required';
        if (!isBlank(otp) && !/^\d{6}$/.test(otp)) nextErrors.otp = 'OTP must be a 6-digit code';

        setErrors((prev) => ({ ...prev, ...nextErrors }));
        if (Object.keys(nextErrors).length > 0) return;

        setLoading(true);
        try {
            await authAPI.changePassword({ otp, newPassword });
            toast.success('Your password has been securely updated');
            navigate('/profile');
        } catch (error) {
            const fieldErrors = mapApiErrorsToFields(error);
            if (Object.keys(fieldErrors).length > 0) {
                setErrors(fieldErrors);
            }
            toast.error(`${error.response?.data?.error || 'Security update failed'}. If you cannot complete verification, contact admin.`);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div style={{ maxWidth: '600px', margin: '2rem auto' }}>
            <button
                onClick={() => navigate('/profile')}
                className="btn btn-ghost"
                style={{ marginBottom: '2rem', display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem' }}
            >
                <ArrowLeft size={20} />
                Back to Profile
            </button>

            <div className="card" style={{ padding: '2.5rem', boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)' }}>
                <div style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
                    <div style={{
                        width: '60px',
                        height: '60px',
                        borderRadius: '16px',
                        backgroundColor: '#eef2ff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--accent)',
                        margin: '0 auto 1.5rem'
                    }}>
                        <ShieldCheck size={32} />
                    </div>
                    <h1 style={{ fontSize: '1.75rem', fontWeight: 800, color: '#1e293b', marginBottom: '0.5rem' }}>Security Settings</h1>
                    <p style={{ color: 'var(--text-muted)' }}>Protect your account with a secure password</p>
                </div>

                <div style={{
                    backgroundColor: '#f8fafc',
                    padding: '1rem',
                    borderRadius: '0.75rem',
                    marginBottom: '2rem',
                    border: '1px solid #e2e8f0',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '1rem'
                }}>
                    <div style={{ color: 'var(--accent)' }}>
                        <UserIcon size={20} />
                    </div>
                    <div>
                        <p style={{ fontSize: '0.875rem', fontWeight: 600, color: '#475569' }}>{user.name}</p>
                        <p style={{ fontSize: '0.75rem', color: '#64748b' }}>{user.email}</p>
                    </div>
                </div>

                <form onSubmit={handleStartOtpFlow} autoComplete="off" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                    <div className="form-group">
                        <label style={{ color: '#475569', fontWeight: 600, marginBottom: '0.5rem', display: 'block' }}>New Password</label>
                        <div style={{ position: 'relative' }}>
                            <Lock size={18} style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                            <input
                                type={showNewPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                className={`input ${errors.newPassword ? 'input-error' : ''}`}
                                style={{ paddingLeft: '2.75rem', paddingRight: '2.75rem' }}
                                value={newPassword}
                                onChange={(e) => {
                                    setNewPassword(e.target.value);
                                    if (errors.newPassword) setErrors((prev) => ({ ...prev, newPassword: '' }));
                                }}
                                required
                                placeholder="Create a strong password"
                            />
                            <button
                                type="button"
                                onClick={() => setShowNewPassword((prev) => !prev)}
                                style={{
                                    position: 'absolute',
                                    right: '0.75rem',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    border: 'none',
                                    background: 'transparent',
                                    cursor: 'pointer',
                                    color: '#94a3b8'
                                }}
                                aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                            >
                                {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                            </button>
                        </div>
                        {errors.newPassword && <p className="field-error">{errors.newPassword}</p>}
                        <p style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.5rem' }}>Minimum 8 characters with letters and numbers</p>
                    </div>

                    <div className="form-group">
                        <label style={{ color: '#475569', fontWeight: 600, marginBottom: '0.5rem', display: 'block' }}>Confirm New Password</label>
                        <div style={{ position: 'relative' }}>
                            <Lock size={18} style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                            <input
                                type={showConfirmPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                className={`input ${errors.confirmPassword ? 'input-error' : ''}`}
                                style={{ paddingLeft: '2.75rem', paddingRight: '2.75rem' }}
                                value={confirmPassword}
                                onChange={(e) => {
                                    setConfirmPassword(e.target.value);
                                    if (errors.confirmPassword) setErrors((prev) => ({ ...prev, confirmPassword: '' }));
                                }}
                                required
                                placeholder="Repeat your new password"
                            />
                            <button
                                type="button"
                                onClick={() => setShowConfirmPassword((prev) => !prev)}
                                style={{
                                    position: 'absolute',
                                    right: '0.75rem',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    border: 'none',
                                    background: 'transparent',
                                    cursor: 'pointer',
                                    color: '#94a3b8'
                                }}
                                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                            >
                                {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                            </button>
                        </div>
                        {errors.confirmPassword && <p className="field-error">{errors.confirmPassword}</p>}
                    </div>

                    <button
                        type="submit"
                        className="btn btn-primary"
                        disabled={otpLoading}
                        style={{
                            marginTop: '1rem',
                            height: '3.5rem',
                            fontSize: '1rem',
                            fontWeight: 700,
                            boxShadow: '0 4px 14px 0 rgba(26, 35, 126, 0.39)'
                        }}
                    >
                        {otpLoading ? 'Sending OTP...' : (
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.75rem' }}>
                                <Save size={20} />
                                Update Password
                            </div>
                        )}
                    </button>
                </form>

                {otpStep && (
                    <form onSubmit={handleVerifyAndUpdate} autoComplete="off" style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1.5rem', paddingTop: '1.5rem', borderTop: '1px solid #e2e8f0' }}>
                        <div className="form-group">
                            <label style={{ color: '#475569', fontWeight: 600, marginBottom: '0.5rem', display: 'block' }}>OTP Verification</label>
                            <div style={{ display: 'flex', gap: '0.75rem' }}>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    className={`input ${errors.otp ? 'input-error' : ''}`}
                                    style={{ letterSpacing: '0.15rem', fontWeight: 700 }}
                                    value={otp}
                                    onChange={(e) => {
                                        const value = e.target.value.replace(/\D/g, '').slice(0, 6);
                                        setOtp(value);
                                        if (errors.otp) setErrors((prev) => ({ ...prev, otp: '' }));
                                    }}
                                    placeholder="Enter 6-digit OTP"
                                    maxLength={6}
                                    required
                                />
                                <button
                                    type="button"
                                    className="btn btn-secondary"
                                    onClick={handleRequestOtp}
                                    disabled={otpLoading || secondsLeft > 0}
                                    style={{ minWidth: '170px' }}
                                >
                                    {otpLoading ? 'Sending...' : (secondsLeft > 0 ? `Resend in ${formatCountdown(secondsLeft)}` : (otpSent ? 'Resend OTP' : 'Send OTP'))}
                                </button>
                            </div>
                            {errors.otp && <p className="field-error">{errors.otp}</p>}
                            <p style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.5rem' }}>
                                OTP is sent to {user.email}. You can resend only after 2 minutes.
                            </p>
                            <p style={{ fontSize: '0.75rem', color: '#b45309', marginTop: '0.25rem' }}>
                                If you cannot complete OTP verification, contact admin.
                            </p>
                        </div>

                        <button
                            type="submit"
                            className="btn btn-primary"
                            disabled={loading}
                            style={{
                                height: '3.2rem',
                                fontSize: '1rem',
                                fontWeight: 700,
                                boxShadow: '0 4px 14px 0 rgba(26, 35, 126, 0.39)'
                            }}
                        >
                            {loading ? 'Verifying OTP...' : 'Confirm OTP and Update Password'}
                        </button>
                    </form>
                )}
            </div>

            <p style={{ textAlign: 'center', marginTop: '2rem', fontSize: '0.875rem', color: '#94a3b8' }}>
                Having trouble? Contact your system administrator for assistance.
            </p>
        </div>
    );
};

export default ChangePassword;
