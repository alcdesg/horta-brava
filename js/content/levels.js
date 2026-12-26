/* Horta Brava — levels.js [levels]
 * HB.WORLDS (3 mundos), HB.LEVELS (22 fases da campanha + Sobrevivência), HB.LEVEL_ORDER.
 * Esquema em docs/ARCHITECTURE.md §10 e no cabeçalho de waves.js. Notas de design em docs/notes-levels.md.
 *
 * Extras deste arquivo (lidos por scenes.js; o core ignora campos desconhecidos):
 *   level.intro       frase de abertura (mapa / seleção de sementes)
 *   level.newZombie   id do zumbi apresentado na fase (dica automática quando ele aparece pela 1ª vez)
 *   level.tip         dica mostrada no início da batalha
 *   level.maxLost     plantas que podem ser perdidas e ainda ganhar a 3ª estrela (padrão 0)
 *   level.boss        true na fase do chefe
 *   HB.levelZombies(level) -> ids de zumbis da fase (ordem de aparição) — prévia
 *   HB.levelStarChecks(level, stats) -> [bool, bool, bool] — quais critérios de estrela foram cumpridos
 *   HB.SURVIVAL_ID    id da fase de Sobrevivência ('sobrevivencia'); HB.isSurvivalUnlocked()
 *   HB.PLANT_ORDER / HB.ZOMBIE_ORDER  ordem canônica (almanaque/seleção)
 */
