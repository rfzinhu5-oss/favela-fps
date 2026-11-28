# FAVELA FPS — Multiplayer

## Rodar
```bash
npm install
npm start            # http://localhost:3000
```
Abra `http://localhost:3000` em dois navegadores/PCs → **MULTIPLAYER** → mesmo código de sala → Conectar.
Na rede local, os outros jogadores abrem `http://IP-DO-SEU-PC:3000`. Para a internet, hospede em Render/Railway/Fly
(a porta vem de `PORT`; o WebSocket usa o mesmo endereço, caminho `/ws`; em HTTPS vira `wss://` sozinho).

## Como funciona
- Salas por código (até 5 x 5). Times automáticos ou escolhidos. Sem bots no online.
- Servidor decide vida, colete, munição, dinheiro, tiros, mortes, rodadas (melhor de 13) e compra.
- Tiros com compensação de lag (o servidor "volta no tempo" até 500 ms) e colisão contra as paredes reais do mapa (`map.json`).
- Movimento é do cliente, mas o servidor recusa teleporte, velocidade impossível e posição dentro de parede.
- Esperando adversário, todos treinam livremente (sem dano). Entrou no meio da rodada: assiste até a próxima.
- Tab = placar.

## Se você mexer no mapa
Regere as colisões do servidor: `npm run map` (lê `public/index.html`).

## Atualizar o jogo depois
`python3 tools/patch-client.py SEU_JOGO.html public/index.html` reaplica o multiplayer em um HTML novo do jogo, depois `npm run map`.

## Testes
`node test/sim.js` (servidor com 2 clientes falsos) e `node test/client-harness.js` (camada de rede do cliente).
