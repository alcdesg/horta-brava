/* Horta Brava — teste ponta a ponta no celular (Playwright + Chromium, toque real).
 * Uso: node tests/e2e.test.js [pastaDeScreenshots]
 * Joga como um jogador num celular deitado (iPhone SE e Pixel 7): título → mapa → tutorial 1-1 só com toques →
 * prêmio → próxima fase → seleção de sementes → plantar (toque-toque e arrastar), coletar orvalho, pá, 2×, pausa,
 * reiniciar, sair → derrota → tentar de novo → almanaque → configurações (apagar com confirmação) → sobrevivência.
 * Também: retrato no meio da fase, localStorage que lança / save corrompido, áreas de toque ampliadas.
 */
'use strict';
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = process.argv[2] || process.env.SHOTS || path.join(__dirname, 'shots', 'e2e');
fs.mkdirSync(OUT, { recursive: true });
const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');

let failures = 0, passes = 0;
const errors = [];
function check(cond, msg) { if (cond) { passes++; console.log('  ok: ' + msg); } else { failures++; console.log('  FALHOU: ' + msg); } }

const colX = c => 180 + (c + 0.5) * 112, rowY = r => 136 + (r + 0.5) * 110;
async function open(browser, devName, tag, init) {
  const ctx = await browser.newContext({ ...devices[devName] });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${tag}] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`[${tag}] pageerror: ${e.message}`));
  await page.goto(URL);
  await page.waitForFunction(() => window.HB && HB.engine && HB.engine.sceneName === 'title');
  page._ctx = ctx;
  return page;
}
/** coordenadas lógicas (1280×720) → página */
async function L(page, x, y) {
  const r = await page.evaluate(() => { const b = document.getElementById('game').getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, h: b.height }; });
  return { x: r.l + x / 1280 * r.w, y: r.t + y / 720 * r.h };
}
async function tap(page, x, y) { const p = await L(page, x, y); await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(50); }
/** arrasto com o dedo (eventos de toque reais via CDP) */
async function drag(page, x0, y0, x1, y1, steps) {
  steps = steps || 10;
  const a = await L(page, x0, y0), b = await L(page, x1, y1);
  const cdp = page._cdp || (page._cdp = await page._ctx.newCDPSession(page));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + (b.x - a.x) * i / steps, y: a.y + (b.y - a.y) * i / steps }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(50);
}
const st = page => page.evaluate(() => HB.debug.state());
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.png') });
const waitScene = (page, name, t) => page.waitForFunction(n => HB.engine.sceneName === n && !HB.engine.transitioning, name, { timeout: t || 5000 });
/** botões visíveis da cena atual (+ do modal aberto) */
const buttons = page => page.evaluate(() => {
  const s = HB.engine.scene, out = [];
  (s.buttons || []).forEach(b => { if (b.isVisible()) out.push({ l: b.label || b.icon || '', x: b.x + b.w / 2, y: b.y + b.h / 2 }); });
  if (s.modal) s.modal.buttons.forEach(b => out.push({ l: 'modal:' + b.label, x: b.x + b.w / 2, y: b.y + b.h / 2 }));
  return out;
});
async function tapButton(page, re) {
  const b = (await buttons(page)).find(b => re.test(b.l));
  if (!b) throw new Error('botão ' + re + ' não encontrado');
  await tap(page, b.x, b.y);
}

