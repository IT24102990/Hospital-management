const express = require('express');
const { body, param, query } = require('express-validator');
const quotationController = require('../controllers/quotationController');
const { authenticateToken, authorizeRole, checkPermission } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');

const router = express.Router();
const allowedRoles = ['Admin', 'Store Manager'];

router.use(authenticateToken, authorizeRole(allowedRoles));

router.get('/',
    checkPermission('can_read'),
    query('supplierId').optional({ checkFalsy: true }).isUUID().withMessage('Invalid supplier id filter'),
    validateRequest,
    quotationController.getQuotations
);

router.get('/audit-logs', authorizeRole(['Admin']), checkPermission('can_read'), quotationController.getAuditLogs);

router.post('/',
    checkPermission('can_create'),
    body('supplierId').isUUID().withMessage('Supplier is required'),
    body('itemId').optional({ checkFalsy: true }).isUUID().withMessage('Invalid item id'),
    body('manualItemName').optional({ checkFalsy: true }).trim().isLength({ min: 1 }).withMessage('Manual item name cannot be empty'),
    body('manualItemCategory').optional({ checkFalsy: true }).trim().isLength({ min: 1 }).withMessage('Manual item category cannot be empty'),
    body('unitPrice').isFloat({ min: 0 }).withMessage('Unit price must be a non-negative number'),
    body('validUntil').isISO8601().withMessage('Valid until date is required'),
    body().custom((value) => {
        if (!value.itemId && !value.manualItemName) {
            throw new Error('Select an item or enter a new item name');
        }
        if (!value.itemId && value.manualItemName && !value.manualItemCategory) {
            throw new Error('Select or enter category for the new item');
        }
        return true;
    }),
    validateRequest,
    quotationController.createQuotation
);

router.patch('/:id',
    checkPermission('can_update'),
    param('id').isUUID().withMessage('Invalid quotation id'),
    body('supplierId').optional().isUUID().withMessage('Invalid supplier id'),
    body('itemId').optional({ checkFalsy: true }).isUUID().withMessage('Invalid item id'),
    body('manualItemName').optional({ checkFalsy: true }).trim().isLength({ min: 1 }).withMessage('Manual item name cannot be empty'),
    body('manualItemCategory').optional({ checkFalsy: true }).trim().isLength({ min: 1 }).withMessage('Manual item category cannot be empty'),
    body('unitPrice').optional().isFloat({ min: 0 }).withMessage('Unit price must be a non-negative number'),
    body('validUntil').optional().isISO8601().withMessage('Valid until date must be valid'),
    body().custom((value) => {
        if (!value.itemId && value.manualItemName && !value.manualItemCategory) {
            throw new Error('Select or enter category for the new item');
        }
        return true;
    }),
    validateRequest,
    quotationController.updateQuotation
);

router.delete('/:id',
    checkPermission('can_delete'),
    param('id').isUUID().withMessage('Invalid quotation id'),
    validateRequest,
    quotationController.deleteQuotation
);

module.exports = router;
