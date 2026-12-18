// ============================================================
// AquaPro - Issue Controller
// ============================================================
const db = require('../config/database');
const logger = require('../utils/logger');

// ---------- REPORT ISSUE ----------
exports.reportIssue = async (req, res, next) => {
    try {
        const { order_id, issue_type, subject, description } = req.body;
        const [customer] = await db.query(
            'SELECT customer_id FROM customers WHERE user_id = ?', [req.user.user_id]);
        if (!customer.length) return res.status(404).json({ error: 'Customer not found.' });

        if (order_id) {
            const [orders] = await db.query(
                'SELECT order_id FROM orders WHERE order_id = ? AND customer_id = ?',
                [order_id, customer[0].customer_id]
            );
            if (!orders.length) {
                return res.status(404).json({ error: 'Order not found for this customer.' });
            }
        }

        const reportDescription = [
            issue_type && `Type: ${issue_type}`,
            subject && `Subject: ${subject}`,
            description
        ].filter(Boolean).join('\n');

        const [result] = await db.query(`
            INSERT INTO issue_reports (customer_id, order_id, description)
            VALUES (?, ?, ?)
        `, [customer[0].customer_id, order_id || null, reportDescription]);

        logger.info(`Issue #${result.insertId} reported by customer ${customer[0].customer_id}`);
        res.status(201).json({ message: 'Issue reported.', issue_id: result.insertId });
    } catch (err) { next(err); }
};

// ---------- LIST ALL ISSUES (admin) ----------
exports.getIssues = async (req, res, next) => {
    try {
        const { status } = req.query;
        let sql = `
            SELECT i.*, customer.full_name AS customer_name,
                   customer.phone_number AS customer_phone
            FROM issue_reports i
            LEFT JOIN customers c ON i.customer_id = c.customer_id
            LEFT JOIN users customer ON c.user_id = customer.user_id
            WHERE 1 = 1
        `;
        const params = [];
        if (status) { sql += ' AND i.status = ?'; params.push(status); }
        sql += ' ORDER BY i.created_at DESC';
        const [rows] = await db.query(sql, params);
        res.json(rows);
    } catch (err) { next(err); }
};

// ---------- MY ISSUES (customer) ----------
exports.getMyIssues = async (req, res, next) => {
    try {
        const [customer] = await db.query(
            'SELECT customer_id FROM customers WHERE user_id = ?', [req.user.user_id]);
        if (!customer.length) return res.status(404).json({ error: 'Customer not found.' });

        const [rows] = await db.query(
            'SELECT * FROM issue_reports WHERE customer_id = ? ORDER BY created_at DESC',
            [customer[0].customer_id]);
        res.json(rows);
    } catch (err) { next(err); }
};

// ---------- UPDATE ISSUE ----------
exports.updateIssueStatus = async (req, res, next) => {
    try {
        const { issue_id } = req.params;
        const { status, resolution_notes } = req.body;
        const [existing] = await db.query(
            'SELECT issue_id FROM issue_reports WHERE issue_id = ?',
            [issue_id]
        );
        if (!existing.length) return res.status(404).json({ error: 'Issue not found.' });

        if (resolution_notes) {
            await db.query(`
                UPDATE issue_reports
                SET status = ?, description = CONCAT(description, '\n\nResolution notes: ', ?)
                WHERE issue_id = ?
            `, [status, resolution_notes, issue_id]);
        } else {
            await db.query(
                'UPDATE issue_reports SET status = ? WHERE issue_id = ?',
                [status, issue_id]
            );
        }
        res.json({ message: 'Issue updated.' });
    } catch (err) { next(err); }
};