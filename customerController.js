// ============================================================
// AquaPro - Customer Controller
// ============================================================
const db = require('../config/database');
const logger = require('../utils/logger');

// ---------- LIST ALL CUSTOMERS ----------
exports.getAllCustomers = async (req, res, next) => {
    try {
        const { barangay, search, sort } = req.query;
        let sql = `
            SELECT c.customer_id, c.user_id, u.full_name, u.phone_number AS contact_number,
                   c.address, c.barangay, u.email, u.is_active, u.created_at, u.last_login,
                   (SELECT COUNT(*) FROM orders WHERE customer_id = c.customer_id) AS total_orders,
                   (SELECT COALESCE(SUM(total_amount), 0) FROM orders 
                    WHERE customer_id = c.customer_id AND status = 'Delivered') AS total_spent,
                   (SELECT COUNT(*) FROM order_preferences 
                    WHERE customer_id = c.customer_id AND status = 'Active') AS active_subscriptions
            FROM customers c
            JOIN users u ON c.user_id = u.user_id
            WHERE 1=1
        `;
        const params = [];
        if (barangay) { sql += ' AND c.barangay = ?'; params.push(barangay); }
        if (search) {
            sql += ' AND (u.full_name LIKE ? OR u.email LIKE ? OR u.phone_number LIKE ?)';
            params.push(`%${search}%`, `%${search}%`, `%${search}%`);
        }
        const sortMap = {
            name: 'u.full_name ASC',
            orders: 'total_orders DESC',
            date: 'u.created_at DESC',
            spent: 'total_spent DESC'
        };
        sql += ' ORDER BY ' + (sortMap[sort] || 'u.created_at DESC') + ' LIMIT 500';
        const [rows] = await db.query(sql, params);
        res.json(rows);
    } catch (err) { next(err); }
};

// ---------- CUSTOMER PROFILE ----------
exports.getCustomerProfile = async (req, res, next) => {
    try {
        const { userId } = req.params;
        if (req.user.role === 'customer' && req.user.user_id != userId) {
            return res.status(403).json({ error: 'Access denied.' });
        }
        const [rows] = await db.query(`
            SELECT c.customer_id, c.address, c.barangay, c.created_at AS customer_since,
                   u.user_id, u.full_name, u.email, u.phone_number,
                   u.is_verified, u.last_login, u.created_at,
                   u.phone_number AS contact_number, NULL AS landmark,
                   (SELECT COUNT(*) FROM orders 
                    WHERE customer_id = c.customer_id AND status = 'Delivered') AS completed_orders,
                   (SELECT COALESCE(SUM(total_amount), 0) FROM orders 
                    WHERE customer_id = c.customer_id AND status = 'Delivered') AS total_spent,
                   (SELECT COUNT(*) FROM orders 
                    WHERE customer_id = c.customer_id) AS total_orders
            FROM customers c
            JOIN users u ON c.user_id = u.user_id
            WHERE c.user_id = ?
        `, [userId]);

        if (!rows.length) return res.status(404).json({ error: 'Customer not found.' });

        const [subs] = await db.query(`
            SELECT op.preference_id, op.frequency, op.next_refill_date,
                   op.status, op.quantity, p.product_name, p.price_per_unit,
                   p.unit_label AS unit_type
            FROM order_preferences op
            JOIN products p ON op.product_id = p.product_id
            WHERE op.customer_id = ? AND op.status != 'Cancelled'
        `, [rows[0].customer_id]);

        res.json({ ...rows[0], subscriptions: subs });
    } catch (err) { next(err); }
};

