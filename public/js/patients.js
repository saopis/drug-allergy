const patientSearch = document.getElementById('patientSearch');
const searchBtn = document.getElementById('searchBtn');
const tbody = document.getElementById('patientTableBody');
const listError = document.getElementById('listError');
const modal = document.getElementById('allergyModal');
const modalTitle = document.getElementById('modalTitle');
const modalMeta = document.getElementById('modalMeta');
const modalBody = document.getElementById('modalBody');
const closeModalBtn = document.getElementById('closeModalBtn');

let currentHn = null;
let debounceTimer = null;

function showError(msg) {
    listError.hidden = !msg;
    listError.textContent = msg || '';
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

async function loadPatients(q = '') {
    showError('');
    tbody.innerHTML = '<tr class="no-click"><td colspan="4" class="loading">กำลังโหลด...</td></tr>';
    try {
        const qs = q ? `?q=${encodeURIComponent(q)}` : '';
        const { data } = await api(`/api/patients${qs}`);
        if (!data.length) {
            tbody.innerHTML = '<tr class="no-click"><td colspan="4" class="empty">ไม่พบข้อมูล</td></tr>';
            return;
        }
        tbody.innerHTML = data.map((row) => `
            <tr data-hn="${escapeHtml(row.hn)}">
                <td>${escapeHtml(row.hn)}</td>
                <td>${escapeHtml(row.fullname)}</td>
                <td>${escapeHtml(row.allergy_count)}</td>
                <td>${escapeHtml(row.agents || '-')}</td>
            </tr>
        `).join('');
    } catch (err) {
        tbody.innerHTML = '<tr class="no-click"><td colspan="4" class="empty">โหลดไม่สำเร็จ</td></tr>';
        showError(err.message);
    }
}

async function openAllergyModal(hn) {
    currentHn = hn;
    modal.classList.add('open');
    modalTitle.textContent = `รายการแพ้ยา HN ${hn}`;
    modalMeta.textContent = '';
    modalBody.innerHTML = '<div class="loading">กำลังโหลด...</div>';

    try {
        const { data } = await api(`/api/patients/${encodeURIComponent(hn)}/allergies`);
        if (!data.length) {
            modalBody.innerHTML = '<div class="empty">ไม่มีรายการแพ้ยา</div>';
            return;
        }
        const fullname = data[0].fullname || '';
        modalMeta.textContent = fullname;

        modalBody.innerHTML = data.map((item) => `
            <div class="allergy-item" data-agent="${escapeHtml(item.agent)}">
                <div class="allergy-top">
                    <div>
                        <div class="allergy-name">${escapeHtml(item.agent)}</div>
                        <div class="allergy-meta">
                            อาการ: ${escapeHtml(item.symptom || '-')}
                            <br>วันที่รายงาน: ${escapeHtml(formatDateTime(item.report_date))}
                            <br>หมายเหตุ: ${escapeHtml(item.note || '-')}
                            ${item.no_sync ? '<br><span class="badge badge-warn">ไม่ sync</span>' : ''}
                        </div>
                    </div>
                    <div class="allergy-actions">
                        <button type="button" class="btn btn-warn btn-sm btn-no-sync"
                            data-agent="${escapeHtml(item.agent)}"
                            data-agent-hex="${escapeHtml(item.agent_hex || '')}"
                            data-cid="${escapeHtml(item.cid || '')}"
                            ${item.no_sync ? 'disabled' : ''}>
                            ${item.no_sync ? 'ตั้งไม่ sync แล้ว' : 'ไม่ sync'}
                        </button>
                        <button type="button" class="btn btn-danger btn-sm btn-delete"
                            data-agent="${escapeHtml(item.agent)}"
                            data-agent-hex="${escapeHtml(item.agent_hex || '')}">
                            ลบ
                        </button>
                    </div>
                </div>
            </div>
        `).join('');
    } catch (err) {
        modalBody.innerHTML = `<div class="error-banner">${escapeHtml(err.message)}</div>`;
    }
}

function closeModal() {
    modal.classList.remove('open');
    currentHn = null;
}

tbody.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-hn]');
    if (!tr) return;
    openAllergyModal(tr.dataset.hn);
});

modalBody.addEventListener('click', async (e) => {
    const deleteBtn = e.target.closest('.btn-delete');
    const noSyncBtn = e.target.closest('.btn-no-sync');

    if (deleteBtn && currentHn) {
        const agent = deleteBtn.dataset.agent;
        const agent_hex = deleteBtn.dataset.agentHex || '';
        if (!confirm(`ยืนยันลบรายการแพ้ยา "${agent}" ของ HN ${currentHn}?`)) return;
        deleteBtn.disabled = true;
        try {
            await api(`/api/patients/${encodeURIComponent(currentHn)}/allergies`, {
                method: 'DELETE',
                body: JSON.stringify({ agent, agent_hex }),
            });
            await openAllergyModal(currentHn);
            await loadPatients(patientSearch.value.trim());
        } catch (err) {
            alert(err.message);
            deleteBtn.disabled = false;
        }
        return;
    }

    if (noSyncBtn && currentHn && !noSyncBtn.disabled) {
        const agent = noSyncBtn.dataset.agent;
        const agent_hex = noSyncBtn.dataset.agentHex || '';
        const cid = noSyncBtn.dataset.cid || '';
        if (!confirm(`ตั้งไม่ sync และลบ "${agent}" ออกจาก hos ของ HN ${currentHn}?\n(ตอน sync จาก Central จะไม่ดึงรายการนี้กลับมา)`)) return;
        noSyncBtn.disabled = true;
        try {
            await api(`/api/patients/${encodeURIComponent(currentHn)}/no-sync`, {
                method: 'POST',
                body: JSON.stringify({ agent, agent_hex, cid }),
            });
            await openAllergyModal(currentHn);
            await loadPatients(patientSearch.value.trim());
        } catch (err) {
            alert(err.message);
            noSyncBtn.disabled = false;
        }
    }
});

closeModalBtn.addEventListener('click', closeModal);
modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
});

searchBtn.addEventListener('click', () => loadPatients(patientSearch.value.trim()));
patientSearch.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadPatients(patientSearch.value.trim());
});
patientSearch.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
        loadPatients(patientSearch.value.trim());
    }, 400);
});

loadPatients();
