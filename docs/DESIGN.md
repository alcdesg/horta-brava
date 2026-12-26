# Horta Brava — Documento de Design

Jogo de defesa de rotas (lane defense) **original**, inspirado no gênero "plantas contra zumbis",
para jogar no celular pelo navegador (também funciona no desktop).

> Regra de originalidade: nomes, personagens, arte, sons e fases são nossos. Não usar nomes,
> visuais ou textos de jogos existentes (nada de "Peashooter", "Sunflower", "Wall-nut", "Crazy Dave",
> cortadores de grama idênticos, etc.). O gênero e as mecânicas gerais são livres.

Idioma de toda a interface: **português do Brasil**.

---

## 1. Tecnologia e restrições

- HTML5 Canvas 2D + JavaScript puro, **sem build, sem bibliotecas, sem imagens externas**.
  Toda a arte é desenhada proceduralmente no canvas (formas, gradientes, contornos).
  Todo o som é sintetizado com WebAudio.
- **Scripts clássicos** (não ES modules) carregados em ordem pelo `index.html`, compartilhando o
  namespace global `window.HB`. Assim o jogo abre até via `file://`.
- Vai rodar dentro de um iframe sandbox (artifact do claude.ai) e também via GitHub Pages:
  - `alert/confirm/prompt` são proibidos → diálogos desenhados no próprio jogo.
  - **Sem service worker**, sem fetch para outros hosts, sem fontes externas obrigatórias
    (pode usar fonte do sistema; Google Fonts opcional com fallback).
  - `localStorage` pode não existir ou lançar exceção → sempre `try/catch`, jogo funciona sem ele.
  - Áudio só inicia após um gesto do usuário (primeiro toque).
  - Fullscreen só a partir de um clique, com `catch`.
- Resolução lógica fixa **1280 × 720** (paisagem). O canvas é escalado para caber na tela
  (letterbox), nítido com `devicePixelRatio` (limitado a 2 para desempenho).
- Alvo: 60 fps em celular médio. Evitar alocações por quadro em loops quentes, limitar partículas.
- Controle: **Pointer Events** (toque e mouse). Alvos de toque grandes (≥ 64 px lógicos).
- Em retrato: overlay "Gire o celular para jogar" com botão "Jogar assim mesmo".

## 2. Estrutura de arquivos (dono de cada arquivo entre colchetes)

```
index.html                 [core]   carrega CSS e scripts em ordem
css/style.css              [core]
js/core/config.js          [core]   constantes (grade, tamanhos, cores base)
js/core/util.js            [core]   matemática, rng, easing, helpers
js/core/art.js             [core]   helpers de desenho (contorno, olhos, sombra, folha...)
js/core/audio.js           [audio]  HB.audio: sons sintetizados + música
js/core/save.js            [core]   HB.save: progresso/configurações (localStorage seguro)
js/core/input.js           [core]   pointer events → coordenadas lógicas
js/core/engine.js          [core]   loop fixo, gerenciador de cenas, escala do canvas
js/game/fx.js              [fx]     partículas, textos flutuantes, tremor de tela
js/game/battle.js          [core]   cena da batalha: grade, entidades, colisões, HUD, ondas
js/game/waves.js           [core]   diretor de ondas
js/content/plants.js       [plants] HB.PLANTS (todas as plantas)
js/content/zombies.js      [zombies] HB.ZOMBIES (todos os zumbis)
js/content/levels.js       [levels] HB.LEVELS, HB.WORLDS
js/ui/widgets.js           [core]   botões, painéis, texto com contorno
js/ui/scenes.js            [ui]     título, mapa de fases, seleção de sementes, almanaque,
                                    configurações, vitória/derrota
js/main.js                 [core]   boot
tests/                     [qa]     testes Playwright / simulações headless
```

## 3. Grade e coordenadas

- Gramado: **9 colunas × 5 linhas**. Tile ≈ 112 × 112 lógico. Área do gramado começa em
  x≈180, y≈130 (o topo fica para a barra de sementes/HUD).
