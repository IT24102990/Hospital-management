const express = require('express');
const { body, param } = require('express-validator');
const budgetController = require('../controllers/budgetController');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');

const router = express.Router();

router.use(authenticateToken, authorizeRole(budgetController.allowedBudgetRoles));

router.post('/generate', budgetController.generateBudget);

router.post('/discard', budgetController.discardPrediction);

router.post('/approve',
    authorizeRole(['Admin']),
    budgetController.approveBudgetAndPassToPurchase
);

router.get('/reminder-settings', budgetController.getReminderSettings);

router.put('/reminder-settings',
    body('reminderDate').optional().isISO8601().withMessage('reminderDate must be a valid date'),
    body('reminderDay').optional().isInt({ min: 1, max: 31 }).withMessage('reminderDay must be between 1 and 31'),
    validateRequest,
    budgetController.updateReminderSettings
);

router.post('/reminder/send-manual', budgetController.sendReminderManual);

router.get('/', budgetController.getBudget);

router.get('/approved', budgetController.getApprovedBudgetHistory);
router.get('/audit-logs', budgetController.getAuditLogs);

router.post('/',
    body('itemId').isUUID().withMessage('itemId is required'),
    body('predictedQuantity').optional().isInt({ min: 0 }).withMessage('predictedQuantity must be 0 or greater'),
    body('currentStock').optional().isInt({ min: 0 }).withMessage('currentStock must be 0 or greater'),
    body('requiredQuantity').optional().isInt({ min: 0 }).withMessage('requiredQuantity must be 0 or greater'),
    body('unitPrice').optional().isFloat({ min: 0 }).withMessage('unitPrice must be non-negative'),
    body('supplierId').optional({ nullable: true, checkFalsy: true }).isUUID().withMessage('supplierId must be a valid UUID'),
    body('modifiedReason').optional({ nullable: true }).trim(),
    body('status').optional({ nullable: true }).trim(),
    validateRequest,
    budgetController.createBudgetItem
);

router.put('/:id',
    param('id').isUUID().withMessage('Invalid budget item id'),
    body('predictedQuantity').optional().isInt({ min: 0 }).withMessage('predictedQuantity must be 0 or greater'),
    body('currentStock').optional().isInt({ min: 0 }).withMessage('currentStock must be 0 or greater'),
    body('requiredQuantity').optional().isInt({ min: 0 }).withMessage('requiredQuantity must be 0 or greater'),
    body('unitPrice').optional().isFloat({ min: 0 }).withMessage('unitPrice must be non-negative'),
    body('supplierId').optional({ nullable: true, checkFalsy: true }).isUUID().withMessage('supplierId must be a valid UUID'),
    body('modifiedReason').optional({ nullable: true }).trim(),
    body('status').optional({ nullable: true }).trim(),
    validateRequest,
    budgetController.updateBudgetItem
);

router.delete('/:id',
    param('id').isUUID().withMessage('Invalid budget item id'),
    body('modifiedReason').optional({ nullable: true }).trim(),
    validateRequest,
    budgetController.deleteBudgetItem
);

module.exports = router;
