// ============================================================
// AquaPro - Order Controller
// ============================================================
const db = require('../config/database');
const logger = require('../utils/logger');

// ---------- CREATE ORDER ----------
exports.createOrder = async (req, res, next) => {
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const { items, delivery_scheduled_at, time_slot, delivery_notes, order_type, frequency } = req.body;
        let customerId = req.body.customer_id;

        if (req.user.role === 'customer') {
            const [cust] = await conn.query(
                'SELECT customer_id FROM customers WHERE user_id = ?', [req.user.user_id]);
            if (!cust.length) {
                await conn.rollback();
                return res.status(404).json({ error: 'Customer profile not found.' });
            }
            customerId = cust[0].customer_id;
        }

        if (!customerId) {
            await conn.rollback();
            return res.status(400).json({ error: 'customer_id required.' });
        }

        let subtotal = 0;
        const details = [];
        for (const item of items) {
            const [prod] = await conn.query(
                'SELECT price_per_unit, product_name FROM products WHERE product_id = ?',
                [item.product_id]);
            if (!prod.length) {
                await conn.rollback();
                return res.status(400).json({ error: `Product ${item.product_id} not found.` });
            }
            const line = prod[0].price_per_unit * item.quantity;
            subtotal += line;
            details.push({ ...item, unit_price: prod[0].price_per_unit, subtotal: line });
        }

        const [[feeSetting]] = await conn.query(
            "SELECT setting_value FROM settings WHERE setting_key = 'delivery_fee' LIMIT 1"
        );
        const fee = Number(feeSetting?.setting_value ?? 20);
        const total = subtotal + fee;
        const normalizedFrequency = frequency || 'Weekly';

        const [orderRes] = await conn.query(
            `INSERT INTO orders 
             (customer_id, staff_id, order_type, status, delivery_scheduled_at, time_slot,
              delivery_notes, subtotal, delivery_fee, total_amount)
             VALUES (?, ?, ?, 'Pending', ?, ?, ?, ?, ?, ?)`,
            [
                customerId,
                ['staff','admin'].includes(req.user.role) ? req.user.user_id : null,
                order_type || 'on-demand',
                delivery_scheduled_at || new Date(),
                time_slot || 'Morning (8:00 AM - 12:00 PM)',
                delivery_notes || null,
                subtotal, fee, total
            ]);

        const orderId = orderRes.insertId;
        for (const item of details) {
            await conn.query(
                `INSERT INTO order_items (order_id, product_id, quantity, unit_price, subtotal)
                 VALUES (?, ?, ?, ?, ?)`,
                [orderId, item.product_id, item.quantity, item.unit_price, item.subtotal]);
        }

        await conn.query('INSERT INTO deliveries (order_id) VALUES (?)', [orderId]);
        if (order_type === 'auto-refill') {
            const daysByFrequency = {
                'Daily': 1,
                'Every 2 Days': 2,
                'Weekly': 7,
                'Biweekly': 14,
                'Monthly': 30
            };
            for (const item of details) {
                await conn.query(
                    `INSERT INTO order_preferences
                        (customer_id, product_id, quantity, frequency, next_refill_date)
                     VALUES (?, ?, ?, ?, DATE_ADD(CURDATE(), INTERVAL ? DAY))`,
                    [
                        customerId,
                        item.product_id,
                        item.quantity,
                        normalizedFrequency,
                        daysByFrequency[normalizedFrequency]
                    ]
                );
            }
        }

        const [custUser] = await conn.query(
            'SELECT user_id FROM customers WHERE customer_id = ?', [customerId]);
        if (custUser.length) {
            await conn.query(
                `INSERT INTO notifications (user_id, notification_type, title, message)
                 VALUES (?, 'order_confirmation', 'Order Placed', ?)`,
                [custUser[0].user_id, `Order #${orderId} placed. Total: ₱${total.toFixed(2)}`]);
        }

        await conn.commit();
        logger.info(`Order #${orderId} created`);

        res.status(201).json({
            message: 'Order created.',
            order_id: orderId,
            subtotal, delivery_fee: fee, total_amount: total,
            items: details
        });
    } catch (err) {
        await conn.rollback();
        next(err);
    } finally {
        conn.release();
    }
};

