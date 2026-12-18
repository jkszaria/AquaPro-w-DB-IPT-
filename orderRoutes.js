// ============================================================
// AquaPro - Order Routes
// Handles: create order, list orders, update status, cancel
// ============================================================
const router = require('express').Router();
const c = require('../controllers/orderController');
const { verifyToken, requireRole } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validation');

// ---------- ADMIN / STAFF ----------
router.get(
    '/',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getAllOrders
);

router.get(
    '/summary/today',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getTodaySummary
);

// ---------- CUSTOMER ----------
router.get(
    '/customer/:customerId',
    verifyToken,
    requireRole('customer', 'admin', 'staff'),
    c.getCustomerOrders
);

router.post(
    '/',
    verifyToken,
    requireRole('customer', 'staff', 'admin'),
    validate(schemas.createOrder),
    c.createOrder
);

// ---------- ANY LOGGED-IN USER ----------
router.get(
    '/:order_id',
    verifyToken,
    requireRole('customer', 'admin', 'staff'),
    c.getOrderById
);

router.patch(
    '/:order_id/status',
    verifyToken,
    requireRole('admin', 'staff'),
    validate(schemas.updateOrderStatus),
    c.updateOrderStatus
);

router.post(
    '/:order_id/cancel',
    verifyToken,
    requireRole('customer', 'admin', 'staff'),
    c.cancelOrder
);

module.exports = router;