// Roda a camada MP do cliente (tools/mp-client.js) em Node com stubs do jogo, contra o servidor real.
const fs = require('fs'), vm = require('vm'), WebSocket = require('ws');
const { server, rooms } = require('../server.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const el = () => { const o = { style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, querySelectorAll: () => [], append() {}, remove() {}, set innerHTML(v) { this._h = v; }, get innerHTML() { return this._h || ''; }, textContent: '', value: '', dataset: {}, className: '' }; return o; };
const els = {}; const G = globalThis;
G.document = { getElementById: id => els[id] || (els[id] = el()), querySelectorAll: () => [], createElement: () => el() };
G.localStorage = { getItem: () => null, setItem() {} }; G.location = { protocol: 'http:', host: 'x' };
const listeners = {}; G.addEventListener = (n, f) => (listeners[n] = listeners[n] || []).push(f);
Object.assign(G, { bots: [], scene: { add() {}, remove() {} }, G: { team: 0, st: 'menu', score: [0, 0], round: 0, t: 0 },
  P: { name: 'Hari', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, hp: 100, ar: 0, mo: 800, alive: 0, guns: [null, 'pistol'], cur: 1, am: {}, kills: 0 },
  SV: { name: 'Hari', av: 0, ch: 0, eq: null, own: [], money: 0, st: { deaths: 0, kills: 0, heads: 0, rw: 0, rl: 0 } },
  W: { pistol: { n: 'Pistola', dmg: 26, rof: .2, mag: 12, res: 48, cost: 0 }, rifle: { n: 'Fuzil', dmg: 32, rof: .1, mag: 25, res: 75, cost: 2500 } },
  CHARS: [{ glove: '#000', sleeve: '#000' }], CMESH: [{}], GM: { h: { color: { set() {} } }, s: { color: { set() {} } } }, ren: { domElement: { requestPointerLock() {} } },
  mkBody: () => ({ visible: true, position: { set() {}, y: 0 }, rotation: { x: 0, y: 0 }, userData: { lL: { rotation: {} }, lR: { rotation: {} }, kL: { rotation: {} }, kR: { rotation: {} } } }), mkChar: () => ({}),
  botGun() {}, refreshProfile() {}, show(id) { G.shown = id; }, toMenu() { G.menu = 1; }, stopReload() {}, snd() {}, tracer() {}, wsnd() {}, puff() {}, burst() {}, save() {}, recordMatch() {}, buildBuy() { G.buyBuilt = 1; }, chat(m) { (G.chats = G.chats || []).push(m); },
  feed(a, w, v) { (G.feeds = G.feeds || []).push([a, w, v]); }, dmgFx() { G.dmgfx = (G.dmgfx || 0) + 1; }, openSelect(t) { G.sel = t; } });
document.exitPointerLock = () => {};
const code = fs.readFileSync(__dirname + '/../tools/mp-client.js', 'utf8');
vm.runInThisContext(code + '\n;globalThis.MPX = MP;');
const MP = G.MPX;
(async () => {
  await new Promise(r => server.listen(0, r)); const port = server.address().port;
  // oponente "cru"
  const B = { msgs: [] }; B.ws = new WebSocket(`ws://localhost:${port}/ws?room=h&name=Beto&team=1`);
  B.ws.on('message', d => { const m = JSON.parse(d); B.msgs.push(m); if (m.t === 'hello') B.ws.send(JSON.stringify({ t: 'ready', ch: 0 })); });
  B.send = m => B.ws.send(JSON.stringify(m)); await sleep(200);
  MP.connect('localhost:' + port, 'h', '0'); await sleep(300);
  console.log('hello -> pendente:', MP.pending, 'id', MP.id, 'time', G.team, 'selecao aberta p/', G.sel);
  MP.start(G.sel); // o que startMatch faz quando MP.pending
  await sleep(3500);
  console.log('estado:', G.G.st, 'rodada', G.G.round, 'vivo', G.P.alive, 'pos', G.P.x, G.P.z, 'bots remotos', G.bots.length, 'buy aberto', G.buyBuilt);
  // B anda: manda posições; cliente interpola
  const room = rooms.get('h'); const pb = room.players.find(p => p.name === 'Beto'), ph = room.players.find(p => p.name === 'Hari');
  for (let i = 0; i < 10; i++) { B.send({ t: 'm', x: -8 + i * .4, y: 0, z: 41, yaw: 0, pitch: 0, mv: 1 }); await sleep(55); }
  const b = G.bots[0]; MP.tick(b, .016, 0); console.log('interpolado B:', b.x.toFixed(2), b.z, 'yaw', b.yaw.toFixed(2));
  // fim de compra; B atira em H (teleporta p/ linha livre)
  await sleep(14000);
  console.log('fase live no cliente:', G.G.st);
  let fx = null; for (let x = -44; x <= 44 && fx === null; x += .5) if (require('../server.js').wallT({ x, y: 1.6, z: -40 }, { x: 0, y: 0, z: 1 }) > 80) fx = x;
  pb.x = fx; pb.z = 0; ph.x = fx; ph.z = -20; pb.hist = [{ t: Date.now(), x: fx, y: 0, z: 0 }]; ph.hist = [{ t: Date.now(), x: fx, y: 0, z: -20 }];
  B.send({ t: 's', w: 'pistol', o: [fx, 1.6, 0], d: [[0, 0, -1]], ts: Date.now() }); await sleep(200);
  console.log('H levou dano -> hp', G.P.hp, 'dmgFx chamado', G.dmgfx, 'alive', G.P.alive);
  await sleep(250); B.send({ t: 's', w: 'pistol', o: [fx, 1.6, 0], d: [[0, 0, -1]], ts: Date.now() }); await sleep(300);
  console.log('H morreu? alive', G.P.alive, 'feed:', JSON.stringify(G.feeds && G.feeds[0]), '| placar cliente', G.G.score, G.G.st);
  MP.shot('pistol', { x: 1, y: 2, z: 3 }, [[0, 0, 1]]);
  MP.leave(); await sleep(100); console.log('saiu, bots:', G.bots.length, 'on', MP.on);
  process.exit(0);
})().catch(e => { console.error('ERRO', e); process.exit(1); });
