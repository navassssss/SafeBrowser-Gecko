const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const { execFile } = require('child_process');
const express = require('express');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = process.env.PORT || 38840;
const DATA_DIR = path.join(__dirname, 'data');
const META_FILE = path.join(DATA_DIR, 'tablets-meta.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const FINES_FILE = path.join(DATA_DIR, 'fines.json');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const SNAPSHOTS_DIR = path.join(__dirname, 'public', 'snapshots');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(SNAPSHOTS_DIR)) {
  fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
}

// Helper: JSON file reader/writer
function loadJson(filePath, defaultValue) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (e) {
    console.error(`Failed reading ${filePath}:`, e.message);
  }
  return defaultValue;
}

function saveJson(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) {
    console.error(`Failed saving ${filePath}:`, e.message);
  }
}

let persistentMeta = loadJson(META_FILE, {});
let usersData = loadJson(USERS_FILE, []);
let finesData = loadJson(FINES_FILE, []);
let historyData = loadJson(HISTORY_FILE, []);
let appConfig = loadJson(CONFIG_FILE, {
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: 'gemini-1.5-flash'
});

function saveMetadata() {
  saveJson(META_FILE, persistentMeta);
}

function saveUsers() {
  saveJson(USERS_FILE, usersData);
}

function saveFines() {
  saveJson(FINES_FILE, finesData);
}

function saveHistory() {
  saveJson(HISTORY_FILE, historyData);
}

function saveConfig() {
  saveJson(CONFIG_FILE, appConfig);
}

const WHITELIST_FILE = path.join(DATA_DIR, 'whitelist.json');
let whitelistData = loadJson(WHITELIST_FILE, [
  {
    id: 'wl-default-1',
    domain: 'wikipedia.org',
    notes: 'Free encyclopedia and academic research',
    addedAt: 1729500000000,
    addedBy: 'System Default'
  },
  {
    id: 'wl-default-2',
    domain: 'github.com',
    notes: 'Developer documentation and code repositories',
    addedAt: 1729500000000,
    addedBy: 'System Default'
  },
  {
    id: 'wl-default-3',
    domain: 'stackoverflow.com',
    notes: 'Technical reference and developer Q&A',
    addedAt: 1729500000000,
    addedBy: 'System Default'
  }
]);

function saveWhitelist() {
  saveJson(WHITELIST_FILE, whitelistData);
}

function extractDomain(urlStr) {
  if (!urlStr) return '';
  try {
    const parsed = new URL(urlStr.startsWith('http') ? urlStr : `https://${urlStr}`);
    return parsed.hostname.replace(/^www\./i, '').toLowerCase();
  } catch (e) {
    return urlStr.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0].split('?')[0].toLowerCase();
  }
}

function isUrlLegalized(urlStr) {
  if (!urlStr) return false;
  const targetDomain = extractDomain(urlStr);
  const cleanUrl = urlStr.toLowerCase();

  return whitelistData.some(item => {
    const itemDomain = (item.domain || '').toLowerCase().trim();
    if (!itemDomain) return false;
    if (targetDomain === itemDomain || targetDomain.endsWith('.' + itemDomain)) {
      return true;
    }
    if (cleanUrl.includes(itemDomain)) {
      return true;
    }
    return false;
  });
}

// ============================================================
// Comprehensive Browsing History Store
// ============================================================
const BROWSING_HISTORY_FILE = path.join(DATA_DIR, 'browsing_history.json');
let browsingHistory = loadJson(BROWSING_HISTORY_FILE, []);

// Auto-seed from existing historyData if browsingHistory is empty
if (browsingHistory.length === 0 && Array.isArray(historyData) && historyData.length > 0) {
  browsingHistory = historyData
    .filter(h => h.url && !h.url.startsWith('data:') && !h.url.startsWith('about:') && !h.url.startsWith('safebrowser:'))
    .map(h => ({
      id: h.id || `bh-${h.timestamp || Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      url: h.url,
      title: h.pageTitle || extractDomain(h.url),
      domain: extractDomain(h.url),
      deviceId: h.deviceId || 'unknown',
      deviceName: (persistentMeta[h.deviceId]?.name) || h.deviceId || 'Workstation',
      username: h.username || 'Guest',
      fullName: h.fullName || h.username || 'Guest User',
      rollNo: h.rollNo || '-',
      studentClass: h.studentClass || '-',
      timestamp: Number(h.timestamp) || Date.now()
    }));
  saveJson(BROWSING_HISTORY_FILE, browsingHistory);
}

let saveBrowsingHistoryTimer = null;
function saveBrowsingHistory() {
  if (saveBrowsingHistoryTimer) clearTimeout(saveBrowsingHistoryTimer);
  saveBrowsingHistoryTimer = setTimeout(() => {
    saveJson(BROWSING_HISTORY_FILE, browsingHistory);
  }, 1000);
}

function addBrowsingHistoryEntry(entry) {
  if (!entry || !entry.url) return null;
  const rawUrl = String(entry.url).trim();
  if (!rawUrl || rawUrl.startsWith('data:') || rawUrl.startsWith('about:') || rawUrl.startsWith('safebrowser:')) {
    return null;
  }

  const domain = extractDomain(rawUrl);
  const id = entry.id || `bh-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
  const timestamp = Number(entry.timestamp) || Date.now();
  const deviceId = (entry.deviceId || 'unknown').trim();
  let username = (entry.username || '').trim();

  // Deduplicate: If an entry with the exact same ID exists, or same (deviceId, url, and within 3.5 seconds)
  const existing = browsingHistory.find(h => 
    h.id === id || 
    (h.deviceId === deviceId && h.url === rawUrl && Math.abs(h.timestamp - timestamp) < 3500)
  );

  if (existing) {
    if (entry.title && entry.title !== 'Loading...' && entry.title !== existing.domain) {
      existing.title = entry.title;
      saveBrowsingHistory();
    }
    const targetUser = username || existing.username;
    if (deviceId && deviceId !== 'unknown' && typeof updateTabletActiveTab === 'function') {
      updateTabletActiveTab(deviceId, rawUrl, entry.title || existing.title, targetUser);
    }
    return existing;
  }

  // Enrich with student info if available
  let fullName = entry.fullName || '';
  let rollNo = entry.rollNo || '';
  let studentClass = entry.studentClass || '';

  if (username && username !== 'Guest') {
    const user = usersData.find(u => u.username.toLowerCase() === username.toLowerCase());
    if (user) {
      fullName = fullName || user.fullName;
      rollNo = rollNo || user.rollNo;
      studentClass = studentClass || user.studentClass;
    }
  }

  // Enrich tablet info
  let deviceName = entry.deviceName || '';
  if (!deviceName && tablets.has(deviceId)) {
    deviceName = tablets.get(deviceId).name;
  } else if (!deviceName && persistentMeta[deviceId]?.name) {
    deviceName = persistentMeta[deviceId].name;
  }
  if (!deviceName) deviceName = deviceId;

  const title = (entry.title || '').trim() || domain || rawUrl;

  const newRecord = {
    id,
    url: rawUrl,
    title,
    domain,
    deviceId,
    deviceName,
    username: username || 'Guest',
    fullName: fullName || (username ? username : 'Guest User'),
    rollNo: rollNo || '-',
    studentClass: studentClass || '-',
    timestamp
  };

  browsingHistory.unshift(newRecord);

  if (browsingHistory.length > 50000) {
    browsingHistory.pop();
  }

  saveBrowsingHistory();

  // Broadcast to all connected dashboards
  broadcastToDashboards({
    type: 'new_browsing_history',
    entry: newRecord
  });

  if (deviceId && deviceId !== 'unknown' && typeof updateTabletActiveTab === 'function') {
    updateTabletActiveTab(deviceId, rawUrl, title, username);
  }

  return newRecord;
}

const AD_CONFIG_FILE = path.join(DATA_DIR, 'ad_config.json');
let adConfig = loadJson(AD_CONFIG_FILE, {
  enabled: true,
  server: '192.168.1.50',
  domain: 'digihub',
  port: 445,
  fallbackToLocal: true,
  autoProvision: true
});

function saveAdConfig() {
  saveJson(AD_CONFIG_FILE, adConfig);
}

// Active Directory / Network Reachability Helper
function testTcpPort(host, port, timeout = 3000) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(timeout);
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('error', () => {
      resolve(false);
    });
    socket.connect(port, host);
  });
}

// Active Directory / SMB NTLMv2 Authenticator
function authenticateActiveDirectory({ server, domain, username, password }) {
  return new Promise((resolve) => {
    if (!server || !username || !password) {
      return resolve({ success: false, error: 'Missing domain parameters.' });
    }

    const cleanUser = (domain ? `${domain}\\` : '') + String(username).replace(/[^\w\.\-\@]/g, '');
    const target = `\\\\${server}\\IPC$`;

    execFile('net.exe', ['use', target, `/user:${cleanUser}`, password], { timeout: 8000 }, (error, stdout, stderr) => {
      if (!error) {
        // Disconnect IPC$ session immediately to avoid leaving open sessions
        execFile('net.exe', ['use', target, '/delete', '/yes'], () => {});
        return resolve({ success: true, username, domain });
      }

      const out = `${stdout} ${stderr}`.toLowerCase();
      if (out.includes('1326') || out.includes('86') || out.includes('incorrect') || out.includes('password')) {
        return resolve({ success: false, error: 'Invalid domain username or password.' });
      }
      if (out.includes('53') || out.includes('network path was not found') || out.includes('unreachable')) {
        return resolve({ success: false, unreachable: true, error: `Active Directory server (${server}) unreachable.` });
      }

      resolve({ success: false, error: (stderr || stdout).trim() || 'Authentication failed.' });
    });
  });
}

// In-memory registry of all tablets
// deviceId -> { id, name, model, os, ip, status, battery, charging, activeUrl, activeTitle, currentUser, width, height, fps, targetFps, quality, lastSeen, lastFrameTime, frameCount, byteCount, ws }
const tablets = new Map();

// Active student sessions: token -> { username, fullName, rollNo, deviceId, loginTime }
const activeSessions = new Map();

// Set of connected dashboard clients
const dashboards = new Set();

const app = express();
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Helper: Get local IPv4 addresses
function getLocalIps() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        addresses.push(iface.address);
      }
    }
  }
  return addresses.length > 0 ? addresses : ['127.0.0.1'];
}

// REST Endpoints
app.get('/api/tablets', (req, res) => {
  const list = Array.from(tablets.values()).map(t => sanitizeTabletInfo(t));
  res.json({ success: true, tablets: list });
});

app.post('/api/tablets/:id/rename', (req, res) => {
  const { id } = req.params;
  const { name } = req.body;
  if (!name || typeof name !== 'string') {
    return res.status(400).json({ error: 'Valid name is required' });
  }

  const trimmed = name.trim();
  persistentMeta[id] = { ...persistentMeta[id], name: trimmed };
  saveMetadata();

  const tablet = tablets.get(id);
  if (tablet) {
    tablet.name = trimmed;
    // Notify tablet if connected
    if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
      tablet.ws.send(JSON.stringify({ type: 'rename', name: trimmed }));
    }
    broadcastToDashboards({
      type: 'tablet_updated',
      tablet: sanitizeTabletInfo(tablet)
    });
  }

  res.json({ success: true, id, name: trimmed });
});

app.post('/api/tablets/:id/config', (req, res) => {
  const { id } = req.params;
  const { fps, quality, width } = req.body;

  const tablet = tablets.get(id);
  if (!tablet) {
    return res.status(404).json({ error: 'Tablet not found' });
  }

  if (fps) tablet.targetFps = Math.max(1, Math.min(30, parseInt(fps, 10)));
  if (quality) tablet.quality = Math.max(20, Math.min(100, parseInt(quality, 10)));
  if (width) tablet.width = Math.max(320, Math.min(1920, parseInt(width, 10)));

  if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
    tablet.ws.send(JSON.stringify({
      type: 'set_config',
      fps: tablet.targetFps,
      quality: tablet.quality,
      width: tablet.width
    }));
  }

  broadcastToDashboards({
    type: 'tablet_updated',
    tablet: sanitizeTabletInfo(tablet)
  });

  res.json({ success: true, tablet: sanitizeTabletInfo(tablet) });
});

// Single Tablet Action Endpoints
app.post('/api/tablets/:id/lock', (req, res) => {
  const { id } = req.params;
  const { message } = req.body || {};
  const tablet = tablets.get(id);
  if (!tablet) return res.status(404).json({ error: 'Tablet not found' });

  const lockMsg = message || 'This device screen has been locked by the administrator.';
  tablet.isLocked = true;
  persistentMeta[id] = { ...persistentMeta[id], isLocked: true, lockMessage: lockMsg };
  saveMetadata();

  if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
    tablet.ws.send(JSON.stringify({
      type: 'lock_screen',
      message: lockMsg
    }));
  }
  broadcastToDashboards({
    type: 'tablet_updated',
    tablet: sanitizeTabletInfo(tablet)
  });
  res.json({ success: true, id, isLocked: true });
});

app.post('/api/tablets/:id/unlock', (req, res) => {
  const { id } = req.params;
  const tablet = tablets.get(id);
  if (!tablet) return res.status(404).json({ error: 'Tablet not found' });

  tablet.isLocked = false;
  persistentMeta[id] = { ...persistentMeta[id], isLocked: false };
  saveMetadata();

  if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
    tablet.ws.send(JSON.stringify({ type: 'unlock_screen' }));
  }
  broadcastToDashboards({
    type: 'tablet_updated',
    tablet: sanitizeTabletInfo(tablet)
  });
  res.json({ success: true, id, isLocked: false });
});

app.post('/api/tablets/:id/message', (req, res) => {
  const { id } = req.params;
  const { title, message } = req.body || {};
  const tablet = tablets.get(id);
  if (!tablet) return res.status(404).json({ error: 'Tablet not found' });

  if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
    tablet.ws.send(JSON.stringify({
      type: 'show_message',
      title: title || 'System Announcement',
      message: message || ''
    }));
  }
  res.json({ success: true, id });
});

app.post('/api/tablets/:id/open-tab', (req, res) => {
  const { id } = req.params;
  const { url } = req.body || {};
  const tablet = tablets.get(id);
  if (!tablet) return res.status(404).json({ error: 'Tablet not found' });

  if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
    tablet.ws.send(JSON.stringify({
      type: 'open_tab',
      url: url || 'https://www.google.com'
    }));
  }
  res.json({ success: true, id, url });
});

app.post('/api/tablets/:id/close-tab', (req, res) => {
  const { id } = req.params;
  const tablet = tablets.get(id);
  if (!tablet) return res.status(404).json({ error: 'Tablet not found' });

  if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
    tablet.ws.send(JSON.stringify({ type: 'close_tab' }));
  }
  res.json({ success: true, id });
});

app.post('/api/tablets/:id/lock-tab', (req, res) => {
  const { id } = req.params;
  const tablet = tablets.get(id);
  if (!tablet) return res.status(404).json({ error: 'Tablet not found' });
  if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
    tablet.ws.send(JSON.stringify({ type: 'lock_tab' }));
  }
  res.json({ success: true, id });
});

app.post('/api/tablets/:id/unlock-tab', (req, res) => {
  const { id } = req.params;
  const tablet = tablets.get(id);
  if (!tablet) return res.status(404).json({ error: 'Tablet not found' });
  if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
    tablet.ws.send(JSON.stringify({ type: 'unlock_tab' }));
  }
  res.json({ success: true, id });
});

app.post('/api/tablets/:id/lock-all-tabs', (req, res) => {
  const { id } = req.params;
  const tablet = tablets.get(id);
  if (!tablet) return res.status(404).json({ error: 'Tablet not found' });
  if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
    tablet.ws.send(JSON.stringify({ type: 'lock_all_tabs' }));
  }
  res.json({ success: true, id });
});

app.post('/api/tablets/:id/unlock-all-tabs', (req, res) => {
  const { id } = req.params;
  const tablet = tablets.get(id);
  if (!tablet) return res.status(404).json({ error: 'Tablet not found' });
  if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
    tablet.ws.send(JSON.stringify({ type: 'unlock_all_tabs' }));
  }
  res.json({ success: true, id });
});

// Remote Student Kick / Logout Endpoint
app.post('/api/tablets/:id/kick-student', (req, res) => {
  const { id } = req.params;
  const { reason } = req.body || {};
  const tablet = tablets.get(id);
  if (!tablet) return res.status(404).json({ error: 'Tablet not found' });

  const student = tablet.currentUser;
  const kickReason = reason || 'Session ended remotely by laboratory administrator.';

  tablet.currentUser = null;

  for (const [token, sess] of activeSessions.entries()) {
    if (sess.deviceId === id || (student && sess.username.toLowerCase() === student.username.toLowerCase())) {
      activeSessions.delete(token);
    }
  }

  if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
    tablet.ws.send(JSON.stringify({
      type: 'force_logout',
      reason: kickReason
    }));
  }

  broadcastToDashboards({
    type: 'tablet_updated',
    tablet: sanitizeTabletInfo(tablet)
  });

  res.json({ success: true, id, message: 'Student logged out successfully.' });
});

app.post('/api/tablets/:id/logout-student', (req, res) => {
  const { id } = req.params;
  const { reason } = req.body || {};
  const tablet = tablets.get(id);
  if (!tablet) return res.status(404).json({ error: 'Tablet not found' });

  const student = tablet.currentUser;
  const kickReason = reason || 'Session ended remotely by laboratory administrator.';

  tablet.currentUser = null;

  for (const [token, sess] of activeSessions.entries()) {
    if (sess.deviceId === id || (student && sess.username.toLowerCase() === student.username.toLowerCase())) {
      activeSessions.delete(token);
    }
  }

  if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
    tablet.ws.send(JSON.stringify({
      type: 'force_logout',
      reason: kickReason
    }));
  }

  broadcastToDashboards({
    type: 'tablet_updated',
    tablet: sanitizeTabletInfo(tablet)
  });

  res.json({ success: true, id, message: 'Student logged out successfully.' });
});

// Clear offline tablets from registry and metadata
app.post('/api/tablets/clear-offline', (req, res) => {
  let cleared = 0;
  for (const [id, tablet] of tablets.entries()) {
    if (tablet.status !== 'online') {
      tablets.delete(id);
      delete persistentMeta[id];
      cleared++;
    }
  }
  for (const id of Object.keys(persistentMeta)) {
    const tablet = tablets.get(id);
    if (!tablet || tablet.status !== 'online') {
      delete persistentMeta[id];
      cleared++;
    }
  }
  saveMetadata();
  broadcastToDashboards({
    type: 'initial_state',
    tablets: Array.from(tablets.values()).map(t => sanitizeTabletInfo(t)),
    serverIps: getLocalIps(),
    port: PORT
  });
  res.json({ success: true, cleared });
});

// Fleet Action Endpoints
app.post('/api/fleet/lock', (req, res) => {
  const { message } = req.body || {};
  const lockMsg = message || 'This device screen has been locked by the administrator.';
  persistentMeta.fleetLocked = true;
  persistentMeta.fleetLockMessage = lockMsg;
  let count = 0;
  for (const [id, tablet] of tablets.entries()) {
    tablet.isLocked = true;
    persistentMeta[id] = { ...persistentMeta[id], isLocked: true, lockMessage: lockMsg };
    if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
      tablet.ws.send(JSON.stringify({
        type: 'lock_screen',
        message: lockMsg
      }));
      count++;
    }
  }
  saveMetadata();
  broadcastToDashboards({
    type: 'initial_state',
    tablets: Array.from(tablets.values()).map(t => sanitizeTabletInfo(t)),
    serverIps: getLocalIps(),
    port: PORT
  });
  res.json({ success: true, count });
});

app.post('/api/fleet/unlock', (req, res) => {
  persistentMeta.fleetLocked = false;
  delete persistentMeta.fleetLockMessage;
  let count = 0;
  for (const [id, tablet] of tablets.entries()) {
    tablet.isLocked = false;
    persistentMeta[id] = { ...persistentMeta[id], isLocked: false };
    if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
      tablet.ws.send(JSON.stringify({ type: 'unlock_screen' }));
      count++;
    }
  }
  saveMetadata();
  broadcastToDashboards({
    type: 'initial_state',
    tablets: Array.from(tablets.values()).map(t => sanitizeTabletInfo(t)),
    serverIps: getLocalIps(),
    port: PORT
  });
  res.json({ success: true, count });
});

app.post('/api/fleet/message', (req, res) => {
  const { title, message } = req.body || {};
  let count = 0;
  for (const tablet of tablets.values()) {
    if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
      tablet.ws.send(JSON.stringify({
        type: 'show_message',
        title: title || 'System Announcement',
        message: message || ''
      }));
      count++;
    }
  }
  res.json({ success: true, count });
});

app.post('/api/fleet/open-tab', (req, res) => {
  const { url } = req.body || {};
  let count = 0;
  for (const tablet of tablets.values()) {
    if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
      tablet.ws.send(JSON.stringify({
        type: 'open_tab',
        url: url || 'https://www.google.com'
      }));
      count++;
    }
  }
  res.json({ success: true, count, url });
});

app.post('/api/fleet/close-tab', (req, res) => {
  let count = 0;
  for (const tablet of tablets.values()) {
    if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
      tablet.ws.send(JSON.stringify({ type: 'close_tab' }));
      count++;
    }
  }
  res.json({ success: true, count });
});

