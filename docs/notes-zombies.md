# Notas do especialista de zumbis

Arquivo: `js/content/zombies.js` (12 zumbis do DESIGN §6 + 2 ids extras).
Testes: `node tests/zombies.test.js [pasta]` (Playwright; 59 verificações de mecânica + screenshots).

## Campos para a UI (almanaque / seleção de sementes)

Todos os zumbis têm `name`, `desc` (1–2 frases bem-humoradas) e `stats` (linha "Vida: … · Velocidade: …").
Números também disponíveis: `hp`, `armor`, `shield`, `speed`, `weight`.

Flags extras (todas opcionais):

| Campo | Em quem | Significado |
|---|---|---|
| `extra: true` | `mirim`, `momoparte` | não faz parte da campanha (não aparece em ondas da fase); `mirim` pode aparecer no almanaque |
| `hidden: true` | `momoparte` | **não mostrar no almanaque nem em listas** (parte invisível do chefe). A batalha marca como "visto" ao nascer — filtre por `hidden` |
| `noGen: true` | `reimomo`, `momoparte` | não usar no gerador de ondas (`weight` 99 por segurança) |
| `big: true` | `brutamontes`, `reimomo`, `momoparte` | zumbi grande |
| `noEat: true` | idem | Dioneia só morde (400), não engole |
| `noLaneChange: true` | idem | Cebola não desvia |

Pré-visualização: `HB.drawZombiePreview` funciona para todos. O `reimomo` declara `bounds` grandes (o carro
real é enorme), mas o `preview` desenha uma miniatura (~0,4×) que cabe na caixa padrão de zumbi (≈160×215 a
partir dos pés). `estandarte`, `guardachuva`, `brutamontes` têm `bounds` mais altos (bandeira, guarda-chuva,
marreta).

## Ids extras

- **`mirim`** — Zumbi Mirim (vida 150, 1,3×, peso 1). Arremessado pelo Brutamontes ao chegar a 50% de vida;
  voa em arco (intocável no ar) e cai ~3–4 casas à frente na mesma linha. Pode ser usado em ondas se quiserem.
- **`momoparte`** — hitbox invisível do carro alegórico nas outras linhas ativas (o chefe fica na linha 2 mas
  o carro cobre o gramado inteiro). Todo dano recebido é repassado ao chefe (carrinho: 1/3). Se for
  "engolido"/removido, vira 400 de dano no chefe e se refaz. Some quando o chefe morre. Não use em fases.

## Mecânicas implementadas

- **Todos**: variação por instância via `game.rng` (escala ±5%, tom de pele, cabelo, marcas, cor do terno e
  gravata no Comum); perdem um braço abaixo de 50% de vida; na morte normal a cabeça voa (70%).
- **comum / estandarte / corredor**: padrão do core. O Porta-Estandarte é o `flagZombie` padrão do diretor.
- **capacete / panela**: armadura com 3 estágios visuais (66% / 33%: rachaduras, amassados, inclina);
  ao zerar cai como destroço (`HB.fx.debris`).
- **escudo**: tampa de lixo frontal (`shield` 800) com amassados e tranco a cada bloqueio; cai como destroço.
- **parkour**: corre a 1,8×; na primeira planta não-`tall` agacha (0,16 s), salta em arco (0,62 s, intocável,
  ~96 px de altura), aterrissa 64 px depois da planta e passa a andar a 1,0×. Come o Coco-Muralha.
- **guardachuva**: `umbrella: true` (bloqueio pelo core); no bloqueio a copa amassa, faíscas e um domo
  translúcido mostra a área protegida.
- **bombeiro** (Mineiro-Dinamite): ao encostar numa planta acende o pavio (2 s, faíscas, bipes acelerando),
  explode destruindo a planta daquele tile (`damagePlant` tipo `explosion`, causa `exploded`) e vira cinzas.
  Morto antes = sem explosão. Tirar a planta com a pá também desarma o golpe (explode no vazio).
- **curandeiro** (Benzedeiro): a cada 2 s cura 30 (vida) dos zumbis a ≤1,5 tile, inclusive ele (anel verde,
  "+" e raminho brilhando 0,5 s antes). Fica parado atrás de outro zumbi na mesma linha (100 px à frente).
- **brutamontes**: não come; marreta em 1,2 s (golpe aos 0,82 s) mata qualquer planta (`crush`, causa
  `crushed`), inclusive o Cardo (procura plantas `ground` ele mesmo). A 50% arremessa o Mirim.
- **reimomo** (chefe): entra rolando até x=1100 (banner + rugido + `music('boss')`). Fases por vida
  (>66%, >33%, resto) alternam **bomba de confete** (mira tracejada em cruz 1,1 s antes + 0,75 s de voo;
  atordoa plantas na cruz 3,5/4/4,5 s; 1/2/3 bombas) e **invocação** (portais 1 s antes; 2/3/4 zumbis cada vez
  mais fortes, limite se já houver >12 em campo). Rola devagar (0,35×; 1,5× na fase 3), para e **tritura**
  (520/s) plantas encostadas na frente do carro em todas as linhas — Cocos seguram o carro. Imune a
  lentidão/atordoamento/congelamento; explosões que pegam várias partes no mesmo passo contam uma vez.
  Morte: 3,6 s de confete, fogos, rei tomba, flash; todos os foliões em campo caem junto.

## Sons usados (`HB.audio.play`)

Do core (chamados pelo core ou por mim): `groan`, `hitMetal`, `armorBreak`, `zombieDie`, `chomp`.
Novos (todos já existem no `audio.js` atual): `jump`, `land`, `fuse`, `boom`, `smash`, `whoosh`, `throw`,
`umbrella`, `heal`, `bossRoar`, `summon`, `confetti`, `bossDie`.

## API exportada

- `HB.zombieRig(ctx, z, look)` — boneco compartilhado (opções no cabeçalho do arquivo).
- `HB.zombieHead(ctx, z, look, pose)` — só a cabeça.

## Observações sobre o core / outros arquivos

- Sem bugs encontrados no core; nada foi editado fora do meu arquivo.
- Telegráfos do chefe, bombas em voo e estrelinhas de atordoamento são desenhados com
  `HB.fx.debris(x, y, { vx: 0, vy: 0, spin: 0, ground: y, life, draw })` (parado no chão, `draw` próprio).
  **fx: por favor mantenham essa semântica** (destroço com vx/vy 0 e `ground === y` fica parado; `draw(ctx, d)`
  recebe `d.life`/`d.max`). A lógica (atordoar, invocar) roda no `update` do chefe, independente do fx.
- O core não tem gancho de desenho por cima das entidades nem forma de um zumbi ocupar várias linhas;
  por isso as partes invisíveis (`momoparte`) e o uso do `debris`. Um `game.on('drawOver')` e um campo
  `rows`/hitbox multi-linha no core simplificariam isso no futuro.
- Para imunidade a status/limitar o flash do chefe (desempenho do `art.tinted` num desenho de 450×600) usei
  `Object.defineProperty` na instância (getters de `slowT/stunT/freezeT` = 0; `flash` limitado a 1 a cada 0,22 s).
- Desempenho: tronco, base da cabeça, chapéus, tampa e marreta são cacheados com `art.drawCached`
  (chaves `zb:*`), animação continua por partes.
- Fases: o chefe esmaga as plantas das colunas 7–8 quando chega; avisar o jogador/fase (não plantar lá).
