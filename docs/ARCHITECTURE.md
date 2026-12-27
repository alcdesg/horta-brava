# Horta Brava — Arquitetura e Contrato de Desenvolvimento

Este documento é o **contrato** entre o core e os especialistas (plantas, zumbis, fases/menus, áudio/fx).
Tudo aqui está implementado e testado (`node tests/smoke.js`). Se algo não estiver aqui, pergunte/adicione
ao core em vez de “dar um jeito” por fora. Texto de jogo sempre em **pt-BR**; identificadores em inglês/português
como já estão.

Regras gerais:

- Scripts **clássicos** (sem `import`), cada arquivo dentro de `(function(){ 'use strict'; ... })();`, tudo
  pendurado em `window.HB`. Sem bibliotecas, sem imagens/sons externos, sem `alert/confirm/prompt`.
- Rode `node --check arquivo.js` em todo arquivo editado e `node tests/smoke.js /tmp/shots` antes de entregar.
- Estilo de arte: contorno escuro grosso (`HB.CFG.OUTLINE = '#2a2a1a'`, ~3px), cores saturadas com gradiente,
  sombra elíptica suave (o core já desenha), olhos fofos com brilho (`HB.art.eye`). Use os helpers de `HB.art`.
- Desempenho: nada de `new` / arrays / closures por quadro em loops quentes quando der para evitar; use os
  arrays reutilizáveis das consultas (ver §9) ou passe o seu próprio `out`.

---

## 1. Ordem de carga (`index.html`)

```
js/core/config.js     HB.CFG, HB.grid
js/core/util.js       HB.util
js/core/art.js        HB.art
js/core/save.js       HB.save
js/core/cloud.js      HB.cloud            (contas na nuvem; liga o "modo de perfil" do save)
js/core/audio.js      HB.audio            [audio]
js/core/input.js      HB.input
js/core/engine.js     HB.engine, HB.scenes (registro)
js/ui/widgets.js      HB.ui
js/game/fx.js         HB.fx               [fx]
js/game/waves.js      HB.WaveDirector
js/game/battle.js     HB.Battle, HB.scenes.battle, HB.drawSeedCard, HB.drawPlantPreview, HB.drawZombiePreview,
                      HB.projSprites, HB.drawScenery, HB.THEMES, HB.makePlantStub, HB.makeZombieStub
js/content/plants.js  HB.PLANTS           [plants]
js/content/zombies.js HB.ZOMBIES          [zombies]
js/content/levels.js  HB.LEVELS, HB.WORLDS, HB.LEVEL_ORDER   [levels]
js/ui/scenes.js       HB.scenes.title/map/seeds/almanac/settings/result..., HB.startLevel   [ui]
js/ui/account.js      HB.scenes.boot/login/ranking/account, HB.form (formulário HTML), HB.accountUI
js/main.js            HB.debug + boot (HB.engine.start('title'))
```

No momento da carga de um arquivo só existem os anteriores. Referências a arquivos posteriores (ex.: battle
usando `HB.PLANTS`) só podem acontecer **em tempo de execução** (dentro de funções), nunca no topo do arquivo.
Arquivos novos só podem ser adicionados pelo core (ou com combinação com o lead) para manter a ordem.

## 2. Mapa do namespace `HB`

| Nome | Dono | O que é |
|---|---|---|
| `HB.CFG` | core | constantes (tela, grade, velocidades, HUD). Ver `config.js`. |
| `HB.grid` | core | helpers de coordenadas (§3) |
| `HB.util` | core | `clamp, lerp, invLerp, approach, dist, dist2, rand, randInt, pick, swapRemove, deepMerge, clone, makeRng(seed)`, `ease.{linear,inQuad,outQuad,inOutQuad,inCubic,outCubic,inOutSine,outBack,outElastic,outBounce}` |
| `HB.art` | core | helpers de desenho (§14) |
| `HB.save` | core | progresso/configurações (§11) |
| `HB.audio` | audio | sons e música (§13) |
| `HB.input` | core | estado do ponteiro (`x, y, down, lastType`, `isTouch()`) |
| `HB.engine` | core | loop, cenas, escala, tela cheia (§4) |
| `HB.scenes` | ui+core | registro de cenas `{nome: objetoCena}` |
| `HB.ui` | core | widgets (§14) |
| `HB.fx` | fx | partículas e efeitos (§12) |
| `HB.WaveDirector` | core | diretor de ondas (§10.2) |
| `HB.Battle` / `HB.game` | core | classe da batalha / instância atual (continua existindo após sair, para servir de fundo) |
| `HB.PLANTS` | plants | `{id: defPlanta}` (§6) |
| `HB.ZOMBIES` | zombies | `{id: defZumbi}` (§7) |
| `HB.LEVELS`, `HB.WORLDS`, `HB.LEVEL_ORDER` | levels | fases, mundos, ordem de desbloqueio (§10) |
| `HB.projSprites` | core+plants | sprites de projétil por nome (§8) |
| `HB.debug` | core | ganchos de teste (§15) |

## 3. Coordenadas e grade

- Resolução **lógica fixa 1280×720**. Todo desenho e input usa essas coordenadas; o engine escala (letterbox,
  DPR ≤ 2). Nunca use `canvas.width` para layout. Para caches offscreen use `HB.engine.renderScale`
  (pixels reais por unidade lógica) — ou simplesmente `HB.art.drawCached`.
- Gramado: 9 colunas × 5 linhas, tile **112 × 110**, canto superior esquerdo em **(180, 136)**.
  Linhas físicas são sempre `0..4` (de cima para baixo); fases de 1 linha usam só a linha `2`, de 3 linhas `1,2,3`.
- “Pés”: plantas e zumbis são desenhados com a origem nos pés, em `y = HB.grid.groundY(row)` (= topo do tile + 86).

```js
HB.grid.colX(col)        // x do centro da coluna
HB.grid.rowY(row)        // y do centro da linha
HB.grid.groundY(row)     // y dos pés na linha
HB.grid.tileLeft(col), HB.grid.tileTop(row)
HB.grid.colAt(x), HB.grid.rowAt(y)    // podem sair de 0..8 / 0..4 (fora do gramado)
HB.grid.rowOfGround(y)   // linha mais próxima de um y de pés
HB.grid.inLawn(x, y)
HB.grid.LAWN_RIGHT (=1188), HB.grid.LAWN_BOTTOM (=686)
```

Outros marcos (`HB.CFG`): zumbis nascem em `SPAWN_X = 1310` (+0..36); plantas só miram zumbis com
`x < VISIBLE_X = 1236`; projéteis só acertam com `x < HIT_MAX_X = 1270`; carrinho em `MOWER_X = 128`,
disparado quando `z.x - z.w/2 < MOWER_TRIGGER_X = 150`; derrota quando `z.x < LOSE_X = 60` numa linha sem carrinho.
HUD: barra de sementes em `y 6..118` à esquerda, botões velocidade/pausa em `(1114,12)` e `(1196,12)` 72×72,
barra de progresso em `(1018..1254, 692..712)`. Velocidade base de zumbi `ZOMBIE_SPEED = 22.4 px/s`.

