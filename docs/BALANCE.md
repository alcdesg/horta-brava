# Horta Brava — Balanceamento

Documento do balanceamento final (mundos 1–3, chefe e Sobrevivência). Todos os números vêm de
simulação headless com o bot `tests/balance/bot.js`, rodando o jogo real (mesmo código, mesmo
`simStep`, mesmo caminho de plantio do toque `tryPlaceSelected`, sem orvalho grátis).

## 1. Como rodar

```
node tests/balance/bot.js                                  # todas as fases, sementes 1-3, forte+fraco
node tests/balance/bot.js --seeds 1,2,3,4,5,6,7,8,9,10 --survival --json /tmp/r.json
node tests/balance/bot.js --levels 3-6 --seeds 1,2,3 --profiles strong --trace 30   # estado a cada 30 s
node tests/balance/bot.js --levels 3-6 --zover '{"reimomo":{"hp":8000}}'            # testar números sem editar
node tests/balance/bot.js --levels 2-3 --exp minhas-ondas.js                        # ondas alternativas (módulo)
```

Opções: `--levels all|none|lista`, `--seeds`, `--profiles strong,weak`, `--survival`, `--json`,
`--verbose`, `--jobs N` (páginas em paralelo, padrão 4), `--trace S`, `--override` (JSON com props da
fase), `--exp` (módulo `{ '2-3': { waves: ... } }`), `--zover`/`--pover` (stats de zumbis/plantas,
desfeitos ao fim). Saída: uma linha por partida + tabela markdown.

## 2. O bot ("jogador com mãos humanas")

- **Uma mão só**: coletar uma gota custa ~0,3 s (0,45 s no fraco); cada plantio tem reação de
  0,6–1,2 s (forte) / 1,0–2,0 s (fraco) e "pensa" a cada 0,25 s / 0,8 s.
- Gotas percebidas com atraso (0,8–2 s / 1,2–3,5 s); o fraco esquece ~5% delas.
- Respeita custo, recarga, vagas de semente, lápides e esteira.
- **Forte**: 5–10 Orvalheiras conforme o mundo, poder de fogo por linha proporcional à onda,
  prioriza linhas pelo "tempo até a casa − tempo para matar", Coco contra Parkour, Hortelã contra
  Brutamontes, Romã/Pimenta em aglomerados ou emergências, Dioneia contra armadura, Pinha adiantada.
  Equivale a um jogador experiente e atento.
- **Fraco**: 3–7 Orvalheiras, sementes na ordem em que foram ganhas, instantâneas só em pânico,
  sem paredes/Hortelã/Dioneia/Pinha, às vezes escolhe a linha errada. Equivale a um jogador
  casual distraído — é o "piso": o jogo deve ser vencível por ele no começo e exigir aprendizado depois.

## 3. Resultado final (12 sementes por perfil)

| Fase | Vitória forte | Vitória fraco | Carrinhos (forte) | Carrinhos (fraco) | Plantas perdidas | Duração (s) | Máx. zumbis | Orvalho final |
|---|---|---|---|---|---|---|---|---|
| 1-1 | 100% | 100% | 0.0 | 0.0 | 0.0 | 91 | 3 | 10 |
| 1-2 | 100% | 100% | 0.1 | 0.1 | 0.3 | 171 | 5 | 35 |
| 1-3 | 100% | 83% | 0.3 | 1.0 | 1.3 | 200 | 5 | 56 |
| 1-4 | 100% | 100% | 0.0 | 0.2 | 0.1 | 247 | 8 | 56 |
| 1-5 | 100% | 83% | 1.2 | 0.7 | 3.6 | 280 | 9 | 65 |
| 1-6 | 100% | 92% | 0.3 | 0.6 | 1.7 | 266 | 8 | 56 |
| 1-7 | 100% | 75% | 0.0 | 1.8 | 2.5 | 289 | 8 | 63 |
| 1-8 | 92% | 0% | 0.8 | 2.3 | 6.7 | 326 | 9 | 108 |
| 2-1 | 100% | 83% | 0.2 | 1.4 | 3.8 | 291 | 10 | 106 |
| 2-2 | 92% | 33% | 0.6 | 2.3 | 4.2 | 275 | 10 | 67 |
| 2-3 | 92% | 17% | 0.7 | 3.0 | 8.6 | 322 | 9 | 79 |
| 2-4 | 100% | 58% | 0.4 | 1.8 | 8.0 | 323 | 9 | 83 |
| 2-5 | 92% | 33% | 0.6 | 2.6 | 10.4 | 335 | 11 | 135 |
| 2-6 | 100% | 0% | 0.8 | 3.2 | 13.8 | 342 | 12 | 35 |
| 2-7 | 92% | 0% | 1.1 | 2.6 | 15.8 | 358 | 13 | 81 |
| 2-8 | 67% | 0% | 1.4 | 2.8 | 19.8 | 354 | 10 | 56 |
| 3-1 | 100% | 8% | 0.7 | 3.0 | 15.1 | 361 | 14 | 71 |
| 3-2 | 58% | 0% | 1.7 | 3.2 | 18.3 | 345 | 9 | 65 |
| 3-3 | 100% | 100% | 0.3 | 0.4 | 9.0 | 282 | 15 | 0 |
| 3-4 | 50% | 0% | 1.4 | 3.3 | 16.9 | 365 | 8 | 88 |
| 3-5 | 75% | 0% | 1.6 | 2.9 | 24.8 | 400 | 12 | 50 |
| 3-6 | 58% | 0% | 1.4 | 2.4 | 19.4 | 295 | 11 | 65 |
| Sobrevivência | 31,8 ondas | 10,8 ondas | 3.1 | 2.8 | 61.6 | 643 | 26 | 81 |

