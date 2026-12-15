const express = require('express');
const {
    listSyncLogs,
    listChangeLogs,
    purgeOldHistory,
} = require('../db/sqlite');
const { requireLogin } = require('../middleware/auth');

const router = express.Router();

router.get('/api/logs', requireLogin, (req, res) => {
    try {
        purgeOldHistory();
        const limit = Math.min(parseInt(req.query.limit, 10) || 200, 500);
        const data = listSyncLogs(limit);
        return res.json({ data });
    } catch (error) {
        console.error('List logs error:', error);
        return res.status(500).json({ error: 'โหลด log ไม่สำเร็จ' });
    }
});

router.get('/api/logs/changes', requireLogin, (req, res) => {
    try {
        purgeOldHistory();
        const limit = Math.min(parseInt(req.query.limit, 10) || 200, 500);
        const data = listChangeLogs(limit);
        return res.json({ data });
    } catch (error) {
        console.error('List change logs error:', error);
        return res.status(500).json({ error: 'โหลดประวัติอัปเดทไม่สำเร็จ' });
    }
});

module.exports = router;