## 4. Engine e cenas

Loop de **passo fixo 1/60 s** desacoplado da renderização (`requestAnimationFrame`). Cada passo chama
`cena.update(1/60)`; cada quadro chama `cena.draw(ctx)` uma vez (ctx já escalado para coordenadas lógicas).
`HB.engine.timeScale` (debug) multiplica o número de passos. A pausa e o 2× da batalha são internos à batalha.

```js
HB.engine.go(name, params, {fade:false}?)  // troca de cena com fade (0.22 s); params vão para enter()
HB.engine.sceneName / HB.engine.scene / HB.engine.sceneParams
HB.engine.toggleFullscreen()  // chamar a partir de um toque; nunca lança. canFullscreen(), isFullscreen()
HB.engine.isPortrait(), HB.engine.onResize(fn), HB.engine.renderScale, HB.engine.fps, HB.engine.time
HB.engine.dispatch(type, p)   // injeta evento ('pointerdown'|'pointermove'|'pointerup'|'key') — testes
HB.engine.safe(label, fn)     // executa fn com try/catch e log (não derruba o jogo)
```

Uma cena é um objeto em `HB.scenes[nome]`, todos os métodos opcionais:

```js
HB.scenes.minhaCena = {
  enter: function (params, prevName) {},   // ao entrar (crie botões aqui)
  exit: function (nextName) {},
  update: function (dt) {},                // passo fixo
  draw: function (ctx) {},                 // desenhe a tela inteira (0..1280, 0..720)
  pointerdown: function (p) {}, pointermove: function (p) {}, pointerup: function (p) {},
  key: function (key, event) {},
  blur: function () {},                    // aba oculta / overlay de retrato apareceu
  focus: function () {}, resize: function () {}
};
```

Durante o fade o input é ignorado. Exceções dentro de métodos de cena são capturadas e logadas (`console.error`).

### Fluxo de cenas (contrato com o especialista de UI)

```
(boot "Conectando…" | login) ──► title ──► map ──► (seeds) ──► battle ──► result ──► map/battle/...
                                   ├──► ranking        └──► settings ──► account (Minha conta)
```

Com a nuvem ligada (padrão) o boot abre `boot` se houver sessão gravada, senão `login`; `title` sem conta manda
para `login`. Com `window.HB_CLOUD_DISABLED = true` (testes antigos, via `tests/nocloud.js`) abre direto em `title`.

- **Iniciar uma fase**: `HB.engine.go('battle', { levelId: '1-4', plants: ['milho', 'orvalheira', ...] })`.
  `plants` = ids escolhidos (ordem dos cartões). Se omitido: `level.plants`; se a fase não tem `plants`, usa as
  desbloqueadas (até `seedSlots`). `level.forcedPlants` sempre entram primeiro.
  `HB.startLevel(id)` (em scenes.js) decide entre `seeds` e `battle` conforme `level.choosePlants`.
- **Sair da batalha** (menu de pausa “Sair para o mapa”): `HB.engine.go('map', { world: level.world })`
  (ou `'title'` se `map` não existir).
- **Reiniciar**: a batalha refaz `go('battle', mesmosParams)`.
- **Fim**: a batalha chama `HB.engine.go('result', r)` com
  `r = { levelId, won, stars, prevStars, reward (id planta|null), newPlant (bool), stats, survival: {waves, prevBest}|null, plants }`.
  `stats = { plantsPlaced, plantsLost, mowersUsed, zombiesKilled, dewCollected, shovelUsed, time }` (`time` preenchido na vitória e na derrota;
  `survival.prevBest` = recorde antes desta partida, pois a batalha grava o novo recorde antes do resultado).
  O progresso **já foi salvo** pela batalha (estrelas, planta desbloqueada, recorde de sobrevivência).
  Para usar a batalha congelada como fundo: `HB.game.draw(ctx, { backdrop: true })` (sem HUD).
- A batalha tem seu próprio menu de pausa (Continuar, Reiniciar, Sair para o mapa, toggles Som/Música/Coleta,
  tela cheia). A cena `settings` do especialista de UI é independente.

## 5. Input

Pointer Events no canvas → coordenadas lógicas. Só o **ponteiro primário** chega às cenas (multitoque tolerante).
Mouse sem botão gera `pointermove` com `p.down = false` (hover). O primeiro gesto destrava o áudio.

```
p = { id, x, y, startX, startY, dx, dy, moved (arrastou > 12px), down, duration (s), pointerType, cancelled }
```

A batalha implementa: tocar cartão → selecionar; tocar tile → plantar (toque-toque); **ou** arrastar do cartão
até o tile; tocar/arrastar sobre gotas coleta (raio 56); pá idem; teclado: `1..9` cartões, `S` pá, `F` velocidade,
`Esc/P/Espaço` pausa. Alvos de toque ≥ 64px.

No toque (`HB.input.isTouch()`): botões ganham área extra até ~46 px CSS (`Button.hitPad`; entre botões sobrepostos
vence o mais próximo), cartões aceitam toque até 20 px abaixo, o raio das gotas cresce 20%, a pré-visualização do
arrasto sobe 52 px acima do dedo e tocar num cartão tem prioridade sobre uma gota passando pela barra.

Desempenho: o engine mede os quadros (2,5 s) e, se > 60% passam de 25 ms, baixa a resolução interna
(`engine.dprLimit` 1,5 → 1,25 → 1). Flash branco limitado a 10 entidades/quadro; com muitas entidades tingidas,
cada uma é redesenhada a cada 2–3 quadros (cache em `art.tinted`).

---

## 6. Plantas — `HB.PLANTS[id]`

### 6.1 Campos da definição

