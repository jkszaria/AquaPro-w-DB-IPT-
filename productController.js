const db = require('../config/database');

exports.getProducts = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT product_id, product_name, description,
                   price_per_unit, unit_label
            FROM products
            WHERE status = 'Active'
            ORDER BY product_id
        `);
        const [[fee]] = await db.query(
            "SELECT setting_value FROM settings WHERE setting_key = 'delivery_fee' LIMIT 1"
        );
        res.json({ products: rows, delivery_fee: Number(fee?.setting_value ?? 20) });
    } catch (err) {
        next(err);
    }
};
