# Notas do especialista de plantas

Arquivo: `js/content/plants.js` (16 plantas, ids exatamente como no DESIGN §5).
Testes: `node tests/plants.test.js [pasta]` (Playwright; 43 verificações de mecânica + folhas de screenshots).

## Campos de texto para a UI (almanaque / cartões)

Todos os campos do contrato (§6.1) estão preenchidos. Além de `name`, `desc` e `stats`, cada planta tem
**um campo extra opcional**:

| Campo | Exemplo | Uso sugerido |
|---|---|---|
| `name` | `'Caju-Relâmpago'` | título |
| `desc` | `'A castanha funciona como para-raios! …'` | descrição (1–2 frases) |
| `stats` | `'Dano: 40 → 30 → 23 → 17 · Até 4 zumbis · Cadência: 2,5 s'` | linha de status |
| `special` *(novo)* | `'Raio ignora escudos e guarda-chuvas'` | linha "Especial:" no almanaque |
| `cost`, `recharge`, `hp`, `startRecharge` | números | "Custo", "Recarga", "Vida" (instantâneas não têm `hp`: mostre "—") |

`startRecharge` usado: coco 10, pinha 10, roma 20, pimenta 20 (o balanceamento pode mudar).
`cardScale` ajustado por planta para caber no cartão (cardo 1.25, pinha 1.15, pimenta 1.05, caju 0.9,
jabuticaba 0.88, dioneia/abacaxi/cebola 0.92). `bounds` maiores declarados para dioneia (bote), roma (inchaço),
pimenta (chamas), abacaxi (braço), caju e jabuticaba; cardo tem `bounds` baixo.

## Sons usados (`HB.audio.play`)

Do core/§13: `shoot`, `explode`, `chomp`, `select`.
Específicos das plantas (todos já existem no `audio.js` atual): `shootIce` (Hortelã), `spear` (Bambu),
`lob` (Abacaxi), `zap` (Caju), `heal` (Babosa, só quando curou algo), `mineArm` (Pinha armou), `fuse`
(Romã/Pimenta ao plantar), `fire` (Pimenta explode), `gulp` (Dioneia engole), `burp` (Dioneia termina de
mastigar), `stink` (Cebola desvia zumbi). `produce` é tocado pelo core no `spawnDew` da Orvalheira.

## Projéteis registrados em `HB.projSprites`

`mintIce` (cristal + folha de hortelã), `bambooSpear` (lança de bambu), `pineChunk` (cubo de abacaxi com casca),
`jabuti` (bolinha roxo-preta). O Milho usa o `corn` do core.

## Mecânicas (resumo do que foi implementado)

- **Atiradores** (milho, milhoduplo, hortela, bambu, jabuticaba, caju, abacaxi): primeiro tiro sorteado entre
  0,2 e 1,2 s após plantar e cadência com ±5% (via `game.rng`) para plantas iguais não ficarem sincronizadas.
  Ficam "prontos" e disparam assim que um zumbi aparece na linha.
- **Pinha-Mina** (visual: fruta-do-conde, que é o que "pinha" significa na maior parte do Brasil): arma em 14 s
  (anel de progresso + "zzz"). Desarmada é bloqueadora comum (pode ser comida). Armada: quando a frente de um
  zumbi passa de `p.x + 36`, causa 1800 (`explosion`) aos zumbis da linha com `x ∈ [p.x−80, p.x+95]`.
- **Cardo** (`ground: true`): a cada 1 s, 20 de dano `ground` a todos os zumbis da linha com `|z.x − p.x| ≤ 62`.
- **Dioneia**: alcance `z.x ∈ [p.x−30, p.x+146]`; bote de 0,32 s; engole (`killZombie kind:'vanish'`) e mastiga
  40 s. Zumbis "grandes" levam mordida de 400 (`type:'bite'`, ignora escudo) e a dioneia descansa 4 s.
  Grande = `z.boss || def.boss || def.noEat || id === 'brutamontes' || id === 'reimomo'`.
- **Caju**: carrega 0,35 s; 40 no primeiro zumbi da linha, depois salta para o zumbi mais próximo a ≤175 px
  (inclusive linhas vizinhas), ×0,75 por salto, até 4 alvos (`type:'lightning'`).
- **Babosa**: a cada 2 s cura 60 nas 8 casas vizinhas (não a si mesma, não instantâneas).
- **Cebola** (`onBitten`): troca o zumbi para uma linha vizinha ativa (sorteio com `game.rng` se houver duas).
  Ignora zumbis com `boss`/`def.boss`/`def.noLaneChange`. Marca `z.data.onionRow`.
- **Romã/Pimenta**: `instant`, pavio de 1 s; Romã = `explodeTiles(row, col, 1, 1800)`; Pimenta =
  `damageRow(row, 1800, {type:'fire'})` + `HB.fx.flameRow`.

## Para o especialista de zumbis

- **Brutamontes esmagando o Cardo**: `findBlocker` ignora plantas `ground`, então o brutamontes precisa procurar
  o cardo ele mesmo (ex.: no `update`, `game.plantAt(z.row, HB.grid.colAt(z.x - 30))` com `p.def.ground`) e
  chamar `game.damagePlant(p, 9999, { type: 'crush', zombie: z })` ou `removePlant(p, 'crushed')`.
- Flags lidas pelas plantas (opcionais): `def.noEat` (Dioneia só morde, não engole), `def.noLaneChange`
  (Cebola não desvia). Brutamontes e Rei Momo já são reconhecidos pelo id.
- O Parkour deve respeitar `p.def.tall` (só o Coco-Muralha tem).

## Observações sobre o core

- Nenhum bug encontrado no core. Tudo foi feito com a API documentada.
- O teste de fumaça "milhos estão atirando (projéteis > 0)" depende do instante exato em que a página é
  inspecionada após `step(5.5)` (rajadas sincronizadas podem deixar 0 projéteis no ar por alguns quadros).
  Com a dessincronização das plantas ele passa, mas continua sensível a tempo.
