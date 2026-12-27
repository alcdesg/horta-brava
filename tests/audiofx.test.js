/* Horta Brava — teste de áudio e efeitos (Playwright + Chromium).
 * Uso: node tests/audiofx.test.js [pastaDeScreenshots]
 * - destrava o áudio com um clique, toca todos os efeitos/aliases/músicas (sem exceções nem erros de console)
 * - renderiza cada efeito num OfflineAudioContext: precisa ter som (pico > 0.01) e não clipar (pico <= 1)
 * - dispara todas as funções de HB.fx numa batalha e tira screenshots
 * - mede desempenho do fx (300 quadros com o pool cheio)
 */
'use strict';
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = process.argv[2] || path.join(__dirname, 'shots-audiofx');
fs.mkdirSync(OUT, { recursive: true });
const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');

let failures = 0;
function check(cond, msg) { if (!cond) { failures++; console.log('  FALHOU: ' + msg); } else console.log('  ok: ' + msg); }

(async () => {
  const browser = require('./nocloud')(await chromium.launch());   // sem contas na nuvem: save local
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));

  await page.goto(URL);
  await page.waitForFunction(() => window.HB && HB.engine && HB.engine.sceneName === 'title');
  await page.evaluate(() => { HB.save.reset(); });

  /* ---------------- áudio ---------------- */
  console.log('Áudio');
  check(await page.evaluate(() => HB.audio.ready === false), 'antes do gesto o áudio não está pronto (sem aviso de autoplay)');
  await page.mouse.click(30, 700);                 // gesto (canto vazio)
  await page.waitForFunction(() => HB.audio.ready, null, { timeout: 3000 }).catch(() => { });
  check(await page.evaluate(() => HB.audio.ready), 'clique destrava o AudioContext');

  const names = await page.evaluate(() => HB.audio.NAMES.slice());
  const aliases = await page.evaluate(() => Object.keys(HB.audio.ALIASES));
  console.log('  ' + names.length + ' efeitos, ' + aliases.length + ' aliases');
  const extra = ['shootIce', 'spear', 'lob', 'zap', 'burp', 'heal', 'mineArm', 'fire', 'fuse', 'boom', 'smash', 'jump', 'bossRoar',
    'confetti', 'metal', 'splat', 'coin', 'unlock', 'star', 'select', 'deny', 'seedLift', 'plantDrop', 'wheelbarrow',
    'plant', 'error', 'shovel', 'dew', 'produce', 'hit', 'hitMetal', 'armorBreak', 'zombieDie', 'chomp', 'bite', 'groan', 'mower',
    'wave', 'finalWave', 'ready', 'go', 'pop', 'reward', 'win', 'lose', 'explode', 'thunder', 'click', 'shoot', 'freeze',
    'stink', 'land', 'umbrella', 'summon', 'bossDie', 'throw', 'gulp', 'whoosh'];
  const missing = await page.evaluate(list => list.filter(n => !HB.audio.has(n)), extra);
  check(missing.length === 0, 'todos os nomes pedidos existem (faltando: ' + missing.join(',') + ')');

  const playRes = await page.evaluate(async (all) => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    let thrown = 0;
    const before = HB.audio.stats.played;
    for (const n of all) {
      try { HB.audio.play(n); HB.audio.play(n, { vol: 0.5, pitch: 1.3 }); HB.audio.play(n, { pan: -0.5 }); } catch (e) { thrown++; }
      await wait(70);
    }
    try { HB.audio.play('nomeQueNaoExiste'); HB.audio.play(undefined); HB.audio.play(null, null); HB.audio.play(42, { vol: 'x' }); } catch (e) { thrown++; }
    return { thrown, played: HB.audio.stats.played - before, throttled: HB.audio.stats.throttled };
  }, names.concat(aliases));
  check(playRes.thrown === 0, 'play() nunca lança (inclusive nomes desconhecidos)');
  check(playRes.played >= names.length, 'efeitos tocados: ' + playRes.played + ' (limitados por repetição: ' + playRes.throttled + ')');

  // inundação: 500 'hit' num quadro e HB.debug.step não podem passar do orçamento
  const flood = await page.evaluate(() => {
    const s0 = HB.audio.stats.played;
    for (let i = 0; i < 500; i++) { HB.audio.play('hit'); HB.audio.play('shoot'); HB.audio.play('chomp'); HB.audio.play('splat'); HB.audio.play('zap'); HB.audio.play('puff'); HB.audio.play('lob'); HB.audio.play('spear'); HB.audio.play('freeze'); HB.audio.play('bounce'); HB.audio.play('thump'); }
    return HB.audio.stats.played - s0;
  });
  check(flood <= 12, 'inundação de 5500 chamadas num quadro tocou só ' + flood + ' vozes');

  // músicas
  const tracks = await page.evaluate(() => HB.audio.TRACKS.slice());
  for (const t of tracks.concat(['title', 'map', 'qualquerCoisa'])) {
    await page.evaluate(n => HB.audio.music(n), t);
    await page.waitForTimeout(350);
  }
  check(await page.evaluate(() => HB.audio.current() === 'day'), 'música desconhecida cai em "day"');
  await page.evaluate(() => { HB.audio.music('night'); HB.audio.music('night'); HB.audio.music('boss'); });
  await page.waitForTimeout(400);
  await page.evaluate(() => { HB.audio.music(null); HB.audio.stopMusic(); HB.audio.setVolume(0.5); HB.audio.applySettings(); HB.audio.setVolume(0.8); });
  check(await page.evaluate(() => HB.audio.current() === null), 'music(null) para a música');
  // toggles das configurações
  await page.evaluate(() => { HB.save.set('settings.sfx', false); HB.audio.play('explode'); HB.save.set('settings.sfx', true); HB.save.set('settings.music', false); HB.audio.music('day'); });
  await page.waitForTimeout(300);
  await page.evaluate(() => { HB.save.set('settings.music', true); HB.audio.music(null); });
  console.log('  músicas: ' + tracks.join(', '));

  // render offline: cada efeito tem som e não clipa
  const offline = await page.evaluate(async (all) => {
    const out = {};
    for (const n of all) { const r = await HB.audio.renderOffline(n, n === 'thunder' || n === 'lose' || n === 'win' || n === 'bossRoar' || n === 'boom' ? 3 : 1.6); out[n] = r; }
    for (const t of HB.audio.TRACKS) out['music:' + t] = await HB.audio.renderOffline('music:' + t, 5);
    return out;
  }, names);
  const silent = [], clip = [];
  let peakMax = 0;
  for (const k in offline) {
    const r = offline[k];
    if (!r || r.peak < 0.01) silent.push(k);
    if (r && r.peak > 1.0) clip.push(k + '=' + r.peak.toFixed(2));
    if (r && r.peak > peakMax) peakMax = r.peak;
  }
  check(silent.length === 0, 'nenhum efeito/música silencioso offline (' + silent.join(',') + ')');
  check(clip.length === 0, 'nenhum efeito clipa (pico máx ' + peakMax.toFixed(2) + ') ' + clip.join(','));
  const loud = Object.keys(offline).map(k => k + ':' + offline[k].peak.toFixed(2)).join(' ');
  fs.writeFileSync(path.join(OUT, 'audio-peaks.txt'), loud + '\n');

  /* ---------------- fx ---------------- */
  console.log('FX');
  await page.evaluate(() => {
    HB.debug.startLevel('1-1', ['milho'], { seed: 3 });
    HB.debug.setTimeScale(0.25);
  });
  await page.waitForTimeout(300);
  const fxNames = await page.evaluate(() => Object.keys(HB.fx).filter(k => typeof HB.fx[k] === 'function'));
  console.log('  funções: ' + fxNames.join(' '));
  const fire = async (tag) => {
    const r = await page.evaluate(() => {
      const fx = HB.fx, g = HB.grid; let thrown = [];
      const T = (n, f) => { try { f(); } catch (e) { thrown.push(n + ': ' + e.message); } };
      T('explosion', () => fx.explosion(g.colX(6), g.rowY(1), 168));
      T('flameRow', () => fx.flameRow(g.groundY(3) - 10, HB.CFG.LAWN_X, g.LAWN_RIGHT));
      T('bolt', () => { fx.bolt(g.colX(1), g.rowY(0) - 10, g.colX(4), g.rowY(0) - 20); fx.bolt(g.colX(4), g.rowY(0) - 20, g.colX(6), g.rowY(0)); });
      T('freeze', () => fx.freeze(g.colX(2), g.rowY(2), { radius: 50 }));
      T('burst', () => fx.burst(g.colX(1), g.rowY(4), { count: 12, shape: 'leaf', colors: ['#4caf3a', '#8bd96a'] }));
      T('text', () => { fx.text(g.colX(3), g.rowY(2) - 40, '+25', { color: '#bff8ff', size: 34 }); fx.text(g.colX(7), g.rowY(4) - 40, 'CRÍTICO!', { color: '#ffd23a' }); });
      T('ring', () => fx.ring(g.colX(8), g.rowY(2), { radius: 80, color: '#aee8ff' }));
      T('smoke', () => fx.smoke(g.colX(8), g.rowY(4), { count: 6, radius: 30 }));
      T('splat', () => fx.splat(g.colX(5), g.rowY(2), '#9bd36a', { count: 10 }));
      T('hit', () => { fx.hit(g.colX(6), g.rowY(2) - 40, { metal: true }); fx.hit(g.colX(6), g.rowY(4) - 40, {}); });
      T('sparkle', () => fx.sparkle(g.colX(3), g.rowY(4) - 50));
      T('leaves', () => fx.leaves(g.colX(0), g.rowY(2)));
      T('dirt', () => fx.dirt(g.colX(0), g.groundY(4)));
      T('confetti', () => fx.confetti(640, 600));
      T('confettiRain', () => fx.confettiRain({ count: 40 }));
      T('fire', () => fx.fire(g.colX(7), g.groundY(0), { dur: 1.5 }));
      T('glow', () => fx.glow(g.colX(4), g.rowY(3), { color: '#ffe9a0', radius: 50 }));
      T('shockwave', () => fx.shockwave(g.colX(2), g.rowY(0), 80));
      T('poof', () => fx.poof(g.colX(5), g.rowY(4) - 40));
      T('heal', () => fx.heal(g.colX(1), g.rowY(1) - 40));
      T('ash', () => fx.ash(g.colX(8), g.rowY(0) - 40));
      T('zombieParts', () => fx.zombieParts(g.colX(7), g.rowY(3) - 50, { ground: g.groundY(3) }));
      T('drops', () => fx.drops(g.colX(4), g.groundY(4)));
      T('trail', () => { for (let i = 0; i < 10; i++) fx.trail(g.colX(2) + i * 12, g.rowY(1) - 30, '#ffe873', 6); });
      T('decal', () => fx.decal(g.colX(3), g.groundY(1), { rx: 50, kind: 'frost' }));
      T('debris', () => {
        ['arm', 'head', 'bone', 'cloth', 'shard', 'plank', 'cone', 'bucket', 'hat', 'helmet', 'rock', null].forEach((s, i) =>
          fx.debris(g.colX(i % 9), g.rowY(2) - 60, { shape: s, color: ['#9bb87a', '#ff8a2a', '#aab0b8', '#6b5a8a'][i % 4], w: 24, h: 16, vx: 20, vy: -200, ground: g.groundY(2) }));
        fx.debris(g.colX(4), g.rowY(1), { draw: (c, d) => { c.fillStyle = '#f0f'; c.fillRect(-5, -5, 10, 10); } });
      });
      T('shake', () => fx.shake(10, 0.4));
      T('flash', () => fx.flash('#fff', 0.2, 0.2));
      return { thrown, count: fx.count() };
    });
    check(r.thrown.length === 0, tag + ': todas as funções de fx rodam sem erro ' + r.thrown.join('; '));
    return r;
  };
  let r = await fire('1');
  console.log('  partículas ativas: ' + r.count);
  for (const ms of [60, 250, 600]) {
    await page.waitForTimeout(ms);
    await page.screenshot({ path: path.join(OUT, 'fx-' + ms + '.png') });
  }
  // movimento reduzido
  const rm = await page.evaluate(() => { HB.save.set('settings.reducedMotion', true); const a = HB.fx.reducedMotion(); HB.save.set('settings.reducedMotion', undefined); return a; });
  check(rm === true, 'settings.reducedMotion suaviza tremor/flash');

  // batalha real com efeitos do core
  await page.evaluate(() => {
    HB.debug.setTimeScale(1);
    HB.debug.addDew(2000);
    for (let r = 0; r < 5; r++) { HB.debug.place('milho', r, 0); HB.debug.place('milho', r, 1); }
    for (let r = 0; r < 5; r++) { HB.debug.spawn('comum', r, 700 + r * 30); HB.debug.spawn('comum', r, 900); }
  });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(OUT, 'fx-battle.png') });
  await page.evaluate(() => { const g = HB.debug.game(); g.explode(HB.grid.colX(6), HB.grid.groundY(2), 170, 1800); });
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(OUT, 'fx-battle-explode.png') });

  /* ---------------- desempenho ---------------- */
  console.log('Desempenho');
  const perf = await page.evaluate(() => {
    const fx = HB.fx, cv = document.createElement('canvas');
    cv.width = 1920; cv.height = 1080;
    const c = cv.getContext('2d');
    c.setTransform(1.5, 0, 0, 1.5, 0, 0);
    fx.reset();
    let tu = 0, td = 0, maxP = 0, peakFrame = 0;
    const rnd = (a, b) => a + Math.random() * (b - a);
    for (let f = 0; f < 300; f++) {
      if (f % 6 === 0) fx.explosion(rnd(300, 1100), rnd(200, 600), 140);
      if (f % 20 === 0) fx.flameRow(rnd(250, 650), 180, 1188);
      if (f % 8 === 0) fx.bolt(200, 300, rnd(600, 1100), rnd(150, 600));
      for (let k = 0; k < 4; k++) fx.splat(rnd(200, 1200), rnd(150, 650), '#9bd36a');
      fx.sparkle(rnd(200, 1200), rnd(150, 650)); fx.leaves(rnd(200, 1200), rnd(150, 650), { count: 4 });
      fx.text(rnd(200, 1200), rnd(150, 650), '+25');
      if (f % 10 === 0) fx.zombieParts(rnd(400, 1100), 400);
      const t0 = performance.now();
      fx.update(1 / 60);
      const t1 = performance.now();
      c.clearRect(0, 0, 1280, 720);
      fx.drawBack(c); fx.draw(c); fx.drawScreen(c);
      const t2 = performance.now();
      tu += t1 - t0; td += t2 - t1;
      if (t2 - t1 > peakFrame) peakFrame = t2 - t1;
      if (fx.count() > maxP) maxP = fx.count();
    }
    // força um readback para contar o trabalho da GPU/rasterização
    c.getImageData(0, 0, 1, 1);
    const res = { updMs: tu / 300, drawMs: td / 300, peakDrawMs: peakFrame, maxParticles: maxP, cap: HB.CFG.PARTICLE_CAP, dropped: fx.stats.dropped };
    fx.reset();
    return res;
  });
  console.log('  update ' + perf.updMs.toFixed(3) + ' ms/quadro, draw ' + perf.drawMs.toFixed(3) + ' ms/quadro (pico ' + perf.peakDrawMs.toFixed(2) +
    ' ms), partículas máx ' + perf.maxParticles + '/' + perf.cap + ', descartadas ' + perf.dropped);
  check(perf.maxParticles <= perf.cap, 'pool respeita o teto');
  check(perf.updMs + perf.drawMs < 8, 'fx cabe folgado num quadro (desktop headless)');
  fs.writeFileSync(path.join(OUT, 'fx-perf.json'), JSON.stringify(perf, null, 2));

  // headless step: nada de áudio inundando
  const stepRes = await page.evaluate(() => {
    HB.debug.startLevel('1-3', ['milho', 'orvalheira'], { seed: 1, autoCollect: true });
    for (let r = 0; r < 5; r++) { HB.debug.place('milho', r, 1); HB.debug.place('milho', r, 2); }
    const s0 = HB.audio.stats.played, t0 = performance.now();
    const st = HB.debug.step(120);
    return { played: HB.audio.stats.played - s0, ms: performance.now() - t0, result: st.result };
  });
  console.log('  HB.debug.step(120): ' + stepRes.ms.toFixed(0) + ' ms, sons tocados ' + stepRes.played);
  check(stepRes.played < 40, 'step headless não inunda o áudio');

  // celular (toque): haptics + destravar por toque, sem avisos
  {
    const { devices } = require('playwright');
    const mctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
    const mp = await mctx.newPage();
    mp.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push('[mobile] ' + m.type() + ': ' + m.text()); });
    mp.on('pageerror', e => errors.push('[mobile] pageerror: ' + e.message));
    await mp.goto(URL);
    await mp.waitForFunction(() => window.HB && HB.engine && HB.engine.sceneName === 'title');
    await mp.evaluate(() => { window.__vib = 0; const v = navigator.vibrate ? navigator.vibrate.bind(navigator) : null; navigator.vibrate = p => { window.__vib++; return v ? v(p) : true; }; });
    const rc = await mp.evaluate(() => { const r = document.getElementById('game').getBoundingClientRect(); return { x: r.left + r.width * 0.03, y: r.top + r.height * 0.5 }; });
    await mp.touchscreen.tap(rc.x, rc.y);
    await mp.waitForTimeout(200);
    const m = await mp.evaluate(async () => {
      HB.audio.play('plant'); await new Promise(r => setTimeout(r, 200)); HB.audio.play('explode');
      await new Promise(r => setTimeout(r, 200)); HB.save.set('settings.vibrate', false); HB.audio.play('lose'); HB.save.set('settings.vibrate', true);
      return { ready: HB.audio.ready, vib: window.__vib };
    });
    check(m.ready, 'toque destrava o áudio no celular');
    check(m.vib === 2, 'vibração em plantar/explosão e respeita settings.vibrate=false (chamadas=' + m.vib + ')');
    await mctx.close();
  }

  check(errors.length === 0, 'sem erros/avisos de console' + (errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''));
  await browser.close();
  console.log(failures ? '\n' + failures + ' FALHA(S)' : '\nTUDO OK');
  console.log('Screenshots em ' + OUT);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
