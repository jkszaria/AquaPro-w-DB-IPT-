const db = require('../config/database');

const settingKeys = {
    delivery_fee: { min: 0, max: 100000 },
    low_stock_threshold: { min: 0, max: 1000000 }
};

exports.getSettings = async (req, res, next) => {
    try {
        const [[station]] = await db.query(
            'SELECT station_name, address, phone_number FROM stations ORDER BY station_id LIMIT 1'
        );
        const [rows] = await db.query(
            'SELECT setting_key, setting_value FROM settings WHERE setting_key IN (?, ?)',
            ['delivery_fee', 'low_stock_threshold']
        );
        const values = Object.fromEntries(rows.map(row => [row.setting_key, row.setting_value]));
        res.json({
            station_name: station?.station_name || '',
            station_address: station?.address || '',
            station_phone: station?.phone_number || '',
            delivery_fee: values.delivery_fee ?? '20.00',
            low_stock_threshold: values.low_stock_threshold ?? '10'
        });
    } catch (err) {
        next(err);
    }
};

exports.updateSettings = async (req, res, next) => {
    const { station_name, station_address, station_phone, delivery_fee, low_stock_threshold } = req.body;
    const updates = [
        ['delivery_fee', delivery_fee],
        ['low_stock_threshold', low_stock_threshold]
    ].filter(([, value]) => value !== undefined);

    for (const [key, value] of updates) {
        const bounds = settingKeys[key];
        const numericValue = Number(value);
        if (!Number.isFinite(numericValue) || numericValue < bounds.min || numericValue > bounds.max) {
            return res.status(400).json({ error: `${key} must be a valid non-negative number.` });
        }
    }

    if (station_name !== undefined && (typeof station_name !== 'string' || !station_name.trim())) {
        return res.status(400).json({ error: 'Station name cannot be empty.' });
    }
    if (station_address !== undefined && typeof station_address !== 'string') {
        return res.status(400).json({ error: 'Station address must be text.' });
    }
    if (station_phone !== undefined && typeof station_phone !== 'string') {
        return res.status(400).json({ error: 'Station phone must be text.' });
    }

    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        if (station_name !== undefined || station_address !== undefined || station_phone !== undefined) {
            await conn.query(
                `UPDATE stations
                 SET station_name = COALESCE(?, station_name),
                     address = COALESCE(?, address),
                     phone_number = COALESCE(?, phone_number)
                 WHERE station_id = (SELECT station_id FROM (SELECT station_id FROM stations ORDER BY station_id LIMIT 1) AS first_station)`,
                [
                    station_name === undefined ? null : station_name.trim(),
                    station_address === undefined ? null : station_address.trim(),
                    station_phone === undefined ? null : station_phone.trim()
                ]
            );
        }
        for (const [key, value] of updates) {
            await conn.query(
                `INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)
                 ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
                [key, String(Number(value))]
            );
            if (key === 'low_stock_threshold') {
                await conn.query(
                    'UPDATE inventory SET low_stock_threshold = ?',
                    [Number(value)]
                );
            }
        }
        await conn.commit();
        res.json({ message: 'Settings saved.' });
    } catch (err) {
        await conn.rollback();
        next(err);
    } finally {
        conn.release();
    }
};