- Zumbis nascem fora da tela à direita (x ≈ 1320) e andam para a esquerda.
- À esquerda de cada linha existe uma defesa de último recurso: o **Carrinho de Mão Turbo**
  (um por linha, uso único; ao ser tocado por um zumbi, dispara pela linha destruindo todos).
  Se um zumbi passa de x≈130 numa linha sem carrinho → **derrota**.
- Algumas fases usam menos linhas (tutorial com 1 linha, depois 3 linhas).

## 4. Economia: Orvalho

- Recurso = **Orvalho** (gotas de orvalho azul-esverdeadas brilhantes).
- Gotas caem do céu periodicamente (dia: a cada ~7–10 s, 25 de valor; noite: muito menos).
- A planta **Orvalheira** produz gotas (25) a cada ~24 s (primeira após ~7 s).
- Toque na gota para coletar (área de toque generosa, raio ~50). Gotas somem após ~10 s parado.
- Configuração opcional **"Coleta automática"** (padrão desligado).
- Orvalho inicial padrão: 50 (cada fase pode mudar). Valores finais (ver `docs/BALANCE.md`): Mundo 1 = 50–75 (1-1: 150);
  Mundo 2 (noite, céu ×0.3) = 150 (2-8: 175); Mundo 3 (chuva, céu ×0.8) = 150 (3-3 esteira: 0); Sobrevivência = 150.

## 5. Plantas (16)

Valores são ponto de partida; o time de balanceamento ajusta. `recarga` = segundos até poder
plantar de novo. Dano base de um tiro simples = 20. Vida de planta comum = 300.

| id | Nome | Custo | Recarga | Vida | Comportamento |
|---|---|---|---|---|---|
| `orvalheira` | Orvalheira | 50 | 7.5 | 300 | Produz 25 de orvalho a cada ~24 s. Flor de pétalas azuis com gota no centro. |
| `milho` | Milho-Atirador | 100 | 7.5 | 300 | Atira grão de milho (20 dano) a cada 1.4 s se houver zumbi à frente na linha. |
| `coco` | Coco-Muralha | 50 | 30 | 4000 | Barreira. Rachaduras visuais em 66% e 33% de vida. |
| `pinha` | Pinha-Mina | 25 | 30 | 300 | Enterra-se; arma em 14 s. Armada, explode quando um zumbi pisa: 1800 dano no tile. |
| `hortela` | Hortelã-Gélida | 175 | 7.5 | 300 | Tiro de gelo 20 dano + lentidão 50% por 10 s. |
| `cardo` | Cardo-Espinhoso | 100 | 7.5 | 300 | Tapete de espinhos no chão: 20 dano/s a zumbis em cima. Não é comido (zumbis passam por cima). Brutamontes o esmaga. |
| `milhoduplo` | Milho-Duplo | 200 | 7.5 | 300 | Atira dois grãos em sequência. |
| `roma` | Romã-Bomba | 150 | 50 | — | Instantânea: após 1 s explode em 3×3, 1800 dano. |
| `dioneia` | Dioneia-Voraz | 150 | 7.5 | 300 | Devora o zumbi do tile à frente (alcance ~1.3 tile) instantaneamente; mastiga por 40 s (vulnerável). Contra Brutamontes/Chefe: mordida de 400 dano. |
| `bambu` | Bambu-Lanceiro | 175 | 7.5 | 300 | Lança que atravessa todos os zumbis da linha (30 dano cada), a cada 2.2 s. Ignora escudo frontal. |
| `babosa` | Babosa-Curandeira | 125 | 20 | 400 | Cura 60 de vida/2 s das plantas nas 8 casas vizinhas. |
| `abacaxi` | Abacaxi-Catapulta | 200 | 7.5 | 300 | Arremessa pedaço em arco (55 dano + 20 respingo em raio ~70) a cada 3 s; passa por cima de escudos. |
| `pimenta` | Pimenta-Labareda | 125 | 50 | — | Instantânea: incendeia a linha inteira, 1800 dano em todos os zumbis da linha. |
| `caju` | Caju-Relâmpago | 250 | 7.5 | 300 | Raio em cadeia a cada 2.5 s: 40 dano no primeiro e salta para até 3 zumbis próximos (−25% por salto). |
| `jabuticaba` | Jabuticaba-Metralha | 250 | 7.5 | 300 | Rajada de 4 bolinhas (15 dano cada) a cada 1.5 s. |
| `cebola` | Cebola-Fedida | 50 | 7.5 | 400 | Zumbi que a morde troca para uma linha vizinha (válida) e segue andando. |