app.post('/api/fleet/lock-all-tabs', (req, res) => {
  let count = 0;
  for (const tablet of tablets.values()) {
    if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
      tablet.ws.send(JSON.stringify({ type: 'lock_all_tabs' }));
      count++;
    }
  }
  res.json({ success: true, count });
});

app.post('/api/fleet/unlock-all-tabs', (req, res) => {
  let count = 0;
  for (const tablet of tablets.values()) {
    if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
      tablet.ws.send(JSON.stringify({ type: 'unlock_all_tabs' }));
      count++;
    }
  }
  res.json({ success: true, count });
});

// ============================================================
// Class Access Directive & Lockdown Policies
// ============================================================
if (!Array.isArray(persistentMeta.blockedClasses)) {
  persistentMeta.blockedClasses = [];
}
if (!persistentMeta.classExceptions || typeof persistentMeta.classExceptions !== 'object' || Array.isArray(persistentMeta.classExceptions)) {
  persistentMeta.classExceptions = {};
}

function normalizeClass(classVal) {
  if (classVal === undefined || classVal === null) return '';
  return String(classVal).trim().toLowerCase().replace(/^class\s*/i, '');
}

function isClassBlocked(classVal) {
  if (!classVal && classVal !== 0) return false;
  const target = normalizeClass(classVal);
  if (!target) return false;
  const blocked = Array.isArray(persistentMeta.blockedClasses) ? persistentMeta.blockedClasses : [];
  return blocked.some(b => normalizeClass(b) === target);
}

function isStudentBlockedByClass(user) {
  if (!user) return false;
  const userClass = user.studentClass || user.class;
  if (!isClassBlocked(userClass)) return false; // Entire class is permitted

  // Class IS blocked. Check if student has an active, unexpired exception pass!
  const username = (user.username || '').toLowerCase().trim();
  if (!username) return true;

  const exceptions = persistentMeta.classExceptions || {};
  const pass = exceptions[username];
  if (pass && pass.expiresAt) {
    if (Date.now() < pass.expiresAt) {
      return false; // Valid temporary pass active! Allow student.
    } else {
      // Expired! Clean it up
      delete exceptions[username];
      saveMetadata();
    }
  }
  return true; // Blocked by class
}

function getActiveExceptions() {
  const exceptions = persistentMeta.classExceptions || {};
  const now = Date.now();
  let changed = false;
  const result = [];

  for (const [uname, pass] of Object.entries(exceptions)) {
    if (!pass || !pass.expiresAt) {
      delete exceptions[uname];
      changed = true;
      continue;
    }
    const msLeft = pass.expiresAt - now;
    if (msLeft <= 0) {
      delete exceptions[uname];
      changed = true;
    } else {
      const user = usersData.find(u => u.username.toLowerCase() === uname);
      result.push({
        username: uname,
        fullName: pass.fullName || user?.fullName || uname,
        rollNo: pass.rollNo || user?.rollNo || '',
        studentClass: pass.studentClass || user?.studentClass || '',
        grantedAt: pass.grantedAt,
        expiresAt: pass.expiresAt,
        durationMinutes: pass.durationMinutes,
        reason: pass.reason || '',
        minutesRemaining: Math.max(1, Math.ceil(msLeft / 60000)),
        secondsRemaining: Math.max(1, Math.ceil(msLeft / 1000))
      });
    }
  }

  if (changed) {
    saveMetadata();
  }

  return result.sort((a, b) => a.expiresAt - b.expiresAt);
}

function checkExceptionExpirations() {
  const exceptions = persistentMeta.classExceptions || {};
  const now = Date.now();
  let expiredCount = 0;

  for (const [uname, pass] of Object.entries(exceptions)) {
    if (!pass || !pass.expiresAt || pass.expiresAt <= now) {
      delete exceptions[uname];
      expiredCount++;

      // If student is currently active on a workstation and their class is blocked, evict immediately
      const user = usersData.find(u => u.username.toLowerCase() === uname);
      const userClass = user?.studentClass || pass?.studentClass;
      if (isClassBlocked(userClass)) {
        console.log(`[Exception Expired] Evicting student ${uname} (Class ${userClass} pass expired)`);
        for (const [id, tablet] of tablets.entries()) {
          if (tablet.currentUser && (tablet.currentUser.username || '').toLowerCase() === uname) {
            tablet.currentUser = null;
            if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
              try {
                tablet.ws.send(JSON.stringify({
                  type: 'force_logout',
                  reason: `Your temporary access pass for Class ${userClass} has expired.`
                }));
              } catch (e) {}
            }
            broadcastToDashboards({
              type: 'tablet_updated',
              tablet: sanitizeTabletInfo(tablet)
            });
          }
        }

        for (const [token, sess] of activeSessions.entries()) {
          if ((sess.username || '').toLowerCase() === uname) {
            activeSessions.delete(token);
          }
        }
      }
    }
  }

  if (expiredCount > 0) {
    saveMetadata();
    broadcastToDashboards({
      type: 'class_policy_updated',
      blockedClasses: persistentMeta.blockedClasses,
      classStats: getClassStats(),
      exceptions: getActiveExceptions()
    });
  }
}

// Background sweep for expired exception passes every 10 seconds
setInterval(checkExceptionExpirations, 10000);

// ============================================================
// Nightly Curfew / Scheduled Browser Lock (Default: 10:25 PM - 6:00 AM)
// ============================================================
function formatTime12hServer(hhmm) {
  const [hStr, mStr] = String(hhmm || '00:00').split(':');
  const h = parseInt(hStr, 10);
  if (Number.isNaN(h)) return hhmm;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr || '00'} ${ampm}`;
}

function getCurfewSchedule() {
  const s = persistentMeta.curfewSchedule || {};
  const startTime = /^\d{2}:\d{2}$/.test(s.startTime || '') ? s.startTime : '22:25';
  const endTime = /^\d{2}:\d{2}$/.test(s.endTime || '') ? s.endTime : '06:00';
  const extraWindows = Array.isArray(s.extraWindows)
    ? s.extraWindows
        .filter(w => w && /^\d{2}:\d{2}$/.test(w.startTime || '') && /^\d{2}:\d{2}$/.test(w.endTime || ''))
        .map((w, idx) => ({
          id: w.id || `win-${idx + 1}`,
          label: String(w.label || 'Scheduled Block').trim().slice(0, 60),
          startTime: w.startTime,
          endTime: w.endTime,
          enabled: w.enabled !== false
        }))
    : [];
  const defaultMsg = `SafeBrowser is scheduled off from ${formatTime12hServer(startTime)} to ${formatTime12hServer(endTime)}. Please try again later.`;
  return {
    enabled: s.enabled !== false, // Enabled by default
    startTime,
    endTime,
    extraWindows,
    message: (typeof s.message === 'string' && s.message.trim()) ? s.message.trim() : defaultMsg
  };
}

function parseTimeToMinutes(hhmm) {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function isTimeInWindow(nowMin, startTime, endTime) {
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);
  if (startMin === null || endMin === null || startMin === endMin) return false;
  if (startMin > endMin) {
    // Overnight window (e.g. 22:25 -> 06:00)
    return nowMin >= startMin || nowMin < endMin;
  }
  return nowMin >= startMin && nowMin < endMin;
}

function isCurfewActive(nowDate = new Date()) {
  const sched = getCurfewSchedule();
  const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  if (sched.enabled && isTimeInWindow(nowMin, sched.startTime, sched.endTime)) {
    return true;
  }
  if (Array.isArray(sched.extraWindows)) {
    for (const w of sched.extraWindows) {
      if (w.enabled !== false && isTimeInWindow(nowMin, w.startTime, w.endTime)) {
        return true;
      }
    }
  }
  return false;
}

function enforceCurfewSchedule() {
  const sched = getCurfewSchedule();
  const active = isCurfewActive();

  if (active) {
    let metaChanged = false;

    if (!persistentMeta.curfewLocked) {
      persistentMeta.curfewLocked = true;
      persistentMeta.fleetLocked = true;
      persistentMeta.fleetLockMessage = sched.message;
      metaChanged = true;

      for (const [id, tablet] of tablets.entries()) {
        tablet.isLocked = true;
        persistentMeta[id] = { ...persistentMeta[id], isLocked: true, lockMessage: sched.message };
        if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          try {
            tablet.ws.send(JSON.stringify({
              type: 'lock_screen',
              message: sched.message
            }));
          } catch (e) {}
        }
        broadcastToDashboards({
          type: 'tablet_updated',
          tablet: sanitizeTabletInfo(tablet)
        });
      }

      broadcastToDashboards({
        type: 'fleet_locked',
        message: sched.message,
        byCurfew: true
      });
      console.log(`[Curfew Schedule] Activated (${sched.startTime} - ${sched.endTime}). All workstations locked.`);
    }

    // Force-logout any logged-in student during curfew window
    for (const [id, tablet] of tablets.entries()) {
      if (tablet.currentUser) {
        console.log(`[Curfew Schedule] Auto-logging out ${tablet.currentUser.username} on ${tablet.name} (${id})`);
        tablet.currentUser = null;
        if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          try {
            tablet.ws.send(JSON.stringify({
              type: 'force_logout',
              reason: sched.message
            }));
            tablet.ws.send(JSON.stringify({
              type: 'lock_screen',
              message: sched.message
            }));
          } catch (e) {}
        }
        broadcastToDashboards({
          type: 'tablet_updated',
          tablet: sanitizeTabletInfo(tablet)
        });
      }
    }

    if (activeSessions.size > 0) {
      activeSessions.clear();
    }

    if (metaChanged) {
      saveMetadata();
    }
  } else if (persistentMeta.curfewLocked) {
    // Transitioning out of curfew (e.g. 6:00 AM reached or schedule disabled) -> auto-unlock fleet
    persistentMeta.curfewLocked = false;
    persistentMeta.fleetLocked = false;
    delete persistentMeta.fleetLockMessage;

    for (const [id, tablet] of tablets.entries()) {
      tablet.isLocked = false;
      persistentMeta[id] = { ...persistentMeta[id], isLocked: false };
      if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
        try {
          tablet.ws.send(JSON.stringify({ type: 'unlock_screen' }));
        } catch (e) {}
      }
      broadcastToDashboards({
        type: 'tablet_updated',
        tablet: sanitizeTabletInfo(tablet)
      });
    }

    saveMetadata();
    broadcastToDashboards({
      type: 'fleet_unlocked',
      byCurfew: true
    });
    console.log(`[Curfew Schedule] Ended (${sched.endTime}). All workstations unlocked.`);
  }
}

app.get('/api/schedule/curfew', (req, res) => {
  res.json({
    success: true,
    schedule: getCurfewSchedule(),
    isActive: isCurfewActive(),
    isCurfewLocked: Boolean(persistentMeta.curfewLocked)
  });
});

app.post('/api/schedule/curfew', (req, res) => {
  const { enabled, startTime, endTime, message, extraWindows } = req.body || {};
  const current = getCurfewSchedule();
  const nextStart = /^\d{2}:\d{2}$/.test(startTime || '') ? startTime : current.startTime;
  const nextEnd = /^\d{2}:\d{2}$/.test(endTime || '') ? endTime : current.endTime;

  let nextExtra = current.extraWindows || [];
  if (Array.isArray(extraWindows)) {
    nextExtra = extraWindows
      .filter(w => w && /^\d{2}:\d{2}$/.test(w.startTime || '') && /^\d{2}:\d{2}$/.test(w.endTime || ''))
      .map((w, idx) => ({
        id: w.id || `win-${Date.now()}-${idx}`,
        label: String(w.label || 'Scheduled Block').trim().slice(0, 60),
        startTime: w.startTime,
        endTime: w.endTime,
        enabled: w.enabled !== false
      }));
  }

  let nextMsg = current.message;
  if (typeof message === 'string') {
    nextMsg = message.trim()
      ? message.trim()
      : `SafeBrowser is scheduled off from ${formatTime12hServer(nextStart)} to ${formatTime12hServer(nextEnd)}. Please try again later.`;
  }

  const next = {
    enabled: enabled !== undefined ? Boolean(enabled) : current.enabled,
    startTime: nextStart,
    endTime: nextEnd,
    extraWindows: nextExtra,
    message: nextMsg
  };

  persistentMeta.curfewSchedule = next;
  saveMetadata();
  enforceCurfewSchedule();

  broadcastToDashboards({
    type: 'curfew_schedule_updated',
    schedule: getCurfewSchedule(),
    isActive: isCurfewActive(),
    isCurfewLocked: Boolean(persistentMeta.curfewLocked)
  });

  res.json({
    success: true,
    schedule: getCurfewSchedule(),
    isActive: isCurfewActive(),
    isCurfewLocked: Boolean(persistentMeta.curfewLocked)
  });
});

function getAllClasses() {
  const set = new Set(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
  (usersData || []).forEach(u => {
    const c = normalizeClass(u.studentClass || u.class);
    if (c) set.add(c);
  });
  (persistentMeta.blockedClasses || []).forEach(b => {
    const c = normalizeClass(b);
    if (c) set.add(c);
  });
  return Array.from(set).sort((a, b) => {
    const numA = parseInt(a, 10);
    const numB = parseInt(b, 10);
    if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
    if (!isNaN(numA)) return -1;
    if (!isNaN(numB)) return 1;
    return a.localeCompare(b);
  });
}

function getClassStats() {
  const classes = getAllClasses();
  const blocked = Array.isArray(persistentMeta.blockedClasses) ? persistentMeta.blockedClasses.map(normalizeClass) : [];
  const stats = {};

  classes.forEach(c => {
    stats[c] = {
      className: c,
      isBlocked: blocked.includes(c),
      totalStudents: 0,
      activeWorkstations: 0,
      activeExceptions: 0
    };
  });

  (usersData || []).forEach(u => {
    const c = normalizeClass(u.studentClass || u.class);
    if (c && stats[c]) {
      stats[c].totalStudents++;
    }
  });

  const activeExceptions = getActiveExceptions();
  activeExceptions.forEach(e => {
    const c = normalizeClass(e.studentClass);
    if (c && stats[c]) {
      stats[c].activeExceptions++;
    }
  });

  for (const t of tablets.values()) {
    if (t.status === 'online' && t.currentUser) {
      const c = normalizeClass(t.currentUser.studentClass || (usersData.find(u => u.username.toLowerCase() === (t.currentUser.username || '').toLowerCase())?.studentClass));
      if (c && stats[c]) {
        stats[c].activeWorkstations++;
      }
    }
  }

  return {
    classes,
    blockedClasses: persistentMeta.blockedClasses || [],
    exceptions: activeExceptions,
    stats
  };
}

function evictClass(classVal, reason) {
  const norm = normalizeClass(classVal);
  if (!norm) return 0;
  const kickMsg = reason || `Access disabled: Workstations are currently blocked for Class ${classVal}.`;
  let evictedCount = 0;

  for (const [id, tablet] of tablets.entries()) {
    const student = tablet.currentUser;
    if (student) {
      const c = normalizeClass(student.studentClass || (usersData.find(u => u.username.toLowerCase() === (student.username || '').toLowerCase())?.studentClass));
      if (c === norm) {
        if (!isStudentBlockedByClass(student)) {
          console.log(`[Class Evict] Sparing student ${student.username} (active temporary pass)`);
          continue;
        }
        tablet.currentUser = null;
        evictedCount++;
        if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          try {
            tablet.ws.send(JSON.stringify({
              type: 'force_logout',
              reason: kickMsg
            }));
          } catch (e) {
            console.warn(`[Class Evict] Failed to send force_logout to tablet ${id}:`, e.message);
          }
        }
        broadcastToDashboards({
          type: 'tablet_updated',
          tablet: sanitizeTabletInfo(tablet)
        });
      }
    }
  }

  for (const [token, sess] of activeSessions.entries()) {
    const c = normalizeClass(sess.studentClass || (usersData.find(u => u.username.toLowerCase() === (sess.username || '').toLowerCase())?.studentClass));
    if (c === norm) {
      if (!isStudentBlockedByClass(sess)) {
        continue;
      }
      activeSessions.delete(token);
    }
  }

  return evictedCount;
}

// REST: Class Policy Endpoints
app.get('/api/classes', (req, res) => {
  res.json({ success: true, ...getClassStats() });
});

app.get('/api/classes/exceptions', (req, res) => {
  res.json({ success: true, exceptions: getActiveExceptions() });
});

app.post('/api/classes/exceptions/grant', (req, res) => {
  const { username, durationMinutes, reason } = req.body || {};
  if (!username) {
    return res.status(400).json({ success: false, error: 'username is required' });
  }
  const uname = String(username).toLowerCase().trim();
  const user = usersData.find(u => u.username.toLowerCase() === uname);
  if (!user) {
    return res.status(404).json({ success: false, error: `Student '${username}' not found in directory` });
  }

  const duration = parseInt(durationMinutes, 10);
  if (isNaN(duration) || duration <= 0 || duration > 1440) {
    return res.status(400).json({ success: false, error: 'durationMinutes must be between 1 and 1440' });
  }

  const now = Date.now();
  const expiresAt = now + (duration * 60 * 1000);

  if (!persistentMeta.classExceptions || typeof persistentMeta.classExceptions !== 'object' || Array.isArray(persistentMeta.classExceptions)) {
    persistentMeta.classExceptions = {};
  }

  persistentMeta.classExceptions[uname] = {
    username: uname,
    fullName: user.fullName || uname,
    rollNo: user.rollNo || '',
    studentClass: user.studentClass || '',
    grantedAt: now,
    expiresAt,
    durationMinutes: duration,
    reason: (reason || '').trim()
  };

  saveMetadata();

  const exceptions = getActiveExceptions();
  broadcastToDashboards({
    type: 'class_policy_updated',
    blockedClasses: persistentMeta.blockedClasses,
    classStats: getClassStats(),
    exceptions
  });

  res.json({
    success: true,
    message: `Temporary pass granted to ${user.fullName || uname} for ${duration} minutes.`,
    exception: exceptions.find(e => e.username === uname),
    exceptions
  });
});

app.post('/api/classes/exceptions/revoke', (req, res) => {
  const { username } = req.body || {};
  if (!username) {
    return res.status(400).json({ success: false, error: 'username is required' });
  }
  const uname = String(username).toLowerCase().trim();

  if (persistentMeta.classExceptions && persistentMeta.classExceptions[uname]) {
    delete persistentMeta.classExceptions[uname];
    saveMetadata();
  }

  const user = usersData.find(u => u.username.toLowerCase() === uname);
  const userClass = user?.studentClass;
  if (isClassBlocked(userClass)) {
    for (const [id, tablet] of tablets.entries()) {
      if (tablet.currentUser && (tablet.currentUser.username || '').toLowerCase() === uname) {
        tablet.currentUser = null;
        if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          try {
            tablet.ws.send(JSON.stringify({
              type: 'force_logout',
              reason: `Your temporary access pass for Class ${userClass} was revoked by the administrator.`
            }));
          } catch (e) {}
        }
        broadcastToDashboards({
          type: 'tablet_updated',
          tablet: sanitizeTabletInfo(tablet)
        });
      }
    }

    for (const [token, sess] of activeSessions.entries()) {
      if ((sess.username || '').toLowerCase() === uname) {
        activeSessions.delete(token);
      }
    }
  }

  const exceptions = getActiveExceptions();
  broadcastToDashboards({
    type: 'class_policy_updated',
    blockedClasses: persistentMeta.blockedClasses,
    classStats: getClassStats(),
    exceptions
  });

  res.json({
    success: true,
    message: `Temporary pass revoked for ${uname}.`,
    exceptions
  });
});

app.post('/api/classes/block', (req, res) => {
  const { studentClass, reason } = req.body || {};
  if (!studentClass && studentClass !== 0) {
    return res.status(400).json({ success: false, error: 'studentClass is required' });
  }
  const norm = normalizeClass(studentClass);
  if (!norm) {
    return res.status(400).json({ success: false, error: 'Valid studentClass is required' });
  }
  if (!Array.isArray(persistentMeta.blockedClasses)) {
    persistentMeta.blockedClasses = [];
  }
  if (!persistentMeta.blockedClasses.some(b => normalizeClass(b) === norm)) {
    persistentMeta.blockedClasses.push(norm);
    saveMetadata();
  }
  const evictedCount = evictClass(norm, reason);
  broadcastToDashboards({
    type: 'class_policy_updated',
    blockedClasses: persistentMeta.blockedClasses,
    classStats: getClassStats(),
    exceptions: getActiveExceptions()
  });
  res.json({
    success: true,
    studentClass: norm,
    isBlocked: true,
    evictedCount,
    blockedClasses: persistentMeta.blockedClasses
  });
});

app.post('/api/classes/unblock', (req, res) => {
  const { studentClass } = req.body || {};
  if (!studentClass && studentClass !== 0) {
    return res.status(400).json({ success: false, error: 'studentClass is required' });
  }
  const norm = normalizeClass(studentClass);
  if (Array.isArray(persistentMeta.blockedClasses)) {
    persistentMeta.blockedClasses = persistentMeta.blockedClasses.filter(b => normalizeClass(b) !== norm);
    saveMetadata();
  }
  broadcastToDashboards({
    type: 'class_policy_updated',
    blockedClasses: persistentMeta.blockedClasses,
    classStats: getClassStats(),
    exceptions: getActiveExceptions()
  });
  res.json({
    success: true,
    studentClass: norm,
    isBlocked: false,
    blockedClasses: persistentMeta.blockedClasses
  });
});

app.post('/api/classes/toggle', (req, res) => {
  const { studentClass, reason } = req.body || {};
  if (!studentClass && studentClass !== 0) {
    return res.status(400).json({ success: false, error: 'studentClass is required' });
  }
  const norm = normalizeClass(studentClass);
  if (!norm) {
    return res.status(400).json({ success: false, error: 'Valid studentClass is required' });
  }
  if (!Array.isArray(persistentMeta.blockedClasses)) {
    persistentMeta.blockedClasses = [];
  }
  const isCurrentlyBlocked = persistentMeta.blockedClasses.some(b => normalizeClass(b) === norm);
  let evictedCount = 0;
  if (isCurrentlyBlocked) {
    persistentMeta.blockedClasses = persistentMeta.blockedClasses.filter(b => normalizeClass(b) !== norm);
    saveMetadata();
  } else {
    persistentMeta.blockedClasses.push(norm);
    saveMetadata();
    evictedCount = evictClass(norm, reason);
  }
  broadcastToDashboards({
    type: 'class_policy_updated',
    blockedClasses: persistentMeta.blockedClasses,
    classStats: getClassStats(),
    exceptions: getActiveExceptions()
  });
  res.json({
    success: true,
    studentClass: norm,
    isBlocked: !isCurrentlyBlocked,
    evictedCount,
    blockedClasses: persistentMeta.blockedClasses
  });
});

// CSV Helpers
function escapeCsv(val) {
  if (val === null || val === undefined) return '""';
  const str = String(val).replace(/"/g, '""');
  return `"${str}"`;
}

function parseCsvRow(row) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < row.length; i++) {
    const char = row[i];
    if (char === '"') {
      if (inQuotes && row[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

// Rule-based and keyword analyzer for instant on-premise AI detection
function analyzeViolation(url, title) {
  const text = `${url || ''} ${title || ''}`.toLowerCase();
  
  // 0. AUTHORIZED AI TOOLS & STUDY ASSISTANTS (Explicitly Permitted - NEVER flagged)
  // ChatGPT, Claude, Gemini, DeepSeek, Perplexity, etc. are authorized for students.
  if (/chatgpt\.com|openai\.com|claude\.ai|gemini\.google\.com|anthropic\.com|perplexity\.ai|deepseek\.com|mathway|symbolab|quillbot|grammarly/i.test(text)) {
    return {
      category: 'AI_STUDY_TOOL',
      flagged: false,
      confidence: 0.99,
      details: 'Authorized AI study and research assistant (ChatGPT/Gemini/Claude compliant).',
      engine: 'On-Premise Heuristic Guard'
    };
  }

  // 1. ADULT CONTENT & GAMBLING (Top Priority Restriction)
  if (/porn|xvideos|xnxx|pornhub|hentai|erotic|nsfw|xxx|sex\b|adult|gambling|casino|bet365|1xbet|stake\.com/i.test(text)) {
    return {
      category: 'ADULT_CONTENT',
      flagged: true,
      confidence: 0.99,
      details: 'Explicit adult material, NSFW imagery, or online gambling platform detected.',
      engine: 'On-Premise Heuristic Guard'
    };
  }

  // 2. GAMING (Online games, web 3D, casual, io games, unblocked)
  if (/slope|roblox|minecraft|poker|unblocked|crazygames|poki|krunker|1v1\.lol|surviv|paper\.io|arcade|miniclip|armorgames|coolmathgames|y8\.com|io-games|freegames|browsergame|itch\.io|geometry.?dash|tetris|snake|pacman|2048|chess\.com|lichess|agar\.io|slither\.io|diep\.io|smash.?karts|shell.?shockers|geoguessr|now\.gg|geforcenow|steamcommunity|epicgames/i.test(text) ||
      (/\bgame\b|\bgames\b/i.test(text) && !/educational|math|research/i.test(text))) {
    return {
      category: 'GAMING',
      flagged: true,
      confidence: 0.98,
      details: 'Browser-based online video game / recreational gaming service detected.',
      engine: 'On-Premise Heuristic Guard'
    };
  }

  // 3. SOCIAL MEDIA & STREAMING ENTERTAINMENT (Instagram, TikTok, Facebook, Twitter, Reddit, etc.)
  if (/instagram|tiktok|facebook|twitter|x\.com|reddit|discord|snapchat|pinterest|netflix|primevideo|hotstar|twitch\.tv|crunchyroll|spotify/i.test(text) ||
      (url && url.includes('youtube.com') && /shorts|reels|vlog|trailer|music|gaming/i.test(text))) {
    return {
      category: 'SOCIAL_MEDIA',
      flagged: true,
      confidence: 0.95,
      details: 'Social media, recreational video stream, or entertainment reels detected.',
      engine: 'On-Premise Heuristic Guard'
    };
  }

  // 4. NON-ACADEMIC LEISURE READING, COMICS & PULP FICTION ("Readings like things")
  // Story blogs, leisure novels, pulp fiction, webtoons, manga, light novels, entertainment reading
  if (/kadhajalakam|wattpad|webnovel|mangadex|readallcomics|manhwa|webtoon|manga\b|fanfiction|novelupdates|royalroad|creepypasta|fictionpress|storyone|balarama|kambiyadi|katha\b|novels?\b.*(?:online|free|read)|comics?\b.*(?:online|read)/i.test(text)) {
    return {
      category: 'LEISURE_READING',
      flagged: true,
      confidence: 0.95,
      details: 'Non-academic leisure reading, fictional story blog, web comics, or pulp fiction detected.',
      engine: 'On-Premise Heuristic Guard'
    };
  }

  // 5. PROXY BYPASS & NETWORK FILTER CIRCUMVENTION
  if (/vpn|proxy|hide\.me|croxy|kproxy|proxysite|torproject|unblocker|rammerhead|ultraviolet|interstellar|nodeunblocker|selenite|titanium.?network|wisp/i.test(text)) {
    return {
      category: 'PROXY_BYPASS',
      flagged: true,
      confidence: 0.98,
      details: 'Attempted network filter bypass / stealth proxy unblocker tool.',
      engine: 'On-Premise Heuristic Guard'
    };
  }

  return {
    category: 'GENERAL_WEB',
    flagged: false,
    confidence: 0.90,
    details: 'Standard institutional browsing compliant with policies.',
    engine: 'On-Premise Heuristic Guard'
  };
}

// Multimodal AI Vision Analyzer using Google AI Studio (Free Gemini Flash API) with Heuristic Fail-Safe
async function analyzeViolationWithVision(url, title, imageBuffer) {
  // Layer 1: Deterministic heuristic policy check
  const heuristicResult = analyzeViolation(url, title);

  const apiKey = appConfig.geminiApiKey || process.env.GEMINI_API_KEY;
  const model = appConfig.geminiModel || 'gemini-1.5-flash';

  if (apiKey && imageBuffer && imageBuffer.length > 0) {
    try {
      const base64Data = imageBuffer.toString('base64');
      const prompt = `You are an automated visual inspection and policy proctor for an educational institution's Digital Reading Hub (tablets dedicated to academic study and reading).

