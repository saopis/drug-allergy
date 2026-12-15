const form = document.getElementById('loginForm');
const errorEl = document.getElementById('loginError');
const btn = document.getElementById('loginBtn');

async function checkAlreadyLoggedIn() {
    try {
        const res = await fetch('/api/me', { credentials: 'same-origin' });
        if (res.ok) {
            window.location.href = '/';
        }
    } catch (_) {
        /* stay on login */
    }
}

form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.textContent = '';
    btn.disabled = true;

    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;

    try {
        const res = await fetch('/api/login', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || 'เข้าสู่ระบบไม่สำเร็จ');
        }
        window.location.href = '/';
    } catch (err) {
        errorEl.textContent = err.message;
        btn.disabled = false;
    }
});

checkAlreadyLoggedIn();
