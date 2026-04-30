const express = require('express');
const router = express.Router();
const purchaseOrderController = require('../controllers/purchaseOrderController');
const { authenticateToken, authorizeRole } = require('../middleware/auth');

// All routes require authentication and Admin/Store Manager role
router.use(authenticateToken);
router.use(authorizeRole(['Admin', 'Store Manager']));

router.get('/', purchaseOrderController.getPurchaseOrders);
router.post('/', purchaseOrderController.createPurchaseOrder);
router.get('/:id', purchaseOrderController.getPurchaseOrderById);
router.patch('/:id', purchaseOrderController.updatePurchaseOrder);

module.exports = router;