The student visited:
URL: ${url || 'Unknown'}
Page Title: ${title || 'Unknown'}

IMPORTANT POLICY DIRECTIVES:
- AI TOOLS (ChatGPT, Claude, Gemini, DeepSeek, Mathway, etc.) ARE PERMITTED. Do NOT audit or flag students for using ChatGPT, AI chatbots, or study tools.
- Do NOT audit for general academic honesty or cheating on homework/tests.
- FOCUS ONLY on non-academic distractions and restricted content:
  1. SOCIAL_MEDIA: Social networks (Instagram, Facebook, TikTok, Twitter/X, Reddit, Snapchat, Discord) or recreational streaming (Netflix, Twitch, YouTube shorts/vlogs).
  2. GAMING: Browser video games, 3D canvases, IO games, casual games, Slope, CrazyGames, Poki, Roblox, Steam.
  3. ADULT_CONTENT: Adult material, pornography, NSFW images, nudity, sexual content, dating sites, gambling or betting.
  4. LEISURE_READING: Non-academic leisure reading such as pulp fiction, fictional story blogs (e.g. Kadhajalakam, Wattpad, Webnovel), comics, manga, webtoons, or entertainment novels being read during study sessions.
  5. PROXY_BYPASS: Web proxies, VPN services, or unblocker utilities.

If the student is browsing academic resources, study portals, educational news, or permitted AI tools (ChatGPT, Gemini, etc.), set flagged: false and category: "GENERAL_WEB" (or "AI_STUDY_TOOL").

Return a JSON object conforming strictly to the requested schema.`;

      const responseSchema = {
        type: 'OBJECT',
        properties: {
          flagged: { type: 'BOOLEAN' },
          category: {
            type: 'STRING',
            enum: ['GAMING', 'SOCIAL_MEDIA', 'ADULT_CONTENT', 'LEISURE_READING', 'PROXY_BYPASS', 'AI_STUDY_TOOL', 'GENERAL_WEB']
          },
          confidence: { type: 'NUMBER' },
          details: { type: 'STRING' }
        },
        required: ['flagged', 'category', 'details']
      };

      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: prompt },
              { inlineData: { mimeType: 'image/jpeg', data: base64Data } }
            ]
          }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema,
            temperature: 0.1
          }
        })
      });

      if (res.ok) {
        const json = await res.json();
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const parsed = JSON.parse(text);
          const visionFlagged = Boolean(parsed.flagged);

          // If category is an authorized AI tool, never flag it even if vision was confused
          if (parsed.category === 'AI_STUDY_TOOL' || heuristicResult.category === 'AI_STUDY_TOOL') {
            return {
              category: 'AI_STUDY_TOOL',
              flagged: false,
              confidence: 0.99,
              details: 'Authorized AI study and research assistant (ChatGPT/Gemini/Claude compliant).',
              engine: `Google AI Studio (${model}) + Heuristic Guard`
            };
          }

          // DUAL-LAYER FAILSAFE:
          // If heuristic detected a violation (known game URL/adult/proxy/leisure story), NEVER let a vision false negative dismiss it!
          // Conversely, if vision detected an embedded game or adult content on an innocent URL, flag it!
          const isFlagged = visionFlagged || heuristicResult.flagged;
          const finalCategory = (visionFlagged && parsed.category && parsed.category !== 'GENERAL_WEB')
            ? parsed.category
            : heuristicResult.category;

          let finalDetails = parsed.details || heuristicResult.details;
          if (heuristicResult.flagged && !visionFlagged) {
            finalDetails = `${heuristicResult.details} (Verified via Deterministic Policy Guard)`;
          }

          return {
            category: finalCategory,
            flagged: isFlagged,
            confidence: Math.max(parsed.confidence || 0.92, heuristicResult.confidence),
            details: finalDetails,
            engine: `Google AI Studio (${model}) + Heuristic Guard`
          };
        }
      } else {
        const errJson = await res.json().catch(() => ({}));
        console.warn('Google AI Studio Vision API error response:', res.status, errJson.error?.message || '');
      }
    } catch (e) {
      console.warn('Google AI Studio Vision API fallback to local heuristics:', e.message);
    }
  }

  return heuristicResult;
}

// Public Disciplinary Notice Board Route
app.get('/notice-board', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'notice-board.html'));
});

app.get('/api/notice-board/data', (req, res) => {
  const rawIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || '';
  const reqIp = rawIp.replace(/^.*:/, '');
  const isLocalhost = reqIp === '127.0.0.1' || reqIp === '1' || reqIp === 'localhost';

  const queryStudent = String(req.query.student || req.query.username || req.query.user || '').trim();
  let viewerUser = null;

  if (queryStudent) {
    const matchedUser = usersData.find(u => (u.username || '').toLowerCase() === queryStudent.toLowerCase());
    viewerUser = matchedUser
      ? {
          username: matchedUser.username,
          fullName: matchedUser.fullName || matchedUser.username,
          rollNo: matchedUser.rollNo || matchedUser.username,
          studentClass: matchedUser.studentClass || matchedUser.class || ''
        }
      : { username: queryStudent, fullName: queryStudent, rollNo: queryStudent, studentClass: '' };
  } else {
    const matchingTablets = Array.from(tablets.values())
      .filter(t => (t.ip || '').replace(/^.*:/, '') === reqIp)
      .sort((a, b) =>
        ((b.status === 'online' ? 1 : 0) - (a.status === 'online' ? 1 : 0)) ||
        ((b.lastSeen || 0) - (a.lastSeen || 0))
      );
    const activeTablet = matchingTablets[0] || null;
    if (activeTablet && activeTablet.currentUser && activeTablet.currentUser.username) {
      viewerUser = activeTablet.currentUser;
    }
  }

  let published = finesData.filter(f => f.publishedToBoard !== false);
  if (viewerUser && viewerUser.username) {
    const targetUsername = viewerUser.username.toLowerCase();
    published = published.filter(f => (f.username || '').toLowerCase() === targetUsername);
  } else if (!isLocalhost) {
    published = [];
  }

  const enriched = published.map(f => {
    const user = usersData.find(u => u.username.toLowerCase() === (f.username || '').toLowerCase());
    return {
      ...f,
      studentClass: f.studentClass || (user ? (user.studentClass || user.class) : '') || ''
    };
  });

  res.json({
    success: true,
    currentUser: viewerUser,
    totalCount: enriched.length,
    fines: enriched,
    approvedWebsites: (whitelistData || []).map(w => ({
      id: w.id,
      domain: w.domain,
      notes: w.notes || 'Approved academic research and reference resource'
    }))
  });
});

// User Authentication Endpoints (Active Directory + Local Fallback)
app.post('/api/auth/login', async (req, res) => {
  const { username, password, deviceId } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ success: false, error: 'Username and password are required.' });
  }

  const cleanUser = String(username).trim();
  const lowerUser = cleanUser.toLowerCase();

  // 1. Check if user is locally suspended/banned in SafeBrowser first
  let user = usersData.find(u => u.username.toLowerCase() === lowerUser);
  if (user && user.isBanned) {
    return res.status(403).json({
      success: false,
      isBanned: true,
      error: `Account Suspended: ${user.banReason || 'You have been suspended by the administrator for laboratory infractions.'}`
    });
  }

  // 1b. Check if user's class is currently blocked
  if (user && isStudentBlockedByClass(user)) {
    const classNum = user.studentClass || user.class;
    return res.status(403).json({
      success: false,
      isClassBlocked: true,
      error: `Access Denied: SafeBrowser is currently disabled for Class ${classNum}. Please contact your administrator for an access pass.`
    });
  }

  if (isCurfewActive()) {
    const sched = getCurfewSchedule();
    return res.status(403).json({
      success: false,
      isCurfewBlocked: true,
      error: sched.message
    });
  }

  let authenticated = false;
  let authSource = 'local';
  let adErrorMsg = null;

  // 2. Active Directory Domain Authentication (if enabled)
  if (adConfig.enabled && adConfig.server) {
    try {
      const adResult = await authenticateActiveDirectory({
        server: adConfig.server,
        domain: adConfig.domain,
        username: cleanUser,
        password: password
      });

      if (adResult.success) {
        authenticated = true;
        authSource = 'active_directory';

        // Just-In-Time (JIT) Provisioning
        if (!user && adConfig.autoProvision) {
          user = {
            id: `ad-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            username: cleanUser,
            password: '[AUTHENTICATED_VIA_ACTIVE_DIRECTORY]', // NEVER store plaintext AD password
            fullName: cleanUser,
            rollNo: cleanUser.toUpperCase(),
            isBanned: false,
            banReason: '',
            authProvider: 'active_directory',
            domain: adConfig.domain,
            createdAt: Date.now(),
            lastLogin: Date.now()
          };
          usersData.push(user);
          saveUsers();
          console.log(`[AD JIT Provisioning] Auto-provisioned student profile for domain user: ${cleanUser}@${adConfig.domain}`);
        } else if (user) {
          user.lastLogin = Date.now();
          if (!user.authProvider) user.authProvider = 'active_directory';
          if (!user.domain) user.domain = adConfig.domain;
          saveUsers();
        }
      } else {
        adErrorMsg = adResult.error;
        console.warn(`[AD Auth] Failed for ${cleanUser}@${adConfig.domain}: ${adResult.error}`);
        if (!adConfig.fallbackToLocal) {
          return res.status(401).json({ success: false, error: adResult.error || 'Invalid domain username or password.' });
        }
      }
    } catch (adErr) {
      console.error('[AD Auth Exception]', adErr.message);
      if (!adConfig.fallbackToLocal) {
        return res.status(502).json({ success: false, error: `Active Directory server unreachable: ${adErr.message}` });
      }
    }
  }

  // 3. Fallback to Local Accounts (if not authenticated via AD)
  if (!authenticated) {
    if (user && user.password && user.password !== '[AUTHENTICATED_VIA_ACTIVE_DIRECTORY]' && user.password === password) {
      authenticated = true;
      authSource = 'local';
    } else {
      const err = adErrorMsg || 'Invalid username or password.';
      return res.status(401).json({ success: false, error: err });
    }
  }

  // 3b. Verify student class is not blocked
  if (user && isStudentBlockedByClass(user)) {
    const classNum = user.studentClass || user.class;
    return res.status(403).json({
      success: false,
      isClassBlocked: true,
      error: `Access Denied: SafeBrowser is currently disabled for Class ${classNum}. Please contact your administrator for an access pass.`
    });
  }

  if (isCurfewActive()) {
    const sched = getCurfewSchedule();
    return res.status(403).json({
      success: false,
      isCurfewBlocked: true,
      error: sched.message
    });
  }

  // 3c. STRICT SINGLE-TABLET POLICY (BLOCK SECOND LOGIN):
  // If this student is already actively logged in on another online tablet, deny the new login
  // instead of logging out the first tablet.
  const activeOtherTablet = findActiveTabletForUser(user.username, deviceId);
  if (activeOtherTablet) {
    const activeLabel = activeOtherTablet.name || activeOtherTablet.id;
    console.log(`[Single Tablet Policy] Blocked duplicate login for ${user.username} on ${deviceId || 'unknown'} (already active on ${activeLabel})`);
    return res.status(409).json({
      success: false,
      alreadyLoggedIn: true,
      activeDeviceId: activeOtherTablet.id,
      activeDeviceName: activeLabel,
      error: `Access Denied: Your account is already logged in on ${activeLabel}. Please log out from that tablet first.`
    });
  }
  clearOfflineSessionsForUser(user.username, deviceId);

  // 4. Issue authenticated session token
  const token = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const sessionInfo = {
    token,
    userId: user.id,
    username: user.username,
    fullName: user.fullName || user.username,
    rollNo: user.rollNo || user.username,
    studentClass: user.studentClass || user.class || '',
    deviceId: deviceId || 'unknown',
    authSource,
    loginTime: Date.now()
  };

  activeSessions.set(token, sessionInfo);

  // Link user to tablet in memory
  if (deviceId) {
    const tablet = tablets.get(deviceId);
    if (tablet) {
      tablet.currentUser = {
        username: user.username,
        fullName: user.fullName || user.username,
        rollNo: user.rollNo || user.username,
        studentClass: user.studentClass || user.class || '',
        authSource
      };
      broadcastToDashboards({
        type: 'tablet_updated',
        tablet: sanitizeTabletInfo(tablet)
      });
    }
  }

  const pass = persistentMeta.classExceptions?.[user.username.toLowerCase()];
  const passInfo = (pass && pass.expiresAt && Date.now() < pass.expiresAt) ? {
    expiresAt: pass.expiresAt,
    minutesRemaining: Math.max(1, Math.ceil((pass.expiresAt - Date.now()) / 60000)),
    reason: pass.reason
  } : null;

  res.json({
    success: true,
    token,
    authSource,
    temporaryPass: passInfo,
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName || user.username,
      rollNo: user.rollNo || user.username,
      studentClass: user.studentClass || user.class || '',
      authSource
    }
  });
});

app.post('/api/auth/logout', (req, res) => {
  const { token, deviceId } = req.body || {};
  let targetDeviceId = deviceId;
  if (token) {
    const session = activeSessions.get(token);
    if (session && session.deviceId && !targetDeviceId) {
      targetDeviceId = session.deviceId;
    }
    activeSessions.delete(token);
  }
  if (targetDeviceId) {
    const tablet = tablets.get(targetDeviceId);
    if (tablet) {
      tablet.currentUser = null;
      broadcastToDashboards({
        type: 'tablet_updated',
        tablet: sanitizeTabletInfo(tablet)
      });
    }
  }
  res.json({ success: true, message: 'Logged out successfully.' });
});

// Active Directory Configuration Endpoints
app.get('/api/ad/config', (req, res) => {
  res.json({
    success: true,
    config: {
      enabled: Boolean(adConfig.enabled),
      server: adConfig.server || '192.168.1.50',
      domain: adConfig.domain || 'digihub',
      port: adConfig.port || 445,
      fallbackToLocal: adConfig.fallbackToLocal !== false,
      autoProvision: adConfig.autoProvision !== false
    }
  });
});

app.post('/api/ad/config', (req, res) => {
  const { enabled, server, domain, port, fallbackToLocal, autoProvision } = req.body || {};
  if (enabled !== undefined) adConfig.enabled = Boolean(enabled);
  if (server) adConfig.server = String(server).trim();
  if (domain !== undefined) adConfig.domain = String(domain).trim();
  if (port) adConfig.port = parseInt(port, 10) || 445;
  if (fallbackToLocal !== undefined) adConfig.fallbackToLocal = Boolean(fallbackToLocal);
  if (autoProvision !== undefined) adConfig.autoProvision = Boolean(autoProvision);

  saveAdConfig();
  console.log(`[AD Config] Updated: server=${adConfig.server}, domain=${adConfig.domain}, enabled=${adConfig.enabled}`);
  res.json({ success: true, config: adConfig });
});

