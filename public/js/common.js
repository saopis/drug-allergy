/** แสดงวันเวลาแบบอ่านง่าย: yyyy-MM-DD HH:mm (ตามเวลาเครื่องผู้ใช้) */
function formatDateTime(value) {
    if (value == null || value === '') return '-';
    if (value instanceof Date && Number.isNaN(value.getTime())) return '-';

    const raw = String(value).trim();
    // รูปแบบที่ระบบ sync ใช้แล้ว (เช่น 15-12-2569 13:01:40) แสดงตามเดิม
    if (/^\d{1,2}-\d{1,2}-\d{4}\s+\d{1,2}:\d{2}/.test(raw)) {
        return raw.length >= 16 ? raw.slice(0, 16) : raw;
    }

    const d = value instanceof Date ? value : new Date(raw);
    if (Number.isNaN(d.getTime())) return raw;

    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function api(url, options = {}) {
    const res = await fetch(url, {
        credentials: 'same-origin',
        headers: {
            'Content-Type': 'application/json',
            ...(options.headers || {}),
        },
        ...options,
    });

    if (res.status === 401 && !url.includes('/api/login')) {
        window.location.href = '/login';
        throw new Error('Unauthorized');
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(data.error || 'เกิดข้อผิดพลาด');
    }
    return data;
}

async function loadCurrentUser() {
    try {
        const { user } = await api('/api/me');
        const el = document.getElementById('navUser');
        if (el && user) {
            el.textContent = user.name || user.logname;
        }
        return user;
    } catch (_) {
        return null;
    }
}

function bindLogout() {
    const btn = document.getElementById('logoutBtn');
    if (!btn) return;
    btn.addEventListener('click', async () => {
        try {
            await api('/api/logout', { method: 'POST', body: '{}' });
        } catch (_) {
            /* ignore */
        }
        window.location.href = '/login';
    });
}

document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('navUser')) {
        loadCurrentUser();
        bindLogout();
    }
});
