const express = require('express');
const { hosConnectionPool } = require('../configs');
const { addExclude, isExcluded, writeChangeLog } = require('../db/sqlite');
const { requireLogin } = require('../middleware/auth');
const { decodeHosBuffer, decodeHosHexList } = require('../utils/hosText');

const router = express.Router();

router.get('/api/patients', requireLogin, async (req, res) => {
    try {
        const q = (req.query.q || req.query.hn || '').trim();
        let sql = `
            SELECT
                p.hn,
                p.cid,
                CAST(IFNULL(p.pname,'') AS BINARY) AS pname_bin,
                CAST(IFNULL(p.fname,'') AS BINARY) AS fname_bin,
                CAST(IFNULL(p.lname,'') AS BINARY) AS lname_bin,
                COUNT(o.agent) AS allergy_count,
                GROUP_CONCAT(HEX(o.agent) ORDER BY o.agent SEPARATOR '|') AS agents_hex
            FROM patient p
            INNER JOIN opd_allergy o ON o.hn = p.hn
        `;
        const params = [];

        if (q) {
            const like = `%${q}%`;
            sql += `
                WHERE (
                    p.hn LIKE ?
                    OR p.fname LIKE ?
                    OR p.lname LIKE ?
                    OR p.pname LIKE ?
                    OR CONCAT(IFNULL(p.pname,''), IFNULL(p.fname,''), IFNULL(p.lname,'')) LIKE ?
                    OR CONCAT(IFNULL(p.pname,''), IFNULL(p.fname,''), ' ', IFNULL(p.lname,'')) LIKE ?
                    OR o.agent LIKE ?
                )
            `;
            params.push(like, like, like, like, like, like, like);
        }

        sql += `
            GROUP BY p.hn, p.cid, p.pname, p.fname, p.lname
            ORDER BY p.hn
            LIMIT 200
        `;

        const [rows] = await hosConnectionPool.execute(sql, params);
        const data = rows.map((row) => {
            const pname = decodeHosBuffer(row.pname_bin);
            const fname = decodeHosBuffer(row.fname_bin);
            const lname = decodeHosBuffer(row.lname_bin);
            return {
                hn: row.hn,
                cid: row.cid,
                fullname: `${pname || ''}${fname || ''} ${lname || ''}`.trim(),
                allergy_count: row.allergy_count,
                agents: decodeHosHexList(row.agents_hex),
            };
        });
        return res.json({ data });
    } catch (error) {
        console.error('Search patients error:', error);
        return res.status(500).json({ error: 'ค้นหารายชื่อผู้ป่วยไม่สำเร็จ' });
    }
});

const NETWORK_NOTE_RE = /^ระบบเชื่อมเครือข่าย\s+(\S+)/;

async function loadHospcodeNames(codes) {
    const unique = [...new Set(codes.filter(Boolean))];
    if (!unique.length) return {};
    const placeholders = unique.map(() => '?').join(',');
    const [rows] = await hosConnectionPool.execute(
        `SELECT hospcode, CAST(name AS BINARY) AS name_bin
         FROM hospcode
         WHERE hospcode IN (${placeholders})`,
        unique
    );
    const map = {};
    for (const row of rows) {
        map[row.hospcode] = decodeHosBuffer(row.name_bin);
    }
    return map;
}

function formatNetworkNote(note, hospNames) {
    if (!note) return note;
    const m = String(note).match(NETWORK_NOTE_RE);
    if (!m) return note;
    const code = m[1];
    const name = hospNames[code];
    if (!name) return note;
    return `ระบบเชื่อมเครือข่าย ${name} (${code})`;
}

router.get('/api/patients/:hn/allergies', requireLogin, async (req, res) => {
    try {
        const { hn } = req.params;
        const [rows] = await hosConnectionPool.execute(
            `SELECT
                o.hn,
                CAST(o.agent AS BINARY) AS agent_bin,
                HEX(o.agent) AS agent_hex,
                CAST(o.symptom AS BINARY) AS symptom_bin,
                o.report_date,
                CAST(o.note AS BINARY) AS note_bin,
                CAST(o.reporter AS BINARY) AS reporter_bin,
                o.begin_date,
                o.update_datetime,
                p.cid,
                CAST(IFNULL(p.pname,'') AS BINARY) AS pname_bin,
                CAST(IFNULL(p.fname,'') AS BINARY) AS fname_bin,
                CAST(IFNULL(p.lname,'') AS BINARY) AS lname_bin
             FROM opd_allergy o
             LEFT JOIN patient p ON p.hn = o.hn
             WHERE o.hn = ?
             ORDER BY o.update_datetime DESC, o.agent`,
            [hn]
        );

        const decoded = rows.map((row) => {
            const agent = decodeHosBuffer(row.agent_bin);
            const pname = decodeHosBuffer(row.pname_bin);
            const fname = decodeHosBuffer(row.fname_bin);
            const lname = decodeHosBuffer(row.lname_bin);
            const note = decodeHosBuffer(row.note_bin);
            return {
                hn: row.hn,
                agent,
                agent_hex: row.agent_hex,
                symptom: decodeHosBuffer(row.symptom_bin),
                report_date: row.report_date,
                note,
                reporter: decodeHosBuffer(row.reporter_bin),
                begin_date: row.begin_date,
                update_datetime: row.update_datetime,
                cid: row.cid,
                fullname: `${pname || ''}${fname || ''} ${lname || ''}`.trim(),
                no_sync: isExcluded(row.hn, agent, row.cid) || isExcluded(row.hn, row.agent_hex, row.cid),
            };
        });

        const hospCodes = decoded
            .map((row) => {
                const m = String(row.note || '').match(NETWORK_NOTE_RE);
                return m ? m[1] : null;
            })
            .filter(Boolean);
        const hospNames = await loadHospcodeNames(hospCodes);

        const data = decoded.map((row) => ({
            ...row,
            note: formatNetworkNote(row.note, hospNames),
        }));

        return res.json({ data });
    } catch (error) {
        console.error('Get allergies error:', error);
        return res.status(500).json({ error: 'โหลดรายการแพ้ยาไม่สำเร็จ' });
    }
});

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

