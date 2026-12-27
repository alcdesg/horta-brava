/* Horta Brava — teste de fumaça (Playwright + Chromium).
 * Uso: node tests/smoke.js [pastaDeScreenshots]
 * Abre via file://, coleta erros de console, tira screenshots (desktop 1280x720 e celular deitado),
 * joga a fase 1-3 pelos ganchos HB.debug e por toques reais, e verifica vitória/derrota.
 */
'use strict';
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = process.argv[2] || process.env.SHOTS || path.join(__dirname, '..', 'tests', 'shots');
fs.mkdirSync(OUT, { recursive: true });
const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');

const errors = [];
let failures = 0;
function check(cond, msg) { if (!cond) { failures++; console.log('  FALHOU: ' + msg); } else console.log('  ok: ' + msg); }

function watch(page, tag) {
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${tag}] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`[${tag}] pageerror: ${e.message}`));
}
/** converte coordenadas lógicas (1280x720) para coordenadas da página */
async function L(page, x, y) {
  const r = await page.evaluate(() => { const b = document.getElementById('game').getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, h: b.height }; });
  return { x: r.l + x / 1280 * r.w, y: r.t + y / 720 * r.h };
}
async function click(page, x, y) { const p = await L(page, x, y); await page.mouse.click(p.x, p.y); }
async function tap(page, x, y) { const p = await L(page, x, y); await page.touchscreen.tap(p.x, p.y); }
const st = page => page.evaluate(() => HB.debug.state());
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.png') });
const frames = (page, ms) => page.waitForTimeout(ms || 120);

