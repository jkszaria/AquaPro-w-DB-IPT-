// ============================================================
// AquaPro - File Upload (Multer 2.x)
// Accepts: JPEG, PNG, WEBP, PDF (max 5MB)
// Used for: Proof of delivery photos, water quality reports
// ============================================================
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const ensureDir = (dir) => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
};
ensureDir('uploads/proof');
ensureDir('uploads/quality');

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        // Detect which upload folder based on route
        const folder = req.originalUrl.includes('quality')
            ? 'uploads/quality'
            : 'uploads/proof';
        cb(null, folder);
    },
    filename: (req, file, cb) => {
        const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
        cb(null, `aquapro-${unique}${path.extname(file.originalname).toLowerCase()}`);
    }
});

const ALLOWED = new Set([
    'image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'
]);

const fileFilter = (req, file, cb) => {
    if (ALLOWED.has(file.mimetype)) cb(null, true);
    else cb(new Error('Only JPEG, PNG, WEBP, or PDF files are allowed.'), false);
};

module.exports = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: parseInt(process.env.UPLOAD_MAX_SIZE) || 5 * 1024 * 1024,
        files: 1
    }
});
