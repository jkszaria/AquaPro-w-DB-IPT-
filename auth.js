// ============================================================
// AquaPro - JWT Authentication + Role-Based Access Control
// Roles: admin, staff, driver, customer (from thesis)
// ============================================================
const jwt = require('jsonwebtoken');
require('dotenv').config();

/**
 * Verify JWT token from Authorization header
 * Format: Bearer <token>
 */
exports.verifyToken = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Authentication required.' });
    }
    const token = authHeader.split(' ')[1];
    try {
        req.user = jwt.verify(token, process.env.JWT_SECRET);
        next();
    } catch (err) {
        if (err.name === 'TokenExpiredError') {
            return res.status(401).json({ error: 'Session expired. Please log in again.' });
        }
        return res.status(403).json({ error: 'Invalid authentication token.' });
    }
};

/**
 * Role-Based Access Control middleware
 * Usage: requireRole('admin', 'staff')
 */
exports.requireRole = (...allowedRoles) => (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    if (!allowedRoles.includes(req.user.role)) {
        return res.status(403).json({ 
            error: `Access denied. Requires: ${allowedRoles.join(' or ')}` 
        });
    }
    next();
};

/**
 * Optional auth — attach user if token exists, but don't reject if absent
 * Used for public endpoints (water quality page)
 */
exports.optionalAuth = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
        try { 
            req.user = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET); 
        } catch (e) { /* ignore */ }
    }
    next();
};

/**
 * Sign access + refresh tokens
 */
exports.signTokens = (user) => {
    const accessToken = jwt.sign(
        { 
            user_id: user.user_id, 
            email: user.email, 
            role: user.role_name, 
            full_name: user.full_name 
        },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );
    const refreshToken = jwt.sign(
        { user_id: user.user_id, type: 'refresh' },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d' }
    );
    return { accessToken, refreshToken };
};