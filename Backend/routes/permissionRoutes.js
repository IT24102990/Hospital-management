const express = require('express');
const { body, param } = require('express-validator');
const permissionController = require('../controllers/permissionController');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');

const router = express.Router();

const allowedRoles = ['Admin', 'Store Manager', 'Department Staff', 'Department Head'];

// Only Admins can manage permissions
router.get('/', authenticateToken, authorizeRole(['Admin']), permissionController.getAllPermissions);
router.post('/',
	authenticateToken,
	authorizeRole(['Admin']),
	body('role').isIn(allowedRoles).withMessage('Invalid role'),
	body('can_create').optional().isBoolean().withMessage('can_create must be boolean'),
	body('can_read').optional().isBoolean().withMessage('can_read must be boolean'),
	body('can_update').optional().isBoolean().withMessage('can_update must be boolean'),
	body('can_delete').optional().isBoolean().withMessage('can_delete must be boolean'),
	body('can_manage_item_expiry').optional().isBoolean().withMessage('can_manage_item_expiry must be boolean'),
	validateRequest,
	permissionController.createPermission
);
router.patch('/:id',
	authenticateToken,
	authorizeRole(['Admin']),
	param('id').isInt({ min: 1 }).withMessage('Invalid permission id'),
	body('role').optional().isIn(allowedRoles).withMessage('Invalid role'),
	body('can_create').optional().isBoolean().withMessage('can_create must be boolean'),
	body('can_read').optional().isBoolean().withMessage('can_read must be boolean'),
	body('can_update').optional().isBoolean().withMessage('can_update must be boolean'),
	body('can_delete').optional().isBoolean().withMessage('can_delete must be boolean'),
	body('can_manage_item_expiry').optional().isBoolean().withMessage('can_manage_item_expiry must be boolean'),
	validateRequest,
	permissionController.updatePermission
);
router.delete('/:id', authenticateToken, authorizeRole(['Admin']), param('id').isInt({ min: 1 }).withMessage('Invalid permission id'), validateRequest, permissionController.deletePermission);

module.exports = router;
