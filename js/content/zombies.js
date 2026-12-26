/* Horta Brava — zombies.js [zombies]
 * Os 12 zumbis do DESIGN.md §6 + extras (mirim, momoparte). Contrato em docs/ARCHITECTURE.md §7;
 * notas do especialista (campos extras, sons novos, ids extras) em docs/notes-zombies.md.
 *
 * Convenções: draw(ctx, z, game) com origem nos PÉS (0,0), virado para a ESQUERDA, altura ~160px.
 * game === null em pré-visualizações (z.preview = true, z.data = {}).
 * Toda a lógica usa game.rng e dt; Math.random só em efeitos cosméticos.
 *
 * Boneco compartilhado: HB.zombieRig(ctx, z, look) — look = {
 *   coat, sleeve, pants, shirt, tie, shoe, skin, scale, bulk (largura do tronco), belly,
 *   torso(ctx,z,W,H,coat) decoração do tronco (clipada), coatExt (aba do casaco abaixo do quadril),
 *   hat(ctx,z,pose) acessório (origem = centro da cabeça), noHair, hair (variante fixa),
 *   pose(z,pose,look) ajusta ângulos, behind(ctx,z,pose) atrás do corpo, front(ctx,z,pose) na frente,
 *   propF(ctx,z,pose)/propB (desenhado no pulso, antes da mão), freeArm ('front'|'back'), shorts, armW, legW,
 *   eyes ('normal'|'angry'|'tired'|'wide'), headW, headH, skinArms (braço sem manga) }
 */
