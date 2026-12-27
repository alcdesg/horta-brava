/* Horta Brava — testes das 16 plantas (Playwright + Chromium).
 * Uso: node tests/plants.test.js [pastaDeScreenshots]
 * Usa os ganchos HB.debug para plantar, criar zumbis e avançar a simulação de forma determinística,
 * verificando cada mecânica. Também gera folhas de screenshots (gramado em ação, estados, cartões).
 */
'use strict';
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = process.argv[2] || path.join(__dirname, 'shots');
fs.mkdirSync(OUT, { recursive: true });
const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const IDS = ['orvalheira', 'milho', 'coco', 'pinha', 'hortela', 'cardo', 'milhoduplo', 'roma', 'dioneia', 'bambu',
  'babosa', 'abacaxi', 'pimenta', 'caju', 'jabuticaba', 'cebola'];

const errors = [];
let failures = 0, passes = 0;
function check(cond, msg) { if (!cond) { failures++; console.log('  FALHOU: ' + msg); } else { passes++; console.log('  ok: ' + msg); } }

/* ---------- utilitários injetados na página ---------- */
function installHelpers() {
  const T = window.T = {};
  T.level = function () {
    const ids = Object.keys(HB.LEVELS);
    const five = id => { const L = HB.LEVELS[id]; return L.rows === 5 || (Array.isArray(L.rows) && L.rows.length === 5); };
    const theme = id => { const L = HB.LEVELS[id]; const w = (HB.WORLDS || []).find(w => w.id === L.world); return L.theme || (w && w.theme); };
    const ok = id => { const L = HB.LEVELS[id]; return five(id) && !L.conveyor && !L.survival && !L.noMowers; };
    return ids.find(id => ok(id) && theme(id) === 'day' && !HB.LEVELS[id].tombstones) || ids.find(ok) || ids.find(five);
  };
  /** batalha limpa: sem ondas, sem orvalho do céu, sem lápides, sem zumbis */
  T.fresh = function (seed) {
    HB.debug.startLevel(T.level(), ['milho'], { seed: seed || 7 });
    const g = HB.game;
    g.director.update = function () {}; g.director.done = function () { return false; };
    g.skyDew = 0; g.zombies.length = 0; g.projs.length = 0; g.dews.length = 0; g.clearHint(); g.clearArrows();
    g.graves.forEach(x => { x.dead = true; }); g.graves.length = 0;
    g.level = Object.assign({}, g.level, { onUpdate: null, onEvent: null });
    for (let r = 0; r < 5; r++) g.rowActive[r] = true;
    return g;
  };
  /** planta grátis; atiradores ficam com o 1º tiro em 0,4 s (o jogo sorteia 0,2..1,2 s) para os testes de tempo */
  T.place = (id, r, c) => { const p = HB.game.placePlant(id, r, c, { force: true, silent: true }); if (p && p.data.cd !== undefined) p.data.cd = 0.4; return p; };
  T.z = (id, r, x) => HB.game.spawnZombie(id, r, { x: x });
  T.colX = c => HB.grid.colX(c);
  T.step = s => { const g = HB.game, n = Math.round(s / HB.CFG.STEP); for (let i = 0; i < n; i++) g.simStep(HB.CFG.STEP); };
  T.hp = z => z.hp + z.armor + z.shield;
}