// ---------- GET ALL ORDERS ----------
exports.getAllOrders = async (req, res, next) => {
    try {
        const { status, search, date } = req.query;
        let sql = `
            SELECT o.order_id, o.driver_id, o.status, o.order_type, o.total_amount, o.subtotal,
                   o.delivery_fee, COALESCE(pay.payment_status, 'Pending') AS payment_status,
                   o.time_slot, o.delivery_scheduled_at,
                   o.delivery_notes, o.created_at,
                   c.customer_id, cu.user_id AS customer_user_id,
                   cu.full_name AS customer_name, cu.phone_number AS contact_number,
                   c.address, c.barangay, duser.full_name AS driver_name,
                   (SELECT GROUP_CONCAT(CONCAT(oi.quantity, ' x ', p.product_name) SEPARATOR ', ')
                    FROM order_items oi
                    JOIN products p ON oi.product_id = p.product_id
                    WHERE oi.order_id = o.order_id) AS items
            FROM orders o
            JOIN customers c ON o.customer_id = c.customer_id
            JOIN users cu ON c.user_id = cu.user_id
            LEFT JOIN users duser ON o.driver_id = duser.user_id
            LEFT JOIN payments pay ON pay.order_id = o.order_id
            WHERE 1=1
        `;
        const params = [];
        if (status) { sql += ' AND o.status = ?'; params.push(status); }
        if (date === 'today') sql += ' AND DATE(o.created_at) = CURDATE()';
        else if (date === 'week') sql += ' AND YEARWEEK(o.created_at) = YEARWEEK(CURDATE())';
        else if (date === 'month') sql += ' AND MONTH(o.created_at) = MONTH(CURDATE())';
        if (search) {
            sql += ' AND (cu.full_name LIKE ? OR o.order_id = ? OR cu.phone_number LIKE ?)';
            params.push(`%${search}%`, search, `%${search}%`);
        }
        sql += ' ORDER BY o.created_at DESC LIMIT 500';
        const [rows] = await db.query(sql, params);
        res.json(rows);
    } catch (err) { next(err); }
};

// ---------- GET CUSTOMER ORDERS ----------
exports.getCustomerOrders = async (req, res, next) => {
    try {
        const { customerId } = req.params;
        if (req.user.role === 'customer') {
            const [customers] = await db.query(
                'SELECT customer_id FROM customers WHERE user_id = ?',
                [req.user.user_id]
            );
            if (!customers.length || Number(customers[0].customer_id) !== Number(customerId)) {
                return res.status(403).json({ error: 'You may only view your own orders.' });
            }
        }
        const [orders] = await db.query(
            `SELECT o.order_id, o.status, o.order_type, o.total_amount, o.subtotal,
                    o.delivery_fee, COALESCE(pay.payment_status, 'Pending') AS payment_status,
                    o.time_slot, o.delivery_scheduled_at,
                    o.delivery_notes, o.created_at, o.updated_at,
                    (SELECT GROUP_CONCAT(CONCAT(oi.quantity, ' x ', p.product_name) SEPARATOR ', ')
                     FROM order_items oi
                     JOIN products p ON oi.product_id = p.product_id
                     WHERE oi.order_id = o.order_id) AS items
             FROM orders o
             LEFT JOIN payments pay ON pay.order_id = o.order_id
             WHERE o.customer_id = ?
             ORDER BY o.created_at DESC`, [customerId]);

        const [stats] = await db.query(
            `SELECT 
                COUNT(*) AS total_orders,
                COALESCE(SUM(total_amount), 0) AS total_spent,
                COALESCE(SUM(CASE WHEN status = 'Delivered' THEN 1 ELSE 0 END), 0) AS delivered_count,
                (SELECT COALESCE(SUM(oi.quantity), 0)
                 FROM order_items oi
                 JOIN orders o2 ON oi.order_id = o2.order_id
                 WHERE o2.customer_id = ?) AS total_bottles
             FROM orders WHERE customer_id = ?`, [customerId, customerId]);

        res.json({ orders, stats: stats[0] });
    } catch (err) { next(err); }
};

