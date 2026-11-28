// Extrai as caixas de colisão do mapa direto do HTML do jogo e grava map.json.
// Uso: node tools/extract-map.js [caminho/do/index.html]
const fs = require('fs'), path = require('path');
const src = path.resolve(process.argv[2] || path.join(__dirname, '..', 'public', 'index.html'));
const lines = fs.readFileSync(src, 'utf8').split('\n');

const a = lines.findIndex(l => l.startsWith('let s1=13;'));
let b = -1;
for (let i = lines.length - 1; i > a; i--) if (lines[i].trim() === '})();' && lines[i - 1].includes('glowPts(hg')) { b = i; break; }
if (a < 0 || b < 0) throw new Error('Trecho do mapa não encontrado no HTML (o código do mapa mudou?)');

// funções puramente visuais viram no-op; o resto (box/wl/casa/build) roda de verdade
const skip = /^(function (put|flush|bgeo|gf|decal|glowPts)\(| const GG=new THREE)/;
const body = lines.slice(a, b + 1).filter(l => !skip.test(l)).join('\n');

const stub = (() => {
  const f = function () {};
  const p = new Proxy(f, {
    get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : p),
    set: () => true, apply: () => p, construct: () => p, has: () => true,
  });
  return p;
})();

const pre = `
let s0=7;const R=()=>(s0=s0*16807%2147483647)/2147483647,rr=(a,b)=>a+Math.random()*(b-a);
function put(){}function flush(){}function bgeo(){return 0}function gf(){}function decal(){}function glowPts(){}
`;
// identificadores desconhecidos (texturas, THREE, scene...) caem no proxy; tudo que o trecho declara fica local
const known = new Set(['Math', 'Object', 'Array', 'Number', 'String', 'Float32Array', 'Uint8Array', 'Uint32Array', 'JSON', 'Symbol', 'console', 'undefined', 'NaN', 'Infinity']);
const scope = new Proxy({}, { has: (t, k) => typeof k === 'string' && !known.has(k), get: (t, k) => (k === Symbol.unscopables ? undefined : stub) });
const fn = new Function('__s', `with(__s){${pre}\n${body}\nreturn cols;}`);
const cols = fn(scope);
const out = cols.map(c => [c.x0, c.x1, c.z0, c.z1, c.y0, c.y1].map(v => Math.round(v * 1e4) / 1e4));
fs.writeFileSync(path.join(__dirname, '..', 'map.json'), JSON.stringify(out));
console.log(`map.json gerado: ${out.length} caixas de colisão`);
