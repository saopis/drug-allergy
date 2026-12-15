require('dotenv').config();
const path = require('path');
const express = require('express');
const cron = require('node-cron');
const cors = require('cors');
const session = require('express-session');
const cookieParser = require('cookie-parser');

const { PORT, HPCODE } = require('./configs');
const { dbPath } = require('./db/sqlite');
const { requireLogin } = require('./middleware/auth');
const { drugallergy_first_sync, drugallergy_sync, syncHN } = require('./services/sync');

const authRoutes = require('./routes/auth');
const patientsRoutes = require('./routes/patients');
const logsRoutes = require('./routes/logs');
const syncRoutes = require('./routes/sync');
const permissionsRoutes = require('./routes/permissions');
const excludesRoutes = require('./routes/excludes');
const { tryStartSync, finishSync } = require('./services/syncState');

const app = express();
const publicDir = path.join(__dirname, 'public');
const viewsDir = path.join(__dirname, 'views');

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(cookieParser());
app.use(session({
    name: 'drugallergy.sid',
    secret: process.env.SESSION_SECRET || 'drug-allergy-session-secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 8 * 60 * 60 * 1000,
    },
}));

app.use(express.static(publicDir, { index: false }));

app.use(authRoutes);
app.use(patientsRoutes);
app.use(logsRoutes);
app.use(syncRoutes);
app.use(permissionsRoutes);
app.use(excludesRoutes);

app.get('/login', (req, res) => {
    if (req.session && req.session.user) {
        return res.redirect('/');
    }
    return res.sendFile(path.join(viewsDir, 'login.html'));
});

app.get('/', requireLogin, (req, res) => {
    return res.sendFile(path.join(viewsDir, 'index.html'));
});

app.get('/logs', requireLogin, (req, res) => {
    return res.sendFile(path.join(viewsDir, 'logs.html'));
});

app.get('/permissions', requireLogin, (req, res) => {
    return res.sendFile(path.join(viewsDir, 'permissions.html'));
});

app.get('/excludes', requireLogin, (req, res) => {
    return res.sendFile(path.join(viewsDir, 'excludes.html'));
});

app.get('/logout', (req, res) => {
    req.session.destroy(() => {
        res.clearCookie('drugallergy.sid');
        res.redirect('/login');
    });
});

app.get('/drugallergy_first_sync', async (req, res) => {
    const results = await drugallergy_first_sync();
    res.json(results);
});

app.get('/drugallergy_sync', async (req, res) => {
    const results = await drugallergy_sync();
    res.json(results);
});

app.get('/syncHN', async (req, res) => {
    const results = await syncHN();
    res.json(results);
});

app.get('/status', (req, res) => {
    res.send('Cron job is running');
});

cron.schedule('*/30 * * * *', async () => {
    if (!tryStartSync()) {
        console.log('Skip cron sync: already running');
        return;
    }
    try {
        await drugallergy_sync();
        await syncHN();
    } finally {
        finishSync();
    }
});

app.listen(PORT, async () => {
    console.log(`Server is running on port ${PORT}`);
    console.log(`Hospital Code: ${HPCODE}`);
    console.log(`SQLite: ${dbPath}`);
    await drugallergy_first_sync();
});
