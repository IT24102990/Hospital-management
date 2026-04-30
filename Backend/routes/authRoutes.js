const express = require('express');
const { body } = require('express-validator');
const authController = require('../controllers/authController');
const { authenticateToken, authorizeRole, checkPermission } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');

const router = express.Router();

const passwordValidation = body('password')
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters long')
    .matches(/[A-Z]/).withMessage('Password must contain at least one uppercase letter')
    .matches(/[0-9]/).withMessage('Password must contain at least one number')
    .matches(/[!@#$%^&*(),.?":{}|<>]/).withMessage('Password must contain at least one special character');

const allowedRoles = ['Admin', 'Store Manager', 'Department Staff', 'Department Head'];

router.post('/login', [
    body('username').trim().notEmpty().withMessage('Username is required'),
    body('password').notEmpty().withMessage('Password is required'),
    validateRequest
], authController.login);

router.post('/face-login', [
    body('username').trim().notEmpty().withMessage('Username is required'),
    body('liveImage').notEmpty().withMessage('Live image is required'),
    validateRequest
], authController.faceLogin);

router.post('/check-human', [
    body('image').notEmpty().withMessage('Image is required'),
    validateRequest
], authController.checkHumanProxy);

router.post('/register', [
    authenticateToken,
    authorizeRole(allowedRoles),
    checkPermission('can_create'),
    body('username').trim().notEmpty().withMessage('Username is required'),
    body('email').trim().isEmail().withMessage('A valid email is required'),
    passwordValidation,
    body('name')
        .trim()
        .notEmpty().withMessage('Name is required')
        .matches(/^[^0-9]*$/).withMessage('nameCannotContainNumbers'),
    body('role').isIn(allowedRoles).withMessage('Invalid role selected'),
    body('profileImage').notEmpty().withMessage('Profile image is required'),
    body('department')
        .custom((value, { req }) => {
            if (['Department Staff', 'Department Head'].includes(req.body.role) && (!value || !value.trim())) {
                throw new Error('Department is required for Department Staff and Department Head');
            }
            return true;
        }),
    validateRequest
], authController.register);

// QR Face ID routes
router.post('/qr/generate', authController.generateQrSession);
router.get('/qr/check/:sessionId', authController.checkQrSession);
router.post('/qr/verify', [
    body('sessionId').notEmpty().withMessage('Session ID is required'),
    body('liveImage').notEmpty().withMessage('Live image is required'),
    validateRequest
], authController.verifyQrSession);

module.exports = router;
