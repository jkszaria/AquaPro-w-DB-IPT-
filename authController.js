// ============================================================
// AquaPro - Auth Controller (CORRECTED for password_hash)
// ============================================================
const bcrypt = require('bcrypt');
const db = require('../config/database');
const { signTokens } = require('../middleware/auth');
const { generate2FACode } = require('../utils/helpers');
const logger = require('../utils/logger');

// ============================================================
// REGISTER — uses password_hash column
// ============================================================
exports.register = async (req, res, next) => {
    const conn = await db.getConnection();
    try {
        const { full_name, email, phone_number, password, barangay, address } = req.body;

        await conn.beginTransaction();
        const [exists] = await conn.query(
            'SELECT user_id FROM users WHERE email = ?',
            [email]
        );
        if (exists.length) {
            await conn.rollback();
            return res.status(409).json({ error: 'Email already registered.' });
        }

        const hash = await bcrypt.hash(password, 10);
        const [roles] = await conn.query(
            "SELECT role_id FROM roles WHERE role_name = 'customer' LIMIT 1"
        );
        if (!roles.length) throw new Error('Customer role is not configured.');

        const [userRes] = await conn.query(
            `INSERT INTO users (email, password_hash, full_name, phone_number, role_id)
             VALUES (?, ?, ?, ?, ?)`,
            [email, hash, full_name, phone_number, roles[0].role_id]
        );
        const userId = userRes.insertId;

        await conn.query(
            'INSERT INTO customers (user_id, address, barangay) VALUES (?, ?, ?)',
            [userId, address, barangay]
        );
        await conn.query(
            `INSERT INTO notifications 
             (user_id, notification_type, title, message)
             VALUES (?, 'system', 'Welcome!', 'Your AquaPro account has been created.')`,
            [userId]
        );
        await conn.commit();

        logger.info(`New user registered: ${email}`);

        res.status(201).json({
            message: 'Account created successfully.',
            user_id: userId
        });
    } catch (err) {
        await conn.rollback();
        next(err);
    } finally {
        conn.release();
    }
};

// ============================================================
// LOGIN — reads password_hash
// ============================================================
exports.login = async (req, res, next) => {
    try {
        const { email, password } = req.body;

        // 1. Fetch user — using password_hash AS password
        const [rows] = await db.query(
            `SELECT u.user_id, u.email, 
                    u.password_hash AS password,
                    u.full_name, u.phone_number,
                    u.is_active, u.failed_login_attempts, u.locked_until, 
                    r.role_name
             FROM users u
             JOIN roles r ON u.role_id = r.role_id
             WHERE u.email = ?`,
            [email]
        );

        if (!rows.length) {
            return res.status(401).json({ error: 'Invalid credentials.' });
        }

        const user = rows[0];

        // 2. Lock check
        if (user.locked_until && new Date(user.locked_until) > new Date()) {
            return res.status(423).json({ error: 'Account locked. Try later.' });
        }

        // 3. Active check
        if (!user.is_active) {
            return res.status(403).json({ error: 'Account deactivated.' });
        }

        // 4. Compare passwords
        const ok = await bcrypt.compare(password, user.password);

        if (!ok) {
            const attempts = (user.failed_login_attempts || 0) + 1;
            const lockedUntil = attempts >= 5
                ? new Date(Date.now() + 15 * 60 * 1000)
                : null;

            await db.query(
                `UPDATE users 
                 SET failed_login_attempts = ?, locked_until = ?
                 WHERE user_id = ?`,
                [attempts, lockedUntil, user.user_id]
            );

            return res.status(401).json({ error: 'Invalid credentials.' });
        }

        // 5. Success
        await db.query(
            `UPDATE users 
             SET failed_login_attempts = 0, locked_until = NULL, last_login = NOW()
             WHERE user_id = ?`,
            [user.user_id]
        );

        // 6. Sign JWT
        const { accessToken, refreshToken } = signTokens(user);

        logger.info(`Login: ${email} (${user.role_name})`);

        res.json({
            message: 'Login successful.',
            token: accessToken,
            refreshToken,
            user: {
                user_id: user.user_id,
                full_name: user.full_name,
                email: user.email,
                phone_number: user.phone_number,
                role: user.role_name
            }
        });
    } catch (err) { next(err); }
};

// ============================================================
// LOGOUT
// ============================================================
exports.logout = async (req, res) => {
    res.json({ message: 'Logged out successfully.' });
};

// ============================================================
// ME
// ============================================================
exports.me = async (req, res, next) => {
    try {
        const [rows] = await db.query(
            `SELECT u.user_id, u.email, u.full_name, u.phone_number, u.is_verified,
                    u.created_at, r.role_name, c.customer_id, c.address, c.barangay
             FROM users u
             JOIN roles r ON u.role_id = r.role_id
             LEFT JOIN customers c ON u.user_id = c.user_id
             WHERE u.user_id = ?`,
            [req.user.user_id]
        );

        if (!rows.length) return res.status(404).json({ error: 'User not found.' });
        res.json(rows[0]);
    } catch (err) { next(err); }
};

// ============================================================
// CHANGE PASSWORD
// ============================================================
exports.changePassword = async (req, res, next) => {
    try {
        const { current_password, new_password } = req.body;

        if (!current_password || !new_password) {
            return res.status(400).json({ error: 'Both passwords required.' });
        }
        if (new_password.length < 8) {
            return res.status(400).json({ error: 'New password must be 8+ characters.' });
        }

        const [rows] = await db.query(
            'SELECT password_hash AS password FROM users WHERE user_id = ?',
            [req.user.user_id]
        );

        const ok = await bcrypt.compare(current_password, rows[0].password);
        if (!ok) return res.status(401).json({ error: 'Current password incorrect.' });

        const hash = await bcrypt.hash(new_password, 10);
        await db.query(
            'UPDATE users SET password_hash = ? WHERE user_id = ?',
            [hash, req.user.user_id]
        );

        res.json({ message: 'Password updated.' });
    } catch (err) { next(err); }
};

// ============================================================
// 2FA — Request
// ============================================================
exports.request2FA = async (req, res, next) => {
    try {
        const code = generate2FACode();
        const expires = new Date(Date.now() + 5 * 60 * 1000);

        await db.query(
            `UPDATE users 
             SET verification_code = ?, verification_code_expires_at = ?
             WHERE user_id = ?`,
            [code, expires, req.user.user_id]
        );

        logger.info(`2FA code for user ${req.user.user_id}: ${code}`);

        res.json({
            message: 'Verification code sent.',
            ...(process.env.NODE_ENV !== 'production' && { code })
        });
    } catch (err) { next(err); }
};

// ============================================================
// 2FA — Verify
// ============================================================
exports.verify2FA = async (req, res, next) => {
    try {
        const { code } = req.body;

        const [rows] = await db.query(
            `SELECT verification_code, verification_code_expires_at
             FROM users WHERE user_id = ?`,
            [req.user.user_id]
        );

        if (!rows.length) return res.status(404).json({ error: 'User not found.' });

        const u = rows[0];
        if (!u.verification_code || u.verification_code !== code) {
            return res.status(400).json({ error: 'Invalid code.' });
        }
        if (new Date(u.verification_code_expires_at) < new Date()) {
            return res.status(400).json({ error: 'Code expired.' });
        }

        await db.query(
            `UPDATE users 
             SET is_verified = TRUE, 
                 verification_code = NULL,
                 verification_code_expires_at = NULL
             WHERE user_id = ?`,
            [req.user.user_id]
        );

        res.json({ message: 'Verified.' });
    } catch (err) { next(err); }
};