| Campo | Tipo | Padrão | Significado |
|---|---|---|---|
| `id` | string | — | igual à chave |
| `name` | string | — | nome pt-BR (cartão, almanaque) |
| `cost` | número | — | custo em orvalho |
| `recharge` | s | 7.5 | recarga do cartão após plantar |
| `startRecharge` | s | 0 | recarga inicial ao começar a fase |
| `hp` | número | 300 | vida |
| `desc` | string | | descrição do almanaque |
| `stats` | string | | linha de status (“Dano: 20 · Cadência: 1,4 s”) |
| `instant` | bool | false | instantânea (Romã, Pimenta): não tem vida, zumbis não comem/param nela, `damagePlant` não a afeta. A def remove a si mesma com `game.removePlant(p, 'self')`. |
| `ground` | bool | false | rasteira (Cardo): zumbis passam por cima, não comem. Ainda ocupa o tile. Brutamontes pode esmagá-la (lógica do zumbi). |
| `tall` | bool | false | alta (Coco): Zumbi do Parkour não pula (lógica do zumbi lê `p.def.tall`) |
| `noBob` | bool | false | desliga o “respirar” automático |
| `shadow` | `[rx, ry]` \| false | `[34, 11]` | sombra desenhada pelo core |
| `bounds` | `{x,y,w,h}` | `{x:-64,y:-132,w:128,h:150}` | caixa (relativa aos pés) que contém o desenho — usada para cache de pré-visualização e tinta de flash. Aumente se sua planta for maior. |
| `cardScale` | número | 1 | escala extra no cartão |
| `canPlace(game,row,col,existing)` | fn → bool | tile vazio | regra custom (ex.: plantar sobre outra) |
| `init(p, game)` | fn | | ao ser plantada (inicialize `p.data`) |
| `update(p, dt, game)` | fn | | a cada passo (não roda durante a intro “Preparar…”, nem atordoada) |
| `draw(ctx, p, game)` | fn | **obrigatório** | desenho com origem nos pés; **`game` é `null` em pré-visualizações** |
| `preview(ctx, p)` | fn | usa `draw` | desenho alternativo para cartão/almanaque |
| `onDamage(p, amount, opts, game)` | fn → número? | | antes de aplicar dano; retorne número para alterar o dano |
| `onBitten(p, zombie, game)` | fn | | a cada mordida (~0.5 s) de um zumbi comendo (Cebola usa para trocar o zumbi de linha) |
| `onRemove(p, game, cause)` | fn | | ao sair do jogo; `cause`: `'shovel'|'eaten'|'destroyed'|'crushed'|'exploded'|'self'|'replaced'` |

### 6.2 Instância (`p`)

```
p.uid, p.id, p.def, p.row, p.col, p.x (= colX), p.y (= groundY), p.hp, p.maxHp,
p.t (s desde plantada), p.born (idem; usado no "pop" de entrada), p.phase (fase aleatória p/ animação),
p.flash (s restantes do flash branco), p.kick (0..1, decai 4/s sozinho — use para animação de tiro),
p.stunT (s atordoada), p.dead, p.untargetable (true = zumbis passam direto), p.data ({} livre para a def),
p.preview (true na pré-visualização)
```

### 6.3 O que o core faz por você

- Sombra, “pop” de entrada (0.28 s), respiração (squash leve; desligue com `noBob`), flash branco ao levar
  dano não-mordida e a cada mordida, tinta amarela quando atordoada, partículas de terra ao plantar, folhas
  voando ao ser comida, som `plant`.
- Ordenação de desenho por linha (planta de baixo cobre a de cima), zumbis desenhados na frente das plantas da
  mesma linha.
- Cobrança de orvalho, recarga do cartão, validação do tile (linha ativa, sem lápide, vazio ou `canPlace`).
- Zumbis param e comem a planta mais à direita que bloqueia a frente deles (exceto `ground`, `instant`, `untargetable`).

### 6.4 Pré-visualização (cartões, almanaque, seleção)

`HB.drawPlantPreview(ctx, def, x, y, scale)` desenha `def.preview || def.draw` com um **stub**
(`HB.makePlantStub(def)`: `t=1, phase=0, data={}, hp=maxHp, preview=true`) e `game = null`, **em cache**
(chave `pv:id:escala`). Portanto: `draw` não pode depender de `game` nem de `p.data` estar inicializado, e a
pré-visualização é estática. `HB.drawSeedCard(ctx, def, x, y, w, h, {cost, dim, cdFrac, selected, free})`
desenha o cartão completo (74×100 é o tamanho padrão; escala por `w`).

### 6.5 Exemplo completo

```js
HB.PLANTS.hortela = {
  id: 'hortela', name: 'Hortelã-Gélida', cost: 175, recharge: 7.5, hp: 300,
  desc: 'Atira cristais de gelo que deixam os zumbis lentos.', stats: 'Dano: 20 · Lentidão 50% por 10 s',
  init: function (p) { p.data.cd = 0.5; },
  update: function (p, dt, g) {
    p.data.cd -= dt;
    if (p.data.cd <= 0 && g.zombieAhead(p.row, p.x)) {
      p.data.cd = 1.4; p.kick = 1;
      g.shoot({ x: p.x + 38, y: p.y - 58, row: p.row, damage: 20, sprite: 'ice', slow: 10, source: p });
      g.sfx('shoot', { pitch: 1.3 });
    }
  },
  draw: function (ctx, p, g) {
    var k = p.kick;                              // 0..1 recuo do tiro
    HB.art.leaf(ctx, 0, -4, 32, 10, -2.7, '#3fbf8a');
    HB.art.stem(ctx, 0, -2, 4, -20, 0, -34, 8, '#2f9a6a');
    HB.art.circle(ctx, -k * 4, -60, 26, HB.art.vol(ctx, -k * 4, -60, 26, '#7fe0c0'));
    HB.art.eye(ctx, 4 - k * 4, -66, 7, { lookX: 0.6 });
    // ... (use p.t para animar; nada de game aqui se g === null)
  }
};
```

Instantânea (padrão Romã):

```js
HB.PLANTS.roma = { id: 'roma', name: 'Romã-Bomba', cost: 150, recharge: 50, instant: true,
  init: function (p) { p.data.fuse = 1; },
  update: function (p, dt, g) {
    if ((p.data.fuse -= dt) <= 0) { g.explodeTiles(p.row, p.col, 1, 1800); g.removePlant(p, 'self'); }
  },
  draw: function (ctx, p) { var s = 1 + (1 - (p.data.fuse === undefined ? 1 : p.data.fuse)) * 0.3; /* incha */ } };
```

---

## 7. Zumbis — `HB.ZOMBIES[id]`

### 7.1 Campos da definição

