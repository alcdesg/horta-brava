/* Horta Brava — main.js [core]
 * Boot e ganchos de depuração/teste (HB.debug). Último script carregado.
 * URL: ?level=1-3 entra direto na fase; ?fps=1 mostra FPS.
 */
(function () {
  'use strict';
  var HB = window.HB, CFG = HB.CFG;

  function game() { return HB.engine.sceneName === 'battle' ? HB.game : null; }

  HB.debug = {
    /** inicia a fase imediatamente (sem fade, sem intro). opts { seed, autoCollect, intro:true } */
    startLevel: function (id, plantIds, opts) {
      opts = opts || {};
      HB.engine.go('battle', { levelId: id, plants: plantIds || undefined, skipIntro: !opts.intro, seed: opts.seed, autoCollect: opts.autoCollect }, { fade: false });
      return HB.debug.state();
    },
    /** multiplicador global de tempo (1..50). Renderização continua 1x por frame. */
    setTimeScale: function (n) { HB.engine.timeScale = Math.max(0.1, Math.min(50, +n || 1)); return HB.engine.timeScale; },
    setSpeed: function (n) { var g = game(); if (g) g.speed = n === 2 ? 2 : 1; },
    addDew: function (n) { var g = game(); if (g) g.addDew(n === undefined ? 1000 : n); return g ? g.dew : 0; },
    /** planta grátis ignorando custo e recarga (respeita tiles ocupados/lápides). Retorna true/false. */
    place: function (plantId, row, col, force) { var g = game(); return !!(g && g.placePlant(plantId, row, col, { force: !!force })); },
    spawn: function (zombieId, row, x) { var g = game(); var z = g && g.spawnZombie(zombieId, row, x !== undefined ? { x: x } : undefined); return z ? z.uid : null; },
    /** avança a simulação sincronamente sem renderizar (ignora pausa). Retorna state(). */
    step: function (seconds) {
      var g = game();
      if (!g) return HB.debug.state();
      var n = Math.round((seconds || 0) / CFG.STEP);
      for (var i = 0; i < n; i++) g.simStep(CFG.STEP);
      return HB.debug.state();
    },
    /** simula até result != "playing" (ou maxSeconds). O prêmio fica pendente: use collectReward(). */
    runToEnd: function (maxSeconds) {
      var g = game(); if (!g) return HB.debug.state();
      var n = Math.round((maxSeconds || 600) / CFG.STEP);
      for (var i = 0; i < n && g.result === 'playing'; i++) g.simStep(CFG.STEP);
      return HB.debug.state();
    },
    setAutoCollect: function (v) { var g = game(); if (g) g.autoCollect = !!v; },
    collectReward: function () { var g = game(); if (g && g.reward) g.collectReward(); },
    killAll: function () { var g = game(); if (g) g.zombies.slice().forEach(function (z) { g.killZombie(z, { kind: 'normal' }); }); },
    skipWave: function () { var g = game(); if (g) g.director.skip(); },
    pause: function (v) { var g = game(); if (g) g.paused = v !== false; },
    unlockAll: function () {
      var p = HB.save.progress();
      Object.keys(HB.PLANTS).forEach(function (id) { if (p.unlockedPlants.indexOf(id) < 0) p.unlockedPlants.push(id); });
      p.allUnlocked = true;
      HB.save.write();
    },
    resetSave: function () { HB.save.reset(); },
    game: function () { return HB.game; },
    /** resumo JSON do estado atual */
    state: function () {
      var g = game(), s = { scene: HB.engine.sceneName, fps: Math.round(HB.engine.fps), particles: HB.fx.count() };
      if (g) {
        s.levelId = g.levelId; s.phase = g.phase; s.result = g.result; s.time = +g.time.toFixed(2);
        s.dew = g.dew; s.wave = g.director.index; s.waves = isFinite(g.director.total) ? g.director.total : null;
        s.pendingSpawns = g.director.pending();
        s.plants = g.plants.length; s.zombies = g.aliveZombies(); s.projectiles = g.projs.length; s.dews = g.dews.length;
        s.mowersLeft = g.mowersLeft(); s.paused = g.paused; s.speed = g.speed;
        s.rewardPending = !!(g.reward && g.reward.state !== 'collect');
        s.stars = g.stars || 0;
        s.stats = JSON.parse(JSON.stringify(g.stats));
        s.plantList = g.plants.map(function (p) { return p.id + '@' + p.row + ',' + p.col + ':' + Math.round(p.hp); });
        s.zombieList = g.zombies.filter(function (z) { return !z.dying; }).map(function (z) { return z.id + '@' + z.row + ':' + Math.round(z.x) + ':' + Math.round(z.hp + z.armor + z.shield); });
      }
      return s;
    },
    /** simula um toque em coordenadas lógicas (down+up) */
    tap: function (x, y) {
      var p = { id: 99, x: x, y: y, startX: x, startY: y, dx: 0, dy: 0, moved: false, down: true, duration: 0.05, pointerType: 'touch', cancelled: false };
      HB.engine.dispatch('pointerdown', p);
      var q = {}; for (var k in p) q[k] = p[k]; q.down = false;
      HB.engine.dispatch('pointerup', q);
    }
  };

  window.addEventListener('error', function (e) { console.error('[HB] erro não tratado:', e.message, e.filename + ':' + e.lineno); });

  function boot() {
    var q = {};
    try { location.search.replace(/^\?/, '').split('&').forEach(function (kv) { if (kv) { var a = kv.split('='); q[decodeURIComponent(a[0])] = decodeURIComponent(a[1] || '1'); } }); } catch (e) { }
    if (q.fps) HB.save.settings().showFps = true;
    HB.bootQuery = q;
    // só nuvem: sem conta não se chega ao título/mapa/batalha (ver js/core/cloud.js e js/ui/account.js)
    if (HB.cloud && HB.cloud.enabled) HB.engine.start(HB.cloud.hasSessionStored() ? 'boot' : 'login');
    else if (q.level && HB.LEVELS[q.level]) HB.engine.start('battle', { levelId: q.level });
    else HB.engine.start('title');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
