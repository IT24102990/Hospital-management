const supplierTrackingService = require('../services/supplierTrackingService');

exports.createTrackingOnPurchaseCreated = async (req, res) => {
    const { supplier_id, purchase_id, purchase_datetime } = req.body;

    try {
        const data = await supplierTrackingService.createPurchaseTracking({
            supplier_id,
            purchase_id,
            purchase_datetime
        });

        return res.status(201).json({ data, message: 'Supplier tracking purchase event captured' });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to create supplier tracking record' });
    }
};

exports.updateTrackingReceived = async (req, res) => {
    const { purchase_id, received_datetime } = req.body;

    try {
        const data = await supplierTrackingService.updateReceivedTracking({
            purchase_id,
            received_datetime
        });

        return res.json({ data, message: 'Supplier tracking receive event captured' });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to update supplier tracking record' });
    }
};

exports.getSupplierTracking = async (_req, res) => {
    try {
        const data = await supplierTrackingService.getSupplierTracking();
        return res.json({ data });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to fetch supplier tracking data' });
    }
};
