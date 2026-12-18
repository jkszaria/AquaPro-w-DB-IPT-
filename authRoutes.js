// ============================================================
// AquaPro - Authentication Routes
// Handles: register, login, logout, 2FA, password change
// ============================================================
const router = require('express').Router();
const c = require('../controllers/authController');
const { verifyToken } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validation');

// Public routes
router.post('/register', validate(schemas.register), c.register);
router.post('/login', validate(schemas.login), c.login);

// Protected routes
router.post('/logout', verifyToken, c.logout);
router.get('/me', verifyToken, c.me);
router.post('/change-password', verifyToken, c.changePassword);

// Two-Factor Authentication
router.post('/2fa/request', verifyToken, c.request2FA);
router.post('/2fa/verify', verifyToken, c.verify2FA);

module.exports = router;