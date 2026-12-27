/* Horta Brava — testes dos zumbis (Playwright + Chromium).
 * Uso: node tests/zombies.test.js [pastaDeScreenshots]
 * Verifica a mecânica de cada zumbi via HB.debug / API da batalha e tira screenshots
 * (pré-visualizações, gramado com todos andando, ações especiais e luta contra o chefe).
 */
'use strict';
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = process.argv[2] || path.join(__dirname, 'shots-zombies');
fs.mkdirSync(OUT, { recursive: true });
const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');

let failures = 0, passes = 0;
function check(cond, msg) { if (!cond) { failures++; console.log('  FALHOU: ' + msg); } else { passes++; console.log('  ok: ' + msg); } }
const errors = [];

(async () => {
  const browser = require('./nocloud')(await chromium.launch());   // sem contas na nuvem: save local
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto(URL);
  await page.waitForFunction(() => window.HB && HB.engine && HB.engine.sceneName === 'title');
  const shot = (name, clip) => page.screenshot({ path: path.join(OUT, name + '.png'), clip });
  const E = (fn, arg) => page.evaluate(fn, arg);

  // helpers dentro da página
  await E(() => {
    window.T = {
      start(rows, seed) {
        HB.LEVELS['t-zumbis'] = { id: 't-zumbis', world: 1, rows: rows || 5, startDew: 9999, skyDew: false,
          plants: ['milho', 'coco', 'cardo'], waves: { firstDelay: 99999, list: [['comum']] } };
        HB.debug.startLevel('t-zumbis', null, { seed: seed || 7 });
        HB.debug.setTimeScale(1);
        return HB.game;
      },
      spawn(id, row, x) { const g = HB.game; return g.spawnZombie(id, row, { x: x }); },
      step(s) { const g = HB.game; const n = Math.round(s * 60); for (let i = 0; i < n; i++) g.simStep(1 / 60); },
      stepUntil(fn, max) { const g = HB.game; for (let i = 0; i < (max || 20) * 60; i++) { if (fn()) return i / 60; g.simStep(1 / 60); } return -1; },
      place(id, r, c) { return HB.game.placePlant(id, r, c, { force: true, silent: true }); },
      colX: c => HB.grid.colX(c)
    };
  });

  /* ---------------- definições ---------------- */
  console.log('Definições');
  const defs = await E(() => {
    const ids = ['comum', 'estandarte', 'capacete', 'panela', 'corredor', 'parkour', 'escudo', 'guardachuva', 'bombeiro', 'curandeiro', 'brutamontes', 'reimomo'];
    return ids.map(id => { const d = HB.ZOMBIES[id]; return d ? { id, ok: !!(d.name && d.desc && d.stats && d.draw && d.weight), hp: d.hp, armor: d.armor || 0, shield: d.shield || 0, speed: d.speed, weight: d.weight } : { id, ok: false }; });
  });
  defs.forEach(d => check(d.ok, `zumbi ${d.id} existe com name/desc/stats/draw/weight`));
  const tbl = Object.fromEntries(defs.map(d => [d.id, d]));
  check(tbl.comum.hp === 200 && tbl.capacete.armor === 370 && tbl.panela.armor === 1100 && tbl.escudo.shield === 800 && tbl.brutamontes.hp === 3000 && tbl.reimomo.hp === 9000, 'vida/armadura/escudo conforme DESIGN §6');
  check(tbl.comum.weight === 1 && tbl.capacete.weight === 2 && tbl.panela.weight === 4 && tbl.brutamontes.weight === 10, 'pesos do diretor conforme DESIGN');

  // pré-visualizações (game === null)
  await E(() => {
    const ids = Object.keys(HB.ZOMBIES).filter(id => !HB.ZOMBIES[id].hidden);
    const c = document.createElement('canvas'); c.id = 'sheet'; c.width = 1400; c.height = 640;
    c.style.cssText = 'position:fixed;left:0;top:0;z-index:99;background:#86b85e';
    document.body.appendChild(c);
    const ctx = c.getContext('2d');
    ids.forEach((id, i) => {
      const x = 110 + (i % 7) * 195, y = 280 + Math.floor(i / 7) * 310;
      HB.drawZombiePreview(ctx, HB.ZOMBIES[id], x, y, 1);
      ctx.fillStyle = '#1a2a10'; ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(HB.ZOMBIES[id].name, x, y + 26);
    });
  });
  await page.locator('#sheet').screenshot({ path: path.join(OUT, 'z01-previews.png') });
  await E(() => document.getElementById('sheet').remove());

  /* ---------------- comum: anda e come ---------------- */
  console.log('Comum');
  let r = await E(() => {
    const g = T.start();
    const z = T.spawn('comum', 2, 900); const x0 = z.x;
    T.step(5); const walked = x0 - z.x;
    const p = T.place('coco', 2, 3);
    T.stepUntil(() => z.state === 'eat', 60);
    const hp0 = p.hp; T.step(2);
    return { walked, eaten: hp0 - p.hp, speed: z.speed };
  });
  check(r.walked > 95 && r.walked < 130, `comum anda ~1 tile/5 s (andou ${r.walked.toFixed(1)} px)`);
  check(Math.abs(r.eaten - 200) < 15, `comum come 100/s (${r.eaten.toFixed(0)} em 2 s)`);

  r = await E(() => {
    const g = T.start(); const a = T.spawn('comum', 1, 900), b = T.spawn('comum', 3, 900);
    return { sc: [a.data.sc, b.data.sc], sp: [a.speed, b.speed], skin: [a.data.skin, b.data.skin] };
  });
  check(r.sc[0] !== r.sc[1] && r.skin[0] !== r.skin[1], 'variação por instância (escala/tom de pele)');

  /* ---------------- armaduras ---------------- */
  console.log('Armaduras');
  r = await E(() => {
    const g = T.start();
    const z = T.spawn('capacete', 2, 900);
    g.damageZombie(z, 300, { type: 'straight' }); const a1 = [z.armor, z.hp];
    g.damageZombie(z, 100, { type: 'straight' }); const a2 = [z.armor, z.hp];
    const p = T.spawn('panela', 1, 900);
    g.damageZombie(p, 1000, { type: 'straight' }); const p1 = [p.armor, p.hp];
    return { a1, a2, p1 };
  });
  check(r.a1[0] === 70 && r.a1[1] === 200, 'capacete absorve dano (armadura 370→70, vida intacta)');
  check(r.a2[0] === 0 && r.a2[1] === 170, 'sobra do dano passa para a vida quando o capacete cai');
  check(r.p1[0] === 100 && r.p1[1] === 200, 'panela aguenta 1000 de dano');

  // screenshot das etapas de amassado
  await E(() => {
    const g = T.start();
    const ks = [1, 0.6, 0.25, 0];
    ks.forEach((k, i) => {
      const a = T.spawn('capacete', 0, 360 + i * 200), b = T.spawn('panela', 2, 360 + i * 200), c = T.spawn('escudo', 4, 400 + i * 200);
      a.armor = a.maxArmor * k; b.armor = b.maxArmor * k; c.shield = c.maxShield * k;
      a.speed = b.speed = c.speed = 0;
    });
    T.step(0.3);
  });
  await page.waitForTimeout(150);
  await shot('z02-armor-stages');

  /* ---------------- escudo ---------------- */
  console.log('Escudo');
  r = await E(() => {
    const g = T.start();
    const z = T.spawn('escudo', 2, 900);
    g.damageZombie(z, 100, { type: 'straight', slow: 5 }); const s1 = [z.shield, z.hp, z.slowT];
    g.damageZombie(z, 50, { type: 'lobbed' }); const s2 = [z.shield, z.hp];
    g.damageZombie(z, 30, { type: 'straight', ignoreShield: true }); const s3 = [z.shield, z.hp];
    g.damageZombie(z, 800, { type: 'straight' }); const s4 = [z.shield, z.hp];
    // tiro reto real do milho é bloqueado
    const y = T.spawn('escudo', 1, 800); T.place('milho', 1, 1); T.step(6);
    return { s1, s2, s3, s4, y: [y.shield, y.hp] };
  });
  check(r.s1[0] === 700 && r.s1[1] === 200 && r.s1[2] === 0, 'escudo bloqueia tiro reto (sem lentidão)');
  check(r.s2[0] === 700 && r.s2[1] === 150, 'tiro em arco ignora o escudo');
  check(r.s3[1] === 120, 'ignoreShield passa pelo escudo');
  check(r.s4[0] === 0 && r.s4[1] === 120, 'excedente do escudo não passa; escudo cai em 0');
  check(r.y[0] < 800 && r.y[1] === 200, `milho acerta o escudo e não a vida (escudo ${r.y[0]}, vida ${r.y[1]})`);

  /* ---------------- guarda-chuva ---------------- */
  console.log('Guarda-chuva');
  r = await E(() => {
    const g = T.start();
    const u = T.spawn('guardachuva', 2, 760), nb = T.spawn('comum', 1, 820), same = T.spawn('comum', 2, 700), far = T.spawn('comum', 3, 1050);
    [u, nb, same, far].forEach(z => z.speed = 0);
    const lob = z => g.shoot({ kind: 'lobbed', x: 300, y: HB.grid.rowY(z.row) - 40, target: z, damage: 40, flight: 0.6, homing: true });
    lob(u); lob(nb); lob(same); lob(far);
    T.step(1);
    const res = { u: u.hp, nb: nb.hp, same: same.hp, far: far.hp, blockT: u.data.blockT };
    // tiro reto ainda acerta o guarda-chuva
    g.damageZombie(u, 50, { type: 'straight' }); res.uStraight = u.hp;
    return res;
  });
  check(r.u === 250, 'guarda-chuva bloqueia arco nele mesmo');
  check(r.nb === 200 && r.same === 200, 'guarda-chuva protege vizinhos (linha vizinha e mesma linha a < 1 tile)');
  check(r.far === 160, 'zumbi longe do guarda-chuva leva o arco normalmente');
  check(r.uStraight === 200, 'tiro reto acerta o Zumbi Guarda-Chuva');
  // screenshot do bloqueio
  await E(() => {
    const g = T.start();
    const u = T.spawn('guardachuva', 2, 760), nb = T.spawn('comum', 1, 810); u.speed = nb.speed = 0;
    g.shoot({ kind: 'lobbed', x: 400, y: 380, target: nb, damage: 40, flight: 0.6 });
    T.step(0.62);
  });
  await page.waitForTimeout(40);
  await shot('z03-umbrella-block');

  /* ---------------- parkour ---------------- */
  console.log('Parkour');
  r = await E(() => {
    const g = T.start();
    const p = T.place('milho', 2, 4);
    const z = T.spawn('parkour', 2, T.colX(6));
    const fast = z.speed * z.speedMul;
    let sawAir = false, maxUp = 0;
    T.stepUntil(() => { if (z.state === 'jump' && z.yOff < -10) { sawAir = true; maxUp = Math.min(maxUp, z.yOff); } return z.data.jumped; }, 20);
    const after = { x: z.x, px: p.x, phpOk: p.hp === p.maxHp && !p.dead, mul: z.speedMul, sawAir, maxUp, untarget: z.untargetable };
    // coco: não pula
    const c = T.place('coco', 3, 4); const z2 = T.spawn('parkour', 3, T.colX(6));
    T.stepUntil(() => z2.state === 'eat', 20);
    after.coco = { state: z2.state, jumped: !!z2.data.jumped };
    return after;
  });
  check(r.sawAir && r.maxUp < -60, `parkour salta em arco (altura ${(-r.maxUp).toFixed(0)} px)`);
  check(r.x < r.px - 30 && r.phpOk, 'parkour aterrissa depois da planta sem comê-la');
  check(Math.abs(r.mul - 1 / 1.8) < 0.01 && !r.untarget, 'parkour fica lento (1.0×) depois do pulo');
  check(r.coco.state === 'eat' && !r.coco.jumped, 'parkour não pula o Coco-Muralha (alto): come');
  // screenshot no ar
  await E(() => {
    const g = T.start(); T.place('milho', 2, 4); const z = T.spawn('parkour', 2, T.colX(6));
    T.stepUntil(() => z.state === 'jump' && z.data.jt > 0.45, 20);
    HB.debug.setTimeScale(0.1);
  });
  await page.waitForTimeout(60);
  await shot('z04-parkour-jump', { x: 420, y: 230, width: 480, height: 300 });

  /* ---------------- mineiro-dinamite ---------------- */
  console.log('Mineiro-Dinamite');
  r = await E(() => {
    const g = T.start();
    let cause = null; g.on('plantRemoved', d => { cause = d.cause; });
    const p = T.place('coco', 2, 4);
    const z = T.spawn('bombeiro', 2, T.colX(5) + 20);
    const tFuse = T.stepUntil(() => z.state === 'fuse', 20);
    const hpAtFuse = p.hp;
    T.step(1.0); const mid = { dead: p.dead, state: z.state };
    T.step(1.2);
    const res = { tFuse, hpAtFuse, max: p.maxHp, mid, dead: p.dead, cause, zDying: z.dying, kind: z.deathKind };
    // morrer antes = sem explosão
    const p2 = T.place('milho', 1, 4), z2 = T.spawn('bombeiro', 1, T.colX(5) + 20);
    T.stepUntil(() => z2.state === 'fuse', 20); T.step(0.8);
    g.damageZombie(z2, 999, { type: 'straight' });
    T.step(2.5);
    res.p2alive = !p2.dead;
    return res;
  });
  check(r.tFuse >= 0 && r.hpAtFuse === r.max, 'mineiro acende o pavio ao encostar (não come)');
  check(!r.mid.dead && r.mid.state === 'fuse', 'pavio dura ~2 s antes de explodir');
  check(r.dead && r.cause === 'exploded', 'explosão destrói a planta do tile (até Coco-Muralha)');
  check(r.zDying && r.kind === 'ash', 'mineiro some na explosão');
  check(r.p2alive, 'mineiro morto antes do fim do pavio não explode');
  await E(() => {
    const g = T.start(); T.place('milho', 2, 4); const z = T.spawn('bombeiro', 2, T.colX(5) + 20);
    T.stepUntil(() => z.state === 'fuse', 20); T.step(1.2); HB.debug.setTimeScale(0.1);
  });
  await page.waitForTimeout(60);
  await shot('z05-miner-fuse', { x: 420, y: 250, width: 420, height: 280 });

  /* ---------------- benzedeiro ---------------- */
  console.log('Benzedeiro');
  r = await E(() => {
    const g = T.start();
    const a = T.spawn('comum', 2, 700), h = T.spawn('curandeiro', 2, 760), far = T.spawn('comum', 0, 760);
    a.speed = 0; far.speed = 0;
    g.damageZombie(a, 100, { type: 'straight' }); g.damageZombie(h, 100, { type: 'straight' }); g.damageZombie(far, 100, { type: 'straight' });
    const hx0 = h.x;
    T.step(4.2);
    return { a: a.hp, h: h.hp, far: far.hp, held: Math.abs(h.x - hx0) < 2 };
  });
  check(r.a >= 160 && r.a <= 170, `benzedeiro cura zumbis próximos (100 → ${r.a})`);
  check(r.h >= 260, `benzedeiro cura a si mesmo (200 → ${r.h})`);
  check(r.far === 100, 'benzedeiro não cura fora do raio (~1,5 tile)');
  check(r.held, 'benzedeiro fica para trás de outro zumbi');
  await E(() => {
    const g = T.start(); const a = T.spawn('capacete', 2, 640), h = T.spawn('curandeiro', 2, 720); a.speed = 0;
    a.armor = 0; g.damageZombie(a, 80, { type: 'straight' });
    T.stepUntil(() => h.data.healT < 0.03, 5); T.step(0.12); HB.debug.setTimeScale(0.1);
  });
  await page.waitForTimeout(60);
  await shot('z06-healer-pulse', { x: 400, y: 200, width: 520, height: 340 });

  /* ---------------- brutamontes ---------------- */
  console.log('Brutamontes');
  r = await E(() => {
    const g = T.start();
    const causes = []; g.on('plantRemoved', d => causes.push(d.plant.id + ':' + d.cause));
    const c = T.place('coco', 2, 4);
    const z = T.spawn('brutamontes', 2, T.colX(5) + 40);
    const tS = T.stepUntil(() => z.state === 'smash', 20);
    const t0 = g.time; T.stepUntil(() => c.dead, 3); const smashTime = g.time - t0;
    const res = { tS, smashTime, cocoDead: c.dead };
    // cardo (rasteira)
    const cd = T.place('cardo', 1, 4); const z2 = T.spawn('brutamontes', 1, T.colX(5) + 40);
    T.stepUntil(() => cd.dead, 15);
    res.cardoDead = cd.dead;
    // arremesso do mirim a 50%
    const z3 = T.spawn('brutamontes', 3, 1000);
    g.damageZombie(z3, 1550, { type: 'straight' });
    let sawFly = false;
    T.stepUntil(() => { const m = g.zombies.find(q => q.id === 'mirim'); if (m && m.state === 'fly') sawFly = true; return m && m.state === 'walk'; }, 5);
    const m = g.zombies.find(q => q.id === 'mirim');
    res.mirim = m ? { x: m.x, row: m.row, targetable: !m.untargetable, yOff: m.yOff } : null;
    res.z3x = z3.x; res.sawFly = sawFly; res.thrown = z3.data.thrown;
    res.causes = causes;
    return res;
  });
  check(r.tS >= 0 && r.cocoDead && r.smashTime > 0.7 && r.smashTime < 1.0, `brutamontes esmaga com a marreta (golpe em ${r.smashTime.toFixed(2)} s; animação 1,2 s)`);
  check(r.causes.includes('coco:crushed'), 'planta esmagada sai com causa crushed');
  check(r.cardoDead && r.causes.includes('cardo:crushed'), 'brutamontes esmaga o Cardo-Espinhoso (rasteiro)');
  check(r.thrown && r.sawFly && r.mirim && r.mirim.x < r.z3x - 250 && r.mirim.row === 3 && r.mirim.targetable && r.mirim.yOff === 0, `arremessa o Zumbi Mirim a 50% de vida (mirim em x=${r.mirim && r.mirim.x.toFixed(0)})`);
  await E(() => {
    const g = T.start(); T.place('coco', 2, 4); const z = T.spawn('brutamontes', 2, T.colX(5) + 40);
    T.stepUntil(() => z.state === 'smash' && z.data.smT > 0.55, 20); HB.debug.setTimeScale(0.1);
  });
  await page.waitForTimeout(40);
  await shot('z07-brute-windup', { x: 380, y: 130, width: 520, height: 400 });
  await E(() => {
    const g = T.start(); T.place('coco', 2, 4); const z = T.spawn('brutamontes', 2, T.colX(5) + 40);
    T.stepUntil(() => z.state === 'smash' && z.data.smT > 0.84, 20); HB.debug.setTimeScale(0.1);
  });
  await page.waitForTimeout(40);
  await shot('z08-brute-smash', { x: 380, y: 130, width: 520, height: 400 });
  await E(() => {
    const g = T.start(); const z = T.spawn('brutamontes', 2, 900);
    g.damageZombie(z, 1550, { type: 'straight' });
    T.stepUntil(() => { const m = g.zombies.find(q => q.id === 'mirim'); return m && m.data.fly && m.data.fly.t > 0.4; }, 5); HB.debug.setTimeScale(0.1);
  });
  await page.waitForTimeout(40);
  await shot('z09-brute-throw', { x: 380, y: 100, width: 700, height: 440 });

  /* ---------------- todos andando no gramado ---------------- */
  await E(() => {
    T.start(5, 11);
    T.place('milho', 0, 0); T.place('coco', 1, 1); T.place('cardo', 3, 2);
    const ids = ['comum', 'estandarte', 'capacete', 'panela', 'corredor', 'parkour', 'escudo', 'guardachuva', 'bombeiro', 'curandeiro', 'brutamontes', 'mirim'];
    ids.forEach((id, i) => { const z = T.spawn(id, i % 5, 420 + Math.floor(i / 5) * 300 + (i % 5) * 30); });
    T.step(1.2); HB.debug.setTimeScale(0.15);
  });
  await page.waitForTimeout(200);
  await shot('z10-lawn-all');
  // comendo / lentos / atordoados / morrendo
  await E(() => {
    const g = T.start(5, 12);
    for (let r = 0; r < 5; r++) T.place('coco', r, 3);
    const a = T.spawn('comum', 0, T.colX(4)), b = T.spawn('capacete', 1, T.colX(4)), c = T.spawn('escudo', 2, T.colX(4)), d = T.spawn('panela', 3, T.colX(4)), e = T.spawn('guardachuva', 4, T.colX(4));
    const s1 = T.spawn('corredor', 0, 800), s2 = T.spawn('comum', 2, 820), s3 = T.spawn('estandarte', 4, 780), dy = T.spawn('comum', 1, 1000), dy2 = T.spawn('capacete', 3, 1000);
    T.step(1.5);
    g.slowZombie(s1, 10); g.slowZombie(e, 10); g.stunZombie(s2, 10); g.freezeZombie(s3, 10);
    dy2.armor = 0; g.damageZombie(dy, 500, { type: 'straight' }); g.damageZombie(dy2, 500, { type: 'straight' });
    T.step(0.45); HB.debug.setTimeScale(0.1);
  });
  await page.waitForTimeout(80);
  await shot('z11-status-eat-death');

  /* ---------------- chefe ---------------- */
  console.log('Rei Momo Zumbi (chefe)');
  r = await E(() => {
    const g = T.start(5, 21);
    for (let r = 0; r < 5; r++) { T.place('milho', r, 0); T.place('milho', r, 1); T.place('coco', r, 5); }
    const b = T.spawn('reimomo', 2);
    const parts = g.zombies.filter(z => z.id === 'momoparte');
    const res = { boss: g.boss === b, parts: parts.length, partRows: parts.map(p => p.row).sort().join(',') };
    T.stepUntil(() => b.data.mode === 'fight', 15);
    res.enteredX = b.x;
    // dano encaminhado das outras linhas
    const h0 = b.hp; g.damageZombie(parts[0], 100, { type: 'straight' }); res.fwd = h0 - b.hp;
    // explosão 3×3 cobrindo 3 partes conta uma vez
    const h1 = b.hp; g.explodeTiles(1, 8, 1, 1800); res.explo = h1 - b.hp;
    // imune a lentidão / atordoamento
    g.slowZombie(b, 5); g.stunZombie(b, 5); res.immune = b.slowT === 0 && b.stunT === 0;
    // ações: registra telegrafo -> efeito
    let actStart = null, firstStun = null, firstStunDelay = null, summoned = 0, sawConfetti = false, sawSummon = false;
    const startN = g.zombies.length;
    const spawned = []; g.on('spawn', z => { if (z.id !== 'momoparte') spawned.push(z.id); });
    for (let i = 0; i < 40 * 60; i++) {
      if (b.data.act === 'confetti' && actStart === null) { actStart = g.time; sawConfetti = true; }
      if (b.data.act === 'summon') sawSummon = true;
      if (actStart !== null && firstStun === null && g.plants.some(p => p.stunT > 0)) { firstStun = g.time; firstStunDelay = firstStun - actStart; }
      g.simStep(1 / 60);
    }
    res.sawConfetti = sawConfetti; res.sawSummon = sawSummon; res.stunDelay = firstStunDelay;
    res.spawned = spawned;
    res.hpK = b.hp / b.maxHp;
    res.phase = b.data.phase;
    res.x = b.x;
    res.lost = g.result;
    return res;
  });
  check(r.boss, 'chefe registrado em game.boss (barra de vida)');
  check(r.parts === 4 && r.partRows === '0,1,3,4', 'carro alegórico ocupa as 5 linhas (partes nas linhas 0,1,3,4)');
  check(r.enteredX <= 1135, 'chefe entra rolando e para na direita');
  check(r.fwd === 100, 'dano em outra linha vai para o chefe');
  check(r.explo === 1800, `explosão em várias partes conta uma vez (${r.explo})`);
  check(r.immune, 'chefe é imune a lentidão/atordoamento');
  check(r.sawConfetti && r.stunDelay !== null && r.stunDelay >= 1.5, `bomba de confete atordoa plantas com aviso prévio (${r.stunDelay && r.stunDelay.toFixed(2)} s)`);
  check(r.sawSummon && r.spawned.length >= 2, `chefe invoca zumbis (${r.spawned.join(',')})`);
  // fases + morte
  r = await E(() => {
    const g = HB.game, b = g.boss;
    g.damageZombie(b, b.hp - b.maxHp * 0.3, { type: 'straight' });
    T.step(0.2);
    const ph = b.data.phase;
    const others = g.zombies.filter(z => !z.dying && z !== b && z.id !== 'momoparte').length;
    g.damageZombie(b, 99999, { type: 'straight' });
    const res = { ph, others, dying: b.dying, othersAlive: g.zombies.filter(z => !z.dying).length };
    T.step(1.0);
    res.partsLeft = g.zombies.filter(z => z.id === 'momoparte').length;
    T.step(3.0);
    res.removed = g.zombies.indexOf(b) < 0;
    res.alive = g.aliveZombies();
    return res;
  });
  check(r.ph === 3, 'chefe entra na fase 3 abaixo de 33%');
  check(r.dying && r.othersAlive === 0, `ao morrer o chefe derruba todos os foliões (${r.others} em campo)`);
  check(r.partsLeft === 0 && r.removed && r.alive === 0, 'partes e chefe são removidos após a morte comemorativa');

  // screenshots da luta
  await E(() => {
    const g = T.start(5, 33);
    for (let r = 0; r < 5; r++) { T.place('milho', r, 0); T.place('milhoduplo', r, 1); T.place('coco', r, 4); }
    T.place('abacaxi', 1, 2); T.place('hortela', 3, 2);
    const b = T.spawn('reimomo', 2);
    T.stepUntil(() => b.data.mode === 'fight', 15);
    T.stepUntil(() => b.data.act === 'confetti' && b.data.actT > 0.8, 30);
    HB.debug.setTimeScale(0.05);
  });
  await page.waitForTimeout(80);
  await shot('z12-boss-telegraph');
  await E(() => { const g = HB.game, b = g.boss; T.stepUntil(() => b.data.act === 'summon' && b.data.actT > 0.7, 30); });
  await page.waitForTimeout(80);
  await shot('z13-boss-summon');
  await E(() => { const g = HB.game, b = g.boss; g.damageZombie(b, b.hp - 3000, { type: 'straight' }); T.step(1.2); });
  await page.waitForTimeout(80);
  await shot('z14-boss-phase3');
  await E(() => { const g = HB.game, b = g.boss; g.damageZombie(b, 99999, { type: 'straight' }); T.step(1.0); });
  await page.waitForTimeout(60);
  await shot('z15-boss-death');
  await E(() => { T.step(1.4); });
  await page.waitForTimeout(60);
  await shot('z16-boss-death2');

  // fase de chefe real (simulação de ponta a ponta com plantas fortes)
  r = await E(() => {
    HB.LEVELS['t-boss'] = { id: 't-boss', world: 3, rows: 5, startDew: 9999, skyDew: false, plants: ['milho'],
      waves: { firstDelay: 2, list: [[{ id: 'reimomo', row: 2 }]] } };
    HB.debug.startLevel('t-boss', null, { seed: 5 });
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) HB.debug.place(c === 2 ? 'coco' : 'jabuticaba', r, c, true);
    const s = HB.debug.runToEnd(400);
    return { result: s.result, time: s.time };
  });
  check(r.result === 'won', `luta completa contra o chefe termina (${r.result} em ${r.time} s)`);

  console.log('\nErros de console: ' + (errors.length ? '\n' + errors.join('\n') : 'nenhum'));
  check(errors.length === 0, 'sem erros de console');
  console.log(`\n${passes} ok, ${failures} falha(s). Screenshots em ${OUT}`);
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
