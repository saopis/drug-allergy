const express = require('express');
const { requireLogin } = require('../middleware/auth');
const { drugallergy_sync, syncHN } = require('../services/sync');
const { getStatus, tryStartSync, finishSync } = require('../services/syncState');

const router = express.Router();

router.get('/api/sync/status', requireLogin, (req, res) => {
    return res.json(getStatus());
});

router.post('/api/sync', requireLogin, async (req, res) => {
    if (!tryStartSync()) {
        return res.status(409).json({
            error: 'กำลัง sync อยู่แล้ว',
            ...getStatus(),
        });
    }

    try {
        const outbound = await drugallergy_sync();
        const inbound = await syncHN();
        finishSync();
        return res.json({
            ok: true,
            outbound,
            inbound,
            ...getStatus(),
        });
    } catch (error) {
        finishSync();
        console.error('Manual sync error:', error);
        return res.status(500).json({
            error: error.message || 'Sync ไม่สำเร็จ',
            ...getStatus(),
        });
    }
});

module.exports = router;
