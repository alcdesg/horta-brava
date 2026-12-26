# Notas — Áudio e FX (especialista audio/fx)

Arquivos: `js/core/audio.js`, `js/game/fx.js`, teste `node tests/audiofx.test.js [pasta]`.
A API de ARCHITECTURE §12/§13 está mantida; tudo abaixo é **acréscimo**.

## HB.audio

- 100% WebAudio sintetizado. Cadeia: efeitos → `sfxBus` / música → `musBus` → compressor mestre → volume → saída.
- O `AudioContext` só nasce com ativação real do usuário (sem aviso de autoplay no console). No iOS um buffer
  vazio é tocado dentro do gesto. Escuta `pointerdown/touchend/click/keydown` por conta própria até o contexto
  rodar (e volta a escutar se o iOS "interromper" o áudio). Suspende com a aba oculta e retoma ao voltar.
- `play(name, {vol, pitch, pan})`: nunca lança. Variação aleatória de tom por som. Limites: intervalo mínimo
  por nome (tempo real), no máx. 9 vozes novas a cada 60 ms e 26 simultâneas (exceto sons de prioridade:
  UI, ondas, explosão, vitória...). Com `timeScale > 3` os sons repetitivos de combate são reduzidos.
  `HB.debug.step(120)` toca cerca de 7 sons no total.
- Nome desconhecido: blip genérico bem baixinho (como diz o contrato) e conta em `HB.audio.stats.unknown`.
- Extras: `has(name)`, `vibrate(ms|padrão)`, `current()`, `NAMES`, `ALIASES`, `TRACKS`, `stats`,
  `renderOffline(name|'music:day', s)` (teste).

### Efeitos (67)
UI: `click select seedLift error toggle back page` · plantar: `plant plantDrop shovel dew coin produce heal`
tiros: `shoot shootIce shootFire spear lob whoosh puff` · impacto: `hit hitMetal metal armorBreak splat smash thump jump bounce land`
comer: `chomp bite gulp burp` · zumbis: `groan zombieDie rise bossRoar bossDie hiss summon umbrella stink`
elementos: `freeze fire zap thunder rain splash` · explosão: `fuse mineArm explode boom confetti`
defesa/ondas: `mower wheelbarrow wave finalWave ready go` · prêmios: `pop star unlock reward win lose`
Aliases (95), ex.: `deny/buzz→error`, `throw/catapult→lob`, `roar→bossRoar`, `clang→metal`, `squash→smash`,
`explosion→explode`, `swallow→gulp`, `spark/shock→zap`, `landing→land`, `fart/gas→stink`.

### Músicas (sequenciador com agendamento antecipado, fade cruzado de 1,1 s)
`menu` (Dó maior, marimba, 100 bpm), `day` (Sol maior, saltitante, 118), `night` (Lá menor, sinos com eco, 84),
`rain` (Ré menor, cordas tensas e tons, 126), `boss` (Mi menor, metais e caixa, 144), `win` (loop alegre curto),
`lose` (loop melancólico). Aliases: `title/map/almanac/seeds/settings→menu`, `storm→rain`, `fog/moon→night`,
`survival/final/horde→boss`, `victory/result→win`, `defeat/gameover→lose`; nome desconhecido → `day`.

### Haptics
`navigator.vibrate` só em toque (`HB.input.isTouch()`), com ativação do usuário, `timeScale ≤ 2.5`, intervalo
mínimo de 120 ms. Sons com vibração: `plant`(12 ms), `plantDrop`, `explode`, `boom`, `smash`, `fire`, `mower`,
`wave`, `finalWave`, `go`, `thunder`, `bossRoar`, `bossDie`, `win`, `lose`.
Desliga com `HB.save.set('settings.vibrate', false)` (indefinido = ligado; `save.js` aceita chave nova sem quebrar).

## HB.fx

- Pool fixo de `CFG.PARTICLE_CAP` partículas + pools fixos de textos (48), anéis (32), destroços (40),
  decalques (18), raios (16) e emissores (16). Sem alocação por quadro; com o pool > 60% as contagens caem
  pela metade (e > 85% para 1/4).
- Partículas desenhadas com sprites pré-renderizados por cor (círculo com contorno/brilho, brilho aditivo,
  fumaça macia, folha, estrela, estilhaço de gelo), rotação via `setTransform` (sem save/restore),
  passada aditiva separada para fogo/brilho/faíscas.
- Novas formas em `burst`: `flame glow ember confetti shard dirt drop puff smoke`; opções novas
  `grow, ground, sway, alpha`.
- Novas funções: `hit sparkle leaves dirt drops trail confetti confettiRain freeze fire ash poof heal glow
  shockwave decal zombieParts reducedMotion`. `debris` aceita `shape:'arm'|'hand'|'head'|'bone'|'cloth'|'shard'|
  'plank'|'cone'|'bucket'|'hat'|'helmet'|'rock'`.
- Tremor suave (soma de senos) e flash; com `settings.reducedMotion = true` ou `prefers-reduced-motion` o tremor
  cai a 30% e o flash a 40%.

### Desempenho (Chromium headless, canvas 1920×1080 com escala 1.5, pool cheio 450/450)
`update` ≈ 0,02 ms/quadro, desenho ≈ 0,95 ms/quadro (pico 3–7 ms no 1º quadro, quando os sprites são criados).

## Pontos para o core / UI

1. `HB.fx.update` só roda dentro de `Battle.simStep`. Telas fora da batalha (resultado, título) que quiserem
   `confetti`/`confettiRain` precisam chamar `HB.fx.update(dt)` e `HB.fx.draw(ctx)` por conta própria.
2. Não há toggles de `vibrate` e `reducedMotion` em `save.js`/configurações. As chaves já são lidas aqui;
   a UI pode criar os toggles (`settings.vibrate`, `settings.reducedMotion`).
3. O contrato diz que nome desconhecido toca um blip genérico. Mantive isso, mas bem baixinho.
4. Durante o trabalho o `tests/smoke.js` falhou uma vez em "milhos estão atirando" por causa de edições paralelas
   em `plants.js` (com o HEAD + meus arquivos passava). Na última rodada passou inteiro.
