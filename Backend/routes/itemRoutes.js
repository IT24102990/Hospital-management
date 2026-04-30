const express = require('express');
const { body, param, query } = require('express-validator');
const itemController = require('../controllers/itemController');
const { authenticateToken, authorizeRole, checkPermission } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');

const router = express.Router();
const allowedRoles = ['Admin', 'Store Manager'];

router.get('/barcode/:barcodeValue/view', itemController.viewReceivedBarcodePublic);
router.get('/barcode/:barcodeValue/json', itemController.getBarcodePublicJson);

router.use(authenticateToken, authorizeRole(allowedRoles));

router.get('/', checkPermission('can_read'), itemController.getItems);
router.get('/received-purchases', checkPermission('can_read'), itemController.getReceivedPurchaseItems);
router.patch('/received-purchases/:id/expiry-date',
    checkPermission('can_manage_item_expiry'),
    param('id').isUUID().withMessage('Invalid received purchase id'),
    body('expiryDate').optional({ nullable: true, checkFalsy: true }).isISO8601().withMessage('expiryDate must be a valid date'),
    validateRequest,
    itemController.updateReceivedPurchaseExpiryDate
);

router.get('/audit-logs', authorizeRole(['Admin']), checkPermission('can_read'), itemController.getAuditLogs);

router.get('/monthly-usage',
    checkPermission('can_read'),
    query('startMonth').matches(/^\d{4}-(0[1-9]|1[0-2])$/).withMessage('startMonth must be in YYYY-MM format'),
    query('endMonth').matches(/^\d{4}-(0[1-9]|1[0-2])$/).withMessage('endMonth must be in YYYY-MM format'),
    validateRequest,
    itemController.getMonthlyUsage
);

router.get('/monthly-usage/entries',
    checkPermission('can_read'),
    query('startMonth').matches(/^\d{4}-(0[1-9]|1[0-2])$/).withMessage('startMonth must be in YYYY-MM format'),
    query('endMonth').matches(/^\d{4}-(0[1-9]|1[0-2])$/).withMessage('endMonth must be in YYYY-MM format'),
    validateRequest,
    itemController.getMonthlyUsageEntries
);

router.post('/monthly-usage',
    checkPermission('can_create'),
    body('itemId').isUUID().withMessage('itemId must be a valid UUID'),
    body('quantityUsed').isInt({ min: 1 }).withMessage('quantityUsed must be at least 1'),
    body('usageMonth').matches(/^\d{4}-(0[1-9]|1[0-2])$/).withMessage('usageMonth must be in YYYY-MM format'),
    body('department').optional().trim().notEmpty().withMessage('department cannot be empty'),
    validateRequest,
    itemController.createMonthlyUsageEntry
);

router.delete('/monthly-usage/:id',
    checkPermission('can_delete'),
    param('id').isUUID().withMessage('Invalid monthly usage id'),
    validateRequest,
    itemController.deleteMonthlyUsageEntry
);

router.post('/',
    checkPermission('can_create'),
    body('itemName').trim().notEmpty().withMessage('Item name is required'),
    body('category').trim().notEmpty().withMessage('Category is required'),
    body('quantity').optional().isInt({ min: 0 }).withMessage('Quantity must be 0 or greater'),
    validateRequest,
    itemController.createItem
);

router.patch('/:id',
    checkPermission('can_update'),
    param('id').isUUID().withMessage('Invalid item id'),
    body('itemName').optional().trim().notEmpty().withMessage('Item name cannot be empty'),
    body('category').optional().trim().notEmpty().withMessage('Category cannot be empty'),
    body('quantity').optional().isInt({ min: 0 }).withMessage('Quantity must be 0 or greater'),
    validateRequest,
    itemController.updateItem
);

router.delete('/:id',
    checkPermission('can_delete'),
    param('id').isUUID().withMessage('Invalid item id'),
    body('reason').trim().notEmpty().withMessage('Reason is required'),
    validateRequest,
    itemController.deleteItem
);

module.exports = router;