router.delete('/api/patients/:hn/allergies', requireLogin, async (req, res) => {
    try {
        const { hn } = req.params;
        const { agent, agent_hex } = req.body || {};
        if (!agent && !agent_hex) {
            return res.status(400).json({ error: 'ต้องระบุชื่อยา (agent)' });
        }

        const [patients] = await hosConnectionPool.execute(
            'SELECT cid FROM patient WHERE hn = ? LIMIT 1',
            [hn]
        );
        const cid = patients.length ? patients[0].cid : null;

        let result;
        if (agent_hex) {
            [result] = await hosConnectionPool.execute(
                'DELETE FROM opd_allergy WHERE hn = ? AND HEX(agent) = ?',
                [hn, agent_hex]
            );
        } else {
            [result] = await hosConnectionPool.execute(
                'DELETE FROM opd_allergy WHERE hn = ? AND agent = ?',
                [hn, agent]
            );
        }

        await refreshPatientDrugallergy(hn);

        if (result.affectedRows > 0) {
            writeChangeLog({
                action: 'delete',
                source: 'manual',
                target_db: 'hos',
                target_table: 'opd_allergy',
                hn,
                cid,
                agent: agent || agent_hex,
                detail: 'ลบรายการแพ้ยาจากหน้า UI',
                created_by: req.session.user.logname,
            });
        }

        return res.json({
            ok: true,
            deleted: result.affectedRows || 0,
        });
    } catch (error) {
        console.error('Delete allergy error:', error);
        return res.status(500).json({ error: 'ลบรายการแพ้ยาไม่สำเร็จ' });
    }
});

router.post('/api/patients/:hn/no-sync', requireLogin, async (req, res) => {
    try {
        const { hn } = req.params;
        const { agent, cid, agent_hex } = req.body || {};
        if (!agent && !agent_hex) {
            return res.status(400).json({ error: 'ต้องระบุชื่อยา (agent)' });
        }

        let patientCid = cid || null;
        if (!patientCid) {
            const [patients] = await hosConnectionPool.execute(
                'SELECT cid FROM patient WHERE hn = ? LIMIT 1',
                [hn]
            );
            if (patients.length) {
                patientCid = patients[0].cid;
            }
        }

        let displayAgent = agent;
        if (!displayAgent && agent_hex) {
            displayAgent = decodeHosBuffer(Buffer.from(agent_hex, 'hex'));
        }

        const created_by = req.session.user.logname;
        const excludeResult = addExclude({
            hn,
            agent: displayAgent,
            cid: patientCid,
            created_by,
        });

        // ลบออกจาก hos ด้วย — inbound จะข้ามเพราะอยู่ใน sync_excluded
        let deleted = 0;
        if (agent_hex) {
            const [del] = await hosConnectionPool.execute(
                'DELETE FROM opd_allergy WHERE hn = ? AND HEX(agent) = ?',
                [hn, agent_hex]
            );
            deleted = del.affectedRows || 0;
        } else {
            const [del] = await hosConnectionPool.execute(
                'DELETE FROM opd_allergy WHERE hn = ? AND agent = ?',
                [hn, displayAgent]
            );
            deleted = del.affectedRows || 0;
        }

        await refreshPatientDrugallergy(hn);

        if (deleted > 0) {
            writeChangeLog({
                action: 'delete',
                source: 'manual',
                target_db: 'hos',
                target_table: 'opd_allergy',
                hn,
                cid: patientCid,
                agent: displayAgent,
                detail: 'ไม่ sync: ลบจาก hos และบันทึกข้าม inbound/outbound',
                created_by,
            });
        }

        return res.json({
            ok: true,
            inserted: excludeResult.changes > 0,
            deleted,
        });
    } catch (error) {
        console.error('No-sync error:', error);
        return res.status(500).json({ error: 'บันทึกไม่ sync ไม่สำเร็จ' });
    }
});

module.exports = router;
