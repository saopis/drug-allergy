const express = require('express');
const dayjs = require('dayjs');
const { hosConnectionPool, centralConnectionPool, HPCODE } = require('../configs');
const {
    listExcludes,
    getExcludeById,
    removeExclude,
    writeChangeLog,
} = require('../db/sqlite');
const { requireLogin } = require('../middleware/auth');
const { decodeHosBuffer, decodeHosHexList } = require('../utils/hosText');

const router = express.Router();

async function lookupFullname(hn) {
    if (!hn) return null;
    try {
        const [patients] = await hosConnectionPool.execute(
            `SELECT
                CAST(IFNULL(pname,'') AS BINARY) AS pname_bin,
                CAST(IFNULL(fname,'') AS BINARY) AS fname_bin,
                CAST(IFNULL(lname,'') AS BINARY) AS lname_bin
             FROM patient WHERE hn = ? LIMIT 1`,
            [hn]
        );
        if (!patients.length) return null;
        const p = patients[0];
        return `${decodeHosBuffer(p.pname_bin) || ''}${decodeHosBuffer(p.fname_bin) || ''} ${decodeHosBuffer(p.lname_bin) || ''}`.trim();
    } catch (_) {
        return null;
    }
}

async function refreshPatientDrugallergy(hn) {
    const [opdAllergy] = await hosConnectionPool.execute(
        'SELECT GROUP_CONCAT(HEX(agent) SEPARATOR "|") AS gds_hex FROM opd_allergy WHERE hn = ?',
        [hn]
    );
    const gds = opdAllergy[0] && opdAllergy[0].gds_hex
        ? decodeHosHexList(opdAllergy[0].gds_hex)
        : null;
    await hosConnectionPool.execute(
        'UPDATE patient SET drugallergy = ? WHERE hn = ?',
        [gds, hn]
    );
}

router.get('/api/excludes', requireLogin, async (req, res) => {
    try {
        const rows = listExcludes();
        const data = [];
        for (const row of rows) {
            data.push({
                ...row,
                fullname: await lookupFullname(row.hn),
            });
        }
        return res.json({ data });
    } catch (error) {
        console.error('List excludes error:', error);
        return res.status(500).json({ error: 'โหลดรายการไม่ sync ไม่สำเร็จ' });
    }
});

router.delete('/api/excludes/:id', requireLogin, (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (!id) {
            return res.status(400).json({ error: 'id ไม่ถูกต้อง' });
        }
        const result = removeExclude(id);
        return res.json({
            ok: true,
            deleted: result.changes > 0,
            data: listExcludes(),
        });
    } catch (error) {
        console.error('Remove exclude error:', error);
        return res.status(500).json({ error: 'ลบรายการไม่ sync ไม่สำเร็จ' });
    }
});

/**
 * Undo: ดึงแพ้ยานี้จาก central กลับเข้า hos แล้วลบออกจาก sync_excluded
 */
router.post('/api/excludes/:id/undo', requireLogin, async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (!id) {
            return res.status(400).json({ error: 'id ไม่ถูกต้อง' });
        }

        const row = getExcludeById(id);
        if (!row) {
            return res.status(404).json({ error: 'ไม่พบรายการไม่ sync' });
        }

        const hn = row.hn;
        const agent = row.agent;
        let cid = row.cid;

        if (!cid && hn) {
            const [patients] = await hosConnectionPool.execute(
                'SELECT cid FROM patient WHERE hn = ? LIMIT 1',
                [hn]
            );
            if (patients.length) cid = patients[0].cid;
        }

        if (!hn || !agent) {
            return res.status(400).json({ error: 'ข้อมูล HN หรือชื่อยาไม่ครบ' });
        }

        // หาจาก central ตาม cid + drugname (รพ. อื่น)
        let centralRows = [];
        if (cid) {
            const [found] = await centralConnectionPool.execute(
                `SELECT d.hcode, d.cid, d.drugname, d.smptom
                 FROM dg_allergy d
                 WHERE d.cid = ? AND d.drugname = ? AND d.hcode <> ?
                 ORDER BY d.hcode
                 LIMIT 5`,
                [cid, agent, HPCODE]
            );
            centralRows = found;
        }

        // ลบ exclude ก่อน แล้วค่อย insert กลับ hos
        removeExclude(id);

        let inserted = 0;
        let sourceHcode = null;
        const daten1 = dayjs().format('YYYY-MM-DD');
        const daten2 = dayjs().format('YYYY-MM-DD HH:mm:ss');

        if (centralRows.length > 0) {
            for (const dg of centralRows) {
                const dgnote = 'ระบบเชื่อมเครือข่าย ' + dg.hcode;
                const [insertResult] = await hosConnectionPool.execute(
                    `INSERT IGNORE INTO opd_allergy
                     (hn, report_date, agent, symptom, reporter, note, begin_date,
                      department, entry_datetime, update_datetime, force_no_order,
                      opd_allergy_alert_type_id, patient_cid)
                     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                    [
                        hn, daten1, dg.drugname, dg.smptom, dg.hcode, dgnote, daten1,
                        'OPD', daten2, daten2, 'Y', '1', dg.cid,
                    ]
                );
                if (insertResult.affectedRows > 0) {
                    inserted += insertResult.affectedRows;
                    sourceHcode = dg.hcode;
                    writeChangeLog({
                        action: 'insert',
                        source: 'manual',
                        target_db: 'hos',
                        target_table: 'opd_allergy',
                        hn,
                        cid: dg.cid,
                        agent: dg.drugname,
                        detail: `Undo ไม่ sync: ดึงกลับจาก Central (hcode ${dg.hcode})`,
                        created_by: req.session.user.logname,
                    });
                }
            }
        }

        await refreshPatientDrugallergy(hn);

        return res.json({
            ok: true,
            exclude_removed: true,
            inserted,
            source_hcode: sourceHcode,
            message: inserted > 0
                ? `ดึงแพ้ยาจาก Central กลับเข้า hos แล้ว และลบจากรายการไม่ sync`
                : `ลบจากรายการไม่ sync แล้ว แต่ไม่พบรายการใน Central ที่จะดึงกลับ (หรือมีใน hos อยู่แล้ว)`,
        });
    } catch (error) {
        console.error('Undo exclude error:', error);
        return res.status(500).json({ error: 'Undo ไม่สำเร็จ' });
    }
});

module.exports = router;
