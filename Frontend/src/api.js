import axios from 'axios';

const api = axios.create({
    baseURL: '/api',
});

// Add token to requests
api.interceptors.request.use((config) => {
    const token = localStorage.getItem('token');
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

export const authAPI = {
    login: (credentials) => api.post('/auth/login', credentials),
    register: (data) => api.post('/auth/register', data),
    checkHuman: (data) => api.post('/auth/check-human', data),
    faceLogin: (data) => api.post('/auth/face-login', data),
    generateQrSession: (username) => api.post('/auth/qr/generate', { username }),
    checkQrSession: (sessionId) => api.get(`/auth/qr/check/${sessionId}`),
    verifyQrSession: (data) => api.post('/auth/qr/verify', data),
    changePassword: (data) => api.post('/users/change-password', data),
    validateNewPassword: (newPassword) => api.post('/users/change-password/validate', { newPassword }),
    requestPasswordOtp: () => api.post('/users/change-password/request-otp'),
};

export const userAPI = {
    getAll: (params) => api.get('/users', { params }),
    getOne: (id) => api.get(`/users/${id}`),
    sendCredentialsEmail: (id, data) => api.post(`/users/${id}/send-credentials-email`, data),
    create: (data) => api.post('/auth/register', data),
    getStats: () => api.get('/users/stats'),
    getProfile: () => api.get('/auth/profile'),
    updateProfile: (data) => api.put('/auth/profile', data),
    updateAdminProfile: (data) => api.patch('/users/admin/profile', data),
    getAuditLogs: () => api.get('/users/audit-logs'),
    getLoginHistory: () => api.get('/users/login-history'),
    delete: (id) => api.delete(`/users/${id}`),
    update: (id, data) => api.patch(`/users/${id}`, data),
    getDepartments: () => api.get('/requests/departments'),
};

export const permissionAPI = {
    getAll: () => api.get('/users/permissions'),
    create: (data) => api.post('/users/permissions', data),
    update: (id, data) => api.patch(`/users/permissions/${id}`, data),
    delete: (id) => api.delete(`/users/permissions/${id}`),
    getMyPermissions: () => api.get('/users/permissions/me'),
};

export const purchaseAPI = {
    getAll: () => api.get('/purchase-orders'),
    getOne: (id) => api.get(`/purchase-orders/${id}`),
    getAllAuditLogs: () => api.get('/purchase-orders/audit-logs/all'),
    getAuditLogs: (id) => api.get(`/purchase-orders/${id}/audit-logs`),
    create: (data) => api.post('/purchase-orders', data),
    update: (id, data) => api.patch(`/purchase-orders/${id}`, data),
    sendEmail: (id) => api.post(`/purchase-orders/${id}/send-email`),
    markReceived: (id) => api.post(`/purchase-orders/${id}/receive`),
    delete: (id) => api.delete(`/purchase-orders/${id}`),
};

export const supplierAPI = {
    getAll: (params) => api.get('/suppliers', { params }),
    getAuditLogs: () => api.get('/suppliers/audit-logs'),
    create: (data) => api.post('/suppliers', data),
    update: (id, data) => api.patch(`/suppliers/${id}`, data),
    updateStatus: (id, status) => api.patch(`/suppliers/${id}/status`, { status }),
    delete: (id) => api.delete(`/suppliers/${id}`),
};

export const itemAPI = {
    getAll: () => api.get('/items'),
    getReceivedPurchases: () => api.get('/items/received-purchases'),
    updateReceivedPurchaseExpiryDate: (id, data) => api.patch(`/items/received-purchases/${id}/expiry-date`, data),
    getAuditLogs: () => api.get('/items/audit-logs'),
    getMonthlyUsage: (params) => api.get('/items/monthly-usage', { params }),
    getMonthlyUsageEntries: (params) => api.get('/items/monthly-usage/entries', { params }),
    createMonthlyUsageEntry: (data) => api.post('/items/monthly-usage', data),
    deleteMonthlyUsageEntry: (id) => api.delete(`/items/monthly-usage/${id}`),
    create: (data) => api.post('/items', data),
    update: (id, data) => api.patch(`/items/${id}`, data),
    delete: (id, data) => api.delete(`/items/${id}`, { data }),
};

export const quotationAPI = {
    getAll: (params) => api.get('/quotations', { params }),
    getAuditLogs: () => api.get('/quotations/audit-logs'),
    create: (data) => api.post('/quotations', data),
    update: (id, data) => api.patch(`/quotations/${id}`, data),
    delete: (id) => api.delete(`/quotations/${id}`),
};

export const requestAPI = {
    getItems: () => api.get('/requests/items'),
    getDepartments: () => api.get('/requests/departments'),
    create: (data) => api.post('/requests', data),
    getAll: (params) => api.get('/requests', { params }),
    getOne: (id) => api.get(`/requests/${id}`),
    update: (id, data) => api.put(`/requests/${id}`, data),
    delete: (id) => api.delete(`/requests/${id}`),
    approve: (id) => api.post(`/requests/${id}/approve`),
    reject: (id, rejectReason) => api.post(`/requests/${id}/reject`, { rejectReason }),
    resubmit: (id, data) => api.post(`/requests/${id}/resubmit`, data),
    addNote: (id, data) => api.post(`/requests/${id}/note`, data),
};

export const auditRequestAPI = {
    getAll: () => api.get('/audit-requests'),
};

export const budgetAPI = {
    generate: () => api.post('/budget/generate'),
    discard: () => api.post('/budget/discard'),
    approve: () => api.post('/budget/approve'),
    getReminderSettings: () => api.get('/budget/reminder-settings'),
    updateReminderSettings: (data) => api.put('/budget/reminder-settings', data),
    sendManualReminder: () => api.post('/budget/reminder/send-manual'),
    getAll: () => api.get('/budget'),
    getApprovedAll: () => api.get('/budget/approved'),
    getAuditLogs: () => api.get('/budget/audit-logs'),
    create: (data) => api.post('/budget', data),
    update: (id, data) => api.put(`/budget/${id}`, data),
    delete: (id, data) => api.delete(`/budget/${id}`, { data }),
};

export const aiAPI = {
    refreshModel: () => api.post('/ai/refresh-model'),
};

export const approvedRequestAPI = {
    getAll: () => api.get('/approved-requests'),
};

export default api;