| Campo | Padrão | Significado |
|---|---|---|
| `id`, `name`, `desc`, `stats` | | textos pt-BR |
| `hp` | 200 | vida do corpo |
| `armor` | 0 | armadura de cabeça (capacete/panela): absorve dano antes do corpo, **sobra passa** para o corpo |
| `armorMetal` | true | som `hitMetal` ao acertar a armadura (false = `hit`) |
| `shield` | 0 | escudo frontal (Tampa-de-Lixo): bloqueia **só** dano `type:'straight'` sem `ignoreShield`; o excedente **não** passa; status (lento etc.) não se aplicam quando bloqueado |
| `umbrella` | false | bloqueia projéteis em arco que caiam a < 1.1 tile dele (mesma linha ou vizinhas). Pode ser desligado em tempo de jogo com `z.umbrella = false` |
| `speed` | 1 | multiplicador de `CFG.ZOMBIE_SPEED` (±6% aleatório determinístico) |
| `bite` | 100 | dano/s comendo |
| `weight` | 1 | custo de ameaça para o gerador de ondas |
| `w` | 46 | largura da caixa de acerto (centrada em `z.x`) |
| `reach` | 22 | distância da frente (boca) a partir de `z.x` para começar a comer |
| `boss` | false | mostra barra de vida do chefe (usa `def.name`); `game.boss` aponta para ele |
| `mowerImmune` | false | carrinho não mata: causa `mowerDamage` (1500) uma vez e segue |
| `customDeath` | false | true = você desenha a morte (core não gira/some); o zumbi é removido após `z.deathDur` |
| `shadow`, `bounds` | `[32,10]`, `{x:-80,y:-196,w:160,h:214}` | como nas plantas |
| `init(z, game)` | | ao nascer |
| `update(z, dt, game)` | | **antes** do comportamento padrão a cada passo; **retorne `true` para pular** o andar/comer padrão neste passo (você pode chamar `game.zombieDefault(z, dt)` quando quiser) |
| `draw(ctx, z, game)` | **obrigatório** | origem nos pés, **virado para a esquerda**, altura ~160; `game` é `null` na pré-visualização |
| `preview(ctx, z)` | | alternativa para o almanaque |
| `onReachPlant(z, plant, game)` | | quando encosta numa planta andando; **retorne `true`** para não começar a comer (Parkour pula, Dinamite acende pavio, Brutamontes esmaga) |
| `onDamage(z, amount, opts, game)` | | antes do dano; retorne número para alterar (resistência de chefe) |
| `onArmorBreak(z, game)` / `onShieldBreak(z, game)` | | ao zerar armadura/escudo (solte destroços com `HB.fx.debris`) |
| `onUmbrellaBlock(z, proj, game)` | | quando o guarda-chuva bloqueia |
| `onDeath(z, game, kind)` | | ao morrer; `kind`: `'normal'|'ash'|'mower'|'vanish'` |
| `updateDying(z, dt, game)` | | durante a animação de morte |

### 7.2 Instância (`z`)

```
z.uid, z.id, z.def, z.row, z.x (centro, pés), z.y (= groundY; anima ao trocar de linha), z.yOff (pulo; desenho e sombra)
z.hp, z.maxHp, z.armor, z.maxArmor, z.shield, z.maxShield, z.umbrella
z.state: 'walk' | 'eat' | 'dying' | (estados próprios: 'jump', 'fuse', 'smash'...)
z.target (planta sendo comida), z.speed (px/s base), z.speedMul (multiplicador seu, ex. 0.55 depois do pulo),
z.mul (0.5 se lento, senão 1 — já calculado no passo; use em animações), z.bite, z.w, z.reach
z.t, z.walkPhase (+1 a cada 20px andados), z.eatPhase (+7/s comendo; use sin()), z.flash
z.slowT, z.slowF, z.stunT, z.freezeT, z.burnT, z.burnDps      (status em segundos)
z.untargetable (projéteis/consultas ignoram), z.noBlock (não para em plantas), z.rising (s saindo da lápide)
z.dying, z.deathT, z.deathKind, z.deathDur, z.remove, z.boss, z.data ({} livre)
```

### 7.3 Comportamento padrão (core)

A cada passo, para zumbis vivos: status diminuem; queimando leva `burnDps` (tipo `fire`); troca de linha anima `y`
(0.7 s); **atordoado/congelado não faz nada** (nem `def.update`); então `def.update` → se não retornou `true`,
`game.zombieDefault(z, dt)`:

- `walk`: procura bloqueador (`game.findBlocker(z)`: planta não-`ground`/`instant`/`untargetable` cuja direita
  `p.x + 32 ≥ z.x - z.reach` e `z.x ≥ p.x - 18`). Se achou → `onReachPlant` (pode cancelar) → `state='eat'`.
  Senão anda `z.speed * z.speedMul * z.mul * dt` para a esquerda.
- `eat`: `damagePlant(target, bite*mul*dt, {zombie, type:'bite'})`; a cada 0.5 s toca `chomp`, pisca a planta e
  chama `plant.def.onBitten`. Volta a `walk` se a planta sumir/mudar.
- Depois: gemido ocasional (`groan`), aciona carrinho, ou derrota.

Lento: velocidade **e** mordida × `slowF` (0.5), tinta azul. Congelado (`freezeT`): parado, tinta gelo.
Atordoado (`stunT`): parado, estrelinhas. Queimando: tinta laranja; dano de fogo remove lentidão/congelamento.
Flash branco a cada dano. Tudo desenhado pelo core via `HB.art.tinted` (não precisa fazer nada).

Morte padrão (`kind`): `normal` cai para trás (quica) e some em 1.5 s; `ash` (explosão/fogo/raio) fica preto e
vira cinzas em 0.75 s; `mower` é arremessado girando; `vanish` some na hora (devorado pela Dioneia).
`dying` não conta como vivo; o último zumbi vivo derruba o prêmio.

### 7.4 Exemplo

```js
HB.ZOMBIES.corredor = {
  id: 'corredor', name: 'Zumbi Maratonista', hp: 150, speed: 2.2, weight: 2,
  desc: 'Treinou a vida inteira para isso.', stats: 'Vida: 150 · Muito rápido',
  draw: function (ctx, z) { HB.zombieRig(ctx, z, { coat: '#e8473a', pants: '#2a4a8a' }); /* + faixa na testa */ }
};
HB.ZOMBIES.parkour = {
  id: 'parkour', name: 'Zumbi do Parkour', hp: 300, speed: 1.8, weight: 3,
  onReachPlant: function (z, p, g) {
    if (z.data.jumped || p.def.tall) return false;          // come normalmente
    z.state = 'jump'; z.data.jumpT = 0; z.data.fromX = z.x; z.noBlock = true; z.untargetable = true;
    return true;
  },
  update: function (z, dt, g) {
    if (z.state !== 'jump') return;                          // undefined -> comportamento padrão
    var k = (z.data.jumpT += dt) / 0.8;
    z.x = z.data.fromX - 120 * Math.min(1, k); z.yOff = -Math.sin(Math.min(1, k) * Math.PI) * 70;
    if (k >= 1) { z.state = 'walk'; z.yOff = 0; z.noBlock = false; z.untargetable = false; z.data.jumped = true; z.speedMul = 1 / 1.8; }
    return true;                                             // pula o padrão enquanto salta
  },
  draw: function (ctx, z) { /* ... */ }
};
```

`HB.zombieRig(ctx, z, {coat, pants, shirt, tie, skin, hat(ctx,z), armLost})` é o boneco base provisório em
zombies.js (o especialista pode substituir; mantenha o nome se outros usarem).

---

## 8. Projéteis — `game.shoot(opts)` → `pr`

