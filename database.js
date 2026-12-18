// ============================================================
// AquaPro - MySQL Connection Pool
// Uses mysql2 with promise support for async/await
// ============================================================
const mysql = require('mysql2');
require('dotenv').config();

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'aquapro_db',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    timezone: '+08:00',
    enableKeepAlive: true
});

const db = pool.promise();

// Startup connection test
(async () => {
    try {
        const conn = await pool.promise().getConnection();
        await conn.ping();
        conn.release();
        console.log(`✅ MySQL connected: ${process.env.DB_NAME || 'aquapro_db'}`);
    } catch (err) {
        console.error('❌ MySQL connection failed:', err.message);
        console.error('   → Check XAMPP MySQL is running and .env is correct.');
    }
})();

process.on('SIGINT', async () => {
    try { await pool.end(); } catch (e) {}
});

module.exports = db;