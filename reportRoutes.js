// ============================================================
// AquaPro - Report Routes
// Handles: sales reports, driver performance, analytics
// ============================================================
const router = require('express').Router();
const c = require('../controllers/reportController');
const { verifyToken, requireRole } = require('../middleware/auth');

// ---------- ADMIN / STAFF ----------
router.get(
    '/summary',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getSummary
);

router.get(
    '/daily-sales',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getDailySales
);

router.get(
    '/monthly-sales',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getMonthlySales
);

router.get(
    '/top-products',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getTopProducts
);

router.get(
    '/driver-performance',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getDriverPerformance
);

router.get(
    '/customer-growth',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getCustomerGrowth
);

router.get(
    '/order-status',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getOrderStatusBreakdown
);

router.get(
    '/top-customers',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getTopCustomers
);

// ---------- ADMIN ONLY ----------
router.post(
    '/generate',
    verifyToken,
    requireRole('admin'),
    c.generatePeriodicReport
);

module.exports = router;