(function () {
  'use strict';
  var HB = window.HB;

  HB.PLANT_ORDER = ['milho', 'orvalheira', 'pinha', 'coco', 'roma', 'hortela', 'cardo', 'milhoduplo', 'dioneia',
    'bambu', 'babosa', 'abacaxi', 'pimenta', 'caju', 'cebola', 'jabuticaba'];
  HB.ZOMBIE_ORDER = ['comum', 'estandarte', 'capacete', 'corredor', 'escudo', 'panela', 'parkour', 'bombeiro',
    'guardachuva', 'curandeiro', 'brutamontes', 'reimomo'];

  HB.WORLDS = [
    { id: 1, name: 'Quintal ao Sol', theme: 'day', music: 'day', levels: ['1-1', '1-2', '1-3', '1-4', '1-5', '1-6', '1-7', '1-8'],
      desc: 'Um quintal ensolarado — e cheio de visitas indesejadas.' },
    { id: 2, name: 'Noite de Lua Cheia', theme: 'night', music: 'night', levels: ['2-1', '2-2', '2-3', '2-4', '2-5', '2-6', '2-7', '2-8'],
      desc: 'Pouco orvalho, lápides no gramado e zumbis saindo da terra.' },
    { id: 3, name: 'Tempestade na Feira', theme: 'rain', music: 'rain', levels: ['3-1', '3-2', '3-3', '3-4', '3-5', '3-6'],
      desc: 'Chuva, relâmpagos e o desfile final do Rei Momo.' }
  ];
  HB.LEVEL_ORDER = [];
  HB.WORLDS.forEach(function (w) { HB.LEVEL_ORDER.push.apply(HB.LEVEL_ORDER, w.levels); });
  HB.SURVIVAL_ID = 'sobrevivencia';

  /* ------------------------------------------------------------------
   * Mini-linguagem de ondas:  'comum*3 capacete' -> [{id:'comum',count:3}, 'capacete']
   *   w('...', opts)   onda normal      big('...', opts)  grande horda (bandeira)
   * ------------------------------------------------------------------ */
  function parse(str) {
    var out = [];
    String(str).split(/[\s,]+/).forEach(function (tok) {
      if (!tok) return;
      var m = tok.split('*'), n = m[1] ? parseInt(m[1], 10) : 1;
      out.push(n > 1 ? { id: m[0], count: n } : m[0]);
    });
    return out;
  }
  function w(str, o) {
    var r = { zombies: parse(str) };
    if (o) for (var k in o) r[k] = o[k];
    return r;
  }
  function big(str, o) { var r = w(str, o); r.big = true; return r; }
  function waves(list, o) {
    var r = { firstDelay: 20, interval: 26, minInterval: 14, decay: 0.965, list: list };
    if (o) for (var k in o) r[k] = o[k];
    return r;
  }

  /* ------------------------------------------------------------------
   * Regra de estrelas (igual em todas as fases; maxLost varia):
   *   ★   vencer a fase
   *   ★★  vencer sem usar nenhum Carrinho de Mão Turbo        (stats.mowersUsed === 0)
   *   ★★★ sem carrinho E perder no máximo `maxLost` plantas    (stats.plantsLost <= maxLost)
   *       plantsLost conta plantas comidas/destruídas/esmagadas/explodidas por zumbis (não conta a pá
   *       nem plantas instantâneas que se consomem).
   * ------------------------------------------------------------------ */
  HB.levelStarChecks = function (lv, s) {
    s = s || {};
    var noMower = (s.mowersUsed || 0) === 0;
    return [true, noMower, noMower && (s.plantsLost || 0) <= ((lv && lv.maxLost) || 0)];
  };
  function starRule(stats, game) {
    var c = HB.levelStarChecks((game && game.level) || this, stats);
    return 1 + (c[1] ? 1 : 0) + (c[2] ? 1 : 0);
  }
  function starText(lv) {
    var m = lv.maxLost || 0;
    return ['Vencer a fase', 'Não usar nenhum carrinho',
      m ? 'Sem carrinho e perder no máx. ' + m + ' planta' + (m > 1 ? 's' : '') : 'Sem carrinho e sem perder plantas'];
  }

  /* dicas táticas quando um zumbi novo aparece pela primeira vez na fase que o apresenta */
  var ZTIPS = {
    comum: 'Ele é lento, mas não desiste. Um Milho-Atirador dá conta!',
    estandarte: 'Ele chega na frente das grandes hordas. Prepare-se!',
    capacete: 'O capacete aguenta muitos tiros. Concentre o fogo nessa linha!',
    corredor: 'Muito rápido! Uma Hortelã-Gélida ou uma barreira seguram ele.',
    escudo: 'A tampa bloqueia tiros retos. Use explosões, espinhos ou ataques em arco.',
    panela: 'A panela é duríssima. Junte vários atiradores ou use a Romã-Bomba.',
    parkour: 'Ele pula a primeira planta que encontrar — menos o Coco-Muralha!',
    bombeiro: 'Se chegar a uma planta, explode tudo! Derrube-o antes.',
    guardachuva: 'O guarda-chuva bloqueia ataques em arco perto dele. Use tiros retos.',
    curandeiro: 'Ele cura os amigos por perto. Elimine-o primeiro!',
    brutamontes: 'Esmaga plantas com uma marretada. Desacelere e use tudo o que tiver!',
    reimomo: 'O chefe do carnaval zumbi! Mantenha as linhas fortes e ataque sem parar.'
  };

  /* ------------------------------------------------------------------
   * Comportamento comum a todas as fases: dica inicial, dica de zumbi novo, música do chefe.
   * Cada fase pode ter tutorial próprio (tutorial(g, name, data) / tutorialUpdate(g, dt)).
   * ------------------------------------------------------------------ */
  function zname(id) { var d = HB.ZOMBIES && HB.ZOMBIES[id]; return d && d.name ? d.name : id; }
  function commonStart(g) {
    var lv = g.level;
    g.data.seenNew = false;
    g.data.tipT = lv.tip ? 0.4 : -1;
    if (lv.tutorialStart) lv.tutorialStart(g);
  }
  function commonUpdate(g, dt) {
    var lv = g.level;
    if (g.data.tipT >= 0 && g.phase === 'play') {
      g.data.tipT -= dt;
      if (g.data.tipT < 0) g.hint(lv.tip, { time: 7 });
    }
    if (lv.tutorialUpdate) lv.tutorialUpdate(g, dt);
  }
  function commonEvent(g, name, data) {
    var lv = g.level;
    if (name === 'spawn' && data) {
      if (lv.newZombie && data.id === lv.newZombie && !g.data.seenNew) {
        g.data.seenNew = true;
        g.hint('Novo zumbi: ' + zname(data.id) + '! ' + (ZTIPS[data.id] || ''), { time: 7 });
      }
      if (data.boss && !g.data.bossMusic) {
        g.data.bossMusic = true;
        if (HB.audio) HB.audio.music('boss');
      }
    }
    if (lv.tutorial) lv.tutorial(g, name, data);
  }

  /* ------------------------------------------------------------------
   * Tutorial guiado da fase 1-1 (máquina de estados em g.data.tut)
   *   0 tocar no cartão → 1 tocar no gramado → 2 plantou (cai uma gota) → 3 coletar gota
   *   → 4 juntar 100 e plantar mais → 5 livre
   * ------------------------------------------------------------------ */
  function tutArrowCard(g) {
    var r = g.cardRect('milho');
    g.clearArrows();
    if (r) g.arrow(r.x + r.w / 2, r.y + r.h + 60, { dir: 'up' });
  }
  function tutArrowTile(g) {
    var t = g.tileRect(2, 2);
    g.clearArrows();
    g.arrow(t.x + t.w / 2, t.y + 18, { dir: 'down' });
  }
  var TUT = {
    tutorialStart: function (g) {
      g.data.tut = 0; g.data.tutT = 0; g.data.planted = 0;
      g.hint('Bem-vindo à horta! Toque no cartão do Milho-Atirador.');
      tutArrowCard(g);
    },
    tutorialUpdate: function (g, dt) {
      var d = g.data;
      d.tutT += dt;
      var sel = !!(g.selected && g.selected.card);
      if (d.tut === 0 && sel) { d.tut = 1; g.hint('Agora toque num quadrado do gramado para plantar.'); tutArrowTile(g); }
      else if (d.tut === 1 && !sel && !d.planted) { d.tut = 0; g.hint('Toque no cartão do Milho-Atirador.'); tutArrowCard(g); }
      else if (d.tut === 2) {
        if (d.tutT > 1.2 && !d.dewSpawned) { d.dewSpawned = true; g.spawnDew(0, 0, { sky: true }); }
        var rest = null;
        for (var i = 0; i < g.dews.length; i++) if (g.dews[i].state === 'rest') { rest = g.dews[i]; break; }
        if (rest) {
          d.tut = 3; d.tutT = 0;
          g.hint('Olha uma gota de orvalho! Toque nela para coletar.');
          g.clearArrows(); g.arrow(rest.x, rest.y - 34, { dir: 'down' });
        }
      } else if (d.tut === 3 && d.tutT > 9) {
        d.tut = 4; g.clearArrows();
      } else if (d.tut === 4 && g.dew >= 100 && g.cards[0] && g.cards[0].cd <= 0 && d.planted < 3) {
        d.tut = 5;
        g.hint('Você tem orvalho para mais um Milho! Plante mais na linha.', { time: 6 });
        tutArrowCard(g);
        d.arrowT = 6;
      }
      if (d.arrowT > 0) { d.arrowT -= dt; if (d.arrowT <= 0) g.clearArrows(); }
    },
    tutorial: function (g, name, data) {
      var d = g.data;
      if (name === 'plant') {
        d.planted++;
        if (d.tut <= 1) {
          d.tut = 2; d.tutT = 0; g.clearArrows();
          g.hint('Muito bem! O Milho atira nos zumbis que entram na mesma linha.');
        } else if (d.tut >= 4) { g.clearArrows(); d.arrowT = 0; }
      } else if (name === 'collect') {
        if (d.tut <= 3) {
          d.tut = 4; g.clearArrows();
          g.hint('Orvalho é a sua moeda. Cada gota vale 25 — junte 100 para outro Milho!', { time: 7 });
        }
      } else if (name === 'wave' && data) {
        if (data.index === 0) g.hint('Lá vem um zumbi! Seus Milhos vão cuidar dele.', { time: 5 });
        else if (data.final) g.hint('Última onda! Segure firme!', { time: 5 });
      } else if (name === 'mower') {
        g.hint('O Carrinho de Mão Turbo é a última defesa: funciona só uma vez por linha!', { time: 6 });
      }
    }
  };

  /* dica 1-2: seta na Orvalheira por alguns segundos */
  var TUT12 = {
    tutorialStart: function (g) {
      var r = g.cardRect('orvalheira');
      if (r) g.arrow(r.x + r.w / 2, r.y + r.h + 60, { dir: 'up', time: 8 });
      g.hint('Plante Orvalheiras no fundo do quintal: elas produzem orvalho!', { time: 8 });
    },
    tutorial: function (g, name, data) {
      if (name === 'plant' && data && data.id === 'orvalheira' && !g.data.o1) {
        g.data.o1 = true; g.clearArrows();
        g.hint('Isso! Quanto mais Orvalheiras cedo, mais plantas depois.', { time: 5 });
      }
    }
  };

  /* ------------------------------------------------------------------
   * Esteira da 3-3: sequência curada. A esteira do core sorteia por peso em cfg.plants; aqui,
   * no passo em que o core vai colocar um cartão (cv.t - dt <= 0), trocamos cfg.plants por
   * { próximoId: 1 } — o sorteio fica determinístico. Depois da sequência, volta aos pesos.
   * ------------------------------------------------------------------ */
  var BELT_SEQ = [
    'milho', 'milho', 'coco', 'milho', 'pinha', 'milho', 'milho', 'hortela', 'coco', 'roma',
    'milhoduplo', 'cardo', 'milho', 'coco', 'bambu', 'pimenta', 'milhoduplo', 'abacaxi', 'coco', 'dioneia',
    'hortela', 'roma', 'caju', 'cardo', 'coco', 'milhoduplo', 'jabuticaba', 'pimenta', 'coco', 'bambu',
    'roma', 'abacaxi', 'coco', 'pimenta', 'jabuticaba', 'milhoduplo', 'roma', 'coco', 'caju', 'pimenta'
  ];
  var BELT_WEIGHTS = { milho: 3, milhoduplo: 3, coco: 3, hortela: 2, roma: 2, pimenta: 2, bambu: 2, abacaxi: 2, cardo: 1,
    jabuticaba: 2, caju: 1, dioneia: 1, pinha: 1 };
  function existing(map) {
    var o = {}, any = false;
    for (var k in map) if (HB.PLANTS && HB.PLANTS[k]) { o[k] = map[k]; any = true; }
    return any ? o : { milho: 1 };
  }
  var BELT = {
    tutorialStart: function (g) {
      if (!g.conveyor) return;
      var c = g.conveyor.cfg, own = {};
      for (var k in c) own[k] = c[k];
      g.conveyor.cfg = own;              // cópia: não altera a definição da fase
      g.data.belt = 0;
    },
    tutorialUpdate: function (g, dt) {
      var cv = g.conveyor;
      if (!cv || g.phase !== 'play' || g.result !== 'playing') return;
      if (cv.t - dt <= 0 && cv.cards.length < cv.max) {
        var id = null;
        while (g.data.belt < BELT_SEQ.length && !id) {
          var cand = BELT_SEQ[g.data.belt++];
          if (HB.PLANTS && HB.PLANTS[cand]) id = cand;
        }
        var o = {};
        if (id) o[id] = 1; else o = existing(BELT_WEIGHTS);
        cv.cfg.plants = o;
        // ritmo: começa rápido (montar a defesa), depois um cartão a cada ~4,5 s
        cv.cfg.interval = g.data.belt < 6 ? 2.6 : 4.4;
      }
    }
  };

  /* ------------------------------------------------------------------
   * Fases
   * ------------------------------------------------------------------ */
  var L = {};
  function def(id, o) {
    o.id = id;
    o.world = +id.charAt(0);
    if (o.world > 1 && o.seedSlots === undefined) o.seedSlots = 8;
    if (o.world === 1 && o.seedSlots === undefined) o.seedSlots = 6;
    o.starRule = starRule;
    o.starText = starText(o);
    o.onStart = commonStart;
    o.onUpdate = commonUpdate;
    o.onEvent = commonEvent;
    L[id] = o;
    return o;
  }
  function mix(dst, src) { for (var k in src) dst[k] = src[k]; return dst; }

  /* ===================== MUNDO 1 — Quintal ao Sol ===================== */
  def('1-1', mix({
    title: 'Primeiro Plantio', rows: 1, startDew: 150, plants: ['milho'], reward: 'orvalheira',
    intro: 'Um zumbi foi visto perto da cerca. Hora de plantar!',
    waves: waves([w('comum'), w('comum'), w('comum*2'), w('comum'), big('comum*3')],
      { firstDelay: 24, interval: 24, minInterval: 16, flagZombie: null })
  }, TUT));

  def('1-2', mix({
    title: 'Três Canteiros', rows: 3, startDew: 50, plants: ['orvalheira', 'milho'], reward: 'pinha',
    intro: 'Mais canteiros, mais trabalho. A Orvalheira vai ajudar.',
    waves: waves([w('comum'), w('comum'), w('comum*2'), w('comum'), w('comum*2'), w('comum*3'), w('comum*2'), big('comum*6')],
      { firstDelay: 24, interval: 25, flagZombie: null })
  }, TUT12));

  def('1-3', {
    title: 'Capacetes à Vista', rows: 3, startDew: 50, plants: ['orvalheira', 'milho', 'pinha'], reward: 'coco',
    intro: 'Os zumbis da obra ao lado acharam capacetes...', newZombie: 'capacete',
    tip: 'A Pinha-Mina demora para armar: plante-a antes do zumbi chegar!',
    waves: waves([w('comum'), w('comum*2'), w('capacete'), w('comum*2'), w('comum capacete'), w('comum*3'),
      w('capacete comum*2'), big('comum*5 capacete*2')], { firstDelay: 22, interval: 25, flagZombie: null })
  });

  def('1-4', {
    title: 'A Primeira Horda', rows: 5, startDew: 50, choosePlants: true, reward: 'roma',
    intro: 'Bandeiras no horizonte: uma horda inteira vem aí!', newZombie: 'estandarte',
    tip: 'Agora são 5 linhas. Comece com Orvalheiras e espalhe os Milhos!',
    waves: waves([w('comum'), w('comum'), w('comum'), w('capacete'), w('comum*2'), big('comum*4 capacete'),
      w('comum capacete'), w('comum*2'), w('capacete comum*2'), big('comum*6 capacete*2')], { firstDelay: 28, interval: 26 })
  });

  def('1-5', {
    title: 'Maratona Zumbi', rows: 5, startDew: 50, choosePlants: true, reward: 'hortela',
    intro: 'Alguém avisou os zumbis que hoje tem corrida.', newZombie: 'corredor',
    tip: 'Use a Romã-Bomba quando vários zumbis se juntarem!',
    waves: waves([w('comum'), w('comum'), w('corredor'), w('comum'), w('comum capacete'), w('corredor comum'), big('comum*4 corredor capacete'),
      w('capacete comum'), w('corredor*2'), w('comum*2 capacete'), w('corredor capacete comum'), big('comum*6 corredor*2 capacete*2')],
    { firstDelay: 28, interval: 25 })
  });

  def('1-6', {
    title: 'Jardim Espinhento', rows: 5, startDew: 75, choosePlants: true, reward: 'cardo',
    intro: 'A Hortelã-Gélida chegou para esfriar os ânimos.',
    tip: 'A Hortelã-Gélida deixa os zumbis lentos — ótima contra Maratonistas!',
    waves: waves([w('comum'), w('comum'), w('corredor'), w('capacete'), w('comum*2'), w('corredor comum'), big('comum*4 capacete corredor'),
      w('capacete comum'), w('corredor*2 comum'), w('capacete*2'), w('comum*3 corredor'), big('comum*6 capacete*2 corredor*2')],
    { firstDelay: 28, interval: 25 })
  });

  def('1-7', {
    title: 'Tampas e Tralhas', rows: 5, startDew: 75, choosePlants: true, reward: 'milhoduplo',
    intro: 'Os zumbis assaltaram as lixeiras da rua!', newZombie: 'escudo',
    tip: 'O Cardo-Espinhoso fere por baixo — escudos não protegem os pés!',
    waves: waves([w('comum'), w('comum'), w('escudo'), w('comum capacete'), w('corredor comum'), w('escudo comum'), big('comum*4 escudo capacete'),
      w('capacete corredor'), w('escudo comum*2'), w('capacete*2 comum'), w('corredor*2 escudo'), big('comum*6 escudo*2 capacete*2 corredor')],
    { firstDelay: 28, interval: 25 })
  });

  def('1-8', {
    title: 'Panelaço no Quintal', rows: 5, startDew: 75, choosePlants: true, reward: 'dioneia',
    intro: 'Último dia de sol. Os zumbis trouxeram panelas de pressão!', newZombie: 'panela',
    tip: 'Milho-Duplo atira em dobro. Junte vários numa linha contra a Panela!',
    waves: waves([w('comum'), w('comum'), w('panela'), w('corredor'), w('escudo comum'), w('capacete comum'), big('comum*4 panela capacete'),
      w('corredor*2'), w('panela comum'), w('escudo capacete'), w('comum*3 corredor'), w('panela capacete comum'),
      big('comum*7 panela*2 escudo capacete*2 corredor*2')], { firstDelay: 28, interval: 25 })
  });

  /* ===================== MUNDO 2 — Noite de Lua Cheia ===================== */
  // noite: orvalho do céu ×0.3 (padrão do core para o tema), lápides bloqueiam plantio, hordas com zumbis saindo das lápides
  def('2-1', {
    title: 'Noite Sem Fim', rows: 5, startDew: 100, choosePlants: true, reward: 'bambu',
    intro: 'Caiu a noite. Quase não há orvalho no céu... e há lápides no gramado.',
    tip: 'À noite cai pouco orvalho: plante várias Orvalheiras logo no começo!',
    tombstones: { count: 4, minCol: 5, maxCol: 8 },
    waves: waves([w('comum'), w('comum'), w('comum'), w('capacete'), w('comum*2'), big('comum*4 capacete', { graves: 1 }),
      w('corredor comum'), w('capacete comum'), w('escudo comum'), w('comum*2 capacete'),
      big('comum*6 capacete*2 escudo', { graves: 2, graveIds: ['comum', 'capacete'] })], { firstDelay: 30, interval: 27 })
  });

  def('2-2', {
    title: 'Saltos no Escuro', rows: 5, startDew: 100, choosePlants: true, reward: 'babosa',
    intro: 'Sombras saltando por cima das cercas...', newZombie: 'parkour',
    tip: 'O Bambu-Lanceiro atravessa todos os zumbis da linha — e ignora escudos!',
    tombstones: { count: 5, minCol: 5, maxCol: 8 },
    waves: waves([w('comum'), w('comum'), w('parkour'), w('comum capacete'), w('parkour comum'), big('comum*4 parkour capacete', { graves: 1 }),
      w('escudo comum'), w('parkour*2'), w('capacete corredor'), w('parkour comum capacete'),
      big('comum*6 parkour*2 escudo capacete', { graves: 2, graveIds: ['comum', 'capacete'] })], { firstDelay: 30, interval: 27 })
  });

  def('2-3', {
    title: 'Cemitério de Abóboras', rows: 5, startDew: 100, choosePlants: true, reward: 'abacaxi',
    intro: 'Mais lápides brotaram. A Babosa cuida das feridas da horta.',
    tip: 'A Babosa-Curandeira cura as plantas vizinhas. Ponha-a atrás de uma barreira!',
    tombstones: { count: 7, minCol: 4, maxCol: 8 },
    waves: waves([w('comum'), w('comum'), w('parkour'), w('capacete comum'), w('panela'), big('comum*4 capacete parkour', { graves: 1 }),
      w('escudo comum'), w('corredor parkour'), w('panela comum'), w('capacete escudo'), w('parkour corredor comum'), w('panela capacete'),
      big('comum*6 panela parkour*2 capacete*2', { graves: 2, graveIds: ['comum', 'capacete'] })], { firstDelay: 30, interval: 25 })
  });

  def('2-4', {
    title: 'Pavio Curto', rows: 5, startDew: 100, choosePlants: true, reward: 'pimenta', maxLost: 1,
    intro: 'Cheiro de pólvora no ar. Os mineiros acordaram!', newZombie: 'bombeiro',
    tip: 'O Abacaxi-Catapulta arremessa por cima de escudos e respinga nos vizinhos.',
    tombstones: { count: 6, minCol: 4, maxCol: 8 },
    waves: waves([w('comum'), w('comum'), w('bombeiro'), w('capacete comum'), w('parkour comum'), big('comum*4 bombeiro capacete', { graves: 1 }),
      w('escudo comum'), w('bombeiro comum'), w('panela corredor'), w('parkour capacete'), w('bombeiro escudo'), w('panela comum*2'),
      big('comum*6 bombeiro*2 panela parkour capacete', { graves: 2, graveIds: ['comum', 'capacete'] })], { firstDelay: 30, interval: 25 })
  });

  def('2-5', {
    title: 'Garoa de Guarda-Chuvas', rows: 5, startDew: 100, choosePlants: true, reward: 'caju', maxLost: 1,
    intro: 'Previsão: zumbis com guarda-chuva e muita teimosia.', newZombie: 'guardachuva',
    tip: 'A Pimenta-Labareda queima uma linha inteira — e as lápides também!',
    tombstones: { count: 6, minCol: 4, maxCol: 8 },
    waves: waves([w('comum'), w('comum'), w('guardachuva'), w('capacete comum'), w('escudo comum'), big('comum*4 guardachuva capacete', { graves: 1 }),
      w('guardachuva comum'), w('bombeiro parkour'), w('panela capacete'), w('guardachuva escudo'), w('panela bombeiro'), w('capacete*2 guardachuva'),
      big('comum*6 guardachuva*2 escudo panela bombeiro', { graves: 2, graveIds: ['comum', 'capacete'] })], { firstDelay: 30, interval: 25 })
  });

  def('2-6', {
    title: 'O Benzedeiro', rows: 5, startDew: 100, choosePlants: true, reward: 'cebola', maxLost: 1,
    intro: 'Um velho zumbi reza pelos outros... e eles se levantam de novo.', newZombie: 'curandeiro',
    tip: 'O Caju-Relâmpago salta entre zumbis próximos — perfeito contra grupos!',
    tombstones: { count: 7, minCol: 4, maxCol: 8 },
    waves: waves([w('comum'), w('comum'), w('curandeiro comum'), w('capacete comum'), w('parkour escudo'), big('comum*4 curandeiro capacete', { graves: 1 }),
      w('guardachuva comum'), w('bombeiro curandeiro'), w('panela comum'), w('curandeiro escudo'), w('parkour bombeiro'), w('panela guardachuva'),
      big('comum*6 curandeiro*2 panela escudo bombeiro', { graves: 2, graveIds: ['comum', 'capacete'] })], { firstDelay: 30, interval: 25 })
  });

  def('2-7', {
    title: 'Neblina Fedida', rows: 5, startDew: 100, choosePlants: true, reward: 'jabuticaba', maxLost: 1,
    intro: 'A Cebola-Fedida espanta zumbis para as linhas vizinhas. Use a seu favor!',
    tip: 'Uma Cebola-Fedida na frente desvia os zumbis para linhas mais fortes.',
    tombstones: { count: 8, minCol: 4, maxCol: 8 },
    waves: waves([w('comum'), w('comum*2'), w('capacete corredor'), w('parkour comum'), w('panela escudo'), big('comum*5 curandeiro capacete parkour', { graves: 2 }),
      w('bombeiro comum'), w('guardachuva comum*2'), w('panela curandeiro'), w('escudo parkour*2'), big('comum*6 panela bombeiro guardachuva*2', { graves: 2 }),
      w('curandeiro capacete*2'), w('corredor*3 parkour'), w('panela escudo bombeiro'),
      big('comum*8 panela*2 escudo parkour*2 curandeiro bombeiro', { graves: 3, graveIds: ['comum', 'capacete', 'panela'] })],
    { firstDelay: 30, interval: 24 })
  });

  def('2-8', {
    title: 'Passos de Gigante', rows: 5, startDew: 125, choosePlants: true, reward: null, maxLost: 2,
    intro: 'O chão treme. Algo ENORME atravessa o cemitério.', newZombie: 'brutamontes',
    tip: 'A Jabuticaba-Metralha despeja tiros. Junte-a com Hortelãs para segurar o gigante!',
    tombstones: { count: 7, minCol: 4, maxCol: 8 },
    waves: waves([w('comum'), w('comum*2'), w('capacete parkour'), w('panela escudo'), w('brutamontes'), big('comum*5 capacete curandeiro guardachuva', { graves: 2 }),
      w('bombeiro corredor*2'), w('panela escudo'), w('brutamontes comum'), w('parkour*2 curandeiro'), big('comum*6 brutamontes panela guardachuva*2', { graves: 2 }),
      w('escudo bombeiro*2'), w('panela curandeiro capacete'), w('brutamontes capacete*2'),
      big('comum*8 brutamontes*2 panela*2 escudo curandeiro bombeiro', { graves: 3, graveIds: ['comum', 'capacete', 'panela'] })],
    { firstDelay: 30, interval: 25 })
  });

  /* ===================== MUNDO 3 — Tempestade na Feira ===================== */
  def('3-1', {
    title: 'Chuva na Feira', rows: 5, startDew: 75, skyDew: 0.8, choosePlants: true, reward: null,
    intro: 'Barracas fechadas, chuva forte. Os zumbis querem a xepa!',
    tip: 'Na chuva o orvalho cai um pouco menos. Capriche nas Orvalheiras!',
    waves: waves([w('comum'), w('comum*2'), w('capacete corredor'), w('escudo comum'), w('parkour capacete'), big('comum*4 panela escudo guardachuva'),
      w('bombeiro corredor'), w('panela comum*2'), w('curandeiro escudo capacete'), w('parkour*2 guardachuva'),
      big('comum*5 panela*2 bombeiro escudo curandeiro'), w('corredor*2 capacete*2'), w('panela*2 parkour'),
      w('escudo guardachuva*2 curandeiro'), big('comum*7 panela*2 escudo*2 parkour*2 bombeiro curandeiro')], { firstDelay: 30, interval: 23 })
  });

  def('3-2', {
    title: 'Barraca do Pastel', rows: 5, startDew: 75, skyDew: 0.8, choosePlants: true, reward: null, maxLost: 2,
    intro: 'O cheiro de pastel atraiu até os brutamontes.',
    tip: 'Monte linhas completas: atirador, barreira e algo que exploda.',
    waves: waves([w('comum'), w('comum*2 capacete'), w('corredor*2'), w('panela escudo'), w('brutamontes'), big('comum*4 capacete*2 parkour guardachuva'),
      w('bombeiro*2 escudo'), w('panela curandeiro'), w('corredor*2 parkour'), w('brutamontes escudo comum'),
      big('comum*6 panela*2 brutamontes guardachuva'), w('curandeiro capacete*2'), w('bombeiro*2 parkour*2'),
      w('panela*2 escudo'), w('brutamontes guardachuva*2 corredor'),
      big('comum*8 brutamontes panela*2 escudo*2 curandeiro bombeiro*2')], { firstDelay: 30, interval: 23 })
  });

  def('3-3', mix({
    title: 'Esteira da Feira', rows: 5, startDew: 0, reward: null, maxLost: 3,
    intro: 'Sem orvalho! As plantas chegam de graça pela esteira do feirante.',
    tip: 'Esteira: as plantas chegam sozinhas e de graça. Não deixe a esteira encher!',
    conveyor: { plants: { milho: 3, coco: 2, roma: 1 }, interval: 4.4, max: 9, first: 1.2 },
    waves: waves([w('comum*2'), w('capacete corredor'), w('escudo comum'), w('panela comum'), big('comum*4 parkour capacete*2'),
      w('guardachuva escudo'), w('bombeiro corredor'), w('panela curandeiro'), w('brutamontes'),
      big('comum*5 panela*2 escudo guardachuva bombeiro'), w('parkour*2 corredor*2'), w('curandeiro panela*2'),
      big('comum*7 brutamontes panela*2 escudo*2 parkour curandeiro')], { firstDelay: 20, interval: 24 })
  }, BELT));

  def('3-4', {
    title: 'Relâmpagos e Lonas', rows: 5, startDew: 75, skyDew: 0.8, choosePlants: true, reward: null, maxLost: 2,
    intro: 'Cada relâmpago revela mais zumbis entre as barracas.',
    tip: 'Guarda-chuvas e escudos juntos? Misture tiros retos com ataques em arco.',
    waves: waves([w('comum'), w('comum*2 escudo'), w('guardachuva corredor'), w('panela*2'), w('parkour bombeiro'), big('comum*5 escudo guardachuva*2 curandeiro'),
      w('brutamontes comum'), w('panela escudo*2'), w('bombeiro*2 parkour'), w('curandeiro guardachuva*2'),
      big('comum*6 brutamontes panela*2 escudo*2'), w('corredor*3 parkour'), w('panela*2 curandeiro'), w('brutamontes bombeiro*2'),
      w('guardachuva*2 escudo*2'), big('comum*8 brutamontes panela*2 guardachuva*2 escudo curandeiro*2 bombeiro')], { firstDelay: 30, interval: 23 })
  });

  def('3-5', {
    title: 'Caos no Mercadão', rows: 5, startDew: 100, skyDew: 0.8, choosePlants: true, reward: null, maxLost: 3,
    intro: 'Todos os zumbis da cidade vieram de uma vez. Boa sorte!',
    tip: 'Fase difícil: guarde Romãs e Pimentas para as grandes hordas.',
    waves: waves([w('comum'), w('comum*2 capacete'), w('corredor*2 parkour'), w('panela*2 escudo'), w('brutamontes guardachuva'), big('comum*5 panela*2 escudo*2 curandeiro'),
      w('bombeiro*2 parkour*2'), w('panela*2 guardachuva*2'), w('brutamontes curandeiro*2'), w('escudo*2 corredor*2'),
      big('comum*7 brutamontes panela*2 bombeiro*2 guardachuva'), w('parkour*2 curandeiro*2'), w('panela*2 escudo*2'),
      w('brutamontes comum*2'), w('bombeiro*2 guardachuva*2 corredor*2'), big('comum*8 brutamontes panela*2 escudo*2 parkour*2'),
      w('curandeiro*2 panela*2'), w('brutamontes guardachuva*2 escudo*2'),
      big('comum*10 brutamontes*2 panela*2 escudo*2 curandeiro*2 bombeiro*2 guardachuva*2')], { firstDelay: 30, interval: 22, minInterval: 13 })
  });

  def('3-6', {
    title: 'O Desfile do Rei Momo', rows: 5, startDew: 150, skyDew: 0.8, choosePlants: true, reward: null, maxLost: 4, boss: true,
    intro: 'Tambores ao longe... o Rei Momo Zumbi veio em seu carro alegórico!', newZombie: 'reimomo',
    tip: 'O Rei chega na 3ª onda e esmaga tudo nas duas últimas colunas: plante só até a 7ª!',
    waves: waves([w('comum*2 capacete'), w('corredor escudo panela'),
      w('reimomo', { delay: 24, message: 'O Rei Momo chegou!' }),
      w('comum*2 capacete'), w('panela escudo'), big('comum*4 parkour*2 guardachuva curandeiro'),
      w('bombeiro corredor*2'), w('brutamontes comum*2'), w('panela*2 escudo curandeiro'),
      big('comum*6 panela*2 brutamontes guardachuva bombeiro'), w('parkour*2 corredor*2'), w('panela*2 curandeiro*2'),
      big('comum*8 brutamontes panela*2 escudo*2 guardachuva*2 bombeiro')],
    { firstDelay: 30, interval: 26, minInterval: 16 })
  });

  /* ===================== Sobrevivência sem fim ===================== */
  var surv = {
    id: HB.SURVIVAL_ID, world: 1, title: 'Sobrevivência', name: 'Sobrevivência', survival: true,
    rows: 5, startDew: 150, choosePlants: true, seedSlots: 8, reward: null,
    intro: 'Hordas sem fim, cada vez mais fortes. Quantas ondas você aguenta?',
    tip: 'Sobrevivência: a cada 5 ondas vem uma grande horda. Boa sorte!',
    waves: { mode: 'gen', budget: 2, growth: 0.85, bigEvery: 5, bigMult: 2.2, maxPerWave: 40,
      firstDelay: 22, interval: 24, minInterval: 13, decay: 0.97,
      pool: { comum: 10, capacete: { weight: 6, from: 2 }, corredor: { weight: 4, from: 4 }, escudo: { weight: 3, from: 6 },
        panela: { weight: 3, from: 8 }, parkour: { weight: 4, from: 10 }, guardachuva: { weight: 3, from: 12 },
        bombeiro: { weight: 3, from: 14 }, curandeiro: { weight: 2, from: 16 }, brutamontes: { weight: 1.5, from: 19 } } }
  };
  surv.starRule = starRule; surv.starText = starText(surv);
  surv.onStart = commonStart; surv.onUpdate = commonUpdate; surv.onEvent = commonEvent;
  L[HB.SURVIVAL_ID] = surv;

  HB.LEVELS = L;

  /* ------------------------------------------------------------------
   * Utilidades para a UI
   * ------------------------------------------------------------------ */
  /** ids dos zumbis que aparecem na fase (ordem de aparição; inclui porta-estandarte e lápides) */
  HB.levelZombies = function (lv) {
    if (!lv) return [];
    if (lv.zombiesPreview) return lv.zombiesPreview.slice();
    var out = [], seen = {}, wv = lv.waves || {};
    function add(id) { if (id && !seen[id]) { seen[id] = true; out.push(id); } }
    if (wv.mode === 'gen' || wv.mode === 'endless') {
      var pool = wv.pool || { comum: 1 }, ids = Object.keys(pool);
      ids.sort(function (a, b) { return ((pool[a] && pool[a].from) || 0) - ((pool[b] && pool[b].from) || 0); });
      ids.forEach(add);
      return out;
    }
    var flag = wv.flagZombie === undefined ? 'estandarte' : wv.flagZombie;
    (wv.list || []).forEach(function (wave) {
      var o = Array.isArray(wave) ? { zombies: wave } : wave;
      if (o.big && flag) add(flag);
      (o.zombies || []).forEach(function (e) { add(typeof e === 'string' ? e : e.id); });
      if (o.graves) (o.graveIds || ['comum']).forEach(add);
    });
    return out;
  };
  HB.isSurvivalUnlocked = function () {
    var p = HB.save.progress();
    return !!(p.allUnlocked || HB.save.isLevelCompleted('1-8'));
  };
  /* prévia calculada (a tela de seleção usa) */
  for (var id in L) L[id].zombiesPreview = HB.levelZombies(L[id]);
})();
