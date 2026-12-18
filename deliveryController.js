// ============================================================
// AquaPro - Delivery Controller
// ============================================================
const db = require('../config/database');
const logger = require('../utils/logger');

// ---------- PENDING DELIVERIES ----------
exports.getPendingDeliveries = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT o.order_id, o.status, o.time_slot, o.delivery_scheduled_at,
                   o.total_amount, o.created_at,
                   c.customer_id, cu.full_name AS customer_name, cu.phone_number AS contact_number,
                   c.address, c.barangay,
                   (SELECT GROUP_CONCAT(CONCAT(oi.quantity, ' x ', p.product_name) SEPARATOR ', ')
                    FROM order_items oi
                    JOIN products p ON oi.product_id = p.product_id
                    WHERE oi.order_id = o.order_id) AS items
            FROM orders o
            JOIN customers c ON o.customer_id = c.customer_id
            JOIN users cu ON c.user_id = cu.user_id
            WHERE o.status IN ('Pending', 'Confirmed') AND o.driver_id IS NULL
            ORDER BY o.delivery_scheduled_at ASC
        `);
        res.json(rows);
    } catch (err) { next(err); }
};

// ---------- DRIVER'S DELIVERIES ----------
exports.getDriverDeliveries = async (req, res, next) => {
    try {
        const { driverId } = req.params;
        if (req.user.role === 'driver' && Number(req.user.user_id) !== Number(driverId)) {
            return res.status(403).json({ error: 'Drivers may only view their own deliveries.' });
        }
        const [rows] = await db.query(`
            SELECT o.order_id, o.status, o.time_slot, o.delivery_scheduled_at,
                   o.total_amount, o.delivery_notes,
                   COALESCE(pay.payment_status, 'Pending') AS payment_status,
                   c.customer_id, cu.full_name AS customer_name, cu.phone_number AS contact_number,
                   c.address, c.barangay,
                   d.delivery_id, d.assigned_at,
                   d.checkpoint_picked_up, d.checkpoint_en_route,
                   d.checkpoint_at_location, d.delivered_at, d.delivery_notes,
                   (SELECT GROUP_CONCAT(CONCAT(oi.quantity, ' x ', p.product_name) SEPARATOR ', ')
                    FROM order_items oi
                    JOIN products p ON oi.product_id = p.product_id
                    WHERE oi.order_id = o.order_id) AS items
            FROM orders o
            JOIN customers c ON o.customer_id = c.customer_id
            JOIN users cu ON c.user_id = cu.user_id
            JOIN deliveries d ON o.order_id = d.order_id
            LEFT JOIN payments pay ON pay.order_id = o.order_id
            WHERE o.driver_id = ? AND o.status IN ('Out for Delivery', 'Delivered')
            ORDER BY d.delivered_at IS NULL DESC, d.assigned_at ASC
        `, [driverId]);
        res.json(rows);
    } catch (err) { next(err); }
};

// ---------- ASSIGN DRIVER ----------
exports.assignDriver = async (req, res, next) => {
    try {
        const { order_id, driver_id } = req.body;
        const [order] = await db.query('SELECT * FROM orders WHERE order_id = ?', [order_id]);
        if (!order.length) return res.status(404).json({ error: 'Order not found.' });

        const [driver] = await db.query(
            `SELECT u.user_id, u.full_name FROM users u
             JOIN roles r ON u.role_id = r.role_id
             WHERE u.user_id = ? AND r.role_name = 'driver' AND u.is_active = TRUE`,
            [driver_id]);
        if (!driver.length) return res.status(404).json({ error: 'Driver not found.' });

        if (['Delivered', 'Cancelled'].includes(order[0].status)) {
            return res.status(409).json({ error: 'Completed or cancelled orders cannot be assigned.' });
        }
        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();
            await conn.query(
                `UPDATE orders SET driver_id = ?, status = 'Out for Delivery', staff_id = ?
                 WHERE order_id = ?`,
                [driver_id, req.user.user_id, order_id]);
            await conn.query(
                `INSERT INTO deliveries (order_id, driver_id, delivery_status, assigned_at)
                 VALUES (?, ?, 'Assigned', NOW())
                 ON DUPLICATE KEY UPDATE driver_id = VALUES(driver_id),
                     delivery_status = 'Assigned', assigned_at = NOW()`,
                [order_id, driver_id]);
            await conn.query(
                `INSERT INTO notifications (user_id, notification_type, title, message)
                 VALUES (?, 'delivery_update', 'New Delivery', ?)`,
                [driver_id, `Order #${order_id} assigned to you.`]);
            await conn.commit();
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }

        logger.info(`Order #${order_id} → driver ${driver[0].full_name}`);
        res.json({ message: `Assigned to ${driver[0].full_name}.` });
    } catch (err) { next(err); }
};

