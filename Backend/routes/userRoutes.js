const express = require('express');
const { body, param, query } = require('express-validator');
const userController = require('../controllers/userController');
const permissionController = require('../controllers/permissionController');
const authController = require('../controllers/authController');
const { authenticateToken, authorizeRole, checkPermission } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');

const router = express.Router();

const allowedRoles = ['Admin', 'Store Manager', 'Department Staff', 'Department Head'];
const allowedStatuses = ['Active', 'Inactive', 'Locked'];

// ── Specific named routes MUST come before wildcard /:id routes ──────────────

router.get('/',
	authenticateToken,
	authorizeRole(allowedRoles),
	checkPermission('can_read'),
	query('role').optional({ checkFalsy: true }).isIn(allowedRoles).withMessage('Invalid role filter'),
	query('department').optional({ checkFalsy: true }).trim().isLength({ min: 1 }).withMessage('Department filter cannot be empty'),
	validateRequest,
	userController.getAllUsers
);

router.get('/audit-logs', authenticateToken, authorizeRole(['Admin']), userController.getAuditLogs);
router.get('/login-history', authenticateToken, authorizeRole(['Admin']), userController.getLoginHistory);
router.get('/stats', authenticateToken, authorizeRole(allowedRoles), userController.getStats);

router.patch('/admin/profile',
	authenticateToken,
	authorizeRole(['Admin']),
	body('name').optional().trim().notEmpty().withMessage('Name cannot be empty').matches(/^[^0-9]*$/).withMessage('nameCannotContainNumbers'),
	body('email').optional().trim().isEmail().withMessage('A valid email is required'),
	body('profileImage').optional({ checkFalsy: true }).isString().withMessage('Profile image must be a string'),
	validateRequest,
	userController.updateAdminProfile
);

router.post('/change-password',
	authenticateToken,
	body('otp').isLength({ min: 6, max: 6 }).withMessage('Valid OTP is required'),
	body('newPassword')
		.isLength({ min: 8 }).withMessage('Password must be at least 8 characters long')
		.matches(/[A-Z]/).withMessage('Password must contain at least one uppercase letter')
		.matches(/[0-9]/).withMessage('Password must contain at least one number')
		.matches(/[!@#$%^&*(),.?":{}|<>]/).withMessage('Password must contain at least one special character'),
	validateRequest,
	authController.changePassword
);

router.post('/change-password/validate',
	authenticateToken,
	body('newPassword')
		.isLength({ min: 8 }).withMessage('Password must be at least 8 characters long')
		.matches(/[A-Z]/).withMessage('Password must contain at least one uppercase letter')
		.matches(/[0-9]/).withMessage('Password must contain at least one number')
		.matches(/[!@#$%^&*(),.?":{}|<>]/).withMessage('Password must contain at least one special character'),
	validateRequest,
	authController.validateNewPassword
);

router.post('/change-password/request-otp',
	authenticateToken,
	authController.requestChangePasswordOtp
);

// Permissions Management
router.get('/permissions/me', authenticateToken, permissionController.getMyPermissions);
router.get('/permissions', authenticateToken, authorizeRole(['Admin']), permissionController.getAllPermissions);
router.post('/permissions', authenticateToken, authorizeRole(['Admin']), permissionController.createPermission);
router.patch('/permissions/:id', authenticateToken, authorizeRole(['Admin']), permissionController.updatePermission);
router.delete('/permissions/:id', authenticateToken, authorizeRole(['Admin']), permissionController.deletePermission);

// ── Wildcard /:id routes LAST so they don't intercept named routes ────────────

router.get('/:id',
	authenticateToken,
	authorizeRole(allowedRoles),
	checkPermission('can_read'),
	param('id').isUUID().withMessage('Invalid user id'),
	validateRequest,
	userController.getUserById
);

router.patch('/:id',
	authenticateToken,
	authorizeRole(allowedRoles),
	checkPermission('can_update'),
	param('id').isUUID().withMessage('Invalid user id'),
	body('name').optional().trim().notEmpty().withMessage('Name cannot be empty').matches(/^[^0-9]*$/).withMessage('nameCannotContainNumbers'),
	body('email').optional().trim().isEmail().withMessage('A valid email is required'),
	body('password')
		.optional()
		.isLength({ min: 8 }).withMessage('Password must be at least 8 characters long')
		.matches(/[A-Z]/).withMessage('Password must contain at least one uppercase letter')
		.matches(/[0-9]/).withMessage('Password must contain at least one number')
		.matches(/[!@#$%^&*(),.?":{}|<>]/).withMessage('Password must contain at least one special character'),
	body('role').optional().isIn(allowedRoles).withMessage('Invalid role selected'),
	body('status').optional().isIn(allowedStatuses).withMessage('Invalid status selected'),
	body('profileImage').optional({ checkFalsy: true }).isString().withMessage('Profile image must be a string'),
	body('department')
		.custom((value, { req }) => {
			const effectiveRole = req.body.role;
			if (['Department Staff', 'Department Head'].includes(effectiveRole) && (!value || !String(value).trim())) {
				throw new Error('Department is required for Department Staff and Department Head');
			}
			return true;
		}),
	validateRequest,
	userController.updateUser
);

router.post('/:id/send-credentials-email',
	authenticateToken,
	authorizeRole(allowedRoles),
	checkPermission('can_update'),
	param('id').isUUID().withMessage('Invalid user id'),
	body('password').trim().notEmpty().withMessage('Password is required'),
	validateRequest,
	userController.sendUserCredentialsEmail
);

router.delete('/:id',
	authenticateToken,
	authorizeRole(allowedRoles),
	checkPermission('can_delete'),
	param('id').isUUID().withMessage('Invalid user id'),
	validateRequest,
	userController.deleteUser
);

module.exports = router;
