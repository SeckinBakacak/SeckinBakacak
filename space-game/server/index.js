'use strict';
/*
 * Nebula Avcıları - oyun sunucusu
 * Statik dosyaları sunar ve WebSocket üzerinden oyunu yönetir.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { World, CFG } = require('../shared/sim');

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const SAVE_FILE = path.join(DATA_DIR, 'players.json');

// ---------- kayıtlar (şimdilik JSON dosyası) ----------
let saves = {};
try { saves = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8')); } catch (_) { saves = {}; }
function persist() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SAVE_FILE + '.tmp', JSON.stringify(saves));
    fs.renameSync(SAVE_FILE + '.tmp', SAVE_FILE);
  } catch (e) { console.error('Kayıt hatası:', e.message); }
}

// ---------- statik dosyalar ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, online: clients.size })); }
  let file;
  if (url.startsWith('/shared/')) file = path.join(ROOT, 'shared', path.basename(url));
  else file = path.join(ROOT, 'public', path.normalize(url === '/' ? '/index.html' : url).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(path.join(ROOT, 'public')) && !file.startsWith(path.join(ROOT, 'shared'))) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Bulunamadı'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(buf);
  });
});

// ---------- oyun ----------
const world = new World();
const wss = new WebSocketServer({ server, maxPayload: 4096 });
const clients = new Map(); // ws -> { pid, key, name, msgCount, lastChat }

function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function broadcast(obj) { const s = JSON.stringify(obj); for (const ws of clients.keys()) if (ws.readyState === 1) ws.send(s); }

wss.on('connection', (ws) => {
  const c = { pid: null, key: null, name: null, msgCount: 0, lastChat: 0 };
  clients.set(ws, c);

  ws.on('message', (raw) => {
    if (++c.msgCount > 60) return; // saniyede en fazla 60 mesaj
    let m;
    try { m = JSON.parse(raw); } catch (_) { return; }
    if (!m || typeof m.t !== 'string') return;

    if (m.t === 'join') {
      if (c.pid) return;
      const name = String(m.name || '').trim().replace(/[^\p{L}\p{N}_\- ]/gu, '').slice(0, 16);
      if (name.length < 3) return send(ws, { t: 'error', text: 'İsim en az 3 karakter olmalı' });
      const key = name.toLowerCase();
      for (const o of clients.values()) if (o.key === key) return send(ws, { t: 'error', text: 'Bu isim şu an oyunda' });
      const p = world.addPlayer(name, saves[key]);
      c.pid = p.id; c.key = key; c.name = name;
      send(ws, { t: 'welcome', id: p.id });
      broadcast({ t: 'chat', from: '★', text: name + ' oyuna katıldı' });
      return;
    }
    if (!c.pid) return;
    if (m.t === 'chat') {
      const now = Date.now();
      if (now - c.lastChat < 1000) return;
      c.lastChat = now;
      const text = String(m.text || '').replace(/[<>]/g, '').trim().slice(0, 120);
      if (text) broadcast({ t: 'chat', from: c.name, text });
      return;
    }
    world.input(c.pid, m);
  });

  ws.on('close', () => {
    if (c.pid) {
      const s = world.removePlayer(c.pid);
      if (s) { saves[c.key] = s; persist(); }
      broadcast({ t: 'chat', from: '★', text: c.name + ' ayrıldı' });
    }
    clients.delete(ws);
  });
});

const DT = 1 / CFG.tickRate;
setInterval(() => {
  world.step(DT);
  for (const [ws, c] of clients) {
    if (!c.pid) continue;
    const snap = world.snapshot(c.pid);
    if (snap) send(ws, { t: 's', s: snap });
  }
  for (const { to, msg } of world.privates) {
    for (const [ws, c] of clients) if (c.pid === to) send(ws, msg);
  }
  world.clearEvents();
}, 1000 / CFG.tickRate);

setInterval(() => { for (const c of clients.values()) c.msgCount = 0; }, 1000);
setInterval(() => {
  for (const c of clients.values()) if (c.pid) { const p = world.players.get(c.pid); if (p) saves[c.key] = world.saveOf(p); }
  persist();
}, 30000);

server.listen(PORT, () => console.log('Nebula Avcıları sunucusu çalışıyor: http://localhost:' + PORT));
