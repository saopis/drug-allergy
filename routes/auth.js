const express = require('express');
const { hosConnectionPool } = require('../configs');
const { hasPermission, countPermissions, addPermission } = require('../db/sqlite');

const router = express.Router();

router.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body || {};
        if (!username || !password) {
            return res.status(400).json({ error: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน' });
        }

        const [rows] = await hosConnectionPool.execute(
            `SELECT loginname AS logname, name
             FROM opduser
             WHERE loginname = ? AND passweb = MD5(?)
             LIMIT 1`,
            [username, password]
        );

        if (!rows.length) {
            return res.status(401).json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
        }

        const user = rows[0];

        if (!hasPermission(user.logname)) {
            return res.status(403).json({
                error: 'ไม่มีสิทธิ์เข้าใช้งานระบบ กรุณาติดต่อผู้ดูแลเพื่อเพิ่มสิทธิ์',
            });
        }

        // ครั้งแรกที่ยังไม่มีใครใน user_permission ให้บันทึกผู้ล็อกอินเป็นผู้ใช้แรก
        if (countPermissions() === 0) {
            addPermission({
                loginname: user.logname,
                name: user.name || user.logname,
                created_by: 'bootstrap',
            });
        }

        req.session.user = {
            logname: user.logname,
            name: user.name || user.logname,
        };

        return res.json({ ok: true, user: req.session.user });
    } catch (error) {
        console.error('Login error:', error);
        return res.status(500).json({ error: 'เกิดข้อผิดพลาดในการเข้าสู่ระบบ' });
    }
});

router.post('/api/logout', (req, res) => {
    req.session.destroy(() => {
        res.clearCookie('drugallergy.sid');
        res.json({ ok: true });
    });
});

router.get('/api/me', (req, res) => {
    if (!req.session || !req.session.user) {
        return res.status(401).json({ error: 'Unauthorized' });
    }
    return res.json({ user: req.session.user });
});

module.exports = router;
