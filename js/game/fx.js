/* Horta Brava — fx.js [fx]
 * HB.fx: partículas (pool fixo, sem alocação por quadro), textos flutuantes, anéis de choque, destroços,
 * decalques no chão, raios, labaredas, tremor e flash de tela. Tudo cosmético: nunca afeta a simulação.
 *
 * Contrato (ARCHITECTURE §12) — mantido:
 *   reset()  update(dt)  drawBack(ctx) (decalques/partículas de fundo, sob entidades)  draw(ctx) (frente)
 *   drawScreen(ctx) (flash de tela, por último)   shakeX/shakeY (offset atual)   count() (partículas ativas)
 *   burst(x,y,opts)  text(x,y,str,opts)  shake(intensity,dur)  flash(color,alpha,dur)
 *   ring(x,y,opts)  explosion(x,y,radius)  debris(x,y,opts)  splat(x,y,color,opts)  smoke(x,y,opts)
 *   bolt(x1,y1,x2,y2,opts)  flameRow(y,x0,x1)
 *
 * burst opts: { count=10, color | colors:[...], speed=[60,200], life=[0.4,0.8], size=[3,7], gravity=400,
 *   shape:'circle'|'square'|'leaf'|'spark'|'star'|'smoke'|'flame'|'glow'|'ember'|'confetti'|'shard'|'dirt'|'drop'|'puff',
 *   angle (rad, centro do leque; padrão -PI/2), spread (rad; padrão 2PI), drag=0.9, layer:'front'|'back',
 *   outline (bool), grow (tamanho final relativo, ex. 2 = dobra), ground (y onde quica), sway (balanço lateral px/s),
 *   alpha (0..1) }
 *
 * Extras (checar existência antes de usar em plantas/zumbis):
 *   hit(x,y,{color, metal, count})        faíscas/respingo de impacto
 *   sparkle(x,y,{color, count})           brilhinhos (orvalho)
 *   leaves(x,y,{count, colors})           folhas voando     dirt(x,y,{count})  terra/poeira
 *   confetti(x,y,{count, spread})         confete            confettiRain({count})  chuva de confete na tela
 *   freeze(x,y,{radius})                  estilhaços de gelo + névoa fria
 *   fire(x,y,{radius, dur})               fogo num ponto (emissor)      glow(x,y,{color, radius, life})
 *   shockwave(x,y,radius,color)           anel duplo                    poof(x,y,{color})  "puf" de sumiço
 *   heal(x,y,{color})                     cruzes/brilhos verdes subindo ash(x,y) cinzas
 *   zombieParts(x,y,{skin, cloth, ground}) braço/pedaços quicando       drops(x,y,{color,count}) gotas
 *   trail(x,y,color,size)                 rastro barato de projétil     decal(x,y,{rx, ry, kind:'scorch'|'splat'|'frost', color, life})
 *   reducedMotion()                       true se tremor/flash estão suavizados
 *   stats -> {spawned, dropped}
 * debris opts: { vx, vy, spin, life=1.5, ground, color, w, h, draw(ctx, d), shape:'arm'|'hand'|'head'|'bone'|'cloth'|
 *   'shard'|'plank'|'cone'|'bucket'|'hat'|'helmet'|'rock', data }
 */
