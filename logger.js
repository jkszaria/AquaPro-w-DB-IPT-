// ============================================================
// AquaPro - Simple File + Console Logger
// ============================================================
const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '..', 'logs');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR);

const writeLog = (level, message, meta = null) => {
    const timestamp = new Date().toISOString();
    const line = `[${timestamp}] [${level.toUpperCase()}] ${message}` +
                 (meta ? ' ' + JSON.stringify(meta) : '') + '\n';
    
    const fn = level === 'error' ? console.error 
             : level === 'warn'  ? console.warn 
             : console.log;
    fn(line.trim());
    
    try {
        const fileName = `${timestamp.split('T')[0]}.log`;
        fs.appendFileSync(path.join(LOG_DIR, fileName), line);
    } catch (e) { /* silent */ }
};

module.exports = {
    info:  (msg, meta) => writeLog('info', msg, meta),
    warn:  (msg, meta) => writeLog('warn', msg, meta),
    error: (msg, meta) => writeLog('error', msg, meta)
};