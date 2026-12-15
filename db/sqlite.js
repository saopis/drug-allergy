const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const dataDir = path.join(__dirname, '..', 'data');
const dbPath = process.env.SQLITE_PATH || path.join(dataDir, 'drugalergy.db');

if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}

const db = new Database(dbPath);

db.pragma('journal_mode = WAL');

db.exec(`
    CREATE TABLE IF NOT EXISTS sync_excluded (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        hn TEXT NOT NULL,
        agent TEXT NOT NULL,
        cid TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        created_by TEXT,
        UNIQUE(hn, agent)
    );

    CREATE TABLE IF NOT EXISTS synce_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sync_type TEXT NOT NULL,
        status TEXT NOT NULL,
        message TEXT,
        started_at TEXT,
        ended_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS synce_changes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL,
        source TEXT NOT NULL,
        target_db TEXT,
        target_table TEXT,
        hn TEXT,
        cid TEXT,
        agent TEXT,
        detail TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS user_permission (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        loginname TEXT NOT NULL UNIQUE,
        name TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        created_by TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_synce_logs_created_at ON synce_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_sync_excluded_hn_agent ON sync_excluded(hn, agent);
    CREATE INDEX IF NOT EXISTS idx_synce_changes_created_at ON synce_changes(created_at);
    CREATE INDEX IF NOT EXISTS idx_user_permission_loginname ON user_permission(loginname);
`);

function ensureColumn(table, column, definition) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === column)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
}

// migrate ชื่อเดิม synce__explode → sync_excluded
const hasOldExclude = db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='synce__explode'"
).get();
if (hasOldExclude) {
    db.exec(`
        INSERT OR IGNORE INTO sync_excluded (id, hn, agent, cid, created_at, created_by)
        SELECT id, hn, agent, cid, created_at, created_by FROM synce__explode;
        DROP TABLE synce__explode;
    `);
}

ensureColumn('synce_changes', 'target_db', 'TEXT');
ensureColumn('synce_changes', 'target_table', 'TEXT');

function purgeOldLogs() {
    return db.prepare(`
        DELETE FROM synce_logs
        WHERE created_at < datetime('now', 'localtime', '-3 months')
    `).run();
}

function purgeOldChanges() {
    return db.prepare(`
        DELETE FROM synce_changes
        WHERE created_at < datetime('now', 'localtime', '-3 months')
    `).run();
}

function purgeOldHistory() {
    purgeOldLogs();
    purgeOldChanges();
}

function getExcludeList() {
    return db.prepare('SELECT hn, agent, cid FROM sync_excluded').all();
}

function listExcludes() {
    return db.prepare(`
        SELECT id, hn, agent, cid, created_at, created_by
        FROM sync_excluded
        ORDER BY created_at DESC, id DESC
    `).all();
}

function getExcludeById(id) {
    return db.prepare(`
        SELECT id, hn, agent, cid, created_at, created_by
        FROM sync_excluded
        WHERE id = ?
    `).get(id);
}

function removeExclude(id) {
    return db.prepare('DELETE FROM sync_excluded WHERE id = ?').run(id);
}

function isExcluded(hn, agent, cid) {
    const byHn = db.prepare(
        'SELECT 1 FROM sync_excluded WHERE hn = ? AND agent = ? LIMIT 1'
    ).get(hn, agent);
    if (byHn) return true;
    if (cid) {
        const byCid = db.prepare(
            'SELECT 1 FROM sync_excluded WHERE cid = ? AND agent = ? LIMIT 1'
        ).get(cid, agent);
        if (byCid) return true;
    }
    return false;
}

function addExclude({ hn, agent, cid, created_by }) {
    return db.prepare(`
        INSERT OR IGNORE INTO sync_excluded (hn, agent, cid, created_by)
        VALUES (?, ?, ?, ?)
    `).run(hn, agent, cid || null, created_by || null);
}

function writeSyncLog({ sync_type, status, message, started_at, ended_at }) {
    purgeOldLogs();
    return db.prepare(`
        INSERT INTO synce_logs (sync_type, status, message, started_at, ended_at)
        VALUES (?, ?, ?, ?, ?)
    `).run(sync_type, status, message || null, started_at || null, ended_at || null);
}

function listSyncLogs(limit = 200) {
    purgeOldLogs();
    return db.prepare(`
        SELECT id, sync_type, status, message, started_at, ended_at, created_at
        FROM synce_logs
        ORDER BY id DESC
        LIMIT ?
    `).all(limit);
}

function writeChangeLog({ action, source, target_db, target_table, hn, cid, agent, detail, created_by }) {
    purgeOldChanges();
    return db.prepare(`
        INSERT INTO synce_changes
            (action, source, target_db, target_table, hn, cid, agent, detail, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        action,
        source,
        target_db || null,
        target_table || null,
        hn || null,
        cid || null,
        agent || null,
        detail || null,
        created_by || null
    );
}

function listChangeLogs(limit = 200) {
    purgeOldChanges();
    return db.prepare(`
        SELECT id, action, source, target_db, target_table, hn, cid, agent, detail, created_by, created_at
        FROM synce_changes
        ORDER BY id DESC
        LIMIT ?
    `).all(limit);
}

function countPermissions() {
    return db.prepare('SELECT COUNT(*) AS c FROM user_permission').get().c;
}

function hasPermission(loginname) {
    if (!loginname) return false;
    // bootstrap: ถ้ายังไม่มีใครในตาราง ให้ผ่านได้ เพื่อตั้งค่าสิทธิ์ครั้งแรก
    if (countPermissions() === 0) return true;
    return !!db.prepare(
        'SELECT 1 FROM user_permission WHERE loginname = ? LIMIT 1'
    ).get(loginname);
}

function listPermissions() {
    return db.prepare(`
        SELECT id, loginname, name, created_at, created_by
        FROM user_permission
        ORDER BY loginname
    `).all();
}

function addPermission({ loginname, name, created_by }) {
    return db.prepare(`
        INSERT OR IGNORE INTO user_permission (loginname, name, created_by)
        VALUES (?, ?, ?)
    `).run(loginname, name || null, created_by || null);
}

function removePermission(id) {
    return db.prepare('DELETE FROM user_permission WHERE id = ?').run(id);
}

function removePermissionByLoginname(loginname) {
    return db.prepare('DELETE FROM user_permission WHERE loginname = ?').run(loginname);
}

module.exports = {
    db,
    dbPath,
    purgeOldLogs,
    purgeOldChanges,
    purgeOldHistory,
    getExcludeList,
    listExcludes,
    getExcludeById,
    removeExclude,
    isExcluded,
    addExclude,
    writeSyncLog,
    listSyncLogs,
    writeChangeLog,
    listChangeLogs,
    countPermissions,
    hasPermission,
    listPermissions,
    addPermission,
    removePermission,
    removePermissionByLoginname,
};