// ---------- UPDATE CHECKPOINT ----------
exports.updateCheckpoint = async (req, res, next) => {
    try {
        const { order_id } = req.params;
        const { checkpoint, notes } = req.body;
        const valid = ['picked_up', 'en_route', 'at_location', 'delivered'];
        if (!valid.includes(checkpoint)) return res.status(400).json({ error: 'Invalid checkpoint.' });

        const colMap = {
            picked_up:   'checkpoint_picked_up',
            en_route:    'checkpoint_en_route',
            at_location: 'checkpoint_at_location',
            delivered:   'delivered_at'
        };

        const [assigned] = await db.query(
            `SELECT delivery_id, checkpoint_picked_up, checkpoint_en_route,
                    checkpoint_at_location, delivered_at
             FROM deliveries WHERE order_id = ? AND driver_id = ?`,
            [order_id, req.user.user_id]
        );
        if (!assigned.length) return res.status(404).json({ error: 'Assigned delivery not found.' });
        const delivery = assigned[0];
        const prerequisites = {
            picked_up: null,
            en_route: delivery.checkpoint_picked_up,
            at_location: delivery.checkpoint_en_route,
            delivered: delivery.checkpoint_at_location
        };
        if (delivery.delivered_at) {
            return res.status(409).json({ error: 'This delivery is already completed.' });
        }
        if (prerequisites[checkpoint] && delivery[colMap[checkpoint]]) {
            return res.status(409).json({ error: 'This checkpoint has already been recorded.' });
        }
        if (checkpoint !== 'picked_up' && !prerequisites[checkpoint]) {
            return res.status(409).json({ error: 'Complete the previous checkpoint first.' });
        }
        if (checkpoint === 'picked_up' && delivery.checkpoint_picked_up) {
            return res.status(409).json({ error: 'This checkpoint has already been recorded.' });
        }
        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();
            const [result] = await conn.query(
                `UPDATE deliveries SET ${colMap[checkpoint]} = NOW(),
                        delivery_status = ?, delivery_notes = COALESCE(?, delivery_notes)
                 WHERE order_id = ? AND driver_id = ?`,
                [
                    checkpoint === 'delivered' ? 'Delivered' : 'Out for Delivery',
                    notes || null,
                    order_id,
                    req.user.user_id
                ]);
            if (!result.affectedRows) {
                await conn.rollback();
                return res.status(404).json({ error: 'Assigned delivery not found.' });
            }

            if (checkpoint === 'delivered') {
                const [[order]] = await conn.query(
                    'SELECT total_amount FROM orders WHERE order_id = ?',
                    [order_id]
                );
                await conn.query(
                    `UPDATE orders SET status = 'Delivered', payment_status = 'Paid',
                            payment_received_at = NOW()
                     WHERE order_id = ?`, [order_id]);
                await conn.query(
                    `INSERT INTO payments (order_id, amount, payment_method, payment_status, paid_at)
                     VALUES (?, ?, 'Cash', 'Paid', NOW())
                     ON DUPLICATE KEY UPDATE payment_status = 'Paid', paid_at = NOW()`,
                    [order_id, order.total_amount]);

                const [custUser] = await conn.query(
                    `SELECT c.user_id FROM customers c
                     JOIN orders o ON c.customer_id = o.customer_id
                     WHERE o.order_id = ?`, [order_id]);
                if (custUser.length) {
                    await conn.query(
                        `INSERT INTO notifications (user_id, notification_type, title, message)
                         VALUES (?, 'delivery_update', 'Order Delivered', ?)`,
                        [custUser[0].user_id, `Order #${order_id} delivered.`]);
                }
            }
            await conn.commit();
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
        res.json({ message: `Checkpoint '${checkpoint}' recorded.` });
    } catch (err) { next(err); }
};

