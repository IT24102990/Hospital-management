const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
require('dotenv').config();

const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const purchaseRoutes = require('./routes/purchaseRoutes');
const supplierRoutes = require('./routes/supplierRoutes');
const itemRoutes = require('./routes/itemRoutes');
const quotationRoutes = require('./routes/quotationRoutes');
const requestRoutes = require('./routes/requestRoutes');
const auditRequestRoutes = require('./routes/auditRequestRoutes');
const budgetRoutes = require('./routes/budgetRoutes');
const approvedRequestRoutes = require('./routes/approvedRequestRoutes');
const supplierTrackingRoutes = require('./routes/supplierTrackingRoutes');
const aiRoutes = require('./routes/aiRoutes');
const publicPurchaseResponseRoutes = require('./routes/publicPurchaseResponseRoutes');
const itemController = require('./controllers/itemController');
const { startFutureBudgetReminderService } = require('./services/futureBudgetReminderService');


const app = express();
const PORT = process.env.PORT || 5001;

// Middleware
app.use(cors());
app.use(helmet());
app.use(morgan('dev'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Public short URL for barcode scans.
app.get('/b/:barcodeValue', itemController.viewReceivedBarcodePublic);

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/purchase-orders', purchaseRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/items', itemRoutes);
app.use('/api/quotations', quotationRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/audit-requests', auditRequestRoutes);
app.use('/api/budget', budgetRoutes);
app.use('/api/future-budget', budgetRoutes);
app.use('/api/approved-requests', approvedRequestRoutes);
app.use('/api/supplier-tracking', supplierTrackingRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/public/purchase-response', publicPurchaseResponseRoutes);

// Basic error handler
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({ error: 'Something went wrong!' });
});

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
    startFutureBudgetReminderService();
});