(function () {
  'use strict';
  var HB = window.HB, art = HB.art, P = art.PAL, U = HB.util, CFG = HB.CFG, grid = HB.grid;
  var OUT = CFG.OUTLINE, PI = Math.PI, PI2 = PI * 2, HALF = PI / 2;
  var ZS = HB.ZOMBIES = HB.ZOMBIES || {};
  var EMPTY = {};
  var TW = CFG.TILE_W;

  function sfx(g, name, o) { if (g && g.sfx) g.sfx(name, o); else if (HB.audio && HB.audio.play) HB.audio.play(name, o); }
  function rnd(a, b) { return a + (b - a) * Math.random(); }   // cosmético
  function fxOk() { return !!HB.fx; }

  /** desenha algo estático com cache (sprite offscreen); fn desenha em coordenadas locais */
  function cached(ctx, key, x, y, w, h, fn) {
    if (!art.drawCached) { fn(ctx); return; }
    art.drawCached(ctx, 'zb:' + key, x, y, w, h, function (c) { c.translate(-x, -y); fn(c); });
  }

  /* =====================================================================
   * Primitivas do boneco
   * ===================================================================== */
  var RX = 0, RY = 0, HX = 0, HY = 0, EX = 0, EY = 0;
  function rot(x, y, a) { var c = Math.cos(a), s = Math.sin(a); RX = x * c - y * s; RY = x * s + y * c; }

  /** traço grosso com contorno por 3 pontos (membro com articulação) */
  function thick3(ctx, x0, y0, x1, y1, x2, y2, w, color, hi) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.strokeStyle = OUT; ctx.lineWidth = w + 6; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke();
    if (hi) {
      ctx.beginPath(); ctx.moveTo(x0 - 1, y0 - w * 0.18); ctx.lineTo(x1 - 1, y1 - w * 0.18); ctx.lineTo(x2 - 1, y2 - w * 0.18);
      ctx.strokeStyle = hi; ctx.lineWidth = w * 0.3; ctx.stroke();
    }
  }
  function thick2(ctx, x0, y0, x1, y1, w, color) {
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    ctx.strokeStyle = OUT; ctx.lineWidth = w + 6; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke();
  }

  /** perna de 2 segmentos (ângulos de direção; HALF = para baixo, > HALF = para frente/esquerda) */
  function leg(ctx, x, y, a1, a2, L, w, pants, shoe, back, o, skin) {
    var kx = x + Math.cos(a1) * L, ky = y + Math.sin(a1) * L;
    var fx = kx + Math.cos(a2) * L, fy = ky + Math.sin(a2) * L;
    var col = back ? art.shade(pants, -0.22) : pants;
    if (o.shorts) {
      var sk = back ? art.shade(skin, -0.2) : skin;
      thick3(ctx, x, y, kx, ky, fx, fy, w * 0.78, sk);
      thick2(ctx, x, y, x + (kx - x) * 0.75, y + (ky - y) * 0.75, w * 1.12, col);
      // meia
      thick2(ctx, kx + (fx - kx) * 0.72, ky + (fy - ky) * 0.72, fx, fy, w * 0.84, back ? '#c9c9c0' : '#f4f4ea');
    } else if (o.boots) {
      thick3(ctx, x, y, kx, ky, fx, fy, w, col, back ? null : art.shade(pants, 0.18));
      var bc = back ? art.shade(o.boots, -0.25) : o.boots;
      thick2(ctx, kx + (fx - kx) * 0.35, ky + (fy - ky) * 0.35, fx, fy - 2, w * 1.18, bc);
    } else thick3(ctx, x, y, kx, ky, fx, fy, w, col, back ? null : art.shade(pants, 0.16));
    // sapato
    ctx.save(); ctx.translate(fx, fy); ctx.rotate((a2 - HALF) * 0.7);
    var sc = shoe || '#3e382f';
    if (back) sc = art.shade(sc, -0.25);
    ctx.beginPath();
    ctx.moveTo(8, -4); ctx.quadraticCurveTo(9, 6, 2, 7); ctx.lineTo(-14, 7);
    ctx.quadraticCurveTo(-21, 6, -19, 0); ctx.quadraticCurveTo(-15, -6, -6, -5); ctx.closePath();
    art.finish(ctx, sc, 3);
    if (!back) { ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(-14, -3, 10, 2.5); }
    ctx.restore();
  }

  /** braço de 2 segmentos; prop(ctx) é desenhado no pulso (já rotacionado pelo antebraço) antes da mão */
  function arm(ctx, x, y, a1, a2, L, w, sleeve, skin, back, prop, z, pz, bare) {
    var ex = x + Math.cos(a1) * L, ey = y + Math.sin(a1) * L;
    var wx = ex + Math.cos(a2) * (L - 2), wy = ey + Math.sin(a2) * (L - 2);
    var sk = back ? art.shade(skin, -0.18) : skin;
    if (bare) thick3(ctx, x, y, ex, ey, wx, wy, w * 0.9, sk);
    else {
      var sl = back ? art.shade(sleeve, -0.22) : sleeve;
      var mx = ex + (wx - ex) * 0.55, my = ey + (wy - ey) * 0.55;
      thick2(ctx, mx, my, wx, wy, w * 0.72, sk);
      thick3(ctx, x, y, ex, ey, mx, my, w, sl, back ? null : art.shade(sleeve, 0.14));
      // punho rasgado
      ctx.save(); ctx.translate(mx, my); ctx.rotate(a2);
      art.poly(ctx, [-2, -w * 0.62, 3, -w * 0.3, 0, 0, 4, w * 0.3, -2, w * 0.62], sl, 2);
      ctx.restore();
    }
    EX = ex; EY = ey; HX = wx; HY = wy;
    if (prop) { ctx.save(); ctx.translate(wx, wy); ctx.rotate(a2); prop(ctx, z, pz); ctx.restore(); }
    // mão
    ctx.save(); ctx.translate(wx, wy); ctx.rotate(a2);
    art.ellipse(ctx, 4, 0, 8.5, 7.5, sk, 3);
    ctx.strokeStyle = art.shade(sk, -0.45); ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(8, -3); ctx.lineTo(13, -4); ctx.moveTo(9, 1); ctx.lineTo(14, 1.5); ctx.moveTo(7, 4.5); ctx.lineTo(11, 6); ctx.stroke();
    ctx.restore();
  }

  function torsoPath(ctx, W, H, ext, belly) {
    var b = ext || 0, bl = belly || 0, Wb = W - 3 + b * 0.18;
    ctx.beginPath();
    ctx.moveTo(-Wb, 4 + b);
    ctx.quadraticCurveTo(-W - 3 - bl, -H * 0.2, -W - 1, -H * 0.55);
    ctx.quadraticCurveTo(-W - 1, -H + 4, -W + 9, -H);
    ctx.lineTo(W - 9, -H);
    ctx.quadraticCurveTo(W + 1, -H + 4, W + 1, -H * 0.5);
    ctx.lineTo(Wb, 4 + b);
    ctx.quadraticCurveTo(0, 9 + b, -Wb, 4 + b);
    ctx.closePath();
  }

  /* ---------------- pose ---------------- */
  var PZ = { bob: 0, lean: 0, thB: 0, shB: 0, thF: 0, shF: 0, uaB: 0, faB: 0, uaF: 0, faF: 0, hx: 0, hy: 0, hr: 0,
    mouth: 0.5, chew: 0, ph: 0, blink: 0, walking: false, eating: false, rot: 0 };
  var PZ_STATIC = { mouth: 0.9, blink: 0, chew: 0, hr: 0 };

  function blinkAt(t, seed) {
    var bt = (t + seed * 7.3) % 4.3;
    return bt < 0.16 ? Math.sin(bt / 0.16 * PI) : 0;
  }
  function basePose(z, o) {
    var p = PZ, t = z.t || 0, st = z.state;
    var walking = st === 'walk' && !(z.data && z.data.hold);
    var eating = st === 'eat';
    var amp = o.stride || 1;
    var ph = (z.walkPhase || 0) * (o.cadence || 2.6);
    p.ph = ph; p.walking = walking; p.eating = eating; p.rot = 0;
    if (walking) {
      var s = Math.sin(ph), c = Math.cos(ph);
      p.bob = -Math.abs(c) * 2.8 * amp;
      p.thF = HALF + s * 0.42 * amp; p.shF = p.thF - Math.max(0, c) * 0.85 * amp;
      p.thB = HALF - s * 0.42 * amp; p.shB = p.thB - Math.max(0, -c) * 0.85 * amp;
      p.lean = -0.07;
      p.uaF = PI - 0.3 + Math.sin(ph + 0.6) * 0.1; p.faF = p.uaF + 0.1 + Math.sin(ph + 1.2) * 0.06;
      p.uaB = PI - 0.18 + Math.sin(ph + 2.4) * 0.1; p.faB = p.uaB + 0.08;
      p.hx = 0; p.hy = Math.sin(ph * 2) * 0.8; p.hr = Math.sin(t * 1.7) * 0.05 + s * 0.03;
      p.mouth = 0.5 + Math.sin(t * 2.3) * 0.14; p.chew = 0;
    } else if (eating) {
      var ch = Math.sin(z.eatPhase || 0);
      p.chew = ch; p.bob = Math.abs(ch) * 1.2;
      p.thF = HALF + 0.2; p.shF = HALF + 0.04; p.thB = HALF - 0.16; p.shB = HALF - 0.04;
      p.lean = -0.17 + ch * 0.04;
      p.uaF = PI - 0.62 - ch * 0.22; p.faF = p.uaF - 0.35 - ch * 0.2;
      p.uaB = PI - 0.42 + ch * 0.2; p.faB = p.uaB - 0.3;
      p.hx = -6 - ch * 3.5; p.hy = 4 + ch * 3.2; p.hr = -0.16 + ch * 0.13;
      p.mouth = 0.35 + 0.65 * Math.abs(ch);
    } else {
      p.bob = Math.sin(t * 2) * 0.8; p.chew = 0;
      p.thF = HALF + 0.12; p.shF = HALF + 0.04; p.thB = HALF - 0.1; p.shB = HALF - 0.03;
      p.lean = -0.05;
      p.uaF = PI - 0.45 + Math.sin(t * 1.6) * 0.05; p.faF = p.uaF + 0.12;
      p.uaB = PI - 0.35 + Math.sin(t * 1.6 + 1) * 0.05; p.faB = p.uaB + 0.1;
      p.hx = 0; p.hy = Math.sin(t * 2) * 1.2; p.hr = Math.sin(t * 1.3) * 0.06;
      p.mouth = 0.45 + Math.sin(t * 2.3) * 0.15;
    }
    p.blink = blinkAt(t, (z.data && z.data.seed) || 0);
    return p;
  }
  /** pose de corrida (Maratonista, Parkour antes do pulo) */
  function runPose(z, p, amp) {
    if (!p.walking) return;
    var ph = (z.walkPhase || 0) * 1.75, s = Math.sin(ph), c = Math.cos(ph);
    p.ph = ph;
    p.bob = -Math.abs(c) * 5 * amp + 2;
    p.thF = HALF + s * 0.7 * amp; p.shF = p.thF - (0.3 + Math.max(0, c) * 1.3) * amp;
    p.thB = HALF - s * 0.7 * amp; p.shB = p.thB - (0.3 + Math.max(0, -c) * 1.3) * amp;
    p.lean = -0.2 * amp;
    p.uaF = HALF - s * 0.85 * amp; p.faF = p.uaF + 1.55;
    p.uaB = HALF + s * 0.85 * amp; p.faB = p.uaB + 1.55;
    p.hr = -0.08 + c * 0.04; p.hy = -1;
    p.mouth = 0.7 + Math.abs(s) * 0.3;
  }

  /* ---------------- cabeça ---------------- */
  function headBase(c, skin, skinD, hw, hh, mk) {
    // pescoço
    art.rrect(c, 0, hh - 12, 11, 17, 4, skinD, 2.5);
    // crânio (levemente quadrado em baixo)
    c.beginPath();
    c.moveTo(-hw + 2, 6);
    c.bezierCurveTo(-hw - 2, -hh * 0.9, hw + 2, -hh * 1.12, hw, 2);
    c.bezierCurveTo(hw - 1, hh * 0.95, -hw + 4, hh * 1.05, -hw + 2, 6);
    c.closePath();
    art.finish(c, art.vol(c, -2, -2, hh, skin), 3);
    // sombra da mandíbula
    c.save(); c.clip();
    art.ellipse(c, 8, hh * 0.95, hw * 1.1, 9, art.rgba(skinD, 0.5), 0);
    c.restore();
    // orelha
    art.ellipse(c, hw - 4, 3, 5.5, 8.5, skinD, 2.5);
    c.strokeStyle = art.shade(skin, -0.45); c.lineWidth = 1.5;
    c.beginPath(); c.arc(hw - 4, 3, 3.2, -1.2, 1.4); c.stroke();
    // marcas (variante)
    
    if (mk === 1) { // pontos de costura
      c.strokeStyle = 'rgba(40,40,30,0.7)'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(8, -16); c.lineTo(14, -4);
      for (var k = 0; k < 3; k++) { var tx = 9.5 + k * 2, ty = -13 + k * 4; c.moveTo(tx - 3, ty + 1); c.lineTo(tx + 3, ty - 1.5); }
      c.stroke();
    } else if (mk === 2) { art.ellipse(c, 10, 9, 5, 3.5, art.rgba(skinD, 0.8), 0); art.circle(c, -17, -14, 2.2, art.rgba(skinD, 0.9), 0); }
    // olheiras
    art.ellipse(c, -11, 2, 9, 4, art.rgba('#4a3a5a', 0.28), 0);
  }
  function drawHead(ctx, z, o, p) {
    var d = z.data || EMPTY;
    var skin = d.skin || o.skin || P.skin, skinD = art.shade(skin, -0.2);
    var hw = o.headW || 23, hh = o.headH || 25, ek = d.eyeK || 1;
    if (o.headBack) o.headBack(ctx, z, p);
    cached(ctx, 'hd:' + skin + '|' + hw + '|' + hh + '|' + (d.mark || 0), -hw - 6, -hh - 8, hw * 2 + 12, hh * 2 + 30, function (c) { headBase(c, skin, skinD, hw, hh, d.mark || 0); });
    // olhos
    var eyes = o.eyes || 'normal', lid = art.shade(skin, -0.12);
    var bigR = 9 * ek, smR = 6.5 * (2 - ek * 0.9);
    if (eyes === 'angry') {
      art.eye(ctx, -11, -4, bigR * 0.85, { lookX: -0.7, pupil: 0.42, sclera: '#f6e9b0', blink: p.blink, angry: 0.45, lid: lid });
      art.eye(ctx, 5, -3, smR * 0.9, { lookX: -0.7, pupil: 0.42, sclera: '#f6e9b0', blink: p.blink, angry: 0.5, lid: lid, side: -1 });
      art.brow(ctx, -11, -15, 18, 0.35, 4.5); art.brow(ctx, 6, -13, 12, -0.3, 4);
    } else if (eyes === 'tired') {
      art.eye(ctx, -11, -4, bigR, { lookX: -0.5, lookY: 0.3, pupil: 0.34, sclera: '#f4f0d0', blink: Math.max(p.blink, 0.35), lid: lid });
      art.eye(ctx, 5, -3, smR, { lookX: -0.5, lookY: 0.3, pupil: 0.34, sclera: '#f4f0d0', blink: Math.max(p.blink, 0.45), lid: lid });
    } else if (eyes === 'wide') {
      art.eye(ctx, -11, -5, bigR * 1.08, { lookX: -0.7, pupil: 0.3, sclera: '#fbf7da', blink: p.blink });
      art.eye(ctx, 5, -4, smR * 1.1, { lookX: -0.7, pupil: 0.3, sclera: '#fbf7da', blink: p.blink });
    } else {
      art.eye(ctx, -11, -5, bigR, { lookX: -0.6, pupil: 0.34, sclera: '#f4f0d0', blink: p.blink });
      art.eye(ctx, 5, -3, smR, { lookX: -0.6, lookY: 0.3, pupil: 0.36, sclera: '#f4f0d0', sad: 0.38, lid: lid, blink: p.blink });
    }
    // nariz
    ctx.beginPath(); ctx.moveTo(-4, 1); ctx.quadraticCurveTo(-9, 8, -3, 8);
    ctx.strokeStyle = art.shade(skin, -0.42); ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.stroke();
    // boca
    if (o.mouth) o.mouth(ctx, z, p);
    else art.mouth(ctx, -8, 14, 17, 'zombie', p.mouth);
    // cabelo
    if (!o.noHair) {
      var hv = o.hair !== undefined ? o.hair : (d.hair || 0);
      ctx.strokeStyle = o.hairColor || '#3a3a2a'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
      ctx.beginPath();
      if (hv === 0) { ctx.moveTo(2, -hh + 1); ctx.quadraticCurveTo(8, -hh - 8, 15, -hh - 2); ctx.moveTo(9, -hh + 2); ctx.quadraticCurveTo(17, -hh - 5, 21, -hh + 6); ctx.moveTo(-5, -hh + 1); ctx.quadraticCurveTo(-4, -hh - 7, 3, -hh - 6); }
      else if (hv === 1) { ctx.moveTo(-16, -hh + 9); ctx.quadraticCurveTo(0, -hh - 4, 20, -hh + 9); ctx.moveTo(-12, -hh + 6); ctx.quadraticCurveTo(4, -hh - 3, 21, -hh + 13); }
      else if (hv === 2) { ctx.moveTo(14, -hh + 4); ctx.lineTo(18, -hh - 4); ctx.moveTo(18, -hh + 7); ctx.lineTo(24, -hh + 1); }
      else { ctx.moveTo(-2, -hh + 1); ctx.lineTo(-6, -hh - 8); ctx.moveTo(2, -hh + 1); ctx.lineTo(3, -hh - 9); ctx.moveTo(6, -hh + 2); ctx.lineTo(11, -hh - 7); }
      ctx.stroke();
    }
    if (o.hat) o.hat(ctx, z, p);
  }

  /* ---------------- boneco completo ---------------- */
  function drawRig(ctx, z, o) {
    o = o || EMPTY;
    var d = z.data || EMPTY;
    var p = basePose(z, o);
    if (o.pose) o.pose(z, p, o);
    var sc = (o.scale || 1) * (d.sc || 1);
    var skin = d.skin || o.skin || P.skin;
    var coat = d.coat || o.coat || '#7a5a3a', sleeve = o.sleeve || coat;
    var pants = o.pants || '#4e5a78';
    var bulk = o.bulk || 1, aw = o.armW || 13, lw = o.legW || 13;
    var W = 21 * bulk, H = 64;
    var lostF = d.armLost && (o.freeArm || 'front') === 'front', lostB = d.armLost && o.freeArm === 'back';
    ctx.save();
    if (sc !== 1) ctx.scale(sc, sc);
    if (p.rot) { ctx.translate(0, -80); ctx.rotate(p.rot); ctx.translate(0, 80); }
    var hipY = -58 + p.bob;
    rot(9 * bulk, -H + 8, p.lean); var sbx = RX, sby = hipY + RY;
    rot(-13 * bulk, -H + 10, p.lean); var sfx_ = RX, sfy = hipY + RY;
    rot(-9 + (o.headDX || 0), -H - 22 + (o.headDY || 0), p.lean); var hx = RX + p.hx, hy = hipY + RY + p.hy;

    if (o.behind) o.behind(ctx, z, p);
    // braço de trás
    if (!o.noBackArm) {
      if (lostB) art.rrect(ctx, sbx - 6, sby - 7, 13, 14, 5, art.shade(sleeve, -0.3), 3);
      else arm(ctx, sbx, sby, p.uaB, p.faB, 24 * (o.armL || 1), aw, sleeve, skin, true, o.propB, z, p, o.skinArms);
    }
    // pernas
    leg(ctx, 5, hipY, p.thB, p.shB, 27, lw, pants, o.shoe, true, o, skin);
    leg(ctx, -5, hipY, p.thF, p.shF, 27, lw, pants, o.shoe, false, o, skin);
    // quadril
    art.rrect(ctx, -W + 4, hipY - 10, (W - 4) * 2, 16, 6, pants, 3);
    // tronco
    ctx.save();
    ctx.translate(0, hipY); ctx.rotate(p.lean);
    var ext = o.coatExt || 0, bl = o.belly || 0;
    cached(ctx, 'tr:' + z.id + '|' + coat + '|' + (d.tie || '') + '|' + (d.skin || '') + '|' + (d.num || ''), -W - 16 - bl, -H - 20, W * 2 + 32 + bl, H + ext + 40, function (c) {
      torsoPath(c, W, H, ext, bl);
      art.finish(c, art.lin(c, -W, -H, W, 0, art.shade(coat, 0.16), coat, art.shade(coat, -0.22)), 0);
      if (o.torso) { c.save(); torsoPath(c, W, H, ext, bl); c.clip(); o.torso(c, z, W, H, coat, p); c.restore(); }
      torsoPath(c, W, H, ext, bl);
      c.lineWidth = 3; c.strokeStyle = OUT; c.lineJoin = 'round'; c.stroke();
    });
    if (o.torsoOver) o.torsoOver(ctx, z, W, H, coat, p);
    ctx.restore();
    // cabeça
    if (!d.headOff) {
      ctx.save(); ctx.translate(hx, hy); ctx.rotate(p.hr);
      drawHead(ctx, z, o, p);
      ctx.restore();
    } else {
      // pescoço cortado
      art.ellipse(ctx, hx + 2, hy + 16, 9, 5, '#6a2a2a', 2.5);
    }
    // braço da frente
    if (!o.noFrontArm) {
      if (lostF) art.rrect(ctx, sfx_ - 7, sfy - 7, 14, 15, 5, art.shade(sleeve, -0.1), 3);
      else arm(ctx, sfx_, sfy, p.uaF, p.faF, 24 * (o.armL || 1), aw, sleeve, skin, false, o.propF, z, p, o.skinArms);
    }
    if (o.front) o.front(ctx, z, p);
    ctx.restore();
  }
  HB.zombieRig = drawRig;
  HB.zombieHead = drawHead;

  /* =====================================================================
   * Comportamentos compartilhados
   * ===================================================================== */
  var COATS = ['#7a5a3a', '#6b5d4f', '#5b6a7c', '#7a4a4a', '#5f6b4a'];
  var TIES = ['#c0392b', '#2f6fb0', '#8e44ad', '#d4a017', '#2e8b57'];

  function vary(z, g, def) {
    var r = g.rng, d = z.data;
    d.sc = def.noVary ? 1 : r.range(0.95, 1.05);
    d.tone = r.range(-0.09, 0.09);
    var base = def.skin || P.skin;
    d.skin = art.shade(base, Math.round(d.tone * 100) / 100);
    d.hair = r.int(0, 3);
    d.mark = r.int(0, 2);
    d.seed = r();
    d.eyeK = r.range(0.9, 1.1);
    if (def.varyCoat) d.coat = r.pick(def.varyCoat);
    if (def.varyTie) d.tie = r.pick(def.varyTie);
  }
  function armDebris(z, look) {
    var d = z.data, sc = (look.scale || 1) * (d.sc || 1);
    var sleeve = look.sleeve || d.coat || look.coat || '#7a5a3a', skin = d.skin || P.skin, bare = look.skinArms;
    HB.fx.debris(z.x - 22 * sc, z.y - 108 * sc, { vx: -50 + rnd(-20, 20), vy: -160, spin: rnd(-8, -4), ground: z.y - 4, life: 1.3,
      draw: function (c) {
        c.scale(sc, sc);
        if (bare) thick2(c, 18, 0, -16, 0, 11, skin);
        else { thick2(c, 0, 0, -16, 0, 9, skin); thick2(c, 18, 0, 0, 0, 13, sleeve); }
        art.ellipse(c, -20, 0, 8.5, 7.5, skin, 3);
      } });
    for (var i = 0; i < 4; i++) HB.fx.burst(z.x - 14 * sc, z.y - 108 * sc, { count: 4, colors: ['#6f8f55', '#9bb87a', '#5a3a2a'], speed: [40, 120], life: [0.3, 0.6], size: [2, 4], gravity: 500 });
  }
  function checkArm(z, g, def) {
    if (!z.data.armLost && def.armLoss !== false && z.hp < z.maxHp * 0.5 && z.hp > 0) {
      z.data.armLost = true;
      if (fxOk()) armDebris(z, def.look || EMPTY);
    }
  }
  /** cabeça que voa na morte normal (o core derruba o corpo) */
  function headPop(z, g, def) {
    var look = def.look || EMPTY, d = z.data, sc = (look.scale || 1) * (d.sc || 1);
    d.headOff = true;
    HB.fx.debris(z.x - 8 * sc, z.y - 144 * sc, { vx: rnd(30, 90), vy: rnd(-330, -250), spin: rnd(4, 9), ground: z.y + 2, life: 1.5,
      draw: function (c) { c.scale(sc, sc); drawHead(c, z, look, PZ_STATIC); } });
    HB.fx.burst(z.x - 6 * sc, z.y - 124 * sc, { count: 8, colors: ['#6f8f55', '#4a6a3a', '#8a3a3a'], speed: [60, 160], life: [0.3, 0.6], size: [2, 5], gravity: 500 });
  }

  /** registra um zumbi envolvendo init/update/onDeath com a variação e os detalhes comuns */
  function reg(def) {
    var init = def.init, upd = def.update, death = def.onDeath, look = def.look;
    def.init = function (z, g) { vary(z, g, def); if (init) init(z, g); };
    def.update = function (z, dt, g) {
      if (def.armLoss !== false) checkArm(z, g, def);
      return upd ? upd(z, dt, g) : undefined;
    };
    def.onDeath = function (z, g, kind) {
      if (death) death(z, g, kind);
      if (kind === 'normal' && look && def.headPop !== false && fxOk() && Math.random() < 0.7) headPop(z, g, def);
    };
    if (!def.draw && look) def.draw = function (ctx, z) { drawRig(ctx, z, look); };
    ZS[def.id] = def;
    return def;
  }

  /** marcador cosmético desenhado pelo fx por cima das entidades (telegráfo do chefe etc.) */
  function marker(x, y, life, drawFn) {
    if (!fxOk() || !HB.fx.debris) return;
    HB.fx.debris(x, y, { vx: 0, vy: 0, spin: 0, ground: y, life: life, draw: function (c, dd) { c.globalAlpha = 1; drawFn(c, 1 - dd.life / dd.max, dd); } });
  }
  function dust(x, y, n, big) {
    if (!fxOk()) return;
    HB.fx.burst(x, y, { count: n || 10, colors: ['#b59a6a', '#8a7450', '#d8c49a'], speed: big ? [80, 260] : [40, 140], angle: -HALF, spread: 2.6, life: [0.35, 0.7], size: big ? [5, 10] : [3, 7], gravity: 380, layer: 'back' });
  }

  /* =====================================================================
   * Decorações de tronco
   * ===================================================================== */
  function decoSuit(ctx, z, W, H, coat) {
    var tie = (z.data && z.data.tie) || '#c0392b';
    var sd = art.shade(coat, -0.3);
    // camisa
    art.poly(ctx, [-13, -H - 1, 6, -H - 1, -2, -H + 30], '#ece6d2', 2.5);
    // lapelas
    art.poly(ctx, [-13, -H, -2, -H + 30, -17, -H + 18], art.shade(coat, 0.08), 2.5);
    art.poly(ctx, [6, -H, -2, -H + 30, 9, -H + 16], art.shade(coat, -0.08), 2.5);
    // gravata torta
    art.poly(ctx, [-6, -H + 2, -1, -H + 2, 1, -H + 22, -4, -H + 30, -8, -H + 21], tie, 2.5);
    art.rrect(ctx, -7, -H + 1, 6, 5, 2, art.shade(tie, -0.2), 2);
    // botões
    art.circle(ctx, -6, -H + 38, 2.6, sd, 1.5); art.circle(ctx, -6, -H + 50, 2.6, sd, 1.5);
    // remendo
    art.rrect(ctx, 7, -H + 34, 11, 10, 2, art.shade(coat, -0.32), 2);
    ctx.strokeStyle = 'rgba(255,240,200,0.55)'; ctx.lineWidth = 1.2; ctx.setLineDash([2, 2]);
    ctx.strokeRect(8.5, -H + 35.5, 8, 7); ctx.setLineDash([]);
    // barra rasgada
    ctx.fillStyle = sd;
    ctx.beginPath(); ctx.moveTo(-W, 6); ctx.lineTo(-W + 6, -2); ctx.lineTo(-W + 11, 4); ctx.lineTo(-W + 16, -3); ctx.lineTo(-W + 20, 8); ctx.closePath(); ctx.fill();
  }

  /* =====================================================================
   * 1. Zumbi Comum
   * ===================================================================== */
  var lookComum = { coat: '#7a5a3a', pants: '#4e5a78', torso: decoSuit };
  reg({
    id: 'comum', name: 'Zumbi Comum', hp: 200, speed: 1, weight: 1,
    desc: 'Arrasta os pés pela calçada atrás de um lanchinho verde. Não é muito esperto, mas nunca desiste.',
    stats: 'Vida: 200 · Velocidade: normal · Mordida: 100/s',
    varyCoat: COATS, varyTie: TIES,
    look: lookComum
  });

  /* =====================================================================
   * 2. Porta-Estandarte
   * ===================================================================== */
  function flagProp(ctx, z) {
    // no pulso, rotacionado pelo antebraço (eixo +x = direção do antebraço). Desfaz a rotação para o mastro ficar quase vertical.
    var t = z.t || 0;
    ctx.save();
    ctx.rotate(-PZ.faF - 0.08);   // desfaz o antebraço: -y = para cima
    art.rrect(ctx, -3.5, -100, 7, 136, 3.5, art.lin(ctx, -3, 0, 4, 0, '#c58a4a', '#7a4a22'), 2.5);
    art.circle(ctx, 0, -104, 6, art.vol(ctx, 0, -104, 6, '#ffd24a'), 2.5);
    // tecido ondulando para trás (direita)
    var wv = Math.sin(t * 5.5), wv2 = Math.sin(t * 5.5 - 1.6);
    ctx.beginPath();
    ctx.moveTo(2, -98);
    ctx.bezierCurveTo(20, -104 + wv * 4, 42, -92 + wv2 * 5, 66, -98 + wv * 6);
    ctx.lineTo(56, -80 + wv2 * 3); ctx.lineTo(68, -62 + wv * 5);
    ctx.bezierCurveTo(44, -58 + wv2 * 5, 22, -66 + wv * 3, 2, -56);
    ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, -98, 66, -60, '#ff5a4a', '#c0261e'), 3);
    // cérebro estampado
    var bx = 28, by = -78 + wv2 * 2;
    art.ellipse(ctx, bx, by, 12, 9, '#ffb6c8', 2);
    ctx.strokeStyle = '#d0708a'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(bx, by - 8); ctx.quadraticCurveTo(bx - 3, by, bx + 1, by + 8);
    ctx.moveTo(bx - 9, by - 2); ctx.quadraticCurveTo(bx - 5, by - 5, bx - 3, by + 1);
    ctx.moveTo(bx + 4, by - 4); ctx.quadraticCurveTo(bx + 9, by - 2, bx + 6, by + 4); ctx.stroke();
    // furinhos
    art.circle(ctx, 50, -70 + wv * 3, 2.5, 'rgba(60,10,10,0.6)', 0);
    ctx.restore();
  }
  function poseFlag(z, p) {
    var ph = p.ph || 0;
    p.uaF = PI + 0.85 + Math.sin(ph) * 0.04; p.faF = PI + 1.3 + Math.sin(ph + 0.5) * 0.05;
    if (p.eating) { p.uaF = PI + 0.7; p.faF = PI + 1.25; }
  }
  var lookFlag = { coat: '#4a6e8a', pants: '#3e4458', torso: function (ctx, z, W, H, coat) {
    decoSuit(ctx, z, W, H, coat);
    // faixa diagonal
    ctx.beginPath(); ctx.moveTo(W, -H + 2); ctx.lineTo(W + 4, -H + 14); ctx.lineTo(-W, 2); ctx.lineTo(-W - 2, -10); ctx.closePath();
    art.finish(ctx, art.lin(ctx, -W, 0, W, -H, '#ffd24a', '#e8a21e'), 2.5);
  }, pose: poseFlag, propF: flagProp, freeArm: 'back' };
  reg({
    id: 'estandarte', name: 'Zumbi Porta-Estandarte', hp: 200, speed: 1.15, weight: 1,
    desc: 'Chega na frente de cada grande horda balançando a bandeira. Ninguém sabe quem bordou o cérebro.',
    stats: 'Vida: 200 · Velocidade: um pouco rápido · Anuncia grandes hordas',
    bounds: { x: -90, y: -272, w: 190, h: 290 }, varyTie: TIES,
    look: lookFlag
  });

  /* =====================================================================
   * 3. Capacete de Obra (armadura)
   * ===================================================================== */
  function armorStage(z) {
    if (!z.maxArmor) return 0;
    var k = z.armor / z.maxArmor;
    return k > 0.66 ? 0 : k > 0.33 ? 1 : 2;
  }
  function drawHardHat(ctx, stage) {
    ctx.beginPath();
    ctx.moveTo(-28, 3);
    ctx.bezierCurveTo(-29, -22, -14, -31, 2, -31);
    if (stage >= 2) { ctx.quadraticCurveTo(8, -24, 14, -29); ctx.bezierCurveTo(24, -24, 29, -14, 28, 3); }
    else ctx.bezierCurveTo(19, -31, 29, -20, 28, 3);
    ctx.closePath();
    art.finish(ctx, art.lin(ctx, -10, -31, 6, 3, '#fff06a', '#ffcf2a', '#e8961a'), 3);
    // nervura central
    ctx.beginPath(); ctx.moveTo(-4, 2); ctx.lineTo(-4, -28); ctx.quadraticCurveTo(1, -31, 6, -29); ctx.lineTo(6, 2); ctx.closePath();
    art.finish(ctx, art.rgba('#fff7a0', 0.7), 2);
    // aba
    ctx.beginPath(); ctx.moveTo(-38, 4); ctx.quadraticCurveTo(-36, -3, -26, -1); ctx.lineTo(28, -1); ctx.quadraticCurveTo(33, 0, 33, 5);
    ctx.quadraticCurveTo(0, 9, -38, 4); ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, -2, 0, 8, '#ffd23a', '#d9861a'), 3);
    // brilho
    art.ellipse(ctx, -15, -17, 6, 3.5, 'rgba(255,255,255,0.7)', 0, -0.7);
    // adesivo
    art.rrect(ctx, 10, -16, 11, 7, 2, '#e8473a', 1.5);
    if (stage >= 1) {
      ctx.strokeStyle = '#7a4a10'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-18, -24); ctx.lineTo(-13, -16); ctx.lineTo(-17, -9); ctx.moveTo(-13, -16); ctx.lineTo(-8, -14); ctx.stroke();
      art.ellipse(ctx, 18, -8, 5, 3, 'rgba(150,90,20,0.55)', 0);
    }
    if (stage >= 2) {
      art.poly(ctx, [20, -1, 26, -12, 29, 3], '#5a3a10', 2);
      ctx.strokeStyle = '#7a4a10'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(4, -28); ctx.lineTo(9, -19); ctx.lineTo(4, -11); ctx.lineTo(10, -4); ctx.stroke();
      art.ellipse(ctx, 9, -24, 5, 2.5, 'rgba(110,60,10,0.6)', 0);
    }
  }
  function hatHard(ctx, z) {
    if (!(z.armor > 0)) return;
    var st = armorStage(z);
    ctx.save(); ctx.translate(1 + st * 2, -16 + st); ctx.rotate(-0.1 - st * 0.11);
    cached(ctx, 'hh' + st, -42, -36, 80, 48, function (c) { drawHardHat(c, st); });
    ctx.restore();
  }
  function decoVest(ctx, z, W, H) {
    // camisa azul por baixo + colete laranja
    art.poly(ctx, [-12, -H - 1, 7, -H - 1, -2, -H + 22], '#7fa6d0', 2.5);
    ctx.beginPath(); ctx.moveTo(-W - 4, -H + 4); ctx.lineTo(-11, -H + 2); ctx.lineTo(-3, -H + 26); ctx.lineTo(-4, 10); ctx.lineTo(-W - 4, 10); ctx.closePath();
    art.finish(ctx, art.lin(ctx, -W, 0, 0, 0, '#ff9a3a', '#f06a1a'), 2.5);
    ctx.beginPath(); ctx.moveTo(W + 4, -H + 4); ctx.lineTo(8, -H + 2); ctx.lineTo(0, -H + 26); ctx.lineTo(1, 10); ctx.lineTo(W + 4, 10); ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, 0, W, 0, '#f87a28', '#d9560f'), 2.5);
    // faixas refletivas
    art.rrect(ctx, -W - 2, -H + 34, W * 2 + 4, 6, 1, '#e8eef2', 1.5);
    art.rrect(ctx, -W - 2, -H + 46, W * 2 + 4, 6, 1, '#e8eef2', 1.5);
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(-W, -H + 35, W * 2, 1.5);
    // bolso
    art.rrect(ctx, 6, -H + 18, 9, 9, 2, '#e05a10', 1.5);
  }
  function hatDebris(z, g, drawFn, sc, h) {
    if (!fxOk()) return;
    HB.fx.debris(z.x - 6 * sc, z.y - (h || 166) * sc, { vx: rnd(70, 110), vy: rnd(-280, -230), spin: rnd(5, 8), ground: z.y - 6, life: 1.5,
      draw: function (c) { c.scale(sc, sc); drawFn(c); } });
  }
  reg({
    id: 'capacete', name: 'Zumbi de Capacete de Obra', hp: 200, armor: 370, speed: 1, weight: 2,
    desc: 'Achou um capacete na obra e agora se acha invencível. Quase é: o capacete amassa e cai depois de muita milhada.',
    stats: 'Vida: 200 + capacete 370 · Velocidade: normal',
    bounds: { x: -90, y: -214, w: 178, h: 232 },
    look: { coat: '#3f6aa0', pants: '#5a4a3a', shoe: '#6a4a2a', torso: decoVest, hat: hatHard, noHair: false },
    onArmorBreak: function (z, g) {
      var sc = z.data.sc || 1;
      hatDebris(z, g, function (c) { drawHardHat(c, 2); }, sc);
      if (fxOk()) HB.fx.burst(z.x - 8, z.y - 165 * sc, { count: 12, colors: ['#ffd23a', '#f2a81e', '#fff27a'], shape: 'square', speed: [80, 220], life: [0.4, 0.8], size: [3, 6], gravity: 700, outline: true });
    }
  });

  /* =====================================================================
   * 4. Panela-de-Pressão (armadura pesada)
   * ===================================================================== */
  function drawPot(ctx, stage, t) {
    // alça comprida (cabo de baquelite) para trás
    art.rrect(ctx, 14, -34, 38, 8, 4, '#2e2a2a', 2.5);
    art.rrect(ctx, 44, -35, 10, 10, 3, '#3e3838', 2);
    // corpo
    ctx.beginPath();
    ctx.moveTo(-28, -26); ctx.lineTo(28, -26);
    ctx.lineTo(29, 2); ctx.quadraticCurveTo(0, 9, -29, 2); ctx.closePath();
    art.finish(ctx, art.lin(ctx, -28, 0, 29, 0, '#f4f7fa', '#c5ced6', '#7c8893'), 3);
    // reflexo vertical
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillRect(-19, -23, 5, 24);
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(-11, -23, 3, 24);
    // aro
    art.rrect(ctx, -31, -30, 62, 7, 3.5, art.lin(ctx, -30, 0, 30, 0, '#ffffff', '#aab4bd', '#6e7a85'), 2.5);
    // alças laterais
    art.rrect(ctx, -40, -18, 13, 7, 3, '#2e2a2a', 2);
    // tampa
    ctx.beginPath(); ctx.ellipse(0, -31, 27, 7, 0, PI, PI2); ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, -38, 0, -30, '#ffffff', '#b5bfc8'), 2.5);
    // válvula
    art.rrect(ctx, -4, -46, 8, 12, 2, '#8a96a0', 2);
    art.ellipse(ctx, 0, -47, 7, 4, '#2e2a2a', 2);
    art.circle(ctx, 0, -51, 3.5, '#e8473a', 1.8);
    if (t !== null && t !== undefined) potSteam(ctx, t);
    if (stage >= 1) {
      art.ellipse(ctx, 12, -12, 8, 6, 'rgba(60,70,80,0.7)', 1.5);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(12, -12, 6, PI * 1.1, PI * 1.6); ctx.stroke();
      art.ellipse(ctx, -6, -6, 5, 4, 'rgba(60,70,80,0.65)', 1.5);
      ctx.strokeStyle = '#3a3f44'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-24, -22); ctx.lineTo(-18, -14); ctx.stroke();
    }
    if (stage >= 2) {
      art.ellipse(ctx, -14, -16, 10, 7, 'rgba(50,60,70,0.75)', 1.5);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(-14, -16, 9, PI * 1.1, PI * 1.6); ctx.stroke();
      art.poly(ctx, [-29, -4, -22, 2, -29, 2], '#5a636b', 2);
      ctx.strokeStyle = '#3a3f44'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(20, -24); ctx.lineTo(15, -15); ctx.lineTo(21, -7); ctx.lineTo(17, 0); ctx.stroke();
      art.ellipse(ctx, 22, -3, 4, 3, 'rgba(60,70,80,0.5)', 0);
    }
  }
  function potSteam(ctx, t) {
    var s = (t * 1.3) % 1;
    ctx.save(); ctx.globalAlpha *= (1 - s) * 0.8;
    art.circle(ctx, 3 + s * 8, -58 - s * 22, 5 + s * 7, 'rgba(255,255,255,0.85)', 0);
    ctx.restore();
  }
  function hatPot(ctx, z) {
    if (!(z.armor > 0)) return;
    var st = armorStage(z);
    ctx.save(); ctx.translate(st * 2, -12 + st); ctx.rotate(-0.05 - st * 0.1);
    cached(ctx, 'pot' + st, -44, -56, 102, 68, function (c) { drawPot(c, st, null); });
    if (st < 2) potSteam(ctx, z.t || 0);
    ctx.restore();
  }
  function decoApron(ctx, z, W, H, coat) {
    // camisa listrada
    ctx.strokeStyle = art.shade(coat, 0.35); ctx.lineWidth = 4;
    for (var x = -W - 4; x < W + 6; x += 10) { ctx.beginPath(); ctx.moveTo(x, -H); ctx.lineTo(x, 10); ctx.stroke(); }
    // avental
    ctx.beginPath(); ctx.moveTo(-14, -H + 14); ctx.lineTo(10, -H + 14); ctx.lineTo(16, 12); ctx.lineTo(-W - 6, 12); ctx.lineTo(-W + 2, -H + 32); ctx.lineTo(-14, -H + 30); ctx.closePath();
    art.finish(ctx, art.lin(ctx, -W, 0, W, 0, '#fffdf2', '#e2dccb'), 2.5);
    art.rrect(ctx, -12, -H + 40, 16, 11, 3, '#f2d6dc', 2);
    // florzinha
    art.circle(ctx, -6, -H + 24, 3.5, '#ff7a9a', 1.5); art.circle(ctx, -6, -H + 24, 1.4, '#ffd24a', 0);
    // cordões
    ctx.strokeStyle = '#e2dccb'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(-14, -H + 14); ctx.lineTo(-10, -H); ctx.moveTo(10, -H + 14); ctx.lineTo(8, -H); ctx.stroke();
  }
  reg({
    id: 'panela', name: 'Zumbi Panela-de-Pressão', hp: 200, armor: 1100, speed: 1, weight: 4,
    desc: 'Saiu da cozinha com a panela de pressão na cabeça e o feijão ainda no fogo. Aguenta uma chuva de milho antes de amassar.',
    stats: 'Vida: 200 + panela 1100 · Velocidade: normal',
    bounds: { x: -86, y: -250, w: 186, h: 268 },
    look: { coat: '#b04a6a', pants: '#4a4a5a', shoe: '#6a3a4a', torso: decoApron, hat: hatPot, noHair: true },
    onArmorBreak: function (z, g) {
      var sc = z.data.sc || 1;
      hatDebris(z, g, function (c) { drawPot(c, 2, null); }, sc, 160);
      if (fxOk()) {
        HB.fx.burst(z.x - 8, z.y - 165 * sc, { count: 14, colors: ['#e8eef2', '#9aa6ad', '#ffffff'], shape: 'spark', speed: [120, 300], life: [0.2, 0.45], gravity: 300 });
        HB.fx.smoke(z.x, z.y - 180 * sc, { count: 5, radius: 14, color: 'rgba(255,255,255,0.6)' });
      }
    }
  });

  /* =====================================================================
   * 5. Maratonista
   * ===================================================================== */
  function decoSinglet(ctx, z, W, H, coat) {
    // cavas do regata (pele nos ombros)
    var skin = (z.data && z.data.skin) || P.skin;
    art.ellipse(ctx, -W - 2, -H + 4, 9, 13, skin, 2.5);
    art.ellipse(ctx, W + 2, -H + 4, 9, 13, skin, 2.5);
    art.ellipse(ctx, -2, -H - 3, 11, 8, skin, 2.5);
    // faixa lateral
    ctx.fillStyle = '#ffffff'; ctx.fillRect(W - 7, -H + 8, 4, H);
    // número de peito
    art.rrect(ctx, -15, -H + 22, 24, 20, 2, '#fffdf2', 2);
    ctx.fillStyle = '#1f2a44'; ctx.font = '900 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((z.data && z.data.num) || '42', -3, -H + 33);
    art.circle(ctx, -12, -H + 25, 1.4, '#c0c0c0', 0); art.circle(ctx, 6, -H + 25, 1.4, '#c0c0c0', 0);
  }
  function headband(ctx, z) {
    var t = z.t || 0, f = Math.sin(t * 14);
    // pontas tremulando para trás
    art.poly(ctx, [20, -14, 38, -18 + f * 4, 34, -10 + f * 3], '#e8473a', 2);
    art.poly(ctx, [20, -12, 34, -6 + f * 3, 28, -2 - f * 2], '#c0261e', 2);
    cached(ctx, 'band', -28, -24, 56, 24, function (c) {
      c.beginPath(); c.moveTo(-24, -12); c.quadraticCurveTo(0, -20, 24, -14); c.lineTo(24, -6); c.quadraticCurveTo(0, -12, -24, -4); c.closePath();
      art.finish(c, art.lin(c, 0, -20, 0, -4, '#ff6a5a', '#d0302a'), 2.5);
      c.fillStyle = '#fff'; c.fillRect(-6, -15, 10, 2.5);
    });
    // gota de suor
    var s = (t * 1.7) % 1;
    if (s < 0.7) art.ellipse(ctx, -24, -2 + s * 16, 2.5, 3.5, 'rgba(160,220,255,0.9)', 1.2);
  }
  reg({
    id: 'corredor', name: 'Zumbi Maratonista', hp: 150, speed: 2.2, weight: 2,
    desc: 'Treinou a vida inteira para essa corrida. A linha de chegada é a sua horta.',
    stats: 'Vida: 150 · Velocidade: muito rápido',
    init: function (z, g) { z.data.num = String(g.rng.int(10, 99)); },
    look: { coat: '#2f8adf', pants: '#1f2a44', shoe: '#ff6a3a', torso: decoSinglet, hat: headband, shorts: true, skinArms: true,
      eyes: 'wide', pose: function (z, p) { runPose(z, p, 1); } }
  });

  /* =====================================================================
   * 6. Parkour
   * ===================================================================== */
  function decoHoodie(ctx, z, W, H, coat) {
    var dk = art.shade(coat, -0.25);
    // capuz atrás do pescoço
    ctx.beginPath(); ctx.moveTo(-6, -H - 2); ctx.quadraticCurveTo(10, -H - 14, W + 2, -H + 6); ctx.lineTo(W - 4, -H + 12); ctx.quadraticCurveTo(6, -H + 2, -6, -H + 4); ctx.closePath();
    art.finish(ctx, dk, 2.5);
    // cordões
    ctx.strokeStyle = '#f4f0e0'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-9, -H + 4); ctx.lineTo(-11, -H + 20); ctx.moveTo(-3, -H + 4); ctx.lineTo(-2, -H + 18); ctx.stroke();
    art.circle(ctx, -11, -H + 21, 2, '#f4f0e0', 1); art.circle(ctx, -2, -H + 19, 2, '#f4f0e0', 1);
    // bolso canguru
    ctx.beginPath(); ctx.moveTo(-W + 2, -10); ctx.lineTo(-W + 8, -26); ctx.lineTo(8, -26); ctx.lineTo(14, -10); ctx.closePath();
    art.finish(ctx, art.shade(coat, -0.12), 2);
    // listra
    ctx.fillStyle = '#ffd24a'; ctx.fillRect(-W - 4, -H + 30, W * 2 + 8, 4);
    // punho
    ctx.fillStyle = dk; ctx.fillRect(-W - 4, -2, W * 2 + 8, 8);
  }
  function capBack(ctx) { cached(ctx, 'capb', -32, -46, 76, 58, capBackDraw); }
  function capBackDraw(ctx) {
    // boné virado para trás
    ctx.save(); ctx.translate(2, -16); ctx.rotate(-0.12);
    art.rrect(ctx, 16, -2, 22, 7, 3.5, '#d02a3a', 2.5);  // aba para trás
    ctx.beginPath(); ctx.moveTo(-24, 4); ctx.bezierCurveTo(-25, -18, -8, -24, 2, -24); ctx.bezierCurveTo(16, -24, 25, -16, 24, 4); ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, -24, 0, 4, '#ff5a5a', '#c0202e'), 3);
    art.circle(ctx, 0, -24, 3, '#ffd24a', 1.5);
    art.rrect(ctx, -8, -12, 14, 8, 2, '#fff', 1.5);
    ctx.restore();
  }
  function poseParkour(z, p) {
    var d = z.data || EMPTY;
    if (z.state === 'jump') {
      var jt = d.jt || 0;
      if (jt < 0.16) { // agachar
        var k = jt / 0.16;
        p.bob = 10 * k; p.thF = HALF + 0.9 * k; p.shF = HALF - 0.6 * k; p.thB = HALF + 0.5 * k; p.shB = HALF - 0.9 * k;
        p.lean = -0.25 * k; p.uaF = HALF - 0.6 * k; p.faF = p.uaF + 0.6; p.uaB = HALF - 0.8 * k; p.faB = p.uaB + 0.5;
      } else if (jt < 0.78) { // no ar: encolhe e gira
        var u = (jt - 0.16) / 0.62;
        p.bob = -4; p.thF = HALF + 1.3; p.shF = HALF - 0.9; p.thB = HALF + 1.0; p.shB = HALF - 1.2;
        p.lean = -0.4 + u * 0.3; p.rot = -Math.sin(u * PI) * 0.35;
        p.uaF = PI + 0.7 - u * 0.6; p.faF = p.uaF + 0.3; p.uaB = PI + 0.4 - u * 0.5; p.faB = p.uaB + 0.3;
        p.mouth = 1;
      } else { // aterrissa
        var v = Math.min(1, (jt - 0.78) / 0.2);
        p.bob = 10 * (1 - v); p.thF = HALF + 0.7 * (1 - v) + 0.1; p.shF = HALF - 0.4 * (1 - v); p.thB = HALF + 0.2 * (1 - v); p.shB = HALF - 0.6 * (1 - v);
        p.lean = -0.25 * (1 - v); p.uaF = PI - 0.9; p.faF = p.uaF + 0.2; p.uaB = PI - 0.5; p.faB = p.uaB + 0.2;
      }
      return;
    }
    if (!d.jumped) runPose(z, p, 0.8);
  }
  reg({
    id: 'parkour', name: 'Zumbi do Parkour', hp: 300, speed: 1.8, weight: 3,
    desc: 'Pula por cima da primeira planta que encontra, com estilo. Depois do salto fica cansado e anda devagar. Coco-Muralha é alto demais para ele.',
    stats: 'Vida: 300 · Rápido até pular, depois normal',
    bounds: { x: -96, y: -210, w: 186, h: 230 },
    look: { coat: '#6a4ab0', pants: '#2e3440', shoe: '#2fd08a', torso: decoHoodie, hat: capBack, noHair: true, pose: poseParkour },
    onReachPlant: function (z, p, g) {
      if (z.data.jumped || p.def.tall) return false;
      z.state = 'jump'; z.data.jt = 0; z.data.fromX = z.x; z.data.toX = p.x - 64; z.target = null;
      return true;
    },
    update: function (z, dt, g) {
      var d = z.data;
      if (z.state !== 'jump') return;
      var prev = d.jt;
      d.jt += dt * z.mul;
      if (prev < 0.16 && d.jt >= 0.16) { z.noBlock = true; z.untargetable = true; sfx(g, 'jump'); dust(z.x, z.y, 8); }
      if (d.jt >= 0.16 && d.jt < 0.78) {
        var u = (d.jt - 0.16) / 0.62;
        z.x = U.lerp(d.fromX, d.toX, U.ease.inOutSine(u));
        z.yOff = -Math.sin(u * PI) * 96;
      }
      if (prev < 0.78 && d.jt >= 0.78) {
        z.x = d.toX; z.yOff = 0; z.noBlock = false; z.untargetable = false;
        sfx(g, 'land'); dust(z.x, z.y, 12, true);
        if (fxOk()) HB.fx.ring(z.x, z.y, { radius: 40, color: 'rgba(255,255,255,0.7)', life: 0.3, width: 4 });
      }
      if (d.jt >= 0.98) { z.state = 'walk'; d.jumped = true; z.speedMul = 1 / 1.8; z.walkPhase = 0; }
      return true;
    }
  });

  /* =====================================================================
   * 7. Tampa-de-Lixo (escudo frontal)
   * ===================================================================== */
  function drawLid(ctx, stage, wob) {
    ctx.save(); ctx.rotate(wob || 0);
    // borda
    ctx.beginPath(); ctx.ellipse(0, 0, 25, 42, 0, 0, PI2);
    art.finish(ctx, art.lin(ctx, -25, -30, 25, 30, '#e2e8ec', '#a7b2ba', '#6e7a84'), 3.5);
    // anéis
    ctx.strokeStyle = 'rgba(60,70,80,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, 19, 33, 0, 0, PI2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, 0, 12, 22, 0, 0, PI2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(-1.5, -2, 19, 33, 0, PI * 1.05, PI * 1.45); ctx.stroke();
    // pegador no centro
    art.rrect(ctx, -6, -9, 10, 18, 4, '#8a969e', 2.5);
    // brilho
    art.ellipse(ctx, -10, -20, 4, 9, 'rgba(255,255,255,0.65)', 0, 0.2);
    if (stage >= 1) {
      art.ellipse(ctx, 8, 14, 7, 9, 'rgba(50,60,70,0.4)', 0);
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(8, 14, 7, PI * 1.1, PI * 1.6); ctx.stroke();
      ctx.strokeStyle = '#3a4048'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-14, 18); ctx.lineTo(-8, 24); ctx.lineTo(-11, 31); ctx.stroke();
    }
    if (stage >= 2) {
      art.ellipse(ctx, -8, -26, 8, 7, 'rgba(50,60,70,0.5)', 0);
      ctx.strokeStyle = '#3a4048'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(2, -38); ctx.lineTo(6, -26); ctx.lineTo(1, -18); ctx.lineTo(9, -8); ctx.stroke();
      art.poly(ctx, [18, -26, 25, -14, 24, -32], '#4a5058', 2);
      // ferrugem
      art.circle(ctx, 12, 30, 3, 'rgba(160,80,30,0.6)', 0); art.circle(ctx, -16, 2, 2.5, 'rgba(160,80,30,0.55)', 0);
    }
    ctx.restore();
  }
  function shieldStage(z) { if (!z.maxShield) return 0; var k = z.shield / z.maxShield; return k > 0.66 ? 0 : k > 0.33 ? 1 : 2; }
  function poseShield(z, p) {
    if (!(z.shield > 0)) return;
    // braço da frente dobrado segurando a tampa
    p.uaF = PI - 0.9 + (p.walking ? Math.sin(p.ph) * 0.04 : 0); p.faF = PI + 0.2;
    if (p.eating) { p.uaF = PI - 0.75; p.faF = PI + 0.1; }
  }
  function frontLid(ctx, z, p) {
    if (!(z.shield > 0)) return;
    var hit = z.data && z.data.lidHit > 0 ? z.data.lidHit : 0;
    var st = shieldStage(z);
    ctx.save(); ctx.translate(HX - 4 + hit * 3, HY + 2); ctx.rotate(-0.08 + hit * 0.25 + (p.walking ? Math.sin(p.ph) * 0.03 : 0));
    cached(ctx, 'lid' + st, -30, -47, 60, 94, function (c) { drawLid(c, st, 0); });
    ctx.restore();
  }
  function decoOveralls(ctx, z, W, H, coat) {
    // camiseta listrada
    ctx.fillStyle = art.shade(coat, 0.3);
    for (var y = -H + 6; y < 8; y += 11) ctx.fillRect(-W - 4, y, W * 2 + 8, 5);
    // macacão jeans
    ctx.beginPath(); ctx.moveTo(-15, -H + 22); ctx.lineTo(12, -H + 22); ctx.lineTo(W + 4, -14); ctx.lineTo(W + 4, 12); ctx.lineTo(-W - 4, 12); ctx.lineTo(-W - 4, -14); ctx.closePath();
    art.finish(ctx, art.lin(ctx, -W, 0, W, 0, '#5a8ad0', '#3a5fa0'), 2.5);
    art.rrect(ctx, -8, -H + 28, 12, 9, 2, '#4a72b8', 1.8);
    // alças
    ctx.strokeStyle = OUT; ctx.lineWidth = 7.5; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(-13, -H + 24); ctx.lineTo(-10, -H); ctx.moveTo(10, -H + 24); ctx.lineTo(12, -H); ctx.stroke();
    ctx.strokeStyle = '#4a72b8'; ctx.lineWidth = 4.5; ctx.stroke();
    art.circle(ctx, -13, -H + 24, 3, '#ffd24a', 1.5); art.circle(ctx, 10, -H + 24, 3, '#ffd24a', 1.5);
  }
  function beanie(ctx) { cached(ctx, 'beanie', -32, -42, 64, 58, beanieDraw); }
  function beanieDraw(ctx) {
    ctx.save(); ctx.translate(1, -16); ctx.rotate(-0.08);
    ctx.beginPath(); ctx.moveTo(-25, 6); ctx.bezierCurveTo(-26, -20, 24, -24, 25, 6); ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, -18, 0, 6, '#4fb86a', '#2f8a4a'), 3);
    art.rrect(ctx, -27, 0, 54, 10, 5, '#2a7040', 2.5);
    ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.lineWidth = 2;
    for (var x = -18; x < 22; x += 7) { ctx.beginPath(); ctx.moveTo(x, 1); ctx.lineTo(x, 9); ctx.stroke(); }
    ctx.restore();
  }
  reg({
    id: 'escudo', name: 'Zumbi Tampa-de-Lixo', hp: 200, shield: 800, speed: 1, weight: 3,
    desc: 'Usa a tampa da lixeira como escudo. Tiros retos batem e voltam; arcos, raios, espinhos e explosões passam direto.',
    stats: 'Vida: 200 + escudo 800 (bloqueia tiros retos) · Velocidade: normal',
    bounds: { x: -100, y: -204, w: 190, h: 222 },
    look: { coat: '#c8483a', pants: '#3a5fa0', shoe: '#5a4030', torso: decoOveralls, hat: beanie, noHair: true, pose: poseShield, front: frontLid,
      freeArm: 'back' },
    update: function (z, dt) { if (z.data.lidHit > 0) z.data.lidHit -= dt * 6; if (z.shield > 0 && z.shield < z.data.lastShield) z.data.lidHit = 1; z.data.lastShield = z.shield; },
    init: function (z) { z.data.lastShield = z.shield; },
    onShieldBreak: function (z, g) {
      var sc = z.data.sc || 1;
      if (!fxOk()) return;
      HB.fx.debris(z.x - 40 * sc, z.y - 96 * sc, { vx: rnd(-40, 20), vy: -220, spin: rnd(-10, -6), ground: z.y - 8, life: 1.6,
        draw: function (c) { c.scale(sc, sc); drawLid(c, 2, 0); } });
      HB.fx.burst(z.x - 40 * sc, z.y - 96 * sc, { count: 12, colors: ['#e2e8ec', '#9aa6ad', '#fff'], shape: 'spark', speed: [120, 300], life: [0.2, 0.4], gravity: 300 });
    }
  });

  /* =====================================================================
   * 8. Guarda-Chuva
   * ===================================================================== */
  function umbrellaProp(ctx, z) {
    // desfaz a rotação do antebraço: cabo vertical
    ctx.save();
    ctx.rotate(-PZ.faF + 0.22);
    var d = z.data || EMPTY, b = d.blockT > 0 ? d.blockT / 0.35 : 0;
    var t = z.t || 0;
    // cabo em J
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -112); ctx.lineTo(0, 10); ctx.arc(7, 10, 7, PI, 0, true);
    ctx.strokeStyle = OUT; ctx.lineWidth = 8; ctx.stroke(); ctx.strokeStyle = '#7a4a22'; ctx.lineWidth = 3.5; ctx.stroke();
    // copa
    var sq = 1 - b * 0.18, wob = Math.sin(t * 2.2) * 0.03 + b * Math.sin(t * 60) * 0.05;
    ctx.save(); ctx.translate(0, -108); ctx.rotate(wob); ctx.scale(1 + b * 0.08, sq);
    var R = 66, n = 6;
    ctx.beginPath(); ctx.moveTo(-R, 6);
    for (var i = 0; i < n; i++) { var x0 = -R + (2 * R / n) * i, x1 = x0 + 2 * R / n; ctx.quadraticCurveTo((x0 + x1) / 2, -2, x1, 6); }
    ctx.bezierCurveTo(R, -40, -R, -40, -R, 6); ctx.closePath();
    art.finish(ctx, '#fffdf2', 3);
    ctx.save(); ctx.clip();
    for (i = 0; i < n; i++) {
      if (i % 2) continue;
      var a0 = -R + (2 * R / n) * i;
      ctx.beginPath(); ctx.moveTo(0, -42); ctx.lineTo(a0, 8); ctx.lineTo(a0 + 2 * R / n, 8); ctx.closePath();
      ctx.fillStyle = '#e8473a'; ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.beginPath(); ctx.ellipse(-24, -18, 22, 8, -0.35, 0, PI2); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(-R, 0, 2 * R, 10);
    ctx.restore();
    // varetas
    ctx.strokeStyle = 'rgba(42,42,26,0.6)'; ctx.lineWidth = 1.5;
    for (i = 1; i < n; i++) { ctx.beginPath(); ctx.moveTo(0, -36); ctx.quadraticCurveTo((-R + (2 * R / n) * i) * 0.6, -26, -R + (2 * R / n) * i, 6); ctx.stroke(); }
    art.circle(ctx, 0, -40, 4.5, '#ffd24a', 2);
    ctx.restore();
    ctx.restore();
  }
  function poseUmbrella(z, p) {
    var ph = p.ph || 0;
    p.uaF = PI + 1.05 + (p.walking ? Math.sin(ph) * 0.03 : 0); p.faF = PI + 1.5;
    if (p.eating) { p.uaF = PI + 0.8; p.faF = PI + 1.3; }
  }
  function decoRaincoat(ctx, z, W, H, coat) {
    // gola
    art.poly(ctx, [-14, -H - 1, -2, -H + 14, 8, -H - 1, 14, -H + 8, -2, -H + 22, -18, -H + 8], art.shade(coat, -0.12), 2.5);
    // gravata-borboleta
    art.poly(ctx, [-2, -H + 10, -10, -H + 5, -10, -H + 15], '#2f6fb0', 2);
    art.poly(ctx, [-2, -H + 10, 6, -H + 5, 6, -H + 15], '#2f6fb0', 2);
    art.circle(ctx, -2, -H + 10, 2.5, '#2a5590', 1.5);
    // botões
    for (var i = 0; i < 4; i++) art.circle(ctx, -6, -H + 28 + i * 11, 3, '#3a3a3a', 1.5);
    // costura
    ctx.strokeStyle = art.shade(coat, -0.3); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-2, -H + 20); ctx.lineTo(0, 22); ctx.stroke();
    // bolso
    art.rrect(ctx, 6, -H + 44, 12, 4, 2, art.shade(coat, -0.2), 1.5);
  }
  reg({
    id: 'guardachuva', name: 'Zumbi Guarda-Chuva', hp: 250, speed: 0.9, umbrella: true, weight: 3,
    desc: 'Nunca sai sem o guarda-chuva. Protege a si mesmo e os vizinhos de tudo que cai do céu, inclusive pedaços de abacaxi.',
    stats: 'Vida: 250 · Bloqueia projéteis em arco a até 1 casa · Velocidade: lenta',
    bounds: { x: -110, y: -330, w: 210, h: 348 },
    look: { coat: '#ffcf2a', pants: '#3a4a6a', boots: '#2f7fd0', shoe: '#2a6ab8', torso: decoRaincoat, coatExt: 20, pose: poseUmbrella, propF: umbrellaProp, freeArm: 'back' },
    update: function (z, dt) { if (z.data.blockT > 0) z.data.blockT -= dt; },
    onUmbrellaBlock: function (z, pr, g) {
      z.data.blockT = 0.35;
      sfx(g, 'umbrella');
      if (!fxOk()) return;
      var sc = z.data.sc || 1, ux = z.x - 40 * sc, uy = z.y - 268 * sc;
      HB.fx.burst(ux, uy, { count: 10, colors: ['#fffdf2', '#ffd24a', '#e8473a'], shape: 'spark', speed: [120, 260], angle: -HALF, spread: 2.2, life: [0.2, 0.4], gravity: 200 });
      // domo de proteção translúcido sobre a área
      var cx = z.x - 30 * sc, cy = z.y - 40;
      marker(cx, cy, 0.4, function (c, k) {
        c.globalAlpha = 0.5 * (1 - k);
        c.strokeStyle = '#bfe8ff'; c.lineWidth = 5;
        c.beginPath(); c.ellipse(0, 0, TW * 1.15, TW * 1.25, 0, PI, PI2); c.stroke();
        c.fillStyle = 'rgba(190,232,255,0.18)'; c.fill();
      });
    }
  });

  /* =====================================================================
   * 9. Mineiro-Dinamite
   * ===================================================================== */
  function drawDynamite(ctx, fuseK, t) {
    // três bananas presas
    for (var i = -1; i <= 1; i++) {
      art.rrect(ctx, -6 + i * 9, -15, 11, 32, 4, art.lin(ctx, -6 + i * 9, 0, 5 + i * 9, 0, '#ff6a5a', '#c0261e'), 2.5);
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(-4 + i * 9, -12, 2.5, 26);
    }
    art.rrect(ctx, -17, -3, 34, 7, 2, '#3a3a3a', 2);
    // pavio
    var len = 22 * (1 - (fuseK || 0));
    ctx.strokeStyle = OUT; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.quadraticCurveTo(6, -15 - len * 0.6, 2 + len * 0.3, -15 - len); ctx.stroke();
    ctx.strokeStyle = '#d8c49a'; ctx.lineWidth = 2; ctx.stroke();
    if (fuseK > 0) {
      var fx = 2 + len * 0.3, fy = -15 - len, fl = 0.6 + 0.4 * Math.sin(t * 40);
      art.circle(ctx, fx, fy, 6 * fl + 2, 'rgba(255,220,90,0.55)', 0);
      art.sparkle(ctx, fx, fy, 9 * fl, '#fff6a0');
      art.circle(ctx, fx, fy, 2.5, '#ff6a1e', 0);
    }
  }
  function dynaProp(ctx, z) {
    var d = z.data || EMPTY;
    ctx.save(); ctx.rotate(-PZ.faF + 0.35); ctx.translate(-2, -10);
    drawDynamite(ctx, z.state === 'fuse' ? Math.min(1, 1 - (d.fuseT || 0) / 2) : 0, z.t || 0);
    ctx.restore();
  }
  function minerHelmet(ctx) {
    ctx.beginPath(); ctx.moveTo(-27, 4); ctx.bezierCurveTo(-28, -22, -12, -30, 2, -30); ctx.bezierCurveTo(18, -30, 28, -20, 27, 4); ctx.closePath();
    art.finish(ctx, art.lin(ctx, -10, -30, 6, 4, '#8a6a4a', '#5a4030'), 3);
    art.rrect(ctx, -33, 0, 64, 8, 4, '#4a3424', 3);
    art.rrect(ctx, -30, -20, 14, 16, 4, '#c9ced4', 2.5);
  }
  function minerHat(ctx, z) {
    ctx.save(); ctx.translate(1, -16); ctx.rotate(-0.08);
    cached(ctx, 'miner', -38, -36, 72, 48, minerHelmet);
    var on = 0.75 + 0.25 * Math.sin((z.t || 0) * 3);
    art.circle(ctx, -30, -12, 6, '#fff6a0', 2.5);
    ctx.fillStyle = art.lin(ctx, -32, 0, -92, 0, 'rgba(255,246,160,' + (0.4 * on) + ')', 'rgba(255,246,160,0)');
    ctx.beginPath(); ctx.moveTo(-32, -18); ctx.lineTo(-92, -40); ctx.lineTo(-92, 20); ctx.lineTo(-32, -6); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function decoFlannel(ctx, z, W, H, coat) {
    ctx.strokeStyle = 'rgba(20,10,10,0.45)'; ctx.lineWidth = 3.5;
    for (var x = -W; x < W + 6; x += 12) { ctx.beginPath(); ctx.moveTo(x, -H); ctx.lineTo(x, 10); ctx.stroke(); }
    for (var y = -H + 6; y < 10; y += 12) { ctx.beginPath(); ctx.moveTo(-W - 4, y); ctx.lineTo(W + 4, y); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,220,200,0.25)'; ctx.lineWidth = 1.2;
    for (x = -W + 5; x < W + 6; x += 12) { ctx.beginPath(); ctx.moveTo(x, -H); ctx.lineTo(x, 10); ctx.stroke(); }
    // gola
    art.poly(ctx, [-13, -H - 1, -2, -H + 12, 8, -H - 1], '#e8dcc0', 2);
    // suspensórios
    ctx.strokeStyle = OUT; ctx.lineWidth = 7; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(-13, -H); ctx.lineTo(-10, 8); ctx.moveTo(11, -H); ctx.lineTo(9, 8); ctx.stroke();
    ctx.strokeStyle = '#3a5a8a'; ctx.lineWidth = 4; ctx.stroke();
    // fuligem
    art.circle(ctx, 6, -20, 4, 'rgba(30,30,30,0.35)', 0); art.circle(ctx, -14, -36, 3, 'rgba(30,30,30,0.3)', 0);
  }
  function poseMiner(z, p) {
    if (z.state === 'fuse') {
      var t = z.t || 0, k = 1 - (z.data.fuseT || 0) / 2;
      p.walking = false; p.bob = 0;
      p.thF = HALF + 0.25; p.shF = HALF + 0.05; p.thB = HALF - 0.2; p.shB = HALF - 0.05;
      p.lean = -0.12 + Math.sin(t * 20) * 0.01 * k;
      p.uaF = PI - 0.75; p.faF = PI - 0.95;    // pressiona a dinamite na planta
      p.uaB = PI + 0.6; p.faB = PI + 1.4;      // tapa a orelha
      p.hx = 4; p.hr = 0.12; p.mouth = 0.2 + k * 0.3;
    }
  }
  reg({
    id: 'bombeiro', name: 'Zumbi Mineiro-Dinamite', hp: 300, speed: 1, weight: 4,
    desc: 'Ao encostar numa planta acende o pavio: dois segundos depois, KABUM! Derrube-o antes ou tire a planta com a pá.',
    stats: 'Vida: 300 · Pavio de 2 s · Explode a planta do quadrado',
    bounds: { x: -104, y: -206, w: 194, h: 224 },
    look: { coat: '#c0392b', pants: '#4a3a2a', shoe: '#3a2a1a', torso: decoFlannel, hat: minerHat, noHair: true, pose: poseMiner, propF: dynaProp, freeArm: 'back', eyes: 'wide' },
    onReachPlant: function (z, p, g) {
      if (z.data.fused) return false;
      z.state = 'fuse'; z.data.fuseT = 2; z.data.tRow = p.row; z.data.tCol = p.col; z.data.beep = 0;
      z.target = p; z.data.fused = true;
      sfx(g, 'fuse');
      return true;
    },
    update: function (z, dt, g) {
      var d = z.data;
      if (z.state !== 'fuse') return;
      d.fuseT -= dt;
      d.beep -= dt;
      if (d.beep <= 0) { d.beep = 0.12 + Math.max(0, d.fuseT) * 0.18; sfx(g, 'fuse', { pitch: 1 + (2 - d.fuseT) * 0.3, vol: 0.5 }); }
      if (fxOk() && Math.random() < 0.6) HB.fx.burst(z.x - 46 * (d.sc || 1), z.y - 120 * (d.sc || 1), { count: 1, colors: ['#fff6a0', '#ffae2e'], shape: 'spark', speed: [60, 160], life: [0.15, 0.3], gravity: 200 });
      if (d.fuseT <= 0) {
        var p = g.plantAt(d.tRow, d.tCol);
        var bx = grid.colX(d.tCol), by = grid.groundY(d.tRow);
        if (p && !p.dead) g.damagePlant(p, 1e6, { type: 'explosion', cause: 'exploded', zombie: z });
        if (fxOk()) { HB.fx.explosion(bx + 10, by - 40, 80); HB.fx.burst(bx, by - 40, { count: 10, colors: ['#ff5a4a', '#c0261e'], shape: 'square', speed: [150, 320], life: [0.4, 0.8], size: [4, 7], gravity: 700, outline: true }); }
        sfx(g, 'boom');
        g.killZombie(z, { kind: 'ash' });
      }
      return true;
    }
  });

  /* =====================================================================
   * 10. Benzedeiro (curandeiro)
   * ===================================================================== */
  var healTmp = [];
  function herbsProp(ctx, z) {
    var d = z.data || EMPTY, glow = d.glow || 0, t = z.t || 0;
    ctx.save(); ctx.rotate(-PZ.faF - 0.15);
    if (glow > 0) { art.circle(ctx, 0, -30, 18 + glow * 10, 'rgba(120,255,140,' + (0.35 * glow) + ')', 0); }
    art.stem(ctx, 0, 4, -2, -14, 2, -30, 4, '#3f7a2a', 2);
    var sw = Math.sin(t * 3) * 0.12;
    art.leaf(ctx, 1, -18, 18, 6, -2.2 + sw, '#5fbf4a', 2); art.leaf(ctx, 1, -22, 18, 6, -0.9 + sw, '#4caf3a', 2);
    art.leaf(ctx, 2, -28, 16, 6, -1.6 + sw, '#7ad65a', 2); art.leaf(ctx, 0, -12, 14, 5, -2.6 + sw, '#4caf3a', 2);
    art.leaf(ctx, 1, -10, 14, 5, -0.4 + sw, '#5fbf4a', 2);
    if (glow > 0.3) { art.sparkle(ctx, -10, -40, 6 * glow, '#eaffd0'); art.sparkle(ctx, 12, -34, 4 * glow, '#eaffd0'); }
    ctx.restore();
  }
  function strawHat(ctx) { cached(ctx, 'straw', -44, -42, 90, 58, strawDraw); }
  function strawDraw(ctx) {
    ctx.save(); ctx.translate(2, -18); ctx.rotate(-0.1);
    art.ellipse(ctx, 0, 2, 40, 9, art.lin(ctx, 0, -6, 0, 10, '#f2d88a', '#c9a24a'), 3);
    ctx.beginPath(); ctx.moveTo(-18, 2); ctx.bezierCurveTo(-18, -22, 18, -22, 18, 2); ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, -20, 0, 2, '#f8e4a0', '#d8b25a'), 3);
    art.rrect(ctx, -18, -6, 36, 6, 2, '#c0392b', 2);
    ctx.strokeStyle = 'rgba(120,80,20,0.45)'; ctx.lineWidth = 1.2;
    for (var x = -30; x <= 30; x += 6) { ctx.beginPath(); ctx.moveTo(x, -2); ctx.lineTo(x * 1.2, 7); ctx.stroke(); }
    ctx.restore();
  }
  function decoRobe(ctx, z, W, H, coat) {
    // gola em V
    var skin = (z.data && z.data.skin) || P.skin;
    art.poly(ctx, [-12, -H - 1, 6, -H - 1, -3, -H + 16], skin, 2);
    // guias (colar de contas)
    var cols = ['#e8473a', '#fffdf2', '#2f6fb0', '#ffd24a', '#2e8b57'];
    for (var i = 0; i < 9; i++) {
      var a = 0.25 + i * 0.33, x = -3 + Math.cos(a + 0.6) * 15, y = -H + 6 + Math.sin(a) * 16;
      art.circle(ctx, x, y, 2.8, cols[i % cols.length], 1.2);
    }
    // faixa na cintura
    art.rrect(ctx, -W - 4, -16, W * 2 + 8, 9, 2, '#7a3a8a', 2);
    art.poly(ctx, [-W + 2, -10, -W - 4, 10, -W + 8, 8], '#7a3a8a', 2);
    // dobras
    ctx.strokeStyle = 'rgba(120,100,60,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-8, -4); ctx.lineTo(-10, 24); ctx.moveTo(8, -4); ctx.lineTo(10, 24); ctx.stroke();
  }
  function poseHealer(z, p) {
    var d = z.data || EMPTY, g = d.glow || 0;
    p.uaF = PI - 0.1 + g * 0.9 + (p.walking ? Math.sin(p.ph) * 0.05 : 0); p.faF = p.uaF + 0.7 + g * 0.3;
    if (g > 0) { p.hr = -0.15 * g; p.mouth = 0.7; }
  }
  reg({
    id: 'curandeiro', name: 'Zumbi Benzedeiro', hp: 300, speed: 0.8, weight: 4,
    desc: 'Fica lá atrás rezando com seu raminho. A cada 2 segundos cura 30 de vida dos zumbis por perto, inclusive a si mesmo. Derrube-o primeiro!',
    stats: 'Vida: 300 · Cura 30 a cada 2 s (raio 1,5 casa) · Velocidade: lenta',
    bounds: { x: -96, y: -226, w: 186, h: 244 },
    look: { coat: '#f2ead2', pants: '#e8dcc0', shoe: '#8a6a4a', torso: decoRobe, coatExt: 26, hat: strawHat, noHair: true, pose: poseHealer, propF: herbsProp,
      freeArm: 'back', eyes: 'tired' },
    skin: '#a3bd84',
    init: function (z, g) { z.data.healT = 2 + g.rng.range(0, 0.6); z.data.glow = 0; },
    update: function (z, dt, g) {
      var d = z.data;
      // fica para trás: espera se houver outro zumbi logo à frente
      d.hold = false;
      if (z.state === 'walk' && z.x < 1180) {
        for (var i = 0; i < g.zombies.length; i++) {
          var o = g.zombies[i];
          if (o === z || o.dying || o.row !== z.row || o.id === 'curandeiro' || o.def.boss || o.id === 'momoparte') continue;
          if (o.x < z.x - 20 && o.x > z.x - 100) { d.hold = true; break; }
        }
      }
      // cura periódica
      d.healT -= dt;
      d.glow = d.healT < 0.5 ? (0.5 - d.healT) / 0.5 : Math.max(0, d.glow - dt * 3);
      if (d.healT <= 0) {
        d.healT = 2;
        if (z.x < CFG.VISIBLE_X) {
          var list = g.zombiesInRadius(z.x, z.y, TW * 1.5, healTmp), healedAny = false;
          for (var j = 0; j < list.length; j++) {
            var h = g.healZombie(list[j], 30);
            if (h > 0) { healedAny = true; if (fxOk()) { HB.fx.text(list[j].x - 6, list[j].y - 175, '+', { color: '#7dff8a', size: 30, life: 0.8 }); HB.fx.burst(list[j].x, list[j].y - 90, { count: 5, color: '#9dff9a', shape: 'star', speed: [20, 70], life: [0.4, 0.8], size: [4, 7], gravity: -60 }); } }
          }
          if (fxOk()) { HB.fx.ring(z.x, z.y - 20, { radius: TW * 1.5, color: '#7dff8a', life: 0.6, width: 7 }); HB.fx.burst(z.x - 40, z.y - 150, { count: 8, color: '#c8ffb0', shape: 'star', speed: [40, 120], life: [0.4, 0.7], gravity: -40 }); }
          sfx(g, 'heal', { vol: healedAny ? 1 : 0.5 });
        }
      }
      if (d.hold) return true;   // parado (não anda nem come)
    }
  });

  /* =====================================================================
   * Zumbi Mirim (extra, arremessado pelo Brutamontes)
   * ===================================================================== */
  function propellerCap(ctx, z) {
    var t = z.t || 0;
    ctx.save(); ctx.translate(0, -18); ctx.rotate(-0.08);
    ctx.beginPath(); ctx.moveTo(-26, 6); ctx.bezierCurveTo(-27, -20, 25, -22, 26, 6); ctx.closePath();
    art.finish(ctx, '#ffd24a', 3);
    ctx.save(); ctx.clip();
    ctx.fillStyle = '#e8473a'; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(-10, 8); ctx.lineTo(10, 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2f6fb0'; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(-30, 8); ctx.lineTo(-20, 8); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(30, 8); ctx.lineTo(20, 8); ctx.closePath(); ctx.fill();
    ctx.restore();
    art.rrect(ctx, -2, -26, 4, 8, 1.5, '#555', 1.5);
    var w = Math.cos(t * 18) * 22;
    art.ellipse(ctx, 0, -27, Math.abs(w) + 2, 3.5, '#e8473a', 2);
    art.circle(ctx, 0, -27, 2.5, '#fff', 1);
    ctx.restore();
  }
  function decoKid(ctx, z, W, H, coat) {
    art.star(ctx, -4, -H + 32, 11, '#ffd24a', 2);
    ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.fillRect(-W - 4, -H + 2, W * 2 + 8, 4);
  }
  function poseMirim(z, p) {
    if (z.state === 'fly') {
      var k = (z.data.fly && z.data.fly.t / z.data.fly.dur) || 0;
      p.rot = -k * PI * 2; p.thF = HALF + 1.2; p.shF = HALF - 0.8; p.thB = HALF + 0.9; p.shB = HALF - 1.1;
      p.uaF = PI + 1.2; p.faF = PI + 1.4; p.uaB = PI + 0.9; p.faB = PI + 1.3; p.mouth = 1; p.bob = 0;
    }
    if (z.data && z.data.landT > 0) { p.bob = 6 * z.data.landT / 0.3; }
  }
  reg({
    id: 'mirim', name: 'Zumbi Mirim', hp: 150, speed: 1.3, weight: 1, extra: true,
    desc: 'Viaja de carona nas costas do Brutamontes até ser arremessado no meio da horta. Pequeno, mas morde igual.',
    stats: 'Vida: 150 · Velocidade: um pouco rápido · Arremessado pelo Brutamontes',
    w: 34, reach: 16, shadow: [20, 7], armLoss: false,
    look: { coat: '#3ab0a0', pants: '#e8473a', shoe: '#2a2a2a', torso: decoKid, hat: propellerCap, noHair: true, scale: 0.62, headW: 27, headH: 27,
      headDY: 4, eyes: 'wide', pose: poseMirim },
    update: function (z, dt, g) {
      var d = z.data;
      if (d.landT > 0) d.landT -= dt;
      if (z.state !== 'fly' || !d.fly) return;
      var f = d.fly;
      f.t += dt;
      var k = Math.min(1, f.t / f.dur);
      z.x = U.lerp(f.x0, f.x1, k);
      z.yOff = U.lerp(f.h0, 0, k) - f.arc * 4 * k * (1 - k);
      if (k >= 1) {
        z.state = 'walk'; z.yOff = 0; z.untargetable = false; z.noBlock = false; d.fly = null; d.landT = 0.3;
        sfx(g, 'land'); dust(z.x, z.y, 12, true);
      }
      return true;
    }
  });

  /* =====================================================================
   * 11. Brutamontes
   * ===================================================================== */
  var SMASH_T = 1.2, SMASH_HIT = 0.82, THROW_T = 1.0, THROW_REL = 0.58;
  function drawHammer(ctx) { cached(ctx, 'hammer', -20, -36, 142, 72, drawHammerRaw); }
  function drawHammerRaw(ctx) {
    // origem = mão; eixo +x = ao longo do cabo até a cabeça
    art.rrect(ctx, -14, -5, 104, 10, 5, art.lin(ctx, 0, -5, 0, 5, '#d89a5a', '#8a5a2a'), 3);
    art.rrect(ctx, -10, -6.5, 22, 13, 4, '#3a3a3a', 2.5);   // empunhadura
    ctx.save(); ctx.translate(98, 0);
    art.rrect(ctx, -18, -30, 36, 60, 7, art.lin(ctx, -18, 0, 18, 0, '#c9d2d8', '#8a969e', '#5e6a72'), 3.5);
    art.rrect(ctx, -21, -32, 42, 10, 4, '#6e7a84', 3);
    art.rrect(ctx, -21, 22, 42, 10, 4, '#6e7a84', 3);
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(-12, -20, 5, 38);
    ctx.restore();
  }
  // quadros-chave do braço que segura a marreta: [braço, antebraço, marreta] (ângulos de direção)
  var KF_REST = [2.07, -2.24, -0.65], KF_WIND = [4.56, -1.0, -0.55], KF_SLAM = [2.54, 2.24 - PI2, 2.34 - PI2];
  var KF_SLAM2 = [2.54, 2.24, 2.34], KF_REST2 = [2.07, -2.24 + PI2, -0.65 + PI2];
  var HAM = [0, 0, 0];
  function kfl(a, b, k) { HAM[0] = U.lerp(a[0], b[0], k); HAM[1] = U.lerp(a[1], b[1], k); HAM[2] = U.lerp(a[2], b[2], k); return HAM; }
  function hammerPose(z) {
    var d = z.data || EMPTY;
    if (z.state === 'smash') {
      var t = d.smT || 0;
      if (t < 0.68) return kfl(KF_REST, KF_WIND, U.ease.outQuad(t / 0.68));
      if (t < SMASH_HIT) return kfl(KF_WIND, KF_SLAM, U.ease.inQuad((t - 0.68) / (SMASH_HIT - 0.68)));
      if (t < 1.0) return kfl(KF_SLAM, KF_SLAM, 0);
      return kfl(KF_SLAM2, KF_REST2, U.ease.inOutSine(Math.min(1, (t - 1.0) / (SMASH_T - 1.0))));
    }
    var w = z.state === 'walk' ? Math.sin((z.walkPhase || 0) * 2.2) * 0.05 : 0;
    HAM[0] = KF_REST[0] + w; HAM[1] = KF_REST[1] + w; HAM[2] = KF_REST[2] + w * 0.5;
    return HAM;
  }
  function poseBrute(z, p) {
    var d = z.data || EMPTY;
    var h = hammerPose(z);
    p.uaB = h[0]; p.faB = h[1]; p.ham = h[2];
    if (z.state === 'smash') {
      var t = d.smT || 0;
      p.uaF = h[0] + 0.1; p.faF = h[1] + 0.15;
      p.lean = t < 0.68 ? U.lerp(-0.05, 0.1, t / 0.68) : t < 1.0 ? -0.22 : U.lerp(-0.22, -0.05, (t - 1) / 0.2);
      p.walking = false; p.bob = t > SMASH_HIT && t < 1.0 ? 5 : 0;
      p.thF = HALF + 0.35; p.shF = HALF + 0.1; p.thB = HALF - 0.3; p.shB = HALF - 0.1;
      p.mouth = t > 0.6 ? 1 : 0.4; p.hr = t > 0.68 && t < 1 ? -0.15 : 0.05;
    } else if (z.state === 'throw') {
      var k = (d.thT || 0) / THROW_T, rel = THROW_REL / THROW_T;
      p.walking = false; p.bob = 0;
      p.thF = HALF + 0.3; p.shF = HALF + 0.05; p.thB = HALF - 0.25; p.shB = HALF - 0.05;
      if (k < rel) { var u = U.ease.inOutSine(k / rel); p.uaF = U.lerp(PI - 0.3, PI + 1.9, u); p.faF = p.uaF + 0.4; p.lean = 0.12 * u; }
      else { var v = (k - rel) / (1 - rel); p.uaF = U.lerp(PI + 1.9, PI - 0.4, U.ease.outQuad(Math.min(1, v * 1.6))); p.faF = p.uaF - 0.2; p.lean = U.lerp(-0.25, -0.06, v); }
      p.mouth = 1;
    } else {
      p.uaF = HALF + 0.35 + (p.walking ? Math.sin(p.ph) * 0.18 : 0); p.faF = p.uaF + 0.5;
    }
  }
  function hammerProp(ctx, z, p) {
    // eixo atual = antebraço de trás (faB). A marreta aponta no ângulo p.ham.
    ctx.save(); ctx.rotate((p.ham || -0.65) - p.faB);
    drawHammer(ctx);
    ctx.restore();
  }
  function decoTank(ctx, z, W, H, coat) {
    // regata suja
    var skin = (z.data && z.data.skin) || '#8fa874';
    ctx.beginPath(); ctx.moveTo(-W - 6, -H + 18); ctx.quadraticCurveTo(-W + 4, -H + 4, -W + 14, -H - 2); ctx.lineTo(-W - 6, -H - 2); ctx.closePath(); ctx.fillStyle = skin; ctx.fill();
    ctx.beginPath(); ctx.moveTo(W + 6, -H + 18); ctx.quadraticCurveTo(W - 4, -H + 4, W - 14, -H - 2); ctx.lineTo(W + 6, -H - 2); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-3, -H - 2, 13, 9, 0, 0, PI2); ctx.fill();
    ctx.strokeStyle = OUT; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(-W - 6, -H + 18); ctx.quadraticCurveTo(-W + 4, -H + 4, -W + 14, -H - 2); ctx.moveTo(W + 6, -H + 18); ctx.quadraticCurveTo(W - 4, -H + 4, W - 14, -H - 2);
    ctx.moveTo(-16, -H); ctx.quadraticCurveTo(-3, -H + 16, 10, -H); ctx.stroke();
    // manchas e furos
    art.ellipse(ctx, 10, -H + 34, 5, 4, skin, 2); art.ellipse(ctx, -12, -H + 46, 4, 3, skin, 2);
    art.ellipse(ctx, -4, -H + 24, 6, 4, 'rgba(120,100,60,0.35)', 0);
    // cinto
    art.rrect(ctx, -W - 6, -12, W * 2 + 12, 10, 2, '#4a3020', 2.5);
    art.rrect(ctx, -10, -14, 14, 14, 3, '#ffd24a', 2.5);
    art.rrect(ctx, -6, -10, 6, 6, 1, '#4a3020', 0);
  }
  function bruteHead(ctx, z, p) {
    // sobrancelhona + queixo
    art.brow(ctx, -6, -16, 34, 0.12, 6);
  }
  function bruteMouth(ctx, z, p) {
    var o = p.mouth || 0.5;
    ctx.beginPath(); ctx.moveTo(-20, 12); ctx.quadraticCurveTo(-6, 10 - o * 2, 8, 13); ctx.quadraticCurveTo(-4, 20 + o * 7, -20, 12); ctx.closePath();
    art.finish(ctx, '#3b1616', 2.5);
    art.poly(ctx, [-16, 14, -13, 7, -10, 14], '#f3ecc8', 1.5);
    art.poly(ctx, [-1, 14, 2, 7, 5, 14], '#f3ecc8', 1.5);
  }
  function mirimBack(ctx, z, p) {
    var d = z.data || EMPTY;
    if (d.thrown) return;
    if (z.state === 'throw' && (d.thT || 0) >= THROW_REL - 0.25) return;
    var t = z.t || 0;
    // mirim sentado num cesto nas costas
    ctx.save(); ctx.translate(22, -122 + p.bob); ctx.rotate(0.12 + Math.sin(t * 3) * 0.04);
    // cabeça
    ctx.save(); ctx.translate(4, -30); ctx.scale(0.62, 0.62);
    var mz = MIRIM_STUB; mz.t = t; mz.data = d.mirimData || EMPTY; mz.state = 'idle';
    drawHead(ctx, mz, ZS.mirim.look, PZ_STATIC);
    ctx.restore();
    // bracinho acenando
    var wv = Math.sin(t * 6) * 0.4;
    thick3(ctx, -6, -12, -14, -24 + wv * 6, -12, -34 + wv * 8, 7, P.skin);
    art.circle(ctx, -12, -36 + wv * 8, 4.5, P.skin, 2);
    // cesto
    ctx.beginPath(); ctx.moveTo(-14, -14); ctx.lineTo(24, -14); ctx.lineTo(18, 16); ctx.lineTo(-8, 16); ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, -14, 0, 16, '#d8a25a', '#9a6a2a'), 3);
    ctx.strokeStyle = 'rgba(80,50,20,0.6)'; ctx.lineWidth = 1.6;
    for (var y = -8; y < 16; y += 6) { ctx.beginPath(); ctx.moveTo(-12, y); ctx.lineTo(22, y); ctx.stroke(); }
    ctx.restore();
  }
  var MIRIM_STUB = { t: 0, data: {}, state: 'idle', preview: true };
  reg({
    id: 'brutamontes', name: 'Zumbi Brutamontes', hp: 3000, speed: 0.7, weight: 10, big: true, noEat: true, noLaneChange: true,
    w: 64, reach: 70, bite: 0, armLoss: false, headPop: false,
    desc: 'Não come plantas: esmaga com a marreta, uma por golpe, até o Cardo-Espinhoso. Quando fica com metade da vida, arremessa o Zumbi Mirim para dentro da horta.',
    stats: 'Vida: 3000 · Esmaga plantas (1,2 s) · Arremessa um Zumbi Mirim · Velocidade: muito lenta',
    shadow: [48, 14], bounds: { x: -190, y: -340, w: 370, h: 362 },
    skin: '#8fa874', noVary: false,
    look: { coat: '#f2efe2', pants: '#3a5a8a', shoe: '#3a2a1a', torso: decoTank, scale: 1.3, bulk: 1.35, belly: 6, armW: 18, legW: 16, armL: 1.12,
      skinArms: true, eyes: 'angry', noHair: true, headW: 22, headH: 23, headDY: 6, hat: bruteHead, mouth: bruteMouth, pose: poseBrute, propB: hammerProp, behind: mirimBack },
    init: function (z, g) { z.data.mirimData = { skin: art.shade(P.skin, 0.05), seed: g.rng(), eyeK: 1 }; },
    onReachPlant: function (z, p, g) { startSmash(z, p, g); return true; },
    update: function (z, dt, g) {
      var d = z.data, sc = 1.3 * (d.sc || 1);
      if (z.state === 'smash') {
        var prev = d.smT;
        d.smT += dt * z.mul;
        if (prev < 0.5 && d.smT >= 0.5) sfx(g, 'whoosh', { pitch: 0.7 });
        if (prev < SMASH_HIT && d.smT >= SMASH_HIT) {
          var p = d.smTarget;
          if (p && !p.dead && p.row === z.row) g.damagePlant(p, 1e6, { type: 'crush', cause: 'crushed', zombie: z });
          var ix = z.x - 92 * sc;
          sfx(g, 'smash');
          if (fxOk()) {
            HB.fx.shake(10, 0.3); dust(ix, z.y, 18, true);
            HB.fx.ring(ix, z.y, { radius: 70, color: 'rgba(255,240,200,0.8)', life: 0.35, width: 8 });
            HB.fx.burst(ix, z.y - 10, { count: 8, colors: ['#4caf3a', '#8bd96a'], shape: 'leaf', speed: [100, 240], life: [0.5, 0.9], size: [4, 7], gravity: 400 });
          }
        }
        if (d.smT >= SMASH_T) { z.state = 'walk'; d.smTarget = null; }
        return true;
      }
      if (z.state === 'throw') {
        var pr = d.thT;
        d.thT += dt * z.mul;
        if (pr < THROW_REL && d.thT >= THROW_REL) throwMirim(z, g, sc);
        if (d.thT >= THROW_T) z.state = 'walk';
        return true;
      }
      if (z.state === 'walk') {
        if (!d.thrown && z.hp < z.maxHp * 0.5) { z.state = 'throw'; d.thT = 0; sfx(g, 'groan', { pitch: 0.6 }); return true; }
        // esmaga plantas rasteiras (Cardo) no caminho
        var col = grid.colAt(z.x - z.reach);
        for (var c = col; c <= col + 1; c++) {
          var gp = g.plantAt(z.row, c);
          if (gp && !gp.dead && gp.def.ground && !gp.def.instant && z.x - z.reach <= gp.x + 32 && z.x >= gp.x - 18) { startSmash(z, gp, g); return true; }
        }
      }
    }
  });
  function startSmash(z, p, g) {
    z.state = 'smash'; z.data.smT = 0; z.data.smTarget = p; z.target = null;
    sfx(g, 'groan', { pitch: 0.55 });
  }
  function throwMirim(z, g, sc) {
    var d = z.data;
    d.thrown = true;
    var x0 = z.x - 10 * sc;
    // alvo: ~300 px à frente, mas nunca antes da coluna 2 nem atrás da planta mais à esquerda da linha
    // (senão o Mirim cai atrás de toda a defesa e só o carrinho o pega)
    var minX = grid.colX(2), row = g.plantsInRow(z.row, []);
    for (var i = 0; i < row.length; i++) if (!row[i].def.ground && !row[i].def.instant) { minX = Math.max(minX, row[i].x + 40); break; }
    var tx = Math.min(x0 - 90, Math.max(z.x - 300, minX));
    var m = g.spawnZombie('mirim', z.row, { x: x0 });
    if (!m) return;
    m.state = 'fly'; m.untargetable = true; m.noBlock = true;
    m.data.fly = { x0: x0, x1: tx, t: 0, dur: 0.95, h0: -170 * sc, arc: 150 };
    m.yOff = m.data.fly.h0;
    sfx(g, 'throw');
  }

  /* =====================================================================
   * 12. Rei Momo Zumbi (chefe)
   * ===================================================================== */
  var BOSS_FRONT = 128;            // distância do centro até a frente do carro
  var CONFETTI_COLORS = ['#ff4a7a', '#ffd24a', '#4ad0ff', '#7dff8a', '#c07aff', '#ff8a3a'];
  var bossTmp = [];
  var FWD = { type: 'straight', source: null, silent: false, ignoreArmor: false, noFlash: false, force: true };

  /** imunidade a lentidão/atordoamento/congelamento e limitador de flash (desempenho) */
  function bossGuards(z) {
    var flash = 0, last = -9;
    try {
      Object.defineProperty(z, 'slowT', { get: function () { return 0; }, set: function () {}, configurable: true });
      Object.defineProperty(z, 'stunT', { get: function () { return 0; }, set: function () {}, configurable: true });
      Object.defineProperty(z, 'freezeT', { get: function () { return 0; }, set: function () {}, configurable: true });
      Object.defineProperty(z, 'flash', { configurable: true,
        get: function () { return flash; },
        set: function (v) {
          if (v <= flash) { flash = v; return; }
          if (z.t - last > 0.22) { last = z.t; flash = Math.min(v, 0.07); }
        } });
    } catch (e) { /* sem defineProperty: segue normal */ }
  }
  function bossPhase(z) { var k = z.hp / z.maxHp; return k > 0.66 ? 1 : k > 0.33 ? 2 : 3; }
  function syncParts(z, g) {
    var parts = z.data.parts;
    for (var i = 0; i < parts.length; i++) { var q = parts[i]; if (!q.dying) q.x = z.x; }
  }
  function spawnPart(z, g, row) {
    var q = g.spawnZombie('momoparte', row, { x: z.x });
    if (q) { q.data.boss = z; q.x = z.x; z.data.parts.push(q); }
    return q;
  }
  function pickSummon(g, phase) {
    var pool = phase === 1 ? { comum: 5, capacete: 3, corredor: 2, estandarte: 1 }
      : phase === 2 ? { comum: 3, capacete: 3, panela: 2, escudo: 2, corredor: 2, guardachuva: 1 }
      : { capacete: 3, panela: 2, escudo: 2, corredor: 2, parkour: 2, bombeiro: 2, curandeiro: 1 };
    var id = g.rng.weighted(pool);
    return ZS[id] ? id : 'comum';
  }
  function bossStartAction(z, g) {
    var d = z.data, ph = d.phase;
    var seq = ph === 1 ? ['confetti', 'summon'] : ph === 2 ? ['confetti', 'summon', 'confetti'] : ['summon', 'confetti', 'confetti'];
    var kind = seq[d.actIdx++ % seq.length];
    d.act = kind; d.actT = 0; d.fired = false;
    if (kind === 'confetti') {
      // escolhe alvos (plantas reais primeiro) e marca a área em cruz
      var n = ph, targets = [], plants = [];
      for (var i = 0; i < g.plants.length; i++) { var p = g.plants[i]; if (!p.dead && !p.def.instant && p.x < z.x - BOSS_FRONT - 20) plants.push(p); }
      for (i = 0; i < n; i++) {
        var row, col;
        if (plants.length) { var pi = g.rng.int(0, plants.length - 1); row = plants[pi].row; col = plants[pi].col; plants.splice(pi, 1); }
        else { row = g.rng.pick(g.rows); col = g.rng.int(1, 6); }
        targets.push({ row: row, col: col });
      }
      d.targets = targets;
      for (i = 0; i < targets.length; i++) telegraphTiles(g, targets[i].row, targets[i].col, 1.1 + 0.75);
      sfx(g, 'bossRoar', { pitch: 1.3, vol: 0.6 });
    } else {
      var count = ph + 1, alive = g.aliveZombies() - d.parts.length - 1;
      if (alive > 12) count = 1;
      var spots = [];
      for (i = 0; i < count; i++) {
        var r = g.rng.pick(g.rows), x = z.x - BOSS_FRONT - 30 - g.rng.range(0, 70);
        spots.push({ row: r, x: x, id: pickSummon(g, ph) });
        telegraphPortal(g, x, grid.groundY(r), 1.0);
      }
      d.spots = spots;
      sfx(g, 'summon');
    }
  }
  function telegraphTiles(g, row, col, life) {
    var cells = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]];
    for (var i = 0; i < cells.length; i++) {
      var r = row + cells[i][0], c = col + cells[i][1];
      if (!g.isRowActive(r) || c < 0 || c >= CFG.COLS) continue;
      var center = i === 0;
      (function (cx, cy, ctr) {
        marker(cx, cy, life, function (k, u) {
          var pulse = 0.5 + 0.5 * Math.sin(u * 30);
          k.globalAlpha = 0.25 + 0.25 * pulse;
          art.rrect(k, -TW / 2 + 6, -CFG.TILE_H / 2 + 6, TW - 12, CFG.TILE_H - 12, 14, ctr ? 'rgba(255,80,150,0.55)' : 'rgba(255,210,80,0.45)', 0);
          k.globalAlpha = 0.9;
          k.strokeStyle = ctr ? '#ff4a9a' : '#ffd24a'; k.lineWidth = 4; k.setLineDash([10, 8]); k.lineDashOffset = -u * 60;
          art.rrectPath(k, -TW / 2 + 6, -CFG.TILE_H / 2 + 6, TW - 12, CFG.TILE_H - 12, 14); k.stroke(); k.setLineDash([]);
          if (ctr) { // mira encolhendo
            var rr = 50 - u * 30;
            k.strokeStyle = '#fff'; k.lineWidth = 3;
            k.beginPath(); k.arc(0, 0, rr, 0, PI2); k.stroke();
            k.beginPath(); k.moveTo(-rr - 8, 0); k.lineTo(-rr + 8, 0); k.moveTo(rr - 8, 0); k.lineTo(rr + 8, 0); k.moveTo(0, -rr - 8); k.lineTo(0, -rr + 8); k.moveTo(0, rr - 8); k.lineTo(0, rr + 8); k.stroke();
          }
        });
      })(grid.colX(c), grid.rowY(r), center);
    }
  }
  function telegraphPortal(g, x, y, life) {
    marker(x, y, life, function (k, u) {
      var r = 30 + u * 34;
      k.globalAlpha = 0.85;
      // coluna de luz
      k.fillStyle = art.lin(k, 0, -150, 0, 0, 'rgba(255,140,230,0)', 'rgba(255,140,230,' + (0.45 * u) + ')');
      k.fillRect(-r * 0.6, -150, r * 1.2, 150);
      k.save(); k.scale(1, 0.38);
      for (var i = 0; i < 3; i++) {
        k.strokeStyle = CONFETTI_COLORS[(i + ((u * 12) | 0)) % CONFETTI_COLORS.length]; k.lineWidth = 9;
        k.beginPath(); k.arc(0, 0, r - i * 10, u * 8 + i, u * 8 + i + PI * 1.4); k.stroke();
      }
      k.fillStyle = 'rgba(120,40,160,0.45)'; k.beginPath(); k.arc(0, 0, r * 0.7, 0, PI2); k.fill();
      k.restore();
      for (i = 0; i < 4; i++) { var a = u * 10 + i * 1.57; art.sparkle(k, Math.cos(a) * r, -10 - Math.abs(Math.sin(a * 1.3)) * 40 * u, 6, CONFETTI_COLORS[i]); }
    });
  }
  function launchBomb(z, g, t) {
    var sc = 1, fromX = z.x + 30, fromY = z.y - 250;
    var tx = grid.colX(t.col), ty = grid.rowY(t.row);
    var flight = 0.75;
    marker(tx, ty, flight, function (k, u) {
      var x = U.lerp(fromX, tx, u) - tx, y = U.lerp(fromY, ty, u) - 220 * 4 * u * (1 - u) - ty;
      k.save(); k.translate(x, y); k.rotate(u * 12);
      drawConfettiBomb(k, 1, u);
      k.restore();
    });
    sfx(g, 'throw', { pitch: 1.2 });
  }
  function drawConfettiBomb(ctx, s, u) {
    art.circle(ctx, 0, 0, 15 * s, art.vol(ctx, 0, 0, 15 * s, '#c07aff'), 3);
    ctx.save(); ctx.beginPath(); ctx.arc(0, 0, 15 * s, 0, PI2); ctx.clip();
    for (var i = 0; i < 6; i++) art.circle(ctx, Math.cos(i * 1.1) * 9 * s, Math.sin(i * 1.7) * 9 * s, 3 * s, CONFETTI_COLORS[i], 0);
    ctx.restore();
    art.rrect(ctx, -4 * s, -20 * s, 8 * s, 7 * s, 2, '#ffd24a', 2);
    art.sparkle(ctx, 0, -24 * s, (6 + 3 * Math.sin((u || 0) * 50)) * s, '#fff6a0');
  }
  function bombLand(z, g, t, stun) {
    var cx = grid.colX(t.col), cy = grid.rowY(t.row);
    var cells = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]];
    for (var i = 0; i < cells.length; i++) {
      var p = g.plantAt(t.row + cells[i][0], t.col + cells[i][1]);
      if (p && !p.dead && !p.def.instant) {
        g.stunPlant(p, stun);
        (function (pp) {
          marker(pp.x, pp.y, stun, function (k, u) {
            if (pp.dead) return;
            for (var j = 0; j < 3; j++) { var a = u * stun * 5 + j * 2.1; art.star(k, Math.cos(a) * 24, -96 + Math.sin(a) * 6, 7, CONFETTI_COLORS[j * 2], 1.5); }
          });
        })(p);
      }
    }
    if (fxOk()) {
      HB.fx.burst(cx, cy - 20, { count: 40, colors: CONFETTI_COLORS, shape: 'square', speed: [120, 380], life: [0.6, 1.3], size: [4, 8], gravity: 260, drag: 0.6 });
      HB.fx.ring(cx, cy, { radius: TW * 1.4, color: '#ff8ad0', life: 0.45, width: 10 });
      HB.fx.shake(6, 0.25);
    }
    sfx(g, 'confetti');
  }
  function bossDoSummon(z, g) {
    var spots = z.data.spots || [];
    for (var i = 0; i < spots.length; i++) {
      var s = spots[i];
      var nz = g.spawnZombie(s.id, s.row, { x: s.x, rising: 0.7 });
      if (fxOk()) HB.fx.burst(s.x, grid.groundY(s.row) - 30, { count: 22, colors: CONFETTI_COLORS, shape: 'square', speed: [80, 260], life: [0.5, 1.0], size: [3, 7], gravity: 300 });
    }
    z.data.mouthT = 0.6;
  }

  reg({
    id: 'reimomo', name: 'Rei Momo Zumbi', hp: 9000, speed: 0.25, weight: 99, boss: true, big: true, noGen: true, noEat: true, noLaneChange: true,
    mowerImmune: true, mowerDamage: 1500, w: 250, reach: 0, bite: 0, armLoss: false, headPop: false, customDeath: true, noVary: true,
    shadow: false, bounds: { x: -215, y: -345, w: 450, h: 600 },
    desc: 'O dono do carnaval zumbi chega num carro alegórico gigante. Invoca foliões, joga bombas de confete que atordoam plantas e esmaga tudo pela frente.',
    stats: 'Vida: 9000 · Chefe · Invoca zumbis · Confete atordoa plantas · Imune a lentidão',
    init: function (z, g) {
      var d = z.data;
      bossGuards(z);
      d.parts = []; d.mode = 'enter'; d.phase = 1; d.actIdx = 0; d.act = null; d.actT = 0; d.cool = 3.5; d.mouthT = 0; d.roarT = 0;
      d.rollX = 0; d.pending = [];
      z.x = Math.max(z.x, 1400);
      for (var i = 0; i < g.rows.length; i++) if (g.rows[i] !== z.row) spawnPart(z, g, g.rows[i]);
      sfx(g, 'bossRoar');
      if (g.banner) g.banner('O Rei Momo chegou!', { color: '#ffd84a', time: 2.6, size: 64 });
      try { if (HB.audio && HB.audio.music) HB.audio.music('boss'); } catch (e) { /* ok */ }
    },
    onDamage: function (z, amount, opts, g) {
      // explosões/fogo/raio que atingem várias partes do carro no mesmo passo contam uma vez só
      var tp = opts.type;
      if (tp === 'explosion' || tp === 'fire' || tp === 'lightning' || tp === 'lobbed' || tp === 'ground') {
        var d = z.data, key = (g ? g.time : 0) + '|' + tp + '|' + amount;
        if (d.lastArea === key && d.lastAreaSrc === (opts.source || null)) return 0;
        d.lastArea = key; d.lastAreaSrc = opts.source || null;
      }
      return amount;
    },
    update: function (z, dt, g) {
      var d = z.data;
      d.mouthT = Math.max(0, d.mouthT - dt);
      d.roarT = Math.max(0, d.roarT - dt);
      if (d.mode === 'enter') {
        z.x -= 46 * dt; d.rollX += 46 * dt;
        if (z.x <= 1100) { z.x = 1100; d.mode = 'fight'; d.roarT = 1.2; sfx(g, 'bossRoar'); if (fxOk()) HB.fx.shake(10, 0.5); }
        syncParts(z, g);
        return true;
      }
      // fase
      var ph = bossPhase(z);
      if (ph > d.phase) {
        d.phase = ph; d.roarT = 1.4; d.cool = Math.min(d.cool, 1.2);
        sfx(g, 'bossRoar', { pitch: 0.85 });
        if (g.banner) g.banner(ph === 2 ? 'O Rei Momo se irritou!' : 'O Rei Momo está FURIOSO!', { color: '#ff7a5a', time: 2.2, size: 56 });
        if (fxOk()) { HB.fx.shake(12, 0.6); HB.fx.burst(z.x, z.y - 200, { count: 50, colors: CONFETTI_COLORS, shape: 'square', speed: [150, 420], life: [0.6, 1.2], size: [4, 8], gravity: 300 }); }
      }
      // eventos agendados (bombas no ar)
      for (var i = d.pending.length - 1; i >= 0; i--) {
        var ev = d.pending[i];
        ev.t -= dt;
        if (ev.t <= 0) { d.pending.splice(i, 1); bombLand(z, g, ev.target, ev.stun); }
      }
      // ação atual
      var rolling = true;
      if (d.act) {
        d.actT += dt;
        if (d.act === 'confetti') {
          rolling = false;
          if (!d.fired && d.actT >= 1.1) {
            d.fired = true;
            var stun = d.phase === 1 ? 3.5 : d.phase === 2 ? 4 : 4.5;
            for (i = 0; i < d.targets.length; i++) { launchBomb(z, g, d.targets[i]); d.pending.push({ t: 0.75, target: d.targets[i], stun: stun }); }
          }
          if (d.actT >= 1.45) d.act = null;
        } else {
          rolling = false;
          if (!d.fired && d.actT >= 1.0) { d.fired = true; bossDoSummon(z, g); }
          if (d.actT >= 1.5) d.act = null;
        }
        if (!d.act) d.cool = d.phase === 1 ? 6.5 : d.phase === 2 ? 5.5 : 4.2;
      } else {
        d.cool -= dt;
        if (d.cool <= 0) bossStartAction(z, g);
      }
      // contato com plantas: tritura (o carro fica preso enquanto houver planta na frente)
      var front = z.x - BOSS_FRONT, blocked = false;
      for (i = 0; i < g.plants.length; i++) {
        var p = g.plants[i];
        if (p.dead || p.def.instant || !g.isRowActive(p.row)) continue;
        if (p.x + 30 >= front && p.x - 30 <= z.x + 120) {
          blocked = true;
          g.damagePlant(p, 520 * dt, { type: 'crush', cause: 'crushed', zombie: z });
          if (fxOk() && Math.random() < 0.25) HB.fx.burst(p.x + 20, p.y - 30, { count: 2, colors: ['#4caf3a', '#8bd96a', '#ffd24a'], shape: 'leaf', speed: [60, 160], life: [0.4, 0.7], gravity: 400 });
        }
      }
      d.blocked = blocked;
      if (rolling && !blocked) {
        var v = z.speed * (d.phase === 3 ? 1.5 : 1) * dt;
        z.x -= v; d.rollX += v;
      } else if (blocked) d.rollX += 10 * dt;   // rodas patinando
      syncParts(z, g);
      if (d.phase === 3 && fxOk() && Math.random() < dt * 4) HB.fx.smoke(z.x + rnd(-80, 100), z.y - rnd(40, 200), { count: 1, radius: 10, color: 'rgba(60,60,60,0.45)' });
      return true;
    },
    onDeath: function (z, g, kind) {
      var d = z.data;
      z.deathDur = 3.6; d.dfx = 0;
      var parts = d.parts || [];
      for (var i = 0; i < parts.length; i++) if (!parts[i].dying) g.killZombie(parts[i], { kind: 'vanish' });
      // a festa acabou: todos os foliões caem junto
      var all = g.zombies.slice();
      for (i = 0; i < all.length; i++) { var o = all[i]; if (o !== z && !o.dying && o.id !== 'momoparte') g.killZombie(o, { kind: 'normal' }); }
      sfx(g, 'bossDie');
      if (fxOk()) { HB.fx.shake(16, 1.2); HB.fx.flash('#fff3c4', 0.5, 0.4); }
      try { if (HB.audio && HB.audio.music) HB.audio.music(null); } catch (e) { /* ok */ }
    },
    updateDying: function (z, dt, g) {
      var d = z.data;
      d.dfx -= dt;
      if (d.dfx <= 0 && z.deathT < 3.0) {
        d.dfx = 0.1;
        if (fxOk()) {
          var x = z.x + rnd(-150, 160), y = z.y + rnd(-280, 120);
          HB.fx.burst(x, y, { count: 18, colors: CONFETTI_COLORS, shape: Math.random() < 0.5 ? 'square' : 'star', speed: [100, 320], life: [0.5, 1.1], size: [4, 8], gravity: 250 });
          if (Math.random() < 0.35) { var fy = rnd(160, 320), fx2 = rnd(300, 1150); HB.fx.burst(fx2, fy, { count: 26, colors: CONFETTI_COLORS, shape: 'spark', speed: [160, 300], life: [0.4, 0.8], gravity: 120, drag: 0.8 }); HB.fx.burst(fx2, fy, { count: 6, color: '#fff6a0', shape: 'star', speed: [20, 80], life: [0.4, 0.7], gravity: 40 }); }
          if (Math.random() < 0.4) HB.fx.ring(x, y, { radius: 60, color: CONFETTI_COLORS[(Math.random() * 6) | 0], life: 0.4, width: 6 });
          if (Math.random() < 0.3) sfx(g, 'confetti', { pitch: rnd(0.8, 1.3), vol: 0.6 });
        }
      }
      if (z.deathT >= 2.2 && !d.bigBoom) {
        d.bigBoom = true;
        if (fxOk()) {
          HB.fx.flash('#ffffff', 0.7, 0.5); HB.fx.shake(18, 0.7);
          HB.fx.burst(z.x, z.y - 120, { count: 90, colors: CONFETTI_COLORS, shape: 'square', speed: [200, 620], life: [0.8, 1.6], size: [5, 10], gravity: 220, drag: 0.7 });
          HB.fx.smoke(z.x, z.y, { count: 12, radius: 140 });
        }
        sfx(g, 'boom');
      }
    },
    draw: function (ctx, z, g) { drawBoss(ctx, z, g); },
    preview: function (ctx, z) {
      ctx.save(); ctx.translate(4, -86); ctx.scale(0.4, 0.4);
      drawBoss(ctx, z, null);
      ctx.restore();
    }
  });

  /* ---------------- arte do chefe ---------------- */
  function drawWheel(ctx, x, y, r, ang) {
    art.circle(ctx, x, y, r, art.vol(ctx, x, y, r, '#3a3040'), 3.5);
    art.circle(ctx, x, y, r * 0.72, art.lin(ctx, x - r, y - r, x + r, y + r, '#ffe46a', '#d8961a'), 3);
    ctx.strokeStyle = '#8a5a10'; ctx.lineWidth = 3;
    for (var i = 0; i < 6; i++) {
      var a = ang + i * PI / 3;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * r * 0.68, y + Math.sin(a) * r * 0.68); ctx.stroke();
    }
    art.circle(ctx, x, y, r * 0.22, '#ff4a7a', 2.5);
  }
  function drawBulbs(ctx, x0, x1, y, n, t, dmg) {
    for (var i = 0; i < n; i++) {
      var x = x0 + (x1 - x0) * i / (n - 1);
      var broken = dmg > 0 && ((i * 7) % 5) < dmg * 2;
      var on = !broken && ((i + ((t * 6) | 0)) % 3 !== 0);
      if (on) art.circle(ctx, x, y, 7, 'rgba(255,240,150,0.35)', 0);
      art.circle(ctx, x, y, 4, broken ? '#4a4a4a' : on ? '#fff6a0' : '#c9a24a', 1.8);
    }
  }
  function drawFeathers(ctx, t, droop) {
    var cols = ['#ff4a7a', '#ffd24a', '#4ad0ff', '#7dff8a', '#c07aff', '#ff8a3a', '#ff4a7a'];
    for (var i = 0; i < 7; i++) {
      var a = -PI * 0.86 + i * (PI * 0.72 / 6) + Math.sin(t * 1.8 + i) * 0.04 + droop * (i - 3) * 0.08;
      ctx.save(); ctx.translate(70, -110); ctx.rotate(a + HALF);
      var L = 170 - Math.abs(i - 3) * 14;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-22, -L * 0.4, -16, -L * 0.85, 0, -L); ctx.bezierCurveTo(16, -L * 0.85, 22, -L * 0.4, 0, 0); ctx.closePath();
      art.finish(ctx, art.lin(ctx, 0, 0, 0, -L, art.shade(cols[i], -0.2), cols[i], art.shade(cols[i], 0.4)), 3);
      ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(0, -L + 10); ctx.stroke();
      art.circle(ctx, 0, -L * 0.72, 7, '#fffdf2', 2); art.circle(ctx, 0, -L * 0.72, 3.5, '#2f6fb0', 0);
      ctx.restore();
    }
  }
  function drawMask(ctx, open, dmg) {
    // mascarão dourado na frente do carro (a boca abre na invocação)
    ctx.save(); ctx.translate(-118, 70);
    // plumas laterais
    art.leaf(ctx, -10, -40, 50, 14, -2.3, '#ff4a7a', 2.5, true); art.leaf(ctx, 30, -44, 50, 14, -0.8, '#4ad0ff', 2.5, true);
    ctx.beginPath(); ctx.ellipse(10, 0, 52, 60, 0, 0, PI2);
    art.finish(ctx, art.lin(ctx, -40, -60, 50, 60, '#fff2a0', '#ffcf3a', '#d8861a'), 3.5);
    // olhos vazados com cílios
    art.ellipse(ctx, -12, -16, 14, 9, '#4a1060', 3, -0.2); art.ellipse(ctx, 30, -16, 14, 9, '#4a1060', 3, 0.2);
    art.circle(ctx, -12, -16, 4, '#ff4a7a', 0); art.circle(ctx, 30, -16, 4, '#ff4a7a', 0);
    // bochechas
    art.blush(ctx, -26, 10, 9); art.blush(ctx, 46, 10, 9);
    // boca
    var oh = 10 + open * 26;
    ctx.beginPath(); ctx.moveTo(-18, 22); ctx.quadraticCurveTo(10, 30 + oh, 38, 22); ctx.quadraticCurveTo(10, 30, -18, 22); ctx.closePath();
    art.finish(ctx, open > 0.1 ? '#2a0a3a' : '#c0261e', 3);
    if (open > 0.1) art.circle(ctx, 10, 32 + oh * 0.4, 6 + open * 6, 'rgba(255,120,220,0.6)', 0);
    // brilhos
    art.ellipse(ctx, -16, -40, 10, 5, 'rgba(255,255,255,0.6)', 0, -0.5);
    if (dmg >= 1) { ctx.strokeStyle = '#7a4a10'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(40, -50); ctx.lineTo(30, -34); ctx.lineTo(38, -24); ctx.stroke(); }
    if (dmg >= 2) { art.poly(ctx, [-38, 20, -30, 36, -44, 34], '#7a4a10', 2); }
    ctx.restore();
  }
  function drawKing(ctx, z, t, d, g) {
    var act = d.act, at = d.actT || 0, dmg = d.phase ? d.phase - 1 : 0;
    var bounce = Math.sin(t * 4) * 3;
    ctx.save(); ctx.translate(20, -14 + bounce * 0.4);
    if (z.dying) { var dk = z.deathT; ctx.translate(dk * 30, Math.min(dk, 2) * 10); ctx.rotate(Math.min(1.3, dk * 0.6)); }
    // capa atrás
    ctx.beginPath(); ctx.moveTo(-40, -150); ctx.quadraticCurveTo(-70, -40, -56, 0); ctx.lineTo(80, 0); ctx.quadraticCurveTo(84, -60, 50, -150); ctx.closePath();
    art.finish(ctx, art.lin(ctx, -60, -150, 80, 0, '#e8473a', '#a01e1e'), 3);
    // pernas (sentado)
    thick3(ctx, -10, -30, -36, -24, -40, 0, 18, '#ffd24a');
    thick3(ctx, 22, -30, 0, -22, -2, 0, 18, '#e8b82a');
    art.ellipse(ctx, -48, 0, 14, 7, '#c0261e', 3); art.ellipse(ctx, -10, 0, 14, 7, '#a01e1e', 3);
    // barriga com losangos
    ctx.beginPath(); ctx.ellipse(6, -78, 50, 56, 0, 0, PI2);
    art.finish(ctx, art.vol(ctx, 6, -78, 56, '#ffd24a'), 3.5);
    ctx.save(); ctx.beginPath(); ctx.ellipse(6, -78, 50, 56, 0, 0, PI2); ctx.clip();
    for (var r = 0; r < 6; r++) for (var c = 0; c < 6; c++) {
      if ((r + c) % 2) continue;
      var x = -50 + c * 20 + (r % 2) * 10, y = -134 + r * 22;
      art.poly(ctx, [x, y - 11, x + 10, y, x, y + 11, x - 10, y], (r + c) % 4 ? '#e8473a' : '#4ad0ff', 0);
    }
    art.ellipse(ctx, -14, -104, 16, 10, 'rgba(255,255,255,0.35)', 0, -0.5);
    ctx.restore();
    // gola de pele
    for (var i = 0; i < 7; i++) art.circle(ctx, -34 + i * 12, -132 + Math.abs(i - 3) * 2, 10, '#fffdf2', 2.5);
    for (i = 0; i < 6; i++) art.circle(ctx, -28 + i * 12, -131 + Math.abs(i - 2.5) * 2, 2, '#2a2a1a', 0);
    // braço de trás: segura a bomba de confete (ergue no ataque)
    var raise = act === 'confetti' ? (at < 1.1 ? U.ease.outBack(Math.min(1, at / 0.5)) : Math.max(0, 1 - (at - 1.1) / 0.3)) : 0;
    var throwK = act === 'confetti' && at >= 1.0 && at < 1.25 ? (at - 1.0) / 0.25 : 0;
    var bA = U.lerp(0.5, -1.15, raise) - throwK * 1.2;
    var bx0 = 46, by0 = -118, bex = bx0 + Math.cos(bA) * 34, bey = by0 + Math.sin(bA) * 34;
    var bwx = bex + Math.cos(bA - 0.5) * 30, bwy = bey + Math.sin(bA - 0.5) * 30;
    thick3(ctx, bx0, by0, bex, bey, bwx, bwy, 18, '#e8473a');
    art.circle(ctx, bwx, bwy, 10, d.skin || '#9bb87a', 3);
    if (raise > 0.05 && !(d.fired && act === 'confetti')) {
      ctx.save(); ctx.translate(bwx, bwy - 18);
      var gl = 0.5 + 0.5 * Math.sin(t * 20);
      art.circle(ctx, 0, 0, 26 + gl * 6, 'rgba(255,120,220,' + (0.25 * raise) + ')', 0);
      drawConfettiBomb(ctx, 1.1, t);
      ctx.restore();
    }
    // cabeça
    var hx = 0, hy = -168;
    var roar = d.roarT > 0 ? Math.min(1, d.roarT * 2) : 0;
    ctx.save(); ctx.translate(hx, hy + Math.sin(t * 4 + 1) * 2); ctx.rotate(Math.sin(t * 2) * 0.05 - roar * 0.12);
    var skin = d.skin || '#9bb87a';
    ctx.beginPath(); ctx.ellipse(0, 0, 38, 36, 0, 0, PI2);
    art.finish(ctx, art.vol(ctx, 0, 0, 38, skin), 3.5);
    art.ellipse(ctx, 34, 4, 7, 11, art.shade(skin, -0.2), 2.5);
    // bochechas gordas
    art.blush(ctx, -24, 12, 9); art.blush(ctx, 20, 14, 8);
    // olhos
    var angry = d.phase === 3 ? 0.5 : d.phase === 2 ? 0.25 : 0;
    var blink = blinkAt(t, 0.3);
    if (z.dying) {
      ctx.strokeStyle = OUT; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-22, -14); ctx.lineTo(-6, 2); ctx.moveTo(-6, -14); ctx.lineTo(-22, 2); ctx.moveTo(6, -10); ctx.lineTo(18, 2); ctx.moveTo(18, -10); ctx.lineTo(6, 2); ctx.stroke();
    } else art.eye(ctx, -14, -6, 12, { lookX: -0.6, pupil: 0.36, sclera: d.phase === 3 ? '#ffd0c0' : '#f8f2d0', blink: blink, angry: angry, lid: art.shade(skin, -0.1) });
    if (!z.dying) art.eye(ctx, 12, -4, 9, { lookX: -0.6, lookY: 0.2, pupil: 0.38, sclera: d.phase === 3 ? '#ffd0c0' : '#f8f2d0', blink: blink, angry: angry, sad: angry ? 0 : 0.3, lid: art.shade(skin, -0.1), side: -1 });
    if (angry && !z.dying) { art.brow(ctx, -14, -22, 22, 0.35, 5); art.brow(ctx, 13, -19, 16, -0.35, 5); }
    // bigodão
    ctx.beginPath(); ctx.moveTo(-2, 10); ctx.quadraticCurveTo(-18, 2, -30, 14); ctx.quadraticCurveTo(-16, 12, -2, 16); ctx.quadraticCurveTo(12, 12, 22, 16); ctx.quadraticCurveTo(14, 2, -2, 10); ctx.closePath();
    art.finish(ctx, '#3a2a1a', 2);
    // boca: sorriso / rugido
    var mo = 0.3 + roar * 0.7 + (act === 'summon' && at < 1.1 ? 0.4 : 0);
    ctx.beginPath(); ctx.moveTo(-20, 20); ctx.quadraticCurveTo(-2, 22 + mo * 22, 16, 20); ctx.quadraticCurveTo(-2, 24, -20, 20); ctx.closePath();
    art.finish(ctx, '#3b1616', 2.5);
    art.rrect(ctx, -6, 20, 7, 6 + mo * 3, 1.5, '#ffd24a', 1.5);   // dente de ouro
    // apito na invocação
    if (act === 'summon' && at < 1.1) {
      art.rrect(ctx, -44, 22, 26, 9, 4, '#ffd24a', 2.5); art.circle(ctx, -44, 26, 6, '#ffd24a', 2.5);
      for (i = 0; i < 2; i++) { var nt = (t * 2 + i * 0.5) % 1; ctx.globalAlpha = 1 - nt; art.icon(ctx, 'music', -60 - nt * 30, 10 - nt * 40, 20, CONFETTI_COLORS[i * 2]); ctx.globalAlpha = 1; }
    }
    // coroa
    ctx.save(); ctx.translate(2, -30); ctx.rotate(-0.1 + (dmg >= 2 ? 0.18 : 0));
    ctx.beginPath(); ctx.moveTo(-30, 4); ctx.lineTo(-34, -30); ctx.lineTo(-17, -14); ctx.lineTo(-6, -40); ctx.lineTo(6, -14); ctx.lineTo(20, -36); ctx.lineTo(26, -12); ctx.lineTo(36, -28); ctx.lineTo(32, 4); ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, -40, 0, 4, '#fff2a0', '#ffcf3a', '#d8861a'), 3);
    art.rrect(ctx, -32, -6, 66, 12, 4, '#e8a21e', 2.5);
    art.circle(ctx, -6, 0, 4.5, '#e8473a', 2); art.circle(ctx, 12, 0, 4, '#4ad0ff', 2); art.circle(ctx, -22, 0, 3.5, '#7dff8a', 2);
    art.circle(ctx, -34, -30, 3.5, '#fffdf2', 1.5); art.circle(ctx, -6, -40, 4, '#fffdf2', 1.5); art.circle(ctx, 20, -36, 3.5, '#fffdf2', 1.5); art.circle(ctx, 36, -28, 3.5, '#fffdf2', 1.5);
    ctx.restore();
    ctx.restore();
    // braço da frente com cetro (ergue na invocação)
    var up = act === 'summon' ? (at < 1.0 ? U.ease.outBack(Math.min(1, at / 0.4)) : Math.max(0, 1 - (at - 1.0) / 0.4)) : 0;
    var fA = U.lerp(PI - 0.6 + Math.sin(t * 4) * 0.08, PI + 1.0, up);
    var fx0 = -30, fy0 = -116, fex = fx0 + Math.cos(fA) * 32, fey = fy0 + Math.sin(fA) * 32;
    var fwx = fex + Math.cos(fA + 0.5) * 28, fwy = fey + Math.sin(fA + 0.5) * 28;
    // cetro
    ctx.save(); ctx.translate(fwx, fwy); ctx.rotate(-0.25 - up * 0.3);
    art.rrect(ctx, -4, -70, 8, 100, 4, art.lin(ctx, -4, 0, 4, 0, '#fff2a0', '#d8961a'), 2.5);
    art.star(ctx, 0, -82, 18, art.lin(ctx, 0, -100, 0, -64, '#fff6a0', '#ffb01e'), 3);
    if (up > 0.2) { art.circle(ctx, 0, -82, 30, 'rgba(255,240,150,' + (0.3 * up) + ')', 0); art.sparkle(ctx, 16, -100, 10 * up, '#fff'); }
    ctx.restore();
    thick3(ctx, fx0, fy0, fex, fey, fwx, fwy, 18, '#e8473a');
    art.circle(ctx, fwx, fwy, 10, d.skin || '#9bb87a', 3);
    ctx.restore();
  }
  function drawBoss(ctx, z, g) {
    var d = z.data || EMPTY, t = z.t || 0;
    var dmg = d.phase ? d.phase - 1 : 0;
    var dying = z.dying, dk = dying ? z.deathT : 0;
    ctx.save();
    if (dying) { // balança, inclina e afunda
      var shake = dk < 2.2 ? Math.sin(dk * 40) * 4 * Math.min(1, dk) : 0;
      ctx.translate(shake, dk > 2.2 ? (dk - 2.2) * 120 : 0);
      ctx.rotate(dk > 2.2 ? Math.min(0.25, (dk - 2.2) * 0.25) : 0);
      ctx.globalAlpha *= dk > 2.4 ? Math.max(0, 1 - (dk - 2.4) / 1.1) : 1;
    }
    var bump = d.blocked ? Math.sin(t * 30) * 1.5 : Math.sin((d.rollX || 0) * 0.15) * 1.2;
    // sombra
    art.shadow(ctx, 10, 214, 200, 30, 0.5);
    ctx.translate(0, bump);
    // plumas atrás
    drawFeathers(ctx, t, dmg * 0.6 + (dying ? dk : 0));
    // trono
    ctx.beginPath(); ctx.moveTo(10, 20); ctx.lineTo(12, -150); ctx.quadraticCurveTo(70, -210, 128, -150); ctx.lineTo(130, 20); ctx.closePath();
    art.finish(ctx, art.lin(ctx, 10, -190, 130, 20, '#c040a0', '#7a1a6a'), 3.5);
    ctx.strokeStyle = '#ffcf3a'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(20, 14); ctx.lineTo(22, -144); ctx.quadraticCurveTo(70, -196, 120, -144); ctx.lineTo(122, 14); ctx.stroke();
    art.star(ctx, 70, -188, 16, '#ffd24a', 3);
    // nível de baixo (caixa arlequim)
    var bx = -150, by = 16, bw = 320, bh = 116;
    art.rrect(ctx, bx, by, bw, bh, 14, art.lin(ctx, bx, by, bx, by + bh, '#2fc0c8', '#1a7a90'), 3.5);
    ctx.save(); art.rrectPath(ctx, bx, by, bw, bh, 14); ctx.clip();
    for (var r = 0; r < 4; r++) for (var c = 0; c < 12; c++) {
      if ((r + c) % 2) continue;
      var x = bx + c * 30 + 15, y = by + r * 34 + 10;
      art.poly(ctx, [x, y - 17, x + 15, y, x, y + 17, x - 15, y], (r * 3 + c) % 3 === 0 ? '#ff4a7a' : (r * 3 + c) % 3 === 1 ? '#ffd24a' : '#7a2a9a', 0);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(bx, by, bw, 16);
    ctx.restore();
    art.rrect(ctx, bx - 6, by - 10, bw + 12, 16, 7, art.lin(ctx, 0, by - 10, 0, by + 6, '#fff2a0', '#d8961a'), 3);
    drawBulbs(ctx, bx + 6, bx + bw - 6, by - 2, 14, t, dmg);
    // saia com franja
    var sy = by + bh - 6;
    art.rrect(ctx, bx - 14, sy, bw + 28, 54, 10, art.lin(ctx, 0, sy, 0, sy + 54, '#c040a0', '#6a1060'), 3.5);
    ctx.fillStyle = '#ffcf3a';
    ctx.beginPath(); ctx.moveTo(bx - 10, sy + 46);
    for (var fxp = bx - 10; fxp < bx + bw + 14; fxp += 18) ctx.quadraticCurveTo(fxp + 9, sy + 66 + Math.sin(t * 5 + fxp) * 2, fxp + 18, sy + 46);
    ctx.lineTo(bx + bw + 14, sy + 40); ctx.lineTo(bx - 10, sy + 40); ctx.closePath();
    art.finish(ctx, '#ffcf3a', 2.5);
    drawBulbs(ctx, bx, bx + bw, sy + 18, 16, t + 0.3, dmg);
    // rodas
    var wa = -(d.rollX || 0) / 30;
    drawWheel(ctx, -100, 196, 32, wa); drawWheel(ctx, 128, 196, 32, wa + 0.5);
    // serpentinas
    ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (var s = 0; s < 3; s++) {
      ctx.strokeStyle = CONFETTI_COLORS[s + 1];
      ctx.beginPath(); ctx.moveTo(bx + 40 + s * 90, by + 4);
      for (var k = 1; k <= 6; k++) ctx.quadraticCurveTo(bx + 40 + s * 90 + (k % 2 ? 12 : -12), by + 4 + k * 10 - 5, bx + 40 + s * 90, by + 4 + k * 10);
      ctx.stroke();
    }
    // rei
    drawKing(ctx, z, t, d, g);
    // mascarão na frente
    var open = d.mouthT > 0 ? d.mouthT / 0.6 : (d.act === 'summon' ? Math.min(1, (d.actT || 0) / 0.8) : 0);
    drawMask(ctx, open, dmg);
    // rachaduras/fumaça quando ferido
    if (dmg >= 1) { ctx.strokeStyle = 'rgba(40,20,40,0.7)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(120, 20); ctx.lineTo(108, 52); ctx.lineTo(124, 74); ctx.lineTo(112, 100); ctx.stroke(); }
    if (dmg >= 2) { ctx.beginPath(); ctx.moveTo(-40, 132); ctx.lineTo(-28, 150); ctx.lineTo(-44, 170); ctx.stroke(); art.poly(ctx, [150, 30, 170, 40, 162, 60], '#3a1a3a', 2); }
    ctx.restore();
  }

  /* ---------------- partes invisíveis do carro (hitbox nas outras linhas) ---------------- */
  reg({
    id: 'momoparte', name: 'Carro Alegórico', hp: 1000, speed: 0, weight: 99, hidden: true, noGen: true, extra: true, big: true, noEat: true, noLaneChange: true,
    mowerImmune: true, mowerDamage: 1500, w: 250, reach: 0, bite: 0, armLoss: false, headPop: false, noVary: true,
    shadow: false, bounds: { x: -10, y: -10, w: 20, h: 20 },
    desc: 'Parte do carro alegórico do Rei Momo (não aparece no almanaque).', stats: '',
    init: function (z) { z.untargetable = false; z.noBlock = true; },
    onDamage: function (z, amount, opts, g) {
      var b = z.data.boss;
      if (!b || b.dying || !g) return 0;
      FWD.type = opts.type || 'straight'; FWD.source = opts.source || null; FWD.silent = !!opts.silent;
      FWD.ignoreArmor = !!opts.ignoreArmor; FWD.noFlash = !!opts.noFlash; FWD.force = true;
      var amt = amount * (opts.type === 'mower' ? 1 / 3 : 1);
      g.damageZombie(b, amt, FWD);
      return 0;
    },
    onDeath: function (z, g, kind) {
      var b = z.data.boss;
      if (!b || b.dying) return;
      // devorado (Dioneia) ou removido: vira mordida no chefe e a parte se refaz
      var i = b.data.parts.indexOf(z);
      if (i >= 0) b.data.parts.splice(i, 1);
      g.damageZombie(b, 400, { type: 'straight', force: true });
      spawnPart(b, g, z.row);
    },
    update: function (z, dt, g) {
      var b = z.data.boss;
      if (!b || b.remove || b.dying) { g.killZombie(z, { kind: 'vanish' }); return true; }
      z.x = b.x;
      return true;
    },
    draw: function () {}
  });
})();