// ---------- UPDATE PROFILE ----------
exports.updateProfile = async (req, res, next) => {
    try {
        const { userId } = req.params;
        if (req.user.role === 'customer' && Number(req.user.user_id) !== Number(userId)) {
            return res.status(403).json({ error: 'Access denied.' });
        }
        const { full_name, phone_number, address, barangay } = req.body;
        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();
            const [existing] = await conn.query(
                'SELECT customer_id FROM customers WHERE user_id = ?',
                [userId]);
            if (!existing.length) {
                await conn.rollback();
                return res.status(404).json({ error: 'Customer not found.' });
            }
            await conn.query(
                'UPDATE users SET full_name = ?, phone_number = ? WHERE user_id = ?',
                [full_name, phone_number, userId]);
            await conn.query(
                'UPDATE customers SET address = ?, barangay = ? WHERE user_id = ?',
                [address, barangay, userId]);
            await conn.commit();
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
        res.json({ message: 'Profile updated.' });
    } catch (err) { next(err); }
};

// ---------- ORDER HISTORY ----------
exports.getOrderHistory = async (req, res, next) => {
    try {
        const { userId } = req.params;
        if (req.user.role === 'customer' && req.user.user_id != userId) {
            return res.status(403).json({ error: 'Access denied.' });
        }
        const [customer] = await db.query(
            'SELECT customer_id FROM customers WHERE user_id = ?', [userId]);
        if (!customer.length) return res.status(404).json({ error: 'Customer not found.' });
        const cid = customer[0].customer_id;

        const [orders] = await db.query(`
            SELECT o.order_id, o.status, o.total_amount, o.subtotal, o.delivery_fee,
                   COALESCE(pay.payment_status, 'Pending') AS payment_status,
                   pay.paid_at AS payment_received_at, o.created_at,
                   o.delivery_scheduled_at, o.time_slot, o.order_type,
                   (SELECT GROUP_CONCAT(CONCAT(oi.quantity, 'x ', p.product_name) SEPARATOR ', ')
                    FROM order_items oi
                    JOIN products p ON oi.product_id = p.product_id
                    WHERE oi.order_id = o.order_id) AS items
            FROM orders o
            LEFT JOIN payments pay ON pay.order_id = o.order_id
            WHERE o.customer_id = ?
            ORDER BY o.created_at DESC
        `, [cid]);

        const [stats] = await db.query(`
            SELECT 
                COUNT(*) AS total_orders,
                COALESCE(SUM(total_amount), 0) AS total_spent,
                COALESCE(SUM(CASE WHEN status = 'Delivered' THEN 1 ELSE 0 END), 0) AS delivered_count,
                (SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi
                 JOIN orders o2 ON oi.order_id = o2.order_id
                 WHERE o2.customer_id = ?) AS total_bottles
            FROM orders WHERE customer_id = ?
        `, [cid, cid]);

        res.json({ orders, stats: stats[0] });
    } catch (err) { next(err); }
};

// ---------- CUSTOMER STATS ----------
exports.getCustomerStats = async (req, res, next) => {
    try {
        const { userId } = req.params;
        if (req.user.role === 'customer' && req.user.user_id != userId) {
            return res.status(403).json({ error: 'Access denied.' });
        }
        const [customer] = await db.query(
            'SELECT customer_id FROM customers WHERE user_id = ?', [userId]);
        if (!customer.length) return res.status(404).json({ error: 'Customer not found.' });
        const cid = customer[0].customer_id;

        const [stats] = await db.query(`
            SELECT 
                (SELECT COUNT(*) FROM orders WHERE customer_id = ?) AS total_orders,
                (SELECT COUNT(*) FROM orders WHERE customer_id = ? AND status = 'Delivered') AS completed_orders,
                (SELECT COUNT(*) FROM orders WHERE customer_id = ? AND status IN ('Pending','Confirmed','Out for Delivery')) AS active_orders,
                (SELECT COALESCE(SUM(total_amount), 0) FROM orders WHERE customer_id = ? AND status = 'Delivered') AS total_spent,
                (SELECT COUNT(*) FROM order_preferences WHERE customer_id = ? AND status = 'Active') AS active_subscriptions,
                (SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi
                 JOIN orders o ON oi.order_id = o.order_id
                 WHERE o.customer_id = ?) AS total_bottles_ordered
        `, [cid, cid, cid, cid, cid, cid]);
        res.json(stats[0]);
    } catch (err) { next(err); }
};