/* Horta Brava — waves.js [core]
 * HB.WaveDirector: decide quando e quais zumbis entram. Dois modos:
 *
 * 1) Lista explícita (campanha):
 *   waves: {
 *     firstDelay: 18,      // s até a 1ª onda (padrão 18)
 *     interval: 25,        // s entre ondas (padrão 25), encolhe a cada onda (×decay) até minInterval
 *     minInterval: 12, decay: 0.95,
 *     earlyFraction: 0.3,  // se a vida total em campo cair abaixo de 30% da onda anterior, a próxima vem logo (2.5 s)
 *     minGap: 6,           // ...mas nunca antes de 6 s após a anterior
 *     spread: 2, bigSpread: 5,  // espalhamento (s) do nascimento dentro de uma onda normal/grande
 *     flagZombie: 'estandarte', // adicionado na frente de cada grande horda se existir em HB.ZOMBIES (null desliga)
 *     list: [
 *       ['comum'],                                   // onda simples: array de ids
 *       ['comum', 'comum', 'capacete'],
 *       { zombies: ['comum', {id:'capacete', row:2}, {id:'comum', count:3}], big: true },   // grande horda
 *       { zombies: [...], delay: 30, graves: 3, graveIds: ['comum'], message: 'Texto opcional' }
 *     ]
 *   }
 *   Entrada de zumbi: 'id' | { id, row (0..4, linha física), delay (s dentro da onda), count, grave:true (sai de lápide) }
 *   Onda: { zombies, big, delay (s de espera ANTES desta onda, substitui o intervalo), graves (n zumbis extras saindo de lápides),
 *           graveIds, message (banner extra) }
 *   A última onda mostra "ONDA FINAL!".
 *
 * 2) Gerador (sobrevivência / fases procedurais):
 *   waves: { mode: 'gen', count: 20 (omitido = sem fim), budget: 2, growth: 0.9, bigEvery: 5, bigMult: 2.5, maxPerWave: 40,
 *            pool: { comum: 10, capacete: { weight: 6, from: 2 }, panela: { weight: 3, from: 6, to: 99 } }, ...timing igual }
 *   orçamento da onda i (0-based) = budget + growth*i (×bigMult se grande); custo de cada zumbi = HB.ZOMBIES[id].weight.
 */