```js
g.shoot({
  kind: 'straight',          // ou 'lobbed' (arco)
  x, y,                      // origem (lógica)
  row,                       // linha (straight; lobbed usa target.row)
  damage: 20,
  type: 'straight',          // padrão: 'straight' p/ reto, 'lobbed' p/ arco (ver tipos de dano §9.2)
  speed: 480, dir: 1,        // straight: px/s; dir -1 = para a esquerda
  pierce: false,             // true = atravessa todos | n = quantos atravessa (não atravessa escudo, a menos que ignoreShield)
  ignoreShield: false, ignoreArmor: false,
  slow: 0, slowFactor: 0.5, stun: 0, freeze: 0,    // status aplicados no acerto (s)
  splash: { radius: 70, damage: 15 },             // respingo em volta do alvo (lobbed: tipo 'lobbed'; straight: 'ground')
  target: zumbi,             // lobbed: alvo (mira na posição prevista e persegue — homing)
  flight: 0.9, arc: 140, homing: true,            // lobbed: duração (s), altura do arco (px)
  sprite: 'corn',            // 'corn'|'ice'|'ball'|'spear'|'chunk'|'seed' ou função(ctx, pr)
  color, r: 9, spin: 0,      // cor (ball/seed e partículas de impacto), raio de colisão/desenho, giro (rad/s)
  draw: function (ctx, pr, g) {},     // desenho custom; ctx já transladado para (pr.x, pr.y) e rotacionado por pr.rot
  onHit: function (pr, z, g) {},      // retorne true para cancelar o dano padrão (ex.: raio em cadeia)
  onLand: function (pr, g) {},        // lobbed: ao tocar o chão (antes do dano)
  source: p, life: 6, range: 1320, data: {}
});
```

- Reto: anda na linha; acerta o zumbi mirável mais próximo cuja caixa (`|z.x - pr.x| < z.w/2 + pr.r`) cobre o
  projétil, uma vez por zumbi (pierce). Some fora da tela ou após `life`.
- Arco: parábola de `(x,y)` até a posição prevista do alvo; ao pousar checa **guarda-chuva**, depois acerta o
  alvo (ou o zumbi mais próximo a < 60px) e aplica `splash`. Projéteis em arco são desenhados por cima de tudo.
- Registrar sprite reutilizável: `HB.projSprites.semente = function (ctx, pr) { ... }` (origem no centro).
- Projéteis vêm de um pool; não guarde referência a `pr` depois que ele morreu (`pr.dead`).

---

## 9. API da batalha (`game` = `HB.game`, recebido em todos os hooks)

### 9.1 Estado público (leitura; mude só o que estiver indicado)

```
game.level, game.levelId, game.world, game.theme ('day'|'night'|'rain'), game.rng (determinístico: use-o na simulação!)
game.rows (linhas ativas), game.rowActive[row], game.time (s de simulação), game.dew, game.speed (1|2), game.paused
game.phase ('intro'|'play'|'won'|'lost'), game.result ('playing'|'won'|'lost')
game.plants[], game.zombies[], game.projs[], game.dews[], game.graves[], game.mowers[row], game.grid[row][col]
game.stats, game.data ({} livre para scripts de fase), game.director, game.cards, game.conveyor, game.boss, game.reward
```

**Use sempre `game.rng`** (não `Math.random`) em lógica de simulação, para o debug/balanceamento ser reproduzível.
`Math.random`/`HB.util.rand` só para efeitos visuais.

### 9.2 Dano em zumbis

```js
game.damageZombie(z, amount, opts) -> dano absorvido
// opts: { type, ignoreShield, ignoreArmor, slow, slowFactor, stun, freeze, source, silent, noFlash, force }
// type: 'straight' (bloqueado por escudo frontal) | 'lobbed' | 'explosion' | 'ground' | 'lightning' | 'fire' | 'bite' | 'mower'
// Ordem: def.onDamage -> escudo (só straight) -> armadura (sobra passa) -> vida -> status -> flash -> som -> morte.
// Morte por explosion/fire/lightning = cinzas. game.lastHitShield = true se o escudo bloqueou.
game.killZombie(z, { kind: 'normal'|'ash'|'mower'|'vanish' })
game.healZombie(z, amount) -> curado
game.slowZombie(z, s, factor=0.5), game.stunZombie(z, s), game.freezeZombie(z, s), game.burnZombie(z, s, dps)
game.changeLane(z, row) -> bool    // anima a troca; false se a linha não existe/está inativa
game.neighborRows(row) -> [linhas ativas vizinhas]
```

### 9.3 Consultas (retornam só zumbis **miráveis**: vivos, não `untargetable`, fora da lápide, `x < HIT_MAX_X`)

```js
game.firstZombieInRow(row, fromX, toX?) -> z|null   // menor x à direita de fromX, e x < VISIBLE_X (alvo de atiradores)
game.zombieAhead(row, x, range?) -> bool
game.zombiesInRow(row, x0, x1, out?) -> array
game.zombiesInRadius(x, y, r, out?) -> array        // distância dos pés (z.x, z.y)
game.nearestZombie(x, y, maxDist, excludeArray?) -> z|null
game.aliveZombies() -> n, game.fieldHp() -> soma de vida+armadura+escudo
game.findBlocker(z) -> planta que bloqueia z
```

⚠ Sem `out`, `zombiesInRow`/`zombiesInRadius` devolvem **o mesmo array temporário** (`game._q`) — copie
(`.slice()`) ou passe seu próprio array se for chamar outra consulta/dano dentro do loop (dano pode disparar hooks).

### 9.4 Áreas

```js
game.explode(x, y, radius, damage, {type:'explosion', noFx, noGraves, source}) -> n atingidos   // círculo; destrói lápides
game.explodeTiles(row, col, r=1, damage, opts) -> n   // bloco (2r+1)×(2r+1) tiles; Romã = (row,col,1,1800)
game.damageRow(row, damage, {type:'fire', graves:true}) -> n   // linha inteira (Pimenta); use HB.fx.flameRow para o visual
```

### 9.5 Plantas

```js
game.placePlant(id, row, col, {force, silent}) -> p|null   // sem custo (debug/efeitos); o HUD usa isso + cobrança
game.canPlace(id, row, col) -> bool
game.removePlant(p, cause)   game.damagePlant(p, amount, {zombie, type, cause}) -> dano   game.healPlant(p, amount)
game.stunPlant(p, s)         game.plantAt(row, col)       game.plantsInRow(row, out?)
game.neighbors(row, col, out?, includeSelf?) -> plantas nas 8 casas   game.plantsInRadius(x, y, r, out?)
```

### 9.6 Zumbis, orvalho, lápides, UI