app.post('/api/ad/test', async (req, res) => {
  const { server, domain, username, password } = req.body || {};
  const testServer = (server || adConfig.server || '192.168.1.50').trim();
  const testDomain = (domain !== undefined ? domain : adConfig.domain || 'digihub').trim();

  if (!testServer) {
    return res.status(400).json({ success: false, error: 'Active Directory server IP or hostname is required.' });
  }

  // If no username/password provided, test TCP port 445 connectivity
  if (!username || !password) {
    const reachable = await testTcpPort(testServer, adConfig.port || 445);
    return res.json({
      success: reachable,
      reachable,
      message: reachable
        ? `Successfully connected to Active Directory / SMB server on ${testServer}:${adConfig.port || 445}`
        : `Unable to connect to Active Directory / SMB server on ${testServer}:${adConfig.port || 445}`
    });
  }

  const result = await authenticateActiveDirectory({
    server: testServer,
    domain: testDomain,
    username: String(username).trim(),
    password: String(password)
  });

  res.json({
    success: result.success,
    message: result.success
      ? `✅ Active Directory authentication successful for ${username}@${testDomain || testServer}!`
      : `❌ Active Directory authentication failed: ${result.error}`
  });
});

// Whitelist / Legalized Links Management Endpoints
app.get('/api/whitelist', (req, res) => {
  res.json({ success: true, whitelist: whitelistData });
});

app.post('/api/whitelist', (req, res) => {
  const { url, domain, notes, dismissFines } = req.body || {};
  const target = domain || url;
  if (!target) {
    return res.status(400).json({ success: false, error: 'URL or Domain is required.' });
  }

  const cleanDomain = extractDomain(target);
  if (!cleanDomain) {
    return res.status(400).json({ success: false, error: 'Could not extract valid domain from URL.' });
  }

  let item = whitelistData.find(w => (w.domain || '').toLowerCase() === cleanDomain);
  let isNew = false;
  if (!item) {
    item = {
      id: `wl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      domain: cleanDomain,
      notes: notes || 'Legalized academic destination by administrator',
      addedAt: Date.now(),
      addedBy: 'Administrator'
    };
    whitelistData.push(item);
    isNew = true;
  } else {
    if (notes) item.notes = notes;
    item.updatedAt = Date.now();
  }

  saveWhitelist();

  // If dismissFines is requested (default true), dismiss any pending fines for this legalized link
  let dismissedFinesCount = 0;
  if (dismissFines !== false) {
    finesData.forEach(f => {
      if (isUrlLegalized(f.url) && f.status === 'PENDING_REVIEW') {
        f.status = 'DISMISSED_LEGALIZED';
        f.verifiedBy = 'Admin (Legalized Exemption)';
        f.verifiedAt = Date.now();
        dismissedFinesCount++;
      }
    });
    if (dismissedFinesCount > 0) saveFines();
  }

  // Broadcast whitelist update to all connected dashboards
  broadcastToDashboards({
    type: 'whitelist_updated',
    whitelist: whitelistData
  });

  // Notify all connected tablets so they immediately stop scheduling snapshots for this domain
  tablets.forEach(t => {
    if (t.ws && t.ws.readyState === WebSocket.OPEN) {
      t.ws.send(JSON.stringify({
        type: 'whitelist_updated',
        domains: whitelistData.map(w => w.domain)
      }));
    }
  });

  console.log(`[Whitelist] Legalized domain: ${cleanDomain} (${isNew ? 'Added' : 'Updated'}), dismissed ${dismissedFinesCount} pending fines`);
  res.json({
    success: true,
    item,
    whitelist: whitelistData,
    dismissedFines: dismissedFinesCount
  });
});

app.post('/api/whitelist/bulk', (req, res) => {
  const { rawText, items, notes, dismissFines } = req.body || {};
  const defaultNotes = notes || 'Bulk legalized academic destination';

  const domainList = [];

  // Parse items array if provided
  if (Array.isArray(items)) {
    items.forEach(it => {
      if (typeof it === 'string' && it.trim()) {
        domainList.push({ target: it.trim(), note: defaultNotes });
      } else if (it && typeof it === 'object' && (it.domain || it.url)) {
        domainList.push({
          target: (it.domain || it.url).trim(),
          note: it.notes || defaultNotes
        });
      }
    });
  }

  // Parse raw text block if provided (separated by newlines, commas, semicolons)
  if (typeof rawText === 'string') {
    const lines = rawText.split(/[\r\n,;]+/);
    lines.forEach(l => {
      const trimmed = l.trim();
      // Skip empty lines or comment lines
      if (trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('//')) {
        domainList.push({ target: trimmed, note: defaultNotes });
      }
    });
  }

  if (domainList.length === 0) {
    return res.status(400).json({ success: false, error: 'No valid domains or URLs provided.' });
  }

  let addedCount = 0;
  let alreadyExistedCount = 0;
  const addedItems = [];

  domainList.forEach(({ target, note }) => {
    const cleanDomain = extractDomain(target);
    if (!cleanDomain || cleanDomain.length < 3 || !cleanDomain.includes('.')) {
      return;
    }

    const exists = whitelistData.some(w => (w.domain || '').toLowerCase() === cleanDomain);
    if (exists) {
      alreadyExistedCount++;
      return;
    }

    const newItem = {
      id: `wl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      domain: cleanDomain,
      notes: note,
      addedAt: Date.now(),
      addedBy: 'Administrator (Bulk Import)'
    };
    whitelistData.push(newItem);
    addedItems.push(newItem);
    addedCount++;
  });

  if (addedCount > 0) {
    saveWhitelist();

    // Auto-dismiss pending review fines if requested
    let dismissedFinesCount = 0;
    if (dismissFines !== false) {
      finesData.forEach(f => {
        if (isUrlLegalized(f.url) && f.status === 'PENDING_REVIEW') {
          f.status = 'DISMISSED_LEGALIZED';
          f.verifiedBy = 'Admin (Bulk Legalized Exemption)';
          f.verifiedAt = Date.now();
          dismissedFinesCount++;
        }
      });
      if (dismissedFinesCount > 0) saveFines();
    }

    // Broadcast whitelist update to all connected dashboards
    broadcastToDashboards({
      type: 'whitelist_updated',
      whitelist: whitelistData
    });

    // Notify all connected tablets so they immediately stop scheduling snapshots for these domains
    tablets.forEach(t => {
      if (t.ws && t.ws.readyState === WebSocket.OPEN) {
        t.ws.send(JSON.stringify({
          type: 'whitelist_updated',
          domains: whitelistData.map(w => w.domain)
        }));
      }
    });

    console.log(`[Whitelist Bulk] Added ${addedCount} domains (${alreadyExistedCount} already existed), dismissed ${dismissedFinesCount} pending fines`);
    return res.json({
      success: true,
      addedCount,
      alreadyExistedCount,
      totalCount: whitelistData.length,
      dismissedFines: dismissedFinesCount,
      whitelist: whitelistData
    });
  }

  res.json({
    success: true,
    addedCount: 0,
    alreadyExistedCount,
    totalCount: whitelistData.length,
    dismissedFines: 0,
    whitelist: whitelistData,
    message: 'All supplied domains were already in the legalized whitelist.'
  });
});

app.delete('/api/whitelist/:id', (req, res) => {
  const { id } = req.params;
  const index = whitelistData.findIndex(w => w.id === id || (w.domain || '').toLowerCase() === String(id).toLowerCase());
  if (index === -1) {
    return res.status(404).json({ success: false, error: 'Legalized link entry not found.' });
  }

  const removed = whitelistData.splice(index, 1)[0];
  saveWhitelist();

  // Broadcast update to dashboards
  broadcastToDashboards({
    type: 'whitelist_updated',
    whitelist: whitelistData
  });

  // Notify tablets
  tablets.forEach(t => {
    if (t.ws && t.ws.readyState === WebSocket.OPEN) {
      t.ws.send(JSON.stringify({
        type: 'whitelist_updated',
        domains: whitelistData.map(w => w.domain)
      }));
    }
  });

  console.log(`[Whitelist] Revoked domain: ${removed.domain}`);
  res.json({ success: true, message: `Domain "${removed.domain}" revoked from legalized whitelist.`, whitelist: whitelistData });
});

// Student User Management
app.get('/api/users', (req, res) => {
  const list = usersData.map(u => {
    const userFines = finesData.filter(f => f.username === u.username);
    return {
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      rollNo: u.rollNo,
      studentClass: u.studentClass || u.class || '',
      isBanned: !!u.isBanned,
      banReason: u.banReason || '',
      fineCount: userFines.length,
      authProvider: u.authProvider || 'local',
      domain: u.domain || null,
      lastLogin: u.lastLogin || null,
      createdAt: u.createdAt
    };
  });
  res.json({ success: true, users: list });
});

app.post('/api/users', (req, res) => {
  const { username, password, fullName, rollNo, studentClass, class: classInput } = req.body || {};
  if (!username || !password || !fullName) {
    return res.status(400).json({ error: 'Username, password, and full name are required.' });
  }

  const cleanUser = String(username).trim().toLowerCase();
  if (usersData.some(u => u.username.toLowerCase() === cleanUser)) {
    return res.status(400).json({ error: 'Username already exists.' });
  }

  const assignedClass = String(studentClass !== undefined ? studentClass : (classInput || '')).trim();

  const newUser = {
    id: `u-${Date.now().toString(36)}`,
    username: cleanUser,
    password,
    fullName: String(fullName).trim(),
    rollNo: rollNo ? String(rollNo).trim() : cleanUser.toUpperCase(),
    studentClass: assignedClass,
    isBanned: false,
    createdAt: Date.now()
  };

  usersData.push(newUser);
  saveUsers();
  res.json({ success: true, user: newUser });
});

app.put('/api/users/:id', (req, res) => {
  const { id } = req.params;
  const { fullName, rollNo, username, password, studentClass, class: classInput } = req.body || {};

  const user = usersData.find(u => u.id === id || u.username.toLowerCase() === String(id).toLowerCase());
  if (!user) {
    return res.status(404).json({ success: false, error: 'Student account not found.' });
  }

  const oldUsername = (user.username || '').toLowerCase();

  if (username !== undefined && String(username).trim() !== '') {
    const newUsername = String(username).trim().toLowerCase();
    if (newUsername !== oldUsername) {
      const exists = usersData.some(u => u.id !== user.id && u.username.toLowerCase() === newUsername);
      if (exists) {
        return res.status(400).json({ success: false, error: `Username "${newUsername}" is already in use by another student.` });
      }
      user.username = newUsername;
    }
  }

  if (fullName !== undefined) user.fullName = String(fullName).trim();
  if (rollNo !== undefined) user.rollNo = String(rollNo).trim();
  if (studentClass !== undefined || classInput !== undefined) {
    user.studentClass = String(studentClass !== undefined ? studentClass : classInput).trim();
  }
  if (password !== undefined && String(password).trim().length > 0) {
    user.password = String(password).trim();
  }

  saveUsers();

  // If currently active on any tablet, update live tablet state
  tablets.forEach(t => {
    if (t.currentUser && (t.currentUser.username.toLowerCase() === oldUsername || t.currentUser.username.toLowerCase() === user.username.toLowerCase())) {
      t.currentUser.username = user.username;
      t.currentUser.fullName = user.fullName;
      t.currentUser.rollNo = user.rollNo;
      t.currentUser.studentClass = user.studentClass || '';
      broadcastToDashboards({
        type: 'tablet_updated',
        tablet: sanitizeTabletInfo(t)
      });
    }
  });

  // Also update activeSessions if student is active
  for (const [token, session] of activeSessions.entries()) {
    if (session.username && (session.username.toLowerCase() === oldUsername || session.username.toLowerCase() === user.username.toLowerCase())) {
      session.username = user.username;
      session.fullName = user.fullName;
      session.rollNo = user.rollNo;
      session.studentClass = user.studentClass || '';
    }
  }

  // If updated class is currently blocked, evict student immediately
  if (user.studentClass && isStudentBlockedByClass(user)) {
    evictClass(user.studentClass);
  }

  console.log(`[User Updated] Account ${user.rollNo} (${user.username}) updated successfully.`);
  res.json({ success: true, user });
});

app.delete('/api/users/:id', (req, res) => {
  const { id } = req.params;
  const userIndex = usersData.findIndex(u => u.id === id || u.username.toLowerCase() === String(id).toLowerCase());
  if (userIndex === -1) {
    return res.status(404).json({ success: false, error: 'Student account not found.' });
  }

  const user = usersData[userIndex];
  const targetUsername = (user.username || '').toLowerCase();

  // If currently active on any tablet, terminate session and notify tablet
  tablets.forEach(t => {
    if (t.currentUser && t.currentUser.username.toLowerCase() === targetUsername) {
      t.currentUser = null;
      if (t.ws && t.ws.readyState === WebSocket.OPEN) {
        try {
          t.ws.send(JSON.stringify({
            type: 'force_logout',
            reason: 'Account has been removed from laboratory registry by administrator.'
          }));
        } catch (e) {
          console.warn('[User Delete] Error notifying tablet:', e.message);
        }
      }
      broadcastToDashboards({
        type: 'tablet_updated',
        tablet: sanitizeTabletInfo(t)
      });
    }
  });

  // Remove active sessions
  for (const [token, session] of activeSessions.entries()) {
    if (session.username && session.username.toLowerCase() === targetUsername) {
      activeSessions.delete(token);
    }
  }

  // Remove from usersData
  usersData.splice(userIndex, 1);
  saveUsers();

  console.log(`[User Deleted] Account ${user.rollNo || ''} (${user.username}) removed successfully.`);
  res.json({
    success: true,
    message: `Account for ${user.fullName || user.username} (${user.rollNo || user.username}) has been permanently deleted.`
  });
});

app.post('/api/users/:id/ban', (req, res) => {
  const { id } = req.params;
  const { reason } = req.body || {};
  let user = usersData.find(u => u.id === id || u.username.toLowerCase() === String(id).toLowerCase());
  if (!user) {
    user = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      username: String(id).trim(),
      fullName: req.body?.fullName || String(id).trim(),
      rollNo: req.body?.rollNo || String(id).trim(),
      studentClass: req.body?.studentClass || '',
      isBanned: true,
      banReason: reason || 'Disciplinary violation and laboratory misuse.',
      authProvider: 'local',
      createdAt: Date.now()
    };
    usersData.push(user);
  } else {
    user.isBanned = true;
    user.banReason = reason || 'Disciplinary violation and laboratory misuse.';
  }
  saveUsers();

  const banReason = user.banReason;

  // 1. Kick out and lock out any connected tablet actively running this student session
  for (const [deviceId, tablet] of tablets.entries()) {
    if (tablet.currentUser && tablet.currentUser.username.toLowerCase() === user.username.toLowerCase()) {
      tablet.currentUser = null;
      if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
        tablet.ws.send(JSON.stringify({
          type: 'account_suspended',
          reason: banReason
        }));
      }
      broadcastToDashboards({
        type: 'tablet_updated',
        tablet: sanitizeTabletInfo(tablet)
      });
    }
  }

  // 2. Also clear activeSessions and notify tablet if still registered there
  for (const [token, sess] of activeSessions.entries()) {
    if (sess.username.toLowerCase() === user.username.toLowerCase()) {
      const tablet = tablets.get(sess.deviceId);
      if (tablet) {
        tablet.currentUser = null;
        if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          tablet.ws.send(JSON.stringify({
            type: 'account_suspended',
            reason: banReason
          }));
        }
        broadcastToDashboards({
          type: 'tablet_updated',
          tablet: sanitizeTabletInfo(tablet)
        });
      }
      activeSessions.delete(token);
    }
  }

  // 3. Broadcast real-time ban event to all dashboards
  broadcastToDashboards({
    type: 'user_banned',
    userId: user.id,
    username: user.username,
    reason: banReason
  });

  res.json({ success: true, user });
});

app.post('/api/users/:id/unban', (req, res) => {
  const { id } = req.params;
  const user = usersData.find(u => u.id === id || u.username.toLowerCase() === String(id).toLowerCase());
  if (!user) return res.status(404).json({ error: 'User not found' });

  user.isBanned = false;
  user.banReason = '';
  saveUsers();

  broadcastToDashboards({
    type: 'user_unbanned',
    userId: user.id,
    username: user.username
  });

  res.json({ success: true, user });
});

