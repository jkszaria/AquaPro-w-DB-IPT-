// ============================================================
// AquaPro - Report Controller
// ============================================================
const db = require('../config/database');
const logger = require('../utils/logger');

// ---------- SUMMARY ----------
exports.getSummary = async (req, res, next) => {
    try {
        const period = req.query.period || '7days';
        let dateFilter = 'DATE(o.created_at) >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)';
        if (period === '30days') dateFilter = 'DATE(o.created_at) >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)';
        else if (period === 'month') dateFilter = 'MONTH(o.created_at) = MONTH(CURDATE()) AND YEAR(o.created_at) = YEAR(CURDATE())';
        else if (period === 'today') dateFilter = 'DATE(o.created_at) = CURDATE()';

        const [rows] = await db.query(`
            SELECT 
                COUNT(DISTINCT o.order_id) AS total_orders,
                COALESCE(SUM(o.total_amount), 0) AS total_revenue,
                COUNT(DISTINCT o.customer_id) AS active_customers,
                ROUND((SUM(CASE WHEN o.status = 'Delivered' THEN 1 ELSE 0 END) * 100.0)
                    / NULLIF(COUNT(*), 0), 0) AS delivery_rate,
                COALESCE(AVG(o.total_amount), 0) AS average_order_value
            FROM orders o
            WHERE ${dateFilter}
        `);
        res.json(rows[0]);
    } catch (err) { next(err); }
};

// ---------- DAILY SALES ----------
exports.getDailySales = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT DATE(created_at) AS date, DAYNAME(created_at) AS day_name,
                   COUNT(*) AS orders, COALESCE(SUM(total_amount), 0) AS sales
            FROM orders
            WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
              AND status != 'Cancelled'
            GROUP BY DATE(created_at)
            ORDER BY date ASC
        `);
        res.json(rows);
    } catch (err) { next(err); }
};

// ---------- MONTHLY SALES ----------
exports.getMonthlySales = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT DATE_FORMAT(created_at, '%Y-%m') AS month_key,
                   DATE_FORMAT(created_at, '%b') AS month_name,
                   COUNT(*) AS orders, COALESCE(SUM(total_amount), 0) AS sales
            FROM orders
            WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
              AND status != 'Cancelled'
            GROUP BY month_key ORDER BY month_key ASC
        `);
        res.json(rows);
    } catch (err) { next(err); }
};

// ---------- TOP PRODUCTS ----------
exports.getTopProducts = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT p.product_id, p.product_name, p.unit_label AS unit_type,
                   SUM(oi.quantity) AS qty_sold, SUM(oi.subtotal) AS revenue
            FROM order_items oi
            JOIN products p ON oi.product_id = p.product_id
            JOIN orders o ON oi.order_id = o.order_id
            WHERE o.status = 'Delivered'
            GROUP BY p.product_id
            ORDER BY qty_sold DESC LIMIT 10
        `);
        res.json(rows);
    } catch (err) { next(err); }
};

// ---------- DRIVER PERFORMANCE ----------
exports.getDriverPerformance = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT u.user_id, u.full_name, u.phone_number,
                COUNT(o.order_id) AS total_deliveries,
                SUM(CASE WHEN o.status = 'Delivered' THEN 1 ELSE 0 END) AS completed,
                COALESCE(SUM(CASE WHEN o.status = 'Delivered' THEN o.total_amount ELSE 0 END), 0) AS total_sales,
                ROUND(SUM(CASE WHEN o.status = 'Delivered' THEN 1 ELSE 0 END) * 100.0
                    / NULLIF(COUNT(o.order_id), 0), 0) AS completion_rate
            FROM users u
            LEFT JOIN orders o ON u.user_id = o.driver_id
            JOIN roles r ON u.role_id = r.role_id
            WHERE r.role_name = 'driver'
            GROUP BY u.user_id
            ORDER BY total_deliveries DESC
        `);
        res.json(rows);
    } catch (err) { next(err); }
};

// ---------- CUSTOMER GROWTH ----------
exports.getCustomerGrowth = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT DATE_FORMAT(created_at, '%Y-%m') AS month_key,
                   DATE_FORMAT(created_at, '%b') AS month_name,
                   COUNT(*) AS new_customers
            FROM users
            WHERE role_id = 4 AND created_at >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
            GROUP BY month_key ORDER BY month_key ASC
        `);
        res.json(rows);
    } catch (err) { next(err); }
};

// ---------- ORDER STATUS BREAKDOWN ----------
exports.getOrderStatusBreakdown = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT 
                SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending,
                SUM(CASE WHEN status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed,
                SUM(CASE WHEN status = 'Out for Delivery' THEN 1 ELSE 0 END) AS out_for_delivery,
                SUM(CASE WHEN status = 'Delivered' THEN 1 ELSE 0 END) AS delivered,
                SUM(CASE WHEN status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled
            FROM orders WHERE DATE(created_at) = CURDATE()
        `);
        res.json(rows[0]);
    } catch (err) { next(err); }
};

// ---------- TOP CUSTOMERS ----------
exports.getTopCustomers = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT c.customer_id, u.full_name, u.email,
                   COUNT(o.order_id) AS total_orders,
                   COALESCE(SUM(CASE WHEN o.status = 'Delivered' THEN o.total_amount ELSE 0 END), 0) AS total_spent
            FROM customers c
            JOIN users u ON c.user_id = u.user_id
            LEFT JOIN orders o ON o.customer_id = c.customer_id
            GROUP BY c.customer_id, u.full_name, u.email
            ORDER BY total_spent DESC
            LIMIT 10
        `);
        res.json(rows);
    } catch (err) { next(err); }
};

// ---------- GENERATE PERIODIC REPORT ----------
exports.generatePeriodicReport = async (req, res, next) => {
    try {
        const period = req.body.period || 'monthly';
        const now = new Date();
        let startDate, endDate;

        switch (period) {
            case 'daily': startDate = endDate = now.toISOString().split('T')[0]; break;
            case 'weekly':
                startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
                endDate = now.toISOString().split('T')[0]; break;
            case 'monthly':
                startDate = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0];
                endDate = now.toISOString().split('T')[0]; break;
            case 'quarterly':
                const q = Math.floor(now.getMonth() / 3);
                startDate = new Date(now.getFullYear(), q * 3, 1).toISOString().split('T')[0];
                endDate = now.toISOString().split('T')[0]; break;
            case 'yearly':
                startDate = new Date(now.getFullYear(), 0, 1).toISOString().split('T')[0];
                endDate = now.toISOString().split('T')[0]; break;
            default: return res.status(400).json({ error: 'Invalid period.' });
        }

        const [result] = await db.query(`
            SELECT COUNT(*) AS total_orders,
                   COALESCE(SUM(total_amount), 0) AS total_sales,
                   COALESCE(AVG(total_amount), 0) AS average_order_value
            FROM orders
            WHERE DATE(created_at) BETWEEN ? AND ? AND status = 'Delivered'
        `, [startDate, endDate]);

        res.json({
            period, start_date: startDate, end_date: endDate,
            generated_by: req.user.user_id,
            summary: result[0]
        });
    } catch (err) { next(err); }
};