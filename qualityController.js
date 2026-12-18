const db = require('../config/database');
const logger = require('../utils/logger');

const toPublicReport = (report) => ({
    report_id: report.quality_report_id,
    report_title: report.findings || 'Water Quality Report',
    report_date: report.report_date,
    certificate_number: `AQP-${report.quality_report_id}`,
    report_file_path: report.report_file,
    created_at: report.created_at
});

const toDetails = (report) => [
    {
        parameter: 'pH level',
        result: report.ph_level ?? 'Not recorded',
        acceptable_standard: '6.5 - 8.5',
        status: report.ph_level >= 6.5 && report.ph_level <= 8.5 ? 'Passed' : 'Review'
    },
    {
        parameter: 'Total dissolved solids (TDS)',
        result: report.tds_level ?? 'Not recorded',
        acceptable_standard: 'Not more than 500 mg/L',
        status: report.tds_level !== null && report.tds_level <= 500 ? 'Passed' : 'Review'
    }
];

exports.getQualityReport = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT quality_report_id, report_date, ph_level, tds_level,
                   findings, report_file, created_at
            FROM quality_reports
            ORDER BY report_date DESC, quality_report_id DESC
            LIMIT 1
        `);
        if (!rows.length) return res.json({ report: null, details: [] });
        res.json({ report: toPublicReport(rows[0]), details: toDetails(rows[0]) });
    } catch (err) {
        next(err);
    }
};

exports.getAllQualityReports = async (req, res, next) => {
    try {
        const [rows] = await db.query(`
            SELECT quality_report_id AS report_id, report_date,
                   ph_level, tds_level, findings, report_file, created_at
            FROM quality_reports
            ORDER BY report_date DESC, quality_report_id DESC
        `);
        res.json(rows);
    } catch (err) {
        next(err);
    }
};

exports.uploadQualityReport = async (req, res, next) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'No report file uploaded.' });
        const { report_title, report_date, certificate_number, laboratory, ph_level, tds_level } = req.body;
        if (!report_date || !/^\d{4}-\d{2}-\d{2}$/.test(report_date)) {
            return res.status(400).json({ error: 'A valid report date is required.' });
        }
        const findings = [report_title, certificate_number, laboratory].filter(Boolean).join(' | ') || 'Water quality test report';
        const [result] = await db.query(`
            INSERT INTO quality_reports (user_id, report_date, ph_level, tds_level, findings, report_file)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [
            req.user.user_id,
            report_date,
            ph_level === undefined || ph_level === '' ? null : Number(ph_level),
            tds_level === undefined || tds_level === '' ? null : Number(tds_level),
            findings,
            `/uploads/quality/${req.file.filename}`
        ]);
        logger.info(`Quality report uploaded: ${findings}`);
        res.status(201).json({ message: 'Report uploaded.', report_id: result.insertId });
    } catch (err) {
        next(err);
    }
};

exports.deleteQualityReport = async (req, res, next) => {
    try {
        const [result] = await db.query(
            'DELETE FROM quality_reports WHERE quality_report_id = ?',
            [req.params.report_id]
        );
        if (!result.affectedRows) return res.status(404).json({ error: 'Quality report not found.' });
        res.json({ message: 'Report deleted.' });
    } catch (err) {
        next(err);
    }
};
