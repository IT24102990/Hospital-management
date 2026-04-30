import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { userAPI } from '../api';
import { User, Shield, Briefcase, Mail, Calendar, Key, UserCheck, Save, PencilLine, X } from 'lucide-react';
import toast from 'react-hot-toast';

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

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());

const Profile = () => {
    const { user, updateCurrentUser } = useAuth();
    const navigate = useNavigate();
    const isAdmin = user?.role === 'Admin';
    const currentUserProfileImage = user?.profileImage || user?.profile_image_url || '';
    const [isEditing, setIsEditing] = useState(false);
    const [saving, setSaving] = useState(false);
    const [processingImage, setProcessingImage] = useState(false);
    const [errors, setErrors] = useState({});
    const [formData, setFormData] = useState({
        name: user?.name || '',
        email: user?.email || '',
        profileImage: currentUserProfileImage
    });
    const profileImage = isEditing ? formData.profileImage : currentUserProfileImage;

    useEffect(() => {
        setFormData({
            name: user?.name || '',
            email: user?.email || '',
            profileImage: user?.profileImage || user?.profile_image_url || ''
        });
    }, [user]);

    const handleImageChange = async (event) => {
        const file = event.target.files?.[0];
        if (!file) return;

        if (!file.type.startsWith('image/')) {
            setErrors((prev) => ({ ...prev, profileImage: 'Please select an image file' }));
            return;
        }

        if (file.size > 5 * 1024 * 1024) {
            setErrors((prev) => ({ ...prev, profileImage: 'Image size must be 5MB or less' }));
            return;
        }

        setProcessingImage(true);
        try {
            const rawDataUrl = await readFileAsDataUrl(file);
            const resizedDataUrl = await resizeDataUrlImage(rawDataUrl);
            setFormData((prev) => ({ ...prev, profileImage: resizedDataUrl }));
            setErrors((prev) => ({ ...prev, profileImage: '' }));
            toast.success('Profile image updated');
        } catch (error) {
            setErrors((prev) => ({ ...prev, profileImage: error.message || 'Failed to process image' }));
        } finally {
            setProcessingImage(false);
            event.target.value = '';
        }
    };

    const handleCancel = () => {
        setIsEditing(false);
        setErrors({});
        setFormData({
            name: user?.name || '',
            email: user?.email || '',
            profileImage: user?.profileImage || user?.profile_image_url || ''
        });
    };

    const handleSave = async () => {
        const nextErrors = {};
        if (!String(formData.name || '').trim()) nextErrors.name = 'Full name is required';
        if (!String(formData.email || '').trim()) nextErrors.email = 'Email is required';
        if (String(formData.email || '').trim() && !isValidEmail(formData.email)) nextErrors.email = 'Enter a valid email address';

        setErrors(nextErrors);
        if (Object.keys(nextErrors).length > 0) return;

        setSaving(true);
        try {
            const payload = {
                name: String(formData.name || '').trim(),
                email: String(formData.email || '').trim(),
                profileImage: formData.profileImage || ''
            };

            const { data } = await userAPI.updateAdminProfile(payload);
            updateCurrentUser(data.user);
            setIsEditing(false);
            toast.success('Admin profile updated successfully');
        } catch (error) {
            const apiErrors = error?.response?.data?.errors || [];
            const nextFieldErrors = {};
            apiErrors.forEach((entry) => {
                if (entry?.path) nextFieldErrors[entry.path] = entry.msg;
            });
            if (Object.keys(nextFieldErrors).length > 0) {
                setErrors((prev) => ({ ...prev, ...nextFieldErrors }));
            }
            toast.error(error?.response?.data?.error || 'Failed to update profile');
        } finally {
            setSaving(false);
        }
    };

    const infoItems = [
        { label: 'Username', value: user.username, icon: <UserIcon size={20} /> },
        { label: 'Full Name', value: user.name, icon: <UserCheck size={20} />, key: 'name' },
        { label: 'Email Address', value: user.email, icon: <Mail size={20} />, key: 'email' },
        { label: 'Department', value: user.department || 'General Administration', icon: <Briefcase size={20} /> },
        { label: 'System Role', value: user.role, icon: <Shield size={20} />, isBadge: true },
        { label: 'Account Status', value: user.status, icon: <Calendar size={20} />, isBadge: true },
    ];

    const getBadgeClass = (value) => {
        if (value === 'Active' || value === 'Admin') return 'badge-success';
        if (value === 'Store Manager') return 'badge-primary';
        return 'badge-ghost';
    };

    return (
        <div style={{ maxWidth: '900px', margin: '0 auto' }}>
            {/* Header Section */}
            <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                marginBottom: '3rem',
                borderBottom: '1px solid var(--border)',
                paddingBottom: '2rem'
            }}>
                <div>
                    <h1 style={{ fontSize: '2.25rem', fontWeight: 800, color: 'var(--text)', marginBottom: '0.5rem' }}>Account Profile</h1>
                    <p style={{ color: 'var(--text-muted)', fontSize: '1.1rem' }}>Personal identification and system credentials</p>
                </div>
                <button
                    onClick={() => navigate('/change-password')}
                    className="btn btn-primary"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.75rem',
                        padding: '0.75rem 1.5rem',
                        borderRadius: '0.75rem',
                        fontWeight: 600,
                        backgroundColor: '#1e293b',
                        border: 'none'
                    }}
                >
                    <Key size={18} />
                    Change Password
                </button>
            </div>

            {isAdmin && (
                <div
                    className="card"
                    style={{
                        marginBottom: '1.5rem',
                        padding: '1rem 1.25rem',
                        border: '1px solid color-mix(in srgb, var(--accent) 30%, var(--border))',
                        backgroundColor: 'color-mix(in srgb, var(--accent) 12%, var(--surface))'
                    }}
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                        <p style={{ margin: 0, color: 'var(--text)', fontSize: '0.9rem' }}>
                            Admin-only profile editing is enabled. Only Admin users can change admin information.
                        </p>
                        {!isEditing ? (
                            <button
                                type="button"
                                className="btn btn-ghost"
                                onClick={() => setIsEditing(true)}
                                style={{ border: '1px solid #93c5fd', color: '#1d4ed8' }}
                            >
                                <PencilLine size={16} />
                                Edit Profile
                            </button>
                        ) : (
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                <button
                                    type="button"
                                    className="btn btn-ghost"
                                    onClick={handleCancel}
                                    disabled={saving}
                                    style={{ border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
                                >
                                    <X size={16} />
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-primary"
                                    onClick={handleSave}
                                    disabled={saving}
                                    style={{ backgroundColor: '#1d4ed8', border: 'none' }}
                                >
                                    <Save size={16} />
                                    {saving ? 'Saving...' : 'Save Changes'}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Main Content Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: '2.5rem' }}>
                {/* Profile Card */}
                <div className="card" style={{
                    textAlign: 'center',
                    padding: '3rem 2rem',
                    height: 'fit-content',
                    background: 'var(--surface)',
                    boxShadow: 'var(--shadow)'
                }}>
                    <div style={{
                        width: '100px',
                        height: '100px',
                        borderRadius: '30px',
                        backgroundColor: profileImage ? 'var(--surface)' : 'var(--accent)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'white',
                        overflow: 'hidden',
                        margin: '0 auto 1.5rem',
                        boxShadow: '0 10px 15px -3px rgba(26, 35, 126, 0.3)'
                    }}>
                        {profileImage ? (
                            <img src={profileImage} alt="Profile" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                            <User size={50} />
                        )}
                    </div>
                    <h2 style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text)', marginBottom: '0.25rem' }}>{user.name}</h2>
                    <p style={{ color: 'var(--accent)', fontWeight: 600, fontSize: '0.875rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                        {user.role}
                    </p>
                    {isAdmin && isEditing && (
                        <div style={{ marginTop: '1rem', textAlign: 'left' }}>
                            <label className="btn btn-ghost" style={{ border: '1px solid var(--border)', width: '100%', justifyContent: 'center', cursor: processingImage ? 'wait' : 'pointer' }}>
                                {processingImage ? 'Processing image...' : 'Upload Profile Image'}
                                <input type="file" accept="image/*" hidden disabled={processingImage || saving} onChange={handleImageChange} />
                            </label>
                            {formData.profileImage && (
                                <button
                                    type="button"
                                    className="btn btn-ghost"
                                    style={{ marginTop: '0.5rem', width: '100%', border: '1px solid var(--border)' }}
                                    onClick={() => setFormData((prev) => ({ ...prev, profileImage: '' }))}
                                    disabled={saving}
                                >
                                    Remove Image
                                </button>
                            )}
                            {errors.profileImage && <p className="field-error" style={{ marginTop: '0.5rem' }}>{errors.profileImage}</p>}
                        </div>
                    )}
                    <div style={{ marginTop: '2rem', paddingTop: '2rem', borderTop: '1px solid #e2e8f0', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
                        Member of {user.department || 'Hospital Management'}
                    </div>
                </div>

                {/* Details Section */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                    <div className="card" style={{ padding: '2rem' }}>
                        <h3 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '2rem', color: '#334155' }}>Personal Information</h3>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2.5rem' }}>
                            {infoItems.map((item, idx) => (
                                <div key={idx} style={{ display: 'flex', gap: '1.25rem' }}>
                                    <div style={{
                                        width: '40px',
                                        height: '40px',
                                        borderRadius: '10px',
                                        backgroundColor: '#f1f5f9',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        color: '#64748b'
                                    }}>
                                        {item.icon}
                                    </div>
                                    <div>
                                        <p style={{ fontSize: '0.75rem', fontWeight: 600, color: '#94a3b8', textTransform: 'uppercase', marginBottom: '0.25rem' }}>
                                            {item.label}
                                        </p>
                                        {item.isBadge ? (
                                            <span className={`badge ${getBadgeClass(item.value)}`} style={{ marginTop: '0.25rem' }}>
                                                {item.value}
                                            </span>
                                        ) : (isAdmin && isEditing && item.key === 'name') ? (
                                            <>
                                                <input
                                                    type="text"
                                                    className={`input ${errors.name ? 'input-error' : ''}`}
                                                    value={formData.name}
                                                    onChange={(e) => {
                                                        setFormData((prev) => ({ ...prev, name: e.target.value }));
                                                        if (errors.name) setErrors((prev) => ({ ...prev, name: '' }));
                                                    }}
                                                    style={{ minWidth: '240px' }}
                                                />
                                                {errors.name && <p className="field-error">{errors.name}</p>}
                                            </>
                                        ) : (isAdmin && isEditing && item.key === 'email') ? (
                                            <>
                                                <input
                                                    type="email"
                                                    className={`input ${errors.email ? 'input-error' : ''}`}
                                                    value={formData.email}
                                                    onChange={(e) => {
                                                        setFormData((prev) => ({ ...prev, email: e.target.value }));
                                                        if (errors.email) setErrors((prev) => ({ ...prev, email: '' }));
                                                    }}
                                                    style={{ minWidth: '240px' }}
                                                />
                                                {errors.email && <p className="field-error">{errors.email}</p>}
                                            </>
                                        ) : (
                                            <p style={{ fontSize: '1rem', fontWeight: 600, color: '#1e293b' }}>{item.value || 'N/A'}</p>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="card" style={{ padding: '1.5rem 2rem', backgroundColor: '#fefce8', border: '1px solid #fef08a' }}>
                        <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                            <div style={{ color: '#854d0e' }}>
                                <Shield size={24} />
                            </div>
                            <p style={{ fontSize: '0.875rem', color: '#713f12', lineHeight: 1.5 }}>
                                <strong>System Note:</strong> Your account permissions are managed by the hospital administration.
                                Contact IT support if you believe your assigned role or accessibility requires adjustment.
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

// Helper for UserIcon within the loop
const UserIcon = ({ size }) => <User size={size} />;

export default Profile;
