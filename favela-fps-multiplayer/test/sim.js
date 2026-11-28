// Teste de integração: 2 clientes falsos (um por time) jogam uma rodada completa.
const { server, rooms, COLS, wallT } = require('../server.js');
const WebSocket = require('ws');
const log = (...a) => console.log(...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function client(name, team) {
  const c = { name, msgs: [], id: 0 };
  c.ws = new WebSocket(`ws://localhost:${c.port}/ws?room=teste&name=${name}&team=${team}`);
  return c;
}
(async () => {
  await new Promise(r => server.listen(0, r)); const port = server.address().port;
  const mk = (name, team) => new Promise(res => {
    const c = { name, msgs: [] }; c.ws = new WebSocket(`ws://localhost:${port}/ws?room=teste&name=${name}&team=${team}`);
    c.ws.on('message', d => { const m = JSON.parse(d); c.msgs.push(m); if (m.t === 'hello') { c.id = m.id; c.team = m.team; c.ws.send(JSON.stringify({ t: 'ready', ch: 0 })); res(c); } });
    c.send = m => c.ws.send(JSON.stringify(m)); c.last = t => [...c.msgs].reverse().find(m => m.t === t);
  });
  const A = await mk('Ana', '0'), B = await mk('Beto', '1');
  log('times:', A.team, B.team);
  await sleep(3200);                              // espera 2,5s e começa a rodada
  const room = rooms.get('teste'); log('estado:', room.st, 'rodada', room.round);
  const iA = A.last('i'); log('A recebeu estado:', iA.st, 'pos', iA.me.x, iA.me.z, 'jogadores', iA.p.length);
  // compra: A tenta fuzil (R$800 só pistola -> deve recusar)
  A.send({ t: 'buy', k: 'rifle' }); await sleep(100); log('compra com pouco saldo recusada:', !A.msgs.some(m => m.t === 'me' && m.guns && m.guns[0] === 'rifle'));
  A.send({ t: 'buy', k: 'armor' }); await sleep(100); log('colete comprado:', A.last('me') && A.last('me').ar);
  A.send({ t: 'go' }); B.send({ t: 'go' }); await sleep(3400); log('fase:', room.st);
  // teletransporta no servidor para uma linha de tiro livre (mesmo x, sem parede entre)
  const pa = room.players.find(p => p.name === 'Ana'), pb = room.players.find(p => p.name === 'Beto');
  let fx = null; for (let x = -44; x <= 44 && fx === null; x += .5) { if (wallT({ x, y: 1.6, z: -40 }, { x: 0, y: 0, z: 1 }) > 80) fx = x; }
  log('linha livre em x =', fx);
  pa.x = fx; pa.y = 0; pa.z = -20; pb.x = fx; pb.y = 0; pb.z = 0;
  pa.hist = [{ t: Date.now(), x: pa.x, y: 0, z: pa.z }]; pb.hist = [{ t: Date.now(), x: pb.x, y: 0, z: pb.z }];
  A.msgs.length = 0; B.msgs.length = 0;
  const shoot = () => A.send({ t: 's', w: 'pistol', o: [pa.x, 1.6, pa.z], d: [[0, 0, 1]], ts: Date.now() });
  // há obstáculos? medir
  const { COLS } = require('../server.js');
  shoot(); await sleep(150);
  log('B levou tiro?', !!B.last('h'), B.last('h'), '| A hitmarker?', !!A.last('hm'));
  log('B recebeu evento de disparo (f)?', !!B.last('f'));
  // tiro rápido demais é recusado
  for (let i = 0; i < 6; i++) shoot(); await sleep(200);
  log('hp B agora:', pb.hp, '(cadência limita rajada)');
  // mata B
  for (let i = 0; i < 8 && pb.alive; i++) { await sleep(230); shoot(); } await sleep(300);
  log('B vivo?', pb.alive, '| kill msg:', JSON.stringify(A.last('k')));
  await sleep(300); log('fase após kill:', room.st, 'placar', room.score, '| A dinheiro', pa.mo);
  await sleep(4300); log('próxima rodada:', room.st, room.round, '| B vivo de novo', pb.alive, 'A pos', pa.x, pa.z);
  // anticheat: teleporte é rejeitado
  A.msgs.length = 0; A.send({ t: 'm', x: 30, y: 0, z: 30, yaw: 0, pitch: 0 }); await sleep(100); log('teleporte rejeitado (fix):', !!A.last('fix'));
  // sair
  B.ws.close(); await sleep(300); log('B saiu -> fase:', room.st);
  A.ws.close(); await sleep(200); log('sala removida:', !rooms.has('teste'));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