// ---------- GET ORDER BY ID ----------
exports.getOrderById = async (req, res, next) => {
    try {
        const { order_id } = req.params;
        const [orders] = await db.query(
            `SELECT o.*, cu.full_name AS customer_name, cu.phone_number AS contact_number,
                    COALESCE(pay.payment_status, 'Pending') AS payment_status,
                    c.address, c.barangay,
                    u.full_name AS driver_name, u.phone_number AS driver_phone,
                    s.station_name, s.phone_number AS station_contact
             FROM orders o
             JOIN customers c ON o.customer_id = c.customer_id
             JOIN users cu ON c.user_id = cu.user_id
             LEFT JOIN users u ON o.driver_id = u.user_id
             LEFT JOIN payments pay ON pay.order_id = o.order_id
             LEFT JOIN stations s ON s.station_id = 1
             WHERE o.order_id = ?`, [order_id]);

        if (!orders.length) return res.status(404).json({ error: 'Order not found.' });
        if (req.user.role === 'customer') {
            const [customer] = await db.query(
                'SELECT customer_id FROM customers WHERE user_id = ?',
                [req.user.user_id]
            );
            if (!customer.length || Number(customer[0].customer_id) !== Number(orders[0].customer_id)) {
                return res.status(403).json({ error: 'You may only view your own orders.' });
            }
        }

        const [items] = await db.query(
            `SELECT oi.*, p.product_name, p.unit_label AS unit_type
             FROM order_items oi
             JOIN products p ON oi.product_id = p.product_id
             WHERE oi.order_id = ?`, [order_id]);

        const [delivery] = await db.query('SELECT * FROM deliveries WHERE order_id = ?', [order_id]);
        res.json({ ...orders[0], items, delivery: delivery[0] || null });
    } catch (err) { next(err); }
};

// ---------- UPDATE ORDER STATUS ----------
exports.updateOrderStatus = async (req, res, next) => {
    try {
        const { order_id } = req.params;
        const { status, driver_id, cancelled_reason } = req.body;

        const [existing] = await db.query('SELECT * FROM orders WHERE order_id = ?', [order_id]);
        if (!existing.length) return res.status(404).json({ error: 'Order not found.' });

        await db.query(
            `UPDATE orders SET status = ?, driver_id = COALESCE(?, driver_id),
                    cancelled_reason = COALESCE(?, cancelled_reason)
             WHERE order_id = ?`,
            [status, driver_id || null, cancelled_reason || null, order_id]);

        if (status === 'Out for Delivery' && driver_id) {
            await db.query(
                `UPDATE deliveries 
                 SET driver_id = ?, assigned_at = NOW(), checkpoint_picked_up = NOW()
                 WHERE order_id = ?`, [driver_id, order_id]);
        }
        if (status === 'Delivered') {
            await db.query('UPDATE deliveries SET delivered_at = NOW(), delivery_status = ? WHERE order_id = ?', ['Delivered', order_id]);
            await db.query(
                `INSERT INTO payments (order_id, amount, payment_method, payment_status, paid_at)
                 VALUES (?, ?, 'Cash', 'Paid', NOW())
                 ON DUPLICATE KEY UPDATE payment_status = 'Paid', paid_at = NOW()`,
                [order_id, existing[0].total_amount]);
        }

        const [custUser] = await db.query(
            `SELECT c.user_id FROM customers c
             JOIN orders o ON c.customer_id = o.customer_id
             WHERE o.order_id = ?`, [order_id]);
        if (custUser.length) {
            await db.query(
                `INSERT INTO notifications (user_id, notification_type, title, message)
                 VALUES (?, 'order_status', ?, ?)`,
                [custUser[0].user_id, `Order #${order_id} ${status}`,
                 `Your order is now: ${status}`]);
        }
        res.json({ message: `Order updated to ${status}.` });
    } catch (err) { next(err); }
};

// ---------- TODAY SUMMARY ----------
exports.getTodaySummary = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT COUNT(*) AS total_orders,
                   COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN total_amount ELSE 0 END), 0) AS total_sales
            FROM orders
            WHERE DATE(created_at) = CURDATE()
        `);
        res.json(rows[0]);
    } catch (err) { next(err); }
};

// ---------- CANCEL ORDER ----------
exports.cancelOrder = async (req, res, next) => {
    try {
        const { order_id } = req.params;
        const { reason } = req.body;
        const [order] = await db.query('SELECT * FROM orders WHERE order_id = ?', [order_id]);
        if (!order.length) return res.status(404).json({ error: 'Order not found.' });
        if (req.user.role === 'customer') {
            const [customer] = await db.query(
                'SELECT customer_id FROM customers WHERE user_id = ?',
                [req.user.user_id]
            );
            if (!customer.length || Number(customer[0].customer_id) !== Number(order[0].customer_id)) {
                return res.status(403).json({ error: 'You may only cancel your own orders.' });
            }
        }
        if (['Delivered', 'Cancelled'].includes(order[0].status)) {
            return res.status(400).json({ error: 'Cannot cancel completed order.' });
        }
        await db.query(
            `UPDATE orders SET status = 'Cancelled', cancelled_reason = ? WHERE order_id = ?`,
            [reason || 'Cancelled by user', order_id]);
        res.json({ message: 'Order cancelled.' });
    } catch (err) { next(err); }
};