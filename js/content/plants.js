/* Horta Brava — plants.js [plants]  (VERSÃO PROVISÓRIA DO CORE com 3 plantas de exemplo)
 * O especialista de plantas reescreve este arquivo com as 16 plantas do DESIGN.md.
 * Esquema completo de definição em docs/ARCHITECTURE.md §6.
 *
 * Convenções de desenho: draw(ctx, p, game) com origem nos PÉS da planta (0,0), y negativo = para cima,
 * altura visual ~90-100px. game === null em pré-visualizações (cartões, almanaque): não acessar game,
 * e p.data pode estar vazio. O core já desenha a sombra, o "respirar" (squash) e o flash de dano.
 */
(function () {
  'use strict';
  var HB = window.HB, art = HB.art, P = art.PAL;
  HB.PLANTS = HB.PLANTS || {};

  /* ---------------- Orvalheira ---------------- */
  HB.PLANTS.orvalheira = {
    id: 'orvalheira', name: 'Orvalheira', cost: 50, recharge: 7.5, hp: 300,
    desc: 'Flor de pétalas azuis que condensa gotas de orvalho. Plante muitas logo no começo!',
    stats: 'Produz 25 de orvalho a cada 24 s',
    init: function (p, g) { p.data.timer = g.rng.range(6, 9); p.data.glow = 0; },
    update: function (p, dt, g) {
      p.data.timer -= dt;
      p.data.glow = p.data.timer < 1.2 ? 1 - p.data.timer / 1.2 : Math.max(0, p.data.glow - dt * 2);
      if (p.data.timer <= 0) {
        p.data.timer = 24;
        p.kick = 1;
        g.spawnDew(p.x + g.rng.range(-10, 10), p.y - 70, {});
      }
    },
    draw: function (ctx, p) {
      var t = p.t, glow = p.data.glow || 0, sway = Math.sin(t * 1.8 + p.phase) * 0.07;
      // folhas da base
      art.leaf(ctx, -2, -4, 34, 11, -2.75, P.leaf);
      art.leaf(ctx, 2, -4, 34, 11, -0.4, P.leaf);
      // caule
      var hx = Math.sin(sway) * 50, hy = -62;
      art.stem(ctx, 0, -2, -6, -32, hx, hy + 10, 7, P.stem);
      art.leaf(ctx, -3, -30, 22, 8, -2.4, P.leafLight);
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(sway);
      var pulse = 1 + p.kick * 0.12;
      ctx.scale(pulse, pulse);
      if (glow > 0) {
        ctx.fillStyle = art.rad(ctx, 0, 0, 8, 46, 'rgba(160,255,250,' + (0.6 * glow) + ')', 'rgba(160,255,250,0)');
        ctx.beginPath(); ctx.arc(0, 0, 46, 0, 6.3); ctx.fill();
      }
      // pétalas
      for (var i = 0; i < 8; i++) {
        var a = i * Math.PI / 4 + Math.sin(t * 1.2) * 0.04;
        ctx.save(); ctx.rotate(a);
        ctx.beginPath(); ctx.ellipse(24, 0, 15, 9.5, 0, 0, 6.3);
        art.finish(ctx, art.lin(ctx, 10, 0, 40, 0, '#bfe9ff', i % 2 ? '#4a9ee8' : '#3d8bd8'), 3);
        ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(32, 0); ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2; ctx.stroke();
        ctx.restore();
      }
      // centro (gota com rosto)
      art.circle(ctx, 0, 0, 17, art.vol(ctx, 0, 0, 17, glow > 0.5 ? '#9ff7f4' : P.dew), 3);
      art.ellipse(ctx, -7, -8, 4, 6, 'rgba(255,255,255,0.7)', 0, 0.5);
      var blink = (t + p.phase) % 4 < 0.12 ? 1 : 0;
      art.eye(ctx, -6, -2, 5, { blink: blink, lookX: 0.3 });
      art.eye(ctx, 6, -2, 5, { blink: blink, lookX: 0.3 });
      art.mouth(ctx, 0, 7, 9, 'smile');
      art.blush(ctx, -11, 5, 3.5); art.blush(ctx, 11, 5, 3.5);
      ctx.restore();
    }
  };

  /* ---------------- Milho-Atirador ---------------- */
  function drawCob(ctx) {
    // espiga com grãos (formato oval) — desenhada em 0,0 = centro da espiga
    ctx.beginPath(); ctx.ellipse(0, 0, 21, 33, 0, 0, 6.3);
    art.finish(ctx, art.lin(ctx, -21, 0, 21, 0, '#ffe46a', '#ffc21e', '#e8960e'), 3);
    ctx.save(); ctx.beginPath(); ctx.ellipse(0, 0, 21, 33, 0, 0, 6.3); ctx.clip();
    ctx.fillStyle = 'rgba(255,250,200,0.75)';
    ctx.beginPath();
    for (var r = -4; r <= 4; r++) for (var c = -2; c <= 2; c++) {
      var x = c * 8.5 + (r % 2 ? 4 : 0), y = r * 7.5;
      ctx.moveTo(x + 2.6, y - 1); ctx.ellipse(x, y - 1, 2.6, 2, 0, 0, 6.3);
    }
    ctx.fill();
    ctx.strokeStyle = 'rgba(170,100,10,0.45)'; ctx.lineWidth = 1.2;
    for (var k = -4; k <= 4; k++) { ctx.beginPath(); ctx.moveTo(-22, k * 7.5 + 3); ctx.lineTo(22, k * 7.5 + 3); ctx.stroke(); }
    ctx.restore();
  }
  HB.PLANTS.milho = {
    id: 'milho', name: 'Milho-Atirador', cost: 100, recharge: 7.5, hp: 300,
    desc: 'Espiga marrenta que dispara grãos de milho no primeiro zumbi da linha.',
    stats: 'Dano: 20 por grão · Cadência: 1,4 s',
    init: function (p) { p.data.cd = 0.5; },
    update: function (p, dt, g) {
      p.data.cd -= dt;
      if (p.data.cd <= 0 && g.zombieAhead(p.row, p.x)) {
        p.data.cd = 1.4;
        p.kick = 1;
        g.shoot({ x: p.x + 40, y: p.y - 58, row: p.row, damage: 20, sprite: 'corn', speed: 480, r: 9, source: p });
        g.sfx('shoot');
      }
    },
    draw: function (ctx, p) {
      var t = p.t, k = p.kick || 0;
      art.leaf(ctx, -2, -4, 34, 11, -2.8, P.leafDark);
      art.leaf(ctx, 2, -4, 30, 10, -0.3, P.leaf);
      art.stem(ctx, 0, -2, 2, -16, 0, -28, 9, P.stem);
      ctx.save();
      ctx.translate(-2 - k * 5, -58);
      ctx.rotate(Math.sin(t * 2 + p.phase) * 0.03 - k * 0.06);
      ctx.scale(1 + k * 0.06, 1 - k * 0.05);
      // cabelo (palha)
      ctx.strokeStyle = '#c8742a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      for (var i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * 5, -30); ctx.quadraticCurveTo(i * 9 - 4, -44, i * 12 - 8, -40 + Math.sin(t * 3 + i) * 2); ctx.stroke(); }
      // cano (palha enrolada apontando pra direita)
      art.rrect(ctx, 10, -2, 30, 16, 7, art.lin(ctx, 0, -2, 0, 14, '#c9f08a', '#6fb43a'), 3);
      art.ellipse(ctx, 40, 6, 6, 9, '#4a7a22', 3);
      art.ellipse(ctx, 41, 6, 3, 5, '#1d2a0a', 0);
      drawCob(ctx);
      // palha em volta da base da espiga
      art.leaf(ctx, -4, 30, 40, 12, -1.95, P.leafLight);
      art.leaf(ctx, 4, 30, 36, 11, -1.15, P.leaf);
      // rosto
      var blink = (t + p.phase) % 3.7 < 0.12 ? 1 : 0;
      art.eye(ctx, 0, -10, 7, { blink: blink, lookX: 0.6 });
      art.eye(ctx, 13, -10, 6, { blink: blink, lookX: 0.6 });
      art.brow(ctx, 0, -20, 11, 0.25, 3.5); art.brow(ctx, 13, -19, 9, -0.25, 3.5);
      ctx.restore();
    }
  };

  /* ---------------- Coco-Muralha ---------------- */
  HB.PLANTS.coco = {
    id: 'coco', name: 'Coco-Muralha', cost: 50, recharge: 30, hp: 4000, tall: true,
    desc: 'Casca duríssima. Segura os zumbis enquanto suas plantas atiram. Racha mas não desiste.',
    stats: 'Vida: 4000 · Bloqueia saltos',
    draw: function (ctx, p) {
      var t = p.t, hpk = p.hp / p.maxHp;
      ctx.save();
      ctx.translate(0, -44);
      ctx.rotate(Math.sin(t * 1.3 + p.phase) * 0.02);
      // corpo
      ctx.beginPath(); ctx.ellipse(0, 0, 38, 43, 0, 0, 6.3);
      art.finish(ctx, art.vol(ctx, 0, 0, 43, '#8a5a2e'), 3.5);
      // fibras
      ctx.strokeStyle = 'rgba(60,35,12,0.55)'; ctx.lineWidth = 2;
      ctx.beginPath();
      for (var i = 0; i < 9; i++) {
        var a = -2.6 + i * 0.32, x0 = Math.cos(a) * 30, y0 = Math.sin(a) * 34;
        ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x0 * 1.15, y0 * 1.1 + 4, x0 * 1.2 + 3, y0 * 1.2 + 6);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(200,150,90,0.45)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, 30, -2.4, -1.2); ctx.stroke();
      // três "olhinhos" do coco no topo
      art.circle(ctx, -9, -30, 3.5, '#3b2210', 0); art.circle(ctx, 0, -34, 3.5, '#3b2210', 0); art.circle(ctx, 9, -30, 3.5, '#3b2210', 0);
      // rachaduras
      ctx.strokeStyle = '#2a1608'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
      if (hpk < 0.66) { ctx.beginPath(); ctx.moveTo(-30, -20); ctx.lineTo(-18, -12); ctx.lineTo(-22, 0); ctx.lineTo(-10, 6); ctx.stroke(); }
      if (hpk < 0.33) { ctx.beginPath(); ctx.moveTo(32, -8); ctx.lineTo(20, 0); ctx.lineTo(26, 12); ctx.lineTo(14, 22); ctx.moveTo(-4, 40); ctx.lineTo(2, 28); ctx.lineTo(-6, 20); ctx.stroke(); }
      // rosto
      var worried = hpk < 0.33, blink = (t + p.phase) % 5 < 0.12 ? 1 : 0;
      art.eye(ctx, -2, -6, 9, { blink: blink, lookX: 0.5, sad: worried ? 0.4 : 0, lid: '#7a4c24' });
      art.eye(ctx, 18, -6, 8, { blink: blink, lookX: 0.5, sad: worried ? 0.4 : 0, lid: '#7a4c24' });
      if (worried) { art.brow(ctx, -2, -19, 14, 0.35, 4); art.brow(ctx, 18, -18, 12, -0.35, 4); art.mouth(ctx, 8, 18, 14, 'frown'); }
      else { art.brow(ctx, -2, -19, 14, -0.3, 4.5); art.brow(ctx, 18, -18, 12, 0.3, 4.5); art.mouth(ctx, 8, 16, 14, 'flat'); }
      ctx.restore();
    }
  };
})();
