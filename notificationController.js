// ============================================================
// AquaPro - Notification Controller
// ============================================================
const db = require('../config/database');

// ---------- GET NOTIFICATIONS ----------
exports.getNotifications = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT notification_id, notification_type, title, message,
                   link, is_read, created_at
            FROM notifications
            WHERE user_id = ?
            ORDER BY created_at DESC LIMIT 30
        `, [req.user.user_id]);

        const [unread] = await db.query(
            'SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = FALSE',
            [req.user.user_id]);

        res.json({ notifications: rows, unread_count: unread[0].count });
    } catch (err) { next(err); }
};

// ---------- MARK ONE AS READ ----------
exports.markAsRead = async (req, res, next) => {
    try {
        await db.query(
            'UPDATE notifications SET is_read = TRUE WHERE notification_id = ? AND user_id = ?',
            [req.params.id, req.user.user_id]);
        res.json({ message: 'Marked as read.' });
    } catch (err) { next(err); }
};

// ---------- MARK ALL AS READ ----------
exports.markAllAsRead = async (req, res, next) => {
    try {
        await db.query(
            'UPDATE notifications SET is_read = TRUE WHERE user_id = ?',
            [req.user.user_id]);
        res.json({ message: 'All marked as read.' });
    } catch (err) { next(err); }
};

// ---------- DELETE NOTIFICATION ----------
exports.deleteNotification = async (req, res, next) => {
    try {
        await db.query(
            'DELETE FROM notifications WHERE notification_id = ? AND user_id = ?',
            [req.params.id, req.user.user_id]);
        res.json({ message: 'Deleted.' });
    } catch (err) { next(err); }
};