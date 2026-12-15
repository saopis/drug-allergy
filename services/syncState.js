const CRON_INTERVAL_MS = 30 * 60 * 1000;

let syncing = false;
let lastSyncAt = null;

function getNextCronAt(from = new Date()) {
    const next = new Date(from);
    const minutes = next.getMinutes();
    if (minutes < 30) {
        next.setMinutes(30, 0, 0);
    } else {
        next.setHours(next.getHours() + 1, 0, 0, 0);
    }
    return next;
}

function getStatus() {
    return {
        syncing,
        lastSyncAt,
        nextSyncAt: getNextCronAt().toISOString(),
        intervalMs: CRON_INTERVAL_MS,
    };
}

function tryStartSync() {
    if (syncing) return false;
    syncing = true;
    return true;
}

function finishSync() {
    syncing = false;
    lastSyncAt = new Date().toISOString();
}

module.exports = {
    CRON_INTERVAL_MS,
    getNextCronAt,
    getStatus,
    tryStartSync,
    finishSync,
};