```js
game.spawnZombie(id, row?, {x, grave:true, rising, hp}) -> z   // row omitida = linha aleatória balanceada
game.spawnDew(x, y, {value=25, sky, vx, vy}) -> gota          // de planta: pula e cai perto; sky: cai do céu
game.addDew(n)
game.addGrave(row, col, hp?) / game.graveAt(row, col) / game.destroyGrave(g)
game.banner(text, {color, time=3, size=72})                   // faixa central (hordas, avisos)
game.hint(text, {time})  game.clearHint()                     // caixa de dica (tutorial); time 0 = fica
game.arrow(x, y, {dir:'down'|'up'|'left'|'right', time})  game.clearArrows()
game.cardRect(plantId) -> {x,y,w,h}   game.tileRect(row, col)
game.sfx(name, opts)    // = HB.audio.play
game.on(evento, fn(data, game))   game.emit(evento, data)
```

Eventos emitidos pelo core: `start`, `plant` (p), `plantRemoved` ({plant, cause}), `spawn` (z), `zombieDie` (z),
`collect` (gota), `wave` ({index, big, final}), `mower` (carrinho), `graveDestroyed` (g), `win`, `lose` (z).
Além dos listeners, `level.onEvent(game, nome, data)` recebe todos.

---

## 10. Fases e mundos (`levels.js`)

### 10.1 Mundo e fase

```js
HB.WORLDS = [ { id: 1, name: 'Quintal ao Sol', theme: 'day', music: 'day', levels: ['1-1', ...] }, ... ];
HB.LEVEL_ORDER = ['1-1', '1-2', ..., '3-6'];   // ordem de desbloqueio (save.isLevelUnlocked)

HB.LEVELS['2-1'] = {
  id: '2-1', world: 2,             // id do mundo (tema/música vêm dele)
  title: 'Noite Sem Fim',          // nome exibido no mapa; name (opcional) substitui "Fase 2-1" no HUD
  theme: 'night',                  // opcional: sobrescreve o tema do mundo ('day'|'night'|'rain')
  rows: 5,                         // 1 | 3 | 5 (ou array de linhas físicas, ex. [1,2,3])
  startDew: 50,                    // orvalho inicial (padrão 50)
  skyDew: 0.3,                     // multiplicador de frequência do orvalho do céu (padrão: 1 dia, 0.3 noite, 0 esteira); false = nenhum
  plants: ['milho', ...],          // cartões fixos (pula a seleção). Omitido + choosePlants = jogador escolhe
  choosePlants: true,              // a cena 'seeds' é usada (se existir)
  forcedPlants: ['orvalheira'],    // sempre incluídas
  seedSlots: 6,                    // limite de cartões (6 no mundo 1, 8 depois)
  reward: 'bambu',                 // planta desbloqueada ao vencer (null = troféu)
  tombstones: [[1, 6], [3, 7]],    // ou { count: 5, minCol: 4, maxCol: 8 }  (bloqueiam plantio; explosões destroem)
  conveyor: { plants: { milho: 3, coco: 1, roma: 1 }, interval: 4, max: 9, first: 1.2 },  // modo esteira (custo 0)
  //   opcionais: sequence: ['milho','coco',...] (ordem fixa dos primeiros cartões; depois sorteia por plants),
  //   fastCount: 5, fastInterval: 2.6 (os N primeiros cartões chegam a cada fastInterval s)
  noMowers: false,                 // true = sem carrinhos
  survival: false,                 // sobrevivência: salva recorde de ondas; use waves.mode 'gen' sem count
  waves: { ... },                  // §10.2
  starRule: function (stats, game) { return 1..3; },   // padrão: 1 + (sem carrinho usado) + (nenhuma planta perdida)
  starText: ['Vencer', 'Não usar carrinho', 'Não perder plantas'],  // para a UI mostrar a regra
  zombiesPreview: ['comum', 'capacete'],  // (opcional, para a tela de seleção) — senão derive das ondas
  onStart: function (game) {},     // ao criar a batalha (tutorial: game.hint/arrow)
  onUpdate: function (game, dt) {},
  onEvent: function (game, name, data) {}
};
```

Chefe: inclua o zumbi `boss: true` numa onda (ex.: primeira onda `[{ id: 'reimomo', row: 2 }]`); a barra aparece
sozinha. A fase termina quando o diretor terminou **e** não há zumbis vivos (chefe incluso).

### 10.2 Ondas (`HB.WaveDirector`, detalhes no cabeçalho de `waves.js`)

Lista explícita:

```js
waves: {
  firstDelay: 18, interval: 25, minInterval: 12, decay: 0.95,   // timing automático
  earlyFraction: 0.3, minGap: 6,      // próxima onda adianta (2.5 s) se o campo cair abaixo de 30% da vida da onda
  minSpawnGap: 8,                     // ...mas nunca antes de 8 s após o último nascimento (sem hordas empilhadas)
  spread: 2, bigSpread: 5,            // espalhamento do nascimento dentro da onda (s)
  flagZombie: 'estandarte',           // entra na frente de cada grande horda (se existir; null desliga)
  list: [
    ['comum'],
    ['comum', 'capacete'],
    { zombies: [{ id: 'comum', count: 5 }, { id: 'capacete', row: 2, delay: 1 }], big: true },   // "Uma grande horda se aproxima!"
    { zombies: ['panela'], delay: 30, graves: 3, graveIds: ['comum'], message: 'Cuidado!' }
  ]
}
```

A última onda mostra “ONDA FINAL!”. Grandes hordas viram bandeiras na barra de progresso.
Gerador (sobrevivência): `{ mode: 'gen', count?: 20, budget: 2, growth: 0.9, bigEvery: 5, bigMult: 2.5,
maxPerWave: 40, pool: { comum: 10, capacete: { weight: 6, from: 2 }, ... } }` — custo = `HB.ZOMBIES[id].weight`.
`director.index` (ondas iniciadas), `.total`, `.done()`, `.progress()`, `.flags()`, `.skip()`.

## 11. Save (`HB.save`)

Chave `localStorage` **`hortabrava.v1`** (sempre com try/catch; sem storage funciona em memória).

```js
HB.save.get()                     // objeto vivo { v, progress, settings }
HB.save.get('settings.sfx')       HB.save.set('settings.music', false)     HB.save.patch({ settings: { volume: 0.5 } })
HB.save.write()                   // grava após mutar get() diretamente
HB.save.reset()                   HB.save.available()     HB.save.onChange(fn(path))
HB.save.settings() -> { sfx, music, volume, autoCollect, showFps }
HB.save.progress() -> { completed: {'1-1': 3}, unlockedPlants: ['milho', ...], seenZombies: {comum: true}, survivalBest, allUnlocked }
HB.save.isPlantUnlocked(id)  unlockPlant(id)  levelStars(id)  isLevelCompleted(id)  completeLevel(id, stars) -> prev
HB.save.isLevelUnlocked(id)  markZombieSeen(id)  setSurvivalBest(n)
```

