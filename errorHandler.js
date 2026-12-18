// ============================================================
// AquaPro - Global Error Handler
// ============================================================
class AppError extends Error {
    constructor(message, statusCode = 500, details = null) {
        super(message);
        this.statusCode = statusCode;
        this.details = details;
        this.isOperational = true;
        Error.captureStackTrace(this, this.constructor);
    }
}

const asyncHandler = (fn) => (req, res, next) =>
    Promise.resolve(fn(req, res, next)).catch(next);

const notFound = (req, res) => {
    res.status(404).json({ 
        error: `Route not found: ${req.method} ${req.url}` 
    });
};

const errorHandler = (err, req, res, next) => {
    let statusCode = err.statusCode || 500;
    let message = err.message || 'Internal server error';

    // MySQL specific errors
    if (err.code === 'ER_DUP_ENTRY') { 
        statusCode = 409; 
        message = 'Record already exists.'; 
    }
    if (err.code === 'ER_NO_REFERENCED_ROW_2') { 
        statusCode = 400; 
        message = 'Referenced record does not exist.'; 
    }
    const databaseConnectionErrorCodes = [
        'ECONNREFUSED',
        'ECONNRESET',
        'PROTOCOL_CONNECTION_LOST',
        'ETIMEDOUT'
    ];
    if (databaseConnectionErrorCodes.includes(err.code)
        || err.errors?.some(error => databaseConnectionErrorCodes.includes(error.code))) {
        statusCode = 503;
        message = 'Database unavailable. Start MySQL and try again.';
    }
    
    // JWT errors
    if (err.name === 'JsonWebTokenError') { 
        statusCode = 403; 
        message = 'Invalid token.'; 
    }
    
    // Multer file size
    if (err.code === 'LIMIT_FILE_SIZE') { 
        statusCode = 413; 
        message = 'File too large. Maximum 5MB.'; 
    }

    if (statusCode >= 500) console.error('💥 Server error:', err);

    res.status(statusCode).json({
        error: message,
        ...(err.details && { details: err.details }),
        ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
    });
};

module.exports = { AppError, asyncHandler, notFound, errorHandler };