const iconv = require('iconv-lite');

function toBuffer(value) {
    if (value == null) return null;
    if (Buffer.isBuffer(value)) return value;
    if (value && value.type === 'Buffer' && Array.isArray(value.data)) {
        return Buffer.from(value.data);
    }
    if (typeof value === 'string') return null;
    return null;
}

function isValidUtf8Continuation(byte) {
    return byte >= 0x80 && byte <= 0xbf;
}

/**
 * UTF-8 ภาษาไทย: E0 B8/B9 ตามด้วย continuation 80-BF
 * TIS-620 ก็มี E0 B8 ได้ (เช่น "เธ") แต่ไบต์ที่ 3 มักอยู่นอกช่วง 80-BF
 */
function countValidUtf8ThaiChars(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 3) return 0;
    let hits = 0;
    for (let i = 0; i < buf.length - 2; i++) {
        if (
            buf[i] === 0xe0 &&
            (buf[i + 1] === 0xb8 || buf[i + 1] === 0xb9) &&
            isValidUtf8Continuation(buf[i + 2])
        ) {
            hits += 1;
            i += 2;
        }
    }
    return hits;
}

function countNonAscii(buf) {
    let n = 0;
    for (let i = 0; i < buf.length; i++) {
        if (buf[i] >= 0x80) n += 1;
    }
    return n;
}

function isLikelyUtf8Thai(buf) {
    const hits = countValidUtf8ThaiChars(buf);
    if (hits < 1) return false;
    const nonAscii = countNonAscii(buf);
    // ลำดับ UTF-8 ไทย (3 ไบต์/ตัว) ควรครอบคลุมส่วนใหญ่ของไบต์ที่ไม่ใช่ ASCII
    return hits * 3 >= nonAscii * 0.75;
}

function decodeHosBuffer(value) {
    const buf = toBuffer(value);
    if (!buf) {
        return value == null ? value : String(value);
    }
    if (buf.length === 0) return '';

    if (isLikelyUtf8Thai(buf)) {
        return buf.toString('utf8');
    }
    return iconv.decode(buf, 'tis620');
}

function decodeHosHexList(hexList, sep = '|') {
    if (!hexList) return '';
    return String(hexList)
        .split(sep)
        .filter(Boolean)
        .map((hex) => {
            try {
                return decodeHosBuffer(Buffer.from(hex, 'hex'));
            } catch (_) {
                return hex;
            }
        })
        .join(', ');
}

function decodeRowBuffers(row, fields) {
    const out = { ...row };
    for (const field of fields) {
        if (Object.prototype.hasOwnProperty.call(out, field)) {
            out[field] = decodeHosBuffer(out[field]);
        }
    }
    return out;
}

module.exports = {
    decodeHosBuffer,
    decodeHosHexList,
    decodeRowBuffers,
};
