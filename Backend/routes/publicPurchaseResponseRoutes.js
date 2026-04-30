const express = require('express');
const purchaseController = require('../controllers/purchaseController');

const router = express.Router();

router.get('/accept', purchaseController.supplierAcceptFromEmail);
router.get('/reject', purchaseController.getSupplierRejectForm);
router.post('/reject', purchaseController.submitSupplierRejectFromEmail);

module.exports = router;