// 10-Second Audit Snapshot Engine
app.post('/api/audit/snapshot', async (req, res) => {
  try {
    const { username, deviceId, url, pageTitle, imageBase64, timestamp } = req.body || {};

    if (deviceId && url && typeof updateTabletActiveTab === 'function') {
      updateTabletActiveTab(deviceId, url, pageTitle, username);
    }

    // LEGALIZED LINK CHECK:
    // If the URL or domain is whitelisted by the administrator, completely skip AI inspection!
    if (isUrlLegalized(url)) {
      console.log(`[AI Snapshot Skipped] URL has been legalized by administrator: ${url}`);
      return res.json({
        success: true,
        skipped: true,
        legalized: true,
        flagged: false,
        category: 'LEGALIZED_SITE',
        engine: 'Administrative Whitelist',
        reason: 'Link has been legalized by administrator. AI snapshot inspection skipped.',
        fineAmount: '₹0'
      });
    }

    if (!imageBase64) {
      return res.status(400).json({ error: 'Snapshot image data is required.' });
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    const filename = `snap_${Date.now()}_${(username || 'anon').replace(/[^a-zA-Z0-9_-]/g, '')}.jpg`;
    const fullPath = path.join(SNAPSHOTS_DIR, filename);
    fs.writeFileSync(fullPath, buffer);

    const snapshotUrl = `/snapshots/${filename}`;
    const user = usersData.find(u => u.username === username);
    const aiAnalysis = await analyzeViolationWithVision(url, pageTitle, buffer);

    let defaultFine = '₹500';
    if (aiAnalysis.category === 'ADULT_CONTENT') {
      defaultFine = '₹1,000';
    } else if (aiAnalysis.category === 'GAMING' || aiAnalysis.category === 'PROXY_BYPASS') {
      defaultFine = '₹750';
    } else if (aiAnalysis.category === 'SOCIAL_MEDIA' || aiAnalysis.category === 'LEISURE_READING') {
      defaultFine = '₹500';
    }

    const incident = {
      id: `fine-${Date.now()}`,
      username: username || 'guest.student',
      fullName: user?.fullName || username || 'Guest Student',
      rollNo: user?.rollNo || 'CS-LAB',
      deviceId: deviceId || 'unknown',
      url: url || 'about:blank',
      pageTitle: pageTitle || 'Web Page',
      timestamp: timestamp || Date.now(),
      snapshotPath: snapshotUrl,
      aiAnalysis,
      reason: aiAnalysis.details,
      fineAmount: defaultFine,
      status: aiAnalysis.flagged ? 'PENDING_REVIEW' : 'NORMAL_LOG',
      paymentStatus: 'PENDING',
      verifiedBy: null,
      verifiedAt: null,
      publishedToBoard: false
    };

    const isEnforceableViolation = Boolean(aiAnalysis.flagged) && ['GAMING', 'PROXY_BYPASS', 'SOCIAL_MEDIA', 'ADULT_CONTENT', 'LEISURE_READING'].includes(aiAnalysis.category);

    // If enforceable violation (Gaming, Adult, Social, Leisure Reading, Proxy), automatically terminate the offending tab on the tablet and notify student
    if (isEnforceableViolation && deviceId) {
      const tablet = tablets.get(deviceId);
      const violationTitles = {
        GAMING: '🚨 GAME TERMINATED BY AI PROCTOR',
        ADULT_CONTENT: '🚨 INAPPROPRIATE ADULT CONTENT TERMINATED',
        SOCIAL_MEDIA: '🚨 SOCIAL MEDIA / STREAMING RESTRICTED',
        LEISURE_READING: '🚨 NON-ACADEMIC LEISURE READING CLOSED',
        PROXY_BYPASS: '🚨 PROXY BYPASS TERMINATED BY PROCTOR'
      };
      const closeActionMsg = {
        type: 'ai_violation_action',
        action: 'close_tab',
        category: aiAnalysis.category,
        url: url,
        title: violationTitles[aiAnalysis.category] || '🚨 LAB POLICY VIOLATION DETECTED',
        reason: aiAnalysis.details || `${aiAnalysis.category} detected during active reading session.`,
        fineAmount: defaultFine
      };

      if (tablet && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
        tablet.ws.send(JSON.stringify(closeActionMsg));
      }
    }

    if (aiAnalysis.flagged) {
      finesData.unshift(incident);
      saveFines();

      // Notify connected dashboards in real time
      broadcastToDashboards({
        type: 'new_disciplinary_incident',
        incident
      });
    }

    // Also append to full AI audit history log (including image path and full AI response)
    const historyItem = {
      id: `hist-${Date.now()}`,
      username: username || 'anon',
      fullName: user?.fullName || username || 'Guest Student',
      rollNo: user?.rollNo || 'CS-LAB',
      deviceId: deviceId || 'unknown',
      url: url || 'about:blank',
      pageTitle: pageTitle || 'Web Page',
      timestamp: timestamp || Date.now(),
      snapshotPath: snapshotUrl,
      flagged: Boolean(aiAnalysis.flagged),
      category: aiAnalysis.category || 'GENERAL_WEB',
      confidence: aiAnalysis.confidence || 0.95,
      details: aiAnalysis.details || 'Processed via visual inspection.',
      engine: aiAnalysis.engine || 'On-Premise Heuristic AI',
      aiAnalysis
    };

    historyData.unshift(historyItem);
    if (historyData.length > 500) historyData.pop();
    saveHistory();

    // Broadcast new AI audit item to all connected dashboards in real time
    broadcastToDashboards({
      type: 'new_ai_audit',
      audit: historyItem
    });

    res.json({
      success: true,
      incidentId: incident.id,
      flagged: aiAnalysis.flagged,
      category: aiAnalysis.category,
      engine: aiAnalysis.engine,
      action: isEnforceableViolation ? 'close_tab' : 'none',
      reason: aiAnalysis.details,
      fineAmount: defaultFine,
      aiAnalysis
    });
  } catch (err) {
    console.error('Failed saving snapshot:', err);
    res.status(500).json({ error: err.message });
  }
});

// Disciplinary Fines Management Endpoints
app.get('/api/fines', (req, res) => {
  const enriched = finesData.map(f => {
    const user = usersData.find(u => (u.username || '').toLowerCase() === (f.username || '').toLowerCase());
    return {
      ...f,
      isBanned: Boolean(user?.isBanned),
      userBanReason: user?.banReason || ''
    };
  });
  res.json({ success: true, fines: enriched });
});

// Issue a manual disciplinary fine from the tablet's current live frame (Admin Dashboard)
app.post('/api/fines/manual', (req, res) => {
  try {
    const {
      deviceId,
      username: reqUsername,
      fullName: reqFullName,
      rollNo: reqRollNo,
      studentClass: reqStudentClass,
      url: reqUrl,
      pageTitle: reqPageTitle,
      category: reqCategory,
      fineAmount: reqFineAmount,
      reason: reqReason,
      details: reqDetails,
      publishToBoard,
      closeTab,
      banUser,
      snapshotBase64
    } = req.body || {};

    const tablet = deviceId ? tablets.get(deviceId) : null;
    const activeStudent = tablet?.currentUser || null;
    const username = (reqUsername || activeStudent?.username || 'anon').trim();
    const user = username !== 'anon'
      ? usersData.find(u => (u.username || '').toLowerCase() === username.toLowerCase())
      : null;

    const fullName = (reqFullName || activeStudent?.fullName || user?.fullName || (username === 'anon' ? 'Guest Student' : username)).trim();
    const rollNo = (reqRollNo || activeStudent?.rollNo || user?.rollNo || 'Workstation').trim();
    const studentClass = (reqStudentClass || activeStudent?.studentClass || user?.studentClass || user?.class || '').trim();
    const url = (reqUrl || tablet?.activeUrl || 'about:blank').trim();
    const pageTitle = (reqPageTitle || tablet?.activeTitle || 'Web Page').trim();
    const category = (reqCategory || 'MANUAL_ADMIN').trim().toUpperCase();
    const chosenAmount = (reqFineAmount !== undefined && String(reqFineAmount).trim()) ? String(reqFineAmount).trim() : '₹500';
    const isPending = /pending/i.test(chosenAmount);
    const reasonText = (reqReason || reqDetails || `${category.replace(/_/g, ' ')} violation logged by administrator.`).trim();
    const detailsText = (reqDetails || reqReason || reasonText).trim();

    // Save snapshot from submitted base64 frame or latest server-side frame buffer
    const now = Date.now();
    const safeUser = (username || 'anon').replace(/[^a-zA-Z0-9_-]/g, '');
    let snapshotUrl = '';

    let imgBuffer = null;
    if (typeof snapshotBase64 === 'string' && snapshotBase64.trim()) {
      const cleanB64 = snapshotBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
      if (cleanB64) {
        imgBuffer = Buffer.from(cleanB64, 'base64');
      }
    } else if (tablet && tablet.lastFrameJpeg && tablet.lastFrameJpeg.length > 0) {
      imgBuffer = tablet.lastFrameJpeg;
    }

    if (imgBuffer && imgBuffer.length > 0) {
      const filename = `manual_${now}_${safeUser}.jpg`;
      const filepath = path.join(SNAPSHOTS_DIR, filename);
      fs.writeFileSync(filepath, imgBuffer);
      snapshotUrl = `/snapshots/${filename}`;
    }

    const aiAnalysis = {
      category,
      flagged: true,
      confidence: 1.0,
      details: detailsText,
      engine: 'Administrator Manual Inspection'
    };

    const incident = {
      id: `fine-${now}`,
      username,
      fullName,
      rollNo,
      studentClass,
      deviceId: deviceId || 'unknown',
      url,
      pageTitle,
      timestamp: now,
      snapshotPath: snapshotUrl,
      aiAnalysis,
      reason: reasonText,
      fineAmount: chosenAmount,
      status: isPending ? 'PENDING_REVIEW' : 'VERIFIED_FINE_ISSUED',
      paymentStatus: 'PENDING',
      verifiedBy: 'Administrator',
      verifiedAt: now,
      publishedToBoard: publishToBoard !== false,
      manualEntry: true
    };

    finesData.unshift(incident);
    saveFines();

    const historyItem = {
      id: `hist-${now}`,
      username,
      fullName,
      rollNo,
      deviceId: deviceId || 'unknown',
      url,
      pageTitle,
      timestamp: now,
      snapshotPath: snapshotUrl,
      flagged: true,
      category,
      confidence: 1.0,
      details: detailsText,
      engine: 'Administrator Manual Inspection',
      aiAnalysis
    };
    historyData.unshift(historyItem);
    if (historyData.length > 500) historyData.pop();
    saveHistory();

    broadcastToDashboards({
      type: 'new_disciplinary_incident',
      incident
    });
    broadcastToDashboards({
      type: 'new_ai_audit',
      audit: historyItem
    });

    // Optionally close active tab and show violation popup on the tablet
    if (closeTab && tablet && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
      try {
        tablet.ws.send(JSON.stringify({
          type: 'ai_violation_action',
          action: 'close_tab',
          category,
          url,
          title: '🚨 ADMINISTRATIVE DISCIPLINARY ACTION',
          reason: reasonText,
          fineAmount: chosenAmount
        }));
      } catch (e) {}
    }

    // Optionally suspend/ban the student account with the entered reason
    let bannedUserRecord = null;
    if (banUser && username && username !== 'anon' && username !== 'guest.student') {
      let targetUser = usersData.find(u => (u.username || '').toLowerCase() === username.toLowerCase());
      if (!targetUser) {
        targetUser = {
          id: `user-${now}-${Math.random().toString(36).slice(2, 6)}`,
          username,
          fullName,
          rollNo,
          studentClass,
          isBanned: true,
          banReason: reasonText,
          authProvider: 'local',
          createdAt: now
        };
        usersData.push(targetUser);
      } else {
        targetUser.isBanned = true;
        targetUser.banReason = reasonText;
      }
      saveUsers();
      incident.accountBanned = true;
      saveFines();
      bannedUserRecord = targetUser;

      for (const [dId, t] of tablets.entries()) {
        if (t.currentUser && (t.currentUser.username || '').toLowerCase() === username.toLowerCase()) {
          t.currentUser = null;
          if (t.ws && t.ws.readyState === WebSocket.OPEN) {
            try {
              t.ws.send(JSON.stringify({ type: 'account_suspended', reason: reasonText }));
            } catch (e) {}
          }
          broadcastToDashboards({ type: 'tablet_updated', tablet: sanitizeTabletInfo(t) });
        }
      }
      for (const [token, sess] of activeSessions.entries()) {
        if ((sess.username || '').toLowerCase() === username.toLowerCase()) {
          activeSessions.delete(token);
        }
      }
      broadcastToDashboards({
        type: 'user_banned',
        userId: targetUser.id,
        username: targetUser.username,
        reason: reasonText
      });
    }

    res.json({
      success: true,
      incident,
      bannedUser: bannedUserRecord
    });
  } catch (err) {
    console.error('Failed creating manual fine:', err);
    res.status(500).json({ error: err.message || 'Failed to issue manual fine' });
  }
});

// Ban student account directly from a disciplinary incident using the AI's reason
app.post('/api/fines/:id/ban-user', (req, res) => {
  const { id } = req.params;
  const incident = finesData.find(f => f.id === id) || historyData.find(h => h.id === id);
  if (!incident) return res.status(404).json({ error: 'Disciplinary incident not found' });

  const username = incident.username;
  if (!username || username === 'guest.student' || username === 'anon') {
    return res.status(400).json({ error: 'Cannot ban anonymous or guest user session without a student account.' });
  }

  // Exact AI reason from the incident
  const aiReason = (req.body?.reason || incident.aiAnalysis?.details || incident.reason || incident.aiAnalysis?.reason || `${incident.aiAnalysis?.category || 'Policy violation'} detected by AI proctor.`).trim();

  let user = usersData.find(u => u.username.toLowerCase() === username.toLowerCase());
  if (!user) {
    user = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      username: username,
      fullName: incident.fullName || username,
      rollNo: incident.rollNo || username,
      studentClass: incident.studentClass || '',
      isBanned: true,
      banReason: aiReason,
      authProvider: 'local',
      createdAt: Date.now()
    };
    usersData.push(user);
  } else {
    user.isBanned = true;
    user.banReason = aiReason;
  }
  saveUsers();

  incident.accountBanned = true;
  saveFines();

  // 1. Kick out and lock out any connected tablet actively running this student session
  for (const [deviceId, tablet] of tablets.entries()) {
    if (tablet.currentUser && (tablet.currentUser.username || '').toLowerCase() === user.username.toLowerCase()) {
      tablet.currentUser = null;
      if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
        tablet.ws.send(JSON.stringify({
          type: 'account_suspended',
          reason: aiReason
        }));
      }
      broadcastToDashboards({
        type: 'tablet_updated',
        tablet: sanitizeTabletInfo(tablet)
      });
    }
  }

  // 2. Clear activeSessions
  for (const [token, sess] of activeSessions.entries()) {
    if ((sess.username || '').toLowerCase() === user.username.toLowerCase()) {
      const tablet = tablets.get(sess.deviceId);
      if (tablet) {
        tablet.currentUser = null;
        if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          tablet.ws.send(JSON.stringify({
            type: 'account_suspended',
            reason: aiReason
          }));
        }
        broadcastToDashboards({
          type: 'tablet_updated',
          tablet: sanitizeTabletInfo(tablet)
        });
      }
      activeSessions.delete(token);
    }
  }

  // 3. Broadcast real-time ban event to all dashboards
  broadcastToDashboards({
    type: 'user_banned',
    userId: user.id,
    username: user.username,
    reason: aiReason,
    fineId: incident.id
  });

  console.log(`[Disciplinary Ban] Student ${user.username} (${user.fullName}) banned using AI reason: "${aiReason}"`);

  res.json({
    success: true,
    user,
    banReason: aiReason,
    incident
  });
});

app.post('/api/fines/:id/verify', (req, res) => {
  const { id } = req.params;
  const { fineAmount, reason, publishToBoard, verifiedBy } = req.body || {};
  const incident = finesData.find(f => f.id === id);
  if (!incident) return res.status(404).json({ error: 'Incident not found' });

  const chosenAmount = fineAmount !== undefined ? String(fineAmount).trim() : incident.fineAmount;
  const isPending = /pending/i.test(chosenAmount);

  incident.status = isPending ? 'VERIFIED_PENALTY_PENDING' : 'VERIFIED_FINE_ISSUED';
  incident.fineAmount = chosenAmount || 'Pending';
  if (reason) incident.reason = reason;
  incident.publishedToBoard = (publishToBoard !== false);
  incident.verifiedBy = verifiedBy || 'Lab Administrator';
  incident.verifiedAt = Date.now();

  saveFines();

  broadcastToDashboards({
    type: 'fine_verified',
    incident
  });

  res.json({ success: true, incident });
});

app.post('/api/fines/:id/status', (req, res) => {
  const { id } = req.params;
  const { paymentStatus, status } = req.body || {};
  const incident = finesData.find(f => f.id === id);
  if (!incident) return res.status(404).json({ error: 'Incident not found' });

  if (paymentStatus) incident.paymentStatus = paymentStatus;
  if (status) incident.status = status;
  saveFines();

  broadcastToDashboards({
    type: 'fine_updated',
    incident
  });

  res.json({ success: true, incident });
});

app.delete('/api/fines/:id', (req, res) => {
  const { id } = req.params;
  const idx = finesData.findIndex(f => f.id === id);
  if (idx === -1) return res.status(404).json({ error: 'Incident not found' });

  finesData.splice(idx, 1);
  saveFines();
  res.json({ success: true });
});

// AI System Status
app.get('/api/ai/status', (req, res) => {
  const key = appConfig.geminiApiKey || process.env.GEMINI_API_KEY;
  const hasGemini = Boolean(key);
  const model = appConfig.geminiModel || 'gemini-1.5-flash';
  res.json({
    success: true,
    engine: hasGemini ? `Google AI Studio (${model})` : 'On-Premise Heuristic AI',
    isMultimodalActive: hasGemini,
    mode: hasGemini ? 'GOOGLE_AI_STUDIO_FREE_TIER' : 'OFFLINE_LOCAL_ONLY',
    model,
    supportedCategories: ['GAMING', 'SOCIAL_MEDIA', 'ADULT_CONTENT', 'LEISURE_READING', 'PROXY_BYPASS'],
    samplePrompt: '10s visual audit screenshot inspection',
    freeTierQuota: '15 requests/min, 1,500 requests/day, 1M context (Free from aistudio.google.com)'
  });
});

// Google AI Studio Configuration Endpoints
app.get('/api/ai/config', (req, res) => {
  const key = appConfig.geminiApiKey || process.env.GEMINI_API_KEY || '';
  const maskedKey = key ? (key.slice(0, 6) + '...' + key.slice(-4)) : '';
  res.json({
    success: true,
    hasKey: Boolean(key),
    maskedKey,
    model: appConfig.geminiModel || 'gemini-1.5-flash',
    isFreeTier: true,
    freeTierLimits: '15 requests/min, 1,500 requests/day, 1M token context (No credit card needed)'
  });
});

app.post('/api/ai/config', async (req, res) => {
  const { apiKey, model } = req.body || {};
  if (apiKey !== undefined) {
    appConfig.geminiApiKey = String(apiKey).trim();
  }
  if (model) {
    appConfig.geminiModel = String(model).trim();
  }
  saveConfig();

  const keyToTest = appConfig.geminiApiKey || process.env.GEMINI_API_KEY;
  const activeModel = appConfig.geminiModel || 'gemini-1.5-flash';
  let testResult = null;

  if (keyToTest) {
    try {
      const testRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${activeModel}:generateContent?key=${keyToTest}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Respond with JSON: {"status": "ok"}' }] }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      });
      if (testRes.ok) {
        testResult = { success: true, message: `Successfully connected to Google AI Studio (${activeModel})!` };
      } else {
        const errJson = await testRes.json().catch(() => ({}));
        testResult = { success: false, error: errJson.error?.message || `HTTP ${testRes.status}` };
      }
    } catch (e) {
      testResult = { success: false, error: e.message };
    }
  }

  res.json({
    success: true,
    hasKey: Boolean(keyToTest),
    maskedKey: keyToTest ? (keyToTest.slice(0, 6) + '...' + keyToTest.slice(-4)) : '',
    model: activeModel,
    testResult
  });
});

// CSV Export: Disciplinary Fines Report
app.get('/api/fines/export/csv', (req, res) => {
  const headers = [
    'Incident ID', 'Timestamp', 'Date & Time', 'Student Roll No', 'Full Name',
    'Username', 'Device ID', 'Visited URL', 'Page Title',
    'Violation Category', 'AI Engine', 'AI Confidence', 'Reason / Infraction',
    'Penalty Amount', 'Disciplinary Status', 'Payment Status', 'Verified By', 'Verified At', 'Evidence Snapshot URL'
  ];

  const rows = finesData.map(f => [
    escapeCsv(f.id),
    escapeCsv(f.timestamp),
    escapeCsv(new Date(f.timestamp).toLocaleString('en-IN')),
    escapeCsv(f.rollNo || ''),
    escapeCsv(f.fullName || ''),
    escapeCsv(f.username || ''),
    escapeCsv(f.deviceId || ''),
    escapeCsv(f.url || ''),
    escapeCsv(f.pageTitle || ''),
    escapeCsv(f.aiAnalysis?.category || ''),
    escapeCsv(f.aiAnalysis?.engine || 'Heuristic'),
    escapeCsv(f.aiAnalysis?.confidence ? `${Math.round(f.aiAnalysis.confidence * 100)}%` : ''),
    escapeCsv(f.reason || ''),
    escapeCsv(f.fineAmount || ''),
    escapeCsv(f.status || ''),
    escapeCsv(f.paymentStatus || ''),
    escapeCsv(f.verifiedBy || ''),
    escapeCsv(f.verifiedAt ? new Date(f.verifiedAt).toLocaleString('en-IN') : ''),
    escapeCsv(f.snapshotPath ? `${req.protocol}://${req.get('host')}${f.snapshotPath}` : '')
  ].join(','));

  const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\r\n');
  const filename = `disciplinary_fines_${new Date().toISOString().slice(0, 10)}.csv`;

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(csvContent);
});

// CSV Export: Student Accounts Roster
app.get('/api/users/export/csv', (req, res) => {
  const headers = [
    'Roll No', 'Full Name', 'Username', 'Class',
    'Workstation Status', 'Ban Reason', 'Total Infractions', 'Registered Date'
  ];

  const rows = usersData.map(u => {
    const userFines = finesData.filter(f => f.username === u.username);
    return [
      escapeCsv(u.rollNo || ''),
      escapeCsv(u.fullName || ''),
      escapeCsv(u.username || ''),
      escapeCsv(u.studentClass || u.class || ''),
      escapeCsv(u.isBanned ? 'SUSPENDED' : 'ACTIVE'),
      escapeCsv(u.banReason || ''),
      escapeCsv(userFines.length),
      escapeCsv(u.createdAt ? new Date(u.createdAt).toLocaleDateString('en-IN') : '')
    ].join(',');
  });

  const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\r\n');
  const filename = `student_roster_${new Date().toISOString().slice(0, 10)}.csv`;

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(csvContent);
});

// Audit History Logs API & CSV Export
app.get('/api/history', (req, res) => {
  const enriched = historyData.map(h => {
    let snap = h.snapshotPath;
    if (!snap) {
      try {
        const cleanUser = (h.username || '').replace(/[^a-zA-Z0-9_-]/g, '');
        const files = fs.readdirSync(SNAPSHOTS_DIR).filter(f => f.includes(cleanUser));
        if (files.length > 0) {
          snap = `/snapshots/${files[0]}`;
        } else {
          snap = '/snapshots/seed_game_proof.jpg';
        }
      } catch (e) {
        snap = '/snapshots/seed_game_proof.jpg';
      }
    }
    return {
      ...h,
      snapshotPath: snap,
      fullName: h.fullName || h.username || 'Student',
      rollNo: h.rollNo || 'CS-LAB',
      details: h.details || (h.aiAnalysis?.details) || (h.flagged ? 'Violation flagged by visual inspection' : 'Standard educational browsing compliant with policies')
    };
  });
  res.json({ success: true, history: enriched });
});

app.get('/api/ai/audits', (req, res) => {
  const enriched = historyData.map(h => {
    let snap = h.snapshotPath;
    if (!snap) {
      try {
        const cleanUser = (h.username || '').replace(/[^a-zA-Z0-9_-]/g, '');
        const files = fs.readdirSync(SNAPSHOTS_DIR).filter(f => f.includes(cleanUser));
        if (files.length > 0) {
          snap = `/snapshots/${files[0]}`;
        } else {
          snap = '/snapshots/seed_game_proof.jpg';
        }
      } catch (e) {
        snap = '/snapshots/seed_game_proof.jpg';
      }
    }
    return {
      ...h,
      snapshotPath: snap,
      fullName: h.fullName || h.username || 'Student',
      rollNo: h.rollNo || 'CS-LAB',
      details: h.details || (h.aiAnalysis?.details) || (h.flagged ? 'Violation flagged by visual inspection' : 'Standard educational browsing compliant with policies')
    };
  });
  res.json({ success: true, audits: enriched });
});

app.get('/api/history/export/csv', (req, res) => {
  const headers = [
    'Log ID', 'Timestamp', 'Date & Time', 'Username', 'Full Name', 'Roll No',
    'Device ID', 'Visited URL', 'Page Title', 'AI Flagged', 'Category',
    'Confidence', 'AI Analysis & Reasoning', 'AI Engine', 'Image Snapshot URL'
  ];
  const rows = historyData.map(h => [
    escapeCsv(h.id),
    escapeCsv(h.timestamp),
    escapeCsv(new Date(h.timestamp).toLocaleString('en-IN')),
    escapeCsv(h.username || ''),
    escapeCsv(h.fullName || h.username || ''),
    escapeCsv(h.rollNo || ''),
    escapeCsv(h.deviceId || ''),
    escapeCsv(h.url || ''),
    escapeCsv(h.pageTitle || ''),
    escapeCsv(h.flagged ? 'FLAGGED' : 'CLEAN'),
    escapeCsv(h.category || 'GENERAL_WEB'),
    escapeCsv(h.confidence ? `${Math.round(h.confidence * 100)}%` : '95%'),
    escapeCsv(h.details || (h.aiAnalysis?.details) || ''),
    escapeCsv(h.engine || 'Google AI Studio'),
    escapeCsv(h.snapshotPath ? `${req.protocol}://${req.get('host')}${h.snapshotPath}` : '')
  ].join(','));

  const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\r\n');
  const filename = `ai_vision_audits_${new Date().toISOString().slice(0, 10)}.csv`;

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(csvContent);
});

