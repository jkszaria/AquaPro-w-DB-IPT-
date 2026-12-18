const db = require('../config/database');
const logger = require('../utils/logger');
const { generateContainerCode } = require('../utils/helpers');

exports.getInventorySummary = async (req, res, next) => {
    try {
        const [[containers]] = await db.query(`
            SELECT COUNT(*) AS total,
                   SUM(status = 'Available') AS in_stock,
                   SUM(status = 'With Customer') AS with_customer,
                   SUM(status = 'In Delivery') AS with_driver,
                   SUM(status = 'Needs Cleaning') AS damaged,
                   SUM(status = 'Retired') AS lost
            FROM containers
        `);
        const [[water]] = await db.query(`
            SELECT COALESCE(SUM(water_stock_level), 0) AS total_water
            FROM inventory
        `);
        res.json({ containers, water });
    } catch (err) {
        next(err);
    }
};

exports.getAllContainers = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT c.container_id, c.container_code,
                   CASE
                       WHEN c.size_liters < 15 THEN 'Slim'
                       WHEN c.size_liters >= 19 THEN 'Round'
                       ELSE '5-Gallon'
                   END AS type,
                   CASE c.status
                       WHEN 'Available' THEN 'In Stock'
                       WHEN 'In Delivery' THEN 'With Driver'
                       WHEN 'Needs Cleaning' THEN 'Damaged'
                       WHEN 'Retired' THEN 'Lost'
                       ELSE c.status
                   END AS status,
                   (SELECT MAX(ct.created_at) FROM container_transactions ct
                    WHERE ct.container_id = c.container_id) AS last_movement,
                   c.created_at, u.full_name AS customer_name,
                   duser.full_name AS driver_name
            FROM containers c
            LEFT JOIN customers cu ON cu.customer_id = c.customer_id
            LEFT JOIN users u ON u.user_id = cu.user_id
            LEFT JOIN deliveries d ON d.order_id = (
                SELECT ct.order_id FROM container_transactions ct
                WHERE ct.container_id = c.container_id AND ct.order_id IS NOT NULL
                ORDER BY ct.created_at DESC LIMIT 1
            )
            LEFT JOIN users duser ON duser.user_id = d.driver_id
            ORDER BY c.container_id ASC
        `);
        res.json(rows);
    } catch (err) {
        next(err);
    }
};

exports.addContainer = async (req, res, next) => {
    try {
        const containerType = String(req.body.type || '').trim();
        if (!['Slim', 'Round', '5-Gallon'].includes(containerType)) {
            return res.status(400).json({ error: 'Type must be Slim, Round, or 5-Gallon.' });
        }
        const code = req.body.container_code || generateContainerCode();
        const sizeLiters = containerType === 'Slim' ? 11.3 : containerType === 'Round' ? 20 : 18.9;
        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();
            const [result] = await conn.query(
                `INSERT INTO containers (container_code, status, size_liters)
                 VALUES (?, 'Available', ?)`,
                [code, sizeLiters]
            );
            await conn.query(
                `INSERT INTO container_transactions (container_id, transaction_type)
                 VALUES (?, 'added')`,
                [result.insertId]
            );
            await conn.commit();
            logger.info(`Container ${code} added`);
            res.status(201).json({
                message: 'Container logged.',
                container_id: result.insertId,
                container_code: code
            });
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
    } catch (err) {
        next(err);
    }
};

exports.recordReturn = async (req, res, next) => {
    try {
        const containerCode = String(req.body.container_code || '').trim();
        if (!containerCode) {
            return res.status(400).json({ error: 'Container code required.' });
        }
        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();
            const [rows] = await conn.query(
                'SELECT container_id, status FROM containers WHERE container_code = ? FOR UPDATE',
                [containerCode]
            );
            if (!rows.length) {
                await conn.rollback();
                return res.status(404).json({ error: 'Container not found.' });
            }
            if (rows[0].status === 'Retired') {
                await conn.rollback();
                return res.status(409).json({ error: 'A retired container cannot be returned to stock.' });
            }
            await conn.query(
                `UPDATE containers SET status = 'Available', customer_id = NULL
                 WHERE container_id = ?`,
                [rows[0].container_id]
            );
            await conn.query(
                `INSERT INTO container_transactions
                    (container_id, customer_id, order_id, transaction_type)
                 VALUES (?, NULL, ?, 'returned')`,
                [rows[0].container_id, req.body.order_id || null]
            );
            await conn.commit();
            res.json({ message: 'Container returned.' });
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
    } catch (err) {
        next(err);
    }
};

exports.reportContainerIssue = async (req, res, next) => {
    try {
        const containerCode = String(req.body.container_code || '').trim();
        const issueType = String(req.body.issue_type || '').toLowerCase();
        if (!containerCode || !['damaged', 'lost'].includes(issueType)) {
            return res.status(400).json({ error: 'Container code and a valid issue type are required.' });
        }
        const newStatus = issueType === 'damaged' ? 'Needs Cleaning' : 'Retired';
        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();
            const [rows] = await conn.query(
                'SELECT container_id FROM containers WHERE container_code = ? FOR UPDATE',
                [containerCode]
            );
            if (!rows.length) {
                await conn.rollback();
                return res.status(404).json({ error: 'Container not found.' });
            }
            await conn.query('UPDATE containers SET status = ? WHERE container_id = ?', [newStatus, rows[0].container_id]);
            await conn.query(
                `INSERT INTO container_transactions (container_id, transaction_type)
                 VALUES (?, ?)`,
                [rows[0].container_id, issueType]
            );
            await conn.commit();
            res.json({ message: `Container marked ${issueType}.` });
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
    } catch (err) {
        next(err);
    }
};

exports.checkLowStock = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT p.product_id, p.product_name, p.unit_label AS unit_type,
                   i.water_stock_level, i.low_stock_threshold
            FROM inventory i
            JOIN products p ON i.product_id = p.product_id
            WHERE i.water_stock_level <= i.low_stock_threshold
            ORDER BY i.water_stock_level ASC
        `);
        res.json({ has_alert: rows.length > 0, low_stock: rows });
    } catch (err) {
        next(err);
    }
};

exports.updateWaterStock = async (req, res, next) => {
    try {
        const productId = Number(req.body.product_id);
        const stock = Number(req.body.water_stock_level);
        if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(stock) || stock < 0) {
            return res.status(400).json({ error: 'A valid product and non-negative whole-number stock level are required.' });
        }
        const [result] = await db.query(
            'UPDATE inventory SET water_stock_level = ? WHERE product_id = ?',
            [stock, productId]
        );
        if (!result.affectedRows) {
            const [products] = await db.query('SELECT product_id FROM inventory WHERE product_id = ?', [productId]);
            if (!products.length) return res.status(404).json({ error: 'Inventory record not found.' });
        }
        res.json({ message: 'Stock updated.' });
    } catch (err) {
        next(err);
    }
};
