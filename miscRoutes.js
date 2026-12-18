// ============================================================
// AquaPro - Miscellaneous Routes
// Handles: calls (Very Calls), issues, notifications
// ============================================================
const router = require('express').Router();
const call = require('../controllers/callController');
const issue = require('../controllers/issueController');
const notification = require('../controllers/notificationController');
const settings = require('../controllers/settingsController');
const { verifyToken, requireRole } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validation');

// ============================================================
// CALLS (Recording "Very Calls" — thesis Section 1.3)
// ============================================================
router.post(
    '/calls',
    verifyToken,
    requireRole('admin', 'staff'),
    validate(schemas.logCall),
    call.logCall
);

router.get(
    '/calls',
    verifyToken,
    requireRole('admin', 'staff'),
    call.getCalls
);

router.delete(
    '/calls/:call_id',
    verifyToken,
    requireRole('admin', 'staff'),
    call.deleteCall
);

// ============================================================
// ISSUES (Customer complaints)
// ============================================================
router.post(
    '/issues',
    verifyToken,
    requireRole('customer'),
    validate(schemas.reportIssue),
    issue.reportIssue
);

router.get(
    '/issues',
    verifyToken,
    requireRole('admin', 'staff'),
    issue.getIssues
);

router.get(
    '/issues/my',
    verifyToken,
    requireRole('customer'),
    issue.getMyIssues
);

router.patch(
    '/issues/:issue_id',
    verifyToken,
    requireRole('admin', 'staff'),
    validate(schemas.updateIssue),
    issue.updateIssueStatus
);

// ============================================================
// NOTIFICATIONS
// ============================================================
router.get('/settings', verifyToken, requireRole('admin'), settings.getSettings);
router.put('/settings', verifyToken, requireRole('admin'), settings.updateSettings);

router.get(
    '/notifications',
    verifyToken,
    notification.getNotifications
);

router.patch(
    '/notifications/:id/read',
    verifyToken,
    notification.markAsRead
);

router.patch(
    '/notifications/read-all',
    verifyToken,
    notification.markAllAsRead
);

router.delete(
    '/notifications/:id',
    verifyToken,
    notification.deleteNotification
);

module.exports = router;