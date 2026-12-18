// ============================================================
// AquaPro - Delivery Routes
// Handles: pending deliveries, driver assignments, tracking,
//          4-step checkpoints (Picked Up → En Route →
//          At Customer Location → Delivered)
// ============================================================
const router = require('express').Router();
const c = require('../controllers/deliveryController');
const { verifyToken, requireRole } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validation');
const upload = require('../middleware/upload');

// ---------- ADMIN / STAFF: pending deliveries ----------
router.get(
    '/pending',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getPendingDeliveries
);

// ---------- ADMIN / STAFF: list all drivers ----------
router.get(
    '/drivers/all',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getAllDrivers
);

// ---------- DRIVER: assigned deliveries ----------
router.get(
    '/driver/:driverId',
    verifyToken,
    requireRole('driver', 'admin', 'staff'),
    c.getDriverDeliveries
);

// ---------- CUSTOMER: track a specific order ----------
router.get(
    '/track/:order_id',
    verifyToken,
    requireRole('customer', 'admin', 'staff'),
    c.getTracking
);

// ---------- ADMIN / STAFF: assign driver to order ----------
router.post(
    '/assign',
    verifyToken,
    requireRole('admin', 'staff'),
    validate(schemas.assignDriver),
    c.assignDriver
);

// ---------- DRIVER: update checkpoint ----------
// Valid values: 'picked_up', 'en_route', 'at_location', 'delivered'
router.patch(
    '/:order_id/checkpoint',
    verifyToken,
    requireRole('driver'),
    validate(schemas.updateCheckpoint),
    c.updateCheckpoint
);

// ---------- DRIVER: upload proof of delivery photo ----------
router.post(
    '/:order_id/proof',
    verifyToken,
    requireRole('driver'),
    upload.single('photo'),
    c.uploadProof
);

module.exports = router;