Colunas de carrinhos/plantas/duração/máx./orvalho são médias das partidas (plantas perdidas,
duração, máximo de zumbis e orvalho final: perfil forte). Com 20 sementes os números de 3-2…3-6
oscilam ±10 pontos (ex.: 3-4 ficou entre 45% e 60%, 3-6 entre 55% e 60%).

Leitura da curva:
- **Mundo 1** (fácil → moderado): o casual vence 75–100% até 1-7; 1-8 (Panelaço) é a prova final
  do mundo — o forte vence, o casual precisa aprender Dioneia/Milho Duplo.
- **Mundo 2** (moderado → desafiador): a noite reduz o orvalho do céu (×0,3), então cada fase
  começa com 150 de orvalho. O forte vence ~92–100% (2-8 com Brutamontes: ~67%); o casual cai de
  83% para 0% ao longo do mundo.
- **Mundo 3** (desafiador): o forte vence 50–100%, usando 1–2 carrinhos por partida; as derrotas
  acontecem nas duas últimas grandes hordas. 3-3 (esteira) é uma "fase de respiro" proposital.
- **3-6 chefe**: o Rei chega logo após a 1ª grande horda (~2 min de jogo); o forte vence ~58%,
  derrotas costumam vir com o chefe já ferido ou nas hordas finais. Climático, mas justo.
- **Sobrevivência**: casual dura 7–32 ondas (mediana ~12), forte 11–40 (mediana ~35).

Toda fase foi vencida pelo bot forte usando só plantas desbloqueadas até ela e o limite de vagas.

## 4. O que mudou

Diagnóstico inicial (mesmo bot, conteúdo original): mundo 2 perdido a partir de 2-2, mundo 3 com
0% de vitória fora a esteira. Causas: economia noturna (céu ×0,3 com 100 de orvalho inicial) e
primeiras ondas densas; mundo 3 com 31–78 mil de vida total por fase, Brutamontes demais, chefe
chegando aos ~94 s com 12 000 de vida.

**Ondas (`js/content/levels.js`)**
- 1-3, 1-7, 1-8: começo mais suave (1ª onda aos 22–28 s, intervalo 25–26 s, 2 ondas de um zumbi só).
- Mundo 2 (todas menos 2-1): 2 ondas de aquecimento, novo zumbi apresentado sozinho, uma grande
  horda no meio com 1 lápide e a final com 2 lápides (Comum/Capacete); `firstDelay` 30, intervalo 25–27.
- Mundo 3: mesmo esqueleto, menos Brutamontes (no máx. 2–3 por fase, nunca dois juntos fora da
  final), finais menores; 3-5 reduzida de 19 para 17 ondas (duração estimada ≤ 6 min).
- 3-3 (esteira): mais zumbis e esteira mais lenta depois das 6 primeiras sementes (2,6 s → 9 s),
  para a fase deixar de ser trivial (antes: 0 carrinhos, 5 plantas perdidas).
- 3-6: Rei Momo na onda 7 (após a 1ª grande horda, aviso 22 s) em vez da 3ª; ondas pós-chefe leves
  (o próprio Rei invoca reforços). Dica da fase atualizada.
- Orvalho inicial: mundo 2 = 150 (2-8 = 175), mundo 3 = 150.
- Sobrevivência: `budget 2→1.5`, `growth 0.85→0.75`, `bigMult 2.2→1.8`, `firstDelay 22→28`,
  `interval 24→27`, `minInterval 13→16`, `decay 0.97→0.98`.

**Stats**
- Rei Momo: vida 12 000 → **9 000**, velocidade 0,35× → **0,25×** (dá tempo de reagir ao esmagamento).
- Brutamontes: distância do arremesso do Mirim 410 → **300** px (antes o Mirim caía colado na
  casa, atrás de todos os atiradores, e decidia a partida sozinho).
- Babosa: cura 40 → **60** por pulso (era a planta mais fraca; ninguém a escolhia).
- Abacaxi: 40 + 15 → **55 + 20** de dano (perdia para o Milho comum em DPS por orvalho).

Testes atualizados por causa dos números: `tests/zombies.test.js` (vida do Rei 9000),
`tests/plants.test.js` (Babosa 60, Abacaxi 55/20). DESIGN.md e notes-*.md atualizados.

## 5. Bugs suspeitos / observações (não corrigidos)

1. **Mirim do Brutamontes**: mesmo com 300 px, o arremesso usa `max(colX(0) − 10, x − 300)`;
   quando o Brutamontes já está na coluna 2–3 o Mirim cai na coluna 0, atrás de todas as plantas,
   e só o carrinho o pega. Pode ser intencional, mas é a causa nº 1 de carrinhos usados no mundo 3.
2. **Adiantamento de onda** (`earlyFraction 0.3`): quem limpa o campo rápido recebe a próxima onda
   2,5 s depois. Isso pune o bom jogador em fases curtas de intervalo (o bot forte às vezes tem
   2 grandes hordas sobrepostas). Considerar um piso de ~8 s.
3. **Rei Momo**: a dificuldade do chefe é dominada pelo esmagamento das 2 últimas colunas (520/s);
   confete e invocações pesam pouco. Se o chefe parecer "injusto" em teste humano, reduzir o
   esmagamento é mais eficaz que reduzir a vida.
4. **Noite**: o orvalho do céu à noite (×0,3) faz o mundo 2 depender quase só das Orvalheiras;
   um iniciante que planta poucas trava na 1ª grande horda. O orvalho inicial de 150 compensa,
   mas vale um aviso na dica de 2-1.
5. O bot usado antes no desenho das fases (fora do repositório) somava +4 de orvalho/s de bônus;
   por isso as fases pareciam vencíveis lá e não eram com economia real.
