/* Nebula Avcıları - istemci (çizim, dokunmatik kontroller, ağ) */
(() => {
  'use strict';
  const { CFG, World, upgradeCost } = window.Sim;
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const fmt = (n) => Math.floor(n).toLocaleString('tr-TR');
  const OFFLINE_ONLY = !!window.NEBULA_OFFLINE_ONLY;

  const cv = $('game'), ctx = cv.getContext('2d');
  const mm = $('minimap'), mctx = mm.getContext('2d');
  let W = 0, H = 0, DPR = 1, scale = 1;
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    scale = clamp(Math.min(W, H) / 820, 0.5, 1.1);
  }
  window.addEventListener('resize', resize); resize();

  // ---------- durum ----------
  let net = null, myId = null, me = null, playing = false;
  const ents = new Map();
  let boxes = [], others = [];
  const fx = [];
  const cam = { x: CFG.base.x, y: CFG.base.y };
  let moveMarker = null;
  const chat = [];

  // ---------- ağ ----------
  function onlineTransport(name) {
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host);
    let opened = false;
    const timer = setTimeout(() => { if (!opened) { ws.close(); menuMsg('Sunucuya bağlanılamadı. Tek kişilik modu deneyebilirsin.'); } }, 5000);
    ws.onopen = () => { opened = true; clearTimeout(timer); ws.send(JSON.stringify({ t: 'join', name })); };
    ws.onmessage = (e) => { try { handle(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    ws.onclose = () => { clearTimeout(timer); if (playing) { toast('Sunucu bağlantısı koptu', true); backToMenu(); } };
    ws.onerror = () => { if (!opened) menuMsg('Sunucuya bağlanılamadı. Tek kişilik modu deneyebilirsin.'); };
    return { send: (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }, close: () => ws.close() };
  }

  function offlineTransport(name) {
    const KEY = 'nebula_save_' + name.toLowerCase();
    let save = null;
    try { save = JSON.parse(localStorage.getItem(KEY)); } catch (_) { save = null; }
    const world = new World();
    const p = world.addPlayer(name, save);
    const store = () => { try { localStorage.setItem(KEY, JSON.stringify(world.saveOf(p))); } catch (_) {} };
    setTimeout(() => handle({ t: 'welcome', id: p.id }), 0);
    const dt = 1 / CFG.tickRate;
    const iv = setInterval(() => {
      world.step(dt);
      handle({ t: 's', s: world.snapshot(p.id) });
      for (const x of world.privates) if (x.to === p.id) handle(x.msg);
      world.clearEvents();
    }, 1000 / CFG.tickRate);
    const sv = setInterval(store, 5000);
    window.addEventListener('pagehide', store);
    return {
      send: (m) => { if (m.t === 'chat') handle({ t: 'chat', from: name, text: m.text }); else world.input(p.id, m); },
      close: () => { store(); clearInterval(iv); clearInterval(sv); },
    };
  }

  function handle(m) {
    switch (m.t) {
      case 'welcome': myId = m.id; startGame(); break;
      case 'error': menuMsg(m.text); if (net) net.close(); net = null; break;
      case 's': applySnapshot(m.s); break;
      case 'loot': toast(m.text); break;
      case 'note': toast(m.text, false, m.big); break;
      case 'dead': $('deadBy').textContent = 'Seni yok eden: ' + m.by; break;
      case 'chat': addChat(m.from, m.text); break;
    }
  }

  // ---------- menü ----------
  const nameInput = $('nameInput');
  try { nameInput.value = localStorage.getItem('nebula_name') || ''; } catch (_) {}
  function menuMsg(t) { $('menuMsg').textContent = t; }
  function getName() {
    const n = nameInput.value.trim();
    if (n.length < 3) { menuMsg('İsim en az 3 karakter olmalı'); return null; }
    try { localStorage.setItem('nebula_name', n); } catch (_) {}
    return n;
  }
  if (OFFLINE_ONLY) { $('btnOnline').classList.add('hidden'); }
  $('btnOnline').onclick = () => { const n = getName(); if (!n) return; menuMsg('Bağlanılıyor...'); net = onlineTransport(n); };
  $('btnOffline').onclick = () => { const n = getName(); if (!n) return; net = offlineTransport(n); };

  function startGame() {
    playing = true;
    $('menu').classList.add('hidden');
    $('hud').classList.remove('hidden');
    menuMsg('');
  }
  function backToMenu() {
    playing = false; myId = null; me = null; ents.clear();
    if (net) { net.close(); net = null; }
    $('hud').classList.add('hidden');
    ['hangar', 'chatBox', 'deadBox'].forEach((id) => $(id).classList.add('hidden'));
    $('menu').classList.remove('hidden');
  }

  // ---------- görüntü güncelleme ----------
  const NPC = {};
  for (const k of Object.keys(CFG.npc)) NPC[CFG.npc[k].code] = Object.assign({ type: k }, CFG.npc[k]);

  function applySnapshot(s) {
    if (!s) return;
    me = s.you;
    const seen = new Set();
    for (const a of s.e) {
      const [id, k, x, y, ang, hp, sh, name, lvl] = a;
      seen.add(id);
      let e = ents.get(id);
      if (!e) { e = { id, k, rx: x, ry: y, ra: ang, born: performance.now() }; ents.set(id, e); }
      e.x = x; e.y = y; e.a = ang; e.hp = hp; e.sh = sh; e.name = name; e.lvl = lvl;
    }
    for (const id of ents.keys()) if (!seen.has(id)) ents.delete(id);
    boxes = s.b; others = s.mm;
    const now = performance.now();
    for (const v of s.ev) {
      if (v.k === 'laser') fx.push({ k: 'laser', a: v.a, b: v.b, x1: v.x1, y1: v.y1, x2: v.x2, y2: v.y2, c: v.c, t0: now, life: 180 });
      else if (v.k === 'rocket') fx.push({ k: 'rocket', b: v.b, x1: v.x1, y1: v.y1, x2: v.x2, y2: v.y2, t0: now, life: 380 });
      else if (v.k === 'boom') boom(v.x, v.y, v.r, now);
      else if (v.k === 'dmg') fx.push({ k: 'num', x: v.x + (Math.random() - 0.5) * 30, y: v.y - 30, v: v.v, mine: v.id === myId, t0: now, life: 900 });
      else if (v.k === 'pick') for (let i = 0; i < 14; i++) fx.push(particle(v.x, v.y, '#ffd25a', 120, now));
    }
    if (fx.length > 600) fx.splice(0, fx.length - 600);
    $('deadBox').classList.toggle('hidden', !me.dead);
    updateHud();
  }

  function particle(x, y, color, spd, now) {
    const a = Math.random() * Math.PI * 2, v = spd * (0.3 + Math.random());
    return { k: 'pt', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, color, t0: now, life: 500 + Math.random() * 600, s: 1.5 + Math.random() * 2.5 };
  }
  function boom(x, y, r, now) {
    fx.push({ k: 'ring', x, y, r, t0: now, life: 450 });
    const n = 18 + r;
    for (let i = 0; i < n; i++) fx.push(particle(x, y, ['#ffb347', '#ff5e3a', '#fff1a8', '#ff8f3a'][i % 4], 60 + r * 4, now));
  }

  // ---------- HUD ----------
  let lastHud = {};
  function setText(id, v) { if (lastHud[id] !== v) { lastHud[id] = v; $(id).textContent = v; } }
  function setW(id, f) { const v = Math.round(clamp(f, 0, 1) * 1000) / 10 + '%'; if (lastHud[id] !== v) { lastHud[id] = v; $(id).style.width = v; } }

  function updateHud() {
    if (!me) return;
    setText('pName', me.name); setText('pLevel', 'Sv ' + me.level);
    setW('hpBar', me.hp / me.maxHp); setText('hpTxt', fmt(me.hp) + ' / ' + fmt(me.maxHp));
    setW('shBar', me.shield / me.maxShield); setText('shTxt', fmt(me.shield) + ' / ' + fmt(me.maxShield));
    setW('xpBar', (me.xp - me.prevXp) / (me.nextXp - me.prevXp));
    setText('credits', fmt(me.credits)); setText('kristal', fmt(me.kristal));
    $('btnAttack').classList.toggle('on', !!me.attacking);
    $('rocketCd').style.height = (me.rocketCd / CFG.player.rocketCd) * 100 + '%';
    $('safeTag').classList.toggle('hidden', !me.safe);
    const t = me.targetId != null ? ents.get(me.targetId) : null;
    $('targetPanel').classList.toggle('hidden', !t);
    if (t) {
      setText('tName', t.k === 'p' ? t.name + ' (Sv ' + t.lvl + ')' : NPC[t.k].name);
      setW('tHp', t.hp); setW('tSh', t.sh);
    }
    if (!$('hangar').classList.contains('hidden')) renderHangar();
  }

  function toast(text, warn, big) {
    const d = document.createElement('div');
    d.className = 'toast' + (big ? ' big' : '');
    if (warn) d.style.color = 'var(--danger)';
    d.textContent = text;
    const box = $('toasts');
    box.appendChild(d);
    while (box.children.length > 4) box.removeChild(box.firstChild);
    setTimeout(() => d.remove(), 2600);
  }

  function addChat(from, text) {
    chat.push({ from, text, t: Date.now() });
    if (chat.length > 60) chat.shift();
    renderChat();
  }
  function chatLine(c) { const d = document.createElement('div'); const b = document.createElement('b'); b.textContent = c.from + ': '; d.appendChild(b); d.appendChild(document.createTextNode(c.text)); return d; }
  function renderChat() {
    const log = $('chatLog'); log.innerHTML = '';
    const now = Date.now();
    chat.filter((c) => now - c.t < 15000).slice(-4).forEach((c) => log.appendChild(chatLine(c)));
    const full = $('chatFull'); full.innerHTML = '';
    chat.forEach((c) => full.appendChild(chatLine(c)));
    full.scrollTop = full.scrollHeight;
  }
  setInterval(renderChat, 3000);

  // ---------- hangar ----------
  let hangarKey = '';
  function renderHangar() {
    const key = JSON.stringify([me.credits, me.kristal, me.up]);
    if (key === hangarKey) return;
    hangarKey = key;
    $('hCredits').textContent = fmt(me.credits); $('hKristal').textContent = fmt(me.kristal);
    const list = $('upList'); list.innerHTML = '';
    for (const stat of Object.keys(CFG.upgrades)) {
      const u = CFG.upgrades[stat], lvl = me.up[stat] || 0, max = lvl >= u.max;
      const c = upgradeCost(stat, lvl);
      const ok = !max && me.credits >= c.credits && me.kristal >= c.kristal;
      const row = document.createElement('div'); row.className = 'up';
      let pips = '';
      for (let i = 0; i < u.max; i++) pips += '<i class="' + (i < lvl ? 'on' : '') + '"></i>';
      row.innerHTML = '<div class="info"><b>' + u.name + '</b> <span>Sv ' + lvl + '</span><small>' + u.desc + '</small><div class="pips">' + pips + '</div></div>';
      const btn = document.createElement('button');
      btn.disabled = !ok;
      btn.innerHTML = max ? 'MAKS' : '<span class="cost">◆ ' + fmt(c.credits) + '</span>' + (c.kristal ? '<br><span style="color:var(--kr)">✦ ' + c.kristal + '</span>' : '');
      btn.onclick = () => net && net.send({ t: 'upgrade', stat });
      row.appendChild(btn);
      list.appendChild(row);
    }
  }
  $('btnHangar').onclick = () => { hangarKey = ''; $('hangar').classList.remove('hidden'); renderHangar(); };
  $('closeHangar').onclick = () => $('hangar').classList.add('hidden');
  $('btnChat').onclick = () => { $('chatBox').classList.remove('hidden'); renderChat(); setTimeout(() => $('chatInput').focus(), 50); };
  $('closeChat').onclick = () => $('chatBox').classList.add('hidden');
  $('chatForm').onsubmit = (e) => {
    e.preventDefault();
    const v = $('chatInput').value.trim();
    if (v && net) net.send({ t: 'chat', text: v });
    $('chatInput').value = '';
  };
  $('btnRespawn').onclick = () => net && net.send({ t: 'respawn' });

  // ---------- kontroller ----------
  function toWorld(sx, sy) { return { x: cam.x + (sx - W / 2) / scale, y: cam.y + (sy - H / 2) / scale }; }
  function pick(w) {
    let best = null, bd = Infinity;
    for (const e of ents.values()) {
      if (e.id === myId) continue;
      const r = (e.k === 'p' ? CFG.player.r : NPC[e.k].r) + 40 / scale;
      const d = Math.hypot(e.rx - w.x, e.ry - w.y);
      if (d < r && d < bd) { bd = d; best = e; }
    }
    return best;
  }
  function selectTarget(e) { net.send({ t: 'target', id: e ? e.id : null }); if (me) me.targetId = e ? e.id : null; updateHud(); }
  function attack(on) { net.send({ t: 'attack', on }); }

  let holding = false, lastMove = 0;
  function sendMove(w) {
    net.send({ t: 'move', x: w.x, y: w.y });
    moveMarker = { x: w.x, y: w.y, t0: performance.now() };
    lastMove = performance.now();
  }
  cv.addEventListener('pointerdown', (ev) => {
    if (!playing || !net || !me || me.dead) return;
    ev.preventDefault();
    const w = toWorld(ev.clientX, ev.clientY);
    const hit = pick(w);
    if (hit) {
      holding = false;
      if (me.targetId === hit.id) attack(true);
      else selectTarget(hit);
      return;
    }
    holding = true;
    sendMove(w);
  });
  cv.addEventListener('pointermove', (ev) => {
    if (!holding || !net) return;
    if (performance.now() - lastMove > 90) sendMove(toWorld(ev.clientX, ev.clientY));
  });
  const stopHold = () => { holding = false; };
  cv.addEventListener('pointerup', stopHold);
  cv.addEventListener('pointercancel', stopHold);
  cv.addEventListener('contextmenu', (e) => e.preventDefault());

  function nearestEnemy() {
    let best = null, bd = 900;
    for (const e of ents.values()) {
      if (e.id === myId || e.k === 'p') continue;
      const d = Math.hypot(e.rx - me.x, e.ry - me.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  function attackButton() {
    if (!net || !me) return;
    if (me.attacking) return attack(false);
    if (me.targetId == null) {
      const e = nearestEnemy();
      if (!e) return toast('Yakında hedef yok');
      selectTarget(e);
    }
    attack(true);
  }
  $('btnAttack').onclick = attackButton;
  $('btnRocket').onclick = () => {
    if (!net || !me) return;
    if (me.targetId == null) return toast('Önce bir hedef seç');
    net.send({ t: 'rocket' });
  };
  window.addEventListener('keydown', (e) => {
    if (!playing || document.activeElement.tagName === 'INPUT') return;
    if (e.code === 'Space' || e.key === '1') { e.preventDefault(); attackButton(); }
    if (e.key === '2' || e.key === 'r') $('btnRocket').onclick();
    if (e.key === 'h') $('btnHangar').onclick();
    if (e.key === 'Escape') selectTarget(null);
  });

  // mini haritaya dokun: oraya git
  mm.addEventListener('pointerdown', (ev) => {
    if (!playing || !net || !me || me.dead) return;
    const r = mm.getBoundingClientRect();
    const x = ((ev.clientX - r.left) / r.width) * CFG.mapW, y = ((ev.clientY - r.top) / r.height) * CFG.mapH;
    sendMove({ x, y });
  });

  // ---------- arka plan ----------
  const TILE = 1024;
  const layers = [0.08, 0.2, 0.45].map((f, li) => {
    const stars = [];
    let seed = 1234 + li * 999;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 90; i++) stars.push({ x: rnd() * TILE, y: rnd() * TILE, s: 0.5 + rnd() * (li + 1) * 0.7, b: 0.3 + rnd() * 0.7 });
    return { f, stars };
  });
  const nebulas = [
    { x: 1500, y: 1200, r: 1300, c: '60,40,140' }, { x: 4200, y: 1800, r: 1600, c: '20,90,140' },
    { x: 2600, y: 4300, r: 1500, c: '130,30,90' }, { x: 5200, y: 5000, r: 1200, c: '30,120,100' },
  ];

  function drawBackground() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#05060f'; ctx.fillRect(0, 0, W, H);
    for (const n of nebulas) {
      const f = 0.35;
      const sx = W / 2 + (n.x - cam.x) * scale * f, sy = H / 2 + (n.y - cam.y) * scale * f, r = n.r * scale * f;
      if (sx + r < 0 || sx - r > W || sy + r < 0 || sy - r > H) continue;
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
      g.addColorStop(0, 'rgba(' + n.c + ',0.28)'); g.addColorStop(1, 'rgba(' + n.c + ',0)');
      ctx.fillStyle = g; ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
    }
    for (const L of layers) {
      const ox = ((-cam.x * L.f) % TILE + TILE) % TILE, oy = ((-cam.y * L.f) % TILE + TILE) % TILE;
      for (const s of L.stars) {
        for (let x = s.x + ox - TILE; x < W; x += TILE) {
          if (x < -2) continue;
          for (let y = s.y + oy - TILE; y < H; y += TILE) {
            if (y < -2) continue;
            ctx.globalAlpha = s.b; ctx.fillStyle = '#fff'; ctx.fillRect(x, y, s.s, s.s);
          }
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---------- gemi çizimleri (özgün vektör tasarımlar) ----------
  function shipPlayer(c, mine, moving, t) {
    if (moving) {
      const fl = 14 + Math.sin(t / 40) * 5;
      const g = c.createLinearGradient(-18, 0, -18 - fl, 0);
      g.addColorStop(0, 'rgba(120,220,255,0.95)'); g.addColorStop(1, 'rgba(60,120,255,0)');
      c.fillStyle = g;
      c.beginPath(); c.moveTo(-16, -6); c.lineTo(-18 - fl, 0); c.lineTo(-16, 6); c.closePath(); c.fill();
    }
    const body = c.createLinearGradient(0, -20, 0, 20);
    if (mine) { body.addColorStop(0, '#9fd8ff'); body.addColorStop(1, '#2b6fd6'); }
    else { body.addColorStop(0, '#b6ffcf'); body.addColorStop(1, '#25a35a'); }
    c.fillStyle = body; c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(30, 0); c.lineTo(6, -7); c.lineTo(-6, -24); c.lineTo(-14, -24); c.lineTo(-10, -8);
    c.lineTo(-18, -6); c.lineTo(-18, 6); c.lineTo(-10, 8); c.lineTo(-14, 24); c.lineTo(-6, 24); c.lineTo(6, 7);
    c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#e8fbff'; c.beginPath(); c.ellipse(8, 0, 7, 3.5, 0, 0, Math.PI * 2); c.fill();
  }
  function shipDrone(c, t) {
    c.rotate(t / 500);
    c.fillStyle = '#5a1020'; c.strokeStyle = '#ff5470'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(22, 0); c.lineTo(0, -16); c.lineTo(-22, 0); c.lineTo(0, 16); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#ff3355'; c.beginPath(); c.arc(0, 0, 6 + Math.sin(t / 150) * 1.5, 0, Math.PI * 2); c.fill();
  }
  function shipHunter(c, t) {
    c.fillStyle = '#4a2a08'; c.strokeStyle = '#ffa53a'; c.lineWidth = 2;
    c.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, r = i % 2 ? 14 : 32;
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r * (i % 4 === 0 ? 0.8 : 1));
    }
    c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#ffcf6a'; c.beginPath(); c.arc(6, 0, 7, 0, Math.PI * 2); c.fill();
  }
  function shipColossus(c, t) {
    c.fillStyle = '#2b1146'; c.strokeStyle = '#c070ff'; c.lineWidth = 3;
    c.beginPath();
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; c.lineTo(Math.cos(a) * 62, Math.sin(a) * 62); }
    c.closePath(); c.fill(); c.stroke();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      c.beginPath(); c.moveTo(Math.cos(a) * 50, Math.sin(a) * 50); c.lineTo(Math.cos(a) * 78, Math.sin(a) * 78); c.stroke();
    }
    c.save(); c.rotate(-t / 900);
    c.setLineDash([10, 8]); c.strokeStyle = '#e0a8ff'; c.beginPath(); c.arc(0, 0, 36, 0, Math.PI * 2); c.stroke();
    c.restore();
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 22);
    g.addColorStop(0, '#fff'); g.addColorStop(0.4, '#d070ff'); g.addColorStop(1, 'rgba(160,60,255,0)');
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, 22, 0, Math.PI * 2); c.fill();
  }

  function drawBars(e, r) {
    const w = Math.max(50, r * 2), y = e.ry - r - 20;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(e.rx - w / 2, y, w, 9);
    ctx.fillStyle = '#3ddc84'; ctx.fillRect(e.rx - w / 2, y, w * e.hp, 4);
    ctx.fillStyle = '#4fa8ff'; ctx.fillRect(e.rx - w / 2, y + 5, w * e.sh, 4);
    ctx.font = '600 13px system-ui, sans-serif'; ctx.textAlign = 'center';
    const label = e.k === 'p' ? e.name + ' [' + e.lvl + ']' : NPC[e.k].name;
    ctx.fillStyle = e.k === 'p' ? (e.id === myId ? '#bfe6ff' : '#a6ffc6') : '#ff9aa8';
    ctx.fillText(label, e.rx, y - 5);
  }

  function drawBase(t) {
    const b = CFG.base;
    ctx.save(); ctx.translate(b.x, b.y);
    ctx.strokeStyle = 'rgba(79,195,255,0.18)'; ctx.lineWidth = 3; ctx.setLineDash([24, 18]);
    ctx.beginPath(); ctx.arc(0, 0, b.safeR, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(79,195,255,0.04)'; ctx.beginPath(); ctx.arc(0, 0, b.safeR, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(t / 4000);
    ctx.strokeStyle = '#4fc3ff'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(0, 0, 110, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = '#16345e'; ctx.fillRect(30, -10, 70, 20);
      ctx.fillStyle = '#7fd8ff'; ctx.fillRect(100, -18, 26, 36);
    }
    ctx.fillStyle = '#1b3e70'; ctx.beginPath(); ctx.arc(0, 0, 38, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#bfeaff'; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#7fd8ff'; ctx.font = '700 16px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('ÜS İSTASYONU', b.x, b.y + 160);
  }

  // ---------- ana çizim döngüsü ----------
  let lastT = performance.now();
  function frame(t) {
    const dt = Math.min(0.1, (t - lastT) / 1000); lastT = t;
    const k = 1 - Math.exp(-dt * 12);
    for (const e of ents.values()) {
      e.moving = Math.hypot(e.x - e.rx, e.y - e.ry) > 2;
      e.rx += (e.x - e.rx) * k; e.ry += (e.y - e.ry) * k;
      let da = e.a - e.ra; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
      e.ra += da * k;
    }
    const mine = ents.get(myId);
    if (mine) { cam.x = mine.rx; cam.y = mine.ry; } else if (me) { cam.x += (me.x - cam.x) * k; cam.y += (me.y - cam.y) * k; }

    drawBackground();
    ctx.setTransform(DPR * scale, 0, 0, DPR * scale, DPR * (W / 2 - cam.x * scale), DPR * (H / 2 - cam.y * scale));

    // harita sınırı
    ctx.strokeStyle = 'rgba(255,80,100,0.5)'; ctx.lineWidth = 4; ctx.strokeRect(0, 0, CFG.mapW, CFG.mapH);
    drawBase(t);

    // kutular
    for (const [, x, y, rich] of boxes) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(t / 700);
      ctx.shadowColor = rich ? '#ff7ae0' : '#ffd25a'; ctx.shadowBlur = 16;
      ctx.fillStyle = rich ? '#ff7ae0' : '#ffd25a';
      ctx.fillRect(-10, -10, 20, 20);
      ctx.shadowBlur = 0; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.strokeRect(-10, -10, 20, 20);
      ctx.restore();
    }

    // hareket işareti
    if (moveMarker && me && me.attacking !== undefined) {
      const age = (t - moveMarker.t0) / 600;
      if (age < 1) {
        ctx.strokeStyle = 'rgba(120,220,255,' + (1 - age) + ')'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(moveMarker.x, moveMarker.y, 10 + age * 25, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // seçili hedef halkası
    const tgt = me && me.targetId != null ? ents.get(me.targetId) : null;
    if (tgt) {
      const r = (tgt.k === 'p' ? CFG.player.r : NPC[tgt.k].r) + 16;
      ctx.save(); ctx.translate(tgt.rx, tgt.ry); ctx.rotate(t / 600);
      ctx.strokeStyle = me.attacking ? '#ff4d5e' : '#ffd25a'; ctx.lineWidth = 2.5; ctx.setLineDash([12, 8]);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    // lazer menzili (saldırırken)
    if (mine && me && me.attacking) {
      ctx.strokeStyle = 'rgba(255,77,94,0.12)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(mine.rx, mine.ry, CFG.player.laserRange, 0, Math.PI * 2); ctx.stroke();
    }

    // gemiler
    for (const e of ents.values()) {
      ctx.save(); ctx.translate(e.rx, e.ry);
      if (e.k === 'p') { ctx.rotate(e.ra); shipPlayer(ctx, e.id === myId, e.moving, t); }
      else if (e.k === 'd') shipDrone(ctx, t + e.id * 97);
      else if (e.k === 'h') { ctx.rotate(e.ra); shipHunter(ctx, t); }
      else if (e.k === 'c') { ctx.rotate(e.ra); shipColossus(ctx, t); }
      ctx.restore();
      if (e.sh > 0.02 && t - (e.hitT || 0) < 250) {
        ctx.strokeStyle = 'rgba(100,180,255,0.6)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(e.rx, e.ry, (e.k === 'p' ? CFG.player.r : NPC[e.k].r) + 10, 0, Math.PI * 2); ctx.stroke();
      }
      drawBars(e, e.k === 'p' ? CFG.player.r : NPC[e.k].r);
    }

    // efektler
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i], age = (t - f.t0) / f.life;
      if (age >= 1) {
        if (f.k === 'rocket') boom(f.x2, f.y2, 14, t);
        fx.splice(i, 1); continue;
      }
      if (f.k === 'laser') {
        const A = ents.get(f.a), B = ents.get(f.b);
        const x1 = A ? A.rx : f.x1, y1 = A ? A.ry : f.y1, x2 = B ? B.rx : f.x2, y2 = B ? B.ry : f.y2;
        if (B && age < 0.1) B.hitT = t;
        const col = f.c ? '157,255,59' : '255,59,80';
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(' + col + ',' + (0.35 * (1 - age)) + ')'; ctx.lineWidth = 9;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,' + (1 - age) + ')'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      } else if (f.k === 'rocket') {
        const B = ents.get(f.b);
        if (B) { f.x2 = B.rx; f.y2 = B.ry; }
        const x = f.x1 + (f.x2 - f.x1) * age, y = f.y1 + (f.y2 - f.y1) * age;
        const a = Math.atan2(f.y2 - f.y1, f.x2 - f.x1);
        ctx.save(); ctx.translate(x, y); ctx.rotate(a);
        ctx.fillStyle = 'rgba(255,170,60,0.6)'; ctx.beginPath(); ctx.moveTo(-6, -3); ctx.lineTo(-26, 0); ctx.lineTo(-6, 3); ctx.fill();
        ctx.fillStyle = '#eee'; ctx.fillRect(-6, -2.5, 14, 5);
        ctx.restore();
        if (Math.random() < 0.6) fx.push({ k: 'pt', x, y, vx: 0, vy: 0, color: '#999', t0: t, life: 400, s: 3 });
      } else if (f.k === 'pt') {
        const s = (t - f.t0) / 1000;
        ctx.globalAlpha = 1 - age; ctx.fillStyle = f.color;
        ctx.fillRect(f.x + f.vx * s - f.s / 2, f.y + f.vy * s - f.s / 2, f.s, f.s);
        ctx.globalAlpha = 1;
      } else if (f.k === 'ring') {
        ctx.strokeStyle = 'rgba(255,220,150,' + (1 - age) + ')'; ctx.lineWidth = 4 * (1 - age) + 1;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.5 + age * 2.5), 0, Math.PI * 2); ctx.stroke();
      } else if (f.k === 'num') {
        ctx.globalAlpha = 1 - age * age;
        ctx.font = '800 ' + (f.mine ? 15 : 17) + 'px system-ui'; ctx.textAlign = 'center';
        ctx.fillStyle = f.mine ? '#ff6b7a' : '#fff';
        ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 3;
        ctx.strokeText(f.v, f.x, f.y - age * 40); ctx.fillText(f.v, f.x, f.y - age * 40);
        ctx.globalAlpha = 1;
      }
    }

    drawMinimap();
    requestAnimationFrame(frame);
  }

  function drawMinimap() {
    if (!playing || !me) return;
    const S = mm.width, sx = S / CFG.mapW, sy = S / CFG.mapH;
    mctx.clearRect(0, 0, S, S);
    mctx.fillStyle = 'rgba(79,195,255,0.18)';
    mctx.beginPath(); mctx.arc(CFG.base.x * sx, CFG.base.y * sy, CFG.base.safeR * sx, 0, Math.PI * 2); mctx.fill();
    mctx.fillStyle = '#4fc3ff'; mctx.fillRect(CFG.base.x * sx - 3, CFG.base.y * sy - 3, 6, 6);
    for (const e of ents.values()) {
      if (e.k === 'p') continue;
      mctx.fillStyle = e.k === 'c' ? '#c070ff' : e.k === 'h' ? '#ffa53a' : '#ff5470';
      mctx.fillRect(e.rx * sx - 1.5, e.ry * sy - 1.5, 3, 3);
    }
    mctx.fillStyle = '#3ddc84';
    for (const [x, y] of others) mctx.fillRect(x * sx - 2, y * sy - 2, 4, 4);
    const vw = (W / scale) * sx, vh = (H / scale) * sy;
    mctx.strokeStyle = 'rgba(255,255,255,0.35)'; mctx.lineWidth = 1;
    mctx.strokeRect(cam.x * sx - vw / 2, cam.y * sy - vh / 2, vw, vh);
    mctx.fillStyle = '#fff'; mctx.beginPath(); mctx.arc(me.x * sx, me.y * sy, 3.5, 0, Math.PI * 2); mctx.fill();
  }

  requestAnimationFrame(frame);
})();
