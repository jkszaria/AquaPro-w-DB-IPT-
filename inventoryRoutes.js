// ============================================================
// AquaPro - Inventory Routes
// Handles: containers, stock levels, low stock alerts
// ============================================================
const router = require('express').Router();
const c = require('../controllers/inventoryController');
const { verifyToken, requireRole } = require('../middleware/auth');

// ---------- ADMIN / STAFF ----------
router.get(
    '/summary',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getInventorySummary
);

router.get(
    '/containers',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getAllContainers
);

router.get(
    '/low-stock',
    verifyToken,
    requireRole('admin', 'staff'),
    c.checkLowStock
);

router.post(
    '/containers',
    verifyToken,
    requireRole('admin', 'staff'),
    c.addContainer
);

router.post(
    '/containers/return',
    verifyToken,
    requireRole('admin', 'staff', 'driver'),
    c.recordReturn
);

router.post(
    '/containers/issue',
    verifyToken,
    requireRole('admin', 'staff', 'driver'),
    c.reportContainerIssue
);

router.patch(
    '/water-stock',
    verifyToken,
    requireRole('admin', 'staff'),
    c.updateWaterStock
);

module.exports = router;