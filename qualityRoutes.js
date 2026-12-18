// ============================================================
// AquaPro - Water Quality Routes
// Public transparency page (thesis Section 1.4)
// ============================================================
const router = require('express').Router();
const c = require('../controllers/qualityController');
const { verifyToken, requireRole, optionalAuth } = require('../middleware/auth');
const upload = require('../middleware/upload');

// ---------- PUBLIC (no login required) ----------
// Matches water-quality.html
router.get(
    '/',
    optionalAuth,
    c.getQualityReport
);

// ---------- ADMIN / STAFF ----------
router.get(
    '/all',
    verifyToken,
    requireRole('admin', 'staff'),
    c.getAllQualityReports
);

// ---------- ADMIN ONLY ----------
router.post(
    '/',
    verifyToken,
    requireRole('admin'),
    upload.single('report'),
    c.uploadQualityReport
);

router.delete(
    '/:report_id',
    verifyToken,
    requireRole('admin'),
    c.deleteQualityReport
);

module.exports = router;