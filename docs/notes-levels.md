# Notas — Fases e Menus (especialista levels/ui)

Arquivos: `js/content/levels.js`, `js/ui/scenes.js`, `tests/levels.test.js`. Nenhum arquivo novo precisa entrar no `index.html`.

## Fases (`levels.js`)

- `HB.WORLDS` (3 mundos com `desc`), `HB.LEVEL_ORDER` (22 fases), `HB.LEVELS` (22 + `sobrevivencia`).
- Campos extras lidos só pela UI (o core ignora): `intro` (frase de abertura), `newZombie` (zumbi apresentado),
  `tip` (dica no início da batalha), `maxLost` (tolerância da 3ª estrela), `boss`, `zombiesPreview` (calculado das ondas).
- Utilidades: `HB.levelZombies(lv)`, `HB.levelStarChecks(lv, stats) -> [bool,bool,bool]`, `HB.isSurvivalUnlocked()`,
  `HB.SURVIVAL_ID`, `HB.PLANT_ORDER`, `HB.ZOMBIE_ORDER`.
- Ondas escritas com uma mini-linguagem: `w('comum*3 capacete')`, `big('...', { graves: 2 })`.
- Curva: cada zumbi novo estreia sozinho (ou com no máximo 2 acompanhantes) na fase que o apresenta e só se mistura
  depois; as primeiras ondas de cada fase são pequenas (economia de orvalho começa do zero); grandes hordas a cada ~5 ondas.
  Duração estimada sem adiantamento: 140–350 s (o teste imprime e confere 2,5–5 min).
- Noite (mundo 2): `tombstones { count, minCol, maxCol }`, céu ×0,3 (padrão do core), hordas com `graves`.
- Chuva (mundo 3): `skyDew: 0.8`. 3-3 é esteira; 3-6 tem o `reimomo` logo depois da 1ª grande horda (onda 7, `delay: 22`, banner). Números finais em `docs/BALANCE.md`.
  A dica da 3-6 avisa que o Rei esmaga as colunas 7–8 ao chegar.
- **Regra de estrelas** (mesma em todas): ★ vencer · ★★ não usar nenhum carrinho (`stats.mowersUsed === 0`) ·
  ★★★ sem carrinho **e** `stats.plantsLost <= maxLost` (0 no mundo 1; 1–4 nas fases com Mineiro/Brutamontes/chefe).
  Implementada em `level.starRule` + `level.starText`; a tela de resultado mostra cada critério com ✓/✗.
- Comportamento comum (`onStart/onUpdate/onEvent` de todas as fases): dica inicial, dica "Novo zumbi: …" na 1ª
  aparição de `newZombie`, música `boss` quando um zumbi `boss` nasce.
- Tutorial 1-1: máquina de estados em `g.data.tut` (0 tocar no cartão → 1 tocar no gramado → 2 plantou, cai uma gota
  → 3 coletar → 4 juntar 100 → 5). Usa só `hint/arrow/cardRect/tileRect/spawnDew` e `g.selected` (leitura).
  1-2 tem seta na Orvalheira.

### Contornos no core (sem editar o core)

- **Esteira curada (3-3)**: o core sorteia por peso em `conveyor.cfg.plants`. Em `onUpdate` (que roda no mesmo passo,
  antes de `updateConveyor`), quando `cv.t - dt <= 0` e a esteira não está cheia, troco `cfg.plants` por `{ próximoId: 1 }`
  e ajusto `cfg.interval`. A `cfg` é copiada em `onStart` para não alterar a definição. Depois da sequência, volta a pesos.
  Seria mais limpo um `conveyor.sequence` no core.
- Plantas inexistentes: `HB.startLevel` filtra `level.plants` por `HB.PLANTS[id]` (o core já filtra/avisa também).
- `stats.time` só é preenchido na vitória; na derrota a UI usa `HB.game.time`.
- O recorde anterior da sobrevivência é guardado em `HB.lastSurvivalBest` ao iniciar (a batalha já sobrescreve o save antes do resultado).

## Cenas (`scenes.js`)

`title`, `map`, `seeds`, `almanac`, `settings`, `result`, `credits` + `HB.startLevel(id)`.

- Título: logo animado letra a letra, placa, plantas/zumbis desenhados ao vivo (Milho atira no zumbi), botões
  Jogar (mesma posição de antes: 490,430 300×92), Sobrevivência (bloqueada até 1-8; mostra recorde), Almanaque, Opções, tela cheia.
- Mapa: abas por mundo (bloqueadas até concluir a última fase do mundo anterior; deslizar troca de mundo), caminho
  com nós (1-1 em 230,270), estrelas, próximo nó pulsando, emblemas (chefe, esteira, zumbi novo), painel inferior com
  a fase atual e o zumbi novo. Tocar num nó inicia a fase direto (1-1..1-3) ou abre a seleção.
- Sementes: barra de 6/8 vagas, grade das 16 plantas (bloqueadas em silhueta), detalhes da planta em foco,
  zumbis da fase (não vistos em silhueta), "Começar!". Última seleção em `save.ui.lastSeeds`; planta recém-ganha entra sozinha.
- Almanaque: abas Plantas/Zumbis, silhuetas "???", detalhe com prévia animada, `desc`, `stats`, `special`, custo/recarga,
  onde ganhar/encontrar. Zumbis `hidden` nunca aparecem; `extra` (Mirim) só depois de ver o Brutamontes.
- Configurações: som, música, coleta automática, FPS, vibração (`settings.vibrate`), menos movimento
  (`settings.reducedMotion`), volume (barra arrastável + botões), tela cheia, apagar progresso com diálogo desenhado
  (mantém as configurações).
- Resultado: vitória (estrelas animadas, cartão girando com a planta ganha, critérios, resumo), troféu nas fases sem
  planta, derrota (dica + Tentar de novo / Trocar sementes / Mapa), sobrevivência (ondas, recorde), 3-6 → créditos.
  Músicas `win`/`lose`.

## Testes

`node tests/levels.test.js /pasta` — validador estrutural (ids contra o DESIGN, prêmios, linhas, slots, estreia gentil
de zumbis, duração), navegação por toques em desktop e iPhone deitado (todas as cenas), tutorial, sementes, vitória,
derrota, sobrevivência, créditos, as 23 fases rodando 40 s, esteira curada. Screenshots `desk-*`/`phone-*`.

## Balanceamento (para o time)

Um bot simples (só atiradores + Coco + Romã/Pimenta, 7–9 Orvalheiras) vence 1-1..1-7 e quase sempre 1-8 e 2-1/2-2;
perde do meio do mundo 2 em diante (não usa bem Bambu/Abacaxi/Cardo/Babosa). Mundo 3 já foi reduzido ~20%.
Uma defesa forte completa vence a 3-6 com 3★. Ajustes finos de quantidade/ritmo nas fases 2-4+ e 3-x são bem-vindos.