(function () {
  'use strict';
  var HB = window.HB, CFG = HB.CFG, art = HB.art;
  var CAP = CFG.PARTICLE_CAP || 450;
  var OUTLINE = CFG.OUTLINE || '#2a2a1a';
  var PI = Math.PI, TAU = PI * 2;
  var rnd = function (a, b) { return a + (b - a) * Math.random(); };
  function rr(v, a, b) { return Array.isArray(v) ? rnd(v[0], v[1]) : (v === undefined ? rnd(a, b) : v); }
  function pickc(o, def) { return o.colors ? o.colors[(Math.random() * o.colors.length) | 0] : (o.color || def); }

  /* ---------- formas ---------- */
  var SH = { circle: 0, square: 1, leaf: 2, spark: 3, star: 4, smoke: 5, flame: 6, confetti: 7, shard: 8, glow: 9,
    dirt: 10, drop: 11, ember: 12, puff: 13 };
  var ADD = [false, false, false, true, false, false, true, false, false, true, false, false, true, false];

  /* =====================================================================
   * Sprites pré-renderizados (cache por cor; limitado)
   * ===================================================================== */
  var SPR = {}, sprCount = 0, SPR_MAX = 160, SS = 64;
  var colorCv = null, colorCx = null, colorCache = {};
  function canvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function rgbaOf(color) {
    var c = colorCache[color];
    if (c) return c;
    try {
      if (!colorCv) { colorCv = canvas(1, 1); colorCx = colorCv.getContext('2d', { willReadFrequently: true }); }
      colorCx.clearRect(0, 0, 1, 1); colorCx.fillStyle = '#000'; colorCx.fillStyle = color; colorCx.fillRect(0, 0, 1, 1);
      var d = colorCx.getImageData(0, 0, 1, 1).data;
      c = [d[0], d[1], d[2], d[3] / 255];
    } catch (e) { c = [255, 255, 255, 1]; }
    colorCache[color] = c;
    return c;
  }
  function shadeA(color, amt) {
    var c = rgbaOf(color), t = amt < 0 ? 0 : 255, a = Math.abs(amt);
    return 'rgba(' + Math.round(c[0] + (t - c[0]) * a) + ',' + Math.round(c[1] + (t - c[1]) * a) + ',' + Math.round(c[2] + (t - c[2]) * a) + ',' + c[3] + ')';
  }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function sprite(kind, color, outline) {
    var key = kind + (outline ? '+' : '-') + color;
    var s = SPR[key];
    if (s !== undefined) return s;
    if (sprCount >= SPR_MAX || typeof document === 'undefined') return null;
    try { s = makeSprite(kind, color, outline); } catch (e) { s = null; }
    SPR[key] = s; sprCount++;
    return s;
  }
  function makeSprite(kind, color, outline) {
    var cv, g, c = rgbaOf(color), x, grd;
    switch (kind) {
      case SH.circle: case SH.dirt: case SH.drop: case SH.puff:
        cv = canvas(SS, SS); g = cv.getContext('2d');
        g.beginPath(); g.arc(32, 32, 22, 0, TAU);
        grd = g.createRadialGradient(26, 25, 2, 32, 32, 24);
        grd.addColorStop(0, shadeA(color, 0.3)); grd.addColorStop(1, shadeA(color, -0.12));
        g.fillStyle = grd; g.fill();
        if (outline) { g.lineWidth = 6; g.strokeStyle = OUTLINE; g.stroke(); }
        g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.ellipse(24, 23, 6, 4, -0.6, 0, TAU); g.fill();
        return cv;
      case SH.glow: case SH.ember:
        cv = canvas(SS, SS); g = cv.getContext('2d');
        grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        grd.addColorStop(0, rgba(c, 1)); grd.addColorStop(0.25, rgba(c, 0.7)); grd.addColorStop(1, rgba(c, 0));
        g.fillStyle = grd; g.fillRect(0, 0, SS, SS);
        return cv;
      case SH.flame:
        cv = canvas(SS, SS); g = cv.getContext('2d');
        grd = g.createRadialGradient(32, 34, 0, 32, 32, 32);
        grd.addColorStop(0, 'rgba(255,250,215,1)'); grd.addColorStop(0.3, rgba(c, 0.95));
        grd.addColorStop(0.7, rgba(c, 0.35)); grd.addColorStop(1, rgba(c, 0));
        g.fillStyle = grd; g.fillRect(0, 0, SS, SS);
        return cv;
      case SH.smoke:
        cv = canvas(SS, SS); g = cv.getContext('2d');
        var a = c[3];
        var blobs = [[32, 34, 20], [22, 30, 13], [42, 28, 14], [32, 22, 13]];
        for (x = 0; x < blobs.length; x++) {
          var b = blobs[x];
          grd = g.createRadialGradient(b[0], b[1], 0, b[0], b[1], b[2] + 8);
          grd.addColorStop(0, rgba(c, a * 0.9)); grd.addColorStop(0.6, rgba(c, a * 0.55)); grd.addColorStop(1, rgba(c, 0));
          g.fillStyle = grd; g.fillRect(0, 0, SS, SS);
        }
        return cv;
      case SH.leaf:
        cv = canvas(SS, 32); g = cv.getContext('2d');
        g.translate(4, 16);
        g.beginPath(); g.moveTo(0, 0);
        g.bezierCurveTo(14, -13, 42, -11, 56, 0); g.bezierCurveTo(42, 11, 14, 13, 0, 0); g.closePath();
        grd = g.createLinearGradient(0, -12, 0, 12);
        grd.addColorStop(0, shadeA(color, 0.25)); grd.addColorStop(1, shadeA(color, -0.2));
        g.fillStyle = grd; g.fill(); g.lineWidth = 4; g.strokeStyle = OUTLINE; g.stroke();
        g.beginPath(); g.moveTo(4, 0); g.lineTo(46, 0); g.lineWidth = 2; g.strokeStyle = shadeA(color, -0.35); g.stroke();
        return cv;
      case SH.star:
        cv = canvas(SS, SS); g = cv.getContext('2d');
        grd = g.createRadialGradient(32, 32, 0, 32, 32, 30);
        grd.addColorStop(0, rgba(c, 0.55)); grd.addColorStop(1, rgba(c, 0));
        g.fillStyle = grd; g.fillRect(0, 0, SS, SS);
        art.sparkle(g, 32, 32, 26, color);
        art.sparkle(g, 32, 32, 11, '#ffffff');
        return cv;
      case SH.shard:
        cv = canvas(SS, SS); g = cv.getContext('2d');
        g.beginPath(); g.moveTo(32, 6); g.lineTo(48, 40); g.lineTo(30, 58); g.lineTo(18, 30); g.closePath();
        grd = g.createLinearGradient(18, 6, 48, 58);
        grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.4, color); grd.addColorStop(1, shadeA(color, -0.25));
        g.fillStyle = grd; g.fill(); g.lineWidth = 4; g.lineJoin = 'round'; g.strokeStyle = outline ? OUTLINE : shadeA(color, -0.45); g.stroke();
        g.beginPath(); g.moveTo(30, 14); g.lineTo(26, 34); g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.8)'; g.stroke();
        return cv;
    }
    return null;
  }
  var FLAME_SPR = null, SCORCH = null, FROST = null;
  function flameSprites() {
    if (!FLAME_SPR) FLAME_SPR = [sprite(SH.flame, '#e0401a'), sprite(SH.flame, '#ff8a1e'), sprite(SH.flame, '#ffd23a')];
    return FLAME_SPR;
  }
  function decalSprite(kind) {
    if (kind === 'frost') {
      if (!FROST) {
        FROST = canvas(128, 64); var f = FROST.getContext('2d');
        f.save(); f.scale(1, 0.5);
        var gf = f.createRadialGradient(64, 64, 2, 64, 64, 62);
        gf.addColorStop(0, 'rgba(235,250,255,0.85)'); gf.addColorStop(0.6, 'rgba(170,225,250,0.45)'); gf.addColorStop(1, 'rgba(170,225,250,0)');
        f.fillStyle = gf; f.beginPath(); f.arc(64, 64, 62, 0, TAU); f.fill(); f.restore();
        for (var j = 0; j < 7; j++) { var a = j / 7 * TAU; art.sparkle(f, 64 + Math.cos(a) * 36, 32 + Math.sin(a) * 15, 6, 'rgba(255,255,255,0.9)'); }
      }
      return FROST;
    }
    if (!SCORCH) {
      SCORCH = canvas(128, 64); var g = SCORCH.getContext('2d');
      g.save(); g.scale(1, 0.5);
      var gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
      gr.addColorStop(0, 'rgba(20,12,6,0.95)'); gr.addColorStop(0.55, 'rgba(40,25,10,0.7)'); gr.addColorStop(1, 'rgba(40,25,10,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(64, 64, 62, 0, TAU); g.fill();
      for (var i = 0; i < 9; i++) {
        var an = i / 9 * TAU + 0.3, d = 34 + (i % 3) * 8;
        g.fillStyle = 'rgba(25,15,8,0.6)'; g.beginPath(); g.arc(64 + Math.cos(an) * d, 64 + Math.sin(an) * d, 8 + (i % 2) * 5, 0, TAU); g.fill();
      }
      g.restore();
    }
    return SCORCH;
  }

  /* =====================================================================
   * Pools
   * ===================================================================== */
  function P() {
    return { x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, s1: 0.4, g: 0, drag: 1, color: '#fff', shape: 0,
      rot: 0, spin: 0, outline: false, back: false, img: null, alpha: 1, ground: 0, sway: 0, ph: 0, add: false, fadeIn: 0 };
  }
  var parts = new Array(CAP), nParts = 0;
  for (var i = 0; i < CAP; i++) parts[i] = P();

  function pool(n, mk) { var a = new Array(n); for (var i = 0; i < n; i++) a[i] = mk(); return { a: a, n: 0 }; }
  var TEXTS = pool(48, function () { return { x: 0, y: 0, s: '', c: '#fff', st: OUTLINE, size: 26, life: 0, max: 1, vy: 0, pop: true }; });
  var RINGS = pool(32, function () { return { x: 0, y: 0, r: 90, c: '#fff', life: 0, max: 1, w: 8, fill: null, sq: 0.6 }; });
  var DEBRIS = pool(40, function () {
    return { x: 0, y: 0, vx: 0, vy: 0, rot: 0, spin: 0, life: 0, max: 1, ground: 0, color: '#888', w: 16, h: 10, draw: null,
      shape: null, data: null, bounces: 0 };
  });
  var DECALS = pool(18, function () { return { x: 0, y: 0, rx: 40, ry: 14, life: 0, max: 1, kind: 'scorch', color: null, rot: 0 }; });
  var BOLT_PTS = 16;
  var BOLTS = pool(16, function () {
    return { x1: 0, y1: 0, x2: 0, y2: 0, n: 8, pts: new Float32Array(BOLT_PTS * 2), br: new Float32Array(8), c: '#fff6a0',
      life: 0, max: 1, w: 5, flick: 0 };
  });
  var EMIT = pool(16, function () { return { x0: 0, x1: 0, y: 0, life: 0, max: 1, acc: 0, rate: 0, r: 0 }; });
  function take(pl) {
    if (pl.n >= pl.a.length) {     // cheio: recicla o mais antigo (índice 0) — sem alocar
      var o = pl.a[0];
      for (var i = 1; i < pl.n; i++) pl.a[i - 1] = pl.a[i];
      pl.a[pl.n - 1] = o;
      return o;
    }
    return pl.a[pl.n++];
  }
  function kill(pl, i) { var o = pl.a[i]; pl.n--; pl.a[i] = pl.a[pl.n]; pl.a[pl.n] = o; }
  // remoção preservando ordem (textos: o mais novo por cima)
  function killOrdered(pl, i) { var o = pl.a[i]; for (var j = i; j < pl.n - 1; j++) pl.a[j] = pl.a[j + 1]; pl.n--; pl.a[pl.n] = o; }

  var stats = { spawned: 0, dropped: 0 };
  function spawn() {
    if (nParts >= CAP) { stats.dropped++; return null; }
    stats.spawned++;
    var p = parts[nParts++];
    p.s1 = 0.4; p.alpha = 1; p.ground = 0; p.sway = 0; p.fadeIn = 0; p.outline = false; p.back = false; p.img = null; p.spin = 0; p.rot = 0;
    return p;
  }
  /** reduz contagens quando o pool está cheio (mantém o jogo leve em cenas caóticas) */
  function q(n) {
    var load = nParts / CAP;
    if (load > 0.85) return Math.max(1, Math.ceil(n * 0.25));
    if (load > 0.6) return Math.max(1, Math.ceil(n * 0.55));
    return n;
  }
  function setShape(p, shape, color, outline) {
    p.shape = shape; p.color = color; p.add = ADD[shape];
    p.outline = !!outline;
    if (shape === SH.dirt || shape === SH.drop || shape === SH.puff) p.outline = outline !== false;
    p.img = (shape === SH.flame || shape === SH.spark || shape === SH.square || shape === SH.confetti) ? null : sprite(shape, color, p.outline);
  }

  /* ---------- movimento reduzido ---------- */
  var mq = null;
  try { mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null; } catch (e) { mq = null; }
  function reduced() {
    try { var s = HB.save && HB.save.get && HB.save.get('settings.reducedMotion'); if (s !== undefined && s !== null) return !!s; } catch (e) { }
    return !!(mq && mq.matches);
  }

  var shakeT = 0, shakeDur = 0, shakeAmp = 0, shk1 = 0, shk2 = 0, shk3 = 0, fxTime = 0;
  var flashC = '#fff', flashA = 0, flashT = 0, flashDur = 0;
  var fontCache = {};
  function font(size) { var k = size | 0; return fontCache[k] || (fontCache[k] = '900 ' + k + 'px ' + CFG.FONT); }

  var FX = HB.fx = {
    shakeX: 0, shakeY: 0,
    stats: stats,
    reset: function () {
      nParts = 0; TEXTS.n = RINGS.n = DEBRIS.n = DECALS.n = BOLTS.n = EMIT.n = 0;
      shakeT = 0; shakeAmp = 0; flashA = 0; flashT = 0; FX.shakeX = FX.shakeY = 0;
    },
    count: function () { return nParts; },
    reducedMotion: reduced,

    burst: function (x, y, o) {
      o = o || {};
      var n = q(o.count === undefined ? 10 : o.count);
      var shape = SH[o.shape] === undefined ? 0 : SH[o.shape];
      var spread = o.spread === undefined ? TAU : o.spread, ang0 = o.angle === undefined ? -PI / 2 : o.angle;
      var g = o.gravity === undefined ? 400 : o.gravity, drag = o.drag === undefined ? 0.9 : o.drag;
      var back = o.layer === 'back';
      for (var i = 0; i < n; i++) {
        var p = spawn(); if (!p) return;
        var ang = ang0 + (Math.random() - 0.5) * spread, sp = rr(o.speed, 60, 200);
        p.x = x + rnd(-2, 2); p.y = y + rnd(-2, 2);
        p.vx = Math.cos(ang) * sp; p.vy = Math.sin(ang) * sp;
        p.life = p.max = rr(o.life, 0.4, 0.8);
        p.size = rr(o.size, 3, 7);
        p.g = g; p.drag = drag;
        setShape(p, shape, pickc(o, '#fff'), o.outline);
        p.rot = rnd(0, TAU); p.spin = rnd(-8, 8);
        p.back = back;
        if (o.grow !== undefined) p.s1 = o.grow;
        else if (shape === SH.smoke || shape === SH.puff) p.s1 = 1.8;
        else if (shape === SH.leaf || shape === SH.confetti || shape === SH.shard || shape === SH.square || shape === SH.dirt) p.s1 = 0.9;
        if (o.ground !== undefined) p.ground = o.ground;
        if (o.sway) { p.sway = o.sway; p.ph = rnd(0, TAU); } else if (shape === SH.leaf || shape === SH.confetti) { p.sway = 40; p.ph = rnd(0, TAU); }
        if (o.alpha !== undefined) p.alpha = o.alpha;
        if (shape === SH.spark || shape === SH.star || shape === SH.glow) p.spin = 0;
      }
    },

    /** texto flutuante. opts {color, size=26, life=0.9, vy=-60, stroke, pop=true} */
    text: function (x, y, str, o) {
      o = o || {};
      var t = take(TEXTS);
      t.x = x; t.y = y; t.s = String(str); t.c = o.color || '#fff8e6'; t.st = o.stroke === undefined ? OUTLINE : o.stroke;
      t.size = o.size || 26; t.life = t.max = o.life || 0.9; t.vy = o.vy === undefined ? -60 : o.vy; t.pop = o.pop !== false;
    },

    shake: function (amp, dur) {
      amp = amp === undefined ? 8 : amp; dur = dur || 0.3;
      if (reduced()) amp *= 0.3;
      var curA = shakeDur > 0 ? shakeAmp * (shakeT / shakeDur) * (shakeT / shakeDur) : 0;
      if (amp >= curA) { shakeAmp = amp; shakeDur = shakeT = dur; shk1 = rnd(0, TAU); shk2 = rnd(0, TAU); shk3 = rnd(0, TAU); }
    },
    flash: function (color, alpha, dur) {
      alpha = alpha === undefined ? 0.5 : alpha;
      if (reduced()) alpha *= 0.4;
      if (flashT > 0 && flashA * (flashT / flashDur) > alpha) return;
      flashC = color || '#fff'; flashA = alpha; flashDur = flashT = dur || 0.25;
    },

    /** anel que expande. opts {radius=90, color='#fff', life=0.4, width=8, fill (cor), squash=0.6} */
    ring: function (x, y, o) {
      o = o || {};
      var r = take(RINGS);
      r.x = x; r.y = y; r.r = o.radius || 90; r.c = o.color || '#fff'; r.life = r.max = o.life || 0.4; r.w = o.width || 8;
      r.fill = o.fill || null; r.sq = o.squash === undefined ? 0.6 : o.squash;
    },
    shockwave: function (x, y, radius, color) {
      radius = radius || 100;
      FX.ring(x, y, { radius: radius * 1.35, color: color || '#fff6d0', life: 0.45, width: 16, fill: 'rgba(255,240,190,0.18)' });
      FX.ring(x, y, { radius: radius * 0.85, color: '#ffb347', life: 0.3, width: 10 });
    },
    glow: function (x, y, o) {
      o = o || {};
      var p = spawn(); if (!p) return;
      p.x = x; p.y = y; p.vx = p.vy = 0; p.g = 0; p.drag = 1;
      p.life = p.max = o.life || 0.3; p.size = o.radius || 60; p.s1 = o.grow === undefined ? 1.4 : o.grow;
      setShape(p, SH.glow, o.color || '#ffe9a0'); p.alpha = o.alpha === undefined ? 0.9 : o.alpha; p.back = o.layer === 'back';
    },

    explosion: function (x, y, radius) {
      radius = radius || 100;
      var k = Math.max(0.6, Math.min(2.2, radius / 110)), i, p;
      FX.glow(x, y + 10, { color: '#ffc04a', radius: radius * 1.3, life: 0.45, grow: 1.4, alpha: 0.75, layer: 'back' });
      FX.glow(x, y, { color: '#fff4c0', radius: radius * 0.45, life: 0.12, grow: 1.8, alpha: 0.8 });
      FX.shockwave(x, y + 18, radius);
      // nuvem de fogo "cartoon" (bolhas com contorno que encolhem)
      var cn = q(Math.round(9 * k));
      for (i = 0; i < cn; i++) {
        p = spawn(); if (!p) break;
        var a = rnd(0, TAU), d = rnd(0, radius * 0.45);
        p.x = x + Math.cos(a) * d; p.y = y + Math.sin(a) * d * 0.7;
        p.vx = Math.cos(a) * rnd(40, 120) * k; p.vy = Math.sin(a) * rnd(40, 100) * k - 40;
        p.life = p.max = rnd(0.28, 0.5); p.size = rnd(16, 30) * k; p.s1 = 0.15; p.g = -80; p.drag = 0.5;
        setShape(p, SH.puff, i % 3 === 0 ? '#fff1a0' : i % 3 === 1 ? '#ffc23a' : '#ff7a26', false);
      }
      // labaredas aditivas
      var fn = q(Math.round(8 * k));
      for (i = 0; i < fn; i++) {
        p = spawn(); if (!p) break;
        a = rnd(0, TAU);
        var sp = rnd(120, 340) * k;
        p.x = x; p.y = y; p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp * 0.7 - 60;
        p.life = p.max = rnd(0.3, 0.6); p.size = rnd(16, 28) * k; p.s1 = 0.3; p.g = -120; p.drag = 0.35;
        setShape(p, SH.flame, '#ff8a1e'); p.alpha = 0.85;
      }
      FX.burst(x, y, { count: Math.round(16 * k), colors: ['#fff6b0', '#ffd23a', '#ffae2e'], shape: 'spark', speed: [280, 700 * k], life: [0.2, 0.45], size: [3, 5], gravity: 500, drag: 0.8 });
      FX.burst(x, y + 10, { count: Math.round(10 * k), colors: ['#6b4422', '#8a5a2a', '#4a3018'], shape: 'dirt', speed: [200, 480 * k], life: [0.6, 1.0], size: [4, 8], gravity: 1300, angle: -PI / 2, spread: 2.4, drag: 0.95, ground: y + 40 });
      // fumaça escura que sobe depois
      var sn = q(Math.round(6 * k));
      for (i = 0; i < sn; i++) {
        p = spawn(); if (!p) break;
        p.x = x + rnd(-radius, radius) * 0.5; p.y = y + rnd(-radius, radius) * 0.25;
        p.vx = rnd(-30, 30); p.vy = rnd(-90, -40); p.g = -30; p.drag = 0.7;
        p.life = p.max = rnd(0.9, 1.5); p.size = rnd(16, 26) * k; p.s1 = 1.8; p.fadeIn = 0.35; p.alpha = 0.6;
        setShape(p, SH.smoke, 'rgba(120,110,100,0.7)');
      }
      FX.burst(x, y, { count: Math.round(6 * k), color: '#ffb347', shape: 'ember', speed: [60, 180], life: [0.8, 1.4], size: [5, 8], gravity: -60, drag: 0.6, sway: 30 });
      FX.shake(Math.min(22, 10 + 5 * k), 0.45);
      FX.flash('#fff3c4', 0.32, 0.22);
      FX.decal(x, y + radius * 0.3, { rx: radius * 0.85, ry: radius * 0.32, kind: 'scorch', life: 7 });
    },

    smoke: function (x, y, o) {
      o = o || {};
      var n = q(o.count || 6), rad = o.radius || 30, col = o.color || 'rgba(90,90,90,0.5)';
      for (var i = 0; i < n; i++) {
        var p = spawn(); if (!p) return;
        p.x = x + rnd(-rad, rad); p.y = y + rnd(-rad * 0.5, rad * 0.5);
        p.vx = rnd(-20, 20); p.vy = rnd(-60, -20);
        p.life = p.max = rnd(0.7, 1.3); p.size = rnd(14, 26); p.g = -20; p.drag = 0.8; p.s1 = 1.9; p.fadeIn = 0.15;
        setShape(p, SH.smoke, col); p.spin = rnd(-1, 1);
        p.back = o.layer === 'back';
      }
    },

    /** respingo de impacto (gotinhas com contorno + clarão) */
    splat: function (x, y, color, o) {
      color = color || '#ffe14a';
      var n = (o && o.count) || 6;
      FX.burst(x, y, { count: n, color: color, shape: 'drop', speed: [70, 190], life: [0.25, 0.45], size: [2.5, 5], gravity: 600, drag: 0.85 });
      FX.glow(x, y, { color: '#ffffff', radius: 16, life: 0.1, grow: 1.6, alpha: 0.7 });
      if (n >= 8) FX.ring(x, y, { radius: 26, color: color, life: 0.2, width: 4, squash: 0.8 });
    },

    hit: function (x, y, o) {
      o = o || {};
      if (o.metal) {
        FX.burst(x, y, { count: o.count || 7, colors: ['#fffbe0', '#ffe873', '#ffc23a'], shape: 'spark', speed: [180, 420], life: [0.12, 0.28], size: [2, 3.5], gravity: 700, drag: 0.85 });
        FX.glow(x, y, { color: '#fff1a0', radius: 22, life: 0.1, grow: 1.4 });
      } else {
        FX.splat(x, y, o.color || '#9bd36a', { count: o.count || 5 });
      }
    },

    sparkle: function (x, y, o) {
      o = o || {};
      FX.burst(x, y, { count: o.count || 8, colors: o.colors || [o.color || '#c9fff8', '#ffffff', '#9ff3ff'], shape: 'star', speed: [40, 140], life: [0.3, 0.6], size: [5, 9], gravity: -20, drag: 0.85, grow: 0.2 });
      FX.glow(x, y, { color: o.color || '#bff8ff', radius: 30, life: 0.22, grow: 1.6, alpha: 0.7 });
    },

    leaves: function (x, y, o) {
      o = o || {};
      FX.burst(x, y, { count: o.count || 10, colors: o.colors || ['#4caf3a', '#8bd96a', '#2f7d24'], shape: 'leaf', speed: [80, 220], life: [0.6, 1.1], size: [4, 7], gravity: 320, drag: 0.75, sway: 60 });
    },
    dirt: function (x, y, o) {
      o = o || {};
      FX.burst(x, y, { count: o.count || 10, colors: o.colors || ['#8a5a2a', '#6b4422', '#a8733d'], shape: 'dirt', speed: [80, 220], life: [0.35, 0.7], size: [2.5, 5], gravity: 900, angle: -PI / 2, spread: 2.2, drag: 0.92, ground: o.ground === undefined ? y + 8 : o.ground });
      FX.smoke(x, y - 4, { count: o.dust === false ? 0 : 2, radius: 16, color: 'rgba(170,140,100,0.45)' });
    },
    drops: function (x, y, o) {
      o = o || {};
      FX.burst(x, y, { count: o.count || 6, color: o.color || '#9fdcff', shape: 'drop', speed: [60, 180], life: [0.3, 0.5], size: [2, 4], gravity: 700, angle: -PI / 2, spread: 1.8 });
    },
    trail: function (x, y, color, size) {
      var p = spawn(); if (!p) return;
      p.x = x; p.y = y; p.vx = rnd(-10, 10); p.vy = rnd(-10, 10); p.g = 0; p.drag = 0.9;
      p.life = p.max = 0.25; p.size = size || 6; p.s1 = 0.1;
      setShape(p, SH.glow, color || '#ffe873'); p.alpha = 0.6;
    },

    confetti: function (x, y, o) {
      o = o || {};
      FX.burst(x, y, { count: o.count || 40, colors: o.colors || ['#ff5a5a', '#ffd23a', '#4cc94c', '#4aa8ff', '#c77dff', '#ff9a3c'], shape: 'confetti', speed: [250, 650], life: [1.4, 2.4], size: [5, 9], gravity: 380, drag: 0.55, angle: o.angle === undefined ? -PI / 2 : o.angle, spread: o.spread || 1.6, sway: 70 });
      FX.burst(x, y, { count: 6, colors: ['#ffffff', '#fff1a0'], shape: 'star', speed: [100, 300], life: [0.4, 0.7], size: [6, 10], gravity: 0, drag: 0.8 });
    },
    confettiRain: function (o) {
      o = o || {};
      var n = q(o.count || 70), cols = o.colors || ['#ff5a5a', '#ffd23a', '#4cc94c', '#4aa8ff', '#c77dff', '#ff9a3c'];
      for (var i = 0; i < n; i++) {
        var p = spawn(); if (!p) return;
        p.x = rnd(0, CFG.W); p.y = rnd(-160, -10); p.vx = rnd(-40, 40); p.vy = rnd(60, 200);
        p.life = p.max = rnd(2.5, 4); p.size = rnd(5, 9); p.g = 60; p.drag = 0.95; p.s1 = 0.9;
        setShape(p, SH.confetti, cols[(Math.random() * cols.length) | 0]);
        p.rot = rnd(0, TAU); p.spin = rnd(-6, 6); p.sway = 60; p.ph = rnd(0, TAU);
      }
    },

    freeze: function (x, y, o) {
      o = o || {};
      var r = o.radius || 40;
      FX.burst(x, y, { count: o.count || 7, colors: ['#bfefff', '#8fd8ff', '#e8fbff'], shape: 'shard', speed: [120, 300], life: [0.35, 0.6], size: [4, 8], gravity: 700, drag: 0.9, outline: true });
      FX.burst(x, y, { count: 6, colors: ['#ffffff', '#c9f4ff'], shape: 'star', speed: [30, 110], life: [0.4, 0.8], size: [4, 8], gravity: -10, drag: 0.85, grow: 0.3 });
      FX.smoke(x, y, { count: 3, radius: r * 0.5, color: 'rgba(200,240,255,0.55)' });
      FX.ring(x, y, { radius: r * 1.2, color: '#c9f4ff', life: 0.3, width: 5, squash: 0.7 });
      FX.glow(x, y, { color: '#aee8ff', radius: r, life: 0.25, alpha: 0.6 });
    },

    fire: function (x, y, o) {
      o = o || {};
      var e = take(EMIT);
      e.x0 = x - (o.radius || 20); e.x1 = x + (o.radius || 20); e.y = y; e.life = e.max = o.dur || 0.6; e.acc = 0; e.rate = 50; e.r = 1;
      FX.glow(x, y - 10, { color: '#ff9a3c', radius: (o.radius || 20) * 2.2, life: e.max, grow: 1.1, alpha: 0.6 });
    },
    ash: function (x, y) {
      FX.burst(x, y, { count: 16, colors: ['#2a2a2a', '#4a4a4a', '#151515', '#6a6a6a'], shape: 'square', speed: [30, 120], life: [0.6, 1.1], size: [3, 7], gravity: 260, drag: 0.8, sway: 30, ground: y + 60 });
      FX.smoke(x, y, { count: 3, radius: 20, color: 'rgba(50,50,50,0.5)' });
    },
    poof: function (x, y, o) {
      o = o || {};
      var c = o.color || 'rgba(245,245,240,0.9)';
      for (var i = 0; i < q(8); i++) {
        var p = spawn(); if (!p) return;
        var a = i / 8 * TAU;
        p.x = x + Math.cos(a) * 10; p.y = y + Math.sin(a) * 6; p.vx = Math.cos(a) * 110; p.vy = Math.sin(a) * 60 - 20;
        p.life = p.max = rnd(0.35, 0.55); p.size = rnd(12, 18); p.s1 = 0.2; p.g = -40; p.drag = 0.4;
        setShape(p, SH.puff, c, true);
      }
      FX.burst(x, y, { count: 5, color: '#ffffff', shape: 'star', speed: [60, 160], life: [0.3, 0.5], size: [5, 8], gravity: 0 });
    },
    heal: function (x, y, o) {
      o = o || {};
      FX.burst(x, y, { count: o.count || 7, colors: [o.color || '#7dff7a', '#d6ffb0', '#ffffff'], shape: 'star', speed: [20, 70], life: [0.6, 1.0], size: [5, 9], gravity: -140, drag: 0.8, spread: 1.6 });
      FX.glow(x, y, { color: o.color || '#9dff8a', radius: 40, life: 0.4, alpha: 0.5 });
    },

    decal: function (x, y, o) {
      o = o || {};
      var d = take(DECALS);
      d.x = x; d.y = y; d.rx = o.rx || 40; d.ry = o.ry || d.rx * 0.36; d.life = d.max = o.life || 6;
      d.kind = o.kind || 'scorch'; d.color = o.color || null; d.rot = rnd(-0.15, 0.15);
    },

    debris: function (x, y, o) {
      o = o || {};
      var b = take(DEBRIS);
      b.x = x; b.y = y;
      b.vx = o.vx === undefined ? rnd(40, 120) : o.vx; b.vy = o.vy === undefined ? rnd(-260, -160) : o.vy;
      b.rot = o.rot || 0; b.spin = o.spin === undefined ? rnd(-6, 6) : o.spin;
      b.life = b.max = o.life || 1.5;
      b.ground = o.ground === undefined ? y + 40 : o.ground;
      b.color = o.color || '#888'; b.w = o.w || 16; b.h = o.h || 10; b.draw = o.draw || null;
      b.shape = o.shape || null; b.data = o.data || null; b.bounces = 0;
      return b;
    },
    zombieParts: function (x, y, o) {
      o = o || {};
      var skin = o.skin || '#9bb87a', cloth = o.cloth || '#6b5a8a', gr = o.ground === undefined ? y + 50 : o.ground;
      FX.debris(x, y, { shape: 'arm', color: skin, w: 30, h: 11, vx: rnd(-160, -60), vy: rnd(-380, -260), spin: rnd(-12, -6), ground: gr, life: 1.6 });
      FX.debris(x, y, { shape: 'cloth', color: cloth, w: 16, h: 12, vx: rnd(40, 140), vy: rnd(-320, -200), spin: rnd(4, 10), ground: gr, life: 1.3 });
      FX.debris(x, y, { shape: 'bone', color: '#f2ead2', w: 18, h: 7, vx: rnd(-60, 80), vy: rnd(-420, -300), ground: gr, life: 1.2 });
      FX.burst(x, y, { count: 8, colors: [skin, art.shade(skin, -0.25), '#fff'], shape: 'dirt', speed: [100, 250], life: [0.3, 0.6], size: [3, 5], gravity: 700, ground: gr });
    },

    /** raio zigue-zague de (x1,y1) a (x2,y2) que pisca. opts {color='#fff6a0', life=0.25, width=5} */
    bolt: function (x1, y1, x2, y2, o) {
      o = o || {};
      var b = take(BOLTS);
      b.x1 = x1; b.y1 = y1; b.x2 = x2; b.y2 = y2;
      var len = Math.sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1));
      b.n = Math.max(3, Math.min(BOLT_PTS - 1, Math.round(len / 28)));
      b.c = o.color || '#fff6a0'; b.life = b.max = o.life || 0.25; b.w = o.width || 5; b.flick = 0;
      jitterBolt(b);
      var c = b.c;
      FX.glow(x2, y2, { color: c, radius: 34, life: b.max, grow: 1.2 });
      FX.glow(x1, y1, { color: c, radius: 22, life: b.max * 0.8, grow: 1.1, alpha: 0.7 });
      FX.burst(x2, y2, { count: 7, colors: [c, '#ffffff'], shape: 'spark', speed: [140, 340], life: [0.15, 0.3], size: [2, 3], gravity: 300 });
    },

    /** fogo ao longo de uma faixa horizontal (linha inteira) */
    flameRow: function (y, x0, x1) {
      if (!isFinite(x0)) x0 = CFG.LAWN_X;
      if (!isFinite(x1)) x1 = HB.grid ? HB.grid.LAWN_RIGHT : CFG.W;
      if (!isFinite(y)) return;
      if (x1 < x0) { var t = x0; x0 = x1; x1 = t; }
      var e = take(EMIT);
      e.x0 = x0; e.x1 = x1; e.y = y; e.life = e.max = 0.9; e.acc = 0; e.rate = Math.min(260, (x1 - x0) * 0.22); e.r = 1.4;
      // parede inicial de fogo
      var n = q(Math.round((x1 - x0) / 36));
      for (var i = 0; i < n; i++) {
        var p = spawn(); if (!p) break;
        p.x = x0 + (i + Math.random()) * (x1 - x0) / n; p.y = y - rnd(0, 20);
        p.vx = rnd(-20, 20); p.vy = rnd(-220, -120); p.g = -80; p.drag = 0.4;
        p.life = p.max = rnd(0.45, 0.75); p.size = rnd(26, 40); p.s1 = 0.25;
        setShape(p, SH.flame, '#ff8a1e'); p.alpha = 0.7;
      }
      for (var gx = x0 + 40; gx < x1; gx += 120) FX.glow(gx, y - 20, { color: '#ff7a26', radius: 90, life: 0.8, grow: 1.1, alpha: 0.55 });
      FX.burst((x0 + x1) / 2, y, { count: 14, colors: ['#ffd23a', '#ffb347'], shape: 'ember', speed: [60, 260], life: [0.7, 1.3], size: [4, 7], gravity: -80, spread: 2.4, sway: 40 });
      for (var dx = x0 + 60; dx < x1; dx += 150) FX.decal(dx, y + 8, { rx: 90, ry: 22, kind: 'scorch', life: 5 });
      FX.shake(7, 0.35);
      FX.flash('#ffb060', 0.18, 0.25);
    },

    /* =================================================================
     * Atualização
     * ================================================================= */
    update: function (dt) {
      if (!(dt > 0)) return;
      if (dt > 0.1) dt = 0.1;
      fxTime += dt;
      var i, p;
      // partículas
      for (i = nParts - 1; i >= 0; i--) {
        p = parts[i];
        p.life -= dt;
        if (p.life <= 0) { nParts--; parts[i] = parts[nParts]; parts[nParts] = p; continue; }
        var d = 1 - (1 - p.drag) * dt * 6; if (d < 0) d = 0;
        p.vx *= d; p.vy = p.vy * d + p.g * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt;
        if (p.sway) p.x += Math.sin(p.ph + p.life * 6) * p.sway * dt;
        if (p.ground && p.y > p.ground) {
          p.y = p.ground;
          if (p.vy > 60) { p.vy *= -0.32; p.vx *= 0.6; p.spin *= 0.5; } else { p.vy = 0; p.vx *= 0.8; p.g = 0; p.spin = 0; }
        }
      }
      // emissores de fogo
      for (i = EMIT.n - 1; i >= 0; i--) {
        var e = EMIT.a[i];
        e.life -= dt;
        if (e.life <= 0) { kill(EMIT, i); continue; }
        e.acc += e.rate * dt * (0.4 + 0.6 * e.life / e.max);
        while (e.acc >= 1) {
          e.acc -= 1;
          p = spawn(); if (!p) { e.acc = 0; break; }
          p.x = rnd(e.x0, e.x1); p.y = e.y - rnd(0, 14);
          p.vx = rnd(-25, 25); p.vy = rnd(-200, -90); p.g = -100; p.drag = 0.5;
          p.life = p.max = rnd(0.3, 0.6); p.size = rnd(16, 30) * e.r; p.s1 = 0.2;
          setShape(p, SH.flame, '#ff8a1e'); p.alpha = 0.65;
          if (Math.random() < 0.12) {
            var s = spawn(); if (s) {
              s.x = p.x; s.y = p.y - 30; s.vx = rnd(-15, 15); s.vy = rnd(-70, -40); s.g = -20; s.drag = 0.8;
              s.life = s.max = rnd(0.8, 1.2); s.size = rnd(16, 24); s.s1 = 1.8; s.fadeIn = 0.3; s.alpha = 0.7;
              setShape(s, SH.smoke, 'rgba(60,55,50,0.6)');
            }
          }
        }
      }
      for (i = TEXTS.n - 1; i >= 0; i--) {
        var tx = TEXTS.a[i]; tx.life -= dt; tx.y += tx.vy * dt; tx.vy *= 1 - 1.6 * dt;
        if (tx.life <= 0) killOrdered(TEXTS, i);
      }
      for (i = RINGS.n - 1; i >= 0; i--) { RINGS.a[i].life -= dt; if (RINGS.a[i].life <= 0) kill(RINGS, i); }
      for (i = DECALS.n - 1; i >= 0; i--) { DECALS.a[i].life -= dt; if (DECALS.a[i].life <= 0) killOrdered(DECALS, i); }
      for (i = BOLTS.n - 1; i >= 0; i--) {
        var bo = BOLTS.a[i]; bo.life -= dt;
        if (bo.life <= 0) { kill(BOLTS, i); continue; }
        bo.flick -= dt; if (bo.flick <= 0) jitterBolt(bo);
      }
      for (i = DEBRIS.n - 1; i >= 0; i--) {
        var b = DEBRIS.a[i];
        b.life -= dt;
        if (b.life <= 0) { killOrdered(DEBRIS, i); continue; }
        b.vy += 900 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.spin * dt;
        if (b.y > b.ground) {
          b.y = b.ground; b.bounces++;
          b.vy *= -0.35; b.vx *= 0.6; b.spin *= 0.5;
          if (Math.abs(b.vy) < 40) { b.vy = 0; b.spin *= 0.6; }
        }
      }
      // tremor suave (soma de senos com fases aleatórias)
      if (shakeT > 0) {
        shakeT -= dt;
        var k = Math.max(0, shakeT / shakeDur), a = shakeAmp * k * k;
        FX.shakeX = a * (Math.sin(fxTime * 47 + shk1) * 0.65 + Math.sin(fxTime * 83 + shk2) * 0.35);
        FX.shakeY = a * (Math.sin(fxTime * 59 + shk3) * 0.65 + Math.sin(fxTime * 97 + shk1) * 0.35);
      } else { FX.shakeX = FX.shakeY = 0; shakeAmp = 0; shakeDur = 0; }
      if (flashT > 0) flashT -= dt;
    },

    /* =================================================================
     * Desenho
     * ================================================================= */
    drawBack: function (ctx) {
      for (var i = 0; i < DECALS.n; i++) {
        var d = DECALS.a[i], a = Math.min(1, d.life / 1.5, (d.max - d.life) / 0.15 + 0.2);
        ctx.globalAlpha = a * (d.kind === 'frost' ? 0.9 : 0.72);
        if (d.kind === 'splat' && d.color) {
          ctx.fillStyle = d.color; ctx.beginPath(); ctx.ellipse(d.x, d.y, d.rx, d.ry, d.rot, 0, TAU); ctx.fill();
        } else {
          var img = decalSprite(d.kind);
          if (img) ctx.drawImage(img, d.x - d.rx, d.y - d.ry, d.rx * 2, d.ry * 2);
        }
      }
      ctx.globalAlpha = 1;
      drawParts(ctx, true);
    },

    draw: function (ctx) {
      var i;
      // anéis de choque
      for (i = 0; i < RINGS.n; i++) {
        var r = RINGS.a[i], k = 1 - r.life / r.max, e = 1 - (1 - k) * (1 - k) * (1 - k);
        var rad = r.r * (0.15 + 0.85 * e);
        if (r.fill) {
          ctx.globalAlpha = (1 - k) * 0.9; ctx.fillStyle = r.fill;
          ctx.beginPath(); ctx.ellipse(r.x, r.y, rad, rad * r.sq, 0, 0, TAU); ctx.fill();
        }
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = r.c; ctx.lineWidth = r.w * (1 - k) + 1;
        ctx.beginPath(); ctx.ellipse(r.x, r.y, rad, rad * r.sq, 0, 0, TAU); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // destroços
      for (i = 0; i < DEBRIS.n; i++) {
        var b = DEBRIS.a[i];
        ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot);
        ctx.globalAlpha = Math.min(1, b.life / 0.4);
        try {
          if (b.draw) b.draw(ctx, b); else drawDebrisShape(ctx, b);
        } catch (er) { }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      drawParts(ctx, false);
      // raios
      if (BOLTS.n) {
        var prev = ctx.globalCompositeOperation;
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.globalCompositeOperation = 'lighter';
        for (i = 0; i < BOLTS.n; i++) drawBolt(ctx, BOLTS.a[i], 1);
        ctx.globalCompositeOperation = prev;
        for (i = 0; i < BOLTS.n; i++) drawBolt(ctx, BOLTS.a[i], 0);
        ctx.globalAlpha = 1;
      }
      // textos
      if (TEXTS.n) {
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
        for (i = 0; i < TEXTS.n; i++) {
          var t = TEXTS.a[i], age = t.max - t.life;
          ctx.globalAlpha = Math.min(1, t.life / (t.max * 0.35));
          var sc = t.pop && age < 0.2 ? 0.6 + 0.4 * outBack(age / 0.2) : 1;
          var sz = t.size * sc;
          ctx.font = font(sz);
          if (t.st) { ctx.strokeStyle = t.st; ctx.lineWidth = Math.max(3, sz * 0.22); ctx.strokeText(t.s, t.x, t.y); }
          ctx.fillStyle = t.c; ctx.fillText(t.s, t.x, t.y);
        }
        ctx.globalAlpha = 1;
      }
    },

    drawScreen: function (ctx) {
      if (flashT > 0 && flashDur > 0) {
        ctx.globalAlpha = Math.max(0, flashA * (flashT / flashDur));
        ctx.fillStyle = flashC; ctx.fillRect(-20, -20, CFG.W + 40, CFG.H + 40);
        ctx.globalAlpha = 1;
      }
    }
  };

  function outBack(t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }

  function jitterBolt(b) {
    var n = b.n, pts = b.pts, dx = b.x2 - b.x1, dy = b.y2 - b.y1;
    var len = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / len, ny = dx / len;
    var amp = Math.min(26, 8 + len * 0.05);
    pts[0] = b.x1; pts[1] = b.y1;
    for (var i = 1; i < n; i++) {
      var k = i / n, off = (Math.random() * 2 - 1) * amp * Math.sin(k * PI);
      pts[i * 2] = b.x1 + dx * k + nx * off; pts[i * 2 + 1] = b.y1 + dy * k + ny * off;
    }
    pts[n * 2] = b.x2; pts[n * 2 + 1] = b.y2;
    // 2 galhos: índice de origem + deslocamento
    for (var j = 0; j < 2; j++) {
      b.br[j * 4] = 1 + ((Math.random() * (n - 2)) | 0);
      b.br[j * 4 + 1] = (Math.random() * 2 - 1) * 30 + dx / n * 0.8;
      b.br[j * 4 + 2] = (Math.random() * 2 - 1) * 30 + dy / n * 0.8 + (Math.random() < 0.5 ? -18 : 18);
      b.br[j * 4 + 3] = 0;
    }
    b.flick = 0.045;
  }
  function boltPath(ctx, b) {
    var pts = b.pts;
    ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
    for (var i = 1; i <= b.n; i++) ctx.lineTo(pts[i * 2], pts[i * 2 + 1]);
    for (var j = 0; j < 2; j++) {
      var bi = b.br[j * 4] | 0, sx = pts[bi * 2], sy = pts[bi * 2 + 1];
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + b.br[j * 4 + 1] * 0.5, sy + b.br[j * 4 + 2] * 0.5 + 6);
      ctx.lineTo(sx + b.br[j * 4 + 1], sy + b.br[j * 4 + 2]);
    }
  }
  function drawBolt(ctx, b, pass) {
    var a = Math.min(1, b.life / b.max * 1.6) * (0.8 + 0.2 * Math.random());
    boltPath(ctx, b);
    if (pass === 0) {          // contorno escuro (estilo cartoon) + corpo colorido
      ctx.globalAlpha = a * 0.55; ctx.strokeStyle = '#3a2a5a'; ctx.lineWidth = b.w * 2.6; ctx.stroke();
      ctx.globalAlpha = a; ctx.strokeStyle = b.c; ctx.lineWidth = b.w * 1.7; ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.5, b.w * 0.6); ctx.stroke();
    } else {                   // brilho aditivo
      ctx.strokeStyle = b.c;
      ctx.globalAlpha = a * 0.25; ctx.lineWidth = b.w * 5; ctx.stroke();
    }
  }

  /* ---------- formas de destroços prontas ---------- */
  function drawDebrisShape(ctx, b) {
    var w = b.w, h = b.h, c = b.color;
    switch (b.shape) {
      case 'arm':
        art.rrect(ctx, -w / 2, -h / 2, w * 0.8, h, h / 2, c, 2.5);
        art.circle(ctx, w * 0.36, 0, h * 0.62, art.shade(c, 0.08), 2.5);
        ctx.strokeStyle = OUTLINE; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(w * 0.5, -h * 0.3); ctx.lineTo(w * 0.62, -h * 0.45); ctx.stroke();
        break;
      case 'hand': art.circle(ctx, 0, 0, w / 2, c, 2.5); break;
      case 'head':
        art.circle(ctx, 0, 0, w / 2, c, 3);
        art.circle(ctx, -w * 0.15, -w * 0.08, w * 0.12, '#fff', 2); art.circle(ctx, w * 0.17, -w * 0.05, w * 0.09, '#fff', 2);
        break;
      case 'bone':
        art.rrect(ctx, -w / 2, -h / 4, w, h / 2, h / 4, c, 2);
        art.circle(ctx, -w / 2, -h / 4, h / 3.2, c, 2); art.circle(ctx, -w / 2, h / 4, h / 3.2, c, 2);
        art.circle(ctx, w / 2, -h / 4, h / 3.2, c, 2); art.circle(ctx, w / 2, h / 4, h / 3.2, c, 2);
        break;
      case 'cloth':
        art.poly(ctx, [-w / 2, -h / 2, w / 2, -h / 2 + 2, w / 2 - 3, h / 2, 0, h / 2 - 4, -w / 2 + 2, h / 2], c, 2.5);
        break;
      case 'shard':
        art.poly(ctx, [0, -h, w / 2, h / 2, -w / 2, h / 3], c, 2.5); break;
      case 'plank':
        art.rrect(ctx, -w / 2, -h / 2, w, h, 2, c, 2.5);
        ctx.strokeStyle = art.shade(c, -0.3); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(-w / 2 + 4, 0); ctx.lineTo(w / 2 - 4, 0); ctx.stroke();
        break;
      case 'cone':
        art.poly(ctx, [0, -h / 2, w / 2, h / 2, -w / 2, h / 2], c, 2.5);
        art.rrect(ctx, -w * 0.32, -h * 0.05, w * 0.64, h * 0.18, 2, '#fff', 0);
        break;
      case 'bucket': case 'helmet':
        if (b.shape === 'bucket') art.poly(ctx, [-w * 0.4, -h / 2, w * 0.4, -h / 2, w / 2, h / 2, -w / 2, h / 2], c, 2.5);
        else { ctx.beginPath(); ctx.arc(0, h / 2, w / 2, PI, 0); ctx.closePath(); art.finish(ctx, c, 2.5); }
        ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillRect(-w * 0.25, -h * 0.3, w * 0.12, h * 0.6);
        break;
      case 'hat':
        art.rrect(ctx, -w / 2, h * 0.2, w, h * 0.3, 2, c, 2.5);
        art.rrect(ctx, -w * 0.3, -h / 2, w * 0.6, h * 0.75, 3, c, 2.5);
        break;
      case 'rock': art.circle(ctx, 0, 0, w / 2, c, 2.5); break;
      default:
        art.rrect(ctx, -w / 2, -h / 2, w, h, 3, c, 2.5);
    }
  }

  /* ---------- partículas ---------- */
  var B = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, hasGT = false;
  function readBase(ctx) {
    hasGT = false;
    if (ctx.getTransform) {
      try { var m = ctx.getTransform(); B.a = m.a; B.b = m.b; B.c = m.c; B.d = m.d; B.e = m.e; B.f = m.f; hasGT = true; } catch (e) { hasGT = false; }
    }
  }
  function rotDraw(ctx, img, x, y, w, h, rot, sy) {
    var c = Math.cos(rot), s = Math.sin(rot);
    if (hasGT) {
      ctx.setTransform(B.a * c + B.c * s, B.b * c + B.d * s, (-B.a * s + B.c * c) * sy, (-B.b * s + B.d * c) * sy,
        B.a * x + B.c * y + B.e, B.b * x + B.d * y + B.f);
      if (img) ctx.drawImage(img, -w / 2, -h / 2, w, h); else ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.setTransform(B.a, B.b, B.c, B.d, B.e, B.f);
    } else {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(1, sy);
      if (img) ctx.drawImage(img, -w / 2, -h / 2, w, h); else ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.restore();
    }
  }
  function drawParts(ctx, back) {
    if (!nParts) return;
    readBase(ctx);
    var prevOp = ctx.globalCompositeOperation;
    for (var pass = 0; pass < 2; pass++) {
      var additive = pass === 1, anyTransformed = false, opSet = false;
      for (var i = 0; i < nParts; i++) {
        var p = parts[i];
        if (p.back !== back || p.add !== additive) continue;
        if (additive && !opSet) { ctx.globalCompositeOperation = 'lighter'; opSet = true; }
        var k = p.life / p.max;
        var a = (k < 0.4 ? k * 2.5 : 1) * p.alpha;
        if (p.fadeIn && 1 - k < p.fadeIn) a *= (1 - k) / p.fadeIn;
        if (a <= 0.01) continue;
        ctx.globalAlpha = a > 1 ? 1 : a;
        var s = p.size * (p.s1 + (1 - p.s1) * k);
        switch (p.shape) {
          case SH.square:
            ctx.fillStyle = p.color;
            if (p.outline) {
              ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
              ctx.fillRect(-s / 2, -s / 2, s, s); ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1.5; ctx.strokeRect(-s / 2, -s / 2, s, s);
              ctx.restore();
            } else { rotDraw(ctx, null, p.x, p.y, s, s, p.rot, 1); anyTransformed = true; }
            break;
          case SH.confetti:
            ctx.fillStyle = p.color;
            var flip = Math.cos(p.rot * 1.7 + p.ph);
            rotDraw(ctx, null, p.x, p.y, s, s * 0.55, p.rot, flip < 0 ? Math.min(-0.15, flip) : Math.max(0.15, flip)); anyTransformed = true;
            break;
          case SH.spark:
            ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(1.5, s * 0.5); ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); ctx.stroke();
            break;
          case SH.flame:
            var fs = flameSprites(), img = fs[k > 0.62 ? 2 : k > 0.3 ? 1 : 0];
            if (img) { var fw = s * 2.2; ctx.drawImage(img, p.x - fw / 2, p.y - fw * 0.62, fw, fw * 1.15); }
            break;
          case SH.leaf:
            if (p.img) { rotDraw(ctx, p.img, p.x, p.y, s * 2.4, s * 1.2, p.rot, 1); anyTransformed = true; }
            else art.leaf(ctx, p.x, p.y, s * 2.2, s * 0.8, p.rot, p.color, 1.5, true);
            break;
          case SH.shard:
            if (p.img) { rotDraw(ctx, p.img, p.x, p.y, s * 2.4, s * 2.4, p.rot, 1); anyTransformed = true; }
            break;
          case SH.smoke:
            if (p.img) { var sw = s * 2.6; if (p.rot) { rotDraw(ctx, p.img, p.x, p.y, sw, sw, p.rot, 1); anyTransformed = true; } else ctx.drawImage(p.img, p.x - sw / 2, p.y - sw / 2, sw, sw); }
            else { ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, TAU); ctx.fill(); }
            break;
          case SH.glow: case SH.ember: case SH.star:
            if (p.img) { var gw = s * (p.shape === SH.glow ? 2 : 2.4); ctx.drawImage(p.img, p.x - gw / 2, p.y - gw / 2, gw, gw); }
            else art.sparkle(ctx, p.x, p.y, s, p.color);
            break;
          default:   // circle, dirt, drop, puff
            if (p.img) { var cw = s * 2.9; ctx.drawImage(p.img, p.x - cw / 2, p.y - cw / 2, cw, cw); }
            else {
              ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, TAU); ctx.fill();
              if (p.outline) { ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1.5; ctx.stroke(); }
            }
        }
      }
      if (anyTransformed && hasGT) ctx.setTransform(B.a, B.b, B.c, B.d, B.e, B.f);
      if (opSet) ctx.globalCompositeOperation = prevOp;
    }
    ctx.globalAlpha = 1;
  }
})();