Planta inicial desbloqueada: `milho`. A batalha marca zumbis vistos (almanaque) e salva vitórias/recordes.

Modo de perfil (usado pelo `HB.cloud`): `HB.save.enterProfileMode(sink)` tira o progresso da chave do aparelho
(ela passa a guardar só `settings`/`ui` e o progresso "legado" de antes das contas); cada `write()` chama
`sink(progress)`. Extras: `HB.save.setProgress(p)` (troca tudo, sanitizado), `defaultProgress()`,
`sanitizeProgress(p)`, `inProfileMode()`, `takeLegacyProgress()` (devolve e remove o progresso legado, ou `null`).

## 11b. Nuvem (`HB.cloud`, js/core/cloud.js)

Backend: funções RPC `hb_*` num schema próprio (`hortabrava`) do projeto Supabase; o cliente só usa a chave
publicável. `POST {BASE}/rest/v1/rpc/<fn>` com `apikey`/`Authorization: Bearer <chave>`; erros vêm como HTTP 400
`{ message: "hb:<código>" }`. Timeout de 10 s → código `rede`.

```js
HB.cloud.enabled                    // false se window.HB_CLOUD_DISABLED
HB.cloud.status                     // 'ok' | 'syncing' | 'pending' | 'offline'     HB.cloud.onStatus(fn(status))
HB.cloud.player                     // { id, username, displayName, avatar, stars, levelsDone, survivalBest, updatedAt } | null
HB.cloud.isLoggedIn()  username()  lastUsername()  isDirty()  hasSessionStored()  needsLogin (sessão expirou)
HB.cloud.register(user, senha, nome, avatar) -> Promise<player>    // valida: apelido /^[a-z0-9_.-]{3,20}$/, senha ≥ 6
HB.cloud.login(user, senha) -> Promise<player>
HB.cloud.resume() -> Promise<'none'|'ok'|'offline'|'invalid'|'error'>   // boot
HB.cloud.syncNow({ keepalive }) -> Promise<bool>    // nunca rejeita; mescla antes se ainda não mesclou nesta sessão
HB.cloud.refresh() -> Promise<bool>                 // mescla de novo com o servidor e envia
HB.cloud.updateProfile(nome|null, avatar|null)  logout()  deleteAccount(senha)  resetProgress()  (época +1)
HB.cloud.leaderboard(limite<=100) -> Promise<[{ username, displayName, avatar, stars, levelsDone, survivalBest }]>
HB.cloud.ping()  rpc(fn, args, { timeout, keepalive })  merge(servidor, local, localMaisNovo)  message(err) (pt-BR)
HB.cloud.avatarPlant(i) -> id de planta (HB.PLANT_ORDER[i % n])    avatarCount()    localStats()
```

- Sessão em `localStorage["hortabrava.session"]` (`{ token, username, player }`), último apelido em
  `hortabrava.lastUser`, cache de progresso por conta em `hortabrava.p.<apelido>` (`{ progress, t, dirty }`).
- Toda gravação do `HB.save` passa pelo sink: se o JSON do progresso mudou, grava o cache, marca pendente e envia
  após 1,5 s (debounce). Reenvio: evento `online`, a cada 30 s, e `fetch keepalive` ao esconder a aba/`pagehide`.
  Ao voltar para a aba depois de 60 s, mescla de novo (outro aparelho pode ter jogado).
- Mescla (login, retomada, reconexão): maior estrela por fase, união de plantas e zumbis vistos, maior recorde;
  outros campos vêm do lado mais recente; `progress.epoch` maior vence inteiro ("Apagar progresso" com conta).
  Se o resultado difere do servidor, é reenviado. O progresso legado do aparelho entra na primeira conta logada.
- Envio sempre manda `p_avatar` atual (no servidor, `p_avatar` nulo viraria 31).

`HB.form` (account.js): formulário HTML sobre o canvas (`F.open('right'|'center', cls) -> painel`, `F.close()`,
`F.layout()`, `F.logicalRect()`), posicionado pelo retângulo do canvas e pelo `visualViewport` (teclado aberto).
As cenas que o abrem chamam `F.close()` no `exit`. `HB.input` ignora atalhos/bloqueios quando o alvo é um campo.

## 12. FX (`HB.fx`) — cosmético, nunca afeta a simulação

```js
HB.fx.burst(x, y, { count, color|colors, speed:[a,b], life:[a,b], size:[a,b], gravity, shape:'circle'|'square'|'leaf'|'spark'|'star',
                    angle, spread, drag, layer:'front'|'back', outline })
HB.fx.text(x, y, '+25', { color, size, life, vy })
HB.fx.shake(intensity=8, dur=0.3)     HB.fx.flash(color, alpha, dur)
HB.fx.ring(x, y, { radius, color, life, width })     HB.fx.explosion(x, y, radius)
HB.fx.smoke(x, y, { count, radius, color })          HB.fx.splat(x, y, color, { count })
HB.fx.debris(x, y, { vx, vy, spin, life, ground, color, w, h, draw(ctx, d) })   // capacete caindo etc.
HB.fx.bolt(x1, y1, x2, y2, { color, life, width })   HB.fx.flameRow(y, x0, x1)
HB.fx.reset() update(dt) drawBack(ctx) draw(ctx) drawScreen(ctx) shakeX shakeY count()   // usados pelo core
```

A batalha chama `reset` ao começar, `update` dentro do passo de simulação, `drawBack` sob as entidades,
`draw` sobre elas, `drawScreen` por último (fora do tremor). Pool de partículas com teto `CFG.PARTICLE_CAP`.
O especialista de fx pode **adicionar** funções; plantas que usarem uma função nova devem checar se existe.

## 13. Áudio (`HB.audio`)

```js
HB.audio.unlock()   HB.audio.play(name, { vol, pitch })   HB.audio.music('menu'|'day'|'night'|'rain'|'boss'|null)
HB.audio.stopMusic()   HB.audio.applySettings()   HB.audio.setVolume(v)   HB.audio.ready
```

Nomes que o **core já chama**: `plant, select, error, shovel, dew` (coletar), `produce` (planta gera gota),
`hit, hitMetal, armorBreak, zombieDie, chomp` (mordida contínua), `bite` (planta devorada), `groan, mower,
wave` (grande horda), `finalWave, ready` (“Preparar”), `go` (“PLANTAR!”), `pop` (prêmio cai), `reward, win, lose,
explode, splat` (arco errou), `thunder` (relâmpago na chuva), `click` (botões, pausa).
Sugeridos para plantas/zumbis: `shoot, freeze, fire, zap, pop`. Nomes desconhecidos tocam um blip genérico.
A batalha liga a música `world.music || theme` ao “PLANTAR!” e chama `music(null)` na derrota/prêmio;
as cenas de menu chamam `music('menu')`. `play` deve limitar repetições muito próximas e nunca lançar.