// ---------- TRACKING ----------
exports.getTracking = async (req, res, next) => {
    try {
        const { order_id } = req.params;
        const [rows] = await db.query(`
            SELECT o.order_id, o.status, o.total_amount, o.subtotal, o.delivery_fee,
                   c.customer_id,
                   o.delivery_scheduled_at, o.time_slot,
                   o.created_at AS order_placed_at,
                   cu.full_name AS customer_name, c.address, c.barangay,
                   cu.phone_number AS contact_number,
                   u.full_name AS driver_name, u.phone_number AS driver_phone,
                   s.station_name, s.phone_number AS station_contact,
                   d.checkpoint_picked_up, d.checkpoint_en_route,
                   d.checkpoint_at_location, d.delivered_at,
                   COALESCE(pay.payment_status, 'Pending') AS payment_status
            FROM orders o
            JOIN customers c ON o.customer_id = c.customer_id
            JOIN users cu ON c.user_id = cu.user_id
            JOIN deliveries d ON o.order_id = d.order_id
            LEFT JOIN users u ON o.driver_id = u.user_id
            LEFT JOIN stations s ON s.station_id = 1
            LEFT JOIN payments pay ON pay.order_id = o.order_id
            WHERE o.order_id = ?
        `, [order_id]);

        if (!rows.length) return res.status(404).json({ error: 'Order not found.' });
        if (req.user.role === 'customer') {
            const [customer] = await db.query(
                'SELECT customer_id FROM customers WHERE user_id = ?',
                [req.user.user_id]
            );
            if (!customer.length || Number(customer[0].customer_id) !== Number(rows[0].customer_id)) {
                return res.status(403).json({ error: 'You may only track your own orders.' });
            }
        }

        const [items] = await db.query(`
            SELECT oi.quantity, oi.unit_price, oi.subtotal, p.product_name, p.unit_label AS unit_type
            FROM order_items oi
            JOIN products p ON oi.product_id = p.product_id
            WHERE oi.order_id = ?
        `, [order_id]);

        const [[payment]] = await db.query(
            'SELECT payment_status FROM payments WHERE order_id = ? LIMIT 1',
            [order_id]
        );
        res.json({ ...rows[0], payment_status: payment?.payment_status || 'Pending', items });
    } catch (err) { next(err); }
};

// ---------- LIST ALL DRIVERS ----------
exports.getAllDrivers = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT 
                u.user_id, u.full_name, u.phone_number, u.is_active, u.email,
                (SELECT COUNT(*) FROM orders WHERE driver_id = u.user_id AND DATE(created_at) = CURDATE()) AS today_total,
                (SELECT COUNT(*) FROM orders WHERE driver_id = u.user_id AND status = 'Delivered' AND DATE(created_at) = CURDATE()) AS today_completed,
                (SELECT COUNT(*) FROM orders WHERE driver_id = u.user_id AND status = 'Out for Delivery') AS active_orders,
                (SELECT COUNT(*) FROM orders WHERE driver_id = u.user_id AND status = 'Delivered') AS total_completed,
                (SELECT COUNT(*) FROM orders WHERE driver_id = u.user_id) AS total_orders
            FROM users u
            JOIN roles r ON u.role_id = r.role_id
            WHERE r.role_name = 'driver'
            ORDER BY u.is_active DESC, u.full_name ASC
        `);
        res.json(rows.map(d => ({
            ...d,
            completion_rate: d.total_orders > 0 ? Math.round((d.total_completed / d.total_orders) * 100) : 0
        })));
    } catch (err) { next(err); }
};

// ---------- UPLOAD PROOF ----------
exports.uploadProof = async (req, res, next) => {
    try {
        const { order_id } = req.params;
        if (!req.file) return res.status(400).json({ error: 'No photo uploaded.' });

        const [delivery] = await db.query(
            'SELECT delivery_id FROM deliveries WHERE order_id = ? AND driver_id = ?',
            [order_id, req.user.user_id]);
        if (!delivery.length) return res.status(404).json({ error: 'Delivery not found.' });

        const path = `/uploads/proof/${req.file.filename}`;
        await db.query(
            'UPDATE deliveries SET proof_photo = ? WHERE delivery_id = ?',
            [path, delivery[0].delivery_id]);

        res.json({ message: 'Proof uploaded.', path });
    } catch (err) { next(err); }
};