Ordem de desbloqueio: ver seção 8.

## 6. Zumbis (12)

Velocidade base ≈ 1 tile a cada 5 s (~22 px/s). Mordida padrão: 100 dano/s.
`peso` = custo de ameaça usado pelo diretor de ondas.

| id | Nome | Vida (+ armadura) | Velocidade | Peso | Comportamento |
|---|---|---|---|---|---|
| `comum` | Zumbi Comum | 200 | 1.0× | 1 | Anda e come. |
| `estandarte` | Zumbi Porta-Estandarte | 200 | 1.15× | 1 | Aparece no início de cada grande horda carregando bandeira. |
| `capacete` | Zumbi de Capacete de Obra | 200 + 370 | 1.0× | 2 | Capacete amarelo cai ao zerar armadura. |
| `panela` | Zumbi Panela-de-Pressão | 200 + 1100 | 1.0× | 4 | Panela na cabeça, muito resistente. |
| `corredor` | Zumbi Maratonista | 150 | 2.2× | 2 | Rápido, faixa na testa. |
| `parkour` | Zumbi do Parkour | 300 | 1.8× até pular, depois 1.0× | 3 | Salta por cima da primeira planta que encontrar (não salta plantas altas como Coco-Muralha? decidir: salta tudo menos Coco). |
| `escudo` | Zumbi Tampa-de-Lixo | 200 + escudo frontal 800 | 1.0× | 3 | Escudo bloqueia tiros retos; arcos, raio, chão e explosões ignoram o escudo. |
| `guardachuva` | Zumbi Guarda-Chuva | 250 | 0.9× | 3 | Guarda-chuva bloqueia projéteis em arco nele e nos zumbis a até ~1 tile dele. |
| `bombeiro` | Zumbi Mineiro-Dinamite | 300 | 1.0× | 4 | Ao alcançar uma planta, acende pavio (2 s) e explode destruindo a planta (1 tile). Morrer antes = sem explosão. |
| `curandeiro` | Zumbi Benzedeiro | 300 | 0.8× | 4 | Fica para trás e cura 30 de vida a cada 2 s dos zumbis em raio ~1.5 tile (inclusive ele). |
| `brutamontes` | Zumbi Brutamontes | 3000 | 0.7× | 10 | Esmaga a planta com um golpe de marreta (1.2 s de animação). Ao chegar a 50% de vida, arremessa um zumbi pequeno para dentro do gramado. |
| `reimomo` | Rei Momo Zumbi (chefe) | 9000 | 0.25× | — | Chefe da fase final: carro alegórico enorme ocupando a direita; invoca zumbis, atira confetes que atordoam plantas; barra de vida própria. |

Efeitos de status comuns (implementados no core): **lento** (velocidade e mordida ×0.5, tinta azul),
**atordoado/congelado** (para), **flash branco** ao levar dano, pedaços caindo ao perder armadura,
animação de morte (cair e desaparecer).

## 7. Mundos e cenários

1. **Quintal ao Sol** (dia) — grama verde viva, cerca de madeira, céu azul. Orvalho cai do céu.
2. **Noite de Lua Cheia** — azul-escuro, vaga-lumes, pouco orvalho do céu (−70%).
   Lápides no gramado bloqueiam plantio (a Romã/Pimenta destrói lápides no alcance).
   Na horda final, zumbis podem surgir das lápides.
