# Horta Brava 🌽🧟

Jogo de defesa de linhas para o **navegador do celular**, inspirado em *Plants vs. Zombies*, mas com arte, nomes e
fases originais. Toda a arte é desenhada no canvas por código, e os sons são sintetizados (sem arquivos externos).
Não precisa instalar nada e funciona offline.

- **22 fases** em 3 mundos: *Quintal ao Sol*, *Noite de Lua Cheia* (pouco orvalho, lápides) e *Tempestade na Feira*
  (chuva, relâmpagos, esteira e o chefe **Rei Momo Zumbi**). Depois da 1-8, libera o modo **Sobrevivência**, com ondas
  sem fim e recorde salvo.
- **16 plantas**, entre elas Orvalheira, Milho-Atirador, Coco-Muralha, Pinha-Mina, Hortelã-Gélida, Romã-Bomba,
  Dioneia-Voraz, Bambu-Lanceiro, Babosa-Curandeira, Abacaxi-Catapulta, Pimenta-Labareda, Caju-Relâmpago,
  Jabuticaba-Metralha e Cebola-Fedida.
- **12 zumbis e um chefe**, como Capacete de Obra, Panela-de-Pressão, Parkour, Tampa-de-Lixo, Guarda-Chuva,
  Mineiro-Dinamite, Benzedeiro e Brutamontes (que arremessa o Zumbi Mirim).
- Almanaque, até 3 estrelas por fase e progresso salvo no aparelho.

## Como jogar no celular

Deixe o celular **deitado** (paisagem). Em pé, o jogo pausa e pede para girar.

| Ação | Como fazer |
|---|---|
| Plantar | Toque no cartão e depois no gramado, **ou** arraste o cartão até o gramado |
| Coletar orvalho 💧 | Toque na gota. Também dá para ligar a *coleta automática* em Opções |
| Remover planta | Toque na pá e depois na planta, ou arraste a pá até ela |
| Cancelar seleção | Toque fora do gramado ou de novo no cartão |
| Acelerar / pausar | Botões **1×/2×** e **⏸** no canto superior direito. O jogo pausa sozinho ao trocar de aba |

Cada planta custa orvalho e tem um tempo de recarga. Um zumbi que chega à casa aciona o carrinho de mão daquela
linha. Se outro chegar na mesma linha depois disso, você perde. Para ganhar 3 estrelas, não use nenhum carrinho e
não perca nenhuma planta.

No computador também funciona com o mouse. Atalhos: `1`–`9` escolhem cartões, `S` pega a pá, `F` muda a velocidade
e `Esc`/`P`/`Espaço` pausam.

## Rodar localmente

Não tem build nem dependências:

- **Mais simples:** abra o arquivo `index.html` no navegador (funciona via `file://`).
- **Com servidor** (para abrir no celular pela mesma rede Wi-Fi):
  ```sh
  python3 -m http.server 8000
  ```
  Depois acesse `http://localhost:8000` no computador ou `http://IP-DO-COMPUTADOR:8000` no celular.

## Publicar no GitHub Pages

1. Envie o repositório para o GitHub.
2. Abra **Settings → Pages**, escolha *Deploy from a branch*, a branch `main` e a pasta `/ (root)`, e salve.
3. Em alguns minutos o jogo fica em `https://SEU-USUARIO.github.io/NOME-DO-REPO/`. No celular, use
   *Adicionar à tela inicial* para abrir em tela cheia.

O jogo usa só caminhos relativos e não depende de service worker. Se o `localStorage` estiver bloqueado (por
exemplo, num iframe), ele continua funcionando e guarda o progresso só na memória.

## Estrutura

```
index.html            página única; carrega os scripts em ordem (sem módulos, funciona via file://)
css/style.css         layout em tela cheia, aviso de "gire o celular"
js/core/              engine (laço fixo 60 Hz, letterbox 1280×720, qualidade adaptativa), input (toque/mouse),
                      save (localStorage tolerante a falhas), áudio sintetizado, helpers de arte e utilidades
js/game/              battle.js (simulação e HUD da batalha), waves.js (diretor de ondas), fx.js (partículas)
js/content/           plants.js, zombies.js e levels.js (conteúdo e balanceamento)
js/ui/                widgets.js (botões, painéis) e scenes.js (título, mapa, sementes, almanaque, opções, resultado)
docs/                 ARCHITECTURE.md (contrato entre os módulos), DESIGN.md, BALANCE.md e notas por área
tests/                testes automatizados com Playwright
```

## Testes

Os testes usam Node e Playwright com Chromium, abrindo o `index.html` direto do disco:

```sh
node tests/smoke.js            # fumaça: todas as cenas, sem erros de console
node tests/plants.test.js      # comportamento de cada planta
node tests/zombies.test.js     # comportamento de cada zumbi e do chefe
node tests/levels.test.js      # validação das 22 fases, tutorial, esteira, durações
node tests/audiofx.test.js     # áudio e efeitos
node tests/e2e.test.js         # jogo completo com toque em celulares emulados (iPhone SE, Pixel 7)
node tests/balance/bot.js --levels 1-1,2-3 --seeds 1,2   # bot que joga as fases (balanceamento)
```

Os screenshots ficam em `tests/shots/`, pasta ignorada pelo git.
