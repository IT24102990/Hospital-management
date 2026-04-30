const express = require('express');
const { body, param, query } = require('express-validator');
const supplierController = require('../controllers/supplierController');
const { authenticateToken, authorizeRole, checkPermission } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');

const router = express.Router();
const allowedRoles = ['Admin', 'Store Manager'];
const supplierStatuses = ['Active', 'Deactivated'];

router.use(authenticateToken, authorizeRole(allowedRoles));

router.get('/',
    checkPermission('can_read'),
    query('status').optional().isIn(supplierStatuses).withMessage('Invalid supplier status'),
    query('search').optional({ checkFalsy: true }).trim().isLength({ min: 1 }).withMessage('Search text cannot be empty'),
    validateRequest,
    supplierController.getSuppliers
);

router.get('/audit-logs',
    authorizeRole(['Admin']),
    checkPermission('can_read'),
    supplierController.getAuditLogs
);

router.post('/',
    checkPermission('can_create'),
    body('name')
        .trim()
        .notEmpty().withMessage('Supplier name is required')
        .matches(/^[^0-9]*$/).withMessage('supplierNameCannotContainNumbers'),
    body('company').trim().notEmpty().withMessage('Company is required'),
    body('email').trim().isEmail().withMessage('Valid email is required'),
    body('phoneNumber')
        .trim()
        .matches(/^\d{10}$/)
        .withMessage('invalidPhoneNumber'),
    body('status').optional().isIn(supplierStatuses).withMessage('Invalid supplier status'),
    validateRequest,
    supplierController.createSupplier
);

router.patch('/:id',
    checkPermission('can_update'),
    param('id').isUUID().withMessage('Invalid supplier id'),
    body('name').optional().trim().notEmpty().withMessage('Supplier name cannot be empty').matches(/^[^0-9]*$/).withMessage('supplierNameCannotContainNumbers'),
    body('company').optional().trim().notEmpty().withMessage('Company cannot be empty'),
    body('email').optional().trim().isEmail().withMessage('Valid email is required'),
    body('phoneNumber')
        .optional()
        .trim()
        .matches(/^\d{10}$/)
        .withMessage('invalidPhoneNumber'),
    body('status').optional().isIn(supplierStatuses).withMessage('Invalid supplier status'),
    validateRequest,
    supplierController.updateSupplier
);

router.patch('/:id/status',
    checkPermission('can_update'),
    param('id').isUUID().withMessage('Invalid supplier id'),
    body('status').isIn(supplierStatuses).withMessage('Invalid supplier status'),
    validateRequest,
    supplierController.updateSupplierStatus
);

router.delete('/:id',
    checkPermission('can_delete'),
    param('id').isUUID().withMessage('Invalid supplier id'),
    validateRequest,
    supplierController.deleteSupplier
);

module.exports = router;
