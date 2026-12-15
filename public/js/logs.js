const logsTbody = document.getElementById('logsTableBody');
const changesTbody = document.getElementById('changesTableBody');
const listError = document.getElementById('listError');
const changesError = document.getElementById('changesError');
const refreshBtn = document.getElementById('refreshLogsBtn');
const syncNowBtn = document.getElementById('syncNowBtn');
const syncCountdown = document.getElementById('syncCountdown');
const tabs = document.querySelectorAll('.tab');
const panels = document.querySelectorAll('.tab-panel');

const SYNC_TYPE_LABEL = {
    first: 'First sync',
    outbound: 'HOS → Central',
    inbound: 'Central → HOS',
};

const ACTION_LABEL = {
    insert: 'เพิ่ม',
    update: 'แก้ไข',
    delete: 'ลบ',
};

const SOURCE_LABEL = {
    first: 'First sync',
    outbound: 'HOS → Central',
    inbound: 'Central → HOS',
    manual: 'จากหน้า UI',
};

const DB_LABEL = {
    hos: 'hos (โรงพยาบาล)',
    central: 'central (ศูนย์กลาง)',
};

let activeTab = 'changes';
let nextSyncAtMs = null;
let countdownTimer = null;
let isSyncing = false;
let cronWatchPromise = null;

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function showError(el, msg) {
    el.hidden = !msg;
    el.textContent = msg || '';
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatCountdown(ms) {
    if (ms <= 0) return '00:00';
    const totalSec = Math.floor(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function setSyncLoading(loading) {
    isSyncing = loading;
    syncNowBtn.disabled = loading;
    refreshBtn.disabled = loading;
    if (loading) {
        syncNowBtn.classList.add('loading');
        syncNowBtn.textContent = 'กำลัง Sync';
        syncCountdown.textContent = 'กำลัง Sync...';
    } else {
        syncNowBtn.classList.remove('loading');
        syncNowBtn.textContent = 'Sync';
    }
}

function updateCountdownLabel() {
    if (isSyncing) {
        syncCountdown.textContent = 'กำลัง Sync...';
        return;
    }
    if (!nextSyncAtMs) {
        syncCountdown.textContent = 'นับถอยหลังรอบถัดไป: --:--';
        return;
    }
    const remain = nextSyncAtMs - Date.now();
    if (remain <= 0) {
        syncCountdown.textContent = 'กำลัง Sync...';
        if (!cronWatchPromise) {
            cronWatchPromise = watchScheduledSync().finally(() => {
                cronWatchPromise = null;
            });
        }
        return;
    }
    syncCountdown.textContent = `นับถอยหลังรอบถัดไป: ${formatCountdown(remain)}`;
}

function startCountdown() {
    if (countdownTimer) clearInterval(countdownTimer);
    updateCountdownLabel();
    countdownTimer = setInterval(updateCountdownLabel, 1000);
}

async function refreshSyncStatus() {
    try {
        const status = await api('/api/sync/status');
        nextSyncAtMs = status.nextSyncAt ? new Date(status.nextSyncAt).getTime() : null;
        if (status.syncing) {
            setSyncLoading(true);
            if (!cronWatchPromise) {
                cronWatchPromise = watchScheduledSync().finally(() => {
                    cronWatchPromise = null;
                });
            }
        } else if (!isSyncing) {
            setSyncLoading(false);
            updateCountdownLabel();
        }
    } catch (_) {
        /* ignore */
    }
}

async function watchScheduledSync() {
    setSyncLoading(true);
    let sawSyncing = false;
    const started = Date.now();
    const maxWaitMs = 15 * 60 * 1000;
    const startGraceMs = 90 * 1000;

    try {
        while (Date.now() - started < maxWaitMs) {
            const status = await api('/api/sync/status');
            nextSyncAtMs = status.nextSyncAt ? new Date(status.nextSyncAt).getTime() : null;

            if (status.syncing) {
                sawSyncing = true;
                await sleep(1500);
                continue;
            }

            if (sawSyncing) {
                break;
            }

            // รอให้ cron เริ่ม (อาจดีเลย์เล็กน้อยหลังครบเวลา)
            if (Date.now() - started < startGraceMs) {
                await sleep(1500);
                continue;
            }

            break;
        }

        setActiveTab('changes');
        await loadChangeLogs();
        await loadSyncLogs();
    } catch (_) {
        /* ignore poll errors */
    } finally {
        setSyncLoading(false);
        try {
            const status = await api('/api/sync/status');
            nextSyncAtMs = status.nextSyncAt ? new Date(status.nextSyncAt).getTime() : null;
        } catch (_) {
            /* ignore */
        }
        updateCountdownLabel();
    }
}

function setActiveTab(tabName) {
    activeTab = tabName;
    tabs.forEach((tab) => {
        const selected = tab.dataset.tab === tabName;
        tab.classList.toggle('active', selected);
        tab.setAttribute('aria-selected', selected ? 'true' : 'false');
    });
    panels.forEach((panel) => {
        const selected = panel.dataset.panel === tabName;
        panel.classList.toggle('active', selected);
        panel.hidden = !selected;
    });
}

async function loadSyncLogs() {
    showError(listError, '');
    logsTbody.innerHTML = '<tr class="no-click"><td colspan="6" class="loading">กำลังโหลด...</td></tr>';
    try {
        const { data } = await api('/api/logs');
        if (!data.length) {
            logsTbody.innerHTML = '<tr class="no-click"><td colspan="6" class="empty">ยังไม่มีประวัติ sync</td></tr>';
            return;
        }

        logsTbody.innerHTML = data.map((row) => {
            const statusBadge = row.status === 'error'
                ? '<span class="badge badge-error">error</span>'
                : '<span class="badge badge-success">success</span>';
            const msgClass = row.status === 'error' ? 'message-cell' : 'message-cell ok';
            return `
                <tr class="no-click">
                    <td>${escapeHtml(formatDateTime(row.created_at))}</td>
                    <td>${escapeHtml(SYNC_TYPE_LABEL[row.sync_type] || row.sync_type)}</td>
                    <td>${statusBadge}</td>
                    <td>${escapeHtml(formatDateTime(row.started_at))}</td>
                    <td>${escapeHtml(formatDateTime(row.ended_at))}</td>
                    <td class="${msgClass}">${escapeHtml(row.message || '-')}</td>
                </tr>
            `;
        }).join('');
    } catch (err) {
        logsTbody.innerHTML = '<tr class="no-click"><td colspan="6" class="empty">โหลดไม่สำเร็จ</td></tr>';
        showError(listError, err.message);
    }
}

async function loadChangeLogs() {
    showError(changesError, '');
    changesTbody.innerHTML = '<tr class="no-click"><td colspan="10" class="loading">กำลังโหลด...</td></tr>';
    try {
        const { data } = await api('/api/logs/changes');
        if (!data.length) {
            changesTbody.innerHTML = '<tr class="no-click"><td colspan="10" class="empty">ยังไม่มีประวัติอัปเดทข้อมูล</td></tr>';
            return;
        }

        changesTbody.innerHTML = data.map((row) => {
            const actionClass = `badge badge-${row.action || 'muted'}`;
            const actionText = ACTION_LABEL[row.action] || row.action;
            const dbText = DB_LABEL[row.target_db] || row.target_db || '-';
            const tableText = row.target_table || '-';
            return `
                <tr class="no-click">
                    <td>${escapeHtml(formatDateTime(row.created_at))}</td>
                    <td>
                        <span class="${actionClass}">${escapeHtml(actionText)}</span>
                        <div class="allergy-meta">${escapeHtml(actionText)}ใน ${escapeHtml(dbText)} ตาราง ${escapeHtml(tableText)}</div>
                    </td>
                    <td>${escapeHtml(dbText)}</td>
                    <td><code>${escapeHtml(tableText)}</code></td>
                    <td>${escapeHtml(SOURCE_LABEL[row.source] || row.source)}</td>
                    <td>${escapeHtml(row.hn || '-')}</td>
                    <td>${escapeHtml(row.cid || '-')}</td>
                    <td>${escapeHtml(row.agent || '-')}</td>
                    <td class="message-cell ok">${escapeHtml(row.detail || '-')}</td>
                    <td>${escapeHtml(row.created_by || '-')}</td>
                </tr>
            `;
        }).join('');
    } catch (err) {
        changesTbody.innerHTML = '<tr class="no-click"><td colspan="10" class="empty">โหลดไม่สำเร็จ</td></tr>';
        showError(changesError, err.message);
    }
}

async function refreshActiveTab() {
    if (activeTab === 'changes') {
        await loadChangeLogs();
    } else {
        await loadSyncLogs();
    }
}

async function runSyncNow() {
    if (isSyncing) return;
    showError(listError, '');
    showError(changesError, '');
    setSyncLoading(true);
    try {
        const result = await api('/api/sync', { method: 'POST', body: '{}' });
        nextSyncAtMs = result.nextSyncAt ? new Date(result.nextSyncAt).getTime() : null;
        setActiveTab('changes');
        await loadChangeLogs();
        await loadSyncLogs();
    } catch (err) {
        showError(activeTab === 'changes' ? changesError : listError, err.message);
    } finally {
        setSyncLoading(false);
        await refreshSyncStatus();
        updateCountdownLabel();
    }
}

tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
        setActiveTab(tab.dataset.tab);
        refreshActiveTab();
    });
});

refreshBtn.addEventListener('click', refreshActiveTab);
syncNowBtn.addEventListener('click', runSyncNow);

setActiveTab('changes');
loadChangeLogs();
loadSyncLogs();
refreshSyncStatus().then(startCountdown);
