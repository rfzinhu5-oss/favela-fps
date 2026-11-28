#!/usr/bin/env python3
"""Aplica a camada multiplayer no HTML original do jogo (single player continua funcionando)."""
import sys, re, pathlib
src = pathlib.Path(sys.argv[1]); dst = pathlib.Path(sys.argv[2]); mp = pathlib.Path(__file__).with_name('mp-client.js').read_text()
s = src.read_text(encoding='utf-8')

def rep(old, new, n=1):
    global s
    c = s.count(old)
    assert c == n, f'trecho encontrado {c}x (esperado {n}): {old[:70]!r}'
    s = s.replace(old, new)

# 1) módulo MP antes do script principal
rep('three.min.js"></script>\n<script>\n', 'three.min.js"></script>\n<script>\n' + mp + '</script>\n<script>\n')

# 2) interface: botão no menu, tela de conexão e placar
rep('<button class="mb" id="bShop">', '<button class="mb" id="bMP"><svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 100 20 10 10 0 000-20zm-1 2.1V8H8.2A8 8 0 0111 4.1zM4.3 13H8c.1 1.4.4 2.700.9 3.800A8 8 0 014.300 13zM8 11H4.300a8 8 0 014.600-3.800C8.400 8.300 8.100 9.600 8 11zm3 8.900A8 8 0 018.200 16H11zM11 14H8.100a12 12 0 010-4H11zm2 5.900V16h2.800A8 8 0 0113 19.900zM13 14v-4h2.900a12 12 0 010 4zm0-6V4.100A8 8 0 0115.800 8zm2.200 8.800c.5-1.100.8-2.400.9-3.800h3.600a8 8 0 01-4.500 3.800zM16.100 11c-.1-1.400-.4-2.700-.9-3.800A8 8 0 0119.700 11z"/></svg><span>MULTIPLAYER</span></button>\n<button class="mb" id="bShop">')
rep('<div class="scr" id="stats">', '''<div class="scr" id="mp"><h2>Multiplayer</h2><p>Todos que digitarem o mesmo código de sala jogam juntos (até 5 contra 5).</p>
<label>Servidor <input id="mpurl" autocomplete="off" placeholder="meu-servidor.com:3000"></label>
<label>Sala <input id="mproom" maxlength="16" autocomplete="off"></label>
<div id="mpteam" style="display:flex;gap:8px"><button data-t="auto" style="min-width:0">Auto</button><button data-t="0" class="r" style="min-width:0">Vermelha</button><button data-t="1" class="b" style="min-width:0">Azul</button></div>
<p id="mpst" style="min-height:26px;color:var(--ac)"></p><button id="mpGo">Conectar</button><button class="alt" id="mpBack">Voltar</button></div>
<div id="sbd" style="position:fixed;inset:0;z-index:7;display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:rgba(9,6,8,.7);pointer-events:none;font-size:20px"></div>
<div class="scr" id="stats">''')

# 3) ganchos no código do jogo
rep('function toMenu(){stopReload();', 'function toMenu(){MP.leave();stopReload();')
rep('function startMatch(t){', 'function startMatch(t){if(MP.pending){MP.start(t);return}')
rep('function buildBuy(){const b=$(\'buy\');', 'function buildBuy(){if(MP.on)return MP.buildBuy();const b=$(\'buy\');')
rep("$('eA').onclick=()=>{const t=G.team;", "$('eA').onclick=()=>{if(MP.on){MP.again();return}const t=G.team;")
rep("$('cback').onclick=()=>show('team')", "$('cback').onclick=()=>{if(MP.pending||MP.on){MP.leave();show('menu')}else show('team')}")
# loop: rede, pausa, fases controladas pelo servidor
rep("if(G.paused){ren.render(scene,cam);return}G.t-=dt;if(G.st==='buy'&&G.t<=0)", "if(MP.on)MP.upd(dt,now);if(G.paused&&!MP.on){ren.render(scene,cam);return}G.t-=dt;if(MP.on){}else if(G.st==='buy'&&G.t<=0)")
rep("for(const b of bots)if(b.alive)botAI(b,dt,now);else if(b.dy>0)", "for(const b of bots)if(b.net)MP.tick(b,dt,now);else if(b.alive)botAI(b,dt,now);else if(b.dy>0)")
rep("const live=G.st==='live'&&P.alive;", "const live=(G.st==='live'||G.st==='wait')&&P.alive;")
rep("G.st==='live'&&!G.locked?'Clique na tela", "(G.st==='live'||G.st==='wait')&&!G.locked?'Clique na tela")
# armas: recarga, troca e tiro mandam eventos; dano é do servidor
rep("P.rl=w.rl;P.rlb=0;stopReload();rlSrc=sfx('rlA',.8)}", "P.rl=w.rl;P.rlb=0;stopReload();rlSrc=sfx('rlA',.8);if(MP.on)MP.send({t:'rl'})}")
rep("function swap(i){if(P.guns[i]&&G.st!=='end'){stopReload();P.cur=i;P.rl=0}}", "function swap(i){if(P.guns[i]&&G.st!=='end'){stopReload();P.cur=i;P.rl=0;if(MP.on)MP.send({t:'sw',i})}}")
rep("for(let n=0;n<(w.pel||1);n++){let d={", "const SH=[];for(let n=0;n<(w.pel||1);n++){let d={")
rep("d.x/=L;d.y/=L;d.z/=L;\n", "d.x/=L;d.y/=L;d.z/=L;SH.push([d.x,d.y,d.z]);\n")
rep("hurt(bb,w.dmg*(head?2.5:1)*(w.pel&&bt>14?.5:1),P,head);", "if(!MP.on)hurt(bb,w.dmg*(head?2.5:1)*(w.pel&&bt>14?.5:1),P,head);")
rep(" if(!w.auto)P.trig=0}\nfunction swap", " if(MP.on)MP.shot(k,o,SH);if(!w.auto)P.trig=0}\nfunction swap")

dst.parent.mkdir(parents=True, exist_ok=True); dst.write_text(s, encoding='utf-8')
print('ok ->', dst, len(s))
