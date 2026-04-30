const supplierTrackingRepository = require('../repositories/supplierTrackingRepository');

const formatDuration = (purchaseDatetime, receivedDatetime) => {
    if (!purchaseDatetime || !receivedDatetime) return null;

    const start = new Date(purchaseDatetime).getTime();
    const end = new Date(receivedDatetime).getTime();

    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;

    const totalMinutes = Math.floor((end - start) / (1000 * 60));
    const days = Math.floor(totalMinutes / (60 * 24));
    const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
    const minutes = totalMinutes % 60;

    return `${days}d ${hours}h ${minutes}m`;
};

const normalizeTrackingRow = (row) => ({
    id: row.id,
    supplier_id: row.supplier_id,
    purchase_id: row.purchase_id,
    supplier_name: row.supplier_name || row.suppliers?.name || null,
    company_name: row.company_name || row.suppliers?.company || null,
    email: row.email || row.suppliers?.email || null,
    po_number: row.purchase_orders?.po_number || null,
    purchase_datetime: row.purchase_datetime,
    received_datetime: row.received_datetime,
    purchase_status: row.purchase_orders?.status || null,
    supplier_response_status: row.supplier_response_status || null,
    supplier_response_datetime: row.supplier_response_datetime || null,
    supplier_reject_reason: row.supplier_reject_reason || null,
    delivery_duration: formatDuration(row.purchase_datetime, row.received_datetime),
    created_at: row.created_at,
    updated_at: row.updated_at
});

const groupTrackingBySupplier = (rows) => {
    const groups = new Map();

    rows.forEach((row) => {
        const normalized = normalizeTrackingRow(row);
        const key = `${normalized.supplier_name || '-'}|${normalized.company_name || '-'}|${normalized.email || '-'}`;

        if (!groups.has(key)) {
            groups.set(key, {
                supplier_name: normalized.supplier_name,
                company_name: normalized.company_name,
                email: normalized.email,
                records: []
            });
        }

        groups.get(key).records.push(normalized);
    });

    return Array.from(groups.values());
};

const createPurchaseTracking = async (payload) => {
    const row = await supplierTrackingRepository.createTrackingRecord(payload);
    return normalizeTrackingRow(row);
};

const updateReceivedTracking = async (payload) => {
    const row = await supplierTrackingRepository.updateReceivedRecord(payload);
    return normalizeTrackingRow(row);
};

const getSupplierTracking = async () => {
    const rows = await supplierTrackingRepository.getTrackingRecords();
    return {
        grouped: groupTrackingBySupplier(rows),
        records: rows.map(normalizeTrackingRow)
    };
};

module.exports = {
    createPurchaseTracking,
    updateReceivedTracking,
    getSupplierTracking
};
