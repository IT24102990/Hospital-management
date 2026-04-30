import api from './api';

export const supplierTrackingAPI = {
    getAll: () => api.get('/supplier-tracking'),
    createPurchaseTracking: (data) => api.post('/supplier-tracking/purchase-created', data),
    updateReceivedTracking: (data) => api.post('/supplier-tracking/received', data)
};

export default supplierTrackingAPI;
