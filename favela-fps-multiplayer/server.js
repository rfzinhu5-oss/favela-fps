// FAVELA FPS — servidor multiplayer (Node.js + ws)
// Servidor autoritativo: vida, colete, munição, dinheiro, tiros (com compensação de lag) e rodadas.
// O movimento é do cliente, mas validado aqui (velocidade, paredes, limites do mapa).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const gz = new Map();
const { WebSocketServer } = require('ws');

const PORT = +process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const COLS = JSON.parse(fs.readFileSync(path.join(__dirname, 'map.json'), 'utf8')).map(([x0, x1, z0, z1, y0, y1]) => ({ x0, x1, z0, z1, y0, y1 }));

// ---------- regras (iguais às do cliente) ----------
const W = {
  pistol: { dmg: 26, rof: .2, mag: 12, res: 48, cost: 0, auto: 0, rl: 1.4 },
  smg: { dmg: 18, rof: .075, mag: 30, res: 90, cost: 1000, auto: 1, rl: 1.7 },
  rifle: { dmg: 32, rof: .1, mag: 25, res: 75, cost: 2500, auto: 1, rl: 2 },
  sniper: { dmg: 115, rof: 1.25, mag: 5, res: 15, cost: 4000, auto: 0, rl: 2.6 },
  shotgun: { dmg: 11, pel: 8, rof: .85, mag: 6, res: 24, cost: 1800, auto: 0, rl: 2.2 },
};
const WK = ['pistol', 'smg', 'rifle', 'sniper', 'shotgun']; // índice usado nos snapshots
const BUY_S = 15, LIVE_S = 100, END_S = 4, OVER_S = 12, WIN_SCORE = 13, TEAM_MAX = 5;
const START_MONEY = 800, KILL_BONUS = 300, WIN_BONUS = 3000, LOSE_BONUS = 1900, ARMOR_COST = 600;
const MAX_REWIND = 500, SNAP_MS = 50, TICK_MS = 25;

// ---------- física/colisão (cópia do cliente) ----------
const blocked = (x, z, fy, r = .3) => { for (const b of COLS) if (b.y1 > fy + .6 && b.y0 < fy + 1.7 && x + r > b.x0 && x - r < b.x1 && z + r > b.z0 && z - r < b.z1) return true; return false; };
function rb(o, d, b) { // raio x caixa -> distância (1e9 = não acertou)
  let a = 0, c = 1e9;
  const S = (p, v, lo, hi) => { if (Math.abs(v) < 1e-8) return p >= lo && p <= hi; let u = (lo - p) / v, w = (hi - p) / v; if (u > w) [u, w] = [w, u]; if (u > a) a = u; if (w < c) c = w; return a <= c; };
  return S(o.x, d.x, b.x0, b.x1) && S(o.y, d.y, b.y0, b.y1) && S(o.z, d.z, b.z0, b.z1) ? a : 1e9;
}
const wallT = (o, d) => { let t = 1e9; for (const b of COLS) { const v = rb(o, d, b); if (v < t) t = v; } return t; };

