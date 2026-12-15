const userSearch = document.getElementById('userSearch');
const searchUserBtn = document.getElementById('searchUserBtn');
const opdUserBody = document.getElementById('opdUserBody');
const permBody = document.getElementById('permBody');
const opdError = document.getElementById('opdError');
const permError = document.getElementById('permError');

let debounceTimer = null;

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

async function loadPermissions() {
    showError(permError, '');
    permBody.innerHTML = '<tr class="no-click"><td colspan="5" class="loading">กำลังโหลด...</td></tr>';
    try {
        const { data } = await api('/api/permissions');
        if (!data.length) {
            permBody.innerHTML = '<tr class="no-click"><td colspan="5" class="empty">ยังไม่มีผู้ใช้ในสิทธิ์</td></tr>';
            return;
        }
        permBody.innerHTML = data.map((row) => `
            <tr class="no-click" data-id="${row.id}">
                <td>${escapeHtml(row.loginname)}</td>
                <td>${escapeHtml(row.name || '-')}</td>
                <td>${escapeHtml(formatDateTime(row.created_at))}</td>
                <td>${escapeHtml(row.created_by || '-')}</td>
                <td>
                    <button type="button" class="btn btn-danger btn-sm btn-remove" data-id="${row.id}">ลบสิทธิ์</button>
                </td>
            </tr>
        `).join('');
    } catch (err) {
        permBody.innerHTML = '<tr class="no-click"><td colspan="5" class="empty">โหลดไม่สำเร็จ</td></tr>';
        showError(permError, err.message);
    }
}

async function searchOpdUsers(q = '') {
    showError(opdError, '');
    opdUserBody.innerHTML = '<tr class="no-click"><td colspan="3" class="loading">กำลังค้นหา...</td></tr>';
    try {
        const qs = q ? `?q=${encodeURIComponent(q)}` : '';
        const { data } = await api(`/api/permissions/opdusers${qs}`);
        if (!data.length) {
            opdUserBody.innerHTML = '<tr class="no-click"><td colspan="3" class="empty">ไม่พบผู้ใช้</td></tr>';
            return;
        }
        opdUserBody.innerHTML = data.map((row) => `
            <tr class="no-click">
                <td>${escapeHtml(row.loginname)}</td>
                <td>${escapeHtml(row.name || '-')}</td>
                <td>
                    <button type="button" class="btn btn-sm btn-add"
                        data-loginname="${escapeHtml(row.loginname)}"
                        data-name="${escapeHtml(row.name || '')}">
                        เพิ่มสิทธิ์
                    </button>
                </td>
            </tr>
        `).join('');
    } catch (err) {
        opdUserBody.innerHTML = '<tr class="no-click"><td colspan="3" class="empty">ค้นหาไม่สำเร็จ</td></tr>';
        showError(opdError, err.message);
    }
}

opdUserBody.addEventListener('click', async (e) => {
    const btn = e.target.closest('.btn-add');
    if (!btn) return;
    btn.disabled = true;
    try {
        await api('/api/permissions', {
            method: 'POST',
            body: JSON.stringify({
                loginname: btn.dataset.loginname,
                name: btn.dataset.name,
            }),
        });
        await loadPermissions();
        btn.textContent = 'เพิ่มแล้ว';
    } catch (err) {
        alert(err.message);
        btn.disabled = false;
    }
});

permBody.addEventListener('click', async (e) => {
    const btn = e.target.closest('.btn-remove');
    if (!btn) return;
    if (!confirm('ยืนยันลบสิทธิ์ผู้ใช้นี้?')) return;
    btn.disabled = true;
    try {
        await api(`/api/permissions/${btn.dataset.id}`, { method: 'DELETE' });
        await loadPermissions();
    } catch (err) {
        alert(err.message);
        btn.disabled = false;
    }
});

searchUserBtn.addEventListener('click', () => searchOpdUsers(userSearch.value.trim()));
userSearch.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') searchOpdUsers(userSearch.value.trim());
});
userSearch.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
        const q = userSearch.value.trim();
        if (q.length >= 1) searchOpdUsers(q);
    }, 400);
});

loadPermissions();