(async () => {
  const browser = require('./nocloud')(await chromium.launch());   // sem contas na nuvem: save local
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto(URL);
  await page.waitForFunction(() => window.HB && HB.engine && HB.engine.sceneName === 'title');
  await page.evaluate(() => { HB.save.reset(); HB.debug.unlockAll(); });
  await page.evaluate(installHelpers);
  const ev = (fn, arg) => page.evaluate(fn, arg);

  console.log('Definições');
  const defs = await ev(ids => ids.map(id => {
    const d = HB.PLANTS[id];
    return d && { id, ok: d.id === id && typeof d.draw === 'function' && typeof d.name === 'string' && d.cost > 0 && !!d.desc && !!d.stats };
  }), IDS);
  check(defs.every(d => d && d.ok), 'as 16 plantas existem com id, name, cost, desc, stats e draw');
  check(await ev(() => Object.keys(HB.PLANTS).length) === 16, 'HB.PLANTS tem exatamente 16 plantas');
  const costs = await ev(() => Object.keys(HB.PLANTS).map(k => [k, HB.PLANTS[k].cost, HB.PLANTS[k].recharge || 7.5, HB.PLANTS[k].hp || 300]));
  const exp = { orvalheira: [50, 7.5, 300], milho: [100, 7.5, 300], coco: [50, 30, 4000], pinha: [25, 30, 300], hortela: [175, 7.5, 300], cardo: [100, 7.5, 300],
    milhoduplo: [200, 7.5, 300], roma: [150, 50], dioneia: [150, 7.5, 300], bambu: [175, 7.5, 300], babosa: [125, 20, 400], abacaxi: [200, 7.5, 300],
    pimenta: [125, 50], caju: [250, 7.5, 300], jabuticaba: [250, 7.5, 300], cebola: [50, 7.5, 400] };
  check(costs.every(([k, c, r, h]) => exp[k] && exp[k][0] === c && exp[k][1] === r && (exp[k][2] === undefined || exp[k][2] === h)), 'custo/recarga/vida conforme DESIGN §5');
  // pré-visualização com game === null e data vazio não lança
  const pvErr = await ev(ids => {
    const c = document.createElement('canvas'); c.width = 300; c.height = 300; const k = c.getContext('2d');
    const bad = [];
    ids.forEach(id => { try { const s = HB.makePlantStub(HB.PLANTS[id]); k.save(); k.translate(150, 250); HB.PLANTS[id].draw(k, s, null); k.restore(); } catch (e) { bad.push(id + ': ' + e.message); } });
    return bad;
  }, IDS);
  check(pvErr.length === 0, 'draw funciona com game=null e data vazio ' + pvErr.join('; '));

  console.log('Orvalheira');
  {
    const r = await ev(() => {
      const g = T.fresh(); let n = 0; const orig = g.spawnDew.bind(g);
      g.spawnDew = function (x, y, o) { if (!o || !o.sky) n++; return orig(x, y, o); };
      T.place('orvalheira', 2, 0);
      T.step(5.5); const a = n; T.step(3); const b = n; T.step(24); const c = n;
      return { a, b, c };
    });
    check(r.a === 0 && r.b === 1 && r.c === 2, 'primeira gota em ~6-8 s e depois a cada 24 s (' + JSON.stringify(r) + ')');
  }

  console.log('Milho-Atirador / Milho-Duplo / Jabuticaba');
  {
    const r = await ev(() => {
      const g = T.fresh(); T.place('milho', 2, 1); const z = T.z('comum', 2, T.colX(7));
      T.step(0.75); const shots = g.projs.length; T.step(6);
      const lost = 200 - z.hp;
      const empty = T.fresh(); T.place('milho', 2, 1); T.step(3);
      return { shots, lost, idle: empty.projs.length };
    });
    check(r.shots === 1, 'milho atira assim que vê um zumbi');
    check(r.lost > 0 && r.lost % 20 === 0 && r.lost >= 60, 'grão causa 20 de dano (perdeu ' + r.lost + ' em 6 s)');
    check(r.idle === 0, 'milho não atira sem zumbi na linha');
    const d = await ev(() => {
      const g = T.fresh(); T.place('milhoduplo', 2, 1); T.z('comum', 2, T.colX(8));
      let n = 0, t0 = 0, t1 = 0; const o = g.shoot.bind(g); g.shoot = function (q) { n++; if (n === 1) t0 = g.time; else t1 = g.time; return o(q); };
      T.step(1.0);
      return { a: n, b: +(t1 - t0).toFixed(2) };
    });
    check(d.a === 2 && d.b > 0.1 && d.b < 0.3, 'milho-duplo dispara 2 grãos em sequência (' + d.a + ' tiros, intervalo ' + d.b + ' s)');
    const j = await ev(() => {
      const g = T.fresh(); T.place('jabuticaba', 2, 1); const z = T.z('comum', 2, T.colX(4));
      let n = 0; const o = g.shoot.bind(g); g.shoot = function (q) { n++; return o(q); };
      T.step(0.6); T.step(1.0);
      return { n, lost: 200 - z.hp, dmg: [] };
    });
    check(j.n === 4, 'jabuticaba solta rajada de 4 bolinhas (' + j.n + ')');
    check(j.lost === 60, 'rajada causa 4 × 15 = 60 (' + j.lost + ')');
  }

  console.log('Coco-Muralha');
  {
    const r = await ev(() => {
      const g = T.fresh(); const p = T.place('coco', 2, 4); const z = T.z('comum', 2, T.colX(4) + 60);
      T.step(4);
      return { hp: p.hp, max: p.maxHp, state: z.state, tall: !!p.def.tall };
    });
    check(r.max === 4000 && r.hp < 4000 && r.hp > 3500, 'coco tem 4000 de vida e é comido devagar (' + Math.round(r.hp) + ')');
    check(r.state === 'eat' && r.tall, 'zumbi para para comer o coco; coco é "tall"');
  }

  console.log('Pinha-Mina');
  {
    const r = await ev(() => {
      const g = T.fresh(); const p = T.place('pinha', 2, 4); T.z('comum', 2, T.colX(4) + 60);
      T.step(4);
      return { dead: p.dead, cause: p.removeCause, zAlive: g.aliveZombies() };
    });
    check(r.dead && r.cause === 'eaten' && r.zAlive === 1, 'pinha desarmada é comida sem explodir');
    const a = await ev(() => {
      const g = T.fresh(); const p = T.place('pinha', 2, 4);
      T.step(13.5); const armedEarly = !!p.data.armed; T.step(0.6); const armed = !!p.data.armed;
      const z1 = T.z('capacete', 2, T.colX(4) + 85), z2 = T.z('comum', 2, T.colX(4) + 60), far = T.z('comum', 2, T.colX(7)), other = T.z('comum', 1, T.colX(4) + 30);
      T.step(2.5);
      return { armedEarly, armed, dead: p.dead, z1: z1.dying, z2: z2.dying, far: far.dying, other: other.dying };
    });
    check(!a.armedEarly && a.armed, 'pinha arma aos 14 s');
    check(a.dead && a.z1 && a.z2 && !a.far && !a.other, 'pinha armada explode ao ser pisada: mata quem está no quadrado (inclusive capacete), poupa os demais ' + JSON.stringify(a));
  }

  console.log('Hortelã-Gélida e escudo frontal');
  {
    const r = await ev(() => {
      const g = T.fresh(); T.place('hortela', 2, 1); const z = T.z('comum', 2, T.colX(4));
      T.place('hortela', 3, 1); const s = T.z('comum', 3, T.colX(4)); s.shield = s.maxShield = 800;
      T.step(1.5);
      return { slow: z.slowT, f: z.slowF, hp: z.hp, sSlow: s.slowT, sHp: s.hp, sShield: s.shield };
    });
    check(r.hp === 180 && r.slow > 9 && r.f === 0.5, 'gelo: 20 de dano + lentidão 50% por 10 s');
    check(r.sSlow === 0 && r.sHp === 200 && r.sShield === 780, 'escudo frontal bloqueia o gelo (sem lentidão)');
  }

  console.log('Cardo-Espinhoso');
  {
    const r = await ev(() => {
      const g = T.fresh(); const p = T.place('cardo', 2, 5); const z = T.z('comum', 2, T.colX(5) + 50);
      const s = T.z('comum', 2, T.colX(5) + 45); s.shield = s.maxShield = 800;
      T.step(3.2);
      const st = z.state, lost = 200 - z.hp, sl = 200 - s.hp;
      T.step(5);
      return { st, lost, sl, passed: z.x < p.x - 60, alive: !p.dead, hp: p.hp };
    });
    check(r.st === 'walk' && r.passed, 'zumbis passam por cima do cardo sem parar');
    check(r.lost >= 60 && r.lost <= 80, 'cardo causa ~20/s a quem está em cima (' + r.lost + ' em 3,2 s)');
    check(r.sl >= 60, 'espinhos ignoram o escudo frontal');
    check(r.alive && r.hp === 300, 'cardo não é comido');
  }

  console.log('Romã-Bomba');
  {
    const r = await ev(() => {
      const g = T.fresh(); const p = T.place('roma', 2, 4);
      const inside = [T.z('capacete', 1, T.colX(3)), T.z('comum', 2, T.colX(4)), T.z('comum', 3, T.colX(5) + 20)];
      const out = [T.z('comum', 0, T.colX(4)), T.z('comum', 2, T.colX(7)), T.z('comum', 4, T.colX(4))];
      T.step(0.9); const early = inside.some(z => z.dying);
      T.step(0.2);
      return { early, inside: inside.every(z => z.dying && z.deathKind === 'ash'), out: out.every(z => !z.dying), gone: p.dead, cause: p.removeCause };
    });
    check(!r.early && r.inside && r.out, 'romã explode após 1 s em 3×3 (1800, cinzas) e poupa quem está fora');
    check(r.gone && r.cause === 'self', 'romã some depois de explodir');
  }

  console.log('Pimenta-Labareda');
  {
    const r = await ev(() => {
      const g = T.fresh(); const p = T.place('pimenta', 2, 2);
      const row = [T.z('comum', 2, T.colX(3)), T.z('capacete', 2, T.colX(6)), T.z('comum', 2, T.colX(8) + 30)];
      const s = row[2]; s.shield = s.maxShield = 800;
      const other = T.z('comum', 1, T.colX(5));
      T.step(1.1);
      return { all: row.every(z => z.dying), other: !other.dying, gone: p.dead };
    });
    check(r.all && r.other && r.gone, 'pimenta torra a linha inteira (inclusive escudo) e poupa outras linhas');
  }

  console.log('Dioneia-Voraz');
  {
    const r = await ev(() => {
      const g = T.fresh(); const p = T.place('dioneia', 2, 2); const z = T.z('capacete', 2, T.colX(3) + 20);
      const far = T.z('comum', 2, T.colX(6)); far.speed = 0;
      T.step(0.8);
      const eaten = z.dying && z.deathKind === 'vanish', st = p.data.state, farOk = !far.dying;
      T.step(30); const still = p.data.state;
      T.step(11); const after = p.data.state;
      return { eaten, st, farOk, still, after };
    });
    check(r.eaten && r.st === 'chew' && r.farOk, 'dioneia devora o zumbi à frente inteiro (capacete incluso) e não alcança os distantes');
    check(r.still === 'chew' && r.after !== 'chew', 'mastiga por 40 s e volta a ficar pronta');
    const b = await ev(() => {
      const g = T.fresh(); const p = T.place('dioneia', 2, 2); const z = T.z('comum', 2, T.colX(3) + 20);
      z.id = 'brutamontes'; z.hp = z.maxHp = 3000;
      T.step(0.6);
      return { hp: z.hp, alive: !z.dying, st: p.data.state };
    });
    check(b.alive && b.hp === 2600 && b.st === 'gnaw', 'contra Brutamontes: mordida de 400 sem engolir (' + b.hp + ')');
  }

  console.log('Bambu-Lanceiro');
  {
    const r = await ev(() => {
      const g = T.fresh(); T.place('bambu', 2, 1);
      const zs = [T.z('comum', 2, T.colX(4)), T.z('comum', 2, T.colX(5)), T.z('comum', 2, T.colX(7))];
      zs[0].shield = zs[0].maxShield = 800;
      T.step(2.0);
      return { hp: zs.map(z => z.hp), shield: zs[0].shield, projs: g.projs.length };
    });
    check(r.hp.every(h => h === 170), 'lança atravessa todos os zumbis da linha (30 em cada) ' + r.hp.join(','));
    check(r.shield === 800, 'lança ignora o escudo frontal');
  }

  console.log('Babosa-Curandeira');
  {
    const r = await ev(() => {
      const g = T.fresh(); const b = T.place('babosa', 2, 2); const c = T.place('coco', 2, 3); const m = T.place('milho', 1, 1); const far = T.place('milho', 2, 5);
      c.hp = 1000; m.hp = 100; far.hp = 100; b.hp = 200;
      T.step(2.05);
      return { c: c.hp, m: m.hp, far: far.hp, self: b.hp };
    });
    check(r.c === 1060 && r.m === 160, 'cura 60 a cada 2 s nas 8 casas vizinhas (' + r.c + ', ' + r.m + ')');
    check(r.far === 100 && r.self === 200, 'não cura fora do alcance nem a si mesma');
  }

  console.log('Abacaxi-Catapulta (arco, respingo, escudo, guarda-chuva)');
  {
    const r = await ev(() => {
      const g = T.fresh(); T.place('abacaxi', 2, 1);
      const z = T.z('comum', 2, T.colX(6)); z.shield = z.maxShield = 800; z.speed = 0;
      const n = T.z('comum', 2, T.colX(6) + 50); n.speed = 0;
      T.step(2.2);
      return { hp: z.hp, sh: z.shield, n: n.hp };
    });
    check(r.hp === 145 && r.sh === 800, 'pedaço em arco causa 55 por cima do escudo');
    check(r.n === 180, 'respingo de 20 no vizinho (' + r.n + ')');
    const u = await ev(() => {
      const g = T.fresh(); T.place('abacaxi', 2, 1);
      const z = T.z('comum', 2, T.colX(6)); z.speed = 0; z.umbrella = true;
      T.step(2.2);
      return { hp: z.hp };
    });
    check(u.hp === 200, 'guarda-chuva bloqueia o pedaço em arco');
  }

  console.log('Caju-Relâmpago');
  {
    const r = await ev(() => {
      const g = T.fresh(); T.place('caju', 2, 1);
      const a = T.z('comum', 2, T.colX(5)); a.shield = a.maxShield = 800;
      const b = T.z('comum', 2, T.colX(5) + 100), c = T.z('comum', 1, T.colX(5) + 130), d = T.z('comum', 3, T.colX(6) + 60), e = T.z('comum', 0, T.colX(6) + 140);
      const far = T.z('comum', 4, T.colX(2));
      [a, b, c, d, e, far].forEach(z => { z.speed = 0; });
      T.step(1.2);
      const all = [a, b, c, d, e];
      const lost = all.map(z => 200 - z.hp);
      return { lost, total: lost.reduce((s, x) => s + x, 0), hitCount: lost.filter(x => x > 0).length, far: far.hp, sh: a.shield };
    });
    check(Math.abs(r.lost[0] - 40) < 1e-6 && r.sh === 800, 'raio: 40 no primeiro, ignorando escudo');
    check(r.hitCount === 4 && Math.abs(r.total - (40 + 30 + 22.5 + 16.875)) < 1e-6, 'salta para até 3 zumbis próximos com −25% por salto (' + r.lost.map(x => +x.toFixed(2)).join(',') + ')');
    check(r.far === 200, 'zumbis distantes não são atingidos');
  }

  console.log('Cebola-Fedida');
  {
    const r = await ev(() => {
      const g = T.fresh(); const p = T.place('cebola', 2, 3); const z = T.z('comum', 2, T.colX(3) + 60);
      T.step(2.5);
      return { row: z.row, state: z.state, hp: p.hp, data: p.data.bitT > 0 || true };
    });
    check((r.row === 1 || r.row === 3) && r.state === 'walk', 'zumbi que morde a cebola troca para uma linha vizinha e segue andando (linha ' + r.row + ')');
    check(r.hp < 400 && r.hp > 350, 'cebola leva só uma mordidinha (' + Math.round(r.hp) + ')');
    const e = await ev(() => {
      const g = T.fresh(); for (let rr = 0; rr < 5; rr++) g.rowActive[rr] = rr === 0 || rr === 1;
      const p = T.place('cebola', 0, 3); const z = T.z('comum', 0, T.colX(3) + 60);
      T.step(2);
      return { row: z.row };
    });
    check(e.row === 1, 'na borda do gramado vai para a única vizinha ativa');
  }

  console.log('Determinismo');
  {
    const run = () => ev(() => {
      const g = T.fresh(3);
      ['orvalheira', 'milho', 'hortela', 'caju', 'abacaxi'].forEach((id, i) => T.place(id, i, 1));
      T.place('cebola', 2, 4); T.place('dioneia', 3, 3);
      for (let i = 0; i < 12; i++) T.z(i % 3 ? 'comum' : 'capacete', i % 5, T.colX(6) + i * 25);
      T.step(40);
      return HB.debug.state().zombieList.join('|') + '#' + HB.debug.state().plantList.join('|');
    });
    const a = await run(), b = await run();
    check(a === b, 'mesma semente = mesma simulação');
  }

  /* ================= screenshots ================= */
  console.log('Screenshots');
  // 1) gramado em ação
  await ev(() => {
    const g = T.fresh(11); g.dew = 999;
    T.place('pinha', 2, 5); T.place('pinha', 3, 2);
    T.step(14.5);
    g.plants.filter(p => p.id === 'pinha' && p.row === 3).forEach(p => { p.data.armT = 6; p.data.armed = false; });
    const L = [['orvalheira', 0, 0], ['milho', 0, 1], ['milhoduplo', 0, 2], ['jabuticaba', 0, 3], ['coco', 0, 5],
      ['hortela', 1, 0], ['bambu', 1, 1], ['abacaxi', 1, 2], ['caju', 1, 3], ['cardo', 1, 5],
      ['babosa', 2, 1], ['dioneia', 2, 3], ['cebola', 2, 7],
      ['orvalheira', 3, 0], ['coco', 3, 6], ['milho', 4, 0], ['orvalheira', 4, 1]];
    L.forEach(a => T.place(a[0], a[1], a[2]));
    const c = g.plantAt(0, 5); c.hp = 1200;
    const c2 = g.plantAt(3, 6); c2.hp = 2400;
    T.z('comum', 0, T.colX(5) + 50); T.z('capacete', 1, T.colX(5) + 10); T.z('comum', 1, T.colX(7) + 30);
    T.z('comum', 2, T.colX(3) + 70); T.z('comum', 2, T.colX(8)); T.z('capacete', 3, T.colX(7) + 20); T.z('comum', 4, T.colX(7)); T.z('comum', 4, T.colX(8) + 10);
    T.step(1.2);
    T.place('roma', 3, 4); T.place('pimenta', 4, 5);
    T.step(0.55);
    HB.debug.setTimeScale(0.1);
  });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, 'plants-lawn.png') });
  await page.screenshot({ path: path.join(OUT, 'plants-lawn-zoom.png'), clip: { x: 150, y: 120, width: 700, height: 380 } });
  await ev(() => HB.debug.setTimeScale(1));

  // 2) folha "almanaque": previews grandes, estados e cartões
  await ev(ids => {
    const cv = document.createElement('canvas');
    cv.id = 'sheet'; cv.width = 2560; cv.height = 1440;
    cv.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:720px;z-index:99;background:#7fc25a';
    document.body.appendChild(cv);
    const c = cv.getContext('2d'); c.setTransform(2, 0, 0, 2, 0, 0);
    c.fillStyle = '#86c95e'; c.fillRect(0, 0, 1280, 720);
    for (let i = 0; i < 16; i++) {
      const def = HB.PLANTS[ids[i]], x = 80 + (i % 8) * 156, y = 175 + Math.floor(i / 8) * 205;
      c.fillStyle = 'rgba(0,0,0,0.08)'; c.fillRect(x - 74, y - 160, 148, 190);
      HB.drawPlantPreview(c, def, x, y, 1.1);
      HB.ui.text(c, def.name, x, y + 18, { size: 15 });
    }
    // cartões (tamanho real do jogo)
    for (let i = 0; i < 16; i++) HB.drawSeedCard(c, HB.PLANTS[ids[i]], 8 + i * 79, 604, 74, 100, { dim: i === 15, cdFrac: i === 14 ? 0.5 : 0, selected: i === 1 });
  }, IDS);
  await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(OUT, 'plants-almanac.png') });

  // 3) estados especiais desenhados direto (game = null)
  await ev(() => {
    const cv = document.getElementById('sheet'); const c = cv.getContext('2d');
    c.setTransform(2, 0, 0, 2, 0, 0); c.fillStyle = '#86c95e'; c.fillRect(0, 0, 1280, 720);
    const S = (id, o) => { const d = HB.PLANTS[id]; const s = HB.makePlantStub(d); s.preview = false; s.t = o.t || 1.3; s.phase = 0.5; Object.assign(s.data, o.data || {}); if (o.hp !== undefined) s.hp = o.hp; if (o.kick) s.kick = o.kick; return s; };
    const items = [
      ['coco', { hp: 4000 }, 'coco 100%'], ['coco', { hp: 2400 }, 'coco 60%'], ['coco', { hp: 1000 }, 'coco 25%'],
      ['pinha', { data: { armT: 3 } }, 'pinha dormindo'], ['pinha', { data: { armT: 12 } }, 'pinha quase'], ['pinha', { data: { armed: true, popT: 1 }, t: 0.1 }, 'pinha armada'],
      ['dioneia', { data: { state: 'idle' } }, 'dioneia'], ['dioneia', { data: { state: 'lunge', st: 0.05 } }, 'bote'],
      ['dioneia', { data: { state: 'chew', st: 38 } }, 'mastigando'], ['dioneia', { data: { state: 'chew', st: 10 }, t: 1.5 }, 'mastigando 2'],
      ['roma', { data: { fuse: 0.9 } }, 'romã 0.1s'], ['roma', { data: { fuse: 0.15 }, t: 1.21 }, 'romã 0.85s'],
      ['pimenta', { data: { fuse: 0.9 } }, 'pimenta'], ['pimenta', { data: { fuse: 0.1 } }, 'pimenta 0.9s'],
      ['caju', { data: { charge: 0.1 } }, 'caju carregando'], ['abacaxi', { data: { throwT: 0.2, cd: 2.8 }, kick: 0.5 }, 'abacaxi lançou'],
      ['bambu', { data: { cd: 2.0 }, kick: 0.9 }, 'bambu lançou'], ['jabuticaba', { data: { ammo: 2.4 }, kick: 1 }, 'jabuticaba rajada'],
      ['cebola', { data: { bitT: 0.8 } }, 'cebola mordida'], ['cebola', { hp: 150 }, 'cebola 35%'], ['babosa', { data: { glow: 0.9 } }, 'babosa curando'],
      ['milho', { kick: 0.9 }, 'milho tiro'], ['milhoduplo', { data: { k1: 0.9, k2: 0.3 } }, 'duplo tiro'], ['hortela', { kick: 0.9, hp: 80 }, 'hortelã ferida'],
    ];
    items.forEach((it, i) => {
      const x = 70 + (i % 8) * 157, y = 150 + Math.floor(i / 8) * 215;
      const s = S(it[0], it[1]); const def = HB.PLANTS[it[0]], b = def.bounds || { x: -64, y: -132, w: 128, h: 150 };
      c.save(); c.translate(x, y);
      c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 1; c.strokeRect(b.x, b.y, b.w, b.h);
      HB.art.shadow(c, 0, 0, 34, 11);
      def.draw(c, s, null);
      c.restore();
      HB.ui.text(c, it[2], x, y + 22, { size: 14 });
    });
    // projéteis
    const pr = [['corn', 9], ['mintIce', 9], ['bambooSpear', 12], ['pineChunk', 10], ['jabuti', 7]];
    pr.forEach((q, i) => { c.save(); c.translate(1040 + (i % 2) * 110, 620 + Math.floor(i / 2) * 32 - 30); HB.projSprites[q[0]](c, { r: q[1], t: 0.3, rot: 0 }); c.restore(); });
  });
  await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(OUT, 'plants-states.png') });
  await ev(() => document.getElementById('sheet').remove());

  // 4) celular deitado (tamanho real de tela) com a barra de sementes
  const phone = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const pp = await phone.newPage();
  pp.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push('[phone] ' + m.type() + ': ' + m.text()); });
  pp.on('pageerror', e => errors.push('[phone] pageerror: ' + e.message));
  await pp.goto(URL);
  await pp.waitForFunction(() => window.HB && HB.engine && HB.engine.sceneName === 'title');
  await pp.evaluate(() => { HB.save.reset(); HB.debug.unlockAll(); });
  await pp.evaluate(installHelpers);
  await pp.evaluate(ids => {
    const L = T.level(); HB.LEVELS[L].seedSlots = 10;
    HB.debug.startLevel(L, ids.slice(0, 10), { seed: 5 });
    const g = HB.game; g.director.update = function () {}; g.director.done = () => false; g.zombies.length = 0; g.dew = 300; g.clearHint(); g.clearArrows();
    ids.forEach((id, i) => { if (id !== 'roma' && id !== 'pimenta') T.place(id, i % 5, Math.floor(i / 5) * 2 + (i % 2)); });
    T.z('comum', 0, T.colX(7)); T.z('capacete', 2, T.colX(8)); T.z('comum', 4, T.colX(7) + 40);
    T.step(1.5);
  }, IDS);
  await pp.waitForTimeout(300);
  await pp.screenshot({ path: path.join(OUT, 'plants-phone.png') });
  await phone.close();

  await browser.close();
  console.log('\nErros de console: ' + (errors.length ? '\n  ' + errors.join('\n  ') : 'nenhum'));
  check(errors.length === 0, 'sem erros de console');
  console.log('\n' + passes + ' ok, ' + failures + ' falha(s). Screenshots em ' + OUT);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
