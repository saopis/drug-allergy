const dayjs = require('dayjs');
const buddhistEra = require('dayjs/plugin/buddhistEra');
dayjs.extend(buddhistEra);
require('dayjs/locale/th');
dayjs.locale('th');

const { hosConnectionPool, centralConnectionPool, HPCODE } = require('../configs');
const { isExcluded, writeSyncLog, writeChangeLog } = require('../db/sqlite');

function formatNow() {
    return dayjs().format('DD-MM-BBBB HH:mm:ss');
}

async function withSyncLog(sync_type, fn) {
    const started_at = formatNow();
    try {
        const result = await fn(started_at);
        const ended_at = formatNow();
        writeSyncLog({
            sync_type,
            status: 'success',
            message: (result && result.message) || 'สำเร็จ',
            started_at,
            ended_at,
        });
        return { ...result, status: 'success', start: started_at, end: ended_at };
    } catch (error) {
        const ended_at = formatNow();
        const message = error && error.message ? error.message : String(error);
        console.error(`[${sync_type}]`, error);
        writeSyncLog({
            sync_type,
            status: 'error',
            message,
            started_at,
            ended_at,
        });
        return { status: 'error', message, start: started_at, end: ended_at };
    }
}

async function drugallergy_first_sync() {
    return withSyncLog('first', async (start) => {
        console.log('================ START FIRST SYNC DRUG_ALLERGY ====================');
        console.log(start);
        console.log('====================================');

        const [opdAllergyFromHosArray1] = await hosConnectionPool.execute(
            `SELECT p.hn, p.cid, o.agent, p.hcode, o.update_datetime
             FROM opd_allergy o
             INNER JOIN patient p ON o.hn = p.hn`
        );

        if (opdAllergyFromHosArray1.length > 0) {
            for (const opdAllergyFromHos1 of opdAllergyFromHosArray1) {
                const { hn, cid, agent, hcode, update_datetime } = opdAllergyFromHos1;

                if (isExcluded(hn, agent, cid)) {
                    console.log(`Skip exclude (first): HN=${hn} agent=${agent}`);
                    continue;
                }

                const [dgAllergyFromCentralArray] = await centralConnectionPool.execute(
                    `SELECT o.drugname FROM dg_allergy o WHERE o.cid=? AND o.drugname=? AND o.hcode=?`,
                    [cid, agent, hcode]
                );

                if (dgAllergyFromCentralArray.length < 1) {
                    const [opdAllergyFromHosArray2] = await hosConnectionPool.execute(
                        `SELECT p.cid, CONCAT(p.pname,p.fname,' ',p.lname) AS fulname, p.birthday,
                                p.addrpart, p.road, p.moopart, p.tmbpart, p.amppart, p.chwpart,
                                '' AS addre, o.agent, o.symptom, o.relation_level, o.report_date,
                                p.hcode AS hcode_n
                         FROM opd_allergy o
                         LEFT JOIN patient p ON o.hn = p.hn
                         LEFT JOIN thaiaddress t1 ON CONCAT(p.chwpart,p.amppart,p.tmbpart) = t1.addressid
                         WHERE p.cid=? AND o.agent=? AND p.hcode=? AND p.cid<>'' AND p.fname<>''`,
                        [cid, agent, hcode]
                    );

                    for (const opdAllergyFromHos2 of opdAllergyFromHosArray2) {
                        const {
                            cid: cids,
                            fulname,
                            birthday,
                            addrpart,
                            road,
                            moopart,
                            tmbpart,
                            amppart,
                            chwpart,
                            addre,
                            agent: agents,
                            symptom,
                            relation_level,
                            report_date,
                            hcode_n,
                        } = opdAllergyFromHos2;

                        await centralConnectionPool.execute(
                            `INSERT INTO dg_allergy
                             (\`cid\`, \`pname\`, \`ages\`, \`nhome\`, \`roads\`, \`moo\`, \`tumbol\`,
                              \`ampur\`, \`pvince\`, \`addre\`, \`drugname\`, \`smptom\`, \`level\`,
                              \`datekey\`, \`hcode\`, \`actives\`)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Y')`,
                            [
                                cids, fulname, birthday, addrpart, road, moopart, tmbpart,
                                amppart, chwpart, addre, agents, symptom, relation_level,
                                report_date, hcode_n,
                            ]
                        );

                        writeChangeLog({
                            action: 'insert',
                            source: 'first',
                            target_db: 'central',
                            target_table: 'dg_allergy',
                            hn,
                            cid: cids,
                            agent: agents,
                            detail: `เพิ่มแพ้ยาไป Central (hcode ${hcode_n})`,
                        });

                        console.log('================ INSERT SUCCESSFULLY!! ====================');
                        console.log({
                            update_datetime: dayjs(update_datetime).format('DD-MM-BBBB HH:mm:ss'),
                            hcode_n,
                            cids,
                            agents,
                            message:
                                dayjs(update_datetime).format('DD-MM-BBBB HH:mm:ss') +
                                ' : ' +
                                hcode_n +
                                ' ' +
                                cids +
                                '=' +
                                agents,
                        });
                        console.log('====================================');
                    }
                }
            }
        }

        const end = formatNow();
        console.log('================= END FIRST SYNC DRUG_ALLERGY ===================');
        console.log(end);
        console.log('====================================');
        return { message: 'First sync drug allergy completed successfully.', start, end };
    });
}

