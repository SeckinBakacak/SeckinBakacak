/*
 * Nebula Avcıları - ortak oyun motoru
 * Bu dosya hem sunucuda (Node.js) hem tarayıcıda (çevrimdışı mod) çalışır.
 * Sunucu otoriterdir: istemci sadece "nereye gitmek / neye saldırmak istiyorum" der.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CFG = {
    mapW: 6000,
    mapH: 6000,
    base: { x: 700, y: 700, safeR: 700 },
    tickRate: 20,
    viewRange: 1800,
    player: {
      hp: 4000, shield: 2000, speed: 320,
      laserMin: 90, laserMax: 160, laserRange: 650, laserRate: 1.0,
      rocketDmg: 900, rocketRange: 750, rocketCd: 3, r: 26,
    },
    npc: {
      drone:    { code: 'd', name: 'Kıvılcım', hp: 800,   shield: 300,   dmg: [25, 50],   speed: 150, range: 400, rate: 1.0, aggro: 0,   credits: 300,  kristal: 0,  xp: 300,   r: 22, count: 45, minDist: 900 },
      hunter:   { code: 'h', name: 'Avcı',     hp: 3500,  shield: 1500,  dmg: [120, 200], speed: 130, range: 450, rate: 1.0, aggro: 380, credits: 1400, kristal: 1,  xp: 1500,  r: 30, count: 18, minDist: 1800 },
      colossus: { code: 'c', name: 'Kolos',    hp: 28000, shield: 18000, dmg: [350, 550], speed: 90,  range: 550, rate: 0.8, aggro: 500, credits: 9000, kristal: 12, xp: 12000, r: 60, count: 3,  minDist: 3500 },
    },
    boxCount: 40,
    upgrades: {
      laser:  { name: 'Lazer',     base: 800, max: 10, desc: 'Lazer hasarı +%15' },
      shield: { name: 'Kalkan',    base: 700, max: 10, desc: 'Maks. kalkan +%15' },
      hull:   { name: 'Gövde',     base: 700, max: 10, desc: 'Maks. can +%15' },
      speed:  { name: 'Motor',     base: 900, max: 10, desc: 'Hız +%4' },
      rocket: { name: 'Roket',     base: 1000, max: 10, desc: 'Roket hasarı +%20' },
    },
  };

  // ---------- yardımcılar ----------
  const rand = (a, b) => a + Math.random() * (b - a);
  const randInt = (a, b) => Math.floor(rand(a, b + 1));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const inSafe = (e) => Math.hypot(e.x - CFG.base.x, e.y - CFG.base.y) < CFG.base.safeR;
  const num = (v) => typeof v === 'number' && Number.isFinite(v);

  function xpForLevel(l) { return 1000 * l * l; } // seviye l'den l+1'e geçmek için gereken toplam XP
  function upgradeCost(stat, lvl) {
    const u = CFG.upgrades[stat];
    return { credits: u.base * (lvl + 1) * (lvl + 1), kristal: lvl >= 5 ? (lvl - 4) * 10 : 0 };
  }

  function randomPointAway(minDist) {
    for (let i = 0; i < 50; i++) {
      const p = { x: rand(100, CFG.mapW - 100), y: rand(100, CFG.mapH - 100) };
      if (Math.hypot(p.x - CFG.base.x, p.y - CFG.base.y) >= minDist) return p;
    }
    return { x: CFG.mapW - 300, y: CFG.mapH - 300 };
  }

  function defaultSave() {
    return { credits: 2000, kristal: 0, xp: 0, level: 1, up: { laser: 0, shield: 0, hull: 0, speed: 0, rocket: 0 } };
  }

  class World {
    constructor() {
      this.players = new Map();
      this.npcs = new Map();
      this.boxes = new Map();
      this.nextId = 1;
      this.time = 0;
      this.events = [];
      this.privates = [];
      this.respawnQueue = [];
      for (const type of Object.keys(CFG.npc)) for (let i = 0; i < CFG.npc[type].count; i++) this.spawnNpc(type);
      for (let i = 0; i < CFG.boxCount; i++) this.spawnBox();
    }

    newId() { return this.nextId++; }
    entity(id) { return this.players.get(id) || this.npcs.get(id) || null; }
    tell(to, msg) { this.privates.push({ to, msg }); }

    spawnNpc(type) {
      const d = CFG.npc[type];
      const p = randomPointAway(d.minDist);
      const n = {
        id: this.newId(), kind: 'npc', type, x: p.x, y: p.y, angle: rand(0, Math.PI * 2),
        hp: d.hp, maxHp: d.hp, shield: d.shield, maxShield: d.shield,
        wx: p.x, wy: p.y, aggro: null, cd: 0, lastHit: -99, r: d.r,
      };
      this.npcs.set(n.id, n);
      return n;
    }

    spawnBox(x, y, rich) {
      const p = x === undefined ? randomPointAway(500) : { x, y };
      const b = { id: this.newId(), x: p.x, y: p.y, rich: !!rich };
      this.boxes.set(b.id, b);
      return b;
    }

    // ---------- oyuncular ----------
    addPlayer(name, save) {
      const s = Object.assign(defaultSave(), save || {});
      s.up = Object.assign(defaultSave().up, (save && save.up) || {});
      const p = {
        id: this.newId(), kind: 'player', name,
        x: CFG.base.x + rand(-150, 150), y: CFG.base.y + rand(-150, 150), angle: 0,
        tx: null, ty: null,
        credits: s.credits, kristal: s.kristal, xp: s.xp, level: s.level, up: s.up,
        targetId: null, attacking: false, laserCd: 0, rocketCd: 0, lastHit: -99,
        dead: false, kills: 0, r: CFG.player.r,
      };
      this.recalc(p);
      p.hp = p.maxHp; p.shield = p.maxShield;
      this.players.set(p.id, p);
      return p;
    }

    removePlayer(id) {
      const p = this.players.get(id);
      if (!p) return null;
      this.players.delete(id);
      this.clearRefs(id);
      return this.saveOf(p);
    }

    saveOf(p) {
      return { credits: p.credits, kristal: p.kristal, xp: p.xp, level: p.level, up: Object.assign({}, p.up) };
    }

    recalc(p) {
      const lv = 1 + 0.03 * (p.level - 1);
      p.maxHp = Math.round(CFG.player.hp * (1 + 0.15 * p.up.hull) * lv);
      p.maxShield = Math.round(CFG.player.shield * (1 + 0.15 * p.up.shield) * lv);
      p.speed = CFG.player.speed * (1 + 0.04 * p.up.speed);
      p.dmgMul = (1 + 0.15 * p.up.laser) * lv;
      p.rocketDmg = Math.round(CFG.player.rocketDmg * (1 + 0.2 * p.up.rocket) * lv);
      if (p.hp > p.maxHp) p.hp = p.maxHp;
      if (p.shield > p.maxShield) p.shield = p.maxShield;
    }

    canAttack(a, t) {
      if (!t || t === a) return false;
      if (t.kind === 'player') {
        if (t.dead) return false;
        if (inSafe(a) || inSafe(t)) return false;
      }
      return true;
    }

    input(pid, m) {
      const p = this.players.get(pid);
      if (!p || !m || typeof m !== 'object') return;
      if (m.t === 'respawn') { if (p.dead) this.respawn(p); return; }
      if (p.dead) return;
      switch (m.t) {
        case 'move':
          if (num(m.x) && num(m.y)) { p.tx = clamp(m.x, 0, CFG.mapW); p.ty = clamp(m.y, 0, CFG.mapH); }
          break;
        case 'target': {
          const t = m.id == null ? null : this.entity(m.id);
          if (!t || t === p) { p.targetId = null; p.attacking = false; }
          else if (p.targetId !== t.id) { p.targetId = t.id; p.attacking = false; }
          break;
        }
        case 'attack':
          p.attacking = !!m.on && p.targetId != null;
          break;
        case 'rocket': {
          const t = this.entity(p.targetId);
          if (!t || p.rocketCd > 0) break;
          if (!this.canAttack(p, t)) { this.tell(p.id, { t: 'note', text: 'Güvenli bölgede saldırı yok' }); break; }
          if (dist(p, t) > CFG.player.rocketRange) { this.tell(p.id, { t: 'note', text: 'Hedef menzil dışında' }); break; }
          p.rocketCd = CFG.player.rocketCd;
          this.events.push({ k: 'rocket', x1: p.x, y1: p.y, x2: t.x, y2: t.y, b: t.id });
          this.damage(t, Math.round(p.rocketDmg * rand(0.9, 1.1)), p);
          break;
        }
        case 'upgrade': {
          const u = CFG.upgrades[m.stat];
          if (!u) break;
          const lvl = p.up[m.stat] || 0;
          if (lvl >= u.max) { this.tell(p.id, { t: 'note', text: u.name + ' zaten maksimum' }); break; }
          const c = upgradeCost(m.stat, lvl);
          if (p.credits < c.credits || p.kristal < c.kristal) { this.tell(p.id, { t: 'note', text: 'Yetersiz bakiye' }); break; }
          p.credits -= c.credits; p.kristal -= c.kristal; p.up[m.stat] = lvl + 1;
          const hpF = p.hp / p.maxHp, shF = p.shield / p.maxShield;
          this.recalc(p);
          p.hp = Math.round(p.maxHp * hpF); p.shield = Math.round(p.maxShield * shF);
          this.tell(p.id, { t: 'note', text: u.name + ' seviye ' + (lvl + 1) + '!' });
          break;
        }
      }
    }

    respawn(p) {
      p.dead = false;
      p.x = CFG.base.x + rand(-150, 150); p.y = CFG.base.y + rand(-150, 150);
      p.tx = p.ty = null; p.hp = p.maxHp; p.shield = p.maxShield;
      p.targetId = null; p.attacking = false;
    }

    // ---------- hasar ----------
    damage(t, amount, attacker) {
      if (t.kind === 'player' && t.dead) return;
      let toShield = 0;
      if (t.shield > 0) { toShield = Math.min(t.shield, Math.round(amount * 0.8)); t.shield -= toShield; }
      const toHp = amount - toShield;
      t.hp -= toHp;
      t.lastHit = this.time;
      this.events.push({ k: 'dmg', x: t.x, y: t.y, v: amount, id: t.id });
      if (t.kind === 'npc' && attacker) t.aggro = attacker.id;
      if (t.hp <= 0) this.kill(t, attacker);
    }

    giveXp(p, xp) {
      p.xp += xp;
      let up = false;
      while (p.xp >= xpForLevel(p.level)) { p.level++; up = true; }
      if (up) {
        this.recalc(p);
        p.hp = p.maxHp; p.shield = p.maxShield;
        this.tell(p.id, { t: 'note', text: 'SEVİYE ATLADIN! Seviye ' + p.level, big: true });
      }
    }

    kill(t, killer) {
      this.events.push({ k: 'boom', x: t.x, y: t.y, r: t.r });
      if (t.kind === 'npc') {
        const d = CFG.npc[t.type];
        this.npcs.delete(t.id);
        this.respawnQueue.push({ type: t.type, at: this.time + rand(6, 14) });
        if (killer && killer.kind === 'player') {
          killer.credits += d.credits; killer.kristal += d.kristal; killer.kills++;
          this.tell(killer.id, { t: 'loot', text: d.name + ' yok edildi: +' + d.credits + ' kredi' + (d.kristal ? ', +' + d.kristal + ' kristal' : '') + ', +' + d.xp + ' XP' });
          this.giveXp(killer, d.xp);
        }
        if (Math.random() < 0.35) this.spawnBox(t.x, t.y, t.type !== 'drone');
      } else {
        t.dead = true; t.attacking = false; t.targetId = null; t.tx = t.ty = null;
        if (killer && killer.kind === 'player') {
          const kr = 2 * t.level;
          killer.kristal += kr; killer.kills++;
          this.tell(killer.id, { t: 'loot', text: t.name + ' yok edildi: +' + kr + ' kristal' });
          this.giveXp(killer, 500 * t.level);
        }
        const by = killer ? (killer.kind === 'player' ? killer.name : CFG.npc[killer.type].name) : 'uzay';
        this.tell(t.id, { t: 'dead', by });
      }
      this.clearRefs(t.id);
    }

    clearRefs(id) {
      for (const p of this.players.values()) if (p.targetId === id) { p.targetId = null; p.attacking = false; }
      for (const n of this.npcs.values()) if (n.aggro === id) n.aggro = null;
    }

    // ---------- simülasyon ----------
    step(dt) {
      this.time += dt;

      for (const p of this.players.values()) {
        if (p.dead) continue;
        // hareket
        if (p.tx != null) {
          const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy);
          const s = p.speed * dt;
          if (d <= s) { p.x = p.tx; p.y = p.ty; p.tx = p.ty = null; }
          else { p.x += (dx / d) * s; p.y += (dy / d) * s; p.angle = Math.atan2(dy, dx); }
        }
        // onarım
        if (inSafe(p)) {
          p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.15 * dt);
          p.shield = Math.min(p.maxShield, p.shield + p.maxShield * 0.25 * dt);
        } else if (this.time - p.lastHit > 5) {
          p.shield = Math.min(p.maxShield, p.shield + p.maxShield * 0.05 * dt);
          p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.01 * dt);
        }
        // kutu toplama
        for (const b of this.boxes.values()) {
          if (Math.hypot(b.x - p.x, b.y - p.y) < 45) {
            this.boxes.delete(b.id);
            let text;
            if (Math.random() < (b.rich ? 0.5 : 0.2)) {
              const k = b.rich ? randInt(3, 15) : randInt(1, 5); p.kristal += k; text = '+' + k + ' kristal';
            } else {
              const c = b.rich ? randInt(800, 3000) : randInt(100, 900); p.credits += c; text = '+' + c + ' kredi';
            }
            this.events.push({ k: 'pick', x: b.x, y: b.y });
            this.tell(p.id, { t: 'loot', text: 'Kutu: ' + text });
          }
        }
        // savaş
        p.laserCd -= dt; p.rocketCd = Math.max(0, p.rocketCd - dt);
        const t = this.entity(p.targetId);
        if (p.targetId != null && !t) { p.targetId = null; p.attacking = false; }
        if (t && p.attacking) {
          const d = dist(p, t);
          if (d <= CFG.player.laserRange * 1.2) p.angle = Math.atan2(t.y - p.y, t.x - p.x);
          if (p.laserCd <= 0 && d <= CFG.player.laserRange && this.canAttack(p, t)) {
            p.laserCd = CFG.player.laserRate;
            this.events.push({ k: 'laser', x1: p.x, y1: p.y, x2: t.x, y2: t.y, a: p.id, b: t.id, c: 0 });
            this.damage(t, Math.round(rand(CFG.player.laserMin, CFG.player.laserMax) * p.dmgMul), p);
          }
        }
      }

      for (const n of this.npcs.values()) this.stepNpc(n, dt);

      // yeniden doğma
      for (let i = this.respawnQueue.length - 1; i >= 0; i--) {
        if (this.respawnQueue[i].at <= this.time) { this.spawnNpc(this.respawnQueue[i].type); this.respawnQueue.splice(i, 1); }
      }
      if (this.boxes.size < CFG.boxCount && Math.random() < dt * 0.5) this.spawnBox();
    }

    stepNpc(n, dt) {
      const d = CFG.npc[n.type];
      n.cd -= dt;
      if (this.time - n.lastHit > 8) n.shield = Math.min(n.maxShield, n.shield + n.maxShield * 0.05 * dt);

      let target = n.aggro != null ? this.players.get(n.aggro) : null;
      if (target && (target.dead || inSafe(target) || dist(n, target) > 1400)) { n.aggro = null; target = null; }
      if (!target && d.aggro > 0) {
        for (const p of this.players.values()) {
          if (!p.dead && !inSafe(p) && dist(n, p) < d.aggro) { n.aggro = p.id; target = p; break; }
        }
      }

      let gx, gy, spd = d.speed;
      if (target) {
        const dd = dist(n, target);
        const a = Math.atan2(n.y - target.y, n.x - target.x) + 0.6 * dt; // hedefin etrafında dön
        const orbit = d.range * 0.6;
        gx = target.x + Math.cos(a) * orbit; gy = target.y + Math.sin(a) * orbit;
        if (dd > d.range) spd *= 1.4;
        n.angle = Math.atan2(target.y - n.y, target.x - n.x);
        if (n.cd <= 0 && dd <= d.range) {
          n.cd = 1 / d.rate;
          this.events.push({ k: 'laser', x1: n.x, y1: n.y, x2: target.x, y2: target.y, a: n.id, b: target.id, c: 1 });
          this.damage(target, randInt(d.dmg[0], d.dmg[1]), n);
        }
      } else {
        if (Math.hypot(n.wx - n.x, n.wy - n.y) < 20 || Math.random() < dt * 0.05) {
          const p = { x: clamp(n.x + rand(-600, 600), 50, CFG.mapW - 50), y: clamp(n.y + rand(-600, 600), 50, CFG.mapH - 50) };
          if (Math.hypot(p.x - CFG.base.x, p.y - CFG.base.y) > CFG.base.safeR + 100) { n.wx = p.x; n.wy = p.y; }
        }
        gx = n.wx; gy = n.wy; spd *= 0.5;
      }
      const dx = gx - n.x, dy = gy - n.y, dd = Math.hypot(dx, dy);
      if (dd > 1) {
        const s = Math.min(dd, spd * dt);
        const nx = n.x + (dx / dd) * s, ny = n.y + (dy / dd) * s;
        // NPC'ler güvenli bölgeye giremez
        if (Math.hypot(nx - CFG.base.x, ny - CFG.base.y) >= CFG.base.safeR) { n.x = nx; n.y = ny; }
        if (!target) n.angle = Math.atan2(dy, dx);
      }
    }

    // ---------- istemciye gönderilecek görüntü ----------
    snapshot(pid) {
      const p = this.players.get(pid);
      if (!p) return null;
      const R = CFG.viewRange, R2 = R * R;
      const near = (x, y) => (x - p.x) * (x - p.x) + (y - p.y) * (y - p.y) < R2;
      const e = [];
      for (const o of this.players.values()) {
        if (o.dead || !near(o.x, o.y)) continue;
        e.push([o.id, 'p', Math.round(o.x), Math.round(o.y), +o.angle.toFixed(2), +(o.hp / o.maxHp).toFixed(3), +(o.shield / o.maxShield).toFixed(3), o.name, o.level]);
      }
      for (const n of this.npcs.values()) {
        if (!near(n.x, n.y)) continue;
        e.push([n.id, CFG.npc[n.type].code, Math.round(n.x), Math.round(n.y), +n.angle.toFixed(2), +(n.hp / n.maxHp).toFixed(3), +(n.shield / n.maxShield).toFixed(3)]);
      }
      const b = [];
      for (const x of this.boxes.values()) if (near(x.x, x.y)) b.push([x.id, Math.round(x.x), Math.round(x.y), x.rich ? 1 : 0]);
      const ev = [];
      for (const v of this.events) if (near(v.x1 !== undefined ? v.x1 : v.x, v.y1 !== undefined ? v.y1 : v.y) || (v.x2 !== undefined && near(v.x2, v.y2))) ev.push(v);
      const mm = [];
      for (const o of this.players.values()) if (o !== p && !o.dead) mm.push([Math.round(o.x), Math.round(o.y)]);
      return {
        t: +this.time.toFixed(2),
        you: {
          id: p.id, name: p.name, x: Math.round(p.x), y: Math.round(p.y), dead: p.dead,
          hp: Math.round(p.hp), maxHp: p.maxHp, shield: Math.round(p.shield), maxShield: p.maxShield,
          credits: p.credits, kristal: p.kristal, xp: p.xp, level: p.level,
          prevXp: p.level > 1 ? xpForLevel(p.level - 1) : 0, nextXp: xpForLevel(p.level),
          up: p.up, targetId: p.targetId, attacking: p.attacking, rocketCd: +p.rocketCd.toFixed(1),
          safe: inSafe(p), kills: p.kills,
        },
        e, b, ev, mm,
      };
    }

    clearEvents() { this.events.length = 0; this.privates.length = 0; }
  }

  return { CFG, World, upgradeCost, xpForLevel, defaultSave };
});