3. **Tempestade na Feira** — chuva, relâmpagos ocasionais que iluminam a tela, barracas de feira
   ao fundo. Inclui fase de **esteira** (plantas chegam numa esteira, sem custo) e a fase do chefe.

Modo extra: **Sobrevivência sem fim** (desbloqueia ao terminar o Mundo 1): hordas cada vez
mais fortes; recorde salvo.

## 8. Campanha (22 fases)

| Fase | Linhas | Novidade | Recompensa |
|---|---|---|---|
| 1-1 | 1 | Tutorial guiado: plantar Milho, coletar orvalho | Orvalheira |
| 1-2 | 3 | — | Pinha-Mina |
| 1-3 | 3 | capacete | Coco-Muralha |
| 1-4 | 5 | estandarte / 1ª grande horda | Romã-Bomba |
| 1-5 | 5 | corredor | Hortelã-Gélida |
| 1-6 | 5 | — | Cardo-Espinhoso |
| 1-7 | 5 | escudo | Milho-Duplo |
| 1-8 | 5 | panela | Dioneia-Voraz |
| 2-1 | 5 | noite, lápides | Bambu-Lanceiro |
| 2-2 | 5 | parkour | Babosa-Curandeira |
| 2-3 | 5 | — | Abacaxi-Catapulta |
| 2-4 | 5 | bombeiro | Pimenta-Labareda |
| 2-5 | 5 | guardachuva | Caju-Relâmpago |
| 2-6 | 5 | curandeiro | Cebola-Fedida |
| 2-7 | 5 | — | Jabuticaba-Metralha |
| 2-8 | 5 | brutamontes | (troféu de mundo) |
| 3-1 | 5 | chuva | — |
| 3-2 | 5 | — | — |
| 3-3 | 5 | **Esteira** | — |
| 3-4 | 5 | — | — |
| 3-5 | 5 | tudo misturado, difícil | — |
| 3-6 | 5 | **Chefe Rei Momo** | Final / créditos |

Antes de cada fase (a partir de 1-4) o jogador escolhe até **6 sementes** (8 a partir do Mundo 2)
dentre as desbloqueadas, vendo quais zumbis aparecerão. Fases 1-1 a 1-3 pulam a escolha.

Estrelas por fase (1–3): vencer = 1; sem perder carrinho = 2; sem perder nenhuma planta para
zumbis... ou terminar com ≥ 3 carrinhos e sem usar pá? (o time de fases define e mostra a regra).

## 9. Interface (tudo desenhado no canvas)

- **Barra superior**: contador de orvalho à esquerda; cartões de semente (com custo, sombra de
  recarga, cinza se faltar orvalho); **pá** à direita; botões **pausa** e **velocidade 1×/2×**.
- **Barra de progresso** da fase no canto inferior direito com bandeiras das grandes hordas.
- Plantar: tocar no cartão (fica destacado) e tocar no tile; ou arrastar do cartão até o tile.
  Fantasma translúcido da planta sobre o tile válido; tile inválido em vermelho.
- Banners: "Uma grande horda se aproxima!", "ONDA FINAL!".
- Telas: Título → Mapa de Fases (mundos, cadeados, estrelas) → Escolha de Sementes → Batalha →
  Vitória (nova planta ganha, com cartão girando) / Derrota ("Os zumbis invadiram a horta!").
  Também: Almanaque (plantas e zumbis desbloqueados com descrição e status), Configurações
  (som, música, coleta automática, mostrar FPS, apagar progresso com confirmação desenhada).
- Pausa: continuar, reiniciar, configurações, sair para o mapa. Pausa automática quando a aba
  perde foco (`visibilitychange`).

## 10. Áudio

Tudo sintetizado: plantar ("ploc"), tiro, acerto (normal/metal na armadura), coletar orvalho
(brilho), explosão, mordida/mastigar, gemido de zumbi ocasional, carrinho, alerta de horda,
vitória, derrota, clique de UI. Música de fundo procedural simples e leve por mundo (pode ser
desligada). Volume mestre.