async function drugallergy_sync() {
    return withSyncLog('outbound', async (start) => {
        console.log('================ START SYNC DRUG_ALLERGY ====================');
        console.log(start);
        console.log('====================================');

        const [opdAllergyFromHosArray1] = await hosConnectionPool.execute(
            `SELECT p.hn, p.cid, o.agent, p.hcode, o.update_datetime
             FROM opd_allergy o
             INNER JOIN patient p ON o.hn = p.hn
             WHERE o.update_datetime >= (SELECT CONCAT(date(NOW() - INTERVAL 5 DAY),' 00:00:01'))`
        );

        if (opdAllergyFromHosArray1.length > 0) {
            for (const opdAllergyFromHos1 of opdAllergyFromHosArray1) {
                const { hn, cid, agent, hcode, update_datetime } = opdAllergyFromHos1;

                if (isExcluded(hn, agent, cid)) {
                    console.log(`Skip exclude (outbound): HN=${hn} agent=${agent}`);
                    continue;
                }

                const [dgAllergyFromCentralArray] = await centralConnectionPool.execute(
                    `SELECT o.drugname FROM dg_allergy o WHERE o.cid=? AND o.drugname=? AND o.hcode=?`,
                    [cid, agent, hcode]
                );

                if (dgAllergyFromCentralArray.length < 1) {
                    const [opdAllergyFromHosArray2] = await hosConnectionPool.execute(
                        `SELECT p.cid, CONCAT(p.pname,p.fname,' ',p.lname) AS fulname, p.birthday,
                                p.addrpart, p.road, p.moopart, p.tmbpart, p.amppart, p.chwpart,
                                '' AS addre, o.agent, o.symptom, o.relation_level, o.report_date,
                                p.hcode AS hcode_n
                         FROM opd_allergy o
                         LEFT JOIN patient p ON o.hn = p.hn
                         LEFT JOIN thaiaddress t1 ON CONCAT(p.chwpart,p.amppart,p.tmbpart) = t1.addressid
                         WHERE p.cid=? AND o.agent=? AND p.hcode=? AND p.cid<>'' AND p.fname<>''`,
                        [cid, agent, hcode]
                    );

                    for (const opdAllergyFromHos2 of opdAllergyFromHosArray2) {
                        const {
                            cid: cids,
                            fulname,
                            birthday,
                            addrpart,
                            road,
                            moopart,
                            tmbpart,
                            amppart,
                            chwpart,
                            addre,
                            agent: agents,
                            symptom,
                            relation_level,
                            report_date,
                            hcode_n,
                        } = opdAllergyFromHos2;

                        await centralConnectionPool.execute(
                            `INSERT INTO dg_allergy
                             (\`cid\`, \`pname\`, \`ages\`, \`nhome\`, \`roads\`, \`moo\`, \`tumbol\`,
                              \`ampur\`, \`pvince\`, \`addre\`, \`drugname\`, \`smptom\`, \`level\`,
                              \`datekey\`, \`hcode\`, \`actives\`)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Y')`,
                            [
                                cids, fulname, birthday, addrpart, road, moopart, tmbpart,
                                amppart, chwpart, addre, agents, symptom, relation_level,
                                report_date, hcode_n,
                            ]
                        );

                        writeChangeLog({
                            action: 'insert',
                            source: 'outbound',
                            target_db: 'central',
                            target_table: 'dg_allergy',
                            hn,
                            cid: cids,
                            agent: agents,
                            detail: `เพิ่มแพ้ยาไป Central (hcode ${hcode_n})`,
                        });

                        console.log('================ INSERT SUCCESSFULLY!! ====================');
                        console.log({
                            update_datetime: dayjs(update_datetime).format('DD-MM-BBBB HH:mm:ss'),
                            hcode_n,
                            cids,
                            agents,
                            message:
                                dayjs(update_datetime).format('DD-MM-BBBB HH:mm:ss') +
                                ' : ' +
                                hcode_n +
                                ' ' +
                                cids +
                                '=' +
                                agents,
                        });
                        console.log('====================================');
                    }
                }
            }
        }

        const end = formatNow();
        console.log('================= END SYNC DRUG_ALLERGY ===================');
        console.log(end);
        console.log('====================================');
        return { message: 'Sync drug allergy completed successfully.', start, end };
    });
}