(async () => {
  const browser = require('./nocloud')(await chromium.launch());   // sem contas na nuvem: save local

  /* ================= desktop ================= */
  console.log('Desktop 1280x720');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  watch(page, 'desktop');
  await page.goto(URL);
  await page.waitForFunction(() => window.HB && HB.engine && HB.engine.sceneName === 'title');
  await page.evaluate(() => { HB.save.reset(); });
  await frames(page, 500);
  await shot(page, '01-title');

  await click(page, 640, 476); // Jogar
  await page.waitForFunction(() => HB.engine.sceneName === 'map', null, { timeout: 3000 });
  await frames(page, 400);
  await shot(page, '02-map');
  check((await st(page)).scene === 'map', 'clicar em Jogar abre o mapa');

  // fase 1-1 via clique real no mapa
  await click(page, 230, 270);
  await page.waitForFunction(() => HB.engine.sceneName === 'battle', null, { timeout: 3000 });
  await frames(page, 700);
  await shot(page, '03-intro-1-1');
  await page.waitForFunction(() => HB.game.phase === 'play', null, { timeout: 5000 });
  await frames(page, 300);
  // tutorial: clicar no cartão e no tile (toque-toque)
  const card = await page.evaluate(() => HB.game.cardRect('milho'));
  await click(page, card.x + card.w / 2, card.y + card.h / 2);
  check(await page.evaluate(() => !!(HB.game.selected && HB.game.selected.card)), 'clicar no cartão seleciona');
  await page.mouse.move((await L(page, 400, 400)).x, (await L(page, 400, 400)).y);
  await frames(page, 150);
  await shot(page, '04-ghost-1-1');
  await click(page, HB_colX(1), HB_rowY(2));
  let s = await st(page);
  check(s.plants === 1 && s.dew === 50, 'toque no tile planta e desconta orvalho (plants=' + s.plants + ', dew=' + s.dew + ')');
  // arrastar do cartão até o tile (sem orvalho suficiente -> não deve plantar)
  await page.evaluate(() => HB.debug.addDew(100));
  await page.evaluate(() => { HB.game.cards[0].cd = 0; });
  {
    const a = await L(page, card.x + card.w / 2, card.y + card.h / 2), b = await L(page, HB_colX(3), HB_rowY(2));
    await page.mouse.move(a.x, a.y); await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(a.x + (b.x - a.x) * i / 8, a.y + (b.y - a.y) * i / 8); await frames(page, 16); }
    await shot(page, '05-drag-1-1');
    await page.mouse.up();
  }
  s = await st(page);
  check(s.plants === 2, 'arrastar do cartão até o tile planta (plants=' + s.plants + ')');
  // coletar orvalho com clique
  await page.evaluate(() => HB.game.spawnDew(700, 300, { vx: 0, vy: -100 }));
  await page.evaluate(() => HB.debug.step(1.2));
  const dewBefore = (await st(page)).dew;
  const d = await page.evaluate(() => { const d = HB.game.dews.find(d => d.state === 'rest'); return d && { x: d.x, y: d.y }; });
  if (d) await click(page, d.x + 20, d.y + 15);
  check((await st(page)).dew === dewBefore + 25, 'clicar perto da gota coleta +25');

  // pausa
  await click(page, 1196 + 36, 12 + 36);
  await frames(page, 200);
  check((await st(page)).paused === true, 'botão de pausa pausa');
  await shot(page, '06-pause');
  await click(page, 640, 241); // Continuar
  check((await st(page)).paused === false, 'Continuar despausa');

  /* ---- 1-3 via debug: batalha cheia ---- */
  await page.evaluate(() => HB.debug.startLevel('1-3', ['orvalheira', 'milho', 'coco'], { seed: 42, autoCollect: true }));
  await page.evaluate(() => {
    for (let r = 0; r < 5; r++) { HB.debug.place('orvalheira', r, 0); HB.debug.place('milho', r, 1); HB.debug.place('milho', r, 2); HB.debug.place('milho', r, 3); }
    HB.debug.place('coco', 1, 6); HB.debug.place('coco', 3, 6);
    ['comum', 'capacete', 'comum', 'capacete', 'comum'].forEach((id, r) => HB.debug.spawn(id, r, 900 + r * 40));
    HB.debug.spawn('comum', 1, 1100); HB.debug.spawn('capacete', 3, 1180);
  });
  await page.evaluate(() => HB.debug.step(5.5));
  await frames(page, 150);
  await shot(page, '07-battle-1-3');
  s = await st(page);
  check(s.projectiles > 0, 'milhos estão atirando (projéteis=' + s.projectiles + ')');
  // slow/flash/ash visual check
  await page.evaluate(() => { const g = HB.game; const z = g.zombies.filter(z => !z.dying)[0]; if (z) g.slowZombie(z, 5); g.explode(1000, HB.grid.groundY(3), 60, 50); });
  await frames(page, 120);
  await shot(page, '08-effects');

  // rodar até o fim
  s = await page.evaluate(() => HB.debug.runToEnd(600));
  check(s.result === 'won', '1-3 com defesa forte termina em vitória (result=' + s.result + ', t=' + s.time + ')');
  check(s.rewardPending, 'prêmio aguardando toque');
  await frames(page, 300);
  await shot(page, '09-reward');
  // toque real no prêmio
  const rw = await page.evaluate(() => ({ x: HB.game.reward.x, y: HB.game.reward.y }));
  await click(page, rw.x, rw.y);
  await page.waitForFunction(() => HB.engine.sceneName === 'result', null, { timeout: 6000 });
  await frames(page, 500);
  await shot(page, '10-result-win');
  check(await page.evaluate(() => HB.save.levelStars('1-3') >= 1), 'vitória salva estrelas');

  /* ---- derrota ---- */
  await page.evaluate(() => HB.debug.startLevel('1-1', ['milho'], { seed: 3 }));
  await page.evaluate(() => { HB.debug.spawn('comum', 2, 700); });
  s = await page.evaluate(() => HB.debug.step(40));
  check(s.mowersLeft === 0, 'carrinho de mão disparou (mowersLeft=' + s.mowersLeft + ')');
  await page.evaluate(() => { HB.debug.spawn('comum', 2, 400); });
  s = await page.evaluate(() => { for (let i = 0; i < 60 * 30 && HB.game.result === 'playing'; i++) HB.game.simStep(1 / 60); return HB.debug.step(1.8); });
  check(s.result === 'lost', 'zumbi sem carrinho = derrota (result=' + s.result + ')');
  await frames(page, 150);
  await shot(page, '11-lost');

  /* ---- noite com lápides e chuva/esteira (temas) ---- */
  await page.evaluate(() => {
    HB.LEVELS['t-night'] = { id: 't-night', world: 2, rows: 5, plants: ['orvalheira', 'milho', 'coco'], tombstones: { count: 5 }, waves: { firstDelay: 1, list: [{ zombies: ['comum', 'capacete'], graves: 2 }] } };
    HB.WORLDS[1].levels.push('t-night');
    HB.debug.startLevel('t-night', null, { seed: 5 });
    HB.debug.place('milho', 2, 1);
  });
  await page.evaluate(() => HB.debug.step(3.2));
  await frames(page, 150);
  await shot(page, '12-night');
  await page.evaluate(() => {
    HB.LEVELS['t-rain'] = { id: 't-rain', world: 3, rows: 5, conveyor: { plants: { milho: 3, coco: 1, orvalheira: 1 }, interval: 1 }, waves: { firstDelay: 2, list: [['comum', 'comum', 'capacete']] } };
    HB.debug.startLevel('t-rain', null, { seed: 9 });
  });
  await page.evaluate(() => HB.debug.step(7));
  await frames(page, 150);
  await shot(page, '13-rain-conveyor');
  s = await st(page);
  // pegar cartão da esteira com clique e plantar
  await click(page, 112 + 37, 12 + 50);
  await click(page, HB_colX(2), HB_rowY(2));
  check((await st(page)).plants === 1, 'esteira: pegar cartão e plantar');

  /* ---- desempenho headless: 1-3 acelerado ---- */
  const perf = await page.evaluate(() => {
    HB.debug.startLevel('1-3', ['orvalheira', 'milho', 'coco'], { seed: 7, autoCollect: true });
    for (let r = 0; r < 5; r++) { HB.debug.place('milho', r, 1); HB.debug.place('milho', r, 2); }
    const t0 = performance.now(); const s = HB.debug.step(300); return { ms: performance.now() - t0, s };
  });
  console.log('  300 s simulados em ' + perf.ms.toFixed(0) + ' ms; result=' + perf.s.result);
  check(perf.ms < 8000, 'simulação headless rápida');
  await ctx.close();

  /* ================= celular deitado ================= */
  console.log('Celular (iPhone 13 deitado)');
  const dev = devices['iPhone 13 landscape'];
  const mctx = await browser.newContext({ ...dev });
  const mp = await mctx.newPage();
  watch(mp, 'mobile');
  await mp.goto(URL);
  await mp.waitForFunction(() => window.HB && HB.engine && HB.engine.sceneName === 'title');
  await frames(mp, 500);
  await shot(mp, '20-mobile-title');
  await tap(mp, 640, 476);
  await mp.waitForFunction(() => HB.engine.sceneName === 'map', null, { timeout: 3000 });
  await mp.evaluate(() => HB.debug.startLevel('1-3', ['orvalheira', 'milho', 'coco'], { seed: 11 }));
  const mc = await mp.evaluate(() => HB.game.cardRect('orvalheira'));
  await tap(mp, mc.x + 30, mc.y + 40);
  await tap(mp, HB_colX(0), HB_rowY(2));
  check((await st(mp)).plants === 1, 'toque-toque no celular planta');
  await mp.evaluate(() => { HB.debug.addDew(500); HB.debug.place('milho', 1, 1); HB.debug.place('coco', 2, 4); HB.debug.spawn('comum', 1, 1000); HB.debug.spawn('capacete', 2, 1100); HB.debug.step(4); });
  await frames(mp, 200);
  await shot(mp, '21-mobile-battle');
  await mctx.close();

  // retrato
  const pctx = await browser.newContext({ ...devices['iPhone 13'] });
  const pp = await pctx.newPage();
  watch(pp, 'portrait');
  await pp.goto(URL);
  await frames(pp, 500);
  check(await pp.evaluate(() => !document.getElementById('rotate').classList.contains('hidden')), 'overlay "Gire o celular" em retrato');
  await shot(pp, '22-portrait');
  await pp.click('#rotate-btn');
  await frames(pp, 300);
  check(await pp.evaluate(() => document.getElementById('rotate').classList.contains('hidden')), '"Jogar assim mesmo" fecha o overlay');
  await shot(pp, '23-portrait-dismissed');
  await pctx.close();

  await browser.close();
  const real = errors.filter(e => !/AudioContext/.test(e));
  console.log('\nErros/avisos de console: ' + real.length);
  real.slice(0, 30).forEach(e => console.log('  ' + e));
  if (real.length) failures++;
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  console.log('Screenshots em ' + OUT);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });

// helpers de grade (espelham HB.grid com os valores de config.js)
function HB_colX(col) { return 180 + (col + 0.5) * 112; }
function HB_rowY(row) { return 136 + (row + 0.5) * 110; }
