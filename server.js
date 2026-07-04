// =====================================================
// server.js — FRESH START (CLEAN) + Root = Target
// =====================================================
require('dotenv').config();

const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const path = require('path');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// ==================== KONFIGURASI ====================
const ADMIN_USERNAME = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASS || 'admin123';
const activeTokens = new Map();

console.log('========================================');
console.log(`🔐 LOGIN: ${ADMIN_USERNAME} / ${ADMIN_PASSWORD}`);
console.log('========================================');

// ==================== MIDDLEWARE ====================
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ==================== HELPER ====================
function generateToken() {
    return crypto.randomBytes(32).toString('hex');
}

function parseCookies(req) {
    const raw = req.headers.cookie || '';
    const cookies = {};
    raw.split(';').forEach(c => {
        const parts = c.trim().split('=');
        cookies[parts[0].trim()] = parts.slice(1).join('=');
    });
    return cookies;
}

function requireAuth(req, res, next) {
    const cookies = parseCookies(req);
    const token = cookies.auth_token;
    if (!token || !activeTokens.has(token)) {
        return res.redirect('/login.html');
    }
    const data = activeTokens.get(token);
    if (Date.now() > data.expires) {
        activeTokens.delete(token);
        return res.redirect('/login.html');
    }
    data.expires = Date.now() + 24 * 60 * 60 * 1000;
    next();
}

// ==================== ROUTE PUBLIK (TANPA LOGIN) ====================

// 🔥 Root "/" langsung target (publik)
app.get('/', (req, res) => {
    console.log('📂 Serving target.html (root)');
    res.sendFile(path.join(__dirname, 'public', 'target.html'));
});

// Target (opsional, tetap bisa diakses)
app.get('/target', (req, res) => {
    console.log('📂 Serving target.html');
    res.sendFile(path.join(__dirname, 'public', 'target.html'));
});

// Login page — akses bebas
app.get('/login.html', (req, res) => {
    console.log('📂 Serving login.html');
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// API Login
app.post('/api/login', (req, res) => {
    console.log('BODY:', req.body);
    const { username, password } = req.body;
    console.log(`🔑 "${username}" / "${password}"`);

    if (username === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
        const token = generateToken();
        activeTokens.set(token, { username, expires: Date.now() + 86400000 });
        res.cookie('auth_token', token, { maxAge: 86400000, sameSite: 'lax' });
        console.log('✅ BERHASIL');
        return res.json({ success: true });
    }
    console.log('❌ GAGAL');
    res.status(401).json({ success: false, message: 'Username atau password salah' });
});

// API Logout
app.post('/api/logout', (req, res) => {
    const cookies = parseCookies(req);
    if (cookies.auth_token) activeTokens.delete(cookies.auth_token);
    res.clearCookie('auth_token');
    res.json({ success: true });
});

// ==================== ROUTE TERPROTEKSI (HARUS LOGIN) ====================

// Dashboard
app.get('/dashboard', requireAuth, (req, res) => res.redirect('/dashboard.html'));
app.get('/dashboard.html', requireAuth, (req, res) => {
    console.log('📂 Serving dashboard (index.html)');
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// API State
app.get('/api/state', requireAuth, (req, res) => {
    res.json({ clients: Array.from(clients.values()), eventLog: eventLog.slice(-50) });
});

// API Check Auth
app.get('/api/check-auth', (req, res) => {
    const cookies = parseCookies(req);
    const token = cookies.auth_token;
    if (token && activeTokens.has(token)) {
        return res.json({ authenticated: true });
    }
    res.status(401).json({ authenticated: false });
});

// ==================== STATIC FILES ====================
app.use(express.static(path.join(__dirname, 'public'), { index: false }));

// ==================== WEBSOCKET ====================
let clients = new Map();
let eventLog = [];
let clientCounter = 0;

wss.on('connection', (ws, req) => {
    const id = ++clientCounter;
    const ip = req.socket.remoteAddress;
    const client = { id, ip, geolocation: null, ipFallback: null, connectedAt: new Date().toISOString(), userAgent: req.headers['user-agent'] || '' };
    clients.set(id, client);
    broadcast({ type: 'client_connected', client });
    addLog(id, 'connected', ip);

    ws.on('message', (raw) => {
        const msg = JSON.parse(raw);
        const c = clients.get(id);
        if (msg.type === 'geolocation') {
            c.geolocation = { latitude: msg.latitude, longitude: msg.longitude, accuracy: msg.accuracy, source: msg.source };
            addLog(id, 'geolocation', `${msg.latitude}, ${msg.longitude}`);
            broadcast({ type: 'geolocation_received', clientId: id, data: c.geolocation });
        } else if (msg.type === 'ip_fallback') {
            c.ipFallback = { location: msg.location, ip: msg.ip, latitude: msg.latitude, longitude: msg.longitude };
            addLog(id, 'ip_fallback', msg.location);
            broadcast({ type: 'ip_fallback_received', clientId: id, data: c.ipFallback });
        }
    });

    ws.on('close', () => {
        clients.delete(id);
        broadcast({ type: 'client_disconnected', clientId: id });
    });
});

function broadcast(data) {
    wss.clients.forEach(c => c.readyState === 1 && c.send(JSON.stringify(data)));
}

function addLog(clientId, event, detail) {
    eventLog.push({ timestamp: new Date().toISOString(), clientId, event, detail });
    if (eventLog.length > 100) eventLog.shift();
    broadcast({ type: 'new_log', log: eventLog[eventLog.length - 1] });
}

// ==================== START ====================
server.listen(3000, () => {
    console.log('🚀 http://localhost:3000');
    console.log('   🎯 Target (root)  : http://localhost:3000');
    console.log('   🎯 Target (/target): http://localhost:3000/target');
    console.log('   🔐 Login          : http://localhost:3000/login.html');
    console.log('   📊 Dashboard      : http://localhost:3000/dashboard.html');
    console.log('   🔑 admin / admin123');
});