/* Horta Brava — zombies.js [zombies]  (VERSÃO PROVISÓRIA DO CORE com 2 zumbis de exemplo)
 * O especialista de zumbis reescreve este arquivo com os 12 zumbis do DESIGN.md.
 * Esquema completo em docs/ARCHITECTURE.md §7.
 *
 * Convenções: draw(ctx, z, game) com origem nos PÉS (0,0), zumbi virado para a ESQUERDA, altura ~160px.
 * game === null em pré-visualizações. Use z.walkPhase (avança com a distância andada), z.eatPhase (comendo),
 * z.state ('walk'|'eat'|'dying'|custom), z.t (tempo de vida). Morte padrão (cair para trás e sumir,
 * carbonizar, ser arremessado) é feita pelo core — a menos que def.customDeath = true.
 */
(function () {
  'use strict';
  var HB = window.HB, art = HB.art, P = art.PAL;
  HB.ZOMBIES = HB.ZOMBIES || {};

  /**
   * Boneco base de zumbi (reutilizável). o = { coat, pants, shirt, tie, skin, hat(ctx,z) desenha acessório na cabeça
   *  (origem = centro da cabeça), armLost (bool) }
   */
  function drawRig(ctx, z, o) {
    var skin = o.skin || P.skin, t = z.t || 0;
    var walking = z.state === 'walk' || z.preview, eating = z.state === 'eat';
    var ph = (z.walkPhase || 0) * 2.6;
    var swing = walking ? Math.sin(ph) * 0.38 : 0;
    var bob = walking ? -Math.abs(Math.cos(ph)) * 3 : 0;
    var chew = eating ? Math.sin((z.eatPhase || 0)) : 0;
    var lean = -0.1 + (eating ? -0.06 + chew * 0.04 : 0);

    // perna de trás
    leg(ctx, 4, -60 + bob, -swing, o.pants || '#5a5f7a', true);
    // braço de trás
    if (!o.armLost) arm(ctx, 2, -104 + bob, eating ? -0.25 + chew * 0.35 : 0.08 + Math.sin(ph + 1) * 0.08, skin, o.coat, true);
    // tronco
    ctx.save();
    ctx.translate(0, -60 + bob);
    ctx.rotate(lean);
    art.rrect(ctx, -20, -56, 40, 60, 12, art.lin(ctx, -20, 0, 20, 0, art.shade(o.coat || '#7a5a3a', 0.12), art.shade(o.coat || '#7a5a3a', -0.15)), 3);
    // camisa + gravata
    ctx.beginPath(); ctx.moveTo(-9, -55); ctx.lineTo(4, -55); ctx.lineTo(0, -20); ctx.lineTo(-12, -30); ctx.closePath();
    art.finish(ctx, o.shirt || '#ece6d2', 2.5);
    art.poly(ctx, [-5, -50, 0, -50, 2, -28, -3, -22, -7, -28], o.tie || '#c0392b', 2.5);
    // remendo/rasgo
    art.rrect(ctx, 6, -24, 10, 9, 2, art.shade(o.coat || '#7a5a3a', -0.3), 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(-12, -6); ctx.lineTo(-6, 0); ctx.stroke();
    // cabeça
    var hx = -10 + (eating ? -4 - chew * 3 : 0), hy = -76 + (eating ? chew * 3 : Math.sin(t * 2) * 1.5);
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(eating ? -0.12 + chew * 0.1 : Math.sin(t * 1.7) * 0.05);
    // pescoço
    art.rrect(ctx, 2, 14, 10, 14, 4, art.shade(skin, -0.1), 2.5);
    ctx.beginPath(); ctx.ellipse(0, 0, 24, 25, 0, 0, 6.3);
    art.finish(ctx, art.vol(ctx, 0, 0, 25, skin), 3);
    art.ellipse(ctx, 18, 2, 5, 8, art.shade(skin, -0.1), 2.5); // orelha
    // cabelo ralo
    ctx.strokeStyle = '#3a3a2a'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(4, -24); ctx.quadraticCurveTo(10, -32, 16, -26); ctx.moveTo(10, -23); ctx.quadraticCurveTo(18, -30, 22, -20); ctx.stroke();
    // olhos (um grande, um caído)
    art.eye(ctx, -12, -6, 8.5, { lookX: -0.6, pupil: 0.35, sclera: '#f4f0d0' });
    art.eye(ctx, 3, -4, 6.5, { lookX: -0.6, lookY: 0.3, pupil: 0.35, sclera: '#f4f0d0', sad: 0.35, lid: art.shade(skin, -0.15) });
    art.mouth(ctx, -10, 12, 16, 'zombie', eating ? 0.5 + 0.5 * Math.abs(chew) : 0.55);
    if (o.hat) o.hat(ctx, z);
    ctx.restore();
    ctx.restore();
    // perna da frente
    leg(ctx, -4, -60 + bob, swing, o.pants || '#5a5f7a', false);
    // braço da frente
    if (!o.armLost) arm(ctx, -10, -106 + bob, eating ? -0.35 - chew * 0.35 : -0.05 + Math.sin(ph) * 0.1, skin, o.coat, false);
    else art.rrect(ctx, -14, -114 + bob, 14, 14, 5, art.shade(o.coat || '#7a5a3a', -0.1), 3);
  }
  function leg(ctx, x, y, ang, color, back) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    var c = back ? art.shade(color, -0.2) : color;
    art.rrect(ctx, -7, -4, 14, 52, 6, c, 3);
    art.ellipse(ctx, -6, 52, 13, 6.5, back ? '#2e2a24' : '#3e382f', 3);
    ctx.restore();
  }
  function arm(ctx, x, y, ang, skin, coat, back) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    var c = back ? art.shade(coat || '#7a5a3a', -0.2) : (coat || '#7a5a3a');
    art.rrect(ctx, -42, -7, 46, 15, 7, c, 3);
    var s = back ? art.shade(skin, -0.15) : skin;
    art.ellipse(ctx, -46, 1, 9, 8, s, 3);
    ctx.strokeStyle = art.shade(s, -0.4); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-52, -2); ctx.lineTo(-56, -4); ctx.moveTo(-52, 3); ctx.lineTo(-57, 3); ctx.stroke();
    ctx.restore();
  }
  HB.zombieRig = drawRig; // exportado para reuso

  function checkArm(z, g) {
    if (!z.data.armLost && z.hp < z.maxHp * 0.5) {
      z.data.armLost = true;
      HB.fx.debris(z.x - 30, z.y - 100, { vx: -60, vy: -150, ground: z.y - 6, life: 1.2, draw: function (ctx) { art.rrect(ctx, -20, -6, 40, 13, 6, '#7a5a3a', 2.5); art.ellipse(ctx, -22, 0, 8, 7, P.skin, 2.5); } });
    }
  }

  /* ---------------- Zumbi Comum ---------------- */
  HB.ZOMBIES.comum = {
    id: 'comum', name: 'Zumbi Comum', hp: 200, speed: 1, weight: 1,
    desc: 'Arrasta os pés pela calçada atrás de um lanchinho verde.',
    stats: 'Vida: 200 · Velocidade: normal',
    update: function (z, dt, g) { checkArm(z, g); },
    draw: function (ctx, z) { drawRig(ctx, z, { coat: '#7a5a3a', pants: '#4e5a78', armLost: z.data.armLost }); }
  };

  /* ---------------- Zumbi de Capacete de Obra ---------------- */
  function hardHat(ctx, z) {
    if (!(z.armor > 0)) return;
    var dmg = z.maxArmor ? 1 - z.armor / z.maxArmor : 0;
    ctx.save(); ctx.translate(2, -16); ctx.rotate(-0.12);
    ctx.beginPath(); ctx.moveTo(-26, 4); ctx.quadraticCurveTo(-26, -26, 2, -28); ctx.quadraticCurveTo(28, -26, 27, 4); ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, -28, 0, 4, '#ffe45a', '#f2a81e'), 3);
    art.rrect(ctx, -34, 0, 66, 8, 4, '#f2b51e', 3);
    art.rrect(ctx, -4, -27, 8, 26, 3, '#ffd23a', 2.5);
    art.ellipse(ctx, -12, -16, 6, 4, 'rgba(255,255,255,0.6)', 0, -0.5);
    if (dmg > 0.45) { ctx.strokeStyle = '#7a4a10'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(12, -22); ctx.lineTo(8, -12); ctx.lineTo(14, -6); ctx.stroke(); art.circle(ctx, -16, -6, 3, '#b77a1a', 0); }
    ctx.restore();
  }
  HB.ZOMBIES.capacete = {
    id: 'capacete', name: 'Zumbi de Capacete de Obra', hp: 200, armor: 370, speed: 1, weight: 2,
    desc: 'Achou um capacete na obra e agora se acha invencível. Quase é.',
    stats: 'Vida: 200 + capacete 370',
    update: function (z, dt, g) { checkArm(z, g); },
    onArmorBreak: function (z, g) {
      HB.fx.debris(z.x - 14, z.y - 160, { vx: 80, vy: -240, spin: 7, ground: z.y - 8, life: 1.4,
        draw: function (ctx) { art.ellipse(ctx, 0, 0, 22, 14, '#ffd23a', 3); art.rrect(ctx, -28, 6, 56, 7, 3, '#f2b51e', 2.5); } });
    },
    draw: function (ctx, z) { drawRig(ctx, z, { coat: '#e2742a', shirt: '#f4e8c8', tie: '#4a6ea8', pants: '#3e4a68', hat: hardHat, armLost: z.data.armLost }); }
  };
})();