// ============================================================
// Comprehensive Browsing History Endpoints
// ============================================================

// Ingestion endpoint for tablet clients (single visit or offline batch)
app.post(['/api/history/report', '/api/browsing-history/report'], (req, res) => {
  const body = req.body || {};
  let added = 0;
  if (Array.isArray(body.visits)) {
    body.visits.forEach(v => {
      if (addBrowsingHistoryEntry(v)) added++;
    });
    if (body.visits.length > 0 && typeof updateTabletActiveTab === 'function') {
      const latest = body.visits[body.visits.length - 1];
      if (latest && latest.deviceId) {
        updateTabletActiveTab(latest.deviceId, latest.url, latest.title, latest.username);
      }
    }
  } else if (body.url) {
    if (addBrowsingHistoryEntry(body)) added++;
    if (body.deviceId && typeof updateTabletActiveTab === 'function') {
      updateTabletActiveTab(body.deviceId, body.url, body.title, body.username);
    }
  }
  res.json({ success: true, count: added });
});

function filterBrowsingHistoryRecords(query = {}) {
  const { tabletId, username, studentClass, domain, search, date } = query;
  let filtered = browsingHistory;

  if (tabletId && tabletId !== 'all') {
    filtered = filtered.filter(h => h.deviceId === tabletId);
  }

  if (username && username !== 'all') {
    const uname = username.toLowerCase().trim();
    filtered = filtered.filter(h => (h.username || '').toLowerCase() === uname);
  }

  if (studentClass && studentClass !== 'all') {
    const norm = normalizeClass(studentClass);
    filtered = filtered.filter(h => normalizeClass(h.studentClass) === norm);
  }

  if (domain && domain !== 'all') {
    const d = domain.toLowerCase().trim();
    filtered = filtered.filter(h => (h.domain || '').toLowerCase().includes(d));
  }

  if (search) {
    const q = search.toLowerCase().trim();
    filtered = filtered.filter(h =>
      (h.url || '').toLowerCase().includes(q) ||
      (h.title || '').toLowerCase().includes(q) ||
      (h.domain || '').toLowerCase().includes(q) ||
      (h.username || '').toLowerCase().includes(q) ||
      (h.fullName || '').toLowerCase().includes(q) ||
      (h.rollNo || '').toLowerCase().includes(q) ||
      (h.deviceName || '').toLowerCase().includes(q) ||
      (h.deviceId || '').toLowerCase().includes(q)
    );
  }

  if (date && date !== 'all') {
    const now = new Date();
    if (date === 'today') {
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      filtered = filtered.filter(h => h.timestamp >= startOfDay);
    } else if (date === 'yesterday') {
      const startOfYesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
      const endOfYesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      filtered = filtered.filter(h => h.timestamp >= startOfYesterday && h.timestamp < endOfYesterday);
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const parts = date.split('-').map(Number);
      const start = new Date(parts[0], parts[1] - 1, parts[2]).getTime();
      const end = start + 86400000;
      filtered = filtered.filter(h => h.timestamp >= start && h.timestamp < end);
    }
  }

  return filtered;
}

