const express = require('express');
const { hosConnectionPool } = require('../configs');
const {
    listPermissions,
    addPermission,
    removePermission,
} = require('../db/sqlite');
const { requireLogin } = require('../middleware/auth');

const router = express.Router();

router.get('/api/permissions', requireLogin, (req, res) => {
    try {
        return res.json({ data: listPermissions() });
    } catch (error) {
        console.error('List permissions error:', error);
        return res.status(500).json({ error: 'โหลดรายการสิทธิ์ไม่สำเร็จ' });
    }
});

router.get('/api/permissions/opdusers', requireLogin, async (req, res) => {
    try {
        const q = (req.query.q || '').trim();
        let sql = `
            SELECT loginname, name
            FROM opduser
            WHERE (account_disable IS NULL OR account_disable = '' OR account_disable = 'N')
        `;
        const params = [];
        if (q) {
            sql += ` AND (loginname LIKE ? OR name LIKE ?)`;
            params.push(`%${q}%`, `%${q}%`);
        }
        sql += ` ORDER BY loginname LIMIT 100`;

        const [rows] = await hosConnectionPool.execute(sql, params);
        return res.json({ data: rows });
    } catch (error) {
        console.error('Search opduser error:', error);
        return res.status(500).json({ error: 'ค้นหาผู้ใช้จาก opduser ไม่สำเร็จ' });
    }
});

router.post('/api/permissions', requireLogin, async (req, res) => {
    try {
        const { loginname, name } = req.body || {};
        if (!loginname) {
            return res.status(400).json({ error: 'ต้องระบุ loginname' });
        }

        const [rows] = await hosConnectionPool.execute(
            `SELECT loginname, name FROM opduser WHERE loginname = ? LIMIT 1`,
            [loginname]
        );
        if (!rows.length) {
            return res.status(404).json({ error: 'ไม่พบผู้ใช้นี้ใน opduser' });
        }

        const result = addPermission({
            loginname: rows[0].loginname,
            name: name || rows[0].name || rows[0].loginname,
            created_by: req.session.user.logname,
        });

        return res.json({
            ok: true,
            inserted: result.changes > 0,
            data: listPermissions(),
        });
    } catch (error) {
        console.error('Add permission error:', error);
        return res.status(500).json({ error: 'เพิ่มสิทธิ์ไม่สำเร็จ' });
    }
});

router.delete('/api/permissions/:id', requireLogin, (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (!id) {
            return res.status(400).json({ error: 'id ไม่ถูกต้อง' });
        }

        const result = removePermission(id);
        return res.json({
            ok: true,
            deleted: result.changes > 0,
            data: listPermissions(),
        });
    } catch (error) {
        console.error('Remove permission error:', error);
        return res.status(500).json({ error: 'ลบสิทธิ์ไม่สำเร็จ' });
    }
});

module.exports = router;
