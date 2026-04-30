const express = require('express');
const { body, param } = require('express-validator');
const router = express.Router();
const purchaseController = require('../controllers/purchaseController');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');

const poStatuses = ['Draft', 'Pending', 'Approved', 'Sent', 'Rejected', 'Received', 'Cancelled'];

router.use(authenticateToken);

router.get('/', authorizeRole(['Admin', 'Store Manager']), purchaseController.getPurchaseOrders);
router.get('/audit-logs/all', authorizeRole(['Admin', 'Store Manager']), purchaseController.getAllAuditLogs);
router.get('/:id/audit-logs', authorizeRole(['Admin', 'Store Manager']), param('id').isUUID().withMessage('Invalid purchase order id'), validateRequest, purchaseController.getAuditLogs);
router.get('/:id', authorizeRole(['Admin', 'Store Manager']), param('id').isUUID().withMessage('Invalid purchase order id'), validateRequest, purchaseController.getPurchaseOrder);
router.post('/',
	authorizeRole(['Admin', 'Store Manager']),
	body('supplier_name').trim().notEmpty().withMessage('Supplier name is required'),
	body('supplier_email').trim().isEmail().withMessage('Supplier email must be valid'),
	body('budget_id').optional({ nullable: true, checkFalsy: true }).isUUID().withMessage('Invalid budget id'),
	body('purchase_date').optional({ nullable: true, checkFalsy: true }).isISO8601().withMessage('Purchase date must be a valid date'),
	body('items').isArray({ min: 1 }).withMessage('At least one item is required'),
	body('items.*.budget_item_id').optional({ nullable: true, checkFalsy: true }).isUUID().withMessage('Invalid item reference id'),
	body('items.*.item_name').trim().notEmpty().withMessage('Item name is required'),
	body('items.*.quantity').isInt({ min: 1 }).withMessage('Item quantity must be at least 1'),
	body('items.*.unit_price').isFloat({ min: 0 }).withMessage('Item unit price must be non-negative'),
	body('items.*.validity_date').optional({ nullable: true, checkFalsy: true }).isISO8601().withMessage('Item validity date must be a valid date'),
	validateRequest,
	purchaseController.createPurchaseOrder
);
router.patch('/:id',
	authorizeRole(['Admin', 'Store Manager']),
	param('id').isUUID().withMessage('Invalid purchase order id'),
	body('purchase_date').optional({ nullable: true, checkFalsy: true }).isISO8601().withMessage('Purchase date must be a valid date'),
	body('status').optional().isIn(poStatuses).withMessage('Invalid purchase order status'),
	body('supplier_email').optional({ nullable: false }).trim().isEmail().withMessage('Supplier email must be valid'),
	validateRequest,
	purchaseController.updatePurchaseOrder
);
router.post('/:id/send-email', authorizeRole(['Admin', 'Store Manager']), param('id').isUUID().withMessage('Invalid purchase order id'), validateRequest, purchaseController.sendPurchaseOrderEmail);
router.post('/:id/receive', authorizeRole(['Admin', 'Store Manager']), param('id').isUUID().withMessage('Invalid purchase order id'), validateRequest, purchaseController.markPurchaseOrderReceived);
router.delete('/:id', authorizeRole(['Admin', 'Store Manager']), param('id').isUUID().withMessage('Invalid purchase order id'), validateRequest, purchaseController.deletePurchaseOrder);

module.exports = router;