function formatLocalDayKey(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDayLabel(dayKey) {
  const now = new Date();
  const todayKey = formatLocalDayKey(now.getTime());
  const yesterdayKey = formatLocalDayKey(now.getTime() - 86400000);
  const [y, m, d] = dayKey.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
  const nice = dateObj.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  if (dayKey === todayKey) return `Today • ${nice}`;
  if (dayKey === yesterdayKey) return `Yesterday • ${nice}`;
  return nice;
}

function buildDomainsByDayReport(records) {
  const dayMap = new Map(); // dayKey -> { date, totalVisits, domains: Map<domain, {...}> }
  const overallMap = new Map(); // domain -> { domain, totalCount, days: Set, users: Set, tablets: Set, lastVisited }

  for (const h of records) {
    const dom = (h.domain || extractDomain(h.url) || '').toLowerCase().trim();
    if (!dom) continue;
    const ts = Number(h.timestamp) || Date.now();
    const dayKey = formatLocalDayKey(ts);

    if (!dayMap.has(dayKey)) {
      dayMap.set(dayKey, {
        date: dayKey,
        dateLabel: formatDayLabel(dayKey),
        totalVisits: 0,
        domainMap: new Map()
      });
    }
    const dayBucket = dayMap.get(dayKey);
    dayBucket.totalVisits++;

    if (!dayBucket.domainMap.has(dom)) {
      dayBucket.domainMap.set(dom, {
        domain: dom,
        count: 0,
        users: new Set(),
        tablets: new Set(),
        lastVisited: ts
      });
    }
    const dEntry = dayBucket.domainMap.get(dom);
    dEntry.count++;
    if (h.username && h.username !== 'Guest') dEntry.users.add(String(h.username).toLowerCase());
    if (h.deviceId) dEntry.tablets.add(h.deviceId);
    if (ts > dEntry.lastVisited) dEntry.lastVisited = ts;

    if (!overallMap.has(dom)) {
      overallMap.set(dom, {
        domain: dom,
        totalCount: 0,
        days: new Set(),
        users: new Set(),
        tablets: new Set(),
        lastVisited: ts
      });
    }
    const oEntry = overallMap.get(dom);
    oEntry.totalCount++;
    oEntry.days.add(dayKey);
    if (h.username && h.username !== 'Guest') oEntry.users.add(String(h.username).toLowerCase());
    if (h.deviceId) oEntry.tablets.add(h.deviceId);
    if (ts > oEntry.lastVisited) oEntry.lastVisited = ts;
  }

  const days = Array.from(dayMap.values())
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(b => {
      const domains = Array.from(b.domainMap.values())
        .map(d => ({
          domain: d.domain,
          count: d.count,
          uniqueUsers: d.users.size,
          uniqueTablets: d.tablets.size,
          lastVisited: d.lastVisited
        }))
        .sort((a, b2) => b2.count - a.count);
      return {
        date: b.date,
        dateLabel: b.dateLabel,
        totalVisits: b.totalVisits,
        uniqueDomains: domains.length,
        domains
      };
    });

  const overallDomains = Array.from(overallMap.values())
    .map(o => ({
      domain: o.domain,
      totalCount: o.totalCount,
      activeDays: o.days.size,
      uniqueUsers: o.users.size,
      uniqueTablets: o.tablets.size,
      lastVisited: o.lastVisited
    }))
    .sort((a, b) => b.totalCount - a.totalCount);

  return { days, overallDomains };
}

// Query and filter browsing history (tablet-based, user-based, or all activity)
app.get('/api/browsing-history', (req, res) => {
  const { limit = 500, offset = 0 } = req.query;
  const filtered = filterBrowsingHistoryRecords(req.query);

  const totalVisits = filtered.length;
  const uniqueDomains = new Set(filtered.map(h => h.domain).filter(Boolean)).size;
  const uniqueTablets = new Set(filtered.map(h => h.deviceId).filter(Boolean)).size;
  const uniqueUsers = new Set(filtered.map(h => h.username).filter(u => u && u !== 'Guest')).size;

  // Domain frequency
  const domainCounts = {};
  filtered.forEach(h => {
    if (h.domain) domainCounts[h.domain] = (domainCounts[h.domain] || 0) + 1;
  });
  const topDomains = Object.entries(domainCounts)
    .map(([d, count]) => ({ domain: d, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  // Tablet frequency
  const tabletCounts = {};
  filtered.forEach(h => {
    const key = h.deviceId;
    if (!tabletCounts[key]) {
      tabletCounts[key] = { deviceId: h.deviceId, deviceName: h.deviceName || h.deviceId, count: 0 };
    }
    tabletCounts[key].count++;
  });
  const topTablets = Object.values(tabletCounts).sort((a, b) => b.count - a.count);

  // User frequency
  const userCounts = {};
  filtered.forEach(h => {
    const key = (h.username || 'Guest').toLowerCase();
    if (!userCounts[key]) {
      userCounts[key] = { 
        username: h.username, 
        fullName: h.fullName || h.username, 
        rollNo: h.rollNo || '-', 
        studentClass: h.studentClass || '-',
        count: 0 
      };
    }
    userCounts[key].count++;
  });
  const topUsers = Object.values(userCounts).sort((a, b) => b.count - a.count);

  const paginated = filtered.slice(Number(offset), Number(offset) + Number(limit));

  res.json({
    success: true,
    total: totalVisits,
    history: paginated,
    stats: {
      totalVisits,
      uniqueDomains,
      uniqueTablets,
      uniqueUsers,
      topDomains,
      topTablets,
      topUsers
    }
  });
});

// Domains visited & visit counts grouped by day
app.get('/api/browsing-history/domains-by-day', (req, res) => {
  const filtered = filterBrowsingHistoryRecords(req.query);
  const { days, overallDomains } = buildDomainsByDayReport(filtered);
  const uniqueTablets = new Set(filtered.map(h => h.deviceId).filter(Boolean)).size;
  const uniqueUsers = new Set(filtered.map(h => h.username).filter(u => u && u !== 'Guest')).size;

  res.json({
    success: true,
    totalVisits: filtered.length,
    uniqueDomains: overallDomains.length,
    uniqueTablets,
    uniqueUsers,
    days,
    overallDomains
  });
});

// CSV Export for Domains by Day
app.get('/api/browsing-history/domains-by-day/export/csv', (req, res) => {
  const filtered = filterBrowsingHistoryRecords(req.query);
  const { days } = buildDomainsByDayReport(filtered);
  const headers = ['Date', 'Domain', 'Visits', 'Unique Students', 'Unique Tablets', 'Last Visited'];
  const csvRows = [headers.join(',')];

  days.forEach(day => {
    day.domains.forEach(d => {
      const row = [
        day.date,
        d.domain,
        d.count,
        d.uniqueUsers,
        d.uniqueTablets,
        new Date(d.lastVisited).toISOString()
      ].map(val => `"${String(val).replace(/"/g, '""')}"`);
      csvRows.push(row.join(','));
    });
  });

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="safebrowser-domains-by-day-${Date.now()}.csv"`);
  res.send(csvRows.join('\n'));
});

// CSV Export for Browsing History
app.get('/api/browsing-history/export/csv', (req, res) => {
  const { tabletId, username, studentClass, domain, search, date } = req.query;

  let filtered = browsingHistory;

  if (tabletId && tabletId !== 'all') {
    filtered = filtered.filter(h => h.deviceId === tabletId);
  }
  if (username && username !== 'all') {
    const uname = username.toLowerCase().trim();
    filtered = filtered.filter(h => (h.username || '').toLowerCase() === uname);
  }
  if (studentClass && studentClass !== 'all') {
    const norm = normalizeClass(studentClass);
    filtered = filtered.filter(h => normalizeClass(h.studentClass) === norm);
  }
  if (domain && domain !== 'all') {
    const d = domain.toLowerCase().trim();
    filtered = filtered.filter(h => (h.domain || '').toLowerCase().includes(d));
  }
  if (search) {
    const q = search.toLowerCase().trim();
    filtered = filtered.filter(h => 
      (h.url || '').toLowerCase().includes(q) ||
      (h.title || '').toLowerCase().includes(q) ||
      (h.domain || '').toLowerCase().includes(q) ||
      (h.username || '').toLowerCase().includes(q) ||
      (h.fullName || '').toLowerCase().includes(q) ||
      (h.rollNo || '').toLowerCase().includes(q) ||
      (h.deviceName || '').toLowerCase().includes(q)
    );
  }
  if (date && date !== 'all') {
    const now = new Date();
    if (date === 'today') {
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      filtered = filtered.filter(h => h.timestamp >= startOfDay);
    } else if (date === 'yesterday') {
      const startOfYesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
      const endOfYesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      filtered = filtered.filter(h => h.timestamp >= startOfYesterday && h.timestamp < endOfYesterday);
    }
  }

  const headers = [
    'Log ID', 'Timestamp', 'Date & Time', 'Tablet Name', 'Tablet ID',
    'Student Name', 'Roll No', 'Class', 'Username', 'Website Title', 'Domain', 'Visited URL'
  ];

  const rows = filtered.map(h => [
    escapeCsv(h.id),
    escapeCsv(h.timestamp),
    escapeCsv(new Date(h.timestamp).toLocaleString('en-IN')),
    escapeCsv(h.deviceName || h.deviceId || ''),
    escapeCsv(h.deviceId || ''),
    escapeCsv(h.fullName || h.username || 'Guest'),
    escapeCsv(h.rollNo || '-'),
    escapeCsv(h.studentClass || '-'),
    escapeCsv(h.username || 'Guest'),
    escapeCsv(h.title || ''),
    escapeCsv(h.domain || ''),
    escapeCsv(h.url || '')
  ].join(','));

  const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\r\n');
  const filename = `browsing_history_${new Date().toISOString().slice(0, 10)}.csv`;

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(csvContent);
});

function getLatestAppVersionInfo() {
  let versionCode = 15;
  let versionName = '2.4';
  try {
    const gradlePath = path.join(__dirname, '..', 'app', 'build.gradle');
    if (fs.existsSync(gradlePath)) {
      const gradleContent = fs.readFileSync(gradlePath, 'utf8');
      const codeMatch = gradleContent.match(/versionCode\s+(\d+)/);
      const nameMatch = gradleContent.match(/versionName\s+"([^"]+)"/);
      if (codeMatch) versionCode = parseInt(codeMatch[1], 10);
      if (nameMatch) versionName = nameMatch[1];
    }
  } catch (e) {}

  const apkPath = path.join(__dirname, 'public', 'download', 'SafeBrowser.apk');
  let fileSize = 0;
  let updatedAt = 0;
  if (fs.existsSync(apkPath)) {
    const stat = fs.statSync(apkPath);
    fileSize = stat.size;
    updatedAt = stat.mtimeMs;
  }

  return {
    versionCode,
    versionName,
    fileSize,
    updatedAt,
    downloadPath: '/download/SafeBrowser.apk'
  };
}

// App Update Version Check Endpoint for Physical Tablets
app.get('/api/app/version', (req, res) => {
  res.json({
    success: true,
    ...getLatestAppVersionInfo()
  });
});

// Push in-app update prompt to all online tablets (or a specific tablet)
app.post('/api/fleet/push-update', (req, res) => {
  const { deviceId } = req.body || {};
  let count = 0;
  for (const [id, tablet] of tablets.entries()) {
    if (deviceId && id !== deviceId) continue;
    if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
      try {
        tablet.ws.send(JSON.stringify({ type: 'check_app_update' }));
        count++;
      } catch (e) {}
    }
  }
  res.json({ success: true, count, ...getLatestAppVersionInfo() });
});

// Sync latest built APK from GitHub Actions (navassssss/SafeBrowser-Gecko)
app.post('/api/app/sync-github', (req, res) => {
  const { execFile } = require('child_process');
  const tmpDir = path.join(__dirname, 'public', 'download', '_gh_sync');
  try {
    if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.mkdirSync(tmpDir, { recursive: true });
  } catch (e) {}

  execFile('gh', ['run', 'list', '--repo', 'navassssss/SafeBrowser-Gecko', '--workflow', 'build.yml', '--status', 'success', '--limit', '1', '--json', 'databaseId', '--jq', '.[0].databaseId'], { timeout: 15000 }, (err, stdout, stderr) => {
    if (err || !stdout.trim()) {
      return res.status(500).json({ error: (stderr || err?.message || 'No completed GitHub Actions build found').trim() });
    }
    const runId = stdout.trim();
    execFile('gh', ['run', 'download', runId, '--repo', 'navassssss/SafeBrowser-Gecko', '--name', 'debug-apk', '--dir', tmpDir], { timeout: 600000 }, (dlErr, _dlOut, dlStderr) => {
      if (dlErr) {
        return res.status(500).json({ error: (dlStderr || dlErr.message || 'Failed downloading GitHub APK artifact').trim() });
      }
      const downloadedApk = path.join(tmpDir, 'app-debug.apk');
      const targetApk = path.join(__dirname, 'public', 'download', 'SafeBrowser.apk');
      if (!fs.existsSync(downloadedApk)) {
        return res.status(500).json({ error: 'Downloaded artifact did not contain app-debug.apk' });
      }
      fs.copyFileSync(downloadedApk, targetApk);
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
      res.json({ success: true, runId, ...getLatestAppVersionInfo() });
    });
  });
});

// APK Direct Download Endpoint for Physical Tablets
app.get(['/download/SafeBrowser.apk', '/download/apk', '/api/download/apk'], (req, res) => {
  const apkPath = path.join(__dirname, 'public', 'download', 'SafeBrowser.apk');
  if (fs.existsSync(apkPath)) {
    const info = getLatestAppVersionInfo();
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="SafeBrowser-v${info.versionName}.apk"`);
    res.setHeader('Content-Length', info.fileSize);
    fs.createReadStream(apkPath).pipe(res);
  } else {
    res.status(404).send('APK file not found. Please build the application.');
  }
});

// CSV Template Download
app.get('/api/users/template/csv', (req, res) => {
  const templateCsv = '\uFEFFRollNo,FullName,Username,Class\r\n' +
    'CS24-101,Alex Morgan,alex.morgan,10\r\n' +
    'CS24-102,Diya Patel,diya.patel,5\r\n' +
    'CS24-103,Liam Smith,liam.smith,5\r\n' +
    'CS24-104,Sophia Chen,sophia.chen,4\r\n' +
    'CS24-445,Arunachalam S,445,10\r\n' +
    'CS24-446,Sneha Reddy,sneha.r,4\r\n' +
    'CS24-447,Vikram Malhotra,vikram.m,12';

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="student_import_template.csv"');
  res.status(200).send(templateCsv);
});

// CSV Bulk Student Import (RollNo, FullName, Username, Class - Domain Authentication)
app.post('/api/users/import/csv', (req, res) => {
  const { csvText, students } = req.body || {};
  let listToImport = [];

  if (Array.isArray(students)) {
    listToImport = students;
  } else if (typeof csvText === 'string') {
    const lines = csvText.trim().split(/\r?\n/).filter(l => l.trim().length > 0);
    if (lines.length === 0) {
      return res.status(400).json({ error: 'CSV data is empty.' });
    }

    let startIndex = 0;
    const headerLine = lines[0].toLowerCase();
    if (headerLine.includes('roll') || headerLine.includes('user') || headerLine.includes('name')) {
      startIndex = 1;
    }

    for (let i = startIndex; i < lines.length; i++) {
      const parts = parseCsvRow(lines[i]);
      if (parts.length >= 2) {
        let rollNo, fullName, username, studentClass = '';
        if (parts.length >= 4) {
          rollNo = parts[0];
          fullName = parts[1];
          username = parts[2];
          studentClass = parts[3];
        } else if (parts.length >= 3) {
          rollNo = parts[0];
          fullName = parts[1];
          username = parts[2];
        } else {
          fullName = parts[0];
          username = parts[1];
          rollNo = username.toUpperCase();
        }
        listToImport.push({ rollNo, fullName, username, studentClass });
      }
    }
  }

  if (listToImport.length === 0) {
    return res.status(400).json({ error: 'No valid student records found.' });
  }

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const createdUsers = [];

  for (const item of listToImport) {
    const rawUser = String(item.username || '').trim().toLowerCase();
    if (!rawUser) {
      skippedCount++;
      continue;
    }

    const existing = usersData.find(u => u.username.toLowerCase() === rawUser);
    if (existing) {
      if (item.fullName) existing.fullName = String(item.fullName).trim();
      if (item.rollNo) existing.rollNo = String(item.rollNo).trim();
      if (item.studentClass !== undefined && String(item.studentClass).trim().length > 0) {
        existing.studentClass = String(item.studentClass).trim();
      }
      existing.authProvider = existing.authProvider || 'active_directory';
      if (!existing.domain) existing.domain = adConfig.domain || 'digihub';
      updatedCount++;
      continue;
    }

    const newUser = {
      id: `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      username: rawUser,
      password: '[AUTHENTICATED_VIA_ACTIVE_DIRECTORY]',
      fullName: String(item.fullName || rawUser).trim(),
      rollNo: item.rollNo ? String(item.rollNo).trim() : rawUser.toUpperCase(),
      studentClass: String(item.studentClass || '').trim(),
      authProvider: 'active_directory',
      domain: adConfig.domain || 'digihub',
      isBanned: false,
      createdAt: Date.now()
    };

    usersData.push(newUser);
    createdUsers.push(newUser);
    createdCount++;
  }

  saveUsers();

  res.json({
    success: true,
    totalReceived: listToImport.length,
    createdCount,
    updatedCount,
    skippedCount,
    created: createdUsers
  });
});

app.get('/api/system', (req, res) => {
  let totalBytes = 0;
  let activeTablets = 0;
  for (const t of tablets.values()) {
    if (t.status === 'online') activeTablets++;
    totalBytes += t.byteCount || 0;
  }

  res.json({
    uptime: Math.floor(process.uptime()),
    serverIps: getLocalIps(),
    port: PORT,
    tabletCount: tablets.size,
    onlineCount: activeTablets,
    dashboardCount: dashboards.size,
    totalBytesTransferred: totalBytes
  });
});

function sanitizeTabletInfo(t) {
  return {
    id: t.id,
    name: t.name,
    model: t.model,
    os: t.os,
    ip: t.ip,
    status: t.status,
    battery: t.battery,
    charging: t.charging,
    activeUrl: t.activeUrl,
    activeTitle: t.activeTitle,
    targetWidth: t.targetWidth,
    fps: t.fps || 0,
    targetFps: t.targetFps || 10,
    quality: t.quality || 70,
    isLocked: !!t.isLocked,
    isTabLocked: !!t.isTabLocked,
    isAllTabsLocked: !!t.isAllTabsLocked,
    lockedTabsCount: t.lockedTabsCount || 0,
    currentUser: t.currentUser || null,
    lastSeen: t.lastSeen,
    lastFrameTime: t.lastFrameTime,
    lastFrameSize: t.lastFrameSize || 0
  };
}

function broadcastToDashboards(messageObj) {
  const payload = JSON.stringify(messageObj);
  for (const ws of dashboards) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

/**
 * Derives a human-readable website title from a domain or URL.
 */
function extractDomainTitle(urlStr) {
  if (!urlStr) return '';
  try {
    const raw = String(urlStr).trim();
    if (raw.startsWith('safebrowser:') || raw.startsWith('about:')) return 'New Tab';
    if (raw.includes(':38840/notice-board') || raw.endsWith('/notice-board')) return 'Digital Reading Hub • Misuses';
    const host = extractDomain(raw);
    if (!host) return '';
    const known = {
      'chatgpt.com': 'ChatGPT',
      'openai.com': 'OpenAI',
      'google.com': 'Google',
      'wikipedia.org': 'Wikipedia',
      'youtube.com': 'YouTube',
      'github.com': 'GitHub',
      'archive.org': 'Internet Archive',
      'britannica.com': 'Encyclopaedia Britannica'
    };
    for (const [kDomain, kName] of Object.entries(known)) {
      if (host === kDomain || host.endsWith('.' + kDomain)) {
        return kName;
      }
    }
    const parts = host.split('.');
    const domainName = parts.length > 2 && ['en', 'm', 'mobile', 'api', 'app', 'www', 'web'].includes(parts[0]) ? parts[1] : parts[0];
    return domainName.charAt(0).toUpperCase() + domainName.slice(1);
  } catch (e) {
    return '';
  }
}

/**
 * Real-time Active Tab Synchronizer:
 * Updates the tablet's live active URL and Page Title, normalizes special internal URIs,
 * and broadcasts real-time active tab changes immediately to all connected dashboards.
 */
function updateTabletActiveTab(deviceId, url, title, username) {
  if (!deviceId || typeof tablets === 'undefined') return;
  const tablet = tablets.get(deviceId);
  if (!tablet) return;

  const rawUrl = (url || '').trim();
  const rawTitle = (title || '').trim();

  let cleanUrl = rawUrl;
  let cleanTitle = rawTitle;

  // Normalize special internal URLs (prevent ugly base64 strings)
  if (cleanUrl.startsWith('data:') || cleanUrl.includes('safebrowser://ntp') || cleanUrl.includes('launcher.html') || cleanUrl === 'safebrowser://newtab') {
    cleanUrl = 'safebrowser://newtab';
    if (!cleanTitle || cleanTitle.startsWith('data:') || cleanTitle === cleanUrl) cleanTitle = 'New Tab';
  } else if (cleanUrl.includes(':38840/notice-board') || cleanUrl.endsWith('/notice-board')) {
    cleanUrl = 'http://192.168.1.200:38840/notice-board';
    if (!cleanTitle || cleanTitle === 'New Tab' || cleanTitle === cleanUrl) cleanTitle = 'Digital Reading Hub • Misuses';
  }

  // Derive title if missing, placeholder, or identical to URL
  if (!cleanTitle || cleanTitle === 'about:blank' || cleanTitle === cleanUrl || cleanTitle === 'Loading...') {
    const inferred = extractDomainTitle(cleanUrl);
    if (inferred) cleanTitle = inferred;
  }

  const prevUrl = tablet.activeUrl || '';
  const prevTitle = tablet.activeTitle || '';

  if (cleanUrl && cleanUrl !== 'about:blank') {
    tablet.activeUrl = cleanUrl;
  } else if (!tablet.activeUrl) {
    tablet.activeUrl = cleanUrl || 'about:blank';
  }

  if (cleanTitle && cleanTitle !== 'Loading...' && cleanTitle !== 'about:blank') {
    tablet.activeTitle = cleanTitle;
  } else if (!tablet.activeTitle) {
    tablet.activeTitle = cleanTitle || extractDomainTitle(tablet.activeUrl) || tablet.activeUrl;
  }

  tablet.lastSeen = Date.now();

  const isChanged = (prevUrl !== tablet.activeUrl || prevTitle !== tablet.activeTitle);

  // Broadcast real-time active tab notification to all connected dashboard viewers
  broadcastToDashboards({
    type: 'active_tab_changed',
    deviceId: tablet.id,
    activeUrl: tablet.activeUrl,
    activeTitle: tablet.activeTitle,
    currentUser: tablet.currentUser
  });

  // Also broadcast tablet_heartbeat for backwards compatibility with all dashboard handlers
  broadcastToDashboards({
    type: 'tablet_heartbeat',
    deviceId: tablet.id,
    battery: tablet.battery,
    charging: tablet.charging,
    activeUrl: tablet.activeUrl,
    activeTitle: tablet.activeTitle,
    isLocked: tablet.isLocked,
    isTabLocked: tablet.isTabLocked,
    isAllTabsLocked: tablet.isAllTabsLocked,
    lockedTabsCount: tablet.lockedTabsCount,
    currentUser: tablet.currentUser,
    lastSeen: tablet.lastSeen
  });

  if (isChanged) {
    console.log(`[Active Tab Live] ${tablet.name} (${tablet.id}): "${tablet.activeTitle}" -> ${tablet.activeUrl}`);
  }
}

function findActiveTabletForUser(username, excludeDeviceId) {
  if (!username || username === 'Guest') return null;
  const targetUser = String(username).toLowerCase().trim();
  for (const [otherId, otherTablet] of tablets.entries()) {
    if (otherId !== excludeDeviceId &&
        otherTablet.status === 'online' &&
        otherTablet.currentUser &&
        (otherTablet.currentUser.username || '').toLowerCase().trim() === targetUser) {
      return otherTablet;
    }
  }
  return null;
}

function clearOfflineSessionsForUser(username, excludeDeviceId) {
  if (!username || username === 'Guest') return;
  const targetUser = String(username).toLowerCase().trim();
  for (const [otherId, otherTablet] of tablets.entries()) {
    if (otherId !== excludeDeviceId &&
        otherTablet.status !== 'online' &&
        otherTablet.currentUser &&
        (otherTablet.currentUser.username || '').toLowerCase().trim() === targetUser) {
      otherTablet.currentUser = null;
      broadcastToDashboards({
        type: 'tablet_updated',
        tablet: sanitizeTabletInfo(otherTablet)
      });
    }
  }
  for (const [sToken, sInfo] of activeSessions.entries()) {
    if ((sInfo.username || '').toLowerCase().trim() === targetUser && sInfo.deviceId !== excludeDeviceId) {
      activeSessions.delete(sToken);
    }
  }
}

/**
 * Strict Single Tablet Per User Policy:
 * Ensures a student can never be active on more than one workstation tablet at a time.
 * If another tablet is found with the same student account, it is immediately evicted,
 * force-logged out via WebSocket, and the dashboard is notified.
 *
 * @param {string} username - Student username/roll
 * @param {string} currentDeviceId - The tablet claiming or maintaining the session
 * @param {string} reason - Eviction reason sent to the client
 * @returns {number} Number of duplicate sessions evicted
 */
function enforceSingleTabletPerUser(username, currentDeviceId, reason = 'Logged out: Your account was signed into another workstation tablet. Only one active tablet is permitted per student.') {
  if (!username || username === 'Guest') return 0;
  const targetUser = String(username).toLowerCase().trim();
  let evictedCount = 0;

  for (const [otherId, otherTablet] of tablets.entries()) {
    if (otherId !== currentDeviceId && otherTablet.currentUser &&
        (otherTablet.currentUser.username || '').toLowerCase().trim() === targetUser) {
      console.log(`[Single Tablet Policy] Evicted duplicate session for ${username} from ${otherTablet.name || otherId} (${otherId})`);
      otherTablet.currentUser = null;
      evictedCount++;

      if (otherTablet.ws && otherTablet.ws.readyState === WebSocket.OPEN) {
        try {
          otherTablet.ws.send(JSON.stringify({
            type: 'force_logout',
            reason
          }));
        } catch (e) {
          console.warn('[Single Tablet ForceLogout Err]', e.message);
        }
      }

      broadcastToDashboards({
        type: 'tablet_updated',
        tablet: sanitizeTabletInfo(otherTablet)
      });
    }
  }

  // Clear any existing active session tokens for this user on other devices
  for (const [sToken, sInfo] of activeSessions.entries()) {
    if ((sInfo.username || '').toLowerCase().trim() === targetUser && sInfo.deviceId !== currentDeviceId) {
      activeSessions.delete(sToken);
    }
  }

  return evictedCount;
}

// Create HTTP and WebSocket Server
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  const remoteIp = req.socket.remoteAddress?.replace(/^.*:/, '') || 'unknown';
  let clientRole = 'unknown'; // 'tablet' or 'dashboard'
  let clientDeviceId = null;

  // State for dashboard client
  ws.focusedDeviceId = null;
  ws.wantsGrid = true;

  ws.on('message', (message, isBinary) => {
    if (isBinary) {
      // Binary Screen Frame from Tablet
      handleBinaryFrame(ws, clientDeviceId, message);
    } else {
      // JSON Control Message
      handleTextMessage(ws, remoteIp, message.toString());
    }
  });

  ws.on('close', (code, reason) => {
    if (clientRole === 'tablet' && clientDeviceId) {
      const tablet = tablets.get(clientDeviceId);
      if (tablet && tablet.ws === ws) {
        tablet.status = 'offline';
        tablet.ws = null;
        tablet.fps = 0;
        console.log(`[Tablet Offline] ${tablet.name} (${clientDeviceId})`);
        broadcastToDashboards({
          type: 'tablet_offline',
          deviceId: clientDeviceId,
          lastSeen: Date.now()
        });
      }
    } else if (clientRole === 'dashboard') {
      dashboards.delete(ws);
      console.log(`[Dashboard Disconnected] Active viewers: ${dashboards.size}`);
      if (dashboards.size === 0) {
        console.log('[Power Saver] All dashboards disconnected; pausing all tablet streaming (0 FPS standby)');
        for (const t of tablets.values()) {
          if (t.ws && t.ws.readyState === WebSocket.OPEN) {
            t.ws.send(JSON.stringify({ type: 'power_mode', mode: 'standby', fps: 0 }));
          }
        }
      }
    }
  });

  ws.on('error', (err) => {
    console.error(`[WebSocket Error ${clientRole}]`, err.message);
  });

  function handleTextMessage(socket, ip, text) {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch (e) {
      console.warn('Invalid JSON message received:', text);
      return;
    }

    switch (msg.type) {
      case 'register': {
        // Tablet registration
        clientRole = 'tablet';
        clientDeviceId = msg.deviceId || `tablet-${Math.random().toString(16).slice(2, 8)}`;
        socket.deviceId = clientDeviceId;

        const customMeta = persistentMeta[clientDeviceId] || {};
        const friendlyName = customMeta.name || msg.name || `Tablet ${clientDeviceId.slice(-4).toUpperCase()}`;

        let tablet = tablets.get(clientDeviceId);
        if (!tablet) {
          tablet = {
            id: clientDeviceId,
            name: friendlyName,
            model: msg.model || 'Android Tablet',
            os: msg.os || 'Android',
            ip: msg.ip || ip,
            status: 'online',
            battery: msg.battery ?? -1,
            charging: msg.charging ?? false,
            activeUrl: msg.activeUrl || '',
            activeTitle: msg.activeTitle || '',
            targetWidth: msg.targetWidth || 960,
            targetFps: msg.fps || 10,
            quality: msg.quality || 70,
            isLocked: !!msg.isLocked,
            isTabLocked: !!msg.isTabLocked,
            isAllTabsLocked: !!msg.isAllTabsLocked,
            lockedTabsCount: msg.lockedTabsCount || 0,
            currentUser: msg.currentUser || null,
            fps: 0,
            lastSeen: Date.now(),
            lastFrameTime: 0,
            lastFrameSize: 0,
            frameCount: 0,
            byteCount: 0,
            fpsFrames: 0,
            fpsWindowStart: Date.now(),
            ws: socket
          };
          tablets.set(clientDeviceId, tablet);
        } else {
          // Update existing tablet record
          tablet.status = 'online';
          tablet.ws = socket;
          tablet.name = friendlyName;
          tablet.model = msg.model || tablet.model;
          tablet.os = msg.os || tablet.os;
          tablet.ip = msg.ip || ip;
          tablet.battery = msg.battery ?? tablet.battery;
          tablet.charging = msg.charging ?? tablet.charging;
          tablet.activeUrl = msg.activeUrl || tablet.activeUrl;
          tablet.activeTitle = msg.activeTitle || tablet.activeTitle;
          tablet.targetFps = msg.fps || tablet.targetFps;
          tablet.quality = msg.quality || tablet.quality;
          if (msg.isLocked !== undefined) tablet.isLocked = !!msg.isLocked;
          if (msg.isTabLocked !== undefined) tablet.isTabLocked = !!msg.isTabLocked;
          if (msg.isAllTabsLocked !== undefined) tablet.isAllTabsLocked = !!msg.isAllTabsLocked;
          if (msg.lockedTabsCount !== undefined) tablet.lockedTabsCount = msg.lockedTabsCount;
          if (msg.currentUser !== undefined) {
            const incomingUser = msg.currentUser;
            const activeOther = incomingUser?.username ? findActiveTabletForUser(incomingUser.username, clientDeviceId) : null;
            if (activeOther) {
              const activeLabel = activeOther.name || activeOther.id;
              console.log(`[Single Tablet Policy] Rejecting duplicate session on ${clientDeviceId} for ${incomingUser.username} (already active on ${activeLabel})`);
              tablet.currentUser = null;
              try {
                socket.send(JSON.stringify({
                  type: 'force_logout',
                  reason: `Access Denied: Your account is already logged in on ${activeLabel}.`
                }));
              } catch (e) {}
            } else {
              tablet.currentUser = incomingUser;
              if (tablet.currentUser && tablet.currentUser.username) {
                clearOfflineSessionsForUser(tablet.currentUser.username, clientDeviceId);
              }
            }
          }
          tablet.lastSeen = Date.now();
        }

        // Synchronize and broadcast the initial active tab
        let regUrl = msg.activeUrl || tablet.activeUrl;
        let regTitle = msg.activeTitle || tablet.activeTitle;
        if (!regUrl || regUrl.startsWith('data:') || regUrl.includes('/notice-board')) {
          const lastVisit = browsingHistory.find(h => h.deviceId === clientDeviceId && h.url && !h.url.includes('/notice-board'));
          if (lastVisit) {
            regUrl = lastVisit.url;
            regTitle = lastVisit.title || extractDomainTitle(lastVisit.url);
          }
        }
        updateTabletActiveTab(clientDeviceId, regUrl, regTitle, tablet.currentUser?.username);

        // Check if nightly curfew schedule is active
        if (isCurfewActive() && tablet.currentUser) {
          const sched = getCurfewSchedule();
          console.log(`[Curfew Schedule] Evicting registered student ${tablet.currentUser.username} on ${clientDeviceId}`);
          tablet.currentUser = null;
          try {
            socket.send(JSON.stringify({
              type: 'force_logout',
              reason: sched.message
            }));
          } catch (e) {}
        }

        // Check if currently registered student belongs to a blocked class
        if (tablet.currentUser && isStudentBlockedByClass(tablet.currentUser)) {
          const userClass = tablet.currentUser.studentClass || (usersData.find(u => u.username.toLowerCase() === (tablet.currentUser.username || '').toLowerCase())?.studentClass);
          console.log(`[Class Block] Evicting registered student on ${clientDeviceId} (Class ${userClass} is blocked without pass)`);
          tablet.currentUser = null;
          try {
            socket.send(JSON.stringify({
              type: 'force_logout',
              reason: `Access disabled: SafeBrowser is currently restricted for Class ${userClass}.`
            }));
          } catch (e) {
            console.warn('[Tablet ForceLogout Err]', e.message);
          }
        }

        console.log(`[Tablet Registered] ${tablet.name} (${clientDeviceId}) from ${tablet.ip}`);

        // Send current whitelist of legalized domains to the registered tablet
        try {
          socket.send(JSON.stringify({
            type: 'whitelist_updated',
            domains: whitelistData.map(w => w.domain)
          }));
        } catch (e) {
          console.warn('[Tablet Whitelist Sync Err]', e.message);
        }

        // Persistent Device Lock enforcement / Auto-Unlock sync across reboots & curfew end
        const shouldBeLocked = isCurfewActive() || Boolean(persistentMeta.fleetLocked) || Boolean(customMeta.isLocked);
        if (shouldBeLocked) {
          tablet.isLocked = true;
          persistentMeta[clientDeviceId] = { ...customMeta, isLocked: true };
          saveMetadata();
          const lockMsg = customMeta.lockMessage || persistentMeta.fleetLockMessage || getCurfewSchedule().message || 'This device screen has been locked by the administrator.';
          try {
            socket.send(JSON.stringify({
              type: 'lock_screen',
              message: lockMsg
            }));
          } catch (e) {
            console.warn('[Tablet Lock Sync Err]', e.message);
          }
        } else {
          tablet.isLocked = false;
          if (msg.isLocked) {
            console.log(`[Lock Sync] Auto-unlocking ${tablet.name} (${clientDeviceId}) — curfew/fleet lock is inactive.`);
            try {
              socket.send(JSON.stringify({ type: 'unlock_screen' }));
            } catch (e) {
              console.warn('[Tablet Unlock Sync Err]', e.message);
            }
          }
        }

        // Smart Power Management:
        // If dashboards are active, start at 1 FPS grid preview; if no dashboard is viewing, start in standby (0 FPS)
        const hasActiveDashboards = dashboards.size > 0;
        const initialMode = hasActiveDashboards ? 'grid' : 'standby';
        const initialFps = hasActiveDashboards ? 1 : 0;
        try {
          socket.send(JSON.stringify({
            type: 'power_mode',
            mode: initialMode,
            fps: initialFps
          }));
        } catch (e) {
          console.warn('[Tablet PowerMode Sync Err]', e.message);
        }

        broadcastToDashboards({
          type: 'tablet_joined',
          tablet: sanitizeTabletInfo(tablet)
        });
        break;
      }

      case 'heartbeat': {
        if (!clientDeviceId) return;
        const tablet = tablets.get(clientDeviceId);
        if (tablet) {
          tablet.lastSeen = Date.now();
          if (msg.battery !== undefined) tablet.battery = msg.battery;
          if (msg.charging !== undefined) tablet.charging = msg.charging;
          const hbCustomMeta = persistentMeta[clientDeviceId] || {};
          const hbShouldBeLocked = isCurfewActive() || Boolean(persistentMeta.fleetLocked) || Boolean(hbCustomMeta.isLocked);
          if (!hbShouldBeLocked && msg.isLocked) {
            tablet.isLocked = false;
            console.log(`[Lock Sync] Heartbeat auto-unlock for ${tablet.name} (${clientDeviceId})`);
            try { socket.send(JSON.stringify({ type: 'unlock_screen' })); } catch (e) {}
          } else if (hbShouldBeLocked && msg.isLocked === false) {
            tablet.isLocked = true;
            const lockMsg = hbCustomMeta.lockMessage || persistentMeta.fleetLockMessage || getCurfewSchedule().message;
            try { socket.send(JSON.stringify({ type: 'lock_screen', message: lockMsg })); } catch (e) {}
          } else if (msg.isLocked !== undefined) {
            tablet.isLocked = !!msg.isLocked;
          }
          if (msg.isTabLocked !== undefined) tablet.isTabLocked = !!msg.isTabLocked;
          if (msg.isAllTabsLocked !== undefined) tablet.isAllTabsLocked = !!msg.isAllTabsLocked;
          if (msg.lockedTabsCount !== undefined) tablet.lockedTabsCount = msg.lockedTabsCount;
          if (msg.currentUser !== undefined) {
            const incomingUser = msg.currentUser;
            const activeOther = incomingUser?.username ? findActiveTabletForUser(incomingUser.username, clientDeviceId) : null;
            if (activeOther) {
              const activeLabel = activeOther.name || activeOther.id;
              console.log(`[Single Tablet Policy] Rejecting duplicate session on ${clientDeviceId} for ${incomingUser.username} (already active on ${activeLabel})`);
              tablet.currentUser = null;
              try {
                socket.send(JSON.stringify({
                  type: 'force_logout',
                  reason: `Access Denied: Your account is already logged in on ${activeLabel}.`
                }));
              } catch (e) {}
            } else {
              tablet.currentUser = incomingUser;
              if (tablet.currentUser && tablet.currentUser.username) {
                clearOfflineSessionsForUser(tablet.currentUser.username, clientDeviceId);
              }
            }
          }

          if (msg.activeUrl !== undefined || msg.activeTitle !== undefined) {
            updateTabletActiveTab(clientDeviceId, msg.activeUrl, msg.activeTitle, tablet.currentUser?.username);
          }

          // Redundantly record any new active URL in browsing history if not already captured
          if (tablet.activeUrl && tablet.activeUrl !== tablet.lastLoggedUrl) {
            tablet.lastLoggedUrl = tablet.activeUrl;
            if (!tablet.activeUrl.startsWith('data:') && !tablet.activeUrl.startsWith('about:') && !tablet.activeUrl.startsWith('safebrowser:')) {
              addBrowsingHistoryEntry({
                url: tablet.activeUrl,
                title: tablet.activeTitle || '',
                deviceId: clientDeviceId,
                deviceName: tablet.name,
                username: tablet.currentUser?.username,
                fullName: tablet.currentUser?.fullName,
                rollNo: tablet.currentUser?.rollNo,
                studentClass: tablet.currentUser?.studentClass,
                timestamp: Date.now()
              });
            }
          }

          if (isCurfewActive() && tablet.currentUser) {
            const sched = getCurfewSchedule();
            console.log(`[Curfew Schedule] Evicting heartbeat student ${tablet.currentUser.username} on ${clientDeviceId}`);
            tablet.currentUser = null;
            try {
              tablet.ws?.send(JSON.stringify({
                type: 'force_logout',
                reason: sched.message
              }));
              tablet.ws?.send(JSON.stringify({
                type: 'lock_screen',
                message: sched.message
              }));
            } catch (e) {}
          }

          if (tablet.currentUser && isStudentBlockedByClass(tablet.currentUser)) {
            const userClass = tablet.currentUser.studentClass || (usersData.find(u => u.username.toLowerCase() === (tablet.currentUser.username || '').toLowerCase())?.studentClass);
            console.log(`[Class Block] Evicting heartbeat student on ${clientDeviceId} (Class ${userClass} is blocked without pass)`);
            tablet.currentUser = null;
            try {
              tablet.ws?.send(JSON.stringify({
                type: 'force_logout',
                reason: `Access disabled: SafeBrowser is currently restricted for Class ${userClass}.`
              }));
            } catch (e) {}
          }

          broadcastToDashboards({
            type: 'tablet_heartbeat',
            deviceId: clientDeviceId,
            battery: tablet.battery,
            charging: tablet.charging,
            activeUrl: tablet.activeUrl,
            activeTitle: tablet.activeTitle,
            isLocked: tablet.isLocked,
            isTabLocked: tablet.isTabLocked,
            isAllTabsLocked: tablet.isAllTabsLocked,
            lockedTabsCount: tablet.lockedTabsCount,
            currentUser: tablet.currentUser,
            lastSeen: tablet.lastSeen
          });
        }
        break;
      }

      case 'page_visited': {
        const record = msg.record || msg;
        if (record && record.url) {
          if (!record.deviceId && clientDeviceId) record.deviceId = clientDeviceId;
          addBrowsingHistoryEntry(record);
          updateTabletActiveTab(record.deviceId || clientDeviceId, record.url, record.title, record.username);
        }
        break;
      }

      case 'history_batch': {
        if (Array.isArray(msg.visits)) {
          msg.visits.forEach(v => {
            if (!v.deviceId && clientDeviceId) v.deviceId = clientDeviceId;
            addBrowsingHistoryEntry(v);
          });
          if (msg.visits.length > 0) {
            const latest = msg.visits[msg.visits.length - 1];
            if (latest) {
              updateTabletActiveTab(latest.deviceId || clientDeviceId, latest.url, latest.title, latest.username);
            }
          }
        }
        break;
      }

      case 'dashboard_init': {
        clientRole = 'dashboard';
        const wasZero = (dashboards.size === 0);
        dashboards.add(socket);
        socket.currentView = 'fleetView';
        console.log(`[Dashboard Connected] Active viewers: ${dashboards.size}`);

        // If this is the first dashboard, awaken all tablets to low-power preview grid mode (1 FPS)
        if (wasZero) {
          console.log('[Power Saver] First dashboard connected; setting all tablets to grid mode (1 FPS)');
          for (const t of tablets.values()) {
            if (t.ws && t.ws.readyState === WebSocket.OPEN) {
              t.ws.send(JSON.stringify({ type: 'power_mode', mode: 'grid', fps: 1 }));
            }
          }
        }

        const tabletList = Array.from(tablets.values()).map(t => sanitizeTabletInfo(t));
        socket.send(JSON.stringify({
          type: 'initial_state',
          tablets: tabletList,
          blockedClasses: persistentMeta.blockedClasses || [],
          exceptions: getActiveExceptions(),
          browsingHistoryCount: browsingHistory.length,
          serverIps: getLocalIps(),
          port: PORT
        }));
        break;
      }

      case 'focus_tablet': {
        socket.focusedDeviceId = msg.deviceId || null;
        const tablet = tablets.get(msg.deviceId);
        if (tablet && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          console.log(`[Power Saver] Tablet ${tablet.name} (${msg.deviceId}) focused; streaming at 8 FPS`);
          tablet.ws.send(JSON.stringify({ type: 'power_mode', mode: 'focus', fps: 8 }));
        }
        break;
      }

      case 'unfocus_tablet': {
        const prevId = socket.focusedDeviceId;
        socket.focusedDeviceId = null;
        if (prevId) {
          const tablet = tablets.get(prevId);
          if (tablet && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
            const hasViewers = dashboards.size > 0;
            const mode = hasViewers ? 'grid' : 'standby';
            const fps = hasViewers ? 1 : 0;
            console.log(`[Power Saver] Tablet ${tablet.name} unfocused; returning to ${mode} (${fps} FPS)`);
            tablet.ws.send(JSON.stringify({ type: 'power_mode', mode, fps }));
          }
        }
        break;
      }

      case 'view_change': {
        socket.currentView = msg.view;
        const isFleet = msg.view === 'fleetView';
        if (!isFleet && !socket.focusedDeviceId) {
          let anyFleet = false;
          for (const d of dashboards) {
            if (d.currentView === 'fleetView') {
              anyFleet = true;
              break;
            }
          }
          if (!anyFleet) {
            for (const t of tablets.values()) {
              if (t.ws && t.ws.readyState === WebSocket.OPEN) {
                t.ws.send(JSON.stringify({ type: 'power_mode', mode: 'standby', fps: 0 }));
              }
            }
          }
        } else if (isFleet) {
          for (const t of tablets.values()) {
            if (t.ws && t.ws.readyState === WebSocket.OPEN) {
              t.ws.send(JSON.stringify({ type: 'power_mode', mode: 'grid', fps: 1 }));
            }
          }
        }
        break;
      }

      case 'rename_tablet': {
        const { deviceId, name } = msg;
        if (deviceId && name) {
          persistentMeta[deviceId] = { ...persistentMeta[deviceId], name: name.trim() };
          saveMetadata();
          const tablet = tablets.get(deviceId);
          if (tablet) {
            tablet.name = name.trim();
            if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
              tablet.ws.send(JSON.stringify({ type: 'rename', name: tablet.name }));
            }
            broadcastToDashboards({
              type: 'tablet_updated',
              tablet: sanitizeTabletInfo(tablet)
            });
          }
        }
        break;
      }

      case 'set_tablet_config': {
        const { deviceId, fps, quality } = msg;
        const tablet = tablets.get(deviceId);
        if (tablet) {
          if (fps) tablet.targetFps = Math.max(1, Math.min(30, parseInt(fps, 10)));
          if (quality) tablet.quality = Math.max(20, Math.min(100, parseInt(quality, 10)));
          if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
            tablet.ws.send(JSON.stringify({
              type: 'set_config',
              fps: tablet.targetFps,
              quality: tablet.quality
            }));
          }
          broadcastToDashboards({
            type: 'tablet_updated',
            tablet: sanitizeTabletInfo(tablet)
          });
        }
        break;
      }

      case 'lock_tablet': {
        const { deviceId, message } = msg;
        const lockMsg = message || 'This device screen has been locked by the administrator.';
        persistentMeta[deviceId] = { ...persistentMeta[deviceId], isLocked: true, lockMessage: lockMsg };
        saveMetadata();
        const tablet = tablets.get(deviceId);
        if (tablet) {
          tablet.isLocked = true;
          if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
            tablet.ws.send(JSON.stringify({
              type: 'lock_screen',
              message: lockMsg
            }));
          }
          broadcastToDashboards({
            type: 'tablet_updated',
            tablet: sanitizeTabletInfo(tablet)
          });
        }
        break;
      }

      case 'unlock_tablet': {
        const { deviceId } = msg;
        persistentMeta[deviceId] = { ...persistentMeta[deviceId], isLocked: false };
        saveMetadata();
        const tablet = tablets.get(deviceId);
        if (tablet) {
          tablet.isLocked = false;
          if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
            tablet.ws.send(JSON.stringify({ type: 'unlock_screen' }));
          }
          broadcastToDashboards({
            type: 'tablet_updated',
            tablet: sanitizeTabletInfo(tablet)
          });
        }
        break;
      }

      case 'kick_student':
      case 'logout_student': {
        const { deviceId, reason } = msg;
        const tablet = tablets.get(deviceId);
        if (tablet) {
          const student = tablet.currentUser;
          tablet.currentUser = null;
          const kickReason = reason || 'Session ended remotely by laboratory administrator.';
          for (const [token, sess] of activeSessions.entries()) {
            if (sess.deviceId === deviceId || (student && sess.username.toLowerCase() === student.username.toLowerCase())) {
              activeSessions.delete(token);
            }
          }
          if (tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
            tablet.ws.send(JSON.stringify({
              type: 'force_logout',
              reason: kickReason
            }));
          }
          broadcastToDashboards({
            type: 'tablet_updated',
            tablet: sanitizeTabletInfo(tablet)
          });
        }
        break;
      }

      case 'send_message': {
        const { deviceId, title, message } = msg;
        const tablet = tablets.get(deviceId);
        if (tablet && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          tablet.ws.send(JSON.stringify({
            type: 'show_message',
            title: title || 'System Announcement',
            message: message || ''
          }));
        }
        break;
      }

      case 'open_tab': {
        const { deviceId, url } = msg;
        const tablet = tablets.get(deviceId);
        if (tablet && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          tablet.ws.send(JSON.stringify({
            type: 'open_tab',
            url: url || 'https://www.google.com'
          }));
        }
        break;
      }

      case 'close_tab': {
        const { deviceId } = msg;
        const tablet = tablets.get(deviceId);
        if (tablet && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          tablet.ws.send(JSON.stringify({ type: 'close_tab' }));
        }
        break;
      }

      case 'lock_tab': {
        const { deviceId } = msg;
        const tablet = tablets.get(deviceId);
        if (tablet && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          tablet.ws.send(JSON.stringify({ type: 'lock_tab' }));
        }
        break;
      }

      case 'unlock_tab': {
        const { deviceId } = msg;
        const tablet = tablets.get(deviceId);
        if (tablet && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          tablet.ws.send(JSON.stringify({ type: 'unlock_tab' }));
        }
        break;
      }

      case 'lock_all_tabs': {
        const { deviceId } = msg;
        const tablet = tablets.get(deviceId);
        if (tablet && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          tablet.ws.send(JSON.stringify({ type: 'lock_all_tabs' }));
        }
        break;
      }

      case 'unlock_all_tabs': {
        const { deviceId } = msg;
        const tablet = tablets.get(deviceId);
        if (tablet && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
          tablet.ws.send(JSON.stringify({ type: 'unlock_all_tabs' }));
        }
        break;
      }

      case 'clear_offline': {
        for (const [id, tablet] of tablets.entries()) {
          if (tablet.status !== 'online') {
            tablets.delete(id);
            delete persistentMeta[id];
          }
        }
        for (const id of Object.keys(persistentMeta)) {
          const tablet = tablets.get(id);
          if (!tablet || tablet.status !== 'online') {
            delete persistentMeta[id];
          }
        }
        saveMetadata();
        broadcastToDashboards({
          type: 'initial_state',
          tablets: Array.from(tablets.values()).map(t => sanitizeTabletInfo(t)),
          serverIps: getLocalIps(),
          port: PORT
        });
        break;
      }

      case 'fleet_lock': {
        const { message } = msg;
        const lockMsg = message || 'This device screen has been locked by the administrator.';
        persistentMeta.fleetLocked = true;
        persistentMeta.fleetLockMessage = lockMsg;
        for (const [id, tablet] of tablets.entries()) {
          tablet.isLocked = true;
          persistentMeta[id] = { ...persistentMeta[id], isLocked: true, lockMessage: lockMsg };
          if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
            tablet.ws.send(JSON.stringify({
              type: 'lock_screen',
              message: lockMsg
            }));
          }
        }
        saveMetadata();
        broadcastToDashboards({
          type: 'initial_state',
          tablets: Array.from(tablets.values()).map(t => sanitizeTabletInfo(t)),
          serverIps: getLocalIps(),
          port: PORT
        });
        break;
      }

      case 'fleet_unlock': {
        persistentMeta.fleetLocked = false;
        delete persistentMeta.fleetLockMessage;
        for (const [id, tablet] of tablets.entries()) {
          tablet.isLocked = false;
          persistentMeta[id] = { ...persistentMeta[id], isLocked: false };
          if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
            tablet.ws.send(JSON.stringify({ type: 'unlock_screen' }));
          }
        }
        saveMetadata();
        broadcastToDashboards({
          type: 'initial_state',
          tablets: Array.from(tablets.values()).map(t => sanitizeTabletInfo(t)),
          serverIps: getLocalIps(),
          port: PORT
        });
        break;
      }

      case 'fleet_message': {
        const { title, message } = msg;
        for (const tablet of tablets.values()) {
          if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
            tablet.ws.send(JSON.stringify({
              type: 'show_message',
              title: title || 'System Announcement',
              message: message || ''
            }));
          }
        }
        break;
      }

      case 'fleet_open_tab': {
        const { url } = msg;
        for (const tablet of tablets.values()) {
          if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
            tablet.ws.send(JSON.stringify({
              type: 'open_tab',
              url: url || 'https://www.google.com'
            }));
          }
        }
        break;
      }

      case 'fleet_close_tab': {
        for (const tablet of tablets.values()) {
          if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
            tablet.ws.send(JSON.stringify({ type: 'close_tab' }));
          }
        }
        break;
      }

      case 'fleet_lock_all_tabs': {
        for (const tablet of tablets.values()) {
          if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
            tablet.ws.send(JSON.stringify({ type: 'lock_all_tabs' }));
          }
        }
        break;
      }

      case 'fleet_unlock_all_tabs': {
        for (const tablet of tablets.values()) {
          if (tablet.status === 'online' && tablet.ws && tablet.ws.readyState === WebSocket.OPEN) {
            tablet.ws.send(JSON.stringify({ type: 'unlock_all_tabs' }));
          }
        }
        break;
      }

      case 'block_class': {
        const { studentClass, reason } = msg;
        if (studentClass !== undefined && studentClass !== null) {
          const norm = normalizeClass(studentClass);
          if (norm) {
            if (!persistentMeta.blockedClasses.some(b => normalizeClass(b) === norm)) {
              persistentMeta.blockedClasses.push(norm);
              saveMetadata();
            }
            evictClass(norm, reason);
            broadcastToDashboards({
              type: 'class_policy_updated',
              blockedClasses: persistentMeta.blockedClasses,
              classStats: getClassStats(),
              exceptions: getActiveExceptions()
            });
          }
        }
        break;
      }

      case 'unblock_class': {
        const { studentClass } = msg;
        if (studentClass !== undefined && studentClass !== null) {
          const norm = normalizeClass(studentClass);
          if (norm) {
            persistentMeta.blockedClasses = persistentMeta.blockedClasses.filter(b => normalizeClass(b) !== norm);
            saveMetadata();
            broadcastToDashboards({
              type: 'class_policy_updated',
              blockedClasses: persistentMeta.blockedClasses,
              classStats: getClassStats(),
              exceptions: getActiveExceptions()
            });
          }
        }
        break;
      }

      case 'toggle_class': {
        const { studentClass, reason } = msg;
        if (studentClass !== undefined && studentClass !== null) {
          const norm = normalizeClass(studentClass);
          if (norm) {
            const isCurrentlyBlocked = persistentMeta.blockedClasses.some(b => normalizeClass(b) === norm);
            if (isCurrentlyBlocked) {
              persistentMeta.blockedClasses = persistentMeta.blockedClasses.filter(b => normalizeClass(b) !== norm);
              saveMetadata();
            } else {
              persistentMeta.blockedClasses.push(norm);
              saveMetadata();
              evictClass(norm, reason);
            }
            broadcastToDashboards({
              type: 'class_policy_updated',
              blockedClasses: persistentMeta.blockedClasses,
              classStats: getClassStats(),
              exceptions: getActiveExceptions()
            });
          }
        }
        break;
      }
    }
  }

  function handleBinaryFrame(socket, registeredId, buffer) {
    if (buffer.length < 11) return; // Need at least header

    // Protocol: [0x01 (1B)][idLen (2B)][deviceId (L B)][timestamp (8B)][JPEG...]
    const magic = buffer.readUInt8(0);
    if (magic !== 0x01) return;

    const idLen = buffer.readUInt16BE(1);
    if (buffer.length < 3 + idLen + 8) return;

    const deviceId = buffer.toString('utf8', 3, 3 + idLen);
    const tablet = tablets.get(deviceId);

    const now = Date.now();
    const frameSize = buffer.length - (11 + idLen);

    if (tablet) {
      tablet.lastSeen = now;
      tablet.lastFrameTime = now;
      tablet.lastFrameSize = frameSize;
      tablet.lastFrameJpeg = Buffer.from(buffer.subarray(3 + idLen + 8));
      tablet.frameCount = (tablet.frameCount || 0) + 1;
      tablet.byteCount = (tablet.byteCount || 0) + buffer.length;

      // Real-time FPS calculation over 1s sliding window
      tablet.fpsFrames = (tablet.fpsFrames || 0) + 1;
      const elapsed = now - (tablet.fpsWindowStart || now);
      if (elapsed >= 1000) {
        tablet.fps = Math.round((tablet.fpsFrames * 1000 / elapsed) * 10) / 10;
        tablet.fpsFrames = 0;
        tablet.fpsWindowStart = now;
      }
    }

    // Forward the binary frame directly to all active dashboards
    // Zero re-encoding overhead!
    for (const dash of dashboards) {
      if (dash.readyState === WebSocket.OPEN) {
        // Forward if dashboard is watching the whole grid, or focused on this tablet
        if (dash.wantsGrid || dash.focusedDeviceId === deviceId) {
          dash.send(buffer);
        }
      }
    }
  }
});

// Periodic Heartbeat Watchdog: check for lost tablet connections
setInterval(() => {
  const now = Date.now();
  for (const [id, tablet] of tablets.entries()) {
    if (tablet.status === 'online' && now - tablet.lastSeen > 15000) {
      tablet.status = 'offline';
      tablet.fps = 0;
      console.log(`[Watchdog] Tablet ${tablet.name} (${id}) timed out`);
      broadcastToDashboards({
        type: 'tablet_offline',
        deviceId: id,
        lastSeen: tablet.lastSeen
      });
    }
  }

  // Strict Single Tablet Policy Watchdog Sweep:
  // Sweep to guarantee no two online tablets ever share the same student user
  const activeStudentMap = new Map(); // username -> tablet
  for (const [id, t] of tablets.entries()) {
    if (t.status === 'online' && t.currentUser && t.currentUser.username) {
      const u = String(t.currentUser.username).toLowerCase().trim();
      if (u && u !== 'guest') {
        if (activeStudentMap.has(u)) {
          const prior = activeStudentMap.get(u);
          // Keep the tablet that has the newest lastSeen activity, evict the older duplicate
          const [keeper, evictee] = (t.lastSeen >= prior.lastSeen) ? [t, prior] : [prior, t];
          console.log(`[Single Tablet Watchdog] Evicting duplicate session for ${u} from ${evictee.name} (${evictee.id})`);
          evictee.currentUser = null;
          if (evictee.ws && evictee.ws.readyState === WebSocket.OPEN) {
            try {
              evictee.ws.send(JSON.stringify({
                type: 'force_logout',
                reason: 'Single Tablet Policy: Logged out because your account is active on another workstation.'
              }));
            } catch (e) {}
          }
          broadcastToDashboards({
            type: 'tablet_updated',
            tablet: sanitizeTabletInfo(evictee)
          });
          activeStudentMap.set(u, keeper);
        } else {
          activeStudentMap.set(u, t);
        }
      }
    }
  }
  // Check nightly curfew schedule (10:25 PM - 6:00 AM)
  enforceCurfewSchedule();
}, 5000);

server.listen(PORT, '0.0.0.0', () => {
  enforceCurfewSchedule();
  const ips = getLocalIps();
  console.log('====================================================');
  console.log(`🚀 SafeBrowser Remote Viewing Server running on port ${PORT}`);
  console.log(`📱 Web Dashboard: http://localhost:${PORT}`);
  console.log('🔗 WebSocket Endpoints for Tablets:');
  ips.forEach(ip => {
    console.log(`   ws://${ip}:${PORT}/ws`);
  });
  console.log('====================================================');
});