## 14. UI e arte

### `HB.ui` (widgets.js)

```js
HB.ui.text(ctx, str, x, y, { size=28, color, stroke, lw, align, baseline, weight=900, shadow, maxWidth })
HB.ui.textBlock(ctx, str, x, y, maxW, { size, lineH, ... }) -> altura   HB.ui.wrap(ctx, str, maxW, size) -> linhas
HB.ui.panel(ctx, x, y, w, h, { style:'wood'|'paper'|'dark'|'green'|'blue'|'stone', r, lw, shadow })
HB.ui.dim(ctx, alpha)   HB.ui.stars(ctx, x, y, n, total=3, size)   HB.ui.font(size, weight)
new HB.ui.Button({ x, y, w, h, label, sub, icon, iconSize, style:'green'|'wood'|'red'|'blue'|'gold'|'gray'|'purple',
                   size, r, onClick(btn), enabled: bool|fn, visible: bool|fn, toggle: { get(), set(v) }, sound, data })
HB.ui.handle(buttons, 'pointerdown'|'pointermove'|'pointerup', p) -> consumiu?     HB.ui.drawAll(ctx, buttons)
```

Botões dão feedback de pressão, tocam `click` e disparam no `pointerup` dentro da área (+6px de folga).

### `HB.art` (art.js)

```js
art.PAL (paleta)  art.shade(cor, -1..1)  art.mix(c1, c2, t)  art.rgba(cor, a)
art.lin(ctx, x0,y0,x1,y1, c0, c1, c2?)  art.rad(ctx, x,y,r0,r1,c0,c1)  art.vol(ctx, x,y,r, base)  // gradiente "volume"
art.ellipse(ctx, x,y,rx,ry, fill, lw?, rot?)  art.circle(ctx, x,y,r, fill, lw?)  art.rrect(ctx, x,y,w,h,r, fill, lw?)
art.rrectPath(...)  art.poly(ctx, [x0,y0,...], fill, lw?, open?)  art.finish(ctx, fill, lw?, strokeColor?)
art.stroke2(ctx, pathFn, w, color, lw?)   // traço grosso com contorno (braços, cabos)
art.stem(ctx, x0,y0, cx,cy, x1,y1, w, color)   art.leaf(ctx, x,y, len, wid, ang, fill, lw?, noVein?)
art.shadow(ctx, x,y, rx,ry, alpha?)  art.eye(ctx, x,y,r, {lookX, lookY, blink, pupil, sclera, iris, angry, sad, lid})
art.brow(ctx, x,y,w, ang, lw)  art.mouth(ctx, x,y,w, 'smile'|'grin'|'open'|'o'|'frown'|'flat'|'zombie', open)  art.blush(ctx,x,y,r)
art.star(ctx, x,y,r, fill, lw, n, inner)  art.sparkle(ctx, x,y,r, color)  art.dewDrop(ctx, x,y,r, t, glow?)
art.icon(ctx, nome, x,y, s, color?)   // pause play speed shovel restart home gear lock star starEmpty sound soundOff
                                      // music musicOff fullscreen back close check book map trophy flag skull plus
art.drawCached(ctx, key, x,y,w,h, drawFn(c))   art.clearCache(prefix?)   // cache offscreen (limpo no resize)
art.tinted(ctx, bx,by,bw,bh, [[cor, alpha], ...], drawFn(c), holder?)  // tinta só os pixels desenhados; holder = cache por entidade (core)
```

`lw` omitido = 3px de contorno; `0` = sem contorno. Outros helpers do core para UI:
`HB.drawSeedCard`, `HB.drawPlantPreview(ctx, def, x, y, scale)`, `HB.drawZombiePreview(ctx, def, x, y, scale)`,
`HB.drawScenery(ctx, theme, [true×5])` (cenário completo, ótimo como fundo de menu — use com `drawCached`),
`HB.THEMES` (paletas por tema).

## 15. Depuração / testes (`HB.debug`)

```js
HB.debug.startLevel(id, plantIds?, { seed, autoCollect, intro }) -> state   // entra na hora, sem fade e sem intro
HB.debug.step(seconds) -> state      // simula sincronamente SEM renderizar (ignora pausa) — simulações rápidas
HB.debug.runToEnd(maxSeconds=600) -> state   // até result != 'playing' (prêmio fica pendente)
HB.debug.setTimeScale(n)             // 0.1..50 (tempo real acelerado, renderiza 1x por quadro)
HB.debug.setSpeed(1|2)  HB.debug.pause(bool)  HB.debug.setAutoCollect(bool)  HB.debug.collectReward()
HB.debug.addDew(n=1000) -> dew     HB.debug.place(plantId, row, col, force?) -> bool (grátis)
HB.debug.spawn(zombieId, row, x?) -> uid    HB.debug.killAll()   HB.debug.skipWave()
HB.debug.unlockAll()  HB.debug.resetSave()  HB.debug.game() -> HB.game   HB.debug.tap(x, y)  (toque lógico)
HB.debug.state() -> { scene, fps, particles, levelId, phase, result ('playing'|'won'|'lost'), time, dew, wave, waves,
                      pendingSpawns, plants, zombies, projectiles, dews, mowersLeft, paused, speed, rewardPending, stars,
                      stats, plantList ['milho@2,1:300'], zombieList ['comum@2:840:200'] }
```

URL: `index.html?level=1-3` entra direto na fase (com a nuvem, depois do login/retomada); `?fps=1` mostra FPS.
Testes antigos desligam a nuvem com `require('./nocloud')(browser)`; `tests/cloud.test.js` cobre as contas
(servidor simulado por `page.route`, ou `--live` contra o servidor real com conta `qa_*` descartável).
Teste de fumaça: `node tests/smoke.js /pasta/para/screenshots` (Chromium do Playwright, abre via `file://`).
Exemplo de simulação de balanceamento:

```js
HB.debug.startLevel('1-4', ['orvalheira','milho','coco','roma'], { seed: 1, autoCollect: true });
for (let r = 0; r < 5; r++) { HB.debug.place('orvalheira', r, 0); HB.debug.place('milho', r, 1); }
HB.debug.runToEnd(400);   // -> { result: 'won', time: 231.5, mowersLeft: 5, ... }
```

## 16. Checklist do especialista

- [ ] Só editei os arquivos do meu papel; não mudei a assinatura de nada deste documento.
- [ ] `draw` funciona com `game === null` e `p.data` vazio (pré-visualização).
- [ ] Desenhos cabem em `bounds` (padrão ou declarado) — senão o flash corta o desenho.
- [ ] Lógica usa `game.rng`, `dt` e estado em `p.data`/`z.data` (nada de `setTimeout`).
- [ ] Textos em pt-BR, com acentuação correta.
- [ ] `node --check` em tudo e `node tests/smoke.js` sem erros de console.
