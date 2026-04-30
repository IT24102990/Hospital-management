import React, { useEffect, useState } from 'react';
import { userAPI, authAPI } from '../api';
import { useNavigate, useParams } from 'react-router-dom';
import { Save, ArrowLeft, Eye, EyeOff, Upload, X, ShieldAlert, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { isBlank, isValidEmail, isStrongPassword, mapApiErrorsToFields } from '../utils/formValidation';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';

const getInitialFormData = () => ({
    name: '',
    username: '',
    email: '',
    password: '',
    profileImage: '',
    role: '',
    department: '',
    status: 'Active'
});

const DEFAULT_DEPARTMENTS = [
    'OPD',
    'Emergency Unit',
    'Wards (Inpatient)',
    'Surgery',
    'Maternity',
    'Pediatric',
    'Laboratory',
    'Radiology',
    'Pharmacy',
    'ICU',
    'Physiotherapy',
    'Administration'
];

const CUSTOM_DEPARTMENT_VALUE = '__custom_department__';

const readFileAsDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
});

const resizeDataUrlImage = (dataUrl, maxSide = 512) => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            reject(new Error('Failed to process image'));
            return;
        }
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    image.onerror = () => reject(new Error('Invalid image file'));
    image.src = dataUrl;
});

const UserForm = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const { user, permissions, fetchMyPermissions } = useAuth();
    const { t } = usePreferences();
    const isEdit = !!id;
    const isAdmin = user?.role === 'Admin';
    const [loading, setLoading] = useState(false);
    const [errors, setErrors] = useState({});
    const [showPassword, setShowPassword] = useState(false);
    const [processingImage, setProcessingImage] = useState(false);
    const [showImageRules, setShowImageRules] = useState(false);
    const [departmentOptions, setDepartmentOptions] = useState(DEFAULT_DEPARTMENTS);
    const [useCustomDepartment, setUseCustomDepartment] = useState(false);

    const [formData, setFormData] = useState(getInitialFormData());

    const roleNeedsDepartment = ['Department Staff', 'Department Head'].includes(formData.role);

    useEffect(() => {
        fetchDepartmentOptions();
        if (fetchMyPermissions) fetchMyPermissions();
        if (isEdit) {
            fetchUser();
        } else {
            setFormData(getInitialFormData());
            setErrors({});
            setUseCustomDepartment(false);
        }
    }, [id]);

    useEffect(() => {
        if (!roleNeedsDepartment) {
            setUseCustomDepartment(false);
            return;
        }

        const isStandard = DEFAULT_DEPARTMENTS.includes(formData.department);
        if (!isStandard && formData.department) setUseCustomDepartment(true);
    }, [formData.role, formData.department]);

    const fetchDepartmentOptions = async () => {
        try {
            const response = await userAPI.getDepartments();
            const payload = response?.data?.data ?? response?.data ?? [];
            const list = Array.isArray(payload) ? payload : [];
            const combined = [...new Set([...DEFAULT_DEPARTMENTS, ...list])].sort();
            setDepartmentOptions(combined);
        } catch {
            setDepartmentOptions(DEFAULT_DEPARTMENTS);
        }
    };

    const fetchUser = async () => {
        setLoading(true);
        try {
            const res = await userAPI.getOne(id);
            const user = res.data;
            setFormData({
                ...getInitialFormData(),
                ...user,
                password: '' // Don't fill password on edit
            });
            setLoading(false);
        } catch (error) {
            toast.error(t('operationFailed'));
            navigate('/users');
        }
    };

    const handleImageChange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (file.size > 2 * 1024 * 1024) {
            toast.error(t('imageSizeError'));
            return;
        }

        setProcessingImage(true);
        try {
            const dataUrl = await readFileAsDataUrl(file);
            const resized = await resizeDataUrlImage(dataUrl);

            // Validate human face as soon as image is selected.
            const checkRes = await authAPI.checkHuman({ image: resized });
            const isHuman = checkRes?.data?.is_human !== false;

            if (!isHuman) {
                setFormData((prev) => ({ ...prev, profileImage: '' }));
                setErrors((prev) => ({
                    ...prev,
                    profileImage: '',
                    faceNotDetected: true
                }));
                toast.error(t('faceNotDetected'));
                return;
            }

            setFormData((prev) => ({ ...prev, profileImage: resized }));
            setErrors((prev) => ({
                ...prev,
                profileImage: '',
                faceNotDetected: false
            }));
        } catch (error) {
            const apiMessage = error?.response?.data?.error;
            if (apiMessage && apiMessage.includes('Human verification service unavailable')) {
                toast.error(t('operationFailed'));
            } else {
                toast.error(t('imageProcessingError'));
            }
        } finally {
            setProcessingImage(false);
            e.target.value = '';
        }
    };

    const validateForm = () => {
        const newErrors = {};

        if (isBlank(formData.name)) newErrors.name = t('requiredField');
        if (isBlank(formData.username)) newErrors.username = t('requiredField');
        if (isBlank(formData.email)) {
            newErrors.email = t('requiredField');
        } else if (!isValidEmail(formData.email)) {
            newErrors.email = t('invalidEmailAddress');
        }

        if (!isEdit && isBlank(formData.password)) {
            newErrors.password = t('requiredField');
        } else if (formData.password && !isStrongPassword(formData.password)) {
            newErrors.password = t('passwordRequirementsError');
        }

        if (isAdmin && isBlank(formData.role)) {
            newErrors.role = t('requiredField');
        }

        if (roleNeedsDepartment && isBlank(formData.department)) {
            newErrors.department = t('requiredField');
        }

        // Always require image validation for both new user and update
        if (isBlank(formData.profileImage)) {
            newErrors.profileImage = t('requiredField');
        }

        if (errors.faceNotDetected) {
            newErrors.faceNotDetected = true;
        }

        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!validateForm()) return;

        setLoading(true);
        try {
            const payload = { ...formData };
            if (isEdit && !payload.password) delete payload.password;
            if (!isAdmin) {
                delete payload.role;
                delete payload.department;
                delete payload.status;
            }

            if (isEdit) {
                const res = await userAPI.update(id, payload);
                if (res?.data?.credentialsEmailSent === true) {
                    toast.success(res?.data?.message || 'User updated and email sent successfully.');
                } else if (res?.data?.credentialsEmailSent === false) {
                    toast.error(res?.data?.message || 'User updated, but email could not be sent. Please check email settings.');
                } else {
                    toast.success(res?.data?.message || t('approved'));
                }
            } else {
                const res = await userAPI.create(payload);
                if (res?.data?.credentialsEmailSent === true) {
                    toast.success(res?.data?.message || 'User created and email sent successfully.');
                } else if (res?.data?.credentialsEmailSent === false) {
                    toast.error(res?.data?.message || 'User created, but email could not be sent. Please check email settings.');
                } else {
                    toast.success(res?.data?.message || t('approved'));
                }
            }
            navigate('/users');
        } catch (error) {
            const fieldErrors = mapApiErrorsToFields(error);
            const translatedFieldErrors = Object.fromEntries(
                Object.entries(fieldErrors).map(([key, value]) => [key, t(value)])
            );
            // Show face detection error under image field
            if (error?.response?.data?.error && error.response.data.error.includes('Faces not detected correctly')) {
                translatedFieldErrors.faceNotDetected = true;
            }
            if (Object.keys(translatedFieldErrors).length > 0) {
                setErrors(translatedFieldErrors);
            }
            // For new user validation errors, show only inline field errors.
            const hasFieldErrors = Object.keys(translatedFieldErrors).length > 0;
            if (!translatedFieldErrors.faceNotDetected && !(hasFieldErrors && !isEdit)) {
                toast.error(error?.response?.data?.error || t('operationFailed'));
            }
        } finally {
            setLoading(false);
        }
    };

    if (loading && isEdit) {
        return <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('loading')}...</div>;
    }

    return (
        <div style={{ maxWidth: '800px', margin: '0 auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '2rem' }}>
                <button onClick={() => navigate('/users')} className="btn btn-ghost" style={{ padding: '0.4rem' }}>
                    <ArrowLeft size={24} />
                </button>
                <div>
                    <h1 style={{ fontSize: '1.875rem', fontWeight: 700 }}>{isEdit ? t('editUser') : t('addNewUser')}</h1>
                    <p style={{ color: 'var(--text-muted)' }}>{t('backToUserList')}</p>
                </div>
            </div>

            <form onSubmit={handleSubmit} className="card" style={{ padding: '2.5rem' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: '2.5rem' }}>
                    <label style={{ position: 'relative', width: '120px', height: '120px', borderRadius: '50%', border: errors.profileImage ? '4px solid var(--danger)' : '4px solid var(--border)', overflow: 'hidden', backgroundColor: 'var(--input-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                        {formData.profileImage ? (
                            <img src={formData.profileImage} alt="Profile" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                            <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: errors.profileImage ? 'var(--danger)' : 'var(--text-muted)' }}>
                                <Upload size={40} />
                            </div>
                        )}
                        {processingImage && (
                            <div style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white' }}>
                                <div className="animate-spin" style={{ width: '20px', height: '20px', border: '2px solid white', borderTopColor: 'transparent', borderRadius: '50%' }} />
                            </div>
                        )}
                        <input type="file" hidden accept="image/*" onChange={handleImageChange} />
                    </label>
                    <label style={{ marginTop: '1rem', cursor: 'pointer', color: 'var(--accent)', fontWeight: 600, fontSize: '0.875rem' }}>
                        {t('selectImage')} {!isEdit && <span style={{ color: 'var(--danger)' }}>*</span>}
                    </label>
                    {errors.profileImage && <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.5rem' }}>{errors.profileImage}</p>}
                    {errors.faceNotDetected && (
                        <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.5rem' }}>{t('faceNotDetected')}</p>
                    )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '1.5rem' }}>
                    <div className="form-group">
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('name')}</label>
                        <input
                            type="text"
                            autoComplete="off"
                            className={`input ${errors.name ? 'input-error' : ''}`}
                            value={formData.name}
                            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                            placeholder={t('name')}
                        />
                        {errors.name && <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.25rem' }}>{errors.name}</p>}
                    </div>

                    <div className="form-group">
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('username')}</label>
                        <input
                            type="text"
                            autoComplete="off"
                            className={`input ${errors.username ? 'input-error' : ''}`}
                            value={formData.username}
                            onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                            placeholder={t('username')}
                        />
                        {errors.username && <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.25rem' }}>{errors.username}</p>}
                    </div>

                    <div className="form-group">
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('email')}</label>
                        <input
                            type="email"
                            autoComplete="off"
                            className={`input ${errors.email ? 'input-error' : ''}`}
                            value={formData.email}
                            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                            placeholder={t('email')}
                        />
                        {errors.email && <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.25rem' }}>{errors.email}</p>}
                    </div>

                    <div className="form-group">
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>
                            {t('password')} {isEdit && <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: '0.8rem' }}>(Leave blank to keep current)</span>}
                        </label>
                        <div style={{ position: 'relative' }}>
                            <input
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                className={`input ${errors.password ? 'input-error' : ''}`}
                                value={formData.password}
                                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                                placeholder="••••••••"
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                style={{ position: 'absolute', right: '0.75rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
                            >
                                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                            </button>
                        </div>
                        {errors.password && <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.25rem' }}>{errors.password}</p>}
                        
                        <div style={{ marginTop: '0.75rem', padding: '0.75rem', backgroundColor: 'var(--input-bg)', borderRadius: '0.5rem', border: '1px solid var(--border)' }}>
                             <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem', color: 'var(--text-muted)' }}>
                                <ShieldAlert size={14} />
                                <span style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase' }}>{t('passwordRules')}</span>
                             </div>
                             <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.5rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.7rem', color: formData.password.length >= 8 ? '#10b981' : 'var(--text-muted)' }}>
                                    <CheckCircle2 size={12} /> {t('atLeast8Chars')}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.7rem', color: /[A-Z]/.test(formData.password) ? '#10b981' : 'var(--text-muted)' }}>
                                    <CheckCircle2 size={12} /> {t('atLeastOneLetter')}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.7rem', color: /\d/.test(formData.password) ? '#10b981' : 'var(--text-muted)' }}>
                                    <CheckCircle2 size={12} /> {t('atLeastOneDigit')}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.7rem', color: /[!@#$%^&*(),.?":{}|<>]/.test(formData.password) ? '#10b981' : 'var(--text-muted)' }}>
                                    <CheckCircle2 size={12} /> {t('atLeastOneSpecial')}
                                </div>
                             </div>
                        </div>
                    </div>

                    {isAdmin && (
                        <>
                            <div className="form-group">
                                <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('role')}</label>
                                <select
                                    className={`input ${errors.role ? 'input-error' : ''}`}
                                    value={formData.role}
                                    onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                                >
                                    <option value="">{t('selectRoleOption')}</option>
                                    <option value="Admin">{t('admin')}</option>
                                    <option value="Store Manager">{t('storeManager')}</option>
                                    <option value="Department Staff">{t('departmentStaff')}</option>
                                    <option value="Department Head">{t('departmentHead')}</option>
                                </select>
                                {errors.role && <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.25rem' }}>{errors.role}</p>}
                            </div>

                            <div className="form-group">
                                <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('status')}</label>
                                <select
                                    className="input"
                                    value={formData.status}
                                    onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                                >
                                    <option value="Active">Active</option>
                                    <option value="Inactive">Inactive</option>
                                </select>
                            </div>
                        </>
                    )}

                    {roleNeedsDepartment && (
                        <div className="form-group" style={{ gridColumn: 'span 2' }}>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>{t('department')}</label>
                            {useCustomDepartment ? (
                                <div style={{ display: 'flex', gap: '0.5rem' }}>
                                    <input
                                        type="text"
                                        className={`input ${errors.department ? 'input-error' : ''}`}
                                        value={formData.department}
                                        onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                                        placeholder="Enter department name"
                                        autoFocus
                                    />
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setUseCustomDepartment(false);
                                            setFormData({ ...formData, department: '' });
                                        }}
                                        className="btn btn-ghost"
                                        style={{ padding: '0.4rem' }}
                                    >
                                        <X size={20} />
                                    </button>
                                </div>
                            ) : (
                                <select
                                    className={`input ${errors.department ? 'input-error' : ''}`}
                                    value={formData.department}
                                    onChange={(e) => {
                                        if (e.target.value === CUSTOM_DEPARTMENT_VALUE) {
                                            setUseCustomDepartment(true);
                                            setFormData({ ...formData, department: '' });
                                        } else {
                                            setFormData({ ...formData, department: e.target.value });
                                        }
                                    }}
                                >
                                    <option value="">{t('selectDepartmentOption')}</option>
                                    {departmentOptions.map(dept => (
                                        <option key={dept} value={dept}>{dept}</option>
                                    ))}
                                    <option value={CUSTOM_DEPARTMENT_VALUE}>+ {t('addNewDepartment')}</option>
                                </select>
                            )}
                            {errors.department && <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.25rem' }}>{errors.department}</p>}
                        </div>
                    )}
                </div>

                <div style={{ marginTop: '2.5rem', display: 'flex', justifyContent: 'flex-end', gap: '1rem', borderTop: '1px solid var(--border)', paddingTop: '1.5rem' }}>
                    <button type="button" onClick={() => navigate('/users')} className="btn btn-ghost" disabled={loading}>
                        {t('cancel')}
                    </button>
                    <button type="submit" className="btn btn-primary" disabled={loading || processingImage}>
                        {loading ? t('loading') + '...' : <><Save size={18} /> {t('saveUser')}</>}
                    </button>
                </div>
            </form>
        </div>
    );
};

export default UserForm;
