// ============================================================
// AQUAPRO BACKEND — Main Server
// Web-Based Order and Delivery Management System
// University of Eastern Philippines — Capstone Project
// ============================================================
const express = require('express');
const cors = require('cors');
const session = require('express-session');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const path = require('path');
require('dotenv').config();

const logger = require('./utils/logger');
const db = require('./config/database');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

// ============================================================
// SECURITY MIDDLEWARE
// ============================================================
app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false
}));
app.use(compression());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// ============================================================
// CORS
// ============================================================
app.use(cors({
    origin: true,
    credentials: true,
    methods: ['GET','POST','PUT','PATCH','DELETE','OPTIONS'],
    allowedHeaders: ['Content-Type','Authorization','X-Requested-With']
}));

// ============================================================
// RATE LIMITING (thesis Section 3.10.4)
// ============================================================
const generalLimiter = rateLimit({
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 1000,
    max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS, 10) || 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please try again later.' }
});

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: parseInt(process.env.AUTH_RATE_LIMIT_MAX) || 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Wait 15 minutes.' }
});

app.use('/api/', generalLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// ============================================================
// BODY PARSERS
// ============================================================
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// ============================================================
// SESSION
// ============================================================
app.use(session({
    secret: process.env.SESSION_SECRET || 'aquapro_secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: process.env.NODE_ENV === 'production',
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 24 * 60 * 60 * 1000
    }
}));

// ============================================================
// STATIC FILES (uploaded photos, PDFs)
// ============================================================
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/app', express.static(path.join(__dirname, '..', 'frontend')));

// ============================================================
// HEALTH & ROOT
// ============================================================
app.get('/', (req, res) => {
    res.json({
        name: 'AquaPro API',
        version: '2.0.0',
        description: 'Water Refilling Station Management System',
        status: 'running',
        app: '/app/',
        docs: '/api/health'
    });
});

app.get('/api/health', async (req, res) => {
    try {
        await db.query('SELECT 1');
        res.json({
            status: 'OK',
            timestamp: new Date().toISOString(),
            uptime: Math.round(process.uptime()),
            database: process.env.DB_NAME || 'aquapro_db',
            version: '2.0.0'
        });
    } catch (error) {
        logger.error('Health check failed: database unavailable', { error: error.message });
        res.status(503).json({
            status: 'ERROR',
            timestamp: new Date().toISOString(),
            database: 'unavailable',
            version: '2.0.0'
        });
    }
});

// ============================================================
// API ROUTES
// ============================================================
app.use('/api/auth',        require('./routes/authRoutes'));
app.use('/api/orders',      require('./routes/orderRoutes'));
app.use('/api/deliveries',  require('./routes/deliveryRoutes'));
app.use('/api/inventory',   require('./routes/inventoryRoutes'));
app.use('/api/customers',   require('./routes/customerRoutes'));
app.use('/api/reports',     require('./routes/reportRoutes'));
app.use('/api/quality',     require('./routes/qualityRoutes'));
app.use('/api/products',    require('./routes/productRoutes'));
app.use('/api',             require('./routes/miscRoutes'));

// ============================================================
// ERROR HANDLING
// ============================================================
app.use(notFound);
app.use(errorHandler);

// ============================================================
// START CRON JOBS
// ============================================================
require('./utils/cronJobs');

// ============================================================
// START SERVER
// ============================================================
const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => {
    console.log('');
    console.log('╔══════════════════════════════════════════════════╗');
    console.log('║                                                  ║');
    console.log('║        🚀  AQUAPRO BACKEND  v2.0  🚀             ║');
    console.log('║                                                  ║');
    console.log('╚══════════════════════════════════════════════════╝');
    console.log('');
    console.log(`   🌐 Server:   http://localhost:${PORT}`);
    console.log(`   🖥️  App:      http://localhost:${PORT}/app/`);
    console.log(`   📊 Health:   http://localhost:${PORT}/api/health`);
    console.log(`   💾 Database: ${process.env.DB_NAME}`);
    console.log(`   🌍 Mode:     ${process.env.NODE_ENV || 'development'}`);
    console.log(`   📦 Node:     ${process.version}`);
    console.log('');
    console.log('   Press CTRL+C to stop\n');
});

process.on('SIGINT', () => {
    console.log('\n👋 Shutting down gracefully...');
    server.close(() => process.exit(0));
});

process.on('unhandledRejection', (err) => {
    logger.error('Unhandled rejection', { error: err.message });
});

module.exports = app;