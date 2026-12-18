// ============================================================
// AquaPro - Customer Routes
// Handles: customer profiles, order history, statistics
// ============================================================
const router = require('express').Router();
const c = require('../controllers/customerController');
const subscriptions = require('../controllers/subscriptionController');
const { verifyToken, requireRole } = require('../middleware/auth');

// ---------- ADMIN / STAFF ----------
router.get(
    '/',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getAllCustomers
);

router.patch(
    '/subscriptions/:preference_id',
    verifyToken,
    requireRole('customer', 'admin', 'staff'),
    subscriptions.updateSubscription
);

// ---------- CUSTOMER PROFILE ----------
router.get(
    '/:userId/profile',
    verifyToken,
    requireRole('customer', 'admin', 'staff'),
    c.getCustomerProfile
);

router.patch(
    '/:userId/profile',
    verifyToken,
    requireRole('customer', 'admin', 'staff'),
    c.updateProfile
);

// ---------- CUSTOMER ORDER HISTORY ----------
router.get(
    '/:userId/orders',
    verifyToken,
    requireRole('customer', 'admin', 'staff'),
    c.getOrderHistory
);

// ---------- CUSTOMER STATS ----------
router.get(
    '/:userId/stats',
    verifyToken,
    requireRole('customer', 'admin', 'staff'),
    c.getCustomerStats
);

module.exports = router;