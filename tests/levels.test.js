/* Horta Brava — teste das fases e menus (Playwright + Chromium).
 * Uso: node tests/levels.test.js [pastaDeScreenshots]
 *  1) validador estrutural de js/content/levels.js (roda em Node, sem navegador)
 *  2) navegação por toques em todas as cenas (desktop 1280x720 e celular deitado), screenshots
 *  3) tutorial 1-1, esteira curada 3-3, todas as fases iniciam e rodam 40 s sem erro
 */
'use strict';
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');
const vm = require('vm');

const OUT = process.argv[2] || path.join(__dirname, 'shots-levels');
fs.mkdirSync(OUT, { recursive: true });
const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html');

let failures = 0;
function check(cond, msg) { if (!cond) { failures++; console.log('  FALHOU: ' + msg); } else console.log('  ok: ' + msg); }

/* ===================================================================
 * 1) Validador estrutural
 * =================================================================== */
const PLANTS = ['orvalheira', 'milho', 'coco', 'pinha', 'hortela', 'cardo', 'milhoduplo', 'roma', 'dioneia', 'bambu', 'babosa', 'abacaxi', 'pimenta', 'caju', 'jabuticaba', 'cebola'];
const ZOMBIES = ['comum', 'estandarte', 'capacete', 'panela', 'corredor', 'parkour', 'escudo', 'guardachuva', 'bombeiro', 'curandeiro', 'brutamontes', 'reimomo'];
const ORDER = ['1-1', '1-2', '1-3', '1-4', '1-5', '1-6', '1-7', '1-8', '2-1', '2-2', '2-3', '2-4', '2-5', '2-6', '2-7', '2-8', '3-1', '3-2', '3-3', '3-4', '3-5', '3-6'];
const REWARD = { '1-1': 'orvalheira', '1-2': 'pinha', '1-3': 'coco', '1-4': 'roma', '1-5': 'hortela', '1-6': 'cardo', '1-7': 'milhoduplo', '1-8': 'dioneia',
  '2-1': 'bambu', '2-2': 'babosa', '2-3': 'abacaxi', '2-4': 'pimenta', '2-5': 'caju', '2-6': 'cebola', '2-7': 'jabuticaba', '2-8': null };
const NEWZ = { '1-3': 'capacete', '1-4': 'estandarte', '1-5': 'corredor', '1-7': 'escudo', '1-8': 'panela', '2-2': 'parkour', '2-4': 'bombeiro', '2-5': 'guardachuva', '2-6': 'curandeiro', '2-8': 'brutamontes', '3-6': 'reimomo' };
const ROWS = { '1-1': 1, '1-2': 3, '1-3': 3 };

