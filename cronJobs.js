// ============================================================
// AquaPro - Scheduled Jobs
// Matches thesis Section 3.9.2: "Auto-refill Automation"
// ============================================================
const cron = require('node-cron');
const db = require('../config/database');
const logger = require('./logger');

/**
 * Auto-Refill Generator — runs every day at 6:00 AM
 * Scans active order_preferences and generates orders for those due
 */
cron.schedule('0 6 * * *', async () => {
    logger.info('⏰ Auto-refill check running');
    try {
        const [prefs] = await db.query(`
            SELECT op.*, c.user_id AS customer_user_id, 
                   p.price_per_unit, p.product_name
            FROM order_preferences op
            JOIN customers c ON op.customer_id = c.customer_id
            JOIN products p ON op.product_id = p.product_id
            WHERE op.status = 'Active' 
              AND op.next_refill_date <= CURDATE()
        `);
        const [[feeSetting]] = await db.query(
            "SELECT setting_value FROM settings WHERE setting_key = 'delivery_fee' LIMIT 1"
        );
        const deliveryFee = Number(feeSetting?.setting_value ?? 20);

        for (const pref of prefs) {
            const conn = await db.getConnection();
            try {
                await conn.beginTransaction();
                const subtotal = pref.price_per_unit * pref.quantity;
                const total = subtotal + deliveryFee;

                // Create order
                const [orderRes] = await conn.query(`
                    INSERT INTO orders 
                    (customer_id, order_type, status, delivery_scheduled_at, time_slot,
                     subtotal, delivery_fee, total_amount, delivery_notes)
                    VALUES (?, 'auto-refill', 'Pending', CURDATE(),
                            'Morning (8:00 AM - 12:00 PM)', ?, ?, ?, 
                            'Auto-generated recurring order')
                `, [pref.customer_id, subtotal, deliveryFee, total]);

                const orderId = orderRes.insertId;

                // Order item
                await conn.query(`
                    INSERT INTO order_items 
                    (order_id, product_id, quantity, unit_price, subtotal)
                    VALUES (?, ?, ?, ?, ?)
                `, [orderId, pref.product_id, pref.quantity, 
                    pref.price_per_unit, subtotal]);

                // Create delivery record
                await conn.query(
                    `INSERT INTO deliveries (order_id) VALUES (?)`, 
                    [orderId]
                );

                // Notify customer
                await conn.query(`
                    INSERT INTO notifications 
                    (user_id, notification_type, title, message)
                    VALUES (?, 'auto_refill_reminder', 'Auto-Refill Created', ?)
                `, [pref.customer_user_id,
                    `Recurring ${pref.product_name} order #${orderId} created. Total: ₱${total.toFixed(2)}`]);

                // Advance next refill date
                const d = new Date(pref.next_refill_date);
                let daysToAdd = 7;
                if (pref.frequency === 'Daily') daysToAdd = 1;
                else if (pref.frequency === 'Every 2 Days') daysToAdd = 2;
                else if (pref.frequency === 'Biweekly') daysToAdd = 14;
                else if (pref.frequency === 'Monthly') daysToAdd = 30;
                d.setDate(d.getDate() + daysToAdd);

                await conn.query(`
                    UPDATE order_preferences 
                    SET next_refill_date = ?, 
                        total_refills = total_refills + 1
                    WHERE preference_id = ?
                `, [d.toISOString().split('T')[0], pref.preference_id]);

                await conn.commit();
                logger.info(`Auto-refill order #${orderId} created`);
            } catch (err) {
                await conn.rollback();
                logger.error(`Auto-refill failed: ${err.message}`);
            } finally {
                conn.release();
            }
        }
    } catch (error) {
        logger.error('Auto-refill job failed', { error: error.message });
    }
}, { timezone: 'Asia/Manila' });

/**
 * Low stock check — every 4 hours
 */
cron.schedule('0 */4 * * *', async () => {
    try {
        const [rows] = await db.query(`
            SELECT p.product_name, i.water_stock_level, i.low_stock_threshold
            FROM inventory i
            JOIN products p ON i.product_id = p.product_id
            WHERE i.water_stock_level <= i.low_stock_threshold
        `);
        
        for (const r of rows) {
            await db.query(`
                INSERT INTO notifications 
                (user_id, notification_type, title, message)
                VALUES (1, 'low_stock', 'Low Stock Alert', ?)
            `, [`${r.product_name}: only ${r.water_stock_level} units left`]);
        }
        
        if (rows.length) logger.warn(`Low stock on ${rows.length} product(s)`);
    } catch (err) { 
        logger.error('Low stock check failed', { error: err.message }); 
    }
}, { timezone: 'Asia/Manila' });

/**
 * Clean expired sessions — daily at midnight
 */
cron.schedule('0 0 * * *', async () => {
    try {
        const [result] = await db.query(
            'DELETE FROM sessions WHERE expires_at < NOW()'
        );
        if (result.affectedRows) {
            logger.info(`Cleaned ${result.affectedRows} expired sessions`);
        }
    } catch (err) { 
        logger.error('Session cleanup failed', { error: err.message }); 
    }
}, { timezone: 'Asia/Manila' });

logger.info('✅ Cron jobs registered');