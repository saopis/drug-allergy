const tbody = document.getElementById('excludesTableBody');
const listError = document.getElementById('listError');
const refreshBtn = document.getElementById('refreshExcludesBtn');
const undoModal = document.getElementById('undoConfirmModal');
const undoConfirmMeta = document.getElementById('undoConfirmMeta');
const undoConfirmText = document.getElementById('undoConfirmText');
const undoConfirmBtn = document.getElementById('undoConfirmBtn');
const undoCancelBtn = document.getElementById('undoCancelBtn');
const undoCancelBtn2 = document.getElementById('undoCancelBtn2');

let pendingUndoId = null;

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function showError(msg) {
    listError.hidden = !msg;
    listError.textContent = msg || '';
}

function openUndoConfirm(row) {
    pendingUndoId = row.id;
    undoConfirmMeta.textContent = `HN ${row.hn || '-'} · ${row.agent || '-'}`;
    undoConfirmText.textContent =
        'ยืนยัน Undo รายการนี้? จะดึงแพ้ยาจาก Central กลับเข้า hos แล้วลบออกจากรายการไม่ sync';
    undoModal.classList.add('open');
}

function closeUndoConfirm() {
    pendingUndoId = null;
    undoModal.classList.remove('open');
    undoConfirmBtn.disabled = false;
    undoConfirmBtn.classList.remove('loading');
    undoConfirmBtn.textContent = 'Undo';
}

async function loadExcludes() {
    showError('');
    tbody.innerHTML = '<tr class="no-click"><td colspan="7" class="loading">กำลังโหลด...</td></tr>';
    try {
        const { data } = await api('/api/excludes');
        if (!data.length) {
            tbody.innerHTML = '<tr class="no-click"><td colspan="7" class="empty">ยังไม่มีรายการไม่ sync</td></tr>';
            return;
        }

        tbody.innerHTML = data.map((row) => `
            <tr class="no-click">
                <td>${escapeHtml(row.hn || '-')}</td>
                <td>${escapeHtml(row.fullname || '-')}</td>
                <td>${escapeHtml(row.cid || '-')}</td>
                <td>${escapeHtml(row.agent || '-')}</td>
                <td>${escapeHtml(formatDateTime(row.created_at))}</td>
                <td>${escapeHtml(row.created_by || '-')}</td>
                <td>
                    <button type="button" class="btn btn-sm btn-undo"
                        data-id="${row.id}"
                        data-hn="${escapeHtml(row.hn || '')}"
                        data-agent="${escapeHtml(row.agent || '')}">
                        Undo
                    </button>
                </td>
            </tr>
        `).join('');
    } catch (err) {
        tbody.innerHTML = '<tr class="no-click"><td colspan="7" class="empty">โหลดไม่สำเร็จ</td></tr>';
        showError(err.message);
    }
}

tbody.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-undo');
    if (!btn) return;
    openUndoConfirm({
        id: btn.dataset.id,
        hn: btn.dataset.hn,
        agent: btn.dataset.agent,
    });
});

undoConfirmBtn.addEventListener('click', async () => {
    if (!pendingUndoId) return;
    undoConfirmBtn.disabled = true;
    undoConfirmBtn.classList.add('loading');
    undoConfirmBtn.textContent = 'กำลัง Undo';
    try {
        const result = await api(`/api/excludes/${pendingUndoId}/undo`, {
            method: 'POST',
            body: '{}',
        });
        closeUndoConfirm();
        await loadExcludes();
        if (result.message) {
            alert(result.message);
        }
    } catch (err) {
        alert(err.message);
        undoConfirmBtn.disabled = false;
        undoConfirmBtn.classList.remove('loading');
        undoConfirmBtn.textContent = 'Undo';
    }
});

undoCancelBtn.addEventListener('click', closeUndoConfirm);
undoCancelBtn2.addEventListener('click', closeUndoConfirm);
undoModal.addEventListener('click', (e) => {
    if (e.target === undoModal) closeUndoConfirm();
});

refreshBtn.addEventListener('click', loadExcludes);
loadExcludes();