function structural() {
  console.log('Validador estrutural (levels.js)');
  const sandbox = { window: {}, console };
  sandbox.window.HB = { save: { progress: () => ({}), isLevelCompleted: () => false } };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/content/levels.js'), 'utf8'), sandbox);
  const HB = sandbox.window.HB;
  check(JSON.stringify(HB.LEVEL_ORDER) === JSON.stringify(ORDER), 'LEVEL_ORDER tem as 22 fases na ordem');
  check(HB.WORLDS.length === 3 && HB.WORLDS.map(w => w.theme).join() === 'day,night,rain', '3 mundos com temas dia/noite/chuva');
  const firstSeen = {};
  const errs = [];
  const durations = [];
  const all = ORDER.concat([HB.SURVIVAL_ID]);
  all.forEach(id => {
    const lv = HB.LEVELS[id];
    if (!lv) { errs.push(id + ': inexistente'); return; }
    const e = m => errs.push(id + ': ' + m);
    if (lv.id !== id) e('id diferente da chave');
    if (!lv.title || !lv.intro) e('sem title/intro');
    if (typeof lv.starRule !== 'function' || !lv.starText || lv.starText.length !== 3) e('regra de estrelas incompleta');
    if (lv.survival) {
      if (!lv.waves || lv.waves.mode !== 'gen') e('sobrevivência deve usar gerador');
      Object.keys((lv.waves && lv.waves.pool) || {}).forEach(z => { if (ZOMBIES.indexOf(z) < 0) e('zumbi desconhecido no pool: ' + z); });
      return;
    }
    const world = +id[0];
    if (lv.world !== world) e('world errado');
    const rows = ROWS[id] || 5;
    if (lv.rows !== rows) e('linhas ' + lv.rows + ' (esperado ' + rows + ')');
    if (id in REWARD && lv.reward !== REWARD[id]) e('prêmio ' + lv.reward + ' (esperado ' + REWARD[id] + ')');
    if (world === 3 && lv.reward) e('mundo 3 não dá planta');
    if (lv.reward && PLANTS.indexOf(lv.reward) < 0) e('prêmio desconhecido');
    (lv.plants || []).concat(lv.forcedPlants || []).forEach(p => { if (PLANTS.indexOf(p) < 0) e('planta desconhecida ' + p); });
    if (lv.conveyor) Object.keys(lv.conveyor.plants || {}).forEach(p => { if (PLANTS.indexOf(p) < 0) e('planta desconhecida na esteira ' + p); });
    const idx = ORDER.indexOf(id);
    if (idx < 3) { if (!lv.plants || lv.choosePlants) e('1-1..1-3 devem ter cartões fixos'); }
    else if (!lv.choosePlants && !lv.conveyor) e('a partir de 1-4 o jogador escolhe as sementes');
    if (lv.choosePlants && lv.seedSlots !== (world === 1 ? 6 : 8)) e('seedSlots ' + lv.seedSlots);
    // plantas fixas precisam estar liberadas antes da fase
    const owned = ['milho']; ORDER.slice(0, idx).forEach(o => { if (HB.LEVELS[o].reward) owned.push(HB.LEVELS[o].reward); });
    (lv.plants || []).forEach(p => { if (owned.indexOf(p) < 0) e('planta fixa ' + p + ' ainda não ganha'); });
    if (world === 2 && !lv.tombstones) e('fase noturna sem lápides');
    if (id === '3-3' && !lv.conveyor) e('3-3 deve ser esteira');
    if (NEWZ[id] && lv.newZombie !== NEWZ[id]) e('newZombie ' + lv.newZombie + ' (esperado ' + NEWZ[id] + ')');
    const list = (lv.waves && lv.waves.list) || [];
    if (list.length < 5) e('poucas ondas');
    if (!list.some(w => w.big)) e('sem grande horda');
    const flag = lv.waves.flagZombie === undefined ? 'estandarte' : lv.waves.flagZombie;
    list.forEach((w, wi) => {
      const zs = (Array.isArray(w) ? w : w.zombies) || [];
      const ids = [];
      zs.forEach(z => { const zid = typeof z === 'string' ? z : z.id; const n = typeof z === 'string' ? 1 : (z.count || 1); for (let k = 0; k < n; k++) ids.push(zid); });
      if (w.big && flag) ids.push(flag);
      ids.forEach(zid => {
        if (ZOMBIES.indexOf(zid) < 0) e('zumbi desconhecido ' + zid);
        if (!(zid in firstSeen)) {
          firstSeen[zid] = id;
          // apresentação gentil: na 1ª aparição o zumbi novo vem sozinho ou quase (onda pequena)
          if (zid !== 'estandarte' && zid !== 'comum' && ids.length > 3) e('zumbi novo ' + zid + ' estreia numa onda grande');
        }
      });
    });
    // duração estimada (sem adiantamento): firstDelay + intervalos
    const wv = lv.waves;
    let tt = wv.firstDelay, iv = wv.interval;
    for (let i = 1; i < list.length; i++) { tt += list[i].delay !== undefined ? list[i].delay : iv; iv = Math.max(wv.minInterval, iv * wv.decay); }
    tt += 25;
    durations.push(id + ':' + Math.round(tt) + 's');
    if (tt < 140 || tt > 360) e('duração estimada fora de 2,5–5 min: ' + Math.round(tt) + ' s');
  });
  Object.keys(NEWZ).forEach(id => { const z = NEWZ[id]; if (firstSeen[z] && firstSeen[z] !== id) errs.push(z + ' aparece antes da fase que o apresenta (' + firstSeen[z] + ' < ' + id + ')'); });
  ZOMBIES.forEach(z => { if (!firstSeen[z]) errs.push('zumbi nunca aparece: ' + z); });
  console.log('  durações estimadas: ' + durations.join(' '));
  errs.forEach(x => console.log('    - ' + x));
  check(errs.length === 0, 'todas as fases válidas (' + errs.length + ' problemas)');
  check(typeof HB.levelZombies === 'function' && HB.LEVELS['3-6'].zombiesPreview.indexOf('reimomo') >= 0, 'prévia de zumbis derivada das ondas');
  // regra de estrelas
  const lv = HB.LEVELS['1-4'];
  check(lv.starRule({ mowersUsed: 0, plantsLost: 0 }) === 3 && lv.starRule({ mowersUsed: 1, plantsLost: 0 }) === 1 && lv.starRule({ mowersUsed: 0, plantsLost: 2 }) === 2, 'regra de estrelas 1/2/3');
  check(HB.LEVELS['2-8'].starRule({ mowersUsed: 0, plantsLost: 2 }) === 3, 'maxLost permite 3★ com perdas toleradas');
}

