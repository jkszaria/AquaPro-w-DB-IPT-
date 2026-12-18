const db = require('../config/database');

exports.updateSubscription = async (req, res, next) => {
    try {
        const preferenceId = Number(req.params.preference_id);
        const { status } = req.body;
        if (!['Active', 'Paused', 'Cancelled'].includes(status)) {
            return res.status(400).json({ error: 'Status must be Active, Paused, or Cancelled.' });
        }

        let sql = 'UPDATE order_preferences SET status = ? WHERE preference_id = ?';
        const params = [status, preferenceId];
        if (req.user.role === 'customer') {
            sql += ' AND customer_id = (SELECT customer_id FROM customers WHERE user_id = ?)';
            params.push(req.user.user_id);
        }
        const [result] = await db.query(sql, params);
        if (!result.affectedRows) {
            const [rows] = await db.query(
                'SELECT preference_id FROM order_preferences WHERE preference_id = ?',
                [preferenceId]
            );
            if (!rows.length) return res.status(404).json({ error: 'Subscription not found.' });
            return res.status(403).json({ error: 'You cannot update this subscription.' });
        }
        res.json({ message: `Subscription ${status.toLowerCase()}.` });
    } catch (err) {
        next(err);
    }
};