async function syncHN() {
    return withSyncLog('inbound', async (start) => {
        console.log('================ START SYNC HN ====================');
        console.log(start);
        console.log('====================================');

        const daten1 = dayjs().format('YYYY-MM-DD');
        const daten2 = dayjs().format('YYYY-MM-DD HH:mm:ss');

        const [dgAllergyArray] = await centralConnectionPool.execute(
            `SELECT d.hcode, d.cid, d.drugname, d.smptom
             FROM dg_allergy d
             WHERE d.hcode <> ?
               AND d.cid IS NOT null
               AND d.cid NOT IN ('','0000000000000','1111111111111','1111111111119','3940500008261')
               AND d.drugname NOT LIKE '%ckd%'
               AND d.drugname NOT IN (
                   'DICLOFENAC','IBUPROFEN','IBUPROFENSYR.','INDOMETHACIN',
                   'MEFENAMICACID','METFORMIN','MILK OF MAGNESIA'
               )
             ORDER BY d.hcode`,
            [HPCODE]
        );

        if (dgAllergyArray.length > 0) {
            for (const dgAllergy of dgAllergyArray) {
                const hcodehos = dgAllergy.hcode;
                const cidhos = dgAllergy.cid;
                const drugnamehos = dgAllergy.drugname;
                const smptom = dgAllergy.smptom;
                const dgnote = 'ระบบเชื่อมเครือข่าย ' + hcodehos;

                const [dataFromHosArray] = await hosConnectionPool.execute(
                    'SELECT p.hn FROM patient p WHERE p.cid=?',
                    [cidhos]
                );

                if (dataFromHosArray.length > 0) {
                    for (const dataFromHos of dataFromHosArray) {
                        const hnhos = dataFromHos.hn;

                        if (isExcluded(hnhos, drugnamehos, cidhos)) {
                            console.log(`Skip exclude (inbound): HN=${hnhos} agent=${drugnamehos}`);
                            continue;
                        }

                        const [insertResult] = await hosConnectionPool.execute(
                            `INSERT IGNORE INTO opd_allergy
                             (hn, report_date, agent, symptom, reporter, note, begin_date,
                              department, entry_datetime, update_datetime, force_no_order,
                              opd_allergy_alert_type_id, patient_cid)
                             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                            [
                                hnhos, daten1, drugnamehos, smptom, hcodehos, dgnote, daten1,
                                'OPD', daten2, daten2, 'Y', '1', cidhos,
                            ]
                        );

                        if (insertResult.affectedRows > 0) {
                            writeChangeLog({
                                action: 'insert',
                                source: 'inbound',
                                target_db: 'hos',
                                target_table: 'opd_allergy',
                                hn: hnhos,
                                cid: cidhos,
                                agent: drugnamehos,
                                detail: `รับแพ้ยาจาก Central (hcode ${hcodehos}) อาการ: ${smptom || '-'}`,
                            });
                            console.log('================INSERT SUCCESSFULLY!!====================');
                            console.log(`${hnhos} = ${drugnamehos}`);
                            console.log('====================================');
                        }
                    }
                }
            }
        }

        const [patientArray] = await hosConnectionPool.execute(
            `SELECT DISTINCT(pt.hn) AS dhn
             FROM patient pt
             INNER JOIN opd_allergy oa ON pt.hn = oa.hn
             WHERE pt.drugallergy IS NULL OR pt.drugallergy = ''`
        );

        if (patientArray.length > 0) {
            for (const patient of patientArray) {
                const dhn = patient.dhn;
                const [opdAllergy] = await hosConnectionPool.execute(
                    'SELECT GROUP_CONCAT(agent) AS gds FROM opd_allergy WHERE hn=?',
                    [dhn]
                );
                for (const opd of opdAllergy) {
                    const gds = opd.gds;
                    await hosConnectionPool.execute(
                        'UPDATE patient SET drugallergy=? WHERE hn=?',
                        [gds, dhn]
                    );
                    writeChangeLog({
                        action: 'update',
                        source: 'inbound',
                        target_db: 'hos',
                        target_table: 'patient',
                        hn: dhn,
                        agent: gds,
                        detail: `อัปเดต patient.drugallergy = ${gds || ''}`,
                    });
                    console.log('================UPDATE SUCCESSFULLY!!====================');
                    console.log(` HN:${dhn} -> drugallergy = ${gds}`);
                    console.log('====================================');
                }
            }
        }

        const end = formatNow();
        console.log('================ END SYNC HN ====================');
        console.log(end);
        console.log('====================================');
        return { message: 'Sync HN completed successfully.', start, end };
    });
}

module.exports = {
    drugallergy_first_sync,
    drugallergy_sync,
    syncHN,
};
