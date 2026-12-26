/* Horta Brava — plants.js [plants]
 * As 16 plantas do DESIGN.md §5. Esquema de definição em docs/ARCHITECTURE.md §6.
 * Notas para UI/áudio/zumbis em docs/notes-plants.md.
 *
 * Convenções de desenho: draw(ctx, p, game) com origem nos PÉS (0,0), y negativo = para cima,
 * altura visual ~90-110px, olhando para a DIREITA. game === null em pré-visualizações (cartões,
 * almanaque): o desenho só lê p.t, p.phase, p.kick, p.hp/maxHp e p.data (que pode estar vazio).
 * Lógica: só game.rng (nunca Math.random), estado em p.data, tempo por dt.
 */
(function () {
  'use strict';
  var HB = window.HB, art = HB.art, P = art.PAL, CFG = HB.CFG;
  var PI = Math.PI, PI2 = PI * 2;
  var OUT = CFG.OUTLINE;
  HB.PLANTS = HB.PLANTS || {};

  /* =====================================================================
   * Helpers compartilhados
   * ===================================================================== */
  function blinkOf(p, per) { return ((p.t + p.phase * 1.37) % (per || 4)) < 0.13 ? 1 : 0; }
  function hpk(p) { return p.maxHp ? p.hp / p.maxHp : 1; }
  /** 0..1 — quão "machucada" (abaixo de 40% de vida) */
  function hurt(p) { var k = hpk(p); return k < 0.4 ? 0.4 : 0; }
  function sfx(g, name, o) { if (g) g.sfx(name, o); }

  /** par de olhos olhando para a direita, com piscada e cara triste quando machucada */
  function eyes(ctx, p, x1, y1, r1, x2, y2, r2, o) {
    o = o || {};
    var b = o.blink !== undefined ? o.blink : blinkOf(p, o.per);
    var sad = o.sad !== undefined ? o.sad : hurt(p);
    var e = { blink: b, lookX: o.lookX === undefined ? 0.6 : o.lookX, lookY: o.lookY || 0, sad: sad, angry: o.angry || 0,
      lid: o.lid || '#2a2a1a', iris: o.iris, pupil: o.pupil };
    art.eye(ctx, x1, y1, r1, e);
    art.eye(ctx, x2, y2, r2, e);
  }
  /** brilho "plástico" (reflexo) */
  function gloss(ctx, x, y, rx, ry, rot, a) { art.ellipse(ctx, x, y, rx, ry, 'rgba(255,255,255,' + (a || 0.55) + ')', 0, rot || 0); }

  /** folha serrilhada (hortelã, cardo, babosa). base (x,y), ângulo ang, dentes n */
  function serrLeaf(ctx, x, y, len, wid, ang, fill, n, lw, toothK) {
    n = n || 7; toothK = toothK === undefined ? 0.28 : toothK;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(0, 0);
    var i, t, w;
    for (i = 1; i <= n * 2; i++) {
      t = i / (n * 2); w = wid * Math.pow(Math.sin(PI * Math.min(1, t * 1.05)), 0.75) * (i % 2 ? 1 : 1 - toothK);
      ctx.lineTo(len * t, -w);
    }
    for (i = n * 2 - 1; i >= 1; i--) {
      t = i / (n * 2); w = wid * Math.pow(Math.sin(PI * Math.min(1, t * 1.05)), 0.75) * (i % 2 ? 1 : 1 - toothK);
      ctx.lineTo(len * t, w);
    }
    ctx.closePath();
    var g = ctx.createLinearGradient(0, -wid, 0, wid);
    g.addColorStop(0, art.shade(fill, 0.3)); g.addColorStop(1, art.shade(fill, -0.22));
    art.finish(ctx, g, lw === undefined ? 2.5 : lw);
    ctx.beginPath(); ctx.moveTo(len * 0.06, 0); ctx.lineTo(len * 0.85, 0);
    ctx.strokeStyle = art.shade(fill, -0.35); ctx.lineWidth = 1.6; ctx.stroke();
    ctx.restore();
  }
  /** monte de terra (minas, cardo) */
  function dirt(ctx, x, y, rx, ry) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, PI, 0); ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, y - ry, 0, y, '#a8733d', '#6b4422'), 3);
    art.circle(ctx, x - rx * 0.45, y - ry * 0.45, 2.4, '#5a3a1a', 0);
    art.circle(ctx, x + rx * 0.3, y - ry * 0.6, 1.8, '#5a3a1a', 0);
    art.circle(ctx, x + rx * 0.6, y - ry * 0.2, 2.2, '#c99560', 0);
  }
  /** folhas da base */
  function baseLeaves(ctx, c1, c2, len) {
    len = len || 34;
    art.leaf(ctx, -2, -4, len, 11, -2.78, c1 || P.leafDark);
    art.leaf(ctx, 2, -4, len - 2, 10, -0.36, c2 || P.leaf);
  }
  /** fumacinha de disparo na boca do cano */
  function muzzle(ctx, x, y, k) {
    if (k < 0.55) return;
    var a = (k - 0.55) / 0.45;
    art.circle(ctx, x + 6 + (1 - a) * 8, y, 4 + 6 * (1 - a), 'rgba(255,255,240,' + (0.75 * a) + ')', 0);
  }
  /** decai um "kick" próprio em p.data */
  function decay(d, key, dt, rate) { if (d[key] > 0) d[key] = Math.max(0, d[key] - dt * (rate || 4)); }

  /** atraso do primeiro tiro (determinístico) — dessincroniza plantas iguais plantadas juntas */
  function firstDelay(g) { return 0.2 + g.rng() * 1.0; }
  /** atirador simples: recarga e disparo se há zumbi à frente (pronto = dispara assim que um aparece) */
  function readyToFire(p, dt, g, rate) {
    var d = p.data;
    d.cd -= dt;
    if (d.cd > 0) return false;
    d.cd = 0;
    if (!g.zombieAhead(p.row, p.x)) return false;
    d.cd = rate * (0.95 + g.rng() * 0.1);   // ±5%: evita que plantas iguais fiquem sincronizadas
    return true;
  }

  /* =====================================================================
   * Sprites de projétil próprios (origem no centro, ctx já rotacionado por pr.rot)
   * ===================================================================== */
  var SP = HB.projSprites;

  /** cristal de gelo com folhinha de hortelã */
  SP.mintIce = function (ctx, pr) {
    var r = pr.r, t = pr.t || 0, i;
    for (i = 1; i <= 3; i++) art.circle(ctx, -r * 1.05 * i, Math.sin(t * 18 + i * 1.7) * 2.5, r * (0.62 - i * 0.13), 'rgba(205,245,255,' + (0.55 - i * 0.14) + ')', 0);
    art.circle(ctx, 0, 0, r * 1.75, 'rgba(170,235,255,0.22)', 0);
    art.leaf(ctx, -r * 0.3, r * 0.2, r * 1.9, r * 0.62, PI - 0.55, '#3fcf8e', 2);
    ctx.save(); ctx.rotate(t * 3);
    art.poly(ctx, [r * 1.25, 0, r * 0.62, -r * 1.05, -r * 0.62, -r * 1.05, -r * 1.25, 0, -r * 0.62, r * 1.05, r * 0.62, r * 1.05],
      art.lin(ctx, 0, -r, 0, r, '#f6ffff', '#9fe6ff', '#3fa6e0'), 2.5);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-r * 0.8, 0); ctx.lineTo(r * 0.8, 0); ctx.moveTo(-r * 0.4, -r * 0.7); ctx.lineTo(r * 0.4, r * 0.7); ctx.moveTo(r * 0.4, -r * 0.7); ctx.lineTo(-r * 0.4, r * 0.7); ctx.stroke();
    ctx.restore();
    art.sparkle(ctx, r * 0.5, -r * 0.6, r * 0.55, '#ffffff');
  };
  /** lança de bambu com ponta afiada e penas de folha */
  SP.bambooSpear = function (ctx) {
    art.leaf(ctx, -30, 0, 16, 5, PI - 0.5, '#6fc43a', 2, true);
    art.leaf(ctx, -30, 0, 16, 5, PI + 0.5, '#4f9a2a', 2, true);
    art.rrect(ctx, -34, -4, 50, 8, 4, art.lin(ctx, 0, -4, 0, 4, '#e2f5a0', '#9cc84a', '#5f8a2a'), 2.5);
    ctx.strokeStyle = '#4f7a22'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(-18, -4); ctx.lineTo(-18, 4); ctx.moveTo(-2, -4); ctx.lineTo(-2, 4); ctx.stroke();
    art.poly(ctx, [14, -5, 36, 0, 14, 5], art.lin(ctx, 14, 0, 36, 0, '#f6efc8', '#d8c48a'), 2.5);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-30, -1.5); ctx.lineTo(12, -1.5); ctx.stroke();
  };
  /** pedaço de abacaxi (cubo suculento com casca) */
  SP.pineChunk = function (ctx, pr) {
    var r = pr.r;
    art.rrect(ctx, -r, -r * 0.95, r * 2, r * 1.6, r * 0.45, art.lin(ctx, 0, -r, 0, r * 0.6, '#fff8b0', '#ffe04a', '#f6b52a'), 2.5);
    ctx.strokeStyle = 'rgba(220,150,20,0.7)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.7); ctx.lineTo(-r * 0.3, r * 0.4); ctx.moveTo(r * 0.1, -r * 0.75); ctx.lineTo(r * 0.15, r * 0.4); ctx.moveTo(r * 0.6, -r * 0.6); ctx.lineTo(r * 0.5, r * 0.4); ctx.stroke();
    art.rrect(ctx, -r * 1.08, r * 0.45, r * 2.16, r * 0.62, 3, art.lin(ctx, 0, r * 0.45, 0, r * 1.1, '#c8822a', '#7a4a14'), 2.5);
    art.poly(ctx, [-r * 0.7, r * 0.78, -r * 0.45, r * 0.55, -r * 0.2, r * 0.78, -r * 0.45, r * 1.0], '#5a3a10', 0);
    art.poly(ctx, [r * 0.2, r * 0.78, r * 0.45, r * 0.55, r * 0.7, r * 0.78, r * 0.45, r * 1.0], '#5a3a10', 0);
    gloss(ctx, -r * 0.45, -r * 0.45, r * 0.35, r * 0.18, -0.3, 0.75);
  };
  /** bolinha de jabuticaba (roxo-preta e brilhante) */
  SP.jabuti = function (ctx, pr) {
    var r = pr.r;
    art.circle(ctx, -r * 1.3, 0, r * 0.5, 'rgba(120,60,150,0.25)', 0);
    art.circle(ctx, 0, 0, r, art.vol(ctx, 0, 0, r, '#3d1656'), 2.5);
    art.circle(ctx, r * 0.55, -r * 0.1, r * 0.22, '#7a4a8a', 0);
    gloss(ctx, -r * 0.35, -r * 0.4, r * 0.32, r * 0.2, -0.6, 0.85);
  };

  /* =====================================================================
   * 1. Orvalheira — produz orvalho
   * ===================================================================== */
  HB.PLANTS.orvalheira = {
    id: 'orvalheira', name: 'Orvalheira', cost: 50, recharge: 7.5, hp: 300,
    desc: 'Flor de pétalas azuis que condensa gotas de orvalho fresquinho. Plante várias logo no começo!',
    stats: 'Produz 25 de orvalho a cada 24 s',
    special: 'Primeira gota em ~7 s',
    init: function (p, g) { p.data.timer = g.rng.range(6, 8); p.data.glow = 0; },
    update: function (p, dt, g) {
      var d = p.data;
      d.timer -= dt;
      d.glow = d.timer < 1.2 ? 1 - Math.max(0, d.timer) / 1.2 : Math.max(0, d.glow - dt * 2);
      if (d.timer <= 0) {
        d.timer = 24;
        p.kick = 1;
        g.spawnDew(p.x + g.rng.range(-10, 10), p.y - 70, {});
        HB.fx.burst(p.x, p.y - 64, { count: 8, color: '#c9fff8', shape: 'star', speed: [40, 110], life: [0.3, 0.6], size: [3, 6], gravity: 0 });
      }
    },
    draw: function (ctx, p) {
      var t = p.t, glow = p.data.glow || 0, sway = Math.sin(t * 1.8 + p.phase) * 0.07, droop = hurt(p) ? 0.25 : 0;
      baseLeaves(ctx);
      var hx = Math.sin(sway) * 50, hy = -62 + droop * 12;
      art.stem(ctx, 0, -2, -6, -32, hx, hy + 10, 7, P.stem);
      art.leaf(ctx, -3, -30, 22, 8, -2.4, P.leafLight);
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(sway + droop * 0.3);
      var pulse = 1 + p.kick * 0.12;
      ctx.scale(pulse, pulse);
      if (glow > 0) {
        ctx.fillStyle = art.rad(ctx, 0, 0, 8, 46, 'rgba(160,255,250,' + (0.6 * glow) + ')', 'rgba(160,255,250,0)');
        ctx.beginPath(); ctx.arc(0, 0, 46, 0, PI2); ctx.fill();
      }
      for (var i = 0; i < 8; i++) {
        var a = i * PI / 4 + Math.sin(t * 1.2) * 0.04;
        ctx.save(); ctx.rotate(a);
        ctx.beginPath(); ctx.ellipse(24, 0, 15, 9.5, 0, 0, PI2);
        art.finish(ctx, art.lin(ctx, 10, 0, 40, 0, '#bfe9ff', i % 2 ? '#4a9ee8' : '#3d8bd8'), 3);
        ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(32, 0); ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2; ctx.stroke();
        ctx.restore();
      }
      art.circle(ctx, 0, 0, 17, art.vol(ctx, 0, 0, 17, glow > 0.5 ? '#9ff7f4' : P.dew), 3);
      art.ellipse(ctx, -7, -8, 4, 6, 'rgba(255,255,255,0.7)', 0, 0.5);
      eyes(ctx, p, -6, -2, 5, 6, -2, 5, { lookX: 0.3, lid: P.dew });
      art.mouth(ctx, 0, 7, 9, hurt(p) ? 'frown' : 'smile');
      art.blush(ctx, -11, 5, 3.5); art.blush(ctx, 11, 5, 3.5);
      if (glow > 0.3) art.sparkle(ctx, 14, -16, 7 * glow, '#ffffff');
      ctx.restore();
    }
  };

  /* =====================================================================
   * 2. Milho-Atirador  /  7. Milho-Duplo
   * ===================================================================== */
  /** espiga com grãos — centro em 0,0. c = [claro, médio, escuro, grão] */
  var CORN_Y = ['#ffe46a', '#ffc21e', '#e8960e', 'rgba(255,250,200,0.75)'];
  var CORN_R = ['#ffb36a', '#f0702a', '#b8401a', 'rgba(255,220,170,0.7)'];
  function drawCob(ctx, c) {
    ctx.beginPath(); ctx.ellipse(0, 0, 21, 33, 0, 0, PI2);
    art.finish(ctx, art.lin(ctx, -21, 0, 21, 0, c[0], c[1], c[2]), 3);
    ctx.save(); ctx.beginPath(); ctx.ellipse(0, 0, 21, 33, 0, 0, PI2); ctx.clip();
    ctx.fillStyle = c[3];
    ctx.beginPath();
    for (var r = -4; r <= 4; r++) for (var cc = -2; cc <= 2; cc++) {
      var x = cc * 8.5 + (r % 2 ? 4 : 0), y = r * 7.5;
      ctx.moveTo(x + 2.6, y - 1); ctx.ellipse(x, y - 1, 2.6, 2, 0, 0, PI2);
    }
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,80,10,0.4)'; ctx.lineWidth = 1.2;
    for (var k = -4; k <= 4; k++) { ctx.beginPath(); ctx.moveTo(-22, k * 7.5 + 3); ctx.lineTo(22, k * 7.5 + 3); ctx.stroke(); }
    ctx.restore();
  }
  /** cabeça de milho completa (cano à direita). k = recuo 0..1 */
  function drawCornHead(ctx, p, k, colors, eyeK) {
    var t = p.t;
    ctx.strokeStyle = '#c8742a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (var i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * 5, -30); ctx.quadraticCurveTo(i * 9 - 4, -44, i * 12 - 8, -40 + Math.sin(t * 3 + i) * 2); ctx.stroke(); }
    // cano (palha enrolada)
    var bl = 30 + k * 4;
    art.rrect(ctx, 10, -2, bl, 16, 7, art.lin(ctx, 0, -2, 0, 14, '#c9f08a', '#6fb43a'), 3);
    art.ellipse(ctx, 10 + bl, 6, 6 + k * 1.5, 9 + k * 1.5, '#4a7a22', 3);
    art.ellipse(ctx, 11 + bl, 6, 3, 5, '#1d2a0a', 0);
    muzzle(ctx, 14 + bl, 6, k);
    drawCob(ctx, colors);
    art.leaf(ctx, -4, 30, 40, 12, -1.95, P.leafLight);
    art.leaf(ctx, 4, 30, 36, 11, -1.15, P.leaf);
    var sad = hurt(p);
    eyes(ctx, p, 0, -10, 7 * (eyeK || 1), 13, -10, 6 * (eyeK || 1), { per: 3.7, lid: colors[1] });
    if (sad) { art.brow(ctx, 0, -20, 10, -0.3, 3.5); art.brow(ctx, 13, -19, 8, 0.3, 3.5); }
    else { art.brow(ctx, 0, -20, 11, 0.25, 3.5); art.brow(ctx, 13, -19, 9, -0.25, 3.5); }
    if (k > 0.5) art.mouth(ctx, 6, 4, 8, 'o');
  }
  function milhoShot(p, g, x, y, pitch) {
    g.shoot({ x: x, y: y, row: p.row, damage: 20, sprite: 'corn', speed: 480, r: 9, source: p, color: '#ffe14a' });
    sfx(g, 'shoot', { pitch: pitch || 1 });
  }

  HB.PLANTS.milho = {
    id: 'milho', name: 'Milho-Atirador', cost: 100, recharge: 7.5, hp: 300,
    desc: 'Espiga marrenta que dispara grãos de milho no primeiro zumbi da linha. A base de toda horta.',
    stats: 'Dano: 20 por grão · Cadência: 1,4 s',
    special: 'Atira em linha reta',
    init: function (p, g) { p.data.cd = firstDelay(g); },
    update: function (p, dt, g) {
      if (readyToFire(p, dt, g, 1.4)) { p.kick = 1; milhoShot(p, g, p.x + 40, p.y - 52); }
    },
    draw: function (ctx, p) {
      var t = p.t, k = p.kick || 0;
      baseLeaves(ctx);
      art.stem(ctx, 0, -2, 2, -16, 0, -28, 9, P.stem);
      ctx.save();
      ctx.translate(-2 - k * 5, -58);
      ctx.rotate(Math.sin(t * 2 + p.phase) * 0.03 - k * 0.06);
      ctx.scale(1 + k * 0.06, 1 - k * 0.05);
      drawCornHead(ctx, p, k, CORN_Y);
      ctx.restore();
    }
  };

  HB.PLANTS.milhoduplo = {
    id: 'milhoduplo', name: 'Milho-Duplo', cost: 200, recharge: 7.5, hp: 300,
    desc: 'Duas espigas no mesmo pé — uma amarela e uma vermelha — que nunca concordam em nada, exceto em atirar.',
    stats: 'Dano: 2 × 20 · Cadência: 1,4 s',
    special: 'Dois grãos em sequência',
    init: function (p, g) { p.data.cd = firstDelay(g); p.data.second = 0; p.data.k1 = 0; p.data.k2 = 0; },
    update: function (p, dt, g) {
      var d = p.data;
      decay(d, 'k1', dt); decay(d, 'k2', dt);
      if (d.second > 0) {
        d.second -= dt;
        if (d.second <= 0) { d.k1 = 1; milhoShot(p, g, p.x + 38, p.y - 50, 1.12); }
      }
      if (readyToFire(p, dt, g, 1.4)) { d.k2 = 1; p.kick = 0.6; d.second = 0.2; milhoShot(p, g, p.x + 30, p.y - 64, 0.95); }
    },
    draw: function (ctx, p) {
      var t = p.t, d = p.data, k1 = d.k1 || 0, k2 = d.k2 || 0;
      baseLeaves(ctx, P.leafDark, P.leaf, 36);
      art.stem(ctx, 0, -2, -2, -18, -14, -36, 8, P.stem);
      art.stem(ctx, 0, -2, 6, -14, 12, -26, 8, art.shade(P.stem, 0.08));
      // espiga vermelha (atrás, mais alta)
      ctx.save();
      ctx.translate(-14 - k2 * 5, -70);
      ctx.rotate(Math.sin(t * 2.2 + p.phase + 1) * 0.035 - k2 * 0.06 - 0.05);
      ctx.scale(0.8 * (1 + k2 * 0.06), 0.8 * (1 - k2 * 0.05));
      drawCornHead(ctx, p, k2, CORN_R);
      ctx.restore();
      // espiga amarela (frente)
      ctx.save();
      ctx.translate(12 - k1 * 5, -50);
      ctx.rotate(Math.sin(t * 2 + p.phase) * 0.03 - k1 * 0.06 + 0.04);
      ctx.scale(0.8 * (1 + k1 * 0.06), 0.8 * (1 - k1 * 0.05));
      drawCornHead(ctx, p, k1, CORN_Y);
      ctx.restore();
    }
  };

  /* =====================================================================
   * 3. Coco-Muralha
   * ===================================================================== */
  HB.PLANTS.coco = {
    id: 'coco', name: 'Coco-Muralha', cost: 50, recharge: 30, startRecharge: 10, hp: 4000, tall: true,
    desc: 'Casca duríssima e cara de poucos amigos. Segura os zumbis enquanto suas plantas atiram. Racha, mas não desiste.',
    stats: 'Vida: 4000 · Barreira',
    special: 'Alta: o Zumbi do Parkour não salta por cima',
    shadow: [38, 12],
    draw: function (ctx, p) {
      var t = p.t, k = hpk(p);
      ctx.save();
      ctx.translate(0, -44);
      ctx.rotate(Math.sin(t * 1.3 + p.phase) * 0.02);
      ctx.beginPath(); ctx.ellipse(0, 0, 38, 43, 0, 0, PI2);
      art.finish(ctx, art.vol(ctx, 0, 0, 43, '#8a5a2e'), 3.5);
      ctx.save(); ctx.beginPath(); ctx.ellipse(0, 0, 38, 43, 0, 0, PI2); ctx.clip();
      // fibras
      ctx.strokeStyle = 'rgba(60,35,12,0.5)'; ctx.lineWidth = 2;
      ctx.beginPath();
      for (var i = 0; i < 14; i++) {
        var a = -3.0 + i * 0.42, x0 = Math.cos(a) * 26, y0 = Math.sin(a) * 30;
        ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x0 * 1.18, y0 * 1.1 + 4, x0 * 1.3 + 3, y0 * 1.3 + 6);
      }
      ctx.stroke();
      // lascas mostrando a polpa branca (lado direito, onde mordem)
      if (k < 0.66) {
        art.ellipse(ctx, 37, -14, 10, 13, '#fffbea', 2.5);
        art.ellipse(ctx, 39, -13, 5, 8, '#f1ead0', 0);
      }
      if (k < 0.33) {
        art.ellipse(ctx, 34, 20, 13, 15, '#fffbea', 2.5);
        art.ellipse(ctx, 37, 21, 7, 9, '#f1ead0', 0);
        art.ellipse(ctx, -36, 26, 8, 9, '#fffbea', 2.5);
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(200,150,90,0.5)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, 32, -2.5, -1.3); ctx.stroke();
      art.circle(ctx, -9, -30, 3.5, '#3b2210', 0); art.circle(ctx, 0, -34, 3.5, '#3b2210', 0); art.circle(ctx, 9, -30, 3.5, '#3b2210', 0);
      // rachaduras
      ctx.strokeStyle = '#2a1608'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
      if (k < 0.66) { ctx.beginPath(); ctx.moveTo(-30, -22); ctx.lineTo(-18, -13); ctx.lineTo(-22, -1); ctx.lineTo(-10, 6); ctx.moveTo(-18, -13); ctx.lineTo(-8, -20); ctx.stroke(); }
      if (k < 0.33) { ctx.beginPath(); ctx.moveTo(30, -2); ctx.lineTo(20, 4); ctx.lineTo(25, 14); ctx.lineTo(13, 24); ctx.moveTo(-4, 42); ctx.lineTo(2, 30); ctx.lineTo(-6, 21); ctx.lineTo(0, 14); ctx.stroke(); }
      var worried = k < 0.33, mid = k < 0.66;
      eyes(ctx, p, -2, -6, 9, 18, -6, 8, { per: 5, lookX: 0.5, sad: worried ? 0.45 : 0, lid: '#7a4c24' });
      if (worried) { art.brow(ctx, -2, -19, 14, 0.35, 4); art.brow(ctx, 18, -18, 12, -0.35, 4); art.mouth(ctx, 8, 18, 14, 'frown'); art.ellipse(ctx, 30, -20, 3, 4.5, '#9fe6ff', 1.5); }
      else if (mid) { art.brow(ctx, -2, -19, 14, -0.1, 4.5); art.brow(ctx, 18, -18, 12, 0.1, 4.5); art.mouth(ctx, 8, 17, 14, 'flat'); }
      else { art.brow(ctx, -2, -19, 14, -0.3, 4.5); art.brow(ctx, 18, -18, 12, 0.3, 4.5); art.mouth(ctx, 8, 16, 14, 'flat'); }
      gloss(ctx, -20, -22, 7, 12, 0.6, 0.25);
      ctx.restore();
    }
  };

  /* =====================================================================
   * 4. Pinha-Mina
   * ===================================================================== */
  var MINE_ARM = 14;
  /** fruta-do-conde (pinha): corpo verde cheio de gomos arredondados. centro 0,0 */
  function sugarApple(ctx, rx, ry, base) {
    base = base || '#7cb342';
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, PI2);
    art.finish(ctx, art.vol(ctx, 0, 0, ry, art.shade(base, -0.25)), 3);
    ctx.save(); ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, PI2); ctx.clip();
    var br = rx * 0.3, r, c;
    for (r = -3; r <= 3; r++) {
      var y = r * br * 1.55, shift = (r % 2 ? br : 0);
      for (c = -3; c <= 3; c++) {
        var x = c * br * 2 + shift;
        var e = Math.sqrt((x * x) / (rx * rx) + (y * y) / (ry * ry));   // 0 centro .. 1 borda
        var bb = br * (1.05 - e * 0.35);
        ctx.beginPath(); ctx.ellipse(x, y, bb, bb * 0.88, 0, 0, PI2);
        art.finish(ctx, art.vol(ctx, x, y, bb, art.shade(base, 0.12 - e * 0.25)), 1.8, '#355a16');
        art.circle(ctx, x - bb * 0.3, y - bb * 0.35, bb * 0.22, 'rgba(255,255,230,0.55)', 0);
      }
    }
    ctx.restore();
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, PI2);
    ctx.lineWidth = 3; ctx.strokeStyle = OUT; ctx.stroke();
  }
  HB.PLANTS.pinha = {
    id: 'pinha', name: 'Pinha-Mina', cost: 25, recharge: 30, startRecharge: 10, hp: 300, cardScale: 1.15,
    desc: 'Uma fruta-do-conde que se enterra e tira um cochilo. Quando acorda, a luzinha pisca: o primeiro zumbi que pisar nela vai pelos ares.',
    stats: 'Dano: 1800 no próprio quadrado · Arma em 14 s',
    special: 'Desarmada, é frágil e pode ser comida',
    shadow: [30, 9],
    init: function (p) { p.data.armT = 0; p.data.armed = false; p.data.popT = 0; },
    update: function (p, dt, g) {
      var d = p.data;
      if (!d.armed) {
        d.armT += dt;
        if (d.armT >= MINE_ARM) {
          d.armed = true; d.popT = 0;
          HB.fx.burst(p.x, p.y - 6, { count: 12, colors: ['#8a5a2a', '#6b4422', '#a8733d'], speed: [80, 200], life: [0.3, 0.6], size: [3, 6], gravity: 600, angle: -PI / 2, spread: 2.2 });
          sfx(g, 'mineArm');
        }
        return;
      }
      d.popT += dt;
      // explode quando um zumbi pisa no quadrado
      var zs = g.zombiesInRow(p.row, p.x - 70, p.x + 90), hit = false, i;
      for (i = 0; i < zs.length; i++) if (zs[i].x - zs[i].w * 0.5 <= p.x + 36) { hit = true; break; }
      if (!hit) return;
      var list = d.list || (d.list = []);
      list.length = 0;
      zs = g.zombiesInRow(p.row, p.x - 80, p.x + 95);
      for (i = 0; i < zs.length; i++) list.push(zs[i]);
      for (i = 0; i < list.length; i++) g.damageZombie(list[i], 1800, { type: 'explosion', source: p, silent: true });
      HB.fx.explosion(p.x + 8, p.y - 24, 80);
      HB.fx.burst(p.x, p.y - 30, { count: 18, colors: ['#9ccc65', '#5a8a2a', '#f3ecc8', '#2a2a1a'], speed: [150, 380], life: [0.5, 0.9], size: [4, 8], gravity: 600, outline: true });
      HB.fx.text(p.x, p.y - 100, 'PUF!', { color: '#ffd84a', size: 40, life: 0.9 });
      sfx(g, 'explode');
      g.removePlant(p, 'self');
    },
    draw: function (ctx, p) {
      var t = p.t, d = p.data, armed = p.preview || d.armed;
      if (!armed) {
        var prog = Math.min(1, (d.armT || 0) / MINE_ARM), breathe = Math.sin(t * 1.6 + p.phase) * 1;
        ctx.save();
        ctx.beginPath(); ctx.rect(-40, -60, 80, 58); ctx.clip();
        ctx.translate(0, -12 - prog * 5 + breathe);
        sugarApple(ctx, 22, 19, '#6fa83a');
        // olhos fechados (dormindo) e boquinha
        art.ellipse(ctx, -7, -5, 6.5, 4.5, '#d8f0b0', 2);
        art.ellipse(ctx, 8, -5, 6, 4.5, '#d8f0b0', 2);
        ctx.strokeStyle = OUT; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(-7, -7, 4.5, 0.35, PI - 0.35); ctx.moveTo(12, -5.5); ctx.arc(8, -7, 4, 0.35, PI - 0.35); ctx.stroke();
        ctx.restore();
        dirt(ctx, 0, 0, 36, 10);
        // "zzz" e anel de progresso até armar
        var zt = (t * 0.6 + p.phase) % 1;
        HB.ui.text(ctx, 'z', 20 + zt * 10, -30 - zt * 20, { size: 13 + zt * 7, color: 'rgba(255,255,255,' + (1 - zt) + ')', stroke: OUT, lw: 3, shadow: false });
        ctx.lineCap = 'round';
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(30,30,10,0.45)'; ctx.beginPath(); ctx.arc(-22, -34, 7, 0, PI2); ctx.stroke();
        ctx.lineWidth = 3.5; ctx.strokeStyle = '#ffd84a'; ctx.beginPath(); ctx.arc(-22, -34, 7, -PI / 2, -PI / 2 + prog * PI2); ctx.stroke();
        return;
      }
      var pop = p.preview ? 1 : Math.min(1, (d.popT || 0) / 0.35);
      var s = HB.util.ease.outBack(pop);
      ctx.save();
      ctx.translate(0, -32 * s);
      ctx.scale(1, 0.7 + 0.3 * s);
      ctx.rotate(Math.sin(t * 2.4 + p.phase) * 0.05);
      // cabinho com luz piscante (detonador)
      art.stem(ctx, 0, -28, 5, -36, 3, -44, 5, '#6b4422');
      art.leaf(ctx, 2, -34, 16, 6, -0.5, P.leaf, 2);
      var on = p.preview || Math.sin(t * 9) > 0;
      if (on) {
        ctx.fillStyle = art.rad(ctx, 3, -48, 2, 20, 'rgba(255,60,40,0.7)', 'rgba(255,60,40,0)');
        ctx.beginPath(); ctx.arc(3, -48, 20, 0, PI2); ctx.fill();
      }
      art.circle(ctx, 3, -48, 6.5, on ? art.vol(ctx, 3, -48, 6.5, '#ff3a2a') : '#7a2a22', 2.5);
      if (on) art.circle(ctx, 1, -50, 2.2, '#fff', 0);
      sugarApple(ctx, 28, 30, '#8bc34a');
      eyes(ctx, p, -5, -4, 8.5, 12, -4, 7.5, { blink: 0, sad: 0, lookX: 0.5 });
      art.brow(ctx, -5, -16, 11, 0.3, 4); art.brow(ctx, 12, -15, 10, -0.3, 4);
      art.mouth(ctx, 4, 9, 14, 'grin');
      ctx.restore();
      dirt(ctx, 0, 0, 36, 9);
    }
  };

  /* =====================================================================
   * 5. Hortelã-Gélida
   * ===================================================================== */
  var MINT = '#3fbf8a';
  HB.PLANTS.hortela = {
    id: 'hortela', name: 'Hortelã-Gélida', cost: 175, recharge: 7.5, hp: 300,
    desc: 'Tão refrescante que congela. Seus cristais de gelo deixam os zumbis lentos — andando e mastigando.',
    stats: 'Dano: 20 · Lentidão 50% por 10 s · Cadência: 1,4 s',
    special: 'O escudo frontal bloqueia o gelo',
    init: function (p, g) { p.data.cd = firstDelay(g); },
    update: function (p, dt, g) {
      if (readyToFire(p, dt, g, 1.4)) {
        p.kick = 1;
        g.shoot({ x: p.x + 40, y: p.y - 60, row: p.row, damage: 20, sprite: 'mintIce', slow: 10, slowFactor: 0.5, speed: 480, r: 9, source: p, color: '#bff0ff' });
        sfx(g, 'shootIce');
      }
    },
    draw: function (ctx, p) {
      var t = p.t, k = p.kick || 0, i;
      serrLeaf(ctx, -2, -4, 34, 10, -2.75, MINT, 6, 2.5, 0.13);
      serrLeaf(ctx, 2, -4, 32, 10, -0.4, '#2fa070', 6, 2.5, 0.13);
      art.stem(ctx, 0, -2, -4, -22, -2, -38, 8, '#2f9a6a');
      ctx.save();
      ctx.translate(-2 - k * 5, -62);
      ctx.rotate(Math.sin(t * 2 + p.phase) * 0.04 - k * 0.05);
      ctx.scale(1 + k * 0.05, 1 - k * 0.04);
      // folhas de hortelã formando a "cabeleira"
      serrLeaf(ctx, -6, -8, 36, 13, -2.1, '#2fa070', 6, 2.5, 0.13);
      serrLeaf(ctx, 0, -12, 34, 12, -1.5, MINT, 6, 2.5, 0.13);
      serrLeaf(ctx, 6, -8, 32, 12, -0.85, '#2fa070', 6, 2.5, 0.13);
      serrLeaf(ctx, -10, 6, 30, 11, 2.7, '#2fa070', 5, 2.5, 0.13);
      // cabeça
      art.circle(ctx, 0, 0, 25, art.vol(ctx, 0, 0, 25, '#8ae8c8'), 3);
      // geada
      ctx.save(); ctx.beginPath(); ctx.arc(0, 0, 25, 0, PI2); ctx.clip();
      art.ellipse(ctx, -4, -24, 24, 9, 'rgba(235,252,255,0.85)', 0);
      ctx.restore();
      // cristais de gelo (coroa)
      var cs = [[-12, -24, 0.4, 9], [0, -30, 0, 12], [12, -24, -0.4, 9]];
      for (i = 0; i < 3; i++) {
        var c = cs[i], h = c[3] * (1 + Math.sin(t * 3 + i) * 0.05);
        ctx.save(); ctx.translate(c[0], c[1]); ctx.rotate(-c[2]);
        art.poly(ctx, [0, -h, h * 0.42, 0, 0, h * 0.45, -h * 0.42, 0], art.lin(ctx, 0, -h, 0, h, '#ffffff', '#9fe6ff', '#4ab0e8'), 2.2);
        ctx.restore();
      }
      // cano (boca soprando)
      var puff = k > 0.4 ? 1 : 0;
      art.ellipse(ctx, 24 + k * 3, 6, 9 + puff * 2, 8 + puff * 2, art.vol(ctx, 24, 6, 9, '#6fd8b0'), 3);
      art.ellipse(ctx, 27 + k * 3, 6, 4.5, 5, '#1f4a3a', 0);
      if (k > 0.55) art.circle(ctx, 40, 6, 5 + (1 - k) * 8, 'rgba(220,250,255,' + k * 0.8 + ')', 0);
      eyes(ctx, p, -4, -6, 7.5, 10, -6, 6.5, { lid: '#8ae8c8', iris: '#7fd6ff' });
      art.brow(ctx, -4, -16, 9, 0.2, 3); art.brow(ctx, 10, -16, 8, -0.2, 3);
      art.blush(ctx, -12, 6, 4);
      ctx.restore();
      // flocos orbitando
      for (i = 0; i < 3; i++) {
        var a = t * 1.6 + i * 2.1 + p.phase;
        art.sparkle(ctx, -2 + Math.cos(a) * 34, -62 + Math.sin(a) * 14, 4 + Math.sin(t * 4 + i) * 1.5, 'rgba(225,250,255,0.95)');
      }
    }
  };

  /* =====================================================================
   * 6. Cardo-Espinhoso (rasteiro)
   * ===================================================================== */
  HB.PLANTS.cardo = {
    id: 'cardo', name: 'Cardo-Espinhoso', cost: 100, recharge: 7.5, hp: 300, ground: true, noBob: true,
    desc: 'Um tapete de espinhos escondido na grama. Os zumbis passam por cima… e se arrependem a cada passo.',
    stats: 'Dano: 20 por segundo em quem estiver em cima',
    special: 'Não é comido · Ignora escudos · O Brutamontes o esmaga',
    shadow: [46, 10], cardScale: 1.25,
    bounds: { x: -64, y: -78, w: 128, h: 92 },
    init: function (p) { p.data.tick = 0.5; p.data.jab = 0; p.data.list = []; },
    update: function (p, dt, g) {
      var d = p.data;
      decay(d, 'jab', dt, 3);
      d.tick -= dt;
      if (d.tick > 0) return;
      var zs = g.zombiesInRow(p.row, p.x - 62, p.x + 62), list = d.list, i;
      if (!zs.length) { d.tick = 0; return; }
      list.length = 0;
      for (i = 0; i < zs.length; i++) list.push(zs[i]);
      d.tick = 1;
      d.jab = 1;
      for (i = 0; i < list.length; i++) g.damageZombie(list[i], 20, { type: 'ground', source: p, silent: i > 0 });
      HB.fx.burst(p.x, p.y - 8, { count: 5, color: '#f3ecc8', shape: 'spark', speed: [80, 180], life: [0.15, 0.3], angle: -PI / 2, spread: 1.4, gravity: 0 });
    },
    draw: function (ctx, p) {
      var t = p.t, j = p.data.jab || 0, i;
      // roseta achatada (perspectiva)
      ctx.save(); ctx.scale(1, 0.42);
      var angs = [-3.0, -2.55, -2.05, -1.1, -0.6, -0.15, 2.5, 0.65];
      for (i = 0; i < angs.length; i++) serrLeaf(ctx, 0, -10, 52, 13, angs[i], i % 2 ? '#3f8a3a' : '#2f7a34', 6, 2.5, 0.4);
      ctx.restore();
      // espinhos
      var xs = [-46, -34, -22, -10, 4, 18, 30, 42, -40, 36, -16, 12];
      for (i = 0; i < xs.length; i++) {
        var back = i >= 8, h = (back ? 12 : 16) + j * 10 + Math.sin(t * 2 + i) * 0.8, x = xs[i], y = back ? -10 : -3;
        art.poly(ctx, [x - 4.5, y, x + 0.5, y - h, x + 4.5, y], art.lin(ctx, 0, y - h, 0, y, '#ffffff', '#e8dcae'), 2.2);
      }
      // flor de cardo central com rosto
      var bob = Math.sin(t * 2.2 + p.phase) * 1.5 - j * 4;
      ctx.save(); ctx.translate(0, -20 + bob); ctx.scale(1.18, 1.18);
      // tufo roxo
      for (i = -4; i <= 4; i++) {
        var a = -PI / 2 + i * 0.22;
        art.stem(ctx, 0, -12, Math.cos(a) * 15, -12 + Math.sin(a) * 12, Math.cos(a) * 30, -12 + Math.sin(a) * 24, 4, i % 2 ? '#b65ad8' : '#d07ae8', 1.5);
      }
      art.ellipse(ctx, 0, -14, 15, 6, '#9a3ac8', 2);
      // bulbo espinhoso
      art.ellipse(ctx, 0, 0, 19, 15, art.vol(ctx, 0, 0, 17, '#5fae4a'), 3);
      ctx.strokeStyle = 'rgba(30,70,20,0.55)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (i = -2; i <= 2; i++) { ctx.moveTo(i * 7 - 6, -12); ctx.lineTo(i * 7 + 6, 12); ctx.moveTo(i * 7 + 6, -12); ctx.lineTo(i * 7 - 6, 12); }
      ctx.save(); ctx.beginPath(); ctx.ellipse(0, 0, 18, 14, 0, 0, PI2); ctx.clip(); ctx.beginPath();
      for (i = -2; i <= 2; i++) { ctx.moveTo(i * 7 - 6, -12); ctx.lineTo(i * 7 + 6, 12); ctx.moveTo(i * 7 + 6, -12); ctx.lineTo(i * 7 - 6, 12); }
      ctx.stroke(); ctx.restore();
      eyes(ctx, p, -2, 0, 5.5, 9, 0, 5, { angry: 0.35, lid: '#5fae4a', sad: 0 });
      art.poly(ctx, [-20, 4, -27, 0, -19, -2], '#f3ecc8', 1.5);
      art.poly(ctx, [19, 4, 27, 0, 19, -2], '#f3ecc8', 1.5);
      ctx.restore();
    }
  };

  /* =====================================================================
   * 8. Romã-Bomba (instantânea)
   * ===================================================================== */
  var ROMA_FUSE = 1;
  HB.PLANTS.roma = {
    id: 'roma', name: 'Romã-Bomba', cost: 150, recharge: 50, startRecharge: 20, instant: true,
    desc: 'Cheia de sementes e de raiva. Incha, treme e explode, varrendo tudo num quadrado 3×3.',
    stats: 'Dano: 1800 em 3×3 · Explode em 1 s',
    special: 'Instantânea · Destrói lápides',
    shadow: [32, 10],
    bounds: { x: -70, y: -140, w: 140, h: 158 },
    init: function (p, g) { p.data.fuse = ROMA_FUSE; p.data.sparkT = 0; sfx(g, 'fuse'); },
    update: function (p, dt, g) {
      var d = p.data;
      d.fuse -= dt;
      d.sparkT -= dt;
      if (d.sparkT <= 0) {
        d.sparkT = 0.08;
        HB.fx.burst(p.x + 2, p.y - 82 - (1 - d.fuse) * 10, { count: 2, colors: ['#ffef7a', '#ffae2e'], shape: 'spark', speed: [60, 160], life: [0.15, 0.35], angle: -PI / 2, spread: 1.6, gravity: 200 });
      }
      if (d.fuse <= 0) {
        g.explodeTiles(p.row, p.col, 1, 1800, { source: p });
        HB.fx.burst(p.x, p.y - 40, { count: 26, colors: ['#ff2a4a', '#c4102a', '#ff7a8a', '#ffd0d8'], speed: [150, 420], life: [0.5, 1.0], size: [4, 7], gravity: 700, outline: true });
        HB.fx.text(p.x, p.y - 120, 'BUM!', { color: '#ff6a5a', size: 48, life: 1 });
        g.removePlant(p, 'self');
      }
    },
    draw: function (ctx, p) {
      var t = p.t, fuse = p.data.fuse === undefined ? ROMA_FUSE : p.data.fuse;
      var prog = p.preview ? 0 : HB.util.clamp(1 - fuse / ROMA_FUSE, 0, 1);
      var s = 1 + prog * prog * 0.38;
      var shake = prog * 3.5;
      ctx.save();
      ctx.translate(Math.sin(t * 61) * shake, -36 * s + Math.cos(t * 47) * shake * 0.6);
      ctx.scale(s, s);
      var hot = prog > 0.45 && Math.sin(t * 34) > 0;
      if (prog > 0) {
        ctx.fillStyle = art.rad(ctx, 0, 0, 20, 60, 'rgba(255,200,80,' + (0.45 * prog) + ')', 'rgba(255,120,40,0)');
        ctx.beginPath(); ctx.arc(0, 0, 60, 0, PI2); ctx.fill();
      }
      // coroa (cálice)
      var crown = '#a8162a';
      art.poly(ctx, [-12, -26, -16, -42, -7, -34, -3, -46, 3, -34, 9, -46, 11, -33, 18, -40, 13, -25], art.lin(ctx, 0, -46, 0, -25, '#e8485a', crown), 2.5);
      // corpo
      ctx.beginPath(); ctx.ellipse(0, 0, 32, 30, 0, 0, PI2);
      art.finish(ctx, art.vol(ctx, 0, 0, 32, hot ? '#ff6a5a' : '#d8283a'), 3);
      // costura sutil
      ctx.strokeStyle = 'rgba(120,10,20,0.35)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-4, -28); ctx.quadraticCurveTo(-14, 0, -6, 28); ctx.stroke();
      gloss(ctx, -14, -14, 7, 11, 0.6, 0.55);
      art.circle(ctx, -20, -2, 2.5, 'rgba(255,255,255,0.6)', 0);
      eyes(ctx, p, -3, -4, 8, 13, -4, 7, { blink: 0, sad: 0, angry: 0.45, lid: hot ? '#ff6a5a' : '#d8283a' });
      art.brow(ctx, -3, -14, 12, 0.45, 4); art.brow(ctx, 13, -13, 10, -0.45, 4);
      art.mouth(ctx, 6, 10, 15 + prog * 4, 'grin');
      ctx.restore();
    }
  };

  /* =====================================================================
   * 9. Dioneia-Voraz
   * ===================================================================== */
  var DIONEIA_RANGE = 146, DIONEIA_CHEW = 40;
  function isBig(z) { return !!(z.boss || z.def.boss || z.def.noEat || z.id === 'brutamontes' || z.id === 'reimomo'); }
  function dioneiaTarget(p, g) {
    var zs = g.zombiesInRow(p.row, p.x - 30, p.x + DIONEIA_RANGE), best = null;
    for (var i = 0; i < zs.length; i++) if (!best || zs[i].x < best.x) best = zs[i];
    return best;
  }
  /** mandíbula: dobradiça em 0,0, ponta em (len,0); dir -1 = de cima, 1 = de baixo */
  function jaw(ctx, len, h, dir, t) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.2, dir * h * 1.3, len * 0.85, dir * h * 1.15, len, 0);
    ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, dir * h, 0, 0, '#4cae3a', '#8fdc5a'), 3);
    // interior rosado na borda
    ctx.beginPath(); ctx.moveTo(4, 0);
    ctx.bezierCurveTo(len * 0.25, dir * h * 0.5, len * 0.8, dir * h * 0.45, len - 2, 0);
    ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, dir * h * 0.5, 0, 0, '#e8476a', '#ff9ab0'), 0);
    // cílios / dentes
    for (var i = 1; i <= 6; i++) {
      var x = len * (i / 7);
      art.poly(ctx, [x - 3, 0, x + 1, -dir * (8 + (i % 2) * 3), x + 3, 0], '#fffbe8', 1.6);
    }
  }
  HB.PLANTS.dioneia = {
    id: 'dioneia', name: 'Dioneia-Voraz', cost: 150, recharge: 7.5, hp: 300,
    desc: 'Engole um zumbi inteiro de uma bocada só! Depois precisa de um bom tempo para mastigar, e fica indefesa.',
    stats: 'Devora o zumbi à frente (~1,3 quadrado) · Mastiga por 40 s',
    special: 'Contra Brutamontes e chefes: mordida de 400', cardScale: 0.92,
    bounds: { x: -60, y: -140, w: 170, h: 158 },
    init: function (p) { p.data.state = 'idle'; p.data.st = 0; },
    update: function (p, dt, g) {
      var d = p.data, z;
      d.st -= dt;
      if (d.state === 'idle') {
        if (d.st > 0) return;
        if (dioneiaTarget(p, g)) { d.state = 'lunge'; d.st = 0.32; sfx(g, 'select', { pitch: 0.6 }); }
      } else if (d.state === 'lunge') {
        if (d.st > 0) return;
        z = dioneiaTarget(p, g);
        if (!z) { d.state = 'idle'; d.st = 0.2; return; }
        if (isBig(z)) {
          g.damageZombie(z, 400, { type: 'bite', ignoreShield: true, source: p });
          d.state = 'gnaw'; d.st = 4;
          sfx(g, 'chomp', { pitch: 0.7 });
        } else {
          HB.fx.burst(z.x - 10, z.y - 70, { count: 14, colors: ['#9bb87a', '#6f8f55', '#5a5f7a', '#ece6d2'], shape: 'square', speed: [100, 260], life: [0.4, 0.8], size: [4, 8], gravity: 600, outline: true });
          g.killZombie(z, { kind: 'vanish', source: p });
          d.state = 'chew'; d.st = DIONEIA_CHEW;
          sfx(g, 'gulp');
        }
      } else if (d.st <= 0) {
        if (d.state === 'chew') {
          sfx(g, 'burp');
          HB.fx.smoke(p.x + 30, p.y - 80, { count: 3, radius: 10, color: 'rgba(170,210,120,0.6)' });
          HB.fx.text(p.x + 20, p.y - 110, 'arrr!', { color: '#c8f08a', size: 24, life: 0.8 });
        }
        d.state = 'idle'; d.st = 0.3;
      }
    },
    draw: function (ctx, p) {
      var t = p.t, d = p.data, st = d.state || 'idle', i;
      baseLeaves(ctx, P.leafDark, P.leaf, 36);
      art.leaf(ctx, -4, -10, 26, 9, -2.3, P.leafLight);
      var hx = 8, hy = -74, rot = Math.sin(t * 1.7 + p.phase) * 0.06, open = 0.42 + Math.sin(t * 2.4 + p.phase) * 0.08;
      var lungeK = 0;
      if (st === 'lunge') { lungeK = 1 - Math.max(0, d.st) / 0.32; hx = 8 + lungeK * 40; hy = -74 + lungeK * 16; rot = 0.25 * lungeK; open = 0.42 + lungeK * 0.7; }
      if (st === 'gnaw') { open = 0.25 + Math.abs(Math.sin(t * 7)) * 0.3; rot = Math.sin(t * 7) * 0.08; }
      art.stem(ctx, 0, -2, -12, -40, hx - 22, hy + 8, 9, P.stem);
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(rot);
      if (st === 'chew') {
        var m = Math.sin(t * 8), sq = 1 + m * 0.07;
        ctx.scale(1 / sq, sq);
        // cabeça fechada e estufada
        ctx.beginPath(); ctx.ellipse(6, 0, 40, 27, 0, 0, PI2);
        art.finish(ctx, art.vol(ctx, 6, -4, 34, '#5cbc44'), 3);
        // bochechas
        art.circle(ctx, 30, 8, 12 + m * 2, art.vol(ctx, 30, 8, 12, '#79d055'), 2.5);
        art.blush(ctx, 30, 10, 6);
        // costura com dentes trançados
        ctx.strokeStyle = OUT; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-30, 4); ctx.quadraticCurveTo(6, 14, 44, 4); ctx.stroke();
        for (i = 0; i < 6; i++) { var x = -22 + i * 12; art.poly(ctx, [x - 3, 6 + i * 0.6, x, -2 + (i % 2) * 14, x + 3, 6 + i * 0.6], '#fffbe8', 1.4); }
        // olhos felizes ^^
        ctx.strokeStyle = OUT; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(2, -8, 6, PI + 0.3, -0.3); ctx.stroke();
        ctx.beginPath(); ctx.arc(20, -8, 5, PI + 0.3, -0.3); ctx.stroke();
        // pé de zumbi (sapato + meia) ainda saindo da boca no começo da mastigação
        if (d.st > DIONEIA_CHEW - 10) {
          var wig = Math.sin(t * 10) * 0.25;
          ctx.save(); ctx.translate(38, 8); ctx.rotate(0.35 + wig);
          art.rrect(ctx, -2, -5, 14, 10, 3, '#e8e2cf', 2.2);
          ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(3, -5); ctx.lineTo(3, 5); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(10, -7); ctx.lineTo(24, -7); ctx.quadraticCurveTo(30, -6, 30, 1); ctx.lineTo(30, 6); ctx.lineTo(10, 6); ctx.closePath();
          art.finish(ctx, art.lin(ctx, 0, -7, 0, 6, '#6a4a32', '#3a2414'), 2.5);
          ctx.restore();
        }
      } else {
        var a = open;
        ctx.translate(-26, 0);
        // cavidade
        ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(-a / 2) * 54, Math.sin(-a / 2) * 54);
        ctx.lineTo(Math.cos(a / 2) * 54, Math.sin(a / 2) * 54);
        ctx.closePath(); art.finish(ctx, '#6a1428', 0);
        // mandíbula de baixo
        ctx.save(); ctx.rotate(a / 2); jaw(ctx, 56, 20, 1, t); ctx.restore();
        // língua
        if (a > 0.5) { ctx.save(); ctx.rotate(a * 0.35); art.ellipse(ctx, 30, 4, 12, 4, '#ff6a8a', 1.5); ctx.restore(); }
        // mandíbula de cima + olhos
        ctx.save(); ctx.rotate(-a / 2);
        jaw(ctx, 58, 24, -1, t);
        var angry = st !== 'idle' ? 0.5 : 0;
        eyes(ctx, p, 22, -20, 7.5, 37, -18, 6.5, { lid: '#4cae3a', angry: angry, sad: angry ? 0 : hurt(p) });
        if (st === 'lunge') { art.brow(ctx, 22, -30, 11, 0.4, 3.5); art.brow(ctx, 37, -27, 9, -0.4, 3.5); }
        // pintinhas
        art.circle(ctx, 10, -12, 2, 'rgba(255,255,255,0.4)', 0); art.circle(ctx, 48, -10, 1.6, 'rgba(255,255,255,0.4)', 0);
        ctx.restore();
        // baba
        if (st === 'idle' && Math.sin(t * 0.9 + p.phase) > 0.6) {
          var dk = (Math.sin(t * 0.9 + p.phase) - 0.6) / 0.4;
          art.ellipse(ctx, 40, 10 + dk * 8, 2.5, 3 + dk * 4, 'rgba(200,240,255,0.8)', 1.2);
        }
        if (st === 'gnaw') { art.ellipse(ctx, 60, -28, 3, 4.5, '#9fe6ff', 1.5); }
      }
      ctx.restore();
    }
  };

  /* =====================================================================
   * 10. Bambu-Lanceiro
   * ===================================================================== */
  var BAMBU_RATE = 2.2;
  function bambooSeg(ctx, x, y, w, h, c) {
    art.rrect(ctx, x - w / 2, y - h, w, h, 6, art.lin(ctx, x - w / 2, 0, x + w / 2, 0, art.shade(c, 0.35), c, art.shade(c, -0.25)), 3);
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(x - w / 2 + 4, y - h + 5, 3, h - 10);
  }
  function bambooNode(ctx, x, y, w) { art.rrect(ctx, x - w / 2 - 2, y - 3.5, w + 4, 7, 3.5, art.lin(ctx, 0, y - 3, 0, y + 3, '#c8e07a', '#6f9a2a'), 2.5); }
  HB.PLANTS.bambu = {
    id: 'bambu', name: 'Bambu-Lanceiro', cost: 175, recharge: 7.5, hp: 300,
    desc: 'Guerreiro disciplinado que arremessa lanças afiadas capazes de atravessar a fila inteira de zumbis.',
    stats: 'Dano: 30 em cada zumbi da linha · Cadência: 2,2 s',
    special: 'Atravessa tudo · Ignora escudo frontal',
    init: function (p, g) { p.data.cd = firstDelay(g); },
    update: function (p, dt, g) {
      if (readyToFire(p, dt, g, BAMBU_RATE)) {
        p.kick = 1;
        g.shoot({ x: p.x + 34, y: p.y - 56, row: p.row, damage: 30, sprite: 'bambooSpear', pierce: true, ignoreShield: true, speed: 620, r: 12, source: p, color: '#d9f29a' });
        sfx(g, 'spear');
      }
    },
    draw: function (ctx, p) {
      var t = p.t, k = p.kick || 0, cd = p.data.cd === undefined ? 0 : p.data.cd;
      var loaded = p.preview || cd < BAMBU_RATE - 0.7, reload = loaded ? Math.min(1, (BAMBU_RATE - 0.7 - cd) / 0.25 + (p.preview ? 1 : 0)) : 0;
      var lean = Math.sin(t * 1.8 + p.phase) * 0.03 + (k > 0.6 ? -0.12 * (k - 0.6) / 0.4 : 0.14 * k);
      art.leaf(ctx, -2, -4, 28, 8, -2.85, '#6f9a2a');
      art.leaf(ctx, 2, -4, 26, 8, -0.3, '#8bc43a');
      ctx.save();
      ctx.rotate(lean);
      var C = '#8cc63f';
      bambooSeg(ctx, 0, 0, 22, 34, C);
      bambooSeg(ctx, 0, -34, 24, 30, C);
      bambooSeg(ctx, 0, -64, 28, 40, art.shade(C, 0.05));
      bambooNode(ctx, 0, -34, 22); bambooNode(ctx, 0, -64, 24);
      // topo cortado em bisel
      art.poly(ctx, [-14, -104, 14, -110, 14, -100, -14, -98], art.lin(ctx, 0, -110, 0, -98, '#d8ee9a', '#7fa83a'), 2.5);
      art.ellipse(ctx, 0, -104, 10, 3, '#3f5a1a', 0, -0.2);
      // folhinhas
      art.leaf(ctx, -10, -36, 24, 6, -2.6 + Math.sin(t * 2) * 0.08, '#5faa2a');
      art.leaf(ctx, 10, -66, 22, 6, -0.6 + Math.sin(t * 2.3) * 0.08, '#5faa2a');
      // faixa na cabeça (bandana)
      art.rrect(ctx, -15, -97, 30, 8, 3, art.lin(ctx, 0, -97, 0, -89, '#ff5a4a', '#c0262a'), 2.5);
      var fl = Math.sin(t * 5 + p.phase) * 3;
      art.poly(ctx, [-14, -94, -30, -98 + fl, -27, -90 + fl], '#e8473a', 2.2);
      art.poly(ctx, [-14, -92, -28, -86 - fl, -22, -82 - fl], '#c0262a', 2.2);
      // rosto
      eyes(ctx, p, -1, -78, 6.5, 10, -78, 6, { lid: C, angry: k > 0 ? 0.3 : 0.15 });
      art.brow(ctx, -1, -86, 9, 0.35, 3.5); art.brow(ctx, 10, -86, 8, -0.35, 3.5);
      art.mouth(ctx, 5, -68, 8, k > 0.5 ? 'o' : 'flat');
      // lança no ombro (quando carregada)
      if (loaded) {
        ctx.save();
        ctx.translate(-6 - (1 - reload) * 10, -52);
        ctx.rotate(-0.12);
        ctx.globalAlpha *= reload;
        SP.bambooSpear(ctx);
        ctx.restore();
      }
      // braço-folha segurando
      art.leaf(ctx, 8, -46, 20, 7, loaded ? -0.15 : 0.5 + k * 0.5, '#5faa2a', 2.5, true);
      ctx.restore();
    }
  };

  /* =====================================================================
   * 11. Babosa-Curandeira
   * ===================================================================== */
  function aloeLeaf(ctx, x, y, len, wid, ang, fill) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, -wid);
    ctx.quadraticCurveTo(len * 0.6, -wid * 0.8, len, 0);
    ctx.quadraticCurveTo(len * 0.6, wid * 0.9, 0, wid);
    ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, -wid, 0, wid, art.shade(fill, 0.35), fill, art.shade(fill, -0.25)), 2.6);
    // dentinhos na borda
    for (var i = 1; i <= 4; i++) {
      var tx = len * (i / 5.2), ty = -wid * (1 - i / 5.2) * 0.95 - 0.5;
      art.poly(ctx, [tx - 2, ty + 0.5, tx + 1, ty - 3.5, tx + 2.5, ty + 1.2], '#e8f5d0', 1.2);
    }
    // pintas brancas
    ctx.fillStyle = 'rgba(240,255,240,0.75)';
    ctx.beginPath(); ctx.ellipse(len * 0.3, -wid * 0.15, 2.4, 1.4, 0, 0, PI2); ctx.ellipse(len * 0.5, wid * 0.2, 2, 1.2, 0, 0, PI2); ctx.ellipse(len * 0.68, -wid * 0.05, 1.6, 1, 0, 0, PI2); ctx.fill();
    ctx.restore();
  }
  HB.PLANTS.babosa = {
    id: 'babosa', name: 'Babosa-Curandeira', cost: 125, recharge: 20, hp: 400,
    desc: 'Enfermeira dedicada da horta. Seu gel fresquinho fecha mordidas e rachaduras das plantas vizinhas.',
    stats: 'Cura 60 de vida a cada 2 s · 8 casas vizinhas',
    special: 'Não cura a si mesma',
    init: function (p) { p.data.tick = 2; p.data.glow = 0; p.data.nb = []; },
    update: function (p, dt, g) {
      var d = p.data;
      decay(d, 'glow', dt, 1.4);
      d.tick -= dt;
      if (d.tick > 0) return;
      d.tick = 2;
      var nb = g.neighbors(p.row, p.col, d.nb), healed = 0;
      for (var i = 0; i < nb.length; i++) {
        var q = nb[i];
        if (q.def.instant) continue;
        var h = g.healPlant(q, 60);
        if (h > 0) {
          healed++;
          HB.fx.burst(q.x, q.y - 50, { count: 5, colors: ['#9dff8a', '#e6ffd8'], shape: 'star', speed: [30, 90], life: [0.4, 0.7], size: [4, 7], gravity: -60 });
          HB.fx.text(q.x + 14, q.y - 92, '+' + Math.round(h), { color: '#9dff8a', size: 20, life: 0.8, vy: -40 });
        }
      }
      if (healed) {
        d.glow = 1; p.kick = 0.8;
        HB.fx.ring(p.x, p.y - 10, { radius: 120, color: '#9dff8a', life: 0.55, width: 6 });
        sfx(g, 'heal');
      }
    },
    draw: function (ctx, p) {
      var t = p.t, glow = p.data.glow || 0, sw = Math.sin(t * 1.6 + p.phase) * 0.04, i;
      var GL = '#6cbf74';
      if (glow > 0) {
        ctx.fillStyle = art.rad(ctx, 0, -40, 10, 70, 'rgba(160,255,150,' + (0.45 * glow) + ')', 'rgba(160,255,150,0)');
        ctx.beginPath(); ctx.arc(0, -40, 70, 0, PI2); ctx.fill();
      }
      // folhas de trás
      var back = [[-2.55, 56], [-2.05, 64], [-1.55, 70], [-1.05, 64], [-0.6, 56]];
      for (i = 0; i < back.length; i++) aloeLeaf(ctx, (i - 2) * 3, -10, back[i][1], 10, back[i][0] + sw * (i - 2), i % 2 ? art.shade(GL, -0.12) : GL);
      // gota de gel na ponta da folha central
      var gy = -80 + ((t * 0.5 + p.phase) % 1) * 6;
      art.dewDrop(ctx, 2, gy, 4.5, t, false);
      // corpo central
      ctx.beginPath(); ctx.ellipse(0, -26, 26, 24, 0, 0, PI2);
      art.finish(ctx, art.vol(ctx, 0, -26, 26, '#8fd88a'), 3);
      // touquinha de enfermeira
      ctx.save(); ctx.translate(0, -50); ctx.rotate(-0.08);
      ctx.beginPath(); ctx.moveTo(-15, 4); ctx.lineTo(-12, -9); ctx.quadraticCurveTo(0, -14, 12, -9); ctx.lineTo(15, 4); ctx.quadraticCurveTo(0, 0, -15, 4); ctx.closePath();
      art.finish(ctx, art.lin(ctx, 0, -12, 0, 4, '#ffffff', '#dfe8ee'), 2.5);
      art.rrect(ctx, -2, -9, 4, 10, 1, '#e8473a', 0); art.rrect(ctx, -5, -6, 10, 4, 1, '#e8473a', 0);
      ctx.restore();
      eyes(ctx, p, -7, -28, 6, 7, -28, 6, { lookX: 0.35, lid: '#8fd88a' });
      art.mouth(ctx, 0, -14, 10, hurt(p) ? 'frown' : 'smile');
      art.blush(ctx, -15, -18, 4); art.blush(ctx, 15, -18, 4);
      // folhas da frente
      aloeLeaf(ctx, -10, -6, 44, 9, -2.85 - sw, art.shade(GL, 0.05));
      aloeLeaf(ctx, 10, -6, 44, 9, -0.29 + sw, art.shade(GL, 0.05));
      if (glow > 0.2) { art.sparkle(ctx, -24, -66, 8 * glow, '#ffffff'); art.sparkle(ctx, 26, -58, 6 * glow, '#ffffff'); }
    }
  };

  /* =====================================================================
   * 12. Abacaxi-Catapulta
   * ===================================================================== */
  var ABACAXI_RATE = 3;
  var ARM_REST = -2.45, ARM_THROW = -0.45;
  HB.PLANTS.abacaxi = {
    id: 'abacaxi', name: 'Abacaxi-Catapulta', cost: 200, recharge: 7.5, hp: 300,
    desc: 'Com a coroa transformada em catapulta, arremessa pedaços suculentos por cima de escudos e obstáculos.',
    stats: 'Dano: 55 + 20 de respingo (raio ~70) · Cadência: 3 s',
    special: 'Tiro em arco: passa por cima de escudos · Guarda-chuva bloqueia', cardScale: 0.92,
    bounds: { x: -70, y: -150, w: 140, h: 168 },
    init: function (p, g) { p.data.cd = firstDelay(g); p.data.throwT = 9; },
    update: function (p, dt, g) {
      var d = p.data;
      d.throwT += dt;
      d.cd -= dt;
      if (d.cd > 0) return;
      d.cd = 0;
      var z = g.firstZombieInRow(p.row, p.x);
      if (!z) return;
      d.cd = ABACAXI_RATE; d.throwT = 0; p.kick = 0.6;
      g.shoot({ kind: 'lobbed', x: p.x + 18, y: p.y - 118, target: z, damage: 55, splash: { radius: 70, damage: 20 },
        sprite: 'pineChunk', r: 10, flight: 0.85 + Math.min(0.35, (z.x - p.x) / 2400), arc: 150, spin: 7, source: p, color: '#ffd84a' });
      sfx(g, 'lob');
    },
    draw: function (ctx, p) {
      var t = p.t, d = p.data, tt = d.throwT === undefined ? 9 : d.throwT, k = p.kick || 0, i;
      var cd = d.cd === undefined ? 0 : d.cd;
      // ângulo do braço: dispara rápido para frente, volta devagar
      var arm;
      if (tt < 0.14) arm = HB.util.lerp(ARM_REST, ARM_THROW, HB.util.ease.outQuad(tt / 0.14));
      else if (tt < 0.5) arm = ARM_THROW;
      else arm = HB.util.lerp(ARM_THROW, ARM_REST, HB.util.ease.inOutSine(Math.min(1, (tt - 0.5) / 0.9)));
      var loaded = p.preview || (tt > 1.2 && cd < ABACAXI_RATE - 1.2) || tt > 1.6;
      art.leaf(ctx, -2, -4, 30, 9, -2.8, P.leafDark);
      art.leaf(ctx, 2, -4, 28, 9, -0.3, P.leaf);
      ctx.save();
      ctx.translate(0, -40);
      ctx.scale(1 + k * 0.05, 1 - k * 0.05);
      // coroa
      var crown = [[-1.95, 30], [-1.75, 38], [-1.55, 44], [-1.35, 38], [-1.15, 30], [-2.3, 22], [-0.8, 22]];
      for (i = 0; i < crown.length; i++) art.leaf(ctx, 0, -32, crown[i][1], 6.5, crown[i][0] + Math.sin(t * 2 + i) * 0.04, i % 2 ? '#2f8a4a' : '#3fa65a', 2.5, true);
      // corpo
      ctx.beginPath(); ctx.ellipse(0, 0, 29, 36, 0, 0, PI2);
      art.finish(ctx, art.vol(ctx, 0, 0, 36, '#f6b52a'), 3);
      ctx.save(); ctx.beginPath(); ctx.ellipse(0, 0, 29, 36, 0, 0, PI2); ctx.clip();
      ctx.strokeStyle = 'rgba(150,80,10,0.55)'; ctx.lineWidth = 2;
      ctx.beginPath();
      for (i = -6; i <= 6; i++) { ctx.moveTo(i * 11 - 40, -40); ctx.lineTo(i * 11 + 40, 40); ctx.moveTo(i * 11 + 40, -40); ctx.lineTo(i * 11 - 40, 40); }
      ctx.stroke();
      ctx.fillStyle = 'rgba(120,60,10,0.6)';
      ctx.beginPath();
      for (var r = -4; r <= 4; r++) for (var c = -3; c <= 3; c++) { var x = c * 11 + (r % 2 ? 5.5 : 0), y = r * 11; ctx.moveTo(x + 1.8, y); ctx.arc(x, y, 1.8, 0, PI2); }
      ctx.fill();
      ctx.restore();
      gloss(ctx, -13, -16, 6, 11, 0.5, 0.45);
      eyes(ctx, p, -2, -6, 8, 14, -6, 7, { lid: '#f6b52a' });
      art.brow(ctx, -2, -17, 11, 0.2, 3.5); art.brow(ctx, 14, -16, 9, -0.2, 3.5);
      art.mouth(ctx, 6, 9, 12, k > 0.3 ? 'open' : 'smile', 0.7);
      ctx.restore();
      // braço-catapulta (folha com cestinho)
      ctx.save();
      ctx.translate(-6, -72);
      ctx.rotate(arm);
      art.stem(ctx, 0, 0, 22, -6, 44, 0, 6, '#3fa65a');
      ctx.translate(46, 0);
      ctx.rotate(-arm - 0.1);
      if (loaded) { ctx.save(); ctx.translate(0, -8); SP.pineChunk(ctx, { r: 8 }); ctx.restore(); }
      ctx.beginPath(); ctx.moveTo(-11, -4); ctx.quadraticCurveTo(0, 10, 11, -4); ctx.closePath();
      art.finish(ctx, art.lin(ctx, 0, -4, 0, 6, '#c8873a', '#8a5222'), 2.5);
      ctx.restore();
      art.circle(ctx, -6, -72, 4.5, '#2f8a4a', 2.5);
    }
  };

  /* =====================================================================
   * 13. Pimenta-Labareda (instantânea)
   * ===================================================================== */
  var PIMENTA_FUSE = 1;
  function flameTongue(ctx, fx, y, w, h, sway, c0, c1, lw) {
    ctx.beginPath();
    ctx.moveTo(fx - w, y);
    ctx.bezierCurveTo(fx - w * 1.1, y - h * 0.45, fx - w * 0.2 + sway, y - h * 0.6, fx + sway * 1.6, y - h);
    ctx.bezierCurveTo(fx + w * 0.35 + sway, y - h * 0.55, fx + w * 1.1, y - h * 0.4, fx + w, y);
    ctx.quadraticCurveTo(fx, y + w * 0.6, fx - w, y);
    ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, y - h, 0, y, c0, c1), lw);
  }
  /** chamas em volta de (x,y): s = tamanho, n = línguas */
  function flames(ctx, x, y, s, t, n) {
    for (var i = 0; i < n; i++) {
      var mid = Math.abs(i - (n - 1) / 2), ox = (i - (n - 1) / 2) * 10 * s;
      var h = (30 - mid * 6 + Math.sin(t * 21 + i * 2.1) * 5) * s, w = 9 * s, sw = Math.sin(t * 15 + i * 1.7) * 3 * s;
      flameTongue(ctx, x + ox, y, w, h, sw, '#ffd23a', '#ff4a1e', 2.5);
      flameTongue(ctx, x + ox, y, w * 0.5, h * 0.62, sw * 0.6, '#fffbe0', '#ffc02e', 0);
    }
  }
  HB.PLANTS.pimenta = {
    id: 'pimenta', name: 'Pimenta-Labareda', cost: 125, recharge: 50, startRecharge: 20, instant: true,
    desc: 'Ardida de verdade. Fica vermelha de raiva e solta uma labareda que torra a linha inteira.',
    stats: 'Dano: 1800 em toda a linha · Explode em 1 s',
    special: 'Instantânea · Destrói lápides da linha',
    bounds: { x: -70, y: -180, w: 140, h: 198 }, cardScale: 1.05,
    init: function (p, g) { p.data.fuse = PIMENTA_FUSE; p.data.sT = 0; sfx(g, 'fuse', { pitch: 1.3 }); },
    update: function (p, dt, g) {
      var d = p.data;
      d.fuse -= dt; d.sT -= dt;
      if (d.sT <= 0) { d.sT = 0.07; HB.fx.burst(p.x + 2, p.y - 110 - (1 - d.fuse) * 20, { count: 2, colors: ['#ffef7a', '#ff8a2e'], shape: 'spark', speed: [60, 160], life: [0.15, 0.35], angle: -PI / 2, spread: 1.4, gravity: -100 }); }
      if (d.fuse <= 0) {
        g.damageRow(p.row, 1800, { type: 'fire', source: p });
        HB.fx.flameRow(p.y, CFG.LAWN_X - 40, CFG.W + 10);
        HB.fx.flash('#ffb35a', 0.25, 0.3);
        sfx(g, 'fire');
        g.removePlant(p, 'self');
      }
    },
    draw: function (ctx, p) {
      var t = p.t, fuse = p.data.fuse === undefined ? PIMENTA_FUSE : p.data.fuse;
      var prog = p.preview ? 0 : HB.util.clamp(1 - fuse / PIMENTA_FUSE, 0, 1);
      var s = 1.1 + prog * 0.22, shake = prog * 3;
      ctx.save();
      ctx.translate(Math.sin(t * 57) * shake, 0);
      ctx.scale(s, s * (1 + Math.sin(t * 30) * 0.03 * prog));
      // brilho quente
      if (prog > 0) {
        ctx.fillStyle = art.rad(ctx, 0, -50, 10, 70, 'rgba(255,170,60,' + (0.5 * prog) + ')', 'rgba(255,120,40,0)');
        ctx.beginPath(); ctx.arc(0, -50, 70, 0, PI2); ctx.fill();
      }
      // corpo
      var base = art.mix('#e8281e', '#ff8a1e', prog * 0.6);
      ctx.beginPath();
      ctx.moveTo(-17, -74);
      ctx.bezierCurveTo(-18, -90, 18, -90, 17, -74);
      ctx.bezierCurveTo(22, -48, 16, -18, -2, -8);
      ctx.quadraticCurveTo(-10, -2, -15, -6);
      ctx.bezierCurveTo(-8, -14, -21, -42, -17, -74);
      ctx.closePath();
      art.finish(ctx, art.lin(ctx, -18, 0, 20, 0, art.shade(base, 0.25), base, art.shade(base, -0.3)), 3);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-11, -76); ctx.quadraticCurveTo(-15, -52, -10, -32); ctx.stroke();
      // cálice e cabinho
      art.poly(ctx, [-15, -80, -8, -88, 0, -84, 8, -88, 15, -80, 6, -77, 0, -80, -6, -77], art.lin(ctx, 0, -88, 0, -77, '#8bd96a', '#3f9a33'), 2.5);
      art.stem(ctx, 0, -86, -2, -96, 8, -100, 5, '#3f9a33');
      // rosto
      eyes(ctx, p, -4, -60, 7, 9, -60, 6.5, { blink: 0, sad: 0, angry: 0.55, lid: base });
      art.brow(ctx, -4, -70, 11, 0.55, 4); art.brow(ctx, 9, -69, 10, -0.55, 4);
      art.mouth(ctx, 2, -46, 13 + prog * 3, 'grin');
      if (prog > 0.2) { art.ellipse(ctx, -14, -68, 2.5, 4, '#9fe6ff', 1.5); }
      // chamas na cabeça (crescem até a labareda); na pré-visualização, só uma chaminha
      if (prog > 0) flames(ctx, 0, -86, 0.55 + prog * 0.75, t, prog > 0.4 ? 5 : 3);
      else flames(ctx, 9, -98, 0.32, t, 1);
      ctx.restore();
    }
  };

  /* =====================================================================
   * 14. Caju-Relâmpago
   * ===================================================================== */
  var CAJU_RATE = 2.5, CAJU_CHARGE = 0.35, CAJU_JUMP = 175;
  HB.PLANTS.caju = {
    id: 'caju', name: 'Caju-Relâmpago', cost: 250, recharge: 7.5, hp: 300,
    desc: 'A castanha funciona como para-raios! Solta um raio que salta de zumbi em zumbi, até nas linhas vizinhas.',
    stats: 'Dano: 40 → 30 → 23 → 17 · Até 4 zumbis · Cadência: 2,5 s',
    special: 'Raio ignora escudos e guarda-chuvas',
    bounds: { x: -64, y: -140, w: 128, h: 158 }, cardScale: 0.9,
    init: function (p, g) { p.data.cd = firstDelay(g); p.data.charge = 0; p.data.hit = []; p.data.flashT = 0; },
    update: function (p, dt, g) {
      var d = p.data;
      decay(d, 'flashT', dt, 3);
      if (d.charge > 0) {
        d.charge -= dt;
        if (d.charge <= 0) { d.charge = 0; cajuFire(p, g); }
        return;
      }
      d.cd -= dt;
      if (d.cd > 0) return;
      d.cd = 0;
      if (!g.zombieAhead(p.row, p.x)) return;
      d.charge = CAJU_CHARGE;
      d.cd = CAJU_RATE - CAJU_CHARGE;
    },
    draw: function (ctx, p) {
      var t = p.t, d = p.data, ch = d.charge > 0 ? 1 - d.charge / CAJU_CHARGE : 0, fl = d.flashT || 0, i;
      baseLeaves(ctx, P.leafDark, P.leaf, 32);
      art.stem(ctx, 0, -2, 4, -18, 0, -30, 8, P.stem);
      ctx.save();
      ctx.translate(0, -30);
      ctx.rotate(Math.sin(t * 1.9 + p.phase) * 0.04);
      ctx.scale(1 + fl * 0.06, 1 - fl * 0.06);
      // aura elétrica
      var glow = Math.max(ch, fl);
      if (glow > 0) {
        ctx.fillStyle = art.rad(ctx, 4, -70, 6, 50, 'rgba(255,250,160,' + (0.75 * glow) + ')', 'rgba(255,240,120,0)');
        ctx.beginPath(); ctx.arc(4, -70, 50, 0, PI2); ctx.fill();
      }
      // fruto (pedúnculo) — sino invertido
      ctx.beginPath();
      ctx.moveTo(-12, -58);
      ctx.bezierCurveTo(-30, -46, -32, -6, -18, 2);
      ctx.quadraticCurveTo(0, 8, 18, 2);
      ctx.bezierCurveTo(32, -6, 30, -46, 12, -58);
      ctx.quadraticCurveTo(0, -63, -12, -58);
      ctx.closePath();
      art.finish(ctx, art.lin(ctx, 0, -60, 0, 4, '#ffd23a', '#ff7a2a', '#d8282a'), 3);
      ctx.strokeStyle = 'rgba(160,30,10,0.25)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-10, -52); ctx.quadraticCurveTo(-20, -24, -10, -2); ctx.moveTo(10, -52); ctx.quadraticCurveTo(20, -24, 12, -2); ctx.stroke();
      gloss(ctx, -15, -30, 5, 12, 0.15, 0.5);
      // castanha (rim) no topo — para-raios
      ctx.save(); ctx.translate(4, -70); ctx.rotate(-0.35 + Math.sin(t * 2.6) * 0.04);
      ctx.beginPath();
      ctx.moveTo(-16, 2);
      ctx.bezierCurveTo(-24, -14, -6, -22, 0, -10);
      ctx.quadraticCurveTo(3, -6, 6, -10);
      ctx.bezierCurveTo(12, -22, 30, -12, 20, 2);
      ctx.bezierCurveTo(14, 12, -10, 12, -16, 2);
      ctx.closePath();
      art.finish(ctx, art.lin(ctx, 0, -18, 0, 10, glow > 0.4 ? '#fff6b0' : '#d6c08a', '#a08a5a', '#6a5a3a'), 3);
      ctx.strokeStyle = 'rgba(80,60,30,0.45)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(-14, 0); ctx.quadraticCurveTo(2, 8, 18, 0); ctx.stroke();
      gloss(ctx, -9, -8, 3, 6, -0.5, 0.5);
      ctx.restore();
      // faíscas
      var nSp = glow > 0 ? 3 : 1;
      ctx.strokeStyle = '#fff6a0'; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (i = 0; i < nSp; i++) {
        var a = t * (glow > 0 ? 9 : 2.5) + i * 2.1 + p.phase, rr = 22 + (i % 2) * 6;
        if (glow <= 0 && Math.sin(t * 3.3 + p.phase) < 0.4) break;
        var sx = 4 + Math.cos(a) * rr, sy = -72 + Math.sin(a) * rr * 0.7;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + 5, sy + 4); ctx.lineTo(sx + 1, sy + 7); ctx.lineTo(sx + 7, sy + 12); ctx.stroke();
      }
      // rosto
      eyes(ctx, p, -6, -32, 7, 9, -32, 6.5, { lid: '#ff9a2a', iris: glow > 0.3 ? '#ffe14a' : undefined, angry: glow > 0.3 ? 0.3 : 0 });
      art.brow(ctx, -6, -42, 10, 0.25, 3.5); art.brow(ctx, 9, -41, 9, -0.25, 3.5);
      art.mouth(ctx, 2, -18, 11, glow > 0.3 ? 'grin' : 'smile');
      art.blush(ctx, -16, -22, 4); art.blush(ctx, 18, -22, 4);
      ctx.restore();
    }
  };
  function cajuFire(p, g) {
    var d = p.data, hit = d.hit;
    hit.length = 0;
    var z = g.firstZombieInRow(p.row, p.x);
    if (!z) return;
    var x0 = p.x + 4, y0 = p.y - 100, dmg = 40;
    for (var i = 0; i < 4 && z; i++) {
      hit.push(z);
      var zx = z.x, zy = z.y;
      HB.fx.bolt(x0, y0, zx, zy - 70 + (z.yOff || 0), { color: i ? '#fff6a0' : '#fffbd0', width: i ? 4 : 6, life: 0.3 });
      g.damageZombie(z, dmg, { type: 'lightning', source: p, silent: true });
      x0 = zx; y0 = zy - 70;
      dmg *= 0.75;
      z = g.nearestZombie(zx, zy, CAJU_JUMP, hit);
    }
    d.flashT = 1; p.kick = 1;
    HB.fx.burst(p.x + 4, p.y - 100, { count: 8, color: '#fff6a0', shape: 'spark', speed: [80, 220], life: [0.15, 0.3], gravity: 0 });
    sfx(g, 'zap');
  }

  /* =====================================================================
   * 15. Jabuticaba-Metralha
   * ===================================================================== */
  var JABU_RATE = 1.5, JABU_GAP = 0.1, JABU_BERRIES = [[-10, -24], [9, -18], [-12, -46], [10, -40], [-4, -72], [14, -64]];
  function berry(ctx, x, y, r) {
    art.circle(ctx, x, y, r, art.vol(ctx, x, y, r, '#3d1656'), 2.2);
    art.circle(ctx, x - r * 0.35, y - r * 0.38, r * 0.3, 'rgba(255,255,255,0.85)', 0);
  }
  HB.PLANTS.jabuticaba = {
    id: 'jabuticaba', name: 'Jabuticaba-Metralha', cost: 250, recharge: 7.5, hp: 300,
    desc: 'As frutinhas nascem grudadas no tronco — e saem dele em rajadas! Ótima para derrubar zumbis resistentes.',
    stats: 'Dano: 4 × 15 por rajada · Cadência: 1,5 s',
    special: 'Rajada de 4 bolinhas em linha reta',
    bounds: { x: -64, y: -140, w: 128, h: 158 }, cardScale: 0.88,
    init: function (p, g) { p.data.cd = firstDelay(g); p.data.left = 0; p.data.gap = 0; p.data.ammo = 6; },
    update: function (p, dt, g) {
      var d = p.data;
      if (d.left > 0) {
        d.gap -= dt;
        if (d.gap <= 0) {
          d.left--; d.gap = JABU_GAP; p.kick = 1; d.ammo = Math.max(2, d.ammo - 1);
          g.shoot({ x: p.x + 34, y: p.y - 50 + (d.left % 2 ? -3 : 3), row: p.row, damage: 15, sprite: 'jabuti', speed: 540, r: 7, source: p, color: '#7a3a9a' });
          sfx(g, 'shoot', { pitch: 1.5 + (d.left % 2) * 0.15, vol: 0.7 });
        }
        return;
      }
      if (d.ammo < 6) d.ammo = Math.min(6, d.ammo + dt * 4 / (JABU_RATE - 3 * JABU_GAP));
      if (readyToFire(p, dt, g, JABU_RATE)) { d.left = 4; d.gap = 0; }
    },
    draw: function (ctx, p) {
      var t = p.t, k = p.kick || 0, ammo = p.data.ammo === undefined ? 6 : p.data.ammo, i;
      ctx.save();
      ctx.rotate(Math.sin(t * 1.7 + p.phase) * 0.025 - k * 0.04);
      // raízes
      art.stem(ctx, -8, -6, -16, -2, -22, 0, 5, '#7a5a42');
      art.stem(ctx, 8, -6, 16, -2, 24, 0, 5, '#7a5a42');
      // tronco
      ctx.beginPath();
      ctx.moveTo(-18, 0); ctx.bezierCurveTo(-16, -30, -20, -60, -12, -84);
      ctx.lineTo(12, -84); ctx.bezierCurveTo(18, -60, 15, -30, 18, 0); ctx.closePath();
      art.finish(ctx, art.lin(ctx, -18, 0, 18, 0, '#b89478', '#8a6a52', '#5f4636'), 3);
      // manchas da casca
      ctx.fillStyle = 'rgba(230,210,180,0.45)';
      ctx.beginPath(); ctx.ellipse(-6, -34, 5, 8, 0.2, 0, PI2); ctx.ellipse(8, -60, 4, 6, -0.3, 0, PI2); ctx.ellipse(4, -14, 4, 5, 0, 0, PI2); ctx.fill();
      // copa
      var cy = -92 + Math.sin(t * 1.5 + p.phase) * 1.5;
      art.circle(ctx, -18, cy + 2, 17, art.vol(ctx, -18, cy, 17, '#3f9a33'), 3);
      art.circle(ctx, 18, cy + 2, 17, art.vol(ctx, 18, cy, 17, '#3f9a33'), 3);
      art.circle(ctx, 0, cy - 10, 20, art.vol(ctx, 0, cy - 12, 20, '#4caf3a'), 3);
      art.leaf(ctx, 8, cy - 22, 14, 5, -1.0, P.leafLight, 2, true);
      // galhos
      art.stem(ctx, -8, -82, -12, -88, -18, -86, 4, '#7a5a42', 2);
      art.stem(ctx, 8, -82, 12, -88, 18, -86, 4, '#7a5a42', 2);
      // frutinhas grudadas no tronco (munição)
      var n = Math.floor(ammo), frac = ammo - n;
      for (i = 0; i < JABU_BERRIES.length; i++) {
        var b = JABU_BERRIES[i];
        if (i < n) berry(ctx, b[0], b[1], 6.5);
        else if (i === n && frac > 0.05) berry(ctx, b[0], b[1], 6.5 * frac);
      }
      // rosto
      eyes(ctx, p, -4, -56, 7, 8, -56, 6.5, { lid: '#8a6a52', lookX: 0.7 });
      art.brow(ctx, -4, -66, 9, 0.3, 3.5); art.brow(ctx, 8, -65, 8, -0.3, 3.5);
      // boca-cano
      art.ellipse(ctx, 16 + k * 2, -46, 8 + k * 2, 8 + k * 2, art.vol(ctx, 16, -46, 8, '#9a7a5a'), 3);
      art.ellipse(ctx, 18 + k * 2, -46, 4.5, 5, '#2a1608', 0);
      muzzle(ctx, 24, -46, k);
      ctx.restore();
    }
  };

  /* =====================================================================
   * 16. Cebola-Fedida
   * ===================================================================== */
  HB.PLANTS.cebola = {
    id: 'cebola', name: 'Cebola-Fedida', cost: 50, recharge: 7.5, hp: 400,
    desc: 'Tem um cheiro tão forte que o zumbi que a morde desiste e muda para uma linha vizinha.',
    stats: 'Vida: 400 · Desvia zumbis para a linha ao lado', cardScale: 0.92,
    special: 'Não desvia chefes · Ótima para proteger linhas fracas',
    init: function (p) { p.data.bitT = 0; },
    update: function (p, dt) { decay(p.data, 'bitT', dt, 1.5); },
    onBitten: function (p, z, g) {
      if (z.dying || z.boss || z.def.boss || z.def.noLaneChange) return;
      var rows = g.neighborRows(z.row);
      if (!rows.length) return;
      var r = rows.length > 1 ? rows[g.rng() < 0.5 ? 0 : 1] : rows[0];
      if (g.changeLane(z, r)) {
        p.data.bitT = 1;
        z.data.onionRow = r;
        HB.fx.smoke(z.x - 10, z.y - 110, { count: 4, radius: 16, color: 'rgba(150,200,60,0.55)' });
        HB.fx.text(z.x, z.y - 150, 'ECA!', { color: '#c8f05a', size: 26, life: 0.8 });
        sfx(g, 'stink');
      }
    },
    draw: function (ctx, p) {
      var t = p.t, bit = p.data.bitT || 0, k = hpk(p), i;
      // fedor (linhas onduladas)
      ctx.lineCap = 'round';
      for (i = 0; i < 3; i++) {
        var ph = (t * 0.7 + i / 3 + p.phase) % 1, sx = (i - 1) * 24, a = Math.sin(ph * PI) * (0.6 + bit * 0.4);
        ctx.strokeStyle = 'rgba(140,190,50,' + a + ')'; ctx.lineWidth = 4;
        ctx.beginPath();
        for (var s = 0; s <= 6; s++) { var yy = -30 - ph * 60 - s * 7, xx = sx + Math.sin(s * 1.3 + t * 4 + i) * 5; if (s) ctx.lineTo(xx, yy); else ctx.moveTo(xx, yy); }
        ctx.stroke();
      }
      ctx.save();
      var sq = bit > 0 ? Math.sin(t * 30) * 0.04 * bit : 0;
      ctx.scale(1 + sq, 1 - sq);
      // raízes
      ctx.strokeStyle = '#efe2c0'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(-6, -3); ctx.quadraticCurveTo(-10, 2, -14, 2); ctx.moveTo(0, -3); ctx.lineTo(0, 3); ctx.moveTo(6, -3); ctx.quadraticCurveTo(10, 2, 15, 1); ctx.stroke();
      // brotos
      art.stem(ctx, -2, -82, -10, -96, -16, -110 + Math.sin(t * 2) * 2, 6, '#5fbf3a');
      art.stem(ctx, 2, -82, 8, -100, 4, -116 + Math.sin(t * 2.3) * 2, 6, '#4caf3a');
      art.stem(ctx, 4, -82, 16, -92, 22, -100 + Math.sin(t * 1.8) * 2, 5, '#6fcf4a');
      // bulbo
      ctx.beginPath();
      ctx.moveTo(0, -90);
      ctx.bezierCurveTo(6, -70, 34, -64, 34, -38);
      ctx.bezierCurveTo(34, -12, 18, -4, 0, -4);
      ctx.bezierCurveTo(-18, -4, -34, -12, -34, -38);
      ctx.bezierCurveTo(-34, -64, -6, -70, 0, -90);
      ctx.closePath();
      art.finish(ctx, art.vol(ctx, 0, -40, 36, '#b2549a'), 3);
      // camadas
      ctx.strokeStyle = 'rgba(255,220,245,0.55)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -86); ctx.bezierCurveTo(-24, -60, -26, -18, -8, -6);
      ctx.moveTo(0, -86); ctx.bezierCurveTo(24, -60, 26, -18, 8, -6);
      ctx.moveTo(0, -86); ctx.bezierCurveTo(-10, -60, -12, -20, -2, -5);
      ctx.stroke();
      // camada descascada quando machucada
      if (k < 0.5) {
        ctx.beginPath(); ctx.moveTo(30, -50); ctx.quadraticCurveTo(20, -40, 28, -24); ctx.quadraticCurveTo(36, -36, 30, -50); ctx.closePath();
        art.finish(ctx, '#fbeef6', 2);
        ctx.beginPath(); ctx.moveTo(30, -50); ctx.quadraticCurveTo(40, -46, 42, -36); ctx.strokeStyle = OUT; ctx.lineWidth = 2.5; ctx.stroke();
      }
      gloss(ctx, -18, -48, 5, 10, 0.4, 0.4);
      // rosto convencido (pálpebras baixas)
      if (bit > 0.3) {
        ctx.strokeStyle = OUT; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-12, -46); ctx.lineTo(-4, -42); ctx.lineTo(-12, -38); ctx.moveTo(14, -46); ctx.lineTo(6, -42); ctx.lineTo(14, -38); ctx.stroke();
        art.mouth(ctx, 1, -28, 12, 'grin');
      } else {
        art.eye(ctx, -7, -42, 7, { lookX: 0.5, lid: '#b2549a', angry: 0, sad: 0.55, blink: blinkOf(p, 4.5) });
        art.eye(ctx, 9, -42, 6.5, { lookX: 0.5, lid: '#b2549a', sad: 0.55, blink: blinkOf(p, 4.5) });
        ctx.strokeStyle = OUT; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-6, -28); ctx.quadraticCurveTo(4, -24, 12, -31); ctx.stroke();
      }
      art.blush(ctx, -18, -32, 4); art.blush(ctx, 20, -32, 4);
      ctx.restore();
    }
  };
})();
