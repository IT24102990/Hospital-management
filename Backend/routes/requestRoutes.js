const express = require('express');
const { body, param, query } = require('express-validator');
const requestController = require('../controllers/requestController');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');

const router = express.Router();

router.use(authenticateToken, authorizeRole(requestController.allowedRequestRoles));

router.get('/items', requestController.getItemsForRequests);

router.get('/departments', requestController.getDepartments);

router.post('/',
    body('departmentId').optional({ checkFalsy: true }).isString().withMessage('Invalid department id'),
    body('itemId').optional({ checkFalsy: true }).isUUID().withMessage('Invalid item id'),
    body('quantity').optional({ checkFalsy: true }).isInt({ min: 1 }).withMessage('Quantity must be at least 1'),
    body('needDate').optional({ checkFalsy: true }).isISO8601().withMessage('Need date must be a valid date'),
    body('reason').optional({ checkFalsy: true }).trim().notEmpty().withMessage('Reason is required'),
    body('items').optional().isArray({ min: 1 }).withMessage('Items must be a non-empty array'),
    body('items.*.itemId').optional().isUUID().withMessage('Each item needs a valid itemId'),
    body('items.*.quantity').optional().isInt({ min: 1 }).withMessage('Each item quantity must be at least 1'),
    body('items.*.needDate').optional().isISO8601().withMessage('Each item needDate must be valid'),
    body('items.*.reason').optional().trim().notEmpty().withMessage('Each item reason is required'),
    validateRequest,
    requestController.createRequest
);

router.get('/',
    query('status').optional({ checkFalsy: true }).isIn(['pending', 'consider', 'approved', 'rejected']).withMessage('Invalid status filter'),
    query('departmentId').optional({ checkFalsy: true }).isString().withMessage('Invalid department filter'),
    validateRequest,
    requestController.getRequests
);

router.get('/:id',
    param('id').isUUID().withMessage('Invalid request id'),
    validateRequest,
    requestController.getRequestById
);

router.put('/:id',
    param('id').isUUID().withMessage('Invalid request id'),
    body('departmentId').optional({ checkFalsy: true }).isString().withMessage('Invalid department id'),
    body('itemId').optional({ checkFalsy: true }).isUUID().withMessage('Invalid item id'),
    body('quantity').optional({ checkFalsy: true }).isInt({ min: 1 }).withMessage('Quantity must be at least 1'),
    body('needDate').optional({ checkFalsy: true }).isISO8601().withMessage('Need date must be a valid date'),
    body('reason').optional({ checkFalsy: true }).trim().notEmpty().withMessage('Reason is required'),
    body('items').optional().isArray({ min: 1 }).withMessage('Items must be a non-empty array'),
    body('items.*.itemId').optional().isUUID().withMessage('Each item needs a valid itemId'),
    body('items.*.quantity').optional().isInt({ min: 1 }).withMessage('Each item quantity must be at least 1'),
    body('items.*.needDate').optional().isISO8601().withMessage('Each item needDate must be valid'),
    body('items.*.reason').optional().trim().notEmpty().withMessage('Each item reason is required'),
    validateRequest,
    requestController.updateRequest
);

router.delete('/:id',
    param('id').isUUID().withMessage('Invalid request id'),
    validateRequest,
    requestController.deleteRequest
);

router.post('/:id/approve',
    param('id').isUUID().withMessage('Invalid request id'),
    validateRequest,
    requestController.approveRequest
);

router.post('/:id/reject',
    param('id').isUUID().withMessage('Invalid request id'),
    body('rejectReason').trim().notEmpty().withMessage('Reject reason is required'),
    validateRequest,
    requestController.rejectRequest
);

router.post('/:id/resubmit',
    param('id').isUUID().withMessage('Invalid request id'),
    body('itemId').optional({ checkFalsy: true }).isUUID().withMessage('Invalid item id'),
    body('quantity').optional({ checkFalsy: true }).isInt({ min: 1 }).withMessage('Quantity must be at least 1'),
    body('needDate').optional({ checkFalsy: true }).isISO8601().withMessage('Need date must be a valid date'),
    body('reason').optional({ checkFalsy: true }).trim().notEmpty().withMessage('Reason is required'),
    body('items').optional().isArray({ min: 1 }).withMessage('Items must be a non-empty array'),
    body('items.*.itemId').optional().isUUID().withMessage('Each item needs a valid itemId'),
    body('items.*.quantity').optional().isInt({ min: 1 }).withMessage('Each item quantity must be at least 1'),
    body('items.*.needDate').optional().isISO8601().withMessage('Each item needDate must be valid'),
    body('items.*.reason').optional().trim().notEmpty().withMessage('Each item reason is required'),
    validateRequest,
    requestController.resubmitRequest
);

router.post('/:id/note',
    param('id').isUUID().withMessage('Invalid request id'),
    body('note').trim().notEmpty().withMessage('Note is required'),
    validateRequest,
    requestController.addRequestNote
);

module.exports = router;