/* ===================================================================
 * 2) Navegador
 * =================================================================== */
const errors = [], missing = [];
function watch(page, tag) {
  page.on('console', m => {
    const t = m.text();
    if (m.type() === 'warning' && /inexistente|desconhecido/.test(t)) { missing.push(t); return; }
    if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${tag}] ${m.type()}: ${t}`);
  });
  page.on('pageerror', e => errors.push(`[${tag}] pageerror: ${e.message}`));
}
async function L(page, x, y) {
  const r = await page.evaluate(() => { const b = document.getElementById('game').getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, h: b.height }; });
  return { x: r.l + x / 1280 * r.w, y: r.t + y / 720 * r.h };
}
const st = page => page.evaluate(() => HB.debug.state());
const frames = (page, ms) => page.waitForTimeout(ms || 120);
const scene = page => page.evaluate(() => HB.engine.sceneName);
async function waitScene(page, name, ms) { await page.waitForFunction(n => HB.engine.sceneName === n && !HB.engine.transitioning, name, { timeout: ms || 4000 }); await frames(page, 250); }

async function run(browser, ctxOpts, tag, touch) {
  console.log('Navegação: ' + tag);
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  watch(page, tag);
  const tap = async (x, y) => { const p = await L(page, x, y); if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y); await frames(page, 90); };
  const shot = name => page.screenshot({ path: path.join(OUT, tag + '-' + name + '.png') });
  await page.goto(URL);
  await page.waitForFunction(() => window.HB && HB.engine && HB.engine.sceneName === 'title');
  await page.evaluate(() => { HB.save.reset(); HB.engine.go('title', null, { fade: false }); });
  await frames(page, 700);
  await shot('01-title');

  // Sobrevivência bloqueada
  await tap(380, 594);
  check(await scene(page) === 'title', tag + ': Sobrevivência bloqueada no início');
  await frames(page, 300);
  await shot('01b-title-toast');

  // Almanaque
  await tap(670, 594); await waitScene(page, 'almanac');
  await shot('02-almanac-plants');
  await tap(502, 58); await frames(page, 400);
  await shot('03-almanac-zombies');
  await tap(20 + 40, 18 + 40); await waitScene(page, 'title');

  // Configurações
  await tap(930, 594); await waitScene(page, 'settings');
  const ac0 = await page.evaluate(() => HB.save.settings().autoCollect);
  await tap(250 + 190, 210 + 38);
  check(await page.evaluate(() => HB.save.settings().autoCollect) === !ac0, tag + ': alternar coleta automática salva');
  await tap(250 + 190, 302 + 38);
  check(await page.evaluate(() => HB.save.settings().vibrate === false), tag + ': alternar vibração salva');
  await tap(650 + 190, 302 + 38);
  check(await page.evaluate(() => HB.save.settings().reducedMotion === true), tag + ': alternar menos movimento salva');
  await page.evaluate(() => { HB.save.set('settings.vibrate', true); HB.save.set('settings.reducedMotion', false); });
  await tap(370 + 540 * 0.3, 446);
  const vol = await page.evaluate(() => HB.save.settings().volume);
  check(Math.abs(vol - 0.3) < 0.06, tag + ': tocar na barra ajusta volume (' + vol + ')');
  await tap(650 + 190, 512 + 38); await frames(page, 350);
  await shot('04-settings-confirm');
  check(await page.evaluate(() => !!HB.scenes.settings.modal), tag + ': diálogo de confirmação desenhado');
  await tap(350 + 140, 440 + 42);
  check(await page.evaluate(() => !HB.scenes.settings.modal), tag + ': Cancelar fecha o diálogo');
  await page.evaluate(() => HB.save.set('settings.autoCollect', false));
  await shot('05-settings');
  await tap(60, 58); await waitScene(page, 'title');

  // Mapa
  await tap(640, 476); await waitScene(page, 'map');
  await shot('06-map-w1');
  await tap(128 + 316 + 150, 58); await frames(page, 300);
  check((await page.evaluate(() => HB.scenes.map.world)) === 1, tag + ': mundo 2 bloqueado no início');
  await shot('07-map-locked-toast');
  // 1-1 direto para a batalha (pula a escolha)
  await tap(230, 270); await waitScene(page, 'battle');
  check((await st(page)).levelId === '1-1', tag + ': nó 1-1 inicia a batalha');
  await page.waitForFunction(() => HB.game.phase === 'play', null, { timeout: 5000 });
  await frames(page, 300);
  await shot('08-tutorial-1');
  // tutorial
  const t0 = await page.evaluate(() => HB.game.data.tut);
  const card = await page.evaluate(() => HB.game.cardRect('milho'));
  await tap(card.x + card.w / 2, card.y + card.h / 2);
  const t1 = await page.evaluate(() => HB.game.data.tut);
  await shot('09-tutorial-2');
  await tap(180 + 2.5 * 112, 136 + 2.5 * 110);
  const t2 = await page.evaluate(() => HB.game.data.tut);
  await page.evaluate(() => { HB.game.speed = 2; });
  await page.waitForFunction(() => HB.game.data.tut === 3, null, { timeout: 15000 }).catch(() => { });
  const t3 = await page.evaluate(() => HB.game.data.tut);
  await shot('10-tutorial-dew');
  const dw = await page.evaluate(() => { const d = HB.game.dews.find(d => d.state === 'rest'); return d && { x: d.x, y: d.y }; });
  if (dw) await tap(dw.x, dw.y);
  const t4 = await page.evaluate(() => HB.game.data.tut);
  check(t0 === 0 && t1 === 1 && t2 === 2 && t3 === 3 && t4 === 4, tag + ': tutorial 1-1 avança (cartão→gramado→gota→coleta) ' + [t0, t1, t2, t3, t4].join(','));
  await frames(page, 200);
  await shot('11-tutorial-collected');

  // vitória 1-1 + prêmio
  await page.evaluate(() => { HB.debug.startLevel('1-1', ['milho'], { seed: 1 }); for (let c = 0; c < 5; c++) HB.debug.place('milho', 2, c); });
  let s = await page.evaluate(() => HB.debug.runToEnd(600));
  check(s.result === 'won', tag + ': 1-1 com 5 Milhos vence');
  const rw = await page.evaluate(() => ({ x: HB.game.reward.x, y: HB.game.reward.y }));
  await tap(rw.x, rw.y);
  await waitScene(page, 'result', 8000);
  await frames(page, 2600);
  await shot('12-result-win-reward');
  check(await page.evaluate(() => HB.save.isPlantUnlocked('orvalheira') && HB.save.isLevelCompleted('1-1')), tag + ': vitória libera Orvalheira e salva a fase');
  // Próxima fase -> 1-2 (cartões fixos, sem seleção)
  await tap(330 + 150, 616 + 44); await waitScene(page, 'battle');
  check((await st(page)).levelId === '1-2', tag + ': Próxima fase abre 1-2');
  await frames(page, 2800);
  await shot('13-battle-1-2');

  // derrota
  await page.evaluate(() => { HB.debug.startLevel('1-2', null, { seed: 3 }); for (const r of [1, 2, 3]) { HB.debug.spawn('comum', r, 300); HB.debug.spawn('comum', r, 600); } });
  s = await page.evaluate(() => { for (let i = 0; i < 60 * 80 && HB.game.result === 'playing'; i++) HB.game.simStep(1 / 60); return HB.debug.state(); });
  check(s.result === 'lost', tag + ': derrota acontece');
  await waitScene(page, 'result', 9000);
  await frames(page, 1200);
  await shot('14-result-lose');
  await tap(330 + 150, 616 + 44); await waitScene(page, 'battle');
  check((await st(page)).levelId === '1-2', tag + ': Tentar de novo reinicia a fase');

  // liberar tudo -> mapa mundos 2 e 3
  await page.evaluate(() => { HB.debug.unlockAll(); const p = HB.save.progress(); HB.LEVEL_ORDER.slice(0, 9).forEach((id, i) => { p.completed[id] = 1 + (i % 3); }); HB.save.write(); HB.engine.go('map', { world: 1 }, { fade: false }); });
  await frames(page, 500);
  await shot('15-map-w1-progress');
  await tap(128 + 316 + 150, 58); await frames(page, 600);
  check((await page.evaluate(() => HB.scenes.map.world)) === 2, tag + ': aba do mundo 2');
  await shot('16-map-w2');
  await tap(128 + 632 + 150, 58); await frames(page, 600);
  await shot('17-map-w3');
  check((await page.evaluate(() => HB.scenes.map.world)) === 3, tag + ': aba do mundo 3');

  // seleção de sementes 2-2 (nó 2 do mundo 2)
  await tap(128 + 316 + 150, 58); await frames(page, 400);
  await tap(420, 228); await waitScene(page, 'seeds');
  await shot('18-seeds');
  const n0 = await page.evaluate(() => HB.scenes.seeds.sel.length);
  const s0 = await page.evaluate(() => HB.scenes.seeds.slotPos(0));
  await tap(s0.x + 43, s0.y + 58);
  const n1 = await page.evaluate(() => HB.scenes.seeds.sel.length);
  check(n1 === n0 - 1, tag + ': tocar semente escolhida remove (' + n0 + '→' + n1 + ')');
  const g0 = await page.evaluate(() => { const sc = HB.scenes.seeds; const i = sc.avail.findIndex(id => sc.unlocked.includes(id) && !sc.sel.includes(id)); return i >= 0 ? sc.gridPos(i) : null; });
  if (g0) await tap(g0.x + 43, g0.y + 58);
  const n2 = await page.evaluate(() => HB.scenes.seeds.sel.length);
  check(!g0 || n2 === n1 + 1, tag + ': tocar planta adiciona semente (' + n1 + '→' + n2 + ')');
  await frames(page, 400);
  await shot('19-seeds-edit');
  const chosen = await page.evaluate(() => HB.scenes.seeds.sel.slice());
  await tap(880 + 190, 600 + 50); await waitScene(page, 'battle');
  const cards = await page.evaluate(() => HB.game.cards.map(c => c.id));
  check(JSON.stringify(cards) === JSON.stringify(chosen.filter(id => true)), tag + ': Começar! leva as sementes escolhidas');
  check(JSON.stringify(await page.evaluate(() => HB.save.get().ui.lastSeeds)) === JSON.stringify(chosen), tag + ': última seleção salva');
  await page.evaluate(() => HB.debug.step(14));
  await frames(page, 200);
  await shot('20-battle-night');

  // sobrevivência
  await page.evaluate(() => HB.engine.go('title', null, { fade: false }));
  await frames(page, 300);
  await tap(380, 594); await waitScene(page, 'seeds');
  await shot('21-seeds-survival');
  await tap(880 + 190, 600 + 50); await waitScene(page, 'battle');
  check(await page.evaluate(() => HB.game.level.survival === true), tag + ': Sobrevivência inicia');
  await page.evaluate(() => { const g = HB.game; g.director.index = 7; for (const r of [0, 1, 2, 3, 4]) { HB.debug.spawn('comum', r, 300); HB.debug.spawn('comum', r, 700); } });
  await page.evaluate(() => { for (let i = 0; i < 60 * 80 && HB.game.result === 'playing'; i++) HB.game.simStep(1 / 60); });
  await waitScene(page, 'result', 9000);
  await frames(page, 2200);
  await shot('22-result-survival');
  check(await page.evaluate(() => HB.save.progress().survivalBest) >= 5, tag + ': recorde de sobrevivência salvo');

  // vitória final -> créditos
  await page.evaluate(() => HB.engine.go('result', { levelId: '3-6', won: true, stars: 3, prevStars: 0, reward: null, newPlant: false, stats: { plantsPlaced: 40, plantsLost: 1, mowersUsed: 0, zombiesKilled: 120, time: 290 }, survival: null, plants: [] }, { fade: false }));
  await frames(page, 2400);
  await shot('23-result-final');
  await tap(330 + 150, 616 + 44); await waitScene(page, 'credits');
  await frames(page, 3500);
  await shot('24-credits');
  await tap(980 + 140, 616 + 42); await waitScene(page, 'title');
  await shot('25-title-unlocked');

  // almanaque com tudo liberado
  await tap(670, 594); await waitScene(page, 'almanac');
  await tap(20 + 300 / 2 + 0, 0); // nada
  const cell = await page.evaluate(() => HB.scenes.almanac.cellPos(1));
  await tap(cell.x + 60, cell.y + 60); await frames(page, 500);
  await shot('26-almanac-detail');
  await tap(502, 58); await frames(page, 300);
  const zc = await page.evaluate(() => HB.scenes.almanac.cellPos(2));
  await tap(zc.x + 60, zc.y + 60); await frames(page, 500);
  await shot('27-almanac-zombie-detail');
  await ctx.close();
}

/* ===================================================================
 * 3) Todas as fases iniciam / esteira curada / créditos de conteúdo
 * =================================================================== */
async function allLevels(browser) {
  console.log('Todas as fases (HB.debug)');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  watch(page, 'levels');
  await page.goto(URL);
  await page.waitForFunction(() => window.HB && HB.engine && HB.engine.sceneName === 'title');
  const res = await page.evaluate(() => {
    HB.debug.unlockAll();
    const out = [];
    HB.LEVEL_ORDER.concat([HB.SURVIVAL_ID]).forEach(id => {
      try {
        const lv = HB.LEVELS[id];
        HB.debug.startLevel(id, lv.choosePlants ? HB.save.progress().unlockedPlants.filter(p => HB.PLANTS[p]).slice(0, lv.seedSlots) : null, { seed: 5, autoCollect: true });
        const g = HB.game;
        const s = HB.debug.step(40);
        out.push({ id, ok: s.scene === 'battle' && s.levelId === id, waves: s.waves, graves: g.graves.length, theme: g.theme, rows: g.rows.length, belt: g.conveyor ? g.conveyor.cards.map(c => c.id) : null });
      } catch (e) { out.push({ id, ok: false, err: String(e) }); }
    });
    return out;
  });
  const bad = res.filter(r => !r.ok);
  bad.forEach(b => console.log('    - ' + b.id + ' ' + (b.err || '')));
  check(bad.length === 0, 'as 23 fases iniciam e rodam 40 s sem travar');
  const night = res.filter(r => r.id[0] === '2');
  check(night.every(r => r.theme === 'night' && r.graves > 0), 'fases noturnas com tema noite e lápides');
  const belt = res.find(r => r.id === '3-3');
  const expected = await page.evaluate(() => ['milho', 'milho', 'coco', 'milho', 'pinha', 'milho', 'milho', 'hortela', 'coco', 'roma'].filter(id => HB.PLANTS[id]));
  check(belt && belt.belt && belt.belt.length >= 3 && belt.belt.every((id, i) => id === expected[i]), '3-3: esteira segue a sequência curada (' + (belt && belt.belt.join(',')) + ')');
  await page.evaluate(() => { HB.debug.startLevel('3-3', null, { seed: 2 }); HB.debug.step(22); });
  await frames(page, 200);
  await page.screenshot({ path: path.join(OUT, 'levels-3-3-belt.png') });
  // 1-3 dica de zumbi novo
  const hint = await page.evaluate(() => { HB.debug.startLevel('1-3', ['orvalheira', 'milho'], { seed: 1 }); HB.debug.spawn('capacete', 2, 1200); return HB.game.hintObj && HB.game.hintObj.text; });
  check(/Novo zumbi/.test(hint || ''), '1-3: dica automática ao aparecer o zumbi novo');
  await ctx.close();
}

(async () => {
  structural();
  const browser = require('./nocloud')(await chromium.launch());   // sem contas na nuvem: save local
  await run(browser, { viewport: { width: 1280, height: 720 } }, 'desk', false);
  await run(browser, { ...devices['iPhone 13 landscape'] }, 'phone', true);
  await allLevels(browser);
  await browser.close();
  console.log('\nAvisos de conteúdo ainda ausente (esperado enquanto plantas/zumbis são escritos): ' + new Set(missing).size + ' tipos');
  [...new Set(missing)].slice(0, 12).forEach(m => console.log('  ' + m));
  console.log('Erros/avisos de console: ' + errors.length);
  errors.slice(0, 30).forEach(e => console.log('  ' + e));
  if (errors.length) failures++;
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  console.log('Screenshots em ' + OUT);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
