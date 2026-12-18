// ============================================================
// AquaPro - Call Controller (Recording "Very Calls")
// ============================================================
const db = require('../config/database');
const logger = require('../utils/logger');

// ---------- LOG A CALL ----------
exports.logCall = async (req, res, next) => {
    try {
        const {
            customer_id,
            phone_number,
            order_id,
            call_purpose,
            call_notes,
            action_taken,
            call_duration,
            call_status
        } = req.body;
        let customerPhone = phone_number || null;

        if (customer_id) {
            const [customers] = await db.query(
                `SELECT u.phone_number
                 FROM customers c
                 JOIN users u ON u.user_id = c.user_id
                 WHERE c.customer_id = ?`,
                [customer_id]
            );
            if (!customers.length) {
                return res.status(404).json({ error: 'Customer not found.' });
            }
            customerPhone ||= customers[0].phone_number;
        }

        const notes = [
            call_purpose && `Purpose: ${call_purpose}`,
            call_notes,
            action_taken && `Action taken: ${action_taken}`,
            call_duration != null && `Duration: ${call_duration} seconds`,
            order_id && `Order: #${order_id}`
        ].filter(Boolean).join('\n');

        const [result] = await db.query(`
            INSERT INTO calls (customer_id, phone_number, notes, call_status)
            VALUES (?, ?, ?, ?)
        `, [
            customer_id || null,
            customerPhone,
            notes || null,
            call_status || 'Logged'
        ]);
        logger.info(`Call logged by user ${req.user.user_id}`);
        res.status(201).json({ message: 'Call logged.', call_id: result.insertId });
    } catch (err) { next(err); }
};

// ---------- LIST CALLS ----------
exports.getCalls = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT call_log.*, u.full_name AS customer_name,
                   COALESCE(call_log.phone_number, u.phone_number) AS customer_phone
            FROM calls call_log
            LEFT JOIN customers c ON call_log.customer_id = c.customer_id
            LEFT JOIN users u ON c.user_id = u.user_id
            ORDER BY call_log.created_at DESC
            LIMIT 100
        `);
        res.json(rows);
    } catch (err) { next(err); }
};

// ---------- DELETE CALL ----------
exports.deleteCall = async (req, res, next) => {
    try {
        const [result] = await db.query('DELETE FROM calls WHERE call_id = ?', [req.params.call_id]);
        if (!result.affectedRows) return res.status(404).json({ error: 'Call not found.' });
        res.json({ message: 'Call deleted.' });
    } catch (err) { next(err); }
};