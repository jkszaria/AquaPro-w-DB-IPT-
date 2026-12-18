const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const mysql = require('mysql2/promise');
const mysqlFormat = require('mysql2');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const databaseName = process.env.DB_NAME || 'aquapro_db';
const databaseIdentifierPattern = /^[A-Za-z0-9_]+$/;
const tableNames = [
    'container_transactions',
    'activity_logs',
    'issue_reports',
    'quality_reports',
    'order_preferences',
    'notifications',
    'payments',
    'deliveries',
    'order_items',
    'orders',
    'containers',
    'inventory',
    'customers',
    'users',
    'roles',
    'stations',
    'products',
    'sessions',
    'settings',
    'calls',
    'suppliers'
];

const connectOptions = {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || ''
};

const insertUser = async (db, roleIds, passwordHash, user) => {
    const [result] = await db.query(
        `INSERT INTO users (role_id, full_name, email, phone_number, password_hash)
         VALUES (?, ?, ?, ?, ?)`,
        [roleIds[user.role], user.fullName, user.email, user.phone, passwordHash]
    );
    return result.insertId;
};

const seed = async () => {
    if (!databaseIdentifierPattern.test(databaseName)) {
        throw new Error('DB_NAME may contain only letters, numbers, and underscores.');
    }
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DESTRUCTIVE_SEED !== 'true') {
        throw new Error(
            'Seeding clears the configured database. Set ALLOW_DESTRUCTIVE_SEED=true only for an intentional production reset.'
        );
    }

    let bootstrapConnection;
    let db;

    try {
        bootstrapConnection = await mysql.createConnection(connectOptions);
        await bootstrapConnection.query(
            `CREATE DATABASE IF NOT EXISTS ${mysqlFormat.escapeId(databaseName)}
             CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
        );
        await bootstrapConnection.end();
        bootstrapConnection = null;

        db = await mysql.createConnection({
            ...connectOptions,
            database: databaseName,
            timezone: '+08:00'
        });

        const schemaPath = path.join(__dirname, '..', '..', 'database', 'aquapro_db.sql');
        const schema = fs.readFileSync(schemaPath, 'utf8');
        const schemaStatements = schema.split(';').map(statement => statement.trim()).filter(Boolean);
        if (!schemaStatements.length) {
            throw new Error(`Database schema is empty: ${schemaPath}`);
        }
        for (const statement of schemaStatements) {
            await db.query(statement);
        }
        console.log('🌱 AquaPro Seeder');
        console.log('──────────────────────────────────────────────────');

        const passwordHash = await bcrypt.hash('admin123', 12);
        console.log('✅ Hashed password: admin123');

        await db.query('SET FOREIGN_KEY_CHECKS = 0');
        for (const tableName of tableNames) {
            await db.query(`TRUNCATE TABLE ${mysqlFormat.escapeId(tableName)}`);
        }
        await db.query('SET FOREIGN_KEY_CHECKS = 1');
        console.log('✅ Cleared all tables');

        const roleIds = {};
        for (const roleName of ['admin', 'staff', 'driver', 'customer']) {
            const [result] = await db.query(
                'INSERT INTO roles (role_name) VALUES (?)',
                [roleName]
            );
            roleIds[roleName] = result.insertId;
        }

        const users = [
            { role: 'admin', fullName: 'AquaPro Administrator', email: 'admin@aquapro.local', phone: '09170000001' },
            { role: 'staff', fullName: 'AquaPro Staff', email: 'staff@aquapro.local', phone: '09170000002' },
            { role: 'driver', fullName: 'Juan Dela Cruz', email: 'driver1@aquapro.local', phone: '09170000003' },
            { role: 'driver', fullName: 'Pedro Santos', email: 'driver2@aquapro.local', phone: '09170000004' },
            { role: 'driver', fullName: 'Jose Reyes', email: 'driver3@aquapro.local', phone: '09170000005' },
            { role: 'customer', fullName: 'Maria Garcia', email: 'customer1@aquapro.local', phone: '09170000006' },
            { role: 'customer', fullName: 'Jose Mendoza', email: 'customer2@aquapro.local', phone: '09170000007' },
            { role: 'customer', fullName: 'Ana Ramos', email: 'customer3@aquapro.local', phone: '09170000008' },
            { role: 'customer', fullName: 'Mark Flores', email: 'customer4@aquapro.local', phone: '09170000009' },
            { role: 'customer', fullName: 'Liza Torres', email: 'customer5@aquapro.local', phone: '09170000010' },
            { role: 'staff', fullName: 'AquaPro Assistant', email: 'assistant@aquapro.local', phone: '09170000011' }
        ];
        const userIds = [];
        for (const user of users) {
            userIds.push(await insertUser(db, roleIds, passwordHash, user));
        }
        console.log(`✅ Inserted ${userIds.length} users`);

        await db.query(
            `INSERT INTO stations (station_name, address, phone_number, email)
             VALUES (?, ?, ?, ?)`,
            ['AquaPro Water Refilling Station', 'Poblacion, Catarman, Northern Samar', '055-251-0000', 'station@aquapro.local']
        );
        console.log('✅ Created station');

        const barangays = ['Poblacion', 'Dalakit', 'Urdaneta', 'Washington', 'Somoroy'];
        const customerIds = [];
        for (let index = 0; index < 5; index += 1) {
            const [result] = await db.query(
                'INSERT INTO customers (user_id, barangay, address) VALUES (?, ?, ?)',
                [userIds[index + 5], barangays[index], `${index + 1} AquaPro Street, ${barangays[index]}`]
            );
            customerIds.push(result.insertId);
        }
        console.log(`✅ Inserted ${customerIds.length} customers`);

        const products = [
            { name: 'Purified Water - 5 Gallon', description: 'Refill for a standard 5-gallon container', price: 35.00 },
            { name: 'Alkaline Water - 5 Gallon', description: 'Alkaline water refill for a standard container', price: 50.00 },
            { name: 'Distilled Water - 1 Gallon', description: 'Sealed one-gallon distilled water', price: 25.00 }
        ];
        const productIds = [];
        for (const product of products) {
            const [result] = await db.query(
                `INSERT INTO products (product_name, description, price_per_unit)
                 VALUES (?, ?, ?)`,
                [product.name, product.description, product.price]
            );
            productIds.push(result.insertId);
        }
        console.log(`✅ Inserted ${productIds.length} products`);

        for (let index = 0; index < productIds.length; index += 1) {
            await db.query(
                `INSERT INTO inventory (product_id, water_stock_level, low_stock_threshold)
                 VALUES (?, ?, ?)`,
                [productIds[index], [120, 80, 60][index], 10]
            );
        }
        console.log('✅ Inserted inventory');

        const containerIds = [];
        for (let index = 0; index < 7; index += 1) {
            const customerIndex = index < 5 ? index : null;
            const [result] = await db.query(
                `INSERT INTO containers (container_code, customer_id, status, size_liters)
                 VALUES (?, ?, ?, ?)`,
                [
                    `AQP-${String(index + 1).padStart(4, '0')}`,
                    customerIndex === null ? null : customerIds[customerIndex],
                    customerIndex === null ? 'Available' : 'With Customer',
                    18.9
                ]
            );
            containerIds.push(result.insertId);
        }
        console.log(`✅ Inserted ${containerIds.length} containers`);

        const orderIds = [];
        const today = new Date().toISOString().slice(0, 10);
        for (let index = 0; index < 5; index += 1) {
            const productIndex = index % productIds.length;
            const quantity = index + 1;
            const unitPrice = products[productIndex].price;
            const subtotal = unitPrice * quantity;
            const deliveryFee = 20;
            const [orderResult] = await db.query(
                `INSERT INTO orders
                    (customer_id, order_type, status, delivery_scheduled_at, time_slot,
                     subtotal, delivery_fee, total_amount, delivery_notes)
                 VALUES (?, 'on-demand', ?, ?, ?, ?, ?, ?, ?)`,
                [
                    customerIds[index],
                    index === 0 ? 'Delivered' : 'Pending',
                    today,
                    index % 2 === 0 ? 'Morning (8:00 AM - 12:00 PM)' : 'Afternoon (12:00 PM - 5:00 PM)',
                    subtotal,
                    deliveryFee,
                    subtotal + deliveryFee,
                    'Seed demonstration order'
                ]
            );
            const orderId = orderResult.insertId;
            orderIds.push(orderId);

            await db.query(
                `INSERT INTO order_items (order_id, product_id, quantity, unit_price, subtotal)
                 VALUES (?, ?, ?, ?, ?)`,
                [orderId, productIds[productIndex], quantity, unitPrice, subtotal]
            );
            await db.query(
                `INSERT INTO deliveries (order_id, driver_id, delivery_status, delivered_at)
                 VALUES (?, ?, ?, ?)`,
                [
                    orderId,
                    index < 3 ? userIds[index + 2] : null,
                    index === 0 ? 'Delivered' : 'Pending',
                    index === 0 ? new Date() : null
                ]
            );
        }
        console.log(`✅ Inserted ${orderIds.length} orders`);

        for (let index = 0; index < 3; index += 1) {
            await db.query(
                `INSERT INTO payments (order_id, amount, payment_method, payment_status, paid_at)
                 VALUES (?, ?, 'Cash', ?, ?)`,
                [orderIds[index], products[index % products.length].price * (index + 1) + 20,
                    index === 0 ? 'Paid' : 'Pending', index === 0 ? new Date() : null]
            );
        }
        for (let index = 0; index < 2; index += 1) {
            await db.query(
                `INSERT INTO order_preferences
                    (customer_id, product_id, quantity, frequency, next_refill_date)
                 VALUES (?, ?, 1, 'Weekly', DATE_ADD(CURDATE(), INTERVAL 7 DAY))`,
                [customerIds[index], productIds[index]]
            );
        }
        for (const userId of userIds) {
            await db.query(
                `INSERT INTO notifications (user_id, notification_type, title, message)
                 VALUES (?, 'welcome', 'Welcome to AquaPro', 'Your demonstration account is ready.')`,
                [userId]
            );
        }
        await db.query(
            `INSERT INTO quality_reports (user_id, report_date, ph_level, tds_level, findings)
             VALUES (?, CURDATE(), 7.20, 35.00, 'Sample water quality test passed'),
                    (?, DATE_SUB(CURDATE(), INTERVAL 7 DAY), 7.10, 38.00, 'Sample weekly water quality test passed')`,
            [userIds[0], userIds[1]]
        );
        await db.query(
            `INSERT INTO issue_reports (customer_id, order_id, description, status)
             VALUES (?, ?, 'Sample issue report for demonstration', 'Open')`,
            [customerIds[0], orderIds[0]]
        );
        await db.query(
            `INSERT INTO calls (customer_id, phone_number, notes)
             VALUES (?, '09170000006', 'Sample customer service call')`,
            [customerIds[0]]
        );
        await db.query(
            `INSERT INTO activity_logs (user_id, action, details)
             VALUES (?, 'database_seeded', 'Sample AquaPro data generated')`,
            [userIds[0]]
        );
        await db.query(
            `INSERT INTO settings (setting_key, setting_value)
             VALUES ('delivery_fee', '20.00'), ('station_name', 'AquaPro Water Refilling Station')`
        );
        for (let index = 0; index < containerIds.length; index += 1) {
            await db.query(
                `INSERT INTO container_transactions
                    (container_id, customer_id, order_id, transaction_type)
                 VALUES (?, ?, ?, ?)`,
                [
                    containerIds[index],
                    index < customerIds.length ? customerIds[index] : null,
                    index < orderIds.length ? orderIds[index] : null,
                    index < customerIds.length ? 'assigned' : 'available'
                ]
            );
        }
        await db.query(
            `INSERT INTO suppliers (supplier_name, contact_name, phone_number, email, address)
             VALUES ('Northern Water Supplies', 'Ramon Cruz', '09170000020', 'supplier1@aquapro.local', 'Catarman, Northern Samar'),
                    ('Clean Container Trading', 'Elena Garcia', '09170000021', 'supplier2@aquapro.local', 'Catarman, Northern Samar')`
        );

        console.log('✅ Inserted sample payments, subscriptions, notifications, quality reports, and operations data');
        console.log('🎉 DATABASE SEEDED SUCCESSFULLY!');
        console.log('   Demo login: admin@aquapro.local / admin123');
        console.log('   All demo accounts use password: admin123');
    } finally {
        if (bootstrapConnection) await bootstrapConnection.end();
        if (db) await db.end();
    }
};

seed().catch(error => {
    console.error('❌ DATABASE SEED FAILED:', error.message);
    process.exitCode = 1;
});