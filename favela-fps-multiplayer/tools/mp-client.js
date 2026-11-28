// ===== MULTIPLAYER (camada de rede do cliente) — injetado antes do script principal =====
const MP = (() => {
  const WK = ['pistol', 'smg', 'rifle', 'sniper', 'shotgun'], INTERP = 100, KEY = 'favelaFPS.mp';
  const M = { on: 0, pending: 0, ws: null, id: 0, off: null, lastSend: 0, ping: 0, sbOn: 0 };
  const $$ = id => document.getElementById(id);
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })();
  const nowS = () => Date.now() + (M.off || 0);
  const wsUrl = (host, q) => {
    host = host.trim().replace(/^http/i, 'ws').replace(/\/+$/, '');
    if (!/^wss?:\/\//i.test(host)) host = (location.protocol === 'https:' ? 'wss://' : 'ws://') + host;
    return host + '/ws?' + q;
  };
  M.send = m => { if (M.ws && M.ws.readyState === 1) M.ws.send(JSON.stringify(m)); };
  const bot = id => bots.find(b => b.id === id);

  M.connect = (host, room, team) => {
    M.leave(); const st = $$('mpst');
    try { localStorage.setItem(KEY, JSON.stringify({ host, room, team })); } catch (e) {}
    st.textContent = 'Conectando...';
    refreshProfile();
    const q = new URLSearchParams({ room, team, name: SV.name, av: SV.av }).toString();
    let ws; try { ws = new WebSocket(wsUrl(host, q)); } catch (e) { st.textContent = 'Endereço inválido'; return; }
    M.ws = ws; let opened = 0;
    ws.onopen = () => { opened = 1; };
    ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } M.msg(m); };
    ws.onerror = () => { st.textContent = 'Não foi possível conectar ao servidor'; };
    ws.onclose = () => {
      if (M.ws !== ws) return;
      const was = M.on || M.pending; M.cleanup();
      if (was) { toMenu(); show('mp'); }
      st.textContent = opened ? 'Conexão encerrada' : 'Não foi possível conectar ao servidor';
    };
  };

  M.cleanup = () => {
    M.on = 0; M.pending = 0; M.ws = null; M.off = null;
    for (const b of bots) if (b.net) scene.remove(b.g);
    bots.length = 0; $$('sbd').style.display = 'none';
  };
  M.leave = () => { const ws = M.ws; if (ws) { M.ws = null; try { ws.close(); } catch (e) {} } if (M.on || M.pending) M.cleanup(); };

  M.start = team => {
    M.pending = 0; M.on = 1;
    $$('mbg').style.display = 'none'; G.team = team; G.round = 0; G.score = [0, 0]; G.st = 'wait'; G.t = 0;
    P.mo = 800; P.kills = 0; P.guns = [null, 'pistol']; P.alive = 0; P.cur = 1;
    for (const b of bots) scene.remove(b.g); bots.length = 0;
    for (const b of M.pendingRoster || []) M.addBot(b); M.pendingRoster = null;
    const me = CHARS[SV.ch]; GM.h.color.set(me.glove); GM.s.color.set(me.sleeve);
    $$('end').classList.remove('on'); $$('menu').classList.remove('on'); $$('team').classList.remove('on'); $$('mp').classList.remove('on');
    $$('hud').style.display = 'block'; $$('chat').innerHTML = '';
    $$('ban').innerHTML = '<span style="font-size:40px">CONECTADO — AGUARDANDO O SERVIDOR...</span>';
    const eq = SV.eq && SV.own.includes(SV.eq) ? SV.eq : null;
    M.send({ t: 'ready', ch: SV.ch, eq });
  };

  M.addBot = q => {
    if (q.id === M.id || bot(q.id)) return bot(q.id);
    let g; const ci = CMESH[q.ch] ? q.ch : 0;
    try { g = mkBody(q.team, ci); } catch (e) { console.warn('modelo falhou', e); g = mkChar(q.team); }
    scene.add(g);
    const b = { net: 1, id: q.id, name: q.name, team: q.team, i: 0, g, x: q.x || 0, y: q.y || 0, z: q.z || 0, vy: 0, yaw: (q.yaw || 0) + Math.PI, hp: 100, ar: 0, alive: !!q.alive, w: WK[q.w | 0] || 'pistol', m: 0, rl: 0, cd: 0, dy: 0, px2: q.x || 0, pz2: q.z || 0, wk: 0, buf: [], kills: q.k | 0, deaths: q.d | 0 };
    g.visible = b.alive; botGun(b); b.wShown = b.w; bots.push(b); return b;
  };

  M.msg = m => {
    switch (m.t) {
      case 'hello': M.id = m.id; G.team = m.team; M.pending = 1; M.pendingRoster = null; $$('mpst').textContent = ''; openSelect(m.team); break;
      case 'err': $$('mpst').textContent = m.m; break;
      case 'i': M.state(m); break;
      case 'r': M.roster(m.p); break;
      case 's': M.snap(m); break;
      case 'ph': G.st = m.st; G.t = m.tl; $$('buy').classList.remove('on'); $$('ban').textContent = ''; break;
      case 'f': M.fire(m); break;
      case 'h': M.hit(m); break;
      case 'hm': $$('hm').style.opacity = 1; $$('hm').style.borderColor = m.head ? '#f33' : '#fff'; setTimeout(() => $$('hm').style.opacity = 0, 90); snd(m.head ? 3500 : 2500, .05, .3); break;
      case 'k': M.kill(m); break;
      case 'e': M.endRound(m); break;
      case 'o': M.over(m); break;
      case 'me': M.me(m); break;
      case 'fix': P.x = m.x; P.y = m.y; P.z = m.z; P.vy = 0; P.vx = P.vz = 0; break;
      case 'L': { const b = bot(m.id); if (b) { scene.remove(b.g); bots.splice(bots.indexOf(b), 1); } break; }
      case 'c': chat(m.m); break;
      case 'pg': M.ping = Date.now() - m.c; break;
    }
  };

  M.roster = list => {
    if (!M.on) { M.pendingRoster = list.filter(q => q.id !== M.id); return; }
    const ids = new Set(list.map(q => q.id));
    for (const b of bots.slice()) if (b.net && !ids.has(b.id)) { scene.remove(b.g); bots.splice(bots.indexOf(b), 1); }
    for (const q of list) { if (q.id === M.id) continue; const b = bot(q.id) || M.addBot(q); b.name = q.name; b.kills = q.k | 0; b.deaths = q.d | 0; }
  };

  M.state = m => { // estado completo: entrada na sala, início de rodada, volta de espera
    if (!M.on) { M.pendingRoster = m.p.filter(q => q.id !== M.id); return; }
    const first = G.round !== m.round || G.st !== m.st;
    G.st = m.st; G.t = m.tl; G.round = m.round; G.score = m.score.slice();
    M.roster(m.p);
    for (const q of m.p) {
      if (q.id === M.id) continue; const b = bot(q.id); if (!b) continue;
      b.alive = !!q.alive; b.hp = q.hp; b.team = q.team; b.w = WK[q.w | 0] || 'pistol'; b.dy = 0; b.g.visible = b.alive; b.g.rotation.x = 0;
      b.x = q.x; b.y = q.y; b.z = q.z; b.yaw = q.yaw + Math.PI; b.px2 = q.x; b.pz2 = q.z; b.buf = [{ t: nowS(), x: q.x, y: q.y, z: q.z, yaw: q.yaw }];
    }
    const me = m.me; stopReload();
    P.alive = me.alive; P.hp = me.hp; P.ar = me.ar; P.mo = me.mo; P.guns = me.guns; P.cur = me.cur; P.am = me.am;
    P.x = me.x; P.y = me.y; P.z = me.z; P.yaw = me.yaw; P.pitch = 0; P.vx = P.vz = P.vy = 0; P.rl = 0; P.cd = 0; P.ads = 0; P.fire = 0;
    $$('end').classList.remove('on'); $$('hud').style.display = 'block'; $$('pz').classList.remove('on');
    $$('ban').innerHTML = m.st === 'wait' ? '<span style="font-size:40px">AGUARDANDO JOGADORES NO OUTRO TIME...<br><small style="font-size:24px">(você pode se mover e treinar mira)</small></span>' : '';
    if (m.st === 'buy' && P.alive && first) { buildBuy(); $$('buy').classList.add('on'); document.exitPointerLock(); }
    else if (m.st !== 'buy') $$('buy').classList.remove('on');
  };

  M.me = m => {
    if (m.mo !== undefined) P.mo = m.mo;
    if (m.ar !== undefined) P.ar = m.ar;
    if (m.guns) { P.guns = m.guns; P.cur = m.cur; P.am = m.am; P.rl = 0; stopReload(); }
    if (G.st === 'buy' && $$('buy').classList.contains('on')) buildBuy();
  };

  M.snap = m => {
    const o = m.ts - Date.now(); M.off = M.off === null ? o : M.off * .9 + o * .1;
    for (const a of m.p) {
      if (a[0] === M.id) continue; const b = bot(a[0]); if (!b) continue;
      b.buf.push({ t: m.ts, x: a[1], y: a[2], z: a[3], yaw: a[4] });
      if (b.buf.length > 30) b.buf.shift();
      b.w = WK[a[6]] || 'pistol';
    }
  };

  M.fire = m => {
    const b = bot(m.id); if (!b) return;
    for (const e of m.e) tracer([m.o[0], m.o[1] - .2, m.o[2]], e);
    wsnd(m.w, Math.min(.4, 2.5 / (2 + Math.hypot(m.o[0] - P.x, m.o[2] - P.z))), { x: m.o[0], z: m.o[2] });
    if (m.e[0]) { const e = m.e[0]; puff(e[0], e[1], e[2], 1); burst(e[0], e[1], e[2], 3, 2, 1, .75, .35, 0, 1, 0); }
  };

  M.hit = m => {
    P.hp = m.hp; P.ar = m.ar; dmgFx({ x: m.x, z: m.z }, m.d);
  };

  M.kill = m => {
    const k = m.k === M.id ? null : bot(m.k), v = m.v === M.id ? null : bot(m.v);
    const t = (b, me) => me ? [P.name, G.team] : [b ? b.name : '?', b ? b.team : 0];
    feed(t(k, m.k === M.id), W[m.w].n + (m.h ? ' (cabeça)' : ''), t(v, m.v === M.id));
    if (m.v === M.id) { stopReload(); P.alive = 0; P.hp = 0; P.fire = 0; P.ads = 0; SV.st.deaths++; save(); refreshProfile(); }
    else if (v) { v.alive = false; v.dy = .8; v.deaths = m.vd; }
    if (m.k === M.id) { P.kills++; SV.st.kills++; if (m.h) SV.st.heads++; SV.money += 100; save(); refreshProfile(); }
    else if (k) k.kills = m.ks;
  };

  M.endRound = m => {
    G.st = 'end'; G.t = 4; G.score = m.score.slice(); const w = m.w, pw = w === G.team;
    pw ? SV.st.rw++ : SV.st.rl++; save();
    $$('ban').innerHTML = `<span style="color:${w ? '#5da2ff' : '#ff6b5e'}">RODADA PARA ${w ? 'AZUL' : 'VERMELHA'}</span><br><span style="font-size:36px">${pw ? 'Vitória da rodada' : 'Derrota da rodada'} (+R$ ${pw ? m.win : m.lose})</span>`;
  };

  M.over = m => {
    G.st = 'over'; G.score = m.score.slice(); const v = m.w === G.team; recordMatch(v);
    document.exitPointerLock(); $$('hud').style.display = 'none'; $$('buy').classList.remove('on');
    $$('et').textContent = v ? 'VITÓRIA' : 'DERROTA'; $$('et').style.color = v ? '#4cd964' : '#ff5547';
    $$('es').textContent = `Placar final: Vermelha ${G.score[0]} x ${G.score[1]} Azul · Suas eliminações: ${P.kills} · Nova partida em instantes...`;
    $$('end').classList.toggle('win', v); $$('end').classList.toggle('lose', !v); show('end');
  };
  M.again = () => { $$('end').classList.remove('on'); $$('hud').style.display = 'block'; };

  // ---- por quadro: enviar posição, ping, placar
  M.upd = (dt, now) => {
    const t = performance.now();
    if (t - M.lastSend > 50 && P.alive) {
      M.lastSend = t;
      M.send({ t: 'm', x: Math.round(P.x * 1e3) / 1e3, y: Math.round(P.y * 1e3) / 1e3, z: Math.round(P.z * 1e3) / 1e3, yaw: Math.round(P.yaw * 1e3) / 1e3, pitch: Math.round(P.pitch * 1e3) / 1e3, mv: P.moving ? 1 : 0, ads: P.ads ? 1 : 0 });
    }
    if (t - (M.lastPing || 0) > 2000) { M.lastPing = t; M.send({ t: 'ping', c: Date.now() }); }
    if (M.sbOn) M.board();
  };

  // ---- jogador remoto: interpolação + animação
  M.tick = (b, dt, now) => {
    const ud = b.g.userData;
    if (b.alive) {
      const rt = nowS() - INTERP, a = b.buf; let s = a[a.length - 1];
      if (a.length) {
        if (rt >= a[a.length - 1].t) s = a[a.length - 1];
        else if (rt <= a[0].t) s = a[0];
        else for (let i = a.length - 1; i > 0; i--) if (a[i - 1].t <= rt) { const p0 = a[i - 1], p1 = a[i], u = (rt - p0.t) / Math.max(1, p1.t - p0.t); let dy = p1.yaw - p0.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); s = { x: p0.x + (p1.x - p0.x) * u, y: p0.y + (p1.y - p0.y) * u, z: p0.z + (p1.z - p0.z) * u, yaw: p0.yaw + dy * u }; break; }
        b.x = s.x; b.y = s.y; b.z = s.z; b.yaw = s.yaw + Math.PI;
      }
      if (b.w !== b.wShown) { botGun(b); b.wShown = b.w; }
      b.g.position.set(b.x, b.y, b.z); b.g.rotation.y = b.yaw;
      const sv = Math.min(7, Math.hypot(b.x - b.px2, b.z - b.pz2) / Math.max(dt, .001)); b.px2 = b.x; b.pz2 = b.z;
      b.wk += sv * dt * 1.9; const am = Math.min(1, sv / 3.5) * .75, s2 = Math.sin(b.wk);
      ud.lL.rotation.x = s2 * am; ud.lR.rotation.x = -s2 * am; ud.kL.rotation.x = Math.max(0, -s2) * am * 1.4; ud.kR.rotation.x = Math.max(0, s2) * am * 1.4; ud.anim && ud.anim();
    } else if (b.dy > 0) {
      b.dy -= dt; b.g.rotation.x = -Math.min(1.5, (.8 - b.dy) * 3); b.g.position.y = b.y - Math.min(.25, (.8 - b.dy) * .5); if (b.dy <= 0) b.g.visible = false;
    }
  };

  // ---- tiro: manda direções, origem e o tempo (servidor) que o jogador estava vendo
  M.shot = (k, o, dirs) => {
    M.send({ t: 's', w: k, o: [o.x, o.y, o.z], d: dirs.map(d => d.map(v => Math.round(v * 1e4) / 1e4)), ts: Math.round(nowS() - INTERP) });
  };

  // ---- loja
  M.buildBuy = () => {
    const b = $$('buy'); b.querySelectorAll('button').forEach(x => x.remove()); $$('bm').textContent = P.mo;
    for (const k in W) {
      if (k == 'pistol') continue; const w = W[k], x = document.createElement('button');
      x.innerHTML = `${w.n}<small>Dano ${w.dmg}${w.pel ? 'x' + w.pel : ''} · ${Math.round(60 / w.rof)} tiros/min · pente ${w.mag}</small>R$ ${w.cost}`;
      x.onclick = () => { if (G.st === 'buy' && P.mo >= w.cost) M.send({ t: 'buy', k }); }; b.append(x);
    }
    const v = document.createElement('button'); v.innerHTML = 'Colete<small>Absorve 50% do dano</small>R$ 600';
    v.onclick = () => { if (G.st === 'buy' && P.mo >= 600 && P.ar < 50) M.send({ t: 'buy', k: 'armor' }); }; b.append(v);
    const o = document.createElement('button'); o.textContent = 'Pronto'; o.style.background = 'var(--ac)'; o.style.color = '#000';
    o.onclick = () => { $$('buy').classList.remove('on'); ren.domElement.requestPointerLock(); G.t = Math.min(G.t, 3); M.send({ t: 'go' }); }; b.append(o);
  };

  // ---- placar (Tab)
  M.board = () => {
    const rows = [{ n: P.name, t: G.team, k: P.kills, d: SV.st.deaths && 0, me: 1, a: P.alive }].concat(bots.filter(b => b.net).map(b => ({ n: b.name, t: b.team, k: b.kills, d: b.deaths, a: b.alive })));
    const tbl = t => `<table><tr><th>${t ? 'AZUL' : 'VERMELHA'}</th><th>K</th><th>D</th></tr>` + rows.filter(r => r.t === t).sort((a, b) => b.k - a.k).map(r => `<tr class="${r.me ? 'me' : ''}" style="opacity:${r.a ? 1 : .5}"><td>${r.n}</td><td>${r.k | 0}</td><td>${r.me ? M.myDeaths | 0 : r.d | 0}</td></tr>`).join('') + '</table>';
    $$('sbd').innerHTML = `<h2>Placar ${G.score[0]} x ${G.score[1]} · sala ${(saved.room || '')} · ${M.ping} ms</h2><div style="display:flex;gap:16px;width:min(900px,96vw)"><div style="flex:1">${tbl(0)}</div><div style="flex:1">${tbl(1)}</div></div>`;
  };

  // ---- interface
  addEventListener('load', () => {
    const host = $$('mpurl'), room = $$('mproom');
    host.value = saved.host || (location.protocol.startsWith('http') ? location.host : 'localhost:3000'); room.value = saved.room || 'sala1';
    let team = saved.team || 'auto';
    const tb = [...document.querySelectorAll('#mpteam button')], paint = () => tb.forEach(b => b.className = b.dataset.t === team ? '' : 'alt');
    tb.forEach(b => b.onclick = () => { team = b.dataset.t; paint(); }); paint();
    $$('bMP').onclick = () => { $$('mpst').textContent = ''; show('mp'); };
    $$('mpGo').onclick = () => { saved.room = room.value; M.connect(host.value, room.value.trim() || 'sala1', team === 'auto' ? '' : team); };
    $$('mpBack').onclick = () => { M.leave(); show('menu'); };
    addEventListener('keydown', e => { if (!M.on) return; if (e.code === 'Tab') { e.preventDefault(); if (!M.sbOn) { M.sbOn = 1; $$('sbd').style.display = 'flex'; M.board(); } } });
    addEventListener('keyup', e => { if (e.code === 'Tab') { M.sbOn = 0; $$('sbd').style.display = 'none'; } });
    // contagem de mortes próprias para o placar
    const ob = M.kill; M.kill = m => { if (m.v === M.id) M.myDeaths = m.vd; ob(m); };
  });
  return M;
})();
