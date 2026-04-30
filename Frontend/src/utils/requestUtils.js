export const normalizeRole = (role) => String(role || '').trim().toLowerCase().replace(/\s+/g, '_');

export const isDepartmentRole = (role) => ['department_staff', 'department_head'].includes(normalizeRole(role));

export const isStockManagerOrAdmin = (role) => ['store_manager', 'admin'].includes(normalizeRole(role));

export const isAdmin = (role) => normalizeRole(role) === 'admin';

export const canViewAllRequests = (role) => isStockManagerOrAdmin(role);

export const canEditRequest = (role, request) => {
    if (!request) return false;
    if (request.status === 'approved') return false;
    if (request.is_resubmitted_source) return false;

    if (isDepartmentRole(role)) {
        return ['pending', 'rejected'].includes(request.status);
    }

    if (isStockManagerOrAdmin(role)) {
        return ['pending', 'consider'].includes(request.status);
    }

    return false;
};

export const canDeleteRequest = (role, request) => {
    if (!request) return false;
    if (request.status === 'approved') return false;
    if (request.is_resubmitted_source) return false;

    if (isDepartmentRole(role)) {
        return ['pending', 'rejected'].includes(request.status);
    }

    return isAdmin(role) && ['pending', 'consider'].includes(request.status);
};

export const canApproveOrReject = (role, request) => {
    if (!request) return false;
    return isStockManagerOrAdmin(role) && ['pending', 'consider'].includes(request.status);
};

export const canResubmitRequest = (role, request) => {
    return isDepartmentRole(role) && request?.status === 'rejected' && !request?.is_resubmitted_source;
};

export const canUpdateRequest = (role, request) => canEditRequest(role, request);

export const canDeleteApproved = (request) => request?.status === 'approved';

export const statusBadgeStyle = (status) => {
    if (status === 'consider') return { background: '#dbeafe', color: '#1d4ed8' };
    if (status === 'approved') return { background: '#dcfce7', color: '#166534' };
    if (status === 'rejected') return { background: '#fee2e2', color: '#991b1b' };
    return { background: '#fef3c7', color: '#92400e' };
};
