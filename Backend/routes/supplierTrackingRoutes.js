const express = require('express');
const { body } = require('express-validator');
const supplierTrackingController = require('../controllers/supplierTrackingController');
const { authenticateToken, authorizeRole, checkPermission } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');

const router = express.Router();

router.use(authenticateToken, authorizeRole(['Admin', 'Store Manager']));

router.post('/purchase-created',
    checkPermission('can_create'),
    body('supplier_id').isUUID().withMessage('Valid supplier_id is required'),
    body('purchase_id').isUUID().withMessage('Valid purchase_id is required'),
    body('purchase_datetime').optional({ nullable: true, checkFalsy: true }).isISO8601().withMessage('purchase_datetime must be a valid datetime'),
    validateRequest,
    supplierTrackingController.createTrackingOnPurchaseCreated
);

router.post('/received',
    checkPermission('can_update'),
    body('purchase_id').isUUID().withMessage('Valid purchase_id is required'),
    body('received_datetime').optional({ nullable: true, checkFalsy: true }).isISO8601().withMessage('received_datetime must be a valid datetime'),
    validateRequest,
    supplierTrackingController.updateTrackingReceived
);

router.get('/',
    checkPermission('can_read'),
    supplierTrackingController.getSupplierTracking
);

module.exports = router;
