/* Horta Brava — fx.js [fx]  (VERSÃO PROVISÓRIA DO CORE — o especialista de fx reescreve)
 * HB.fx: partículas (pool fixo), textos flutuantes, anéis, destroços, tremor e flash de tela.
 * Contrato (manter ao reescrever):
 *   reset()  update(dt)  drawBack(ctx) (decalques no chão, sob entidades)  draw(ctx) (frente)
 *   drawScreen(ctx) (flash de tela, chamado por último)   shakeX/shakeY (offset atual)
 *   burst(x,y,opts)  text(x,y,str,opts)  shake(intensity,dur)  flash(color,alpha,dur)
 *   ring(x,y,opts)  explosion(x,y,radius)  debris(x,y,opts)  splat(x,y,color,opts)  smoke(x,y,opts)
 *   bolt(x1,y1,x2,y2,opts)  raio elétrico entre dois pontos   flameRow(y, x0, x1)  labareda numa faixa
 *   count()  — partículas ativas
 * Tudo é cosmético: nunca afeta a simulação.
 */
(function () {
  'use strict';
  var HB = window.HB, CFG = HB.CFG, art = HB.art;
  var CAP = CFG.PARTICLE_CAP;
  var rnd = function (a, b) { return a + (b - a) * Math.random(); };
  function rr(v, d) { return Array.isArray(v) ? rnd(v[0], v[1]) : (v === undefined ? d : v); }

  var parts = [];
  for (var i = 0; i < CAP; i++) parts.push({});
  var nParts = 0;
  var texts = [], rings = [], debrisList = [], decals = [], bolts = [];
  var shakeT = 0, shakeDur = 0, shakeAmp = 0;
  var flashC = '#fff', flashA = 0, flashT = 0, flashDur = 0;

  function spawn() {
    if (nParts >= CAP) return null;
    return parts[nParts++];
  }

  var FX = HB.fx = {
    shakeX: 0, shakeY: 0,
    reset: function () { nParts = 0; bolts.length = 0; texts.length = 0; rings.length = 0; debrisList.length = 0; decals.length = 0; shakeT = 0; flashA = 0; FX.shakeX = FX.shakeY = 0; },
    count: function () { return nParts; },

    /**
     * opts: { count=10, color | colors:[...], speed=[60,200], life=[0.4,0.8], size=[3,7], gravity=400,
     *   shape:'circle'|'square'|'leaf'|'spark'|'star', angle (rad, centro do leque; padrão -PI/2), spread (rad; padrão 2PI),
     *   drag=0.9 (por s), layer:'front'|'back', outline (bool) }
     */
    burst: function (x, y, o) {
      o = o || {};
      var n = o.count || 10;
      for (var i = 0; i < n; i++) {
        var p = spawn(); if (!p) return;
        var spread = o.spread === undefined ? Math.PI * 2 : o.spread;
        var ang = (o.angle === undefined ? -Math.PI / 2 : o.angle) + (Math.random() - 0.5) * spread;
        var sp = rr(o.speed, rnd(60, 200));
        p.x = x + rnd(-2, 2); p.y = y + rnd(-2, 2);
        p.vx = Math.cos(ang) * sp; p.vy = Math.sin(ang) * sp;
        p.life = p.max = rr(o.life, rnd(0.4, 0.8));
        p.size = rr(o.size, rnd(3, 7));
        p.g = o.gravity === undefined ? 400 : o.gravity;
        p.drag = o.drag === undefined ? 0.9 : o.drag;
        p.color = o.colors ? o.colors[(Math.random() * o.colors.length) | 0] : (o.color || '#fff');
        p.shape = o.shape || 'circle';
        p.rot = rnd(0, 6.28); p.spin = rnd(-8, 8);
        p.outline = !!o.outline;
        p.back = o.layer === 'back';
      }
    },
    /** texto flutuante. opts {color, size=26, life=0.9, vy=-60} */
    text: function (x, y, str, o) {
      o = o || {};
      if (texts.length > 40) texts.shift();
      texts.push({ x: x, y: y, s: str, c: o.color || '#fff8e6', size: o.size || 26, life: o.life || 0.9, max: o.life || 0.9, vy: o.vy === undefined ? -60 : o.vy });
    },
    shake: function (amp, dur) { if ((amp || 8) >= shakeAmp * (shakeT / Math.max(0.001, shakeDur))) { shakeAmp = amp || 8; shakeDur = shakeT = dur || 0.3; } },
    flash: function (color, alpha, dur) { flashC = color || '#fff'; flashA = alpha === undefined ? 0.5 : alpha; flashDur = flashT = dur || 0.25; },
    /** anel que expande. opts {radius=90, color='#fff', life=0.4, width=8} */
    ring: function (x, y, o) {
      o = o || {};
      if (rings.length > 30) rings.shift();
      rings.push({ x: x, y: y, r: o.radius || 90, c: o.color || '#fff', life: o.life || 0.4, max: o.life || 0.4, w: o.width || 8 });
    },
    explosion: function (x, y, radius) {
      radius = radius || 100;
      FX.ring(x, y, { radius: radius * 1.2, color: '#ffe08a', life: 0.35, width: 14 });
      FX.burst(x, y, { count: 26, colors: ['#ffef7a', '#ffae2e', '#ff6a1e', '#fff'], speed: [150, radius * 5], life: [0.3, 0.7], size: [5, 12], gravity: 200 });
      FX.smoke(x, y, { count: 10, radius: radius * 0.6 });
      FX.shake(12, 0.4);
      FX.flash('#fff3c4', 0.35, 0.25);
      decals.push({ x: x, y: y + radius * 0.3, r: radius * 0.8, life: 6, max: 6, c: 'rgba(40,25,10,' });
      if (decals.length > 12) decals.shift();
    },
    smoke: function (x, y, o) {
      o = o || {};
      var n = o.count || 6, rad = o.radius || 30;
      for (var i = 0; i < n; i++) {
        var p = spawn(); if (!p) return;
        p.x = x + rnd(-rad, rad); p.y = y + rnd(-rad * 0.5, rad * 0.5);
        p.vx = rnd(-20, 20); p.vy = rnd(-60, -20);
        p.life = p.max = rnd(0.6, 1.2); p.size = rnd(14, 28); p.g = -20; p.drag = 0.8;
        p.color = o.color || 'rgba(90,90,90,0.5)'; p.shape = 'smoke'; p.rot = 0; p.spin = 0; p.outline = false; p.back = false;
      }
    },
    /** gota/mancha de impacto */
    splat: function (x, y, color, o) {
      FX.burst(x, y, { count: (o && o.count) || 6, color: color || '#ffe14a', speed: [60, 160], life: [0.2, 0.4], size: [3, 6], gravity: 300 });
    },
    /**
     * Destroço com gravidade que quica no chão (capacete caindo, braço etc.).
     * opts { vx, vy, spin, life=1.5, ground (y do chão), color, w, h, draw(ctx, d) (desenha em 0,0 já rotacionado) }
     */
    debris: function (x, y, o) {
      o = o || {};
      if (debrisList.length > 30) debrisList.shift();
      debrisList.push({ x: x, y: y, vx: o.vx === undefined ? rnd(40, 120) : o.vx, vy: o.vy === undefined ? rnd(-260, -160) : o.vy,
        rot: 0, spin: o.spin === undefined ? rnd(-6, 6) : o.spin, life: o.life || 1.5, max: o.life || 1.5,
        ground: o.ground === undefined ? y + 40 : o.ground, color: o.color || '#888', w: o.w || 16, h: o.h || 10, draw: o.draw });
    },

    /** raio zigue-zague de (x1,y1) a (x2,y2). opts {color='#fff6a0', life=0.25, width=5} */
    bolt: function (x1, y1, x2, y2, o) {
      o = o || {};
      if (bolts.length > 20) bolts.shift();
      var pts = [x1, y1], n = 7;
      for (var i = 1; i < n; i++) { var k = i / n; pts.push(x1 + (x2 - x1) * k + rnd(-10, 10), y1 + (y2 - y1) * k + rnd(-14, 14)); }
      pts.push(x2, y2);
      bolts.push({ pts: pts, c: o.color || '#fff6a0', life: o.life || 0.25, max: o.life || 0.25, w: o.width || 5 });
      FX.burst(x2, y2, { count: 6, color: o.color || '#fff6a0', shape: 'spark', speed: [100, 260], life: [0.15, 0.3], gravity: 0 });
    },
    /** fogo ao longo de uma faixa horizontal (linha inteira) */
    flameRow: function (y, x0, x1) {
      for (var x = x0; x < x1; x += 34) {
        FX.burst(x, y - 10, { count: 3, colors: ['#ffef7a', '#ffae2e', '#ff5a1e'], speed: [40, 140], angle: -Math.PI / 2, spread: 0.9, life: [0.4, 0.8], size: [8, 16], gravity: -200 });
      }
      FX.smoke((x0 + x1) / 2, y - 40, { count: 8, radius: (x1 - x0) / 2 });
      FX.shake(6, 0.3);
    },

    update: function (dt) {
      for (var bi = bolts.length - 1; bi >= 0; bi--) { bolts[bi].life -= dt; if (bolts[bi].life <= 0) bolts.splice(bi, 1); }
      for (var i = nParts - 1; i >= 0; i--) {
        var p = parts[i];
        p.life -= dt;
        if (p.life <= 0) { var t = parts[--nParts]; parts[nParts] = p; parts[i] = t; continue; }
        var d = Math.pow(p.drag, dt * 6);
        p.vx *= d; p.vy = p.vy * d + p.g * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt;
      }
      for (i = texts.length - 1; i >= 0; i--) { var tx = texts[i]; tx.life -= dt; tx.y += tx.vy * dt; tx.vy *= Math.pow(0.2, dt); if (tx.life <= 0) texts.splice(i, 1); }
      for (i = rings.length - 1; i >= 0; i--) { rings[i].life -= dt; if (rings[i].life <= 0) rings.splice(i, 1); }
      for (i = decals.length - 1; i >= 0; i--) { decals[i].life -= dt; if (decals[i].life <= 0) decals.splice(i, 1); }
      for (i = debrisList.length - 1; i >= 0; i--) {
        var b = debrisList[i];
        b.life -= dt;
        if (b.life <= 0) { debrisList.splice(i, 1); continue; }
        b.vy += 900 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.spin * dt;
        if (b.y > b.ground) { b.y = b.ground; b.vy *= -0.35; b.vx *= 0.6; b.spin *= 0.5; if (Math.abs(b.vy) < 40) b.vy = 0; }
      }
      if (shakeT > 0) {
        shakeT -= dt;
        var a = shakeAmp * Math.max(0, shakeT / shakeDur);
        FX.shakeX = (Math.random() * 2 - 1) * a; FX.shakeY = (Math.random() * 2 - 1) * a;
      } else { FX.shakeX = FX.shakeY = 0; shakeAmp = 0; }
      if (flashT > 0) flashT -= dt;
    },

    drawBack: function (ctx) {
      for (var i = 0; i < decals.length; i++) {
        var d = decals[i], a = Math.min(1, d.life / 1.5) * 0.45;
        ctx.fillStyle = d.c + a + ')';
        ctx.beginPath(); ctx.ellipse(d.x, d.y, d.r, d.r * 0.35, 0, 0, Math.PI * 2); ctx.fill();
      }
      drawParts(ctx, true);
    },
    draw: function (ctx) {
      var i;
      for (i = 0; i < rings.length; i++) {
        var r = rings[i], k = 1 - r.life / r.max;
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = r.c; ctx.lineWidth = r.w * (1 - k) + 1;
        ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r * (0.2 + 0.8 * HB.util.ease.outCubic(k)), r.r * 0.6 * (0.2 + 0.8 * HB.util.ease.outCubic(k)), 0, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      for (i = 0; i < bolts.length; i++) {
        var bo = bolts[i], p0 = bo.pts;
        ctx.globalAlpha = Math.min(1, bo.life / bo.max * 1.5);
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        for (var pass = 0; pass < 2; pass++) {
          ctx.beginPath(); ctx.moveTo(p0[0], p0[1]);
          for (var j = 2; j < p0.length; j += 2) ctx.lineTo(p0[j], p0[j + 1]);
          ctx.strokeStyle = pass ? '#ffffff' : bo.c; ctx.lineWidth = pass ? bo.w * 0.4 : bo.w * 1.6; ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      for (i = 0; i < debrisList.length; i++) {
        var b = debrisList[i];
        ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot);
        ctx.globalAlpha = Math.min(1, b.life / 0.4);
        if (b.draw) b.draw(ctx, b); else art.rrect(ctx, -b.w / 2, -b.h / 2, b.w, b.h, 3, b.color, 2.5);
        ctx.restore();
      }
      drawParts(ctx, false);
      for (i = 0; i < texts.length; i++) {
        var t = texts[i];
        ctx.globalAlpha = Math.min(1, t.life / (t.max * 0.4));
        HB.ui.text(ctx, t.s, t.x, t.y, { size: t.size, color: t.c, shadow: false });
      }
      ctx.globalAlpha = 1;
    },
    drawScreen: function (ctx) {
      if (flashT > 0) {
        ctx.globalAlpha = flashA * (flashT / flashDur);
        ctx.fillStyle = flashC; ctx.fillRect(-20, -20, CFG.W + 40, CFG.H + 40);
        ctx.globalAlpha = 1;
      }
    }
  };

  function drawParts(ctx, back) {
    for (var i = 0; i < nParts; i++) {
      var p = parts[i];
      if (p.back !== back) continue;
      var k = p.life / p.max;
      ctx.globalAlpha = Math.min(1, k * 2);
      var s = p.size;
      switch (p.shape) {
        case 'square':
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillStyle = p.color; ctx.fillRect(-s / 2, -s / 2, s, s);
          if (p.outline) { ctx.strokeStyle = CFG.OUTLINE; ctx.lineWidth = 1.5; ctx.strokeRect(-s / 2, -s / 2, s, s); }
          ctx.restore(); break;
        case 'leaf':
          art.leaf(ctx, p.x, p.y, s * 2.2, s * 0.8, p.rot, p.color, 1.5, true); break;
        case 'spark':
          ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(1.5, s * 0.4); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); ctx.stroke(); break;
        case 'star':
          art.sparkle(ctx, p.x, p.y, s, p.color); break;
        case 'smoke':
          ctx.globalAlpha = k * 0.6;
          ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, s * (1.6 - k * 0.6), 0, Math.PI * 2); ctx.fill(); break;
        default:
          ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, s * (0.4 + 0.6 * k), 0, Math.PI * 2); ctx.fill();
          if (p.outline) { ctx.strokeStyle = CFG.OUTLINE; ctx.lineWidth = 1.5; ctx.stroke(); }
      }
    }
    ctx.globalAlpha = 1;
  }
})();
