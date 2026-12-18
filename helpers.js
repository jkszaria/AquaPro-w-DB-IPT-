// ============================================================
// AquaPro - Utility Helpers
// ============================================================

/**
 * Format a date to short form: "Apr 28, 2024"
 */
exports.formatDate = (date) => {
    if (!date) return '';
    return new Date(date).toLocaleDateString('en-US', { 
        year: 'numeric', month: 'short', day: 'numeric' 
    });
};

/**
 * Get time-slot label from key
 */
exports.getTimeSlotLabel = (key) => ({
    morning: 'Morning (8:00 AM - 12:00 PM)',
    afternoon: 'Afternoon (12:00 PM - 5:00 PM)'
}[key] || key);

/**
 * Calculate next refill date based on frequency
 * Used by auto-refill cron job
 */
exports.calculateNextRefill = (currentDate, frequency) => {
    const d = new Date(currentDate);
    switch (frequency) {
        case 'Daily':        d.setDate(d.getDate() + 1); break;
        case 'Every 2 Days': d.setDate(d.getDate() + 2); break;
        case 'Weekly':       d.setDate(d.getDate() + 7); break;
        case 'Biweekly':     d.setDate(d.getDate() + 14); break;
        case 'Monthly':      d.setMonth(d.getMonth() + 1); break;
        default:             d.setDate(d.getDate() + 7);
    }
    return d.toISOString().split('T')[0];
};

/**
 * Format amount in Philippine Peso
 */
exports.formatCurrency = (amount) =>
    '₱' + Number(amount || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/**
 * Generate random 6-digit code for 2FA
 */
exports.generate2FACode = () =>
    Math.floor(100000 + Math.random() * 900000).toString();

/**
 * Generate unique container code for QR
 */
exports.generateContainerCode = () =>
    `QR-AF${String(Date.now()).slice(-6)}`;