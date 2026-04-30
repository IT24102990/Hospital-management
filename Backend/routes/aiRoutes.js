const express = require('express');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const aiController = require('../controllers/aiController');

const router = express.Router();

router.post('/refresh-model', authenticateToken, authorizeRole(['Admin']), aiController.refreshModel);

module.exports = router;