// ---------- util ----------
const now = () => Date.now();
const num = (v, lo, hi, def = 0) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def);
const r3 = v => Math.round(v * 1000) / 1000;
const clean = n => String(n || '').replace(/[<>&"'`\\]/g, '').trim().slice(0, 14) || 'Jogador';
const cleanRoom = n => String(n || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16) || 'sala1';
let NEXT_ID = 1;
const rooms = new Map();

function send(p, m) { if (p.ws.readyState === 1) p.ws.send(JSON.stringify(m)); }
function bcast(room, m, except) { const s = JSON.stringify(m); for (const p of room.players) if (p !== except && p.ws.readyState === 1) p.ws.send(s); }
const readyPlayers = room => room.players.filter(p => p.ready);
const teamPlayers = (room, t) => readyPlayers(room).filter(p => p.team === t);
const aliveCount = (room, t) => teamPlayers(room, t).filter(p => p.alive).length;

// ---------- sala ----------
function getRoom(code) {
  let r = rooms.get(code);
  if (!r) { r = { code, players: [], st: 'wait', end: 0, round: 0, score: [0, 0], waitSince: 0, lastSnap: 0 }; rooms.set(code, r); }
  return r;
}

function resetPlayerForRound(room, p) {
  if (p.fresh) { p.guns = [W[p.eq] && p.eq !== 'pistol' ? p.eq : null, 'pistol']; p.ar = 0; p.fresh = false; }
  else if (!p.alive) { p.guns = [null, 'pistol']; p.ar = 0; }
  p.alive = true; p.hp = 100; p.vy = 0; p.rlEnd = 0; p.nextShot = 0; p.go = false;
  p.cur = p.guns[0] ? 0 : 1; p.am = {};
  for (const k of p.guns) if (k) p.am[k] = { m: W[k].mag, r: W[k].res };
  const mates = teamPlayers(room, p.team); const slot = Math.max(0, mates.indexOf(p));
  p.x = -8 + 4 * (slot % 5); p.y = 0; p.z = p.team ? 41 : -41; p.yaw = p.team ? 0 : Math.PI; p.pitch = 0;
  p.hist = [{ t: now(), x: p.x, y: p.y, z: p.z }]; p.budget = 4; p.lastMv = now();
}

function pubPlayer(q) { return { id: q.id, name: q.name, av: q.av, ch: q.ch, team: q.team, alive: q.alive ? 1 : 0, hp: q.hp, x: r3(q.x), y: r3(q.y), z: r3(q.z), yaw: r3(q.yaw), w: Math.max(0, WK.indexOf(q.guns[q.cur])), k: q.kills, d: q.deaths }; }
function meState(p) { return { alive: p.alive ? 1 : 0, x: r3(p.x), y: r3(p.y), z: r3(p.z), yaw: r3(p.yaw), hp: p.hp, ar: p.ar, mo: p.mo, guns: p.guns, cur: p.cur, am: p.am }; }
function stateMsg(room, p) {
  return { t: 'i', st: room.st, tl: Math.max(0, Math.round((room.end - now()) / 1000)), round: room.round, score: room.score, p: readyPlayers(room).map(pubPlayer), me: meState(p) };
}
const sendRoster = room => bcast(room, { t: 'r', p: readyPlayers(room).map(pubPlayer) });

function setPhase(room, st, secs) { room.st = st; room.end = now() + secs * 1000; }

function startRound(room) {
  room.round++; setPhase(room, 'buy', BUY_S);
  for (const p of readyPlayers(room)) resetPlayerForRound(room, p);
  for (const p of readyPlayers(room)) send(p, stateMsg(room, p));
}
function enterWait(room) { // sem time adversário: todos ficam livres, sem dano
  setPhase(room, 'wait', 0); room.waitSince = 0;
  for (const p of readyPlayers(room)) { resetPlayerForRound(room, p); }
  for (const p of readyPlayers(room)) send(p, stateMsg(room, p));
}
function endRound(room, w) {
  setPhase(room, 'end', END_S); room.score[w]++;
  for (const p of readyPlayers(room)) p.mo += p.team === w ? WIN_BONUS : LOSE_BONUS;
  bcast(room, { t: 'e', w, score: room.score, win: WIN_BONUS, lose: LOSE_BONUS });
  for (const p of readyPlayers(room)) send(p, { t: 'me', mo: p.mo });
}
function checkEnd(room) {
  if (room.st !== 'live') return;
  const a = aliveCount(room, 0), b = aliveCount(room, 1);
  if (!a || !b) endRound(room, a ? 0 : 1);
}
function resetMatch(room) {
  room.score = [0, 0]; room.round = 0;
  for (const p of readyPlayers(room)) { p.mo = START_MONEY; p.kills = p.deaths = 0; p.guns = [null, 'pistol']; p.ar = 0; p.alive = false; p.fresh = false; }
}

function roomTick(room) {
  const t = now();
  for (const p of room.players) { // recarga
    if (p.rlEnd && t >= p.rlEnd) {
      p.rlEnd = 0; const k = p.guns[p.cur], a = k && p.am[k];
      if (a) { const n = Math.min(W[k].mag - a.m, a.r); a.m += n; a.r -= n; }
    }
  }
  const rp = readyPlayers(room), both = teamPlayers(room, 0).length && teamPlayers(room, 1).length;
  if (room.st === 'wait') {
    if (both) { if (!room.waitSince) room.waitSince = t; else if (t - room.waitSince > 2500) startRound(room); } else room.waitSince = 0;
  } else if (!both && room.st !== 'over') {
    enterWait(room);
  } else if (room.st === 'buy' && t >= room.end) {
    setPhase(room, 'live', LIVE_S); bcast(room, { t: 'ph', st: 'live', tl: LIVE_S });
  } else if (room.st === 'live' && t >= room.end) {
    const a = aliveCount(room, 0), b = aliveCount(room, 1); endRound(room, a > b ? 0 : 1);
  } else if (room.st === 'end' && t >= room.end) {
    if (Math.max(...room.score) >= WIN_SCORE) {
      setPhase(room, 'over', OVER_S); bcast(room, { t: 'o', w: room.score[0] >= WIN_SCORE ? 0 : 1, score: room.score });
    } else startRound(room);
  } else if (room.st === 'over' && t >= room.end) {
    resetMatch(room); startRound(room);
  }
}

function snapshot(room) {
  const ps = readyPlayers(room); if (ps.length < 2) return;
  const m = { t: 's', ts: now(), p: ps.map(q => [q.id, r3(q.x), r3(q.y), r3(q.z), r3(q.yaw), r3(q.pitch), Math.max(0, WK.indexOf(q.guns[q.cur])), (q.mv ? 1 : 0) | (q.ads ? 2 : 0) | (q.alive ? 4 : 0)]) };
  bcast(room, m);
}

// ---------- lag compensation ----------
function rewind(p, ts) {
  const h = p.hist; if (!h.length) return { x: p.x, y: p.y, z: p.z };
  if (ts >= h[h.length - 1].t) return h[h.length - 1];
  if (ts <= h[0].t) return h[0];
  for (let i = h.length - 1; i > 0; i--) {
    if (h[i - 1].t <= ts) { const a = h[i - 1], b = h[i], u = (ts - a.t) / Math.max(1, b.t - a.t); return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u }; }
  }
  return h[0];
}

// ---------- dano ----------
function hurt(room, v, s, dmg, head, wk) {
  const ab = Math.min(v.ar, dmg * .5); v.ar -= ab; dmg -= ab; v.hp -= dmg;
  send(v, { t: 'h', hp: Math.max(0, Math.round(v.hp)), ar: Math.round(v.ar), d: Math.round(dmg), x: r3(s.x), z: r3(s.z) });
  send(s, { t: 'hm', head: head ? 1 : 0 });
  if (v.hp <= 0) {
    v.alive = false; v.hp = 0; v.deaths++; s.kills++; s.mo += KILL_BONUS;
    bcast(room, { t: 'k', k: s.id, v: v.id, w: wk, h: head ? 1 : 0, ks: s.kills, vd: v.deaths });
    send(s, { t: 'me', mo: s.mo });
    checkEnd(room);
  }
}

function onShot(room, p, m) {
  if (!p.ready || !p.alive || room.st === 'end' || room.st === 'over' || room.st === 'buy') return;
  const k = p.guns[p.cur]; if (!k || m.w !== k) return;
  const w = W[k], a = p.am[k], t = now();
  if (p.rlEnd || !a || a.m <= 0) return;
  if (t < p.nextShot - 120) return;                     // cadência (com 120ms de folga p/ jitter)
  p.nextShot = Math.max(p.nextShot, t - 120) + w.rof * 1000;
  a.m--;
  let o = { x: p.x, y: p.y + 1.6, z: p.z };
  if (Array.isArray(m.o) && Math.hypot(num(m.o[0], -99, 99) - p.x, num(m.o[2], -99, 99) - p.z) < 3 && Math.abs(num(m.o[1], -9, 20) - o.y) < 1.5) o = { x: m.o[0], y: m.o[1], z: m.o[2] };
  const ts = Math.min(t, Math.max(num(m.ts, 0, 1e15, t), t - MAX_REWIND));
  const dirs = (Array.isArray(m.d) ? m.d : []).slice(0, w.pel || 1), ends = [], dmgBy = new Map();
  const foes = room.players.filter(q => q.ready && q.alive && q.team !== p.team);
  const pos = new Map(foes.map(q => [q, rewind(q, ts)]));
  for (const dd of dirs) {
    if (!Array.isArray(dd)) continue;
    let d = { x: num(dd[0], -1, 1), y: num(dd[1], -1, 1), z: num(dd[2], -1, 1) }; const L = Math.hypot(d.x, d.y, d.z); if (L < .5) continue; d.x /= L; d.y /= L; d.z /= L;
    let tw = wallT(o, d); if (d.y < -.001 && -o.y / d.y < tw) tw = -o.y / d.y;
    let best = Math.min(tw, 150), victim = null, vp = null;
    for (const q of foes) { const c = pos.get(q), tt = rb(o, d, { x0: c.x - .35, x1: c.x + .35, z0: c.z - .35, z1: c.z + .35, y0: c.y, y1: c.y + 1.8 }); if (tt < best) { best = tt; victim = q; vp = c; } }
    if (ends.length < 2) ends.push([r3(o.x + d.x * best), r3(o.y + d.y * best), r3(o.z + d.z * best)]);
    if (victim && room.st === 'live') {
      const head = o.y + d.y * best - vp.y > 1.45, dm = w.dmg * (head ? 2.5 : 1) * (w.pel && best > 14 ? .5 : 1);
      const e = dmgBy.get(victim) || { dmg: 0, head: false }; e.dmg += dm; e.head = e.head || head; dmgBy.set(victim, e);
    }
  }
  bcast(room, { t: 'f', id: p.id, w: k, o: [r3(o.x), r3(o.y), r3(o.z)], e: ends }, p);
  for (const [v, e] of dmgBy) if (v.alive) hurt(room, v, p, e.dmg, e.head, k);
}

function onMove(room, p, m) {
  if (!p.ready || !p.alive) return;
  const t = now(), dt = Math.min(.5, Math.max(.005, (t - p.lastMv) / 1000)); p.lastMv = t;
  p.budget = Math.min(6, p.budget + 9 * dt);
  const x = num(m.x, -45.5, 45.5, p.x), y = num(m.y, 0, 10, p.y), z = num(m.z, -45.5, 45.5, p.z), d = Math.hypot(x - p.x, z - p.z);
  if (d > p.budget || blocked(x, z, y)) { send(p, { t: 'fix', x: r3(p.x), y: r3(p.y), z: r3(p.z) }); return; }
  p.budget -= d; p.x = x; p.y = y; p.z = z; p.yaw = num(m.yaw, -1e4, 1e4, p.yaw); p.pitch = num(m.pitch, -1.6, 1.6, p.pitch);
  p.mv = m.mv ? 1 : 0; p.ads = m.ads ? 1 : 0;
  p.hist.push({ t, x, y, z }); while (p.hist.length > 2 && t - p.hist[0].t > 1200) p.hist.shift();
}

function onMessage(room, p, m) {
  switch (m.t) {
    case 'm': onMove(room, p, m); break;
    case 's': onShot(room, p, m); break;
    case 'rl': {
      if (!p.alive || p.rlEnd) break; const k = p.guns[p.cur], a = k && p.am[k];
      if (!a || a.m >= W[k].mag || a.r <= 0) break; p.rlEnd = now() + W[k].rl * 1000 - 150; break;
    }
    case 'sw': {
      const i = m.i === 0 ? 0 : 1; if (p.alive && p.guns[i] && room.st !== 'end') { p.cur = i; p.rlEnd = 0; } break;
    }
    case 'buy': {
      if (!p.alive || room.st !== 'buy') break;
      if (m.k === 'armor') { if (p.mo >= ARMOR_COST && p.ar < 50) { p.mo -= ARMOR_COST; p.ar = 50; } }
      else if (W[m.k] && m.k !== 'pistol' && p.mo >= W[m.k].cost) { p.mo -= W[m.k].cost; p.guns[0] = m.k; p.am[m.k] = { m: W[m.k].mag, r: W[m.k].res }; p.cur = 0; p.rlEnd = 0; }
      else break;
      send(p, { t: 'me', mo: p.mo, ar: p.ar, guns: p.guns, cur: p.cur, am: p.am }); break;
    }
    case 'go': {
      if (room.st !== 'buy') break; p.go = true;
      if (readyPlayers(room).filter(q => q.alive).every(q => q.go)) room.end = Math.min(room.end, now() + 3000); break;
    }
    case 'ready': {
      if (p.ready) break;
      p.ch = Math.max(0, Math.min(63, m.ch | 0)); p.eq = typeof m.eq === 'string' ? m.eq : null;
      p.ready = true; p.fresh = true; p.alive = false;
      if (room.st === 'wait' || room.st === 'buy') resetPlayerForRound(room, p);
      send(p, stateMsg(room, p)); sendRoster(room);
      bcast(room, { t: 'c', m: p.name + ' entrou no jogo' }, p); break;
    }
    case 'ping': send(p, { t: 'pg', c: m.c }); break;
  }
}

function removePlayer(room, p) {
  const i = room.players.indexOf(p); if (i < 0) return; room.players.splice(i, 1);
  if (!room.players.length) { rooms.delete(room.code); return; }
  if (p.ready) { bcast(room, { t: 'L', id: p.id }); bcast(room, { t: 'c', m: p.name + ' saiu' }); checkEnd(room); }
}

// ---------- HTTP + WebSocket ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/health') { res.writeHead(200); return res.end('ok'); }
  let f = path.normalize(decodeURIComponent(u.pathname)).replace(/^([/\\]|\.\.)+/, ''); if (!f || f.endsWith(path.sep)) f += 'index.html';
  const full = path.join(PUBLIC, f);
  if (!full.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(full, (e, d) => {
    if (e) { res.writeHead(404); return res.end('404'); }
    const h = { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
    if (/\bgzip\b/.test(req.headers['accept-encoding'] || '') && d.length > 4096) { // o index.html tem ~5 MB: comprime uma vez e guarda em cache
      const c = gz.get(full); if (!c || c.src !== d.length) gz.set(full, { src: d.length, buf: zlib.gzipSync(d, { level: 6 }) });
      h['Content-Encoding'] = 'gzip'; res.writeHead(200, h); return res.end(gz.get(full).buf);
    }
    res.writeHead(200, h); res.end(d);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', (ws, req) => {
  const u = new URL(req.url, 'http://x'), code = cleanRoom(u.searchParams.get('room')), room = getRoom(code);
  if (room.players.length >= TEAM_MAX * 2) { ws.send(JSON.stringify({ t: 'err', m: 'Sala cheia' })); return ws.close(); }
  const want = u.searchParams.get('team'), cnt = [0, 1].map(t => room.players.filter(q => q.team === t).length);
  let team = want === '0' ? 0 : want === '1' ? 1 : (cnt[0] <= cnt[1] ? 0 : 1);
  if (cnt[team] >= TEAM_MAX) team = 1 - team;
  const p = { id: NEXT_ID++, ws, name: clean(u.searchParams.get('name')), av: Math.max(0, Math.min(3, +u.searchParams.get('av') | 0)), team, ch: 0, ready: false, alive: false, fresh: false,
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vy: 0, hp: 100, ar: 0, mo: START_MONEY, kills: 0, deaths: 0, guns: [null, 'pistol'], cur: 1, am: {}, rlEnd: 0, nextShot: 0, go: false,
    hist: [], budget: 4, lastMv: now(), mv: 0, ads: 0, eq: null, msgs: 0, msgT: now() };
  room.players.push(p);
  send(p, { t: 'hello', id: p.id, team, room: code });
  ws.on('message', data => {
    const t = now(); if (t - p.msgT > 1000) { p.msgT = t; p.msgs = 0; } if (++p.msgs > 150) return ws.terminate();
    let m; try { m = JSON.parse(data.toString()); } catch { return; }
    if (m && typeof m.t === 'string') onMessage(room, p, m);
  });
  ws.on('close', () => removePlayer(room, p));
  ws.on('error', () => {});
});

setInterval(() => { for (const r of rooms.values()) roomTick(r); }, TICK_MS);
setInterval(() => { for (const r of rooms.values()) snapshot(r); }, SNAP_MS);
setInterval(() => { for (const ws of wss.clients) { if (ws.dead) { ws.terminate(); continue; } ws.dead = true; try { ws.ping(); } catch {} } }, 15000);
wss.on('connection', ws => { ws.dead = false; ws.on('pong', () => { ws.dead = false; }); ws.on('message', () => { ws.dead = false; }); });

if (require.main === module) server.listen(PORT, () => console.log(`FAVELA FPS multiplayer em http://localhost:${PORT}  (salas: ws://host:${PORT}/ws?room=CODIGO)`));
module.exports = { server, rooms, COLS, wallT, rb };