(function () {
  'use strict';
  var HB = window.HB, U = HB.util;
  function d(v, def) { return v === undefined || v === null ? def : v; }

  function normEntry(e, out) {
    if (typeof e === 'string') { out.push({ id: e }); return; }
    var n = e.count || 1;
    for (var i = 0; i < n; i++) out.push({ id: e.id, row: e.row, delay: n > 1 && e.delay === undefined ? undefined : e.delay, grave: e.grave });
  }
  function normWave(w) {
    if (Array.isArray(w)) w = { zombies: w };
    var z = [];
    (w.zombies || []).forEach(function (e) { normEntry(e, z); });
    return { zombies: z, big: !!w.big, delay: w.delay, graves: w.graves || 0, graveIds: w.graveIds || ['comum'], message: w.message };
  }
  function zHp(id) {
    var def = HB.ZOMBIES && HB.ZOMBIES[id];
    return def ? (def.hp || 200) + (def.armor || 0) + (def.shield || 0) : 200;
  }

  function WaveDirector(game, cfg) {
    cfg = cfg || {};
    this.game = game; this.cfg = cfg;
    this.mode = (cfg.mode === 'gen' || cfg.mode === 'endless') ? 'gen' : 'list';
    this.firstDelay = d(cfg.firstDelay, 18);
    this.interval = d(cfg.interval, 25);
    this.minInterval = d(cfg.minInterval, 12);
    this.decay = d(cfg.decay, 0.95);
    this.earlyFraction = d(cfg.earlyFraction, 0.3);
    this.minGap = d(cfg.minGap, 6);
    this.minSpawnGap = d(cfg.minSpawnGap, 8);   // piso (s) entre o último nascimento de uma onda e a próxima onda adiantada
    this.warnTime = d(cfg.warnTime, 4.5);
    this.spread = d(cfg.spread, 2);
    this.bigSpread = d(cfg.bigSpread, 5);
    this.flagZombie = cfg.flagZombie === undefined ? 'estandarte' : cfg.flagZombie;
    this.waves = [];
    if (this.mode === 'list') {
      var list = cfg.list || [];
      for (var i = 0; i < list.length; i++) this.waves.push(normWave(list[i]));
      this.total = this.waves.length;
    } else {
      this.total = cfg.count || Infinity;
      this.pool = {};
      var pool = cfg.pool || { comum: 1 };
      for (var k in pool) this.pool[k] = typeof pool[k] === 'number' ? { weight: pool[k], from: 0, to: Infinity } : { weight: d(pool[k].weight, 1), from: d(pool[k].from, 0), to: d(pool[k].to, Infinity) };
    }
    this.index = 0;              // próxima onda a nascer (= ondas já iniciadas)
    this.state = this.total > 0 ? 'wait' : 'done';
    this.timer = this.timerMax = this.firstDelay;
    this.curInterval = this.interval;
    this.queue = [];             // nascimentos pendentes {id,row,t,grave}
    this.waveHp = 1; this.sinceWave = 0; this.sinceSpawn = 0; this.warnT = 0; this.finalBannerT = -1;
  }

  WaveDirector.prototype.isBig = function (i) {
    if (this.mode === 'list') return !!(this.waves[i] && this.waves[i].big);
    var be = this.cfg.bigEvery === undefined ? 5 : this.cfg.bigEvery;
    return be > 0 && (i + 1) % be === 0;
  };
  WaveDirector.prototype.getWave = function (i) {
    if (this.waves[i]) return this.waves[i];
    // gerador
    var cfg = this.cfg, rng = this.game.rng, big = this.isBig(i);
    var budget = d(cfg.budget, 2) + d(cfg.growth, 0.9) * i;
    if (big) budget *= d(cfg.bigMult, 2.5);
    var z = [], max = d(cfg.maxPerWave, 40), guard = 0;
    while (budget > 0.01 && z.length < max && guard++ < 200) {
      var cands = [];
      for (var id in this.pool) {
        var p = this.pool[id], def = HB.ZOMBIES[id];
        if (!def || i < p.from || i > p.to) continue;
        var cost = def.weight || 1;
        if (cost <= budget + 0.5) cands.push([id, p.weight]);
      }
      if (!cands.length) break;
      var pick = rng.weighted(cands);
      z.push({ id: pick });
      budget -= HB.ZOMBIES[pick].weight || 1;
    }
    if (!z.length) z.push({ id: 'comum' });
    var w = { zombies: z, big: big, graves: big && this.game.graves.length ? Math.min(3, 1 + (i / 10 | 0)) : 0, graveIds: ['comum'] };
    this.waves[i] = w;
    return w;
  };

  /** fração 0..1 para a barra de progresso (null se sem fim) */
  WaveDirector.prototype.progress = function () {
    if (!isFinite(this.total)) return null;
    if (this.index >= this.total) return 1;
    var frac = this.state === 'wait' ? U.clamp(1 - this.timer / Math.max(0.01, this.timerMax), 0, 1) * 0.9 : 0.95;
    return U.clamp((this.index + frac) / this.total, 0, 1);
  };
  /** posições (0..1) das bandeiras de grande horda */
  WaveDirector.prototype.flags = function () {
    var out = [];
    if (!isFinite(this.total)) return out;
    for (var i = 0; i < this.total; i++) if (this.isBig(i)) out.push((i + 1) / this.total);
    return out;
  };
  WaveDirector.prototype.done = function () { return this.index >= this.total && this.queue.length === 0; };
  WaveDirector.prototype.pending = function () { return this.queue.length; };
  /** pula a espera atual (debug/botão "chamar onda") */
  WaveDirector.prototype.skip = function () { if (this.state === 'wait') this.timer = 0; else if (this.state === 'warn') this.warnT = 0; };

  WaveDirector.prototype.update = function (dt) {
    var g = this.game, i;
    // nascimentos pendentes
    for (i = this.queue.length - 1; i >= 0; i--) {
      var q = this.queue[i];
      q.t -= dt;
      if (q.t <= 0) { this.queue.splice(i, 1); g.spawnZombie(q.id, q.row, { grave: q.grave }); this.sinceSpawn = 0; }
    }
    this.sinceSpawn += dt;
    if (this.state === 'done') return;
    if (this.index >= this.total) { if (!this.queue.length) this.state = 'done'; return; }
    this.sinceWave += dt;

    if (this.state === 'wait') {
      this.timer -= dt;
      // campo quase limpo: a próxima onda adianta, mas nunca antes de minSpawnGap s depois do último
      // nascimento (evita duas grandes hordas empilhadas para quem limpa rápido)
      var early = Math.max(2.5, this.minSpawnGap - this.sinceSpawn);
      if (this.index > 0 && this.sinceWave >= this.minGap && this.queue.length === 0 && this.timer > early &&
          g.fieldHp() <= this.waveHp * this.earlyFraction) {
        this.timer = early; this.timerMax = Math.max(this.timerMax, early);
      }
      if (this.timer <= 0) {
        var w = this.getWave(this.index);
        if (w.big) {
          this.state = 'warn'; this.warnT = this.warnTime;
          g.banner('Uma grande horda se aproxima!', { color: '#ff6a4a', time: 3.2 });
          g.sfx('wave');
          this.finalBannerT = (this.index === this.total - 1 && this.total > 1) ? 2.6 : -1;
        } else this.spawnWave(w);
      }
    } else if (this.state === 'warn') {
      this.warnT -= dt;
      if (this.finalBannerT > 0) {
        this.finalBannerT -= dt;
        if (this.finalBannerT <= 0) { g.banner('ONDA FINAL!', { color: '#ff3a2a', time: 2.6, size: 92 }); g.sfx('finalWave'); }
      }
      if (this.warnT <= 0) this.spawnWave(this.getWave(this.index));
    }
  };

  WaveDirector.prototype.spawnWave = function (w) {
    var g = this.game, rng = g.rng, hp = 0, list = w.zombies.slice();
    if (w.big && this.flagZombie && HB.ZOMBIES[this.flagZombie] && !list.some(function (e) { return e.id === this.flagZombie; }, this))
      list.unshift({ id: this.flagZombie, delay: 0 });
    var spread = w.big ? this.bigSpread : this.spread;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!HB.ZOMBIES[e.id]) { console.warn('[HB] zumbi desconhecido na onda: ' + e.id); continue; }
      this.queue.push({ id: e.id, row: e.row, grave: e.grave, t: e.delay !== undefined ? e.delay : (i === 0 ? 0 : rng.range(0, spread)) });
      hp += zHp(e.id);
    }
    for (i = 0; i < (w.graves || 0); i++) {
      var gid = rng.pick(w.graveIds || ['comum']);
      this.queue.push({ id: gid, grave: true, t: rng.range(0.3, 3) });
      hp += zHp(gid);
    }
    this.waveHp = Math.max(1, hp);
    this.sinceWave = 0;
    var idx = this.index;
    this.index++;
    var isFinal = this.index === this.total && this.total > 1;
    if (isFinal && !w.big) { g.banner('ONDA FINAL!', { color: '#ff3a2a', time: 2.6, size: 92 }); g.sfx('finalWave'); }
    if (w.message) g.banner(w.message, { time: 3 });
    g.emit('wave', { index: idx, big: w.big, final: isFinal });
    // próxima espera
    var next = this.index < this.total ? (this.mode === 'list' ? this.waves[this.index] : null) : null;
    this.timer = this.timerMax = (next && next.delay !== undefined) ? next.delay : this.curInterval;
    this.curInterval = Math.max(this.minInterval, this.curInterval * this.decay);
    this.state = this.index >= this.total ? (this.queue.length ? 'wait' : 'done') : 'wait';
    if (this.index >= this.total) this.state = 'done';
  };

  HB.WaveDirector = WaveDirector;
})();