(async () => {
  const browser = require('./nocloud')(await chromium.launch());   // sem contas na nuvem: save local

  /* ============ 1. Primeira sessão no iPhone SE deitado (o menor) ============ */
  console.log('iPhone SE deitado — primeira sessão');
  let p = await open(browser, 'iPhone SE landscape', 'se');
  await p.evaluate(() => HB.save.reset());
  await p.waitForTimeout(400);
  await tapButton(p, /^Jogar$/);
  await waitScene(p, 'map');
  check(true, 'Jogar abre o mapa');
  await tap(p, 230, 270);                       // nó 1-1
  await waitScene(p, 'battle');
  await p.waitForFunction(() => HB.game.phase === 'play', null, { timeout: 6000 });
  const card = await p.evaluate(() => HB.game.cardRect('milho'));
  await tap(p, card.x + card.w / 2, card.y + card.h / 2);
  check(await p.evaluate(() => HB.game.data.tut === 1), 'tutorial: tocar no cartão avança para "toque no gramado"');
  await tap(p, colX(2), rowY(2));
  let s = await st(p);
  check(s.plants === 1 && s.dew === 50, 'tutorial: tocar no gramado planta e cobra 100 (dew=' + s.dew + ')');
  await p.waitForFunction(() => HB.game.data.tut === 3, null, { timeout: 15000 });
  const drop = await p.evaluate(() => { const d = HB.game.dews.find(d => d.state === 'rest'); return { x: d.x, y: d.y }; });
  await tap(p, drop.x + 34, drop.y + 30);       // perto, não em cima: raio de toque generoso
  check((await st(p)).dew === 75, 'tutorial: tocar perto da gota coleta +25');
  await shot(p, 'e2e-01-tutorial');
  // resto da fase em tempo acelerado, coletando gotas e plantando com toques
  await p.evaluate(() => HB.debug.setTimeScale(10));
  let won = false;
  for (let i = 0; i < 260 && !won; i++) {
    const g = await p.evaluate(() => { const g = HB.game; return g && { r: g.result, rw: g.reward && g.reward.state, dew: g.dew, cd: g.cards[0].cd, n: g.plants.length,
      dews: g.dews.filter(d => d.state !== 'collect').map(d => [d.x, d.y]) }; });
    if (!g) break;
    if (g.rw) { won = true; break; }
    for (const d of g.dews) await tap(p, d[0], d[1]);
    if (g.dew >= 100 && g.cd <= 0 && g.n < 6) { await tap(p, card.x + card.w / 2, card.y + card.h / 2); await tap(p, colX([1, 0, 3, 4, 5][g.n - 1] || 0), rowY(2)); }
    await p.waitForTimeout(120);
  }
  await p.evaluate(() => HB.debug.setTimeScale(1));
  check(won, '1-1 vencida jogando só com toques');
  await p.waitForFunction(() => HB.game.reward && HB.game.reward.state === 'wait', null, { timeout: 5000 });
  const rw = await p.evaluate(() => ({ x: HB.game.reward.x, y: HB.game.reward.y }));
  await shot(p, 'e2e-02-reward');
  await tap(p, rw.x + 40, rw.y + 40);
  await waitScene(p, 'result', 8000);
  check(await p.evaluate(() => HB.save.isPlantUnlocked('orvalheira') && HB.save.levelStars('1-1') >= 1), 'prêmio tocado: Orvalheira desbloqueada e estrelas salvas');
  await p.waitForTimeout(900);
  await shot(p, 'e2e-03-result');
  await tapButton(p, /Próxima/);
  await waitScene(p, 'battle');
  check((await st(p)).levelId === '1-2', 'Próxima fase abre a 1-2');

  /* ---- seleção de sementes (1-4) e controles da batalha ---- */
  await p.evaluate(() => { ['1-2', '1-3'].forEach(id => HB.save.completeLevel(id, 3)); ['pinha', 'coco'].forEach(id => HB.save.unlockPlant(id)); HB.engine.go('map', { world: 1 }); });
  await waitScene(p, 'map');
  const n14 = await p.evaluate(() => HB.engine.scene.nodes.find(n => n.id === '1-4'));
  await tap(p, n14.x, n14.y);
  await waitScene(p, 'seeds');
  const sel0 = await p.evaluate(() => HB.engine.scene.sel.slice());
  const slot0 = await p.evaluate(() => { const s = HB.engine.scene, i = s.sel.indexOf('coco'), q = s.slotPos(i); return { x: q.x + 40, y: q.y + 55 }; });
  await tap(p, slot0.x, slot0.y);
  check(await p.evaluate(() => HB.engine.scene.sel.indexOf('coco') < 0), 'sementes: tocar na vaga tira a planta');
  const cell = await p.evaluate(() => { const s = HB.engine.scene, i = s.avail.indexOf('coco'), q = s.gridPos(i); return { x: q.x + 43, y: q.y + 58 }; });
  await tap(p, cell.x, cell.y);
  await p.waitForTimeout(300);
  check(await p.evaluate(() => HB.engine.scene.sel.indexOf('coco') >= 0), 'sementes: tocar na grade escolhe de volta (' + sel0.join(',') + ')');
  await shot(p, 'e2e-04-seeds');
  await tapButton(p, /Começar/);
  await waitScene(p, 'battle');
  await p.waitForFunction(() => HB.game.phase === 'play', null, { timeout: 6000 });
  await p.evaluate(() => HB.debug.addDew(600));
  const cards = await p.evaluate(() => { const o = {}; HB.game.cards.forEach(c => o[c.id] = { x: c.x + c.w / 2, y: c.y + c.h / 2 }); return o; });
  await drag(p, cards.orvalheira.x, cards.orvalheira.y, colX(0), rowY(0), 12);
  s = await st(p);
  check(s.plantList.indexOf('orvalheira@0,0:300') >= 0, 'arrastar o cartão até o gramado planta');
  await tap(p, cards.milho.x, cards.milho.y); await tap(p, colX(1), rowY(0));
  check((await st(p)).plants === 2, 'toque-toque planta');
  await p.evaluate(() => HB.game.cards.forEach(c => c.cd = 0));
  await drag(p, cards.milho.x, cards.milho.y, colX(0), rowY(0), 10);
  s = await st(p);
  check(s.plants === 2 && s.dew === 500, 'não planta em tile ocupado nem cobra (dew=' + s.dew + ')');
  const cd = await p.evaluate(() => HB.game.cards.find(c => c.id === 'milho').cd);
  check(cd === 0, 'recarga não é gasta ao falhar o plantio');
  await tap(p, cards.milho.x, 126);              // borda de baixo do cartão (área ampliada no toque)
  check(await p.evaluate(() => !!(HB.game.selected && HB.game.selected.card && HB.game.selected.card.id === 'milho')), 'área de toque do cartão vai até perto do gramado');
  await tap(p, colX(4), 702);                    // fora do gramado
  check(await p.evaluate(() => !HB.game.selected) && (await st(p)).plants === 2, 'tocar fora do gramado cancela sem plantar');
  const sh = await p.evaluate(() => { const r = HB.game.shovelRect; return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; });
  await tap(p, sh.x, sh.y); await tap(p, colX(1), rowY(0));
  s = await st(p);
  check(s.plants === 1 && s.stats.shovelUsed === 1, 'pá remove a planta');
  await p.evaluate(() => { const g = HB.game; const d = g.spawnDew(0, 0, {}); d.x = 640; d.y = 420; d.state = 'rest'; });
  await tap(p, 640 + 40, 420 + 40);
  check((await st(p)).dew === 525, 'gota coletada com toque a ~56 px');
  await tap(p, 1114 + 36, 48);
  check((await st(p)).speed === 2, 'botão 2× acelera');
  await tap(p, 1196 + 36, 12 + 72 + 12);         // 12 px abaixo do desenho do botão: dentro da área ampliada no toque
  check((await st(p)).paused, 'pausa com toque perto do botão (área ampliada)');
  await shot(p, 'e2e-05-pause');
  const pb = await p.evaluate(() => HB.game.pauseButtons.map(b => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })));
  const sfx0 = await p.evaluate(() => HB.save.get('settings.sfx'));
  await tap(p, pb[3].x, pb[3].y);
  check(await p.evaluate(v => HB.save.get('settings.sfx') === !v, sfx0), 'pausa: alternar Som');
  await tap(p, pb[3].x, pb[3].y);
  await tap(p, pb[0].x, pb[0].y);
  s = await st(p);
  check(!s.paused && s.speed === 2, 'Continuar despausa e mantém 2×');
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  check((await st(p)).paused, 'aba oculta pausa sozinha');
  await tap(p, pb[1].x, pb[1].y);                // Reiniciar
  await p.waitForFunction(() => HB.engine.sceneName === 'battle' && HB.game.phase === 'intro' && HB.game.plants.length === 0, null, { timeout: 5000 });
  check(true, 'Reiniciar recomeça a fase');
  await p.waitForFunction(() => HB.game.phase === 'play', null, { timeout: 6000 });
  await tap(p, 1196 + 36, 48);
  await tap(p, pb[2].x, pb[2].y);                // Sair para o mapa
  await waitScene(p, 'map');
  check(true, 'Sair para o mapa');

  /* ---- derrota e tentar de novo ---- */
  await p.evaluate(() => { HB.debug.startLevel('1-4', ['milho', 'orvalheira'], { seed: 2 }); HB.game.mowers.forEach(m => { if (m) m.state = 'gone'; }); HB.debug.spawn('comum', 2, 170); });
  await p.waitForFunction(() => HB.game.result === 'lost', null, { timeout: 15000 });
  await waitScene(p, 'result', 8000);
  check(await p.evaluate(() => !HB.engine.sceneParams.won && HB.engine.sceneParams.stats.time > 0), 'derrota leva ao resultado (com tempo preenchido)');
  await p.waitForTimeout(500);
  await shot(p, 'e2e-06-lost');
  await tapButton(p, /Tentar/);
  await waitScene(p, 'battle');
  check((await st(p)).levelId === '1-4', 'Tentar de novo reabre a fase');

  /* ---- almanaque e configurações ---- */
  await p.evaluate(() => HB.engine.go('title'));
  await waitScene(p, 'title');
  await tapButton(p, /Almanaque/);
  await waitScene(p, 'almanac');
  await tapButton(p, /Zumbis/);
  check(await p.evaluate(() => HB.engine.scene.tab === 'z'), 'almanaque: aba Zumbis');
  await tapButton(p, /^back$/);
  await waitScene(p, 'title');
  await tapButton(p, /Opções/);
  await waitScene(p, 'settings');
  const before = await p.evaluate(() => JSON.stringify(HB.save.settings()));
  for (const re of [/Efeitos/, /Música/, /Coleta/, /FPS/, /Vibra/, /Menos/]) await tapButton(p, re);
  const after = await p.evaluate(() => HB.save.settings());
  const b0 = JSON.parse(before);
  check(['sfx', 'music', 'autoCollect', 'showFps'].every(k => after[k] === !b0[k]), 'configurações: todos os interruptores alternam');
  for (const re of [/Efeitos/, /Música/, /Coleta/, /FPS/, /Vibra/, /Menos/]) await tapButton(p, re);
  await tapButton(p, /Apagar/);
  await tapButton(p, /modal:Cancelar/);
  check(await p.evaluate(() => HB.save.levelStars('1-1') > 0), 'apagar progresso: Cancelar mantém o progresso');
  await tapButton(p, /Apagar/);
  await shot(p, 'e2e-07-reset');
  await tapButton(p, /modal:Apagar/);
  check(await p.evaluate(() => HB.save.levelStars('1-1') === 0 && !HB.save.isPlantUnlocked('orvalheira')), 'apagar progresso: confirmar apaga');

  /* ---- sobrevivência ---- */
  await p.evaluate(() => { HB.LEVEL_ORDER.slice(0, 8).forEach(id => HB.save.completeLevel(id, 2)); ['orvalheira', 'pinha', 'coco', 'roma', 'hortela'].forEach(id => HB.save.unlockPlant(id)); HB.engine.go('title'); });
  await waitScene(p, 'title');
  await tapButton(p, /Sobreviv/);
  await waitScene(p, 'seeds');
  await tapButton(p, /Começar/);
  await waitScene(p, 'battle');
  await p.evaluate(() => { HB.debug.step(70); HB.game.mowers.forEach(m => { if (m) m.state = 'gone'; }); HB.game.plants.slice().forEach(q => HB.game.removePlant(q, 'shovel')); });
  await waitScene(p, 'result', 60000);
  const sv = await p.evaluate(() => HB.engine.sceneParams.survival);
  check(sv && sv.waves >= 1 && typeof sv.prevBest === 'number', 'sobrevivência termina no resultado com ondas (' + JSON.stringify(sv) + ')');
  await p.waitForTimeout(1900);
  await shot(p, 'e2e-08-survival');
  await p._ctx.close();

  /* ============ 2. Pixel 7: girar no meio da fase, tamanhos ============ */
  console.log('Pixel 7 deitado — rotação e layout');
  p = await open(browser, 'Pixel 7 landscape', 'pixel');
  await p.evaluate(() => { HB.debug.unlockAll(); HB.debug.startLevel('2-3', ['orvalheira', 'milho', 'coco'], { seed: 4 }); HB.debug.place('milho', 2, 1); });
  await p.setViewportSize({ width: 360, height: 863 });
  await p.waitForTimeout(300);
  check(await p.evaluate(() => !document.getElementById('rotate').classList.contains('hidden')) && (await st(p)).paused, 'girar para retrato mostra o aviso e pausa');
  await p.setViewportSize({ width: 863, height: 360 });
  await p.waitForTimeout(300);
  const sz = await p.evaluate(() => { const r = HB.engine.canvas.getBoundingClientRect(); return { w: r.width, h: r.height, hidden: document.getElementById('rotate').classList.contains('hidden') }; });
  check(sz.hidden && Math.abs(sz.h - 360) < 2 && Math.abs(sz.w - 640) < 2, 'voltar a deitar: aviso some e o canvas reocupa a tela (' + sz.w + '×' + sz.h + ')');
  const pb2 = await p.evaluate(() => { const b = HB.game.pauseButtons[0]; return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; });
  await tap(p, pb2.x, pb2.y);
  check(!(await st(p)).paused, 'continuar depois de girar');
  // gestos do navegador bloqueados
  const css = await p.evaluate(() => { const c = getComputedStyle(document.getElementById('game')); return c.touchAction + '|' + getComputedStyle(document.body).userSelect; });
  check(/none/.test(css), 'canvas sem zoom/seleção por gesto (' + css + ')');
  await p._ctx.close();

  /* ============ 3. Armazenamento bloqueado / save corrompido ============ */
  console.log('Armazenamento');
  p = await open(browser, 'iPhone SE landscape', 'nostorage', () => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('bloqueado', 'SecurityError'); } });
  });
  await p.evaluate(() => { HB.save.completeLevel('1-1', 3); HB.debug.startLevel('1-2'); HB.debug.step(20); });
  check(await p.evaluate(() => !HB.save.available() && HB.save.levelStars('1-1') === 3), 'sem localStorage o jogo roda e guarda em memória');
  await p._ctx.close();
  p = await open(browser, 'iPhone SE landscape', 'throwing', () => {
    ['getItem', 'setItem', 'removeItem'].forEach(m => { Storage.prototype[m] = function () { throw new Error('quota'); }; });
  });
  await p.evaluate(() => { HB.save.unlockPlant('coco'); HB.engine.go('almanac'); });
  await waitScene(p, 'almanac');
  check(await p.evaluate(() => HB.save.isPlantUnlocked('coco')), 'localStorage que lança não quebra o jogo');
  await p._ctx.close();
  p = await open(browser, 'iPhone SE landscape', 'corrupt', () => {
    try { localStorage.setItem('hortabrava.v1', '{"progress":{"unlockedPlants":"milho","completed":[1],"seenZombies":3},"settings":{"volume":"alto","sfx":"sim"},"ui":{"lastSeeds":"x"}}'); } catch (e) { }
  });
  const cor = await p.evaluate(() => {
    HB.save.unlockPlant('pinha'); HB.save.completeLevel('1-1', 2);
    HB.engine.go('seeds', { levelId: '1-4' }, { fade: false }); HB.engine.draw();
    const pr = HB.save.progress(), se = HB.save.settings();
    return Array.isArray(pr.unlockedPlants) && pr.unlockedPlants.indexOf('milho') >= 0 && se.volume >= 0 && se.volume <= 1 && typeof se.sfx === 'boolean';
  });
  check(cor, 'save corrompido é corrigido ao carregar');
  await p._ctx.close();
  p = await open(browser, 'iPhone SE landscape', 'badjson', () => { try { localStorage.setItem('hortabrava.v1', '{não é json'); } catch (e) { } });
  check(await p.evaluate(() => HB.save.available() && HB.save.progress().unlockedPlants[0] === 'milho'), 'JSON inválido volta ao padrão sem erro');
  await p._ctx.close();

  await browser.close();
  console.log('\nErros/avisos de console: ' + errors.length);
  errors.slice(0, 20).forEach(e => console.log('  ' + e));
  if (errors.length) failures++;
  console.log(`\n${passes} ok, ${failures} falha(s). Screenshots em ${OUT}`);
  console.log(failures ? 'FALHOU' : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
