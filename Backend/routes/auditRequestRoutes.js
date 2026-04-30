const express = require('express');
const requestController = require('../controllers/requestController');
const { authenticateToken, authorizeRole } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticateToken, authorizeRole(requestController.allowedAdminRoles), requestController.getAuditRequests);

module.exports = router;
