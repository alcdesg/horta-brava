/* Horta Brava — battle.js [core]
 * Cena da batalha (HB.scenes.battle) e a classe HB.Battle (instância atual em HB.game).
 * Grade, entidades (plantas, zumbis, projéteis, orvalho, carrinhos, lápides), colisões, HUD,
 * seleção/plantio (toque-toque e arrastar), pausa, vitória/derrota.
 * Contrato completo em docs/ARCHITECTURE.md.
 */
(function () {
  'use strict';
  var HB = window.HB, CFG = HB.CFG, U = HB.util, art = HB.art, ui = HB.ui, grid = HB.grid;
  var HUD = CFG.HUD, TW = CFG.TILE_W, TH = CFG.TILE_H, OUT = CFG.OUTLINE;
  var EMPTY = {};
  var PLANT_BOUNDS = { x: -64, y: -132, w: 128, h: 150 };
  var ZOMBIE_BOUNDS = { x: -80, y: -196, w: 160, h: 214 };
  var INTRO_T = 2.6;
  var FLASH_BUDGET = 10;      // máx. de entidades piscando (flash branco isolado) por quadro — desempenho no celular

  function sfx(name, opts) { if (HB.audio) HB.audio.play(name, opts); }

  /* =====================================================================
   * Sprites de projétil padrão (desenhados em 0,0; ctx já rotacionado por pr.rot).
   * Plantas podem registrar mais: HB.projSprites.meu = function (ctx, pr) {...}
   * ===================================================================== */
  HB.projSprites = {
    corn: function (ctx, pr) {
      var r = pr.r;
      ctx.beginPath();
      ctx.moveTo(-r * 1.1, 0);
      ctx.quadraticCurveTo(-r * 0.9, -r * 1.05, r * 0.3, -r * 0.95);
      ctx.quadraticCurveTo(r * 1.25, -r * 0.6, r * 1.2, 0);
      ctx.quadraticCurveTo(r * 1.25, r * 0.6, r * 0.3, r * 0.95);
      ctx.quadraticCurveTo(-r * 0.9, r * 1.05, -r * 1.1, 0);
      ctx.closePath();
      art.finish(ctx, art.lin(ctx, 0, -r, 0, r, '#fff39a', '#ffc21e', '#e08a0a'), 2.5);
      art.ellipse(ctx, r * 0.1, -r * 0.4, r * 0.45, r * 0.22, 'rgba(255,255,255,0.8)', 0);
    },
    ice: function (ctx, pr) {
      var r = pr.r;
      art.circle(ctx, 0, 0, r * 1.6, 'rgba(170,230,255,0.25)', 0);
      art.poly(ctx, [r * 1.3, 0, r * 0.45, -r * 1.05, -r * 0.8, -r * 0.8, -r * 1.2, 0, -r * 0.8, r * 0.8, r * 0.45, r * 1.05],
        art.lin(ctx, 0, -r, 0, r, '#effcff', '#8fdcff', '#3fa6e0'), 2.5);
      art.poly(ctx, [r * 0.5, -r * 0.45, -r * 0.3, -r * 0.5, -r * 0.5, 0], 'rgba(255,255,255,0.85)', 0);
    },
    ball: function (ctx, pr) {
      var r = pr.r;
      art.circle(ctx, 0, 0, r, art.vol(ctx, 0, 0, r, pr.color || '#7bd14a'), 2.5);
      art.circle(ctx, -r * 0.35, -r * 0.35, r * 0.3, 'rgba(255,255,255,0.75)', 0);
    },
    spear: function (ctx, pr) {
      art.rrect(ctx, -30, -4, 44, 8, 4, art.lin(ctx, 0, -4, 0, 4, '#d9f29a', '#7fb43a'), 2.5);
      ctx.strokeStyle = '#5f8a2a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-14, -4); ctx.lineTo(-14, 4); ctx.moveTo(2, -4); ctx.lineTo(2, 4); ctx.stroke();
      art.poly(ctx, [14, -7, 30, 0, 14, 7], '#e8e2c8', 2.5);
    },
    chunk: function (ctx, pr) {
      var r = pr.r;
      art.rrect(ctx, -r, -r, r * 2, r * 2, r * 0.5, art.lin(ctx, 0, -r, 0, r, '#ffe873', '#f0a21e'), 2.5);
      ctx.fillStyle = 'rgba(150,90,10,0.55)';
      ctx.beginPath(); ctx.arc(-r * 0.4, -r * 0.3, r * 0.15, 0, 6.3); ctx.arc(r * 0.35, r * 0.2, r * 0.15, 0, 6.3); ctx.arc(-r * 0.1, r * 0.5, r * 0.12, 0, 6.3); ctx.fill();
    },
    seed: function (ctx, pr) {
      art.ellipse(ctx, 0, 0, pr.r * 1.2, pr.r * 0.8, pr.color || '#3b1f4a', 2.5);
      art.circle(ctx, -pr.r * 0.4, -pr.r * 0.3, pr.r * 0.3, 'rgba(255,255,255,0.7)', 0);
    }
  };

  /* =====================================================================
   * Pré-visualização (cartões, almanaque) — game é null em def.draw.
   * ===================================================================== */
  HB.makePlantStub = function (def) {
    return { uid: 0, id: def.id, def: def, row: 2, col: 0, x: 0, y: 0, hp: def.hp || 300, maxHp: def.hp || 300,
      t: 1, born: 9, flash: 0, dead: false, data: {}, kick: 0, stunT: 0, phase: 0, preview: true };
  };
  HB.makeZombieStub = function (def) {
    return { uid: 0, id: def.id, def: def, row: 2, x: 0, y: 0, yOff: 0, hp: def.hp || 200, maxHp: def.hp || 200,
      armor: def.armor || 0, maxArmor: def.armor || 0, shield: def.shield || 0, maxShield: def.shield || 0, umbrella: !!def.umbrella,
      state: 'walk', t: 0, walkPhase: 0.8, eatPhase: 0, flash: 0, slowT: 0, stunT: 0, freezeT: 0, burnT: 0,
      dying: false, deathT: 0, data: {}, mul: 1, preview: true };
  };
  /** desenha a planta (pés em x,y) com cache; scale 1 = tamanho do gramado */
  HB.drawPlantPreview = function (ctx, def, x, y, scale) {
    scale = scale || 1;
    var b = def.bounds || PLANT_BOUNDS;
    if (!def.draw) return;
    art.drawCached(ctx, 'pv:' + def.id + ':' + scale.toFixed(3), x + b.x * scale, y + b.y * scale, b.w * scale, b.h * scale, function (c) {
      c.scale(scale, scale); c.translate(-b.x, -b.y);
      var stub = HB.makePlantStub(def);
      if (def.shadow !== false) art.shadow(c, 0, 0, (def.shadow && def.shadow[0]) || 34, (def.shadow && def.shadow[1]) || 11);
      if (def.preview) def.preview(c, stub); else def.draw(c, stub, null);
    });
  };
  HB.drawZombiePreview = function (ctx, def, x, y, scale) {
    scale = scale || 1;
    var b = def.bounds || ZOMBIE_BOUNDS;
    if (!def.draw) return;
    art.drawCached(ctx, 'zv:' + def.id + ':' + scale.toFixed(3), x + b.x * scale, y + b.y * scale, b.w * scale, b.h * scale, function (c) {
      c.scale(scale, scale); c.translate(-b.x, -b.y);
      var stub = HB.makeZombieStub(def);
      if (def.shadow !== false) art.shadow(c, 0, 0, (def.shadow && def.shadow[0]) || 32, (def.shadow && def.shadow[1]) || 10);
      if (def.preview) def.preview(c, stub); else def.draw(c, stub, null);
    });
  };

  /**
   * Cartão de semente. opts { cost=true, dim (sem orvalho), cdFrac (0..1 recarga restante), selected, free (esteira) }
   */
  HB.drawSeedCard = function (ctx, def, x, y, w, h, o) {
    o = o || EMPTY;
    var k = w / 74;
    if (o.selected) {
      ctx.save(); ctx.shadowColor = '#fff27a'; ctx.shadowBlur = 18;
      art.rrect(ctx, x - 3, y - 3, w + 6, h + 6, 12 * k, '#fff27a', 0);
      ctx.restore();
    }
    art.rrect(ctx, x, y, w, h, 10 * k, art.lin(ctx, 0, y, 0, y + h, '#fff9e2', '#ecd49a'), 3);
    var wx = x + 5 * k, wy = y + 5 * k, ww = w - 10 * k, wh = h - 32 * k;
    art.rrect(ctx, wx, wy, ww, wh, 7 * k, art.lin(ctx, 0, wy, 0, wy + wh, '#c9efb0', '#86c95e'), 2);
    ctx.save(); art.rrectPath(ctx, wx, wy, ww, wh, 7 * k); ctx.clip();
    HB.drawPlantPreview(ctx, def, x + w / 2, wy + wh - 6 * k, 0.56 * k * (def.cardScale || 1));
    ctx.restore();
    if (o.cost !== false) {
      var cy = y + h - 14 * k;
      if (o.free) ui.text(ctx, 'grátis', x + w / 2, cy, { size: 15 * k, color: '#2c6e1b', stroke: false, shadow: false });
      else {
        art.dewDrop(ctx, x + 15 * k, cy + 1, 6.5 * k, 0, false);
        ui.text(ctx, String(def.cost), x + w / 2 + 8 * k, cy, { size: 21 * k, color: o.dim ? '#c0392b' : '#3a2a12', stroke: false, shadow: false });
      }
    }
    if (o.cdFrac > 0) {
      ctx.save(); art.rrectPath(ctx, x, y, w, h, 10 * k); ctx.clip();
      ctx.fillStyle = 'rgba(20,20,20,0.55)'; ctx.fillRect(x, y, w, h * o.cdFrac);
      ctx.restore();
    }
    if (o.dim) { ctx.save(); art.rrectPath(ctx, x, y, w, h, 10 * k); ctx.fillStyle = 'rgba(70,70,70,0.38)'; ctx.fill(); ctx.restore(); }
  };

  /* =====================================================================
   * Cenário (gramado) — renderizado uma vez num canvas em cache.
   * ===================================================================== */
  var THEMES = {
    day: { sky: ['#6cc0f2', '#d3f1ff'], hill: '#9ad57e', bush: '#4c9c38', fence: '#fff3d6', fenceLine: '#6a5030',
      lawnA: '#87d457', lawnB: '#74c548', dirtA: '#b48452', dirtB: '#a5774a', wall: '#f3bf78', deck: '#c99359', walk: '#dad3c4', soil: '#6b4a2a' },
    night: { sky: ['#0b1534', '#2a3a6a'], hill: '#24405a', bush: '#1d3d34', fence: '#a7b3c9', fenceLine: '#2a3148',
      lawnA: '#3f7f5a', lawnB: '#36714f', dirtA: '#5f4c3c', dirtB: '#564434', wall: '#8b7aa8', deck: '#6f5a4a', walk: '#7d8494', soil: '#3a2c24' },
    rain: { sky: ['#56626e', '#99a4ad'], hill: '#6f8a72', bush: '#3f6e40', fence: '#d8d2c4', fenceLine: '#4a4238',
      lawnA: '#6eae4c', lawnB: '#61a042', dirtA: '#8f6a48', dirtB: '#836040', wall: '#c9a27a', deck: '#a07a52', walk: '#b0aaa0', soil: '#4e3a26' }
  };
  HB.THEMES = THEMES;

  function drawScenery(c, theme, rowActive) {
    var T = THEMES[theme] || THEMES.day, r = U.makeRng(7331), W = CFG.W, H = CFG.H, i, x, y;
    var LX = CFG.LAWN_X, LY = CFG.LAWN_Y, LR = grid.LAWN_RIGHT, LB = grid.LAWN_BOTTOM;
    // céu
    c.fillStyle = art.lin(c, 0, 0, 0, LY, T.sky[0], T.sky[1]); c.fillRect(0, 0, W, LY + 10);
    if (theme === 'night') {
      for (i = 0; i < 70; i++) { c.globalAlpha = r.range(0.3, 1); art.sparkle(c, r.range(0, W), r.range(0, LY - 30), r.range(1.5, 4), '#fff'); }
      c.globalAlpha = 1;
      c.fillStyle = art.rad(c, 990, 52, 10, 90, 'rgba(255,250,210,0.5)', 'rgba(255,250,210,0)'); c.fillRect(890, 0, 200, 140);
      art.circle(c, 990, 52, 32, '#fff8d8', 3);
      art.circle(c, 980, 44, 7, 'rgba(200,190,150,0.6)', 0); art.circle(c, 1000, 62, 5, 'rgba(200,190,150,0.6)', 0);
    } else if (theme === 'day') {
      c.fillStyle = art.rad(c, 975, 50, 20, 95, 'rgba(255,245,170,0.75)', 'rgba(255,245,170,0)'); c.fillRect(870, 0, 210, 150);
      art.circle(c, 975, 50, 34, art.lin(c, 0, 16, 0, 84, '#fff6a0', '#ffc93a'), 3);
    }
    // nuvens
    var clouds = theme === 'rain' ? 9 : 5;
    for (i = 0; i < clouds; i++) {
      x = r.range(-40, W); y = r.range(12, 70);
      var cc = theme === 'night' ? 'rgba(120,135,180,0.35)' : theme === 'rain' ? 'rgba(70,78,88,0.7)' : 'rgba(255,255,255,0.92)';
      c.fillStyle = cc;
      c.beginPath();
      c.arc(x, y, 22, 0, 6.3); c.arc(x + 26, y - 10, 28, 0, 6.3); c.arc(x + 58, y, 22, 0, 6.3); c.arc(x + 30, y + 8, 22, 0, 6.3);
      c.fill();
    }
    // colinas e arbustos ao fundo
    c.fillStyle = T.hill;
    c.beginPath(); c.moveTo(0, 120);
    for (x = 0; x <= W; x += 80) c.quadraticCurveTo(x + 40, 72 + r.range(-12, 12), x + 80, 112);
    c.lineTo(W, 140); c.lineTo(0, 140); c.closePath(); c.fill();
    if (theme === 'rain') {
      // barracas de feira
      for (x = 140; x < W; x += 190) {
        var sw = 150, top = 58 + r.range(-6, 6), cols = [['#e8473a', '#fff4e0'], ['#f2b51e', '#fff4e0'], ['#3a98d8', '#fff4e0']][((x / 190) | 0) % 3];
        art.rrect(c, x + 10, top + 26, sw - 20, 60, 4, '#8a6a4a', 2.5);
        for (i = 0; i < 6; i++) {
          c.beginPath(); c.moveTo(x + i * sw / 6, top); c.lineTo(x + (i + 1) * sw / 6, top);
          c.lineTo(x + (i + 1) * sw / 6, top + 26); c.quadraticCurveTo(x + (i + 0.5) * sw / 6, top + 36, x + i * sw / 6, top + 26); c.closePath();
          art.finish(c, cols[i % 2], 2);
        }
        for (i = 0; i < 4; i++) art.circle(c, x + 30 + i * 28, top + 52, 9, ['#ff7a3a', '#9be35f', '#ffd84a', '#d24a8a'][i], 2);
      }
    } else {
      for (x = 90; x < W + 40; x += 46) {
        y = 108 + r.range(-6, 6);
        var br = r.range(26, 36);
        art.circle(c, x, y, br, T.bush, 0);
        art.circle(c, x - br * 0.3, y - br * 0.35, br * 0.45, art.shade(T.bush, 0.15), 0);
      }
    }
    // cerca
    var fy0 = 66, fy1 = LY + 6;
    if (theme !== 'rain') {
      c.fillStyle = art.shade(T.fence, -0.12);
      c.strokeStyle = T.fenceLine; c.lineWidth = 2.5;
      [86, 118].forEach(function (ry) { c.fillRect(100, ry, W - 100, 10); c.strokeRect(100, ry, W - 100, 10); });
      for (x = 104; x < W; x += 30) {
        c.beginPath();
        c.moveTo(x, fy1); c.lineTo(x, fy0 + 10); c.lineTo(x + 11, fy0); c.lineTo(x + 22, fy0 + 10); c.lineTo(x + 22, fy1); c.closePath();
        c.fillStyle = art.lin(c, x, 0, x + 22, 0, T.fence, art.shade(T.fence, -0.15)); c.fill();
        c.strokeStyle = T.fenceLine; c.stroke();
      }
    } else {
      c.fillStyle = '#7a8088'; c.fillRect(100, LY - 22, W - 100, 30);
      c.strokeStyle = '#4a4f55'; c.lineWidth = 2;
      for (x = 100; x < W; x += 40) c.strokeRect(x, LY - 22, 40, 15);
    }

    // casa (esquerda)
    c.fillStyle = art.lin(c, 0, 0, 72, 0, art.shade(T.wall, -0.1), T.wall); c.fillRect(0, 0, 72, H);
    c.strokeStyle = art.shade(T.wall, -0.3); c.lineWidth = 2;
    for (y = 8; y < H; y += 20) { c.beginPath(); c.moveTo(0, y); c.lineTo(72, y); c.stroke(); }
    art.rrect(c, 62, -10, 14, H + 20, 0, art.shade(T.wall, 0.45), 2.5);
    // janelas
    [[8, 170], [8, 520]].forEach(function (wp) {
      var wx = wp[0], wy = wp[1];
      art.rrect(c, wx - 4, wy - 6, 56, 104, 6, art.shade(T.wall, 0.45), 3);
      var glass = theme === 'night' ? art.lin(c, 0, wy, 0, wy + 90, '#ffe9a0', '#ffc65a') : art.lin(c, 0, wy, 0, wy + 90, '#bfe6ff', '#7fb8e0');
      art.rrect(c, wx + 2, wy, 44, 88, 4, glass, 2.5);
      c.strokeStyle = OUT; c.lineWidth = 2.5;
      c.beginPath(); c.moveTo(wx + 24, wy); c.lineTo(wx + 24, wy + 88); c.moveTo(wx + 2, wy + 44); c.lineTo(wx + 46, wy + 44); c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.5)'; c.fillRect(wx + 6, wy + 4, 6, 30);
      art.rrect(c, wx - 6, wy + 92, 60, 16, 4, '#a0602a', 2.5);
      for (i = 0; i < 4; i++) art.circle(c, wx + 2 + i * 15, wy + 90, 6, ['#ff6a8a', '#ffd84a', '#ff9a3a', '#e85adf'][i], 2);
    });
    // varanda (deck)
    var DX0 = 76, DX1 = LX - 2;
    c.fillStyle = T.deck; c.fillRect(DX0, LY - 18, DX1 - DX0, H);
    for (y = LY - 18; y < H; y += 24) {
      c.fillStyle = ((y / 24) | 0) % 2 ? art.shade(T.deck, -0.06) : T.deck; c.fillRect(DX0, y, DX1 - DX0, 24);
      c.strokeStyle = art.shade(T.deck, -0.35); c.lineWidth = 2;
      c.beginPath(); c.moveTo(DX0, y); c.lineTo(DX1, y); c.stroke();
      c.fillStyle = art.shade(T.deck, -0.4);
      c.fillRect(DX0 + 8, y + 10, 3, 3); c.fillRect(DX1 - 12, y + 10, 3, 3);
    }
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(DX0, LY - 18, 8, H);
    c.fillStyle = art.shade(T.deck, -0.3); c.fillRect(DX1 - 6, LY - 18, 8, H);
    // beiral do telhado
    c.fillStyle = theme === 'night' ? '#4a3a5a' : '#b24a32';
    c.beginPath(); c.moveTo(0, 0); c.lineTo(150, 0); c.lineTo(96, 42); c.lineTo(0, 42); c.closePath(); c.fill();
    c.strokeStyle = OUT; c.lineWidth = 3; c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 2;
    for (x = 12; x < 130; x += 18) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x - 4, 40); c.stroke(); }

    // calçada (direita)
    c.fillStyle = T.walk; c.fillRect(LR, LY - 20, W - LR, H);
    c.strokeStyle = art.shade(T.walk, -0.22); c.lineWidth = 2;
    for (y = LY - 20; y < H; y += 46) for (x = LR + 8; x < W; x += 46) {
      art.rrect(c, x + 2, y + 2, 42, 42, 5, art.shade(T.walk, r.range(-0.06, 0.06)), 0);
      c.strokeRect(x + 2, y + 2, 42, 42);
    }
    c.fillStyle = art.shade(T.walk, -0.3); c.fillRect(LR, LY - 20, 9, H);

    // gramado
    for (var row = 0; row < CFG.ROWS; row++) {
      for (var col = 0; col < CFG.COLS; col++) {
        var tx = LX + col * TW, ty = LY + row * TH;
        var alt = (row + col) % 2 === 0;
        if (rowActive[row]) {
          var base = alt ? T.lawnA : T.lawnB;
          c.fillStyle = art.lin(c, 0, ty, 0, ty + TH, art.shade(base, 0.07), art.shade(base, -0.05));
          c.fillRect(tx, ty, TW, TH);
          // folhinhas de grama
          for (i = 0; i < 16; i++) {
            var gx = tx + r.range(6, TW - 6), gy = ty + r.range(8, TH - 4), gl = r.range(4, 8);
            c.strokeStyle = r.chance(0.5) ? art.shade(base, -0.22) : art.shade(base, 0.22);
            c.lineWidth = 1.6;
            c.beginPath(); c.moveTo(gx - 2, gy); c.lineTo(gx - 3, gy - gl); c.moveTo(gx + 1, gy); c.lineTo(gx + 3, gy - gl * 0.8); c.stroke();
          }
          if (theme === 'rain' && r.chance(0.12)) art.ellipse(c, tx + r.range(25, 85), ty + r.range(30, 90), r.range(14, 24), r.range(5, 8), 'rgba(140,170,200,0.45)', 0);
          if (r.chance(0.18)) { // florzinha
            var fx = tx + r.range(12, TW - 12), fyy = ty + r.range(12, TH - 12), fc = r.pick(['#ffffff', '#fff27a', '#ffb3d0']);
            for (i = 0; i < 5; i++) art.circle(c, fx + Math.cos(i * 1.256) * 3, fyy + Math.sin(i * 1.256) * 3, 2.4, fc, 0);
            art.circle(c, fx, fyy, 1.8, '#f2a21e', 0);
          }
        } else {
          c.fillStyle = alt ? T.dirtA : T.dirtB; c.fillRect(tx, ty, TW, TH);
          for (i = 0; i < 6; i++) art.ellipse(c, tx + r.range(10, TW - 10), ty + r.range(10, TH - 10), r.range(4, 10), r.range(2, 5), art.shade(T.dirtA, r.range(-0.25, -0.1)), 0);
          for (i = 0; i < 3; i++) art.circle(c, tx + r.range(10, TW - 10), ty + r.range(10, TH - 10), r.range(2, 4), '#c9c0b0', 1.5);
        }
      }
      if (!rowActive[row] && (rowActive[row - 1] || rowActive[row + 1])) {
        // bordinha de grama entre terra e gramado
        var ey = rowActive[row - 1] ? LY + row * TH : LY + (row + 1) * TH;
        c.fillStyle = 'rgba(40,25,10,0.25)'; c.fillRect(LX, ey - (rowActive[row - 1] ? 0 : 6), LR - LX, 6);
      }
    }
    // sombra da cerca sobre o topo do gramado
    c.fillStyle = art.lin(c, 0, LY, 0, LY + 22, 'rgba(0,0,0,0.22)', 'rgba(0,0,0,0)'); c.fillRect(LX, LY, LR - LX, 22);
    // canteiro inferior
    c.fillStyle = T.soil; c.fillRect(LX - 2, LB, LR - LX + 4, H - LB);
    c.fillStyle = art.shade(T.soil, -0.25); c.fillRect(LX - 2, LB, LR - LX + 4, 5);
    for (x = LX + 14; x < LR - 8; x += 26) {
      var fc2 = r.pick(theme === 'night' ? ['#9ab0ff', '#d0b0ff', '#ffffff'] : ['#ff5a6a', '#ffd84a', '#ffffff', '#ff9ad0', '#b07aff']);
      art.leaf(c, x - 2, H - 4, 14, 5, -2.2, '#3f8f2b', 1.5, true);
      art.leaf(c, x + 2, H - 4, 14, 5, -0.9, '#3f8f2b', 1.5, true);
      for (i = 0; i < 5; i++) art.circle(c, x + Math.cos(i * 1.256) * 5, LB + 15 + Math.sin(i * 1.256) * 5 + r.range(-2, 2), 4, fc2, 1.5);
      art.circle(c, x, LB + 15, 3, '#f2a21e', 1);
    }
    // contorno leve do gramado
    c.strokeStyle = 'rgba(30,50,10,0.35)'; c.lineWidth = 3; c.strokeRect(LX, LY, LR - LX, LB - LY);
    if (theme === 'night') { c.fillStyle = 'rgba(10,20,60,0.18)'; c.fillRect(0, 0, W, H); }
  }

  /** desenha o cenário completo (para fundos de menus). rowActive: array de 5 booleanos */
  HB.drawScenery = drawScenery;

  /* =====================================================================
   * Classe Battle
   * ===================================================================== */
  function findWorld(id) {
    var ws = HB.WORLDS || [];
    for (var i = 0; i < ws.length; i++) if (ws[i].id === id) return ws[i];
    return ws[0] || null;
  }
  function activeRows(rows) {
    if (Array.isArray(rows)) return rows.slice();
    if (rows === 1) return [2];
    if (rows === 3) return [1, 2, 3];
    if (rows === 2) return [1, 2];
    if (rows === 4) return [0, 1, 2, 3];
    return [0, 1, 2, 3, 4];
  }

  function Battle(params) {
    params = params || {};
    var level = params.level || (HB.LEVELS && HB.LEVELS[params.levelId]);
    if (!level) throw new Error('Fase inexistente: ' + params.levelId);
    var settings = HB.save.settings();
    this.params = params; this.level = level; this.levelId = level.id;
    this.world = findWorld(level.world);
    this.theme = level.theme || (this.world && this.world.theme) || 'day';
    this.seed = params.seed !== undefined ? params.seed : (Math.random() * 1e9) | 0;
    this.rng = U.makeRng(this.seed);
    this.rows = activeRows(level.rows);
    this.rowActive = [false, false, false, false, false];
    for (var i = 0; i < this.rows.length; i++) this.rowActive[this.rows[i]] = true;
    this.dew = level.startDew !== undefined ? level.startDew : CFG.START_DEW;
    this.time = 0; this.uiT = 0; this.speed = 1; this.paused = false;
    this.phase = params.skipIntro ? 'play' : 'intro'; this.introT = params.skipIntro ? INTRO_T : 0;
    this.result = 'playing'; this.endT = 0; this.leaving = false;
    this.plants = []; this.zombies = []; this.projs = []; this.dews = []; this.mowers = []; this.graves = [];
    this._projPool = [];
    this.grid = [];
    for (var r = 0; r < CFG.ROWS; r++) { this.grid.push([]); for (var c = 0; c < CFG.COLS; c++) this.grid[r].push(null); }
    this.uid = 1;
    this.stats = { plantsPlaced: 0, plantsLost: 0, mowersUsed: 0, zombiesKilled: 0, dewCollected: 0, shovelUsed: 0, time: 0 };
    this.listeners = {};
    this.data = {};             // livre para scripts de fase (tutorial etc.)
    this.banners = []; this.hintObj = null; this.arrows = [];
    this.selected = null; this.drag = null; this.hoverX = -1; this.hoverY = -1;
    this.autoCollect = params.autoCollect !== undefined ? !!params.autoCollect : !!settings.autoCollect;
    this.skyDew = level.skyDew === false ? 0 : (level.skyDew !== undefined ? level.skyDew : (level.conveyor ? 0 : this.theme === 'night' ? 0.3 : 1));
    this.skyDewT = this.rng.range(3, 6);
    this.rowCool = [0, 0, 0, 0, 0];
    this.counterPulse = 0; this.dewErrT = 0;
    this.lastKill = null;
    this.reward = null;
    this.boss = null;
    this.lightT = this.rng.range(8, 16);
    this._q = []; this._q2 = []; this._drawList = [];
    this.mowers = [];
    for (i = 0; i < this.rows.length; i++) this.mowers[this.rows[i]] = { row: this.rows[i], x: CFG.MOWER_X, y: grid.groundY(this.rows[i]), state: level.noMowers ? 'gone' : 'idle', t: 0 };
    // lápides
    this.setupGraves(level.tombstones);
    // cartões
    this.conveyor = null;
    this.cards = [];
    if (level.conveyor) this.setupConveyor(level.conveyor);
    else this.setupCards(params.plants || level.plants);
    this.director = new HB.WaveDirector(this, level.waves || { list: [['comum']] });
    // botões do HUD
    var self = this;
    this.btnSpeed = new ui.Button({ x: HUD.speedX, y: HUD.pauseY, w: HUD.btnSize, h: HUD.btnSize, style: 'wood', label: '1×', size: 30,
      onClick: function () { self.speed = self.speed === 1 ? 2 : 1; self.btnSpeed.label = self.speed + '×'; self.btnSpeed.style = self.speed === 2 ? 'gold' : 'wood'; } });
    this.btnPause = new ui.Button({ x: HUD.pauseX, y: HUD.pauseY, w: HUD.btnSize, h: HUD.btnSize, style: 'wood', icon: 'pause',
      onClick: function () { self.setPaused(true); } });
    this.hudButtons = [this.btnSpeed, this.btnPause];
    this.buildPauseMenu();
    HB.fx.reset();
    HB.game = this;
    if (level.onStart) HB.engine.safe('level.onStart', function () { level.onStart(self); });
    this.emit('start');
  }
  HB.Battle = Battle;
  var B = Battle.prototype;

  /* ---------------- configuração ---------------- */
  B.setupCards = function (list) {
    var ids = [];
    var src = list || (HB.save.progress().unlockedPlants || []);
    var forced = this.level.forcedPlants || [];
    forced.forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
    src.forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
    var slots = Math.max(this.level.seedSlots || (list ? ids.length : CFG.SEED_SLOTS), forced.length);
    ids = ids.filter(function (id) { if (!HB.PLANTS[id]) { console.warn('[HB] planta inexistente: ' + id); return false; } return true; }).slice(0, Math.max(1, slots));
    for (var i = 0; i < ids.length; i++) {
      var def = HB.PLANTS[ids[i]];
      this.cards.push({ def: def, id: def.id, x: HUD.cardX + i * (HUD.cardW + HUD.cardGap), y: HUD.cardY, w: HUD.cardW, h: HUD.cardH,
        cd: def.startRecharge || 0, cdMax: def.recharge || 7.5, errT: 0 });
    }
    this.barEnd = HUD.cardX + Math.max(1, ids.length) * (HUD.cardW + HUD.cardGap);
    this.shovelRect = { x: this.barEnd + 4, y: HUD.cardY + 4, w: HUD.shovelW, h: HUD.cardH - 8 };
  };
  /** level.conveyor = { plants: {id: peso}, interval: 4, max: 9, first: 1.5, sequence: ['milho', ...], fastCount: 5, fastInterval: 2.6 } */
  B.setupConveyor = function (cfg) {
    var max = cfg.max || 9;
    this.conveyor = { cfg: cfg, cards: [], t: cfg.first !== undefined ? cfg.first : 1.2, max: max, belt: 0, seqI: 0, drawn: 0 };
    this.barEnd = HUD.cardX + max * (HUD.cardW + HUD.cardGap);
    this.shovelRect = { x: this.barEnd + 4, y: HUD.cardY + 4, w: HUD.shovelW, h: HUD.cardH - 8 };
  };
  /** level.tombstones = [[row,col], ...] ou { count: 5, minCol: 4, maxCol: 8 } */
  B.setupGraves = function (ts) {
    if (!ts) return;
    var list = [];
    if (Array.isArray(ts)) list = ts;
    else {
      var n = ts.count || 4, guard = 0;
      while (list.length < n && guard++ < 200) {
        var rr = this.rng.pick(this.rows), cc = this.rng.int(ts.minCol || 4, ts.maxCol || 8);
        if (!list.some(function (g) { return g[0] === rr && g[1] === cc; })) list.push([rr, cc]);
      }
    }
    for (var i = 0; i < list.length; i++) this.addGrave(list[i][0], list[i][1]);
  };

  /* ---------------- eventos ---------------- */
  /** game.on('plant'|'collect'|'wave'|'spawn'|'zombieDie'|'plantRemoved'|'mower'|'start'|'win'|'lose', fn) */
  B.on = function (name, fn) { (this.listeners[name] = this.listeners[name] || []).push(fn); };
  B.emit = function (name, data) {
    var l = this.listeners[name], self = this;
    if (l) for (var i = 0; i < l.length; i++) HB.engine.safe('evento ' + name, function () { l[i](data, self); });
    if (this.level.onEvent) HB.engine.safe('level.onEvent', function () { self.level.onEvent(self, name, data); });
  };
  B.sfx = function (name, opts) { sfx(name, opts); };

  /* ---------------- linhas ---------------- */
  B.isRowActive = function (row) { return row >= 0 && row < CFG.ROWS && this.rowActive[row]; };
  B.pickRow = function () {
    var w = [], i;
    for (i = 0; i < this.rows.length; i++) w.push([this.rows[i], 1 + this.rowCool[this.rows[i]]]);
    var row = this.rng.weighted(w);
    for (i = 0; i < this.rows.length; i++) this.rowCool[this.rows[i]] = Math.min(4, this.rowCool[this.rows[i]] + 1);
    this.rowCool[row] = 0;
    return row;
  };
  /** linhas ativas vizinhas (row-1, row+1) */
  B.neighborRows = function (row) {
    var out = [];
    if (this.isRowActive(row - 1)) out.push(row - 1);
    if (this.isRowActive(row + 1)) out.push(row + 1);
    return out;
  };
  B.tileRect = function (row, col) { return { x: grid.tileLeft(col), y: grid.tileTop(row), w: TW, h: TH }; };
  B.cardRect = function (plantId) {
    for (var i = 0; i < this.cards.length; i++) if (this.cards[i].id === plantId) { var c = this.cards[i]; return { x: c.x, y: c.y, w: c.w, h: c.h }; }
    return null;
  };

  /* ---------------- plantas ---------------- */
  B.plantAt = function (row, col) { return (row >= 0 && row < CFG.ROWS && col >= 0 && col < CFG.COLS) ? this.grid[row][col] : null; };
  B.canPlace = function (id, row, col) {
    var def = HB.PLANTS[id];
    if (!def || row < 0 || row >= CFG.ROWS || col < 0 || col >= CFG.COLS || !this.rowActive[row]) return false;
    if (this.graveAt(row, col)) return false;
    var existing = this.grid[row][col];
    if (def.canPlace) return !!def.canPlace(this, row, col, existing);
    return !existing;
  };
  /** planta (sem custo). opts.force ignora validação. Retorna a planta ou null. */
  B.placePlant = function (id, row, col, opts) {
    opts = opts || EMPTY;
    var def = HB.PLANTS[id];
    if (!def) return null;
    if (!opts.force && !this.canPlace(id, row, col)) return null;
    var existing = this.grid[row][col];
    if (existing && !existing.dead) this.removePlant(existing, 'replaced');
    var hp = def.hp || 300;
    var p = { uid: this.uid++, id: id, def: def, row: row, col: col, x: grid.colX(col), y: grid.groundY(row),
      hp: hp, maxHp: hp, t: 0, born: 0, flash: 0, dead: false, data: {}, kick: 0, stunT: 0,
      phase: this.rng.range(0, 6.28), preview: false };
    this.grid[row][col] = p;
    this.plants.push(p);
    var self = this;
    if (def.init) HB.engine.safe('plant.init ' + id, function () { def.init(p, self); });
    HB.fx.burst(p.x, p.y - 4, { count: 10, colors: ['#8a5a2a', '#6b4422', '#a8733d'], speed: [60, 160], life: [0.3, 0.6], size: [3, 6], gravity: 600, angle: -Math.PI / 2, spread: 2.4 });
    if (!opts.silent) sfx('plant');
    this.stats.plantsPlaced++;
    this.emit('plant', p);
    return p;
  };
  /** cause: 'shovel'|'eaten'|'destroyed'|'crushed'|'exploded'|'self'|'replaced' */
  B.removePlant = function (p, cause) {
    if (!p || p.dead) return;
    p.dead = true; p.removeCause = cause;
    if (this.grid[p.row][p.col] === p) this.grid[p.row][p.col] = null;
    var self = this;
    if (p.def.onRemove) HB.engine.safe('plant.onRemove', function () { p.def.onRemove(p, self, cause); });
    if (cause === 'eaten' || cause === 'destroyed' || cause === 'crushed' || cause === 'exploded') {
      this.stats.plantsLost++;
      HB.fx.burst(p.x, p.y - 30, { count: 12, colors: ['#4caf3a', '#8bd96a', '#2f7d24'], shape: 'leaf', speed: [80, 200], life: [0.5, 0.9], size: [4, 7], gravity: 300 });
      if (cause === 'eaten') sfx('bite', { pitch: 0.8 });
    }
    this.emit('plantRemoved', { plant: p, cause: cause });
  };
  /** opts { zombie, type:'bite'|'explosion'|'crush'|..., cause } -> dano aplicado */
  B.damagePlant = function (p, amount, opts) {
    opts = opts || EMPTY;
    if (!p || p.dead || p.def.instant) return 0;
    if (p.def.onDamage) { var r = p.def.onDamage(p, amount, opts, this); if (typeof r === 'number') amount = r; }
    if (amount <= 0) return 0;
    p.hp -= amount;
    if (opts.type !== 'bite') p.flash = 0.15;
    if (p.hp <= 0) { p.hp = 0; this.removePlant(p, opts.cause || (opts.type === 'crush' ? 'crushed' : opts.zombie ? 'eaten' : 'destroyed')); }
    return amount;
  };
  B.healPlant = function (p, amount) {
    if (!p || p.dead) return 0;
    var h = Math.min(amount, p.maxHp - p.hp);
    if (h > 0) p.hp += h;
    return h;
  };
  /** 8 vizinhos (e o próprio tile se includeSelf) */
  B.neighbors = function (row, col, out, includeSelf) {
    out = out || []; out.length = 0;
    for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
      if (!includeSelf && !dr && !dc) continue;
      var p = this.plantAt(row + dr, col + dc);
      if (p && !p.dead) out.push(p);
    }
    return out;
  };
  B.plantsInRadius = function (x, y, rad, out) {
    out = out || []; out.length = 0;
    var r2 = rad * rad;
    for (var i = 0; i < this.plants.length; i++) { var p = this.plants[i]; if (!p.dead && U.dist2(x, y, p.x, p.y) <= r2) out.push(p); }
    return out;
  };
  /** planta mais à direita da linha com x < xMax (útil p/ zumbis) */
  B.plantsInRow = function (row, out) {
    out = out || []; out.length = 0;
    if (row < 0 || row >= CFG.ROWS) return out;
    for (var c = 0; c < CFG.COLS; c++) { var p = this.grid[row][c]; if (p && !p.dead) out.push(p); }
    return out;
  };

  /* ---------------- zumbis ---------------- */
  /** opts { x, grave:true (sai de uma lápide aleatória), rising (s), hp } */
  B.spawnZombie = function (id, row, opts) {
    opts = opts || EMPTY;
    var def = HB.ZOMBIES[id];
    if (!def) { console.warn('[HB] zumbi inexistente: ' + id); return null; }
    var x = opts.x, rising = opts.rising || 0;
    if (opts.grave) {
      var gs = this.graves.filter(function (g) { return !g.dead; });
      if (gs.length) { var g = this.rng.pick(gs); row = g.row; x = grid.colX(g.col) - 10; rising = rising || 1.3; }
    }
    if (row === undefined || row === null || !this.isRowActive(row)) row = this.pickRow();
    var hp = opts.hp || def.hp || 200;
    var z = { uid: this.uid++, id: id, def: def, row: row,
      x: x !== undefined ? x : CFG.SPAWN_X + this.rng.range(0, 36), y: grid.groundY(row), yOff: 0,
      hp: hp, maxHp: hp, armor: def.armor || 0, maxArmor: def.armor || 0, shield: def.shield || 0, maxShield: def.shield || 0,
      umbrella: !!def.umbrella, state: 'walk', target: null, t: this.rng.range(0, 10), walkPhase: this.rng.range(0, 10), eatPhase: 0,
      flash: 0, slowT: 0, slowF: 0.5, stunT: 0, freezeT: 0, burnT: 0, burnDps: 0,
      dying: false, deathT: 0, deathKind: '', deathDur: 1.4, remove: false,
      speed: CFG.ZOMBIE_SPEED * (def.speed || 1) * this.rng.range(0.94, 1.06), speedMul: 1, mul: 1,
      bite: def.bite !== undefined ? def.bite : CFG.BITE_DPS, w: def.w || 46, reach: def.reach !== undefined ? def.reach : 22,
      untargetable: false, noBlock: false, rising: rising, risingMax: rising, laneT: 1, laneFrom: 0, laneTo: 0,
      chompT: 0, data: {}, boss: !!def.boss };
    this.zombies.push(z);
    var self = this;
    if (def.init) HB.engine.safe('zombie.init ' + id, function () { def.init(z, self); });
    HB.save.markZombieSeen(id);
    if (def.boss) this.boss = z;
    if (rising) HB.fx.burst(z.x, z.y, { count: 14, colors: ['#6b4422', '#8a5a2a'], speed: [60, 180], life: [0.4, 0.8], gravity: 500, spread: 2 });
    this.emit('spawn', z);
    return z;
  };
  /**
   * Dano em zumbi. opts { type:'straight'|'lobbed'|'explosion'|'ground'|'lightning'|'fire'|'bite'|'mower',
   *   ignoreShield, ignoreArmor, slow (s), slowFactor (0.5), stun (s), freeze (s), source (planta), silent, noFlash, force }
   * Retorna o dano efetivamente absorvido (escudo+armadura+vida). game.lastHitShield indica bloqueio pelo escudo.
   */
  B.damageZombie = function (z, amount, opts) {
    opts = opts || EMPTY;
    this.lastHitShield = false;
    if (!z || z.dying || (z.untargetable && !opts.force)) return 0;
    var def = z.def, type = opts.type || 'straight';
    if (def.onDamage) { var r = def.onDamage(z, amount, opts, this); if (typeof r === 'number') amount = r; }
    if (!(amount > 0)) return 0;
    var dealt = 0, metal = false, a;
    if (z.shield > 0 && type === 'straight' && !opts.ignoreShield) {
      a = Math.min(z.shield, amount); z.shield -= a; dealt = a; metal = true; amount = 0; this.lastHitShield = true;
      if (z.shield <= 0) { z.shield = 0; if (def.onShieldBreak) def.onShieldBreak(z, this); sfx('armorBreak'); }
    }
    if (amount > 0 && z.armor > 0 && !opts.ignoreArmor) {
      a = Math.min(z.armor, amount); z.armor -= a; amount -= a; dealt += a; metal = def.armorMetal !== false;
      if (z.armor <= 0) { z.armor = 0; if (def.onArmorBreak) def.onArmorBreak(z, this); sfx('armorBreak'); }
    }
    if (amount > 0) { z.hp -= amount; dealt += amount; }
    if (!this.lastHitShield) {
      if (opts.slow) { z.slowT = Math.max(z.slowT, opts.slow); z.slowF = opts.slowFactor || 0.5; }
      if (opts.stun) z.stunT = Math.max(z.stunT, opts.stun);
      if (opts.freeze) z.freezeT = Math.max(z.freezeT, opts.freeze);
      if (type === 'fire') { z.slowT = 0; z.freezeT = 0; }
    }
    if (!opts.noFlash) z.flash = 0.12;
    if (!opts.silent) sfx(metal ? 'hitMetal' : 'hit');
    if (z.hp <= 0) this.killZombie(z, { kind: (type === 'explosion' || type === 'fire' || type === 'lightning') ? 'ash' : type === 'mower' ? 'mower' : 'normal', source: opts.source });
    return dealt;
  };
  /** opts.kind: 'normal' | 'ash' (carbonizado) | 'mower' (arremessado) | 'vanish' (some na hora, ex.: devorado) */
  B.killZombie = function (z, opts) {
    if (!z || z.dying) return;
    opts = opts || EMPTY;
    z.dying = true; z.hp = Math.min(z.hp, 0); z.state = 'dying'; z.deathT = 0; z.target = null;
    z.deathKind = opts.kind || 'normal';
    z.deathDur = z.deathKind === 'ash' ? 1.1 : z.deathKind === 'mower' ? 0.9 : 1.5;
    this.stats.zombiesKilled++;
    var self = this;
    if (z.def.onDeath) HB.engine.safe('zombie.onDeath', function () { z.def.onDeath(z, self, z.deathKind); });
    if (z.deathKind === 'vanish') z.remove = true;
    if (z.deathKind === 'normal') sfx('zombieDie');
    this.lastKill = { x: z.x, y: z.y, row: z.row };
    this.emit('zombieDie', z);
  };
  /** cura zumbi (Benzedeiro). Retorna quanto curou. */
  B.healZombie = function (z, amount) {
    if (!z || z.dying) return 0;
    var h = Math.min(amount, z.maxHp - z.hp);
    if (h > 0) z.hp += h;
    return Math.max(0, h);
  };
  /** atordoa planta (ela para de agir; tinta amarela). Ex.: confete do chefe */
  B.stunPlant = function (p, seconds) { if (p && !p.dead) p.stunT = Math.max(p.stunT, seconds); };
  B.slowZombie = function (z, seconds, factor) { if (z && !z.dying) { z.slowT = Math.max(z.slowT, seconds); z.slowF = factor || 0.5; } };
  B.stunZombie = function (z, seconds) { if (z && !z.dying) z.stunT = Math.max(z.stunT, seconds); };
  B.freezeZombie = function (z, seconds) { if (z && !z.dying) z.freezeT = Math.max(z.freezeT, seconds); };
  B.burnZombie = function (z, seconds, dps) { if (z && !z.dying) { z.burnT = Math.max(z.burnT, seconds); z.burnDps = dps; z.slowT = 0; z.freezeT = 0; } };
  /** muda o zumbi de linha (anima o deslocamento). Retorna false se a linha for inválida. */
  B.changeLane = function (z, row) {
    if (!z || z.dying || !this.isRowActive(row) || row === z.row) return false;
    z.laneFrom = z.y; z.laneTo = grid.groundY(row); z.laneT = 0; z.row = row;
    z.state = 'walk'; z.target = null;
    return true;
  };
  B.isTargetable = function (z) { return !z.dying && !z.untargetable && z.rising <= 0.35 && z.x < CFG.HIT_MAX_X; };
  /** zumbis vivos/miráveis na linha com x em [x0,x1]. Retorna array temporário (reutilizado) se out omitido. */
  B.zombiesInRow = function (row, x0, x1, out) {
    out = out || this._q; out.length = 0;
    if (x0 === undefined) x0 = -Infinity; if (x1 === undefined) x1 = Infinity;
    for (var i = 0; i < this.zombies.length; i++) {
      var z = this.zombies[i];
      if (z.row === row && this.isTargetable(z) && z.x >= x0 && z.x <= x1) out.push(z);
    }
    return out;
  };
  B.zombiesInRadius = function (x, y, rad, out) {
    out = out || this._q; out.length = 0;
    var r2 = rad * rad;
    for (var i = 0; i < this.zombies.length; i++) {
      var z = this.zombies[i];
      if (this.isTargetable(z) && U.dist2(x, y, z.x, z.y) <= r2) out.push(z);
    }
    return out;
  };
  /** zumbi mais próximo (menor x) na linha com fromX < x <= toX e visível na tela */
  B.firstZombieInRow = function (row, fromX, toX) {
    var best = null, lim = Math.min(toX === undefined ? Infinity : toX, CFG.VISIBLE_X);
    for (var i = 0; i < this.zombies.length; i++) {
      var z = this.zombies[i];
      if (z.row !== row || !this.isTargetable(z)) continue;
      if (z.x + z.w * 0.5 > fromX && z.x <= lim && (!best || z.x < best.x)) best = z;
    }
    return best;
  };
  /** existe zumbi à frente (à direita) de x na linha, dentro de range px (padrão: tela toda)? */
  B.zombieAhead = function (row, x, range) { return !!this.firstZombieInRow(row, x, range === undefined ? Infinity : x + range); };
  B.nearestZombie = function (x, y, maxDist, exclude) {
    var best = null, bd = (maxDist || Infinity) * (maxDist || Infinity);
    for (var i = 0; i < this.zombies.length; i++) {
      var z = this.zombies[i];
      if (!this.isTargetable(z) || z.x > CFG.VISIBLE_X || (exclude && exclude.indexOf(z) >= 0)) continue;
      var d = U.dist2(x, y, z.x, z.y);
      if (d < bd) { bd = d; best = z; }
    }
    return best;
  };
  B.aliveZombies = function () {
    var n = 0;
    for (var i = 0; i < this.zombies.length; i++) if (!this.zombies[i].dying) n++;
    return n;
  };
  /** vida total em campo (usado pelo diretor para antecipar ondas) */
  B.fieldHp = function () {
    var s = 0;
    for (var i = 0; i < this.zombies.length; i++) { var z = this.zombies[i]; if (!z.dying) s += Math.max(0, z.hp) + z.armor + z.shield; }
    return s;
  };
  /** primeira planta que bloqueia o zumbi (na frente dele, na mesma linha) */
  B.findBlocker = function (z) {
    var front = z.x - z.reach, best = null, row = this.grid[z.row];
    if (!row) return null;
    for (var c = 0; c < CFG.COLS; c++) {
      var p = row[c];
      if (!p || p.dead || p.def.ground || p.def.instant || p.untargetable) continue;
      if (front <= p.x + 32 && z.x >= p.x - 18 && (!best || p.x > best.x)) best = p;
    }
    return best;
  };
  /** comportamento padrão de andar/comer (zumbis podem chamar dentro do seu update) */
  B.zombieDefault = function (z, dt) {
    var mul = z.mul, p;
    if (z.state === 'eat') {
      p = z.target;
      if (!p || p.dead || this.findBlocker(z) !== p) { z.state = 'walk'; z.target = null; }
      else {
        z.eatPhase += dt * mul * 7;
        this.damagePlant(p, z.bite * mul * dt, { zombie: z, type: 'bite' });
        z.chompT -= dt * mul;
        if (z.chompT <= 0) {
          z.chompT = 0.5; sfx('chomp'); if (!p.dead) p.flash = 0.1;
          if (!p.dead && p.def.onBitten) p.def.onBitten(p, z, this);
        }
        return;
      }
    }
    if (z.state === 'walk') {
      p = z.noBlock ? null : this.findBlocker(z);
      if (p) {
        if (z.def.onReachPlant && z.def.onReachPlant(z, p, this) === true) return;
        z.state = 'eat'; z.target = p; z.chompT = 0.15;
        return;
      }
      var dx = z.speed * z.speedMul * mul * dt;
      z.x -= dx; z.walkPhase += dx / 20;
    }
  };

  /* ---------------- áreas / explosões ---------------- */
  /** explosão circular: dano 'explosion' em zumbis no raio; destrói lápides no raio. opts {noFx, noGraves, type, source} */
  B.explode = function (x, y, rad, damage, opts) {
    opts = opts || EMPTY;
    var hit = this.zombiesInRadius(x, y, rad, this._q2).slice(), n = 0;
    for (var i = 0; i < hit.length; i++) { if (this.damageZombie(hit[i], damage, { type: opts.type || 'explosion', source: opts.source, silent: true }) > 0) n++; }
    if (!opts.noGraves) for (i = 0; i < this.graves.length; i++) { var g = this.graves[i]; if (!g.dead && U.dist(x, y, g.x, g.y) <= rad + 30) this.destroyGrave(g); }
    if (!opts.noFx) { HB.fx.explosion(x, y - 30, rad); sfx('explode'); }
    return n;
  };
  /** explosão em bloco de tiles: linhas row±r, colunas col±r (Romã: r=1 → 3×3) */
  B.explodeTiles = function (row, col, r, damage, opts) {
    opts = opts || EMPTY;
    r = r === undefined ? 1 : r;
    var x0 = grid.tileLeft(col - r) - 24, x1 = grid.tileLeft(col + r + 1) + 24, n = 0, i;
    var hit = [];
    for (i = 0; i < this.zombies.length; i++) {
      var z = this.zombies[i];
      if (this.isTargetable(z) && Math.abs(z.row - row) <= r && z.x >= x0 && z.x <= x1) hit.push(z);
    }
    for (i = 0; i < hit.length; i++) if (this.damageZombie(hit[i], damage, { type: opts.type || 'explosion', source: opts.source, silent: true }) > 0) n++;
    if (!opts.noGraves) for (i = 0; i < this.graves.length; i++) { var g = this.graves[i]; if (!g.dead && Math.abs(g.row - row) <= r && Math.abs(g.col - col) <= r) this.destroyGrave(g); }
    if (!opts.noFx) { HB.fx.explosion(grid.colX(col), grid.rowY(row), TW * (r + 0.5)); sfx('explode'); }
    return n;
  };
  /** dano em todos os zumbis de uma linha (Pimenta). opts {type:'fire', graves:true} */
  B.damageRow = function (row, damage, opts) {
    opts = opts || EMPTY;
    var hit = this.zombiesInRow(row, -Infinity, CFG.HIT_MAX_X, this._q2).slice(), n = 0;
    for (var i = 0; i < hit.length; i++) if (this.damageZombie(hit[i], damage, { type: opts.type || 'fire', source: opts.source, silent: true }) > 0) n++;
    if (opts.graves !== false) for (i = 0; i < this.graves.length; i++) if (!this.graves[i].dead && this.graves[i].row === row) this.destroyGrave(this.graves[i]);
    return n;
  };

  /* ---------------- lápides ---------------- */
  B.addGrave = function (row, col, hp) {
    if (this.graveAt(row, col) || !this.isRowActive(row)) return null;
    var g = { row: row, col: col, x: grid.colX(col), y: grid.groundY(row), hp: hp || 600, dead: false, t: this.rng.range(0, 5), variant: this.rng.int(0, 2) };
    var p = this.grid[row][col];
    if (p) this.removePlant(p, 'destroyed');
    this.graves.push(g);
    return g;
  };
  B.graveAt = function (row, col) {
    for (var i = 0; i < this.graves.length; i++) { var g = this.graves[i]; if (!g.dead && g.row === row && g.col === col) return g; }
    return null;
  };
  B.destroyGrave = function (g) {
    if (!g || g.dead) return;
    g.dead = true;
    HB.fx.burst(g.x, g.y - 30, { count: 16, colors: ['#9aa0a8', '#6f757d', '#c9ced4'], shape: 'square', speed: [100, 260], life: [0.5, 0.9], size: [5, 10], gravity: 700, outline: true });
    this.emit('graveDestroyed', g);
  };

  /* ---------------- projéteis ---------------- */
  /**
   * game.shoot(opts) cria um projétil. opts:
   *  kind: 'straight' (padrão) | 'lobbed'
   *  x, y: origem; row: linha (obrigatório p/ straight; lobbed usa target.row)
   *  damage (20), type ('straight' p/ straight, 'lobbed' p/ lobbed), speed (px/s, 480), dir (1 = direita, -1 = esquerda)
   *  pierce: false | true (todos) | n (quantos zumbis atravessa)
   *  ignoreShield, ignoreArmor, slow (s), slowFactor, stun (s), freeze (s)
   *  splash: { radius, damage }  (lobbed: no impacto; straight: em volta do alvo)
   *  target (zumbi, lobbed), flight (s, lobbed ~0.9), arc (altura px, lobbed 140), homing (lobbed, padrão true)
   *  sprite: 'corn'|'ice'|'ball'|'spear'|'chunk'|'seed' ou função(ctx, pr); color, r (raio, 9), spin (rad/s)
   *  draw(ctx, pr): desenho custom (ctx já em pr.x,pr.y rotacionado)
   *  onHit(pr, z, game): retorne true para cancelar o dano padrão
   *  onLand(pr, game): lobbed, chamado ao tocar o chão (antes do dano)
   *  hitSound: nome do som (padrão: o de damageZombie), source (planta), range (x máximo), life (s)
   */
  B.shoot = function (o) {
    var pr = this._projPool.pop() || {};
    pr.kind = o.kind || 'straight';
    pr.x = o.x; pr.y = o.y; pr.row = o.row !== undefined ? o.row : (o.target ? o.target.row : 2);
    pr.damage = o.damage === undefined ? 20 : o.damage;
    pr.type = o.type || (pr.kind === 'lobbed' ? 'lobbed' : 'straight');
    pr.dir = o.dir || 1;
    pr.vx = (o.speed || 480) * pr.dir;
    pr.pierce = o.pierce === true ? 999 : (o.pierce || 0);
    pr.hits = pr.hits || []; pr.hits.length = 0;
    pr.ignoreShield = !!o.ignoreShield; pr.ignoreArmor = !!o.ignoreArmor;
    pr.slow = o.slow || 0; pr.slowFactor = o.slowFactor || 0.5; pr.stun = o.stun || 0; pr.freeze = o.freeze || 0;
    pr.splash = o.splash || null;
    pr.sprite = o.sprite || 'corn'; pr.color = o.color; pr.r = o.r || 9;
    pr.draw = o.draw || null; pr.onHit = o.onHit || null; pr.onLand = o.onLand || null;
    pr.spin = o.spin || 0; pr.rot = 0; pr.t = 0; pr.life = o.life || 6; pr.source = o.source || null;
    pr.range = o.range || CFG.W + 40; pr.dead = false; pr.data = o.data || {};
    pr.gy = grid.groundY(pr.row);
    if (pr.kind === 'lobbed') {
      pr.target = o.target || null;
      pr.x0 = o.x; pr.y0 = o.y;
      var tz = pr.target;
      pr.flight = o.flight || 0.9;
      pr.tx = tz ? tz.x - (tz.state === 'walk' ? tz.speed * tz.speedMul * tz.mul * pr.flight : 0) : (o.tx || o.x + 300);
      pr.ty = (tz ? tz.y : grid.groundY(pr.row)) - 24;
      pr.arc = o.arc || 140;
      pr.homing = o.homing !== false;
      if (!pr.spin) pr.spin = 6;
    }
    this.projs.push(pr);
    return pr;
  };
  B.releaseProj = function (i) {
    var pr = this.projs[i];
    pr.dead = true; pr.target = null; pr.source = null;
    U.swapRemove(this.projs, i);
    if (this._projPool.length < 200) this._projPool.push(pr);
  };
  B.projHit = function (pr, z) {
    if (pr.onHit && pr.onHit(pr, z, this) === true) return;
    this.damageZombie(z, pr.damage, { type: pr.type, ignoreShield: pr.ignoreShield, ignoreArmor: pr.ignoreArmor,
      slow: pr.slow, slowFactor: pr.slowFactor, stun: pr.stun, freeze: pr.freeze, source: pr.source });
    if (pr.splash) {
      var near = this.zombiesInRadius(z.x, z.y, pr.splash.radius, this._q2);
      for (var i = near.length - 1; i >= 0; i--) if (near[i] !== z) this.damageZombie(near[i], pr.splash.damage, { type: pr.type === 'straight' ? 'ground' : pr.type, silent: true, source: pr.source });
    }
  };
  B.updateProjs = function (dt) {
    for (var i = this.projs.length - 1; i >= 0; i--) {
      var pr = this.projs[i];
      pr.t += dt; pr.rot += pr.spin * dt;
      if (pr.kind === 'lobbed') {
        var tz = pr.target;
        if (tz && (tz.dying || tz.untargetable)) tz = pr.target = null;
        var u = pr.t / pr.flight;
        if (tz && pr.homing && u < 0.85) pr.tx = U.lerp(pr.tx, tz.x - tz.speed * tz.speedMul * tz.mul * (pr.flight - pr.t) * (tz.state === 'walk' ? 1 : 0), Math.min(1, dt * 8));
        if (u >= 1) { this.landLobbed(pr); this.releaseProj(i); continue; }
        pr.x = U.lerp(pr.x0, pr.tx, u);
        pr.y = U.lerp(pr.y0, pr.ty, u) - pr.arc * 4 * u * (1 - u);
        continue;
      }
      pr.x += pr.vx * dt;
      if (pr.t > pr.life || pr.x > pr.range || pr.x > CFG.W + 40 || pr.x < -40) { this.releaseProj(i); continue; }
      // colisão: zumbi mais próximo da origem que sobrepõe o projétil
      var best = null;
      for (var j = 0; j < this.zombies.length; j++) {
        var z = this.zombies[j];
        if (z.row !== pr.row || !this.isTargetable(z)) continue;
        if (Math.abs(z.x - pr.x) < z.w * 0.5 + pr.r && (pr.hits.length === 0 || pr.hits.indexOf(z.uid) < 0)) {
          if (!best || (pr.dir > 0 ? z.x < best.x : z.x > best.x)) best = z;
        }
      }
      if (best) {
        this.projHit(pr, best);
        HB.fx.splat(pr.x, pr.y, pr.color || (pr.sprite === 'ice' ? '#aee8ff' : '#ffe14a'));
        if (pr.pierce > 0 && !this.lastHitShield) { pr.hits.push(best.uid); pr.pierce--; if (pr.pierce <= 0) this.releaseProj(i); }
        else this.releaseProj(i);
      }
    }
  };
  B.landLobbed = function (pr) {
    if (pr.onLand) pr.onLand(pr, this);
    var i, z;
    // guarda-chuva bloqueia projéteis em arco perto dele
    for (i = 0; i < this.zombies.length; i++) {
      z = this.zombies[i];
      if (z.umbrella && !z.dying && Math.abs(z.row - pr.row) <= 1 && Math.abs(z.x - pr.tx) < TW * 1.1) {
        HB.fx.burst(pr.tx, pr.ty - 60, { count: 8, color: pr.color || '#ffe873', speed: [80, 200], life: [0.3, 0.5], gravity: 500 });
        sfx('hitMetal', { pitch: 0.7 });
        if (z.def.onUmbrellaBlock) z.def.onUmbrellaBlock(z, pr, this);
        return;
      }
    }
    var main = pr.target;
    if (!main || main.dying || main.row !== pr.row || Math.abs(main.x - pr.tx) > 70) {
      main = null; var bd = 60;
      for (i = 0; i < this.zombies.length; i++) {
        z = this.zombies[i];
        if (z.row === pr.row && this.isTargetable(z) && Math.abs(z.x - pr.tx) < bd) { bd = Math.abs(z.x - pr.tx); main = z; }
      }
    }
    if (main) this.projHit(pr, main);
    else if (pr.splash) {
      var near = this.zombiesInRadius(pr.tx, pr.ty + 24, pr.splash.radius, this._q2).slice();
      for (i = 0; i < near.length; i++) this.damageZombie(near[i], pr.splash.damage, { type: 'lobbed', silent: true, source: pr.source });
    }
    HB.fx.splat(pr.tx, pr.ty, pr.color || '#ffd84a', { count: 10 });
    if (!main) sfx('splat');
  };

  /* ---------------- orvalho ---------------- */
  /** opts { value=25, sky (cai do céu), vx, vy (pulo inicial p/ produzido por planta) } */
  B.spawnDew = function (x, y, opts) {
    opts = opts || EMPTY;
    var d = { x: x, y: y, value: opts.value || CFG.DEW_VALUE, t: 0, restT: 0, alpha: 1, scale: opts.value && opts.value < 25 ? 0.75 : opts.value > 25 ? 1.25 : 1 };
    if (opts.sky) {
      d.state = 'fall'; d.y = -30;
      var rr = this.rng.pick(this.rows);
      d.ty = grid.groundY(rr) - this.rng.range(10, 40);
      d.x = this.rng.range(CFG.LAWN_X + 40, grid.LAWN_RIGHT - 60);
    } else {
      d.state = 'pop';
      d.vx = opts.vx !== undefined ? opts.vx : this.rng.range(-70, 70);
      d.vy = opts.vy !== undefined ? opts.vy : -this.rng.range(220, 300);
      d.ty = y + this.rng.range(20, 45);
      sfx('produce');
    }
    this.dews.push(d);
    return d;
  };
  B.addDew = function (n) { this.dew = Math.max(0, Math.min(9990, this.dew + n)); this.counterPulse = 0.3; };
  B.collectDew = function (d) {
    if (d.state === 'collect') return;
    d.state = 'collect'; d.t = 0; d.fromX = d.x; d.fromY = d.y;
    this.addDew(d.value);
    this.stats.dewCollected += d.value;
    sfx('dew');
    HB.fx.burst(d.x, d.y, { count: 8, color: '#c9fff8', shape: 'star', speed: [40, 120], life: [0.3, 0.5], size: [4, 7], gravity: 0 });
    this.emit('collect', d);
  };
  B.updateDews = function (dt) {
    for (var i = this.dews.length - 1; i >= 0; i--) {
      var d = this.dews[i];
      d.t += dt;
      if (d.state === 'fall') {
        d.y += 62 * dt; d.x += Math.sin(d.t * 2.2) * 14 * dt;
        if (d.y >= d.ty) { d.y = d.ty; d.state = 'rest'; d.restT = 0; }
      } else if (d.state === 'pop') {
        d.vy += 900 * dt; d.x += d.vx * dt; d.y += d.vy * dt;
        if (d.vy > 0 && d.y >= d.ty) { d.y = d.ty; d.state = 'rest'; d.restT = 0; }
      } else if (d.state === 'rest') {
        d.restT += dt;
        if (this.autoCollect && d.restT > 0.5 && this.result !== 'lost') this.collectDew(d);
        else if (d.restT > CFG.DEW_LIFETIME) { d.alpha -= dt * 1.5; if (d.alpha <= 0) { U.swapRemove(this.dews, i); continue; } }
      } else if (d.state === 'collect') {
        var k = Math.min(1, d.t / 0.55), e = U.ease.inOutQuad(k);
        d.x = U.lerp(d.fromX, CFG.DEW_COUNTER_X, e);
        d.y = U.lerp(d.fromY, CFG.DEW_COUNTER_Y, e) - Math.sin(k * Math.PI) * 60;
        if (k >= 1) { this.counterPulse = 0.25; U.swapRemove(this.dews, i); continue; }
      }
    }
  };
  B.dewAt = function (x, y) {
    var rad = CFG.DEW_RADIUS * (HB.input && HB.input.isTouch() ? 1.2 : 1);   // dedo cobre mais que o mouse
    var best = null, bd = rad * rad;
    for (var i = 0; i < this.dews.length; i++) {
      var d = this.dews[i];
      if (d.state === 'collect') continue;
      var dd = U.dist2(x, y, d.x, d.y);
      if (dd < bd) { bd = dd; best = d; }
    }
    return best;
  };

  /* ---------------- dicas / banners ---------------- */
  /** banner central. opts { color, time=3, size=72 } */
  B.banner = function (text, o) {
    o = o || EMPTY;
    this.banners.push({ text: text, color: o.color || '#fff8e6', time: o.time || 3, max: o.time || 3, size: o.size || 72 });
  };
  /** dica de tutorial no topo. opts { time (s; 0 = até clearHint) } */
  B.hint = function (text, o) { o = o || EMPTY; this.hintObj = { text: text, time: o.time || 0, t: 0 }; };
  B.clearHint = function () { this.hintObj = null; };
  /** seta pulsante apontando para (x,y). opts { dir:'down'|'up'|'left'|'right', time } */
  B.arrow = function (x, y, o) { o = o || EMPTY; this.arrows.push({ x: x, y: y, dir: o.dir || 'down', time: o.time || 0, t: 0 }); };
  B.clearArrows = function () { this.arrows.length = 0; };

  /* ---------------- carrinhos ---------------- */
  B.triggerMower = function (m) {
    if (m.state !== 'idle') return;
    m.state = 'run'; m.t = 0;
    this.stats.mowersUsed++;
    sfx('mower');
    this.emit('mower', m);
  };
  B.mowersLeft = function () {
    var n = 0;
    for (var i = 0; i < this.rows.length; i++) if (this.mowers[this.rows[i]].state === 'idle') n++;
    return n;
  };

  /* ---------------- pausa / fim ---------------- */
  B.setPaused = function (v) {
    if (this.result !== 'playing' && v) return;
    this.paused = v;
    sfx('click');
    this.cancelSelection();
  };
  B.lose = function (z) {
    if (this.result !== 'playing') return;
    this.result = 'lost'; this.phase = 'lost'; this.endT = 0; this.invader = z;
    this.stats.time = this.time;
    this.cancelSelection();
    sfx('lose');
    HB.fx.shake(10, 0.6);
    if (HB.audio) HB.audio.music(null);
    if (this.level.survival) {
      this.prevSurvivalBest = HB.save.progress().survivalBest || 0;   // recorde anterior (para "NOVO RECORDE!")
      HB.save.setSurvivalBest(Math.max(0, this.director.index - 1));
    }
    this.emit('lose', z);
  };
  B.computeStars = function () {
    var s = this.stats;
    if (this.level.starRule) return U.clamp(this.level.starRule(s, this) | 0, 1, 3);
    return 1 + (s.mowersUsed === 0 ? 1 : 0) + (s.plantsLost === 0 ? 1 : 0);
  };
  B.win = function () {
    if (this.result !== 'playing') return;
    this.result = 'won'; this.phase = 'won'; this.endT = 0;
    this.cancelSelection();
    this.stats.time = this.time;
    this.stars = this.computeStars();
    this.prevStars = HB.save.completeLevel(this.level.id, this.stars);
    var rid = this.level.reward, newPlant = false;
    if (rid && HB.PLANTS[rid]) newPlant = HB.save.unlockPlant(rid);
    var lk = this.lastKill || { x: 700, y: 400 };
    this.reward = { x: U.clamp(lk.x, CFG.LAWN_X + 60, grid.LAWN_RIGHT - 60), y: U.clamp(lk.y - 50, CFG.LAWN_Y + 60, grid.LAWN_BOTTOM - 40),
      vy: -260, state: 'drop', t: 0, plantId: rid && HB.PLANTS[rid] ? rid : null, newPlant: newPlant };
    this.reward.gy = this.reward.y + 30;
    sfx('pop');
    this.emit('win');
  };
  B.collectReward = function () {
    var r = this.reward;
    if (!r || r.state === 'collect') return;
    r.state = 'collect'; r.t = 0; r.fromX = r.x; r.fromY = r.y;
    sfx('reward'); sfx('win');
    if (HB.audio) HB.audio.music(null);
  };
  B.resultParams = function () {
    return { levelId: this.level.id, won: this.result === 'won', stars: this.stars || 0, prevStars: this.prevStars || 0,
      reward: this.reward ? this.reward.plantId : null, newPlant: this.reward ? this.reward.newPlant : false,
      stats: this.stats, survival: this.level.survival ? { waves: Math.max(0, this.director.index - (this.result === 'won' ? 0 : 1)),
        prevBest: this.prevSurvivalBest !== undefined ? this.prevSurvivalBest : (HB.save.progress().survivalBest || 0) } : null,
      plants: this.cards.map(function (c) { return c.id; }) };
  };
  B.leave = function (scene, params) {
    if (this.leaving) return;
    this.leaving = true;
    HB.engine.go(scene, params);
  };
  B.restart = function () {
    var p = {}; for (var k in this.params) p[k] = this.params[k];
    p.seed = undefined; p.skipIntro = false;
    this.leave('battle', p);
  };
  B.exitToMap = function () { this.leave(HB.scenes.map ? 'map' : 'title', { world: this.level.world }); };

  /* =====================================================================
   * Simulação (passo fixo). Usada também por HB.debug.step sem renderizar.
   * ===================================================================== */
  B.simStep = function (dt) {
    var i, self = this;
    this.time += dt;
    HB.fx.update(dt);
    if (this.counterPulse > 0) this.counterPulse = Math.max(0, this.counterPulse - dt);
    if (this.dewErrT > 0) this.dewErrT = Math.max(0, this.dewErrT - dt);
    for (i = this.banners.length - 1; i >= 0; i--) { this.banners[i].time -= dt; if (this.banners[i].time <= 0) this.banners.splice(i, 1); }
    if (this.hintObj) { this.hintObj.t += dt; if (this.hintObj.time && this.hintObj.t > this.hintObj.time) this.hintObj = null; }
    for (i = this.arrows.length - 1; i >= 0; i--) { var a = this.arrows[i]; a.t += dt; if (a.time && a.t > a.time) this.arrows.splice(i, 1); }

    if (this.result === 'lost') {
      this.endT += dt;
      var z = this.invader;
      if (z) { z.t += dt; z.x -= z.speed * dt * 0.8; z.walkPhase += z.speed * dt * 0.8 / 20; z.state = 'walk'; }
      return;
    }
    if (this.phase === 'intro') {
      this.introT += dt;
      if (this.introT < 0.9 && this.introT + dt >= 0.9) sfx('ready');
      if (this.introT >= INTRO_T) { this.phase = 'play'; sfx('go'); if (HB.audio) HB.audio.music((this.world && this.world.music) || this.theme); }
    }
    if (this.level.onUpdate) HB.engine.safe('level.onUpdate', function () { self.level.onUpdate(self, dt); });
    var playing = this.phase === 'play' && this.result === 'playing';
    if (playing) {
      this.director.update(dt);
      if (this.skyDew > 0) {
        this.skyDewT -= dt;
        if (this.skyDewT <= 0) { this.spawnDew(0, 0, { sky: true }); this.skyDewT = this.rng.range(CFG.SKY_DEW_MIN, CFG.SKY_DEW_MAX) / this.skyDew; }
      }
      if (this.theme === 'rain') { this.lightT -= dt; if (this.lightT <= 0) { this.lightT = this.rng.range(9, 20); HB.fx.flash('#eef4ff', 0.55, 0.35); sfx('thunder'); } }
    }
    // recarga dos cartões
    for (i = 0; i < this.cards.length; i++) { var c = this.cards[i]; if (c.cd > 0 && this.phase !== 'intro') c.cd = Math.max(0, c.cd - dt); if (c.errT > 0) c.errT -= dt; }
    if (this.conveyor && playing) this.updateConveyor(dt);

    // plantas
    for (i = 0; i < this.plants.length; i++) {
      var p = this.plants[i];
      if (p.dead) continue;
      p.t += dt; p.born += dt;
      if (p.flash > 0) p.flash -= dt;
      if (p.kick > 0) p.kick = Math.max(0, p.kick - dt * 4);
      if (p.stunT > 0) { p.stunT -= dt; continue; }
      if (p.def.update && this.phase !== 'intro') p.def.update(p, dt, this);
    }
    for (i = this.plants.length - 1; i >= 0; i--) if (this.plants[i].dead) U.swapRemove(this.plants, i);
    if (this.plants.length > 1) this.plants.sort(sortPlants);

    // zumbis
    for (i = 0; i < this.zombies.length; i++) this.updateZombie(this.zombies[i], dt);
    for (i = this.zombies.length - 1; i >= 0; i--) { var zz = this.zombies[i]; if (zz.remove) { if (zz === this.boss) this.boss = null; this.zombies.splice(i, 1); } }

    this.updateProjs(dt);
    this.updateMowers(dt);
    this.updateDews(dt);
    for (i = this.graves.length - 1; i >= 0; i--) { var g = this.graves[i]; g.t += dt; if (g.dead) this.graves.splice(i, 1); }

    // vitória
    if (this.result === 'playing' && this.phase === 'play' && this.director.done() && this.aliveZombies() === 0) this.win();
    if (this.reward) this.updateReward(dt);
  };
  function sortPlants(a, b) { return a.row - b.row || a.col - b.col; }

  B.updateZombie = function (z, dt) {
    if (z.remove) return;
    z.t += dt;
    if (z.flash > 0) z.flash -= dt;
    if (z.dying) {
      var prev = z.deathT;
      z.deathT += dt;
      if (z.deathKind === 'ash' && prev < 0.75 && z.deathT >= 0.75) HB.fx.burst(z.x, z.y - 60, { count: 18, colors: ['#2a2a2a', '#4a4a4a', '#151515'], speed: [30, 120], life: [0.5, 1], size: [4, 8], gravity: 200 });
      if (z.def.updateDying) z.def.updateDying(z, dt, this);
      if (z.deathT >= z.deathDur) z.remove = true;
      return;
    }
    if (z.rising > 0) { z.rising -= dt; if (z.rising < 0) z.rising = 0; return; }
    if (z.slowT > 0) z.slowT -= dt;
    if (z.stunT > 0) z.stunT -= dt;
    if (z.freezeT > 0) z.freezeT -= dt;
    if (z.burnT > 0) { z.burnT -= dt; this.damageZombie(z, z.burnDps * dt, { type: 'fire', silent: true, noFlash: true }); if (z.dying) return; }
    if (z.laneT < 1) { z.laneT = Math.min(1, z.laneT + dt / 0.7); z.y = U.lerp(z.laneFrom, z.laneTo, U.ease.inOutSine(z.laneT)); }
    z.mul = z.slowT > 0 ? z.slowF : 1;
    if (z.stunT > 0 || z.freezeT > 0) return;
    var custom = z.def.update && z.def.update(z, dt, this) === true;
    if (!custom && !z.dying) this.zombieDefault(z, dt);
    if (z.dying) return;
    // groan ocasional
    if (this.rng() < dt * 0.04) sfx('groan', { pitch: this.rng.range(0.8, 1.2) });
    // carrinho / derrota
    var m = this.mowers[z.row];
    if (m && m.state === 'idle' && z.x - z.w * 0.5 < CFG.MOWER_TRIGGER_X && !z.untargetable) this.triggerMower(m);
    if (z.x < CFG.LOSE_X && (!m || m.state !== 'idle')) this.lose(z);
  };

  B.updateMowers = function (dt) {
    for (var i = 0; i < this.rows.length; i++) {
      var m = this.mowers[this.rows[i]];
      m.t += dt;
      if (m.state !== 'run') continue;
      m.x += CFG.MOWER_SPEED * dt;
      for (var j = 0; j < this.zombies.length; j++) {
        var z = this.zombies[j];
        if (z.row !== m.row || z.dying || z.rising > 0.3) continue;
        if (Math.abs(z.x - (m.x + 20)) < z.w * 0.5 + 30) {
          if (z.def.mowerImmune) { if (!z.data._mowerHit) { z.data._mowerHit = true; this.damageZombie(z, z.def.mowerDamage || 1500, { type: 'mower', force: true }); } }
          else this.killZombie(z, { kind: 'mower' });
          HB.fx.burst(z.x, z.y - 50, { count: 10, colors: ['#9bb87a', '#6f8f55', '#fff'], speed: [100, 250], life: [0.3, 0.6], gravity: 500 });
        }
      }
      if (m.x > CFG.W + 80) m.state = 'gone';
    }
  };

  B.updateConveyor = function (dt) {
    var cv = this.conveyor, cfg = cv.cfg;
    cv.belt += dt * 40;
    cv.t -= dt;
    if (cv.t <= 0 && cv.cards.length < cv.max) {
      // cfg.sequence: ordem fixa dos primeiros cartões (ids inexistentes são pulados); depois, sorteio por peso.
      var id = null, seq = cfg.sequence;
      while (seq && cv.seqI < seq.length && !id) { var cand = seq[cv.seqI++]; if (HB.PLANTS[cand]) id = cand; }
      var rolled = this.rng.weighted(cfg.plants || { milho: 1 });   // sempre consome o rng (reprodutibilidade igual com/sem sequência)
      if (!id) id = rolled;
      if (HB.PLANTS[id]) cv.cards.push({ def: HB.PLANTS[id], id: id, x: this.barEnd - HUD.cardW - HUD.cardGap, y: HUD.cardY, w: HUD.cardW, h: HUD.cardH, belt: true, born: 0 });
      cv.drawn++;
      // cfg.fastCount/fastInterval: os primeiros N cartões chegam mais rápido (montar a defesa)
      cv.t = (cfg.fastCount && cv.drawn <= cfg.fastCount && cfg.fastInterval) || cfg.interval || 4;
    }
    var minX = HUD.cardX;
    for (var i = 0; i < cv.cards.length; i++) {
      var c = cv.cards[i];
      c.born += dt;
      c.x = Math.max(minX, c.x - 260 * dt);
      minX = c.x + HUD.cardW + HUD.cardGap;
    }
  };

  B.updateReward = function (dt) {
    var r = this.reward;
    r.t += dt;
    if (r.state === 'drop') {
      r.vy += 800 * dt; r.y += r.vy * dt;
      if (r.y >= r.gy && r.vy > 0) { r.y = r.gy; r.vy = -r.vy * 0.35; if (Math.abs(r.vy) < 60) { r.vy = 0; r.state = 'wait'; } }
    } else if (r.state === 'collect') {
      var k = Math.min(1, r.t / 1.1), e = U.ease.inOutQuad(k);
      r.x = U.lerp(r.fromX, CFG.W / 2, e); r.y = U.lerp(r.fromY, CFG.H / 2 - 20, e);
    }
  };

  /* =====================================================================
   * Loop da cena (engine chama update a cada passo de 1/60)
   * ===================================================================== */
  B.update = function (dt) {
    this.uiT += dt;
    if (this.leaving) return;
    if (!this.paused) for (var i = 0; i < this.speed; i++) this.simStep(dt);
    if (this.result === 'lost' && this.endT > 3.8) this.leave('result', this.resultParams());
    if (this.reward && this.reward.state === 'collect' && this.reward.t > 2.4) this.leave('result', this.resultParams());
  };

  /* ---------------- seleção / plantio ---------------- */
  B.cancelSelection = function () { this.selected = null; this.drag = null; };
  B.cardUsable = function (c) { return c.cd <= 0 && this.dew >= c.def.cost; };
  B.selectCard = function (c) {
    if (c.belt) { this.selected = { type: 'card', card: c }; sfx('select'); return true; }
    if (c.cd > 0) { c.errT = 0.3; sfx('error'); return false; }
    if (this.dew < c.def.cost) { c.errT = 0.4; this.dewErrT = 0.5; sfx('error'); return false; }
    this.selected = { type: 'card', card: c }; sfx('select');
    return true;
  };
  B.tileFromPoint = function (x, y) {
    var col = grid.colAt(x), row = grid.rowAt(y);
    if (col < 0 || col >= CFG.COLS || row < 0 || row >= CFG.ROWS) return null;
    return { row: row, col: col };
  };
  /** tenta plantar o cartão selecionado no tile. Retorna true se plantou. */
  B.tryPlaceSelected = function (row, col) {
    var s = this.selected;
    if (!s) return false;
    if (s.type === 'shovel') {
      var p = this.plantAt(row, col);
      if (p && !p.dead) { this.removePlant(p, 'shovel'); this.stats.shovelUsed++; sfx('shovel'); HB.fx.burst(p.x, p.y - 10, { count: 10, colors: ['#8a5a2a', '#6b4422'], speed: [60, 160], gravity: 600 }); this.cancelSelection(); return true; }
      return false;
    }
    var c = s.card, def = c.def;
    if (!this.canPlace(def.id, row, col)) { sfx('error'); return false; }
    if (!c.belt && (c.cd > 0 || this.dew < def.cost)) { sfx('error'); return false; }
    var pl = this.placePlant(def.id, row, col);
    if (!pl) return false;
    if (c.belt) { var idx = this.conveyor.cards.indexOf(c); if (idx >= 0) this.conveyor.cards.splice(idx, 1); }
    else { this.dew -= def.cost; c.cd = c.cdMax; }
    this.cancelSelection();
    return true;
  };
  B.hitCard = function (x, y) {
    var list = this.conveyor ? this.conveyor.cards : this.cards;
    // no toque a área desce até quase o gramado (y 132) e sobe até a borda da tela
    var touch = HB.input && HB.input.isTouch(), top = touch ? 12 : 4, bot = touch ? 20 : 8;
    for (var i = 0; i < list.length; i++) { var c = list[i]; if (x >= c.x - 2.5 && x <= c.x + c.w + 2.5 && y >= c.y - top && y <= c.y + c.h + bot) return c; }
    return null;
  };
  B.hitShovel = function (x, y) {
    var r = this.shovelRect, touch = HB.input && HB.input.isTouch();
    return x >= r.x - (touch ? 6 : 4) && x <= r.x + r.w + (touch ? 12 : 4) && y >= r.y - (touch ? 16 : 6) && y <= r.y + r.h + (touch ? 22 : 8);
  };

  B.pointerdown = function (p) {
    this.hoverX = p.x; this.hoverY = p.y;
    if (this.leaving) return;
    if (this.paused) { ui.handle(this.pauseButtons, 'pointerdown', p); return; }
    if (this.result === 'lost') return;
    if (ui.handle(this.hudButtons, 'pointerdown', p)) return;
    if (this.reward) {
      if (this.reward.state !== 'collect' && U.dist(p.x, p.y, this.reward.x, this.reward.y) < 90) this.collectReward();
      var d0 = this.dewAt(p.x, p.y); if (d0) this.collectDew(d0);
      return;
    }
    var c = this.hitCard(p.x, p.y);
    // na barra de sementes o cartão/pá têm prioridade sobre uma gota que esteja passando por cima
    var inBar = p.y <= HUD.barY + HUD.barH && (c || this.hitShovel(p.x, p.y));
    var d = inBar ? null : this.dewAt(p.x, p.y);
    if (d) { this.collectDew(d); this.drag = { kind: 'swipe' }; return; }
    if (c) {
      if (this.selected && this.selected.card === c) { this.cancelSelection(); return; }
      if (this.selectCard(c)) this.drag = { kind: 'select', startX: p.x, startY: p.y, dragging: false };
      return;
    }
    if (this.hitShovel(p.x, p.y)) {
      if (this.selected && this.selected.type === 'shovel') { this.cancelSelection(); return; }
      this.selected = { type: 'shovel' }; sfx('select');
      this.drag = { kind: 'select', startX: p.x, startY: p.y, dragging: false };
      return;
    }
    if (this.selected) {
      var t = this.tileFromPoint(p.x, p.y);
      if (t) { if (!this.tryPlaceSelected(t.row, t.col) && this.selected && this.selected.type === 'shovel') this.cancelSelection(); }
      else this.cancelSelection();
      return;
    }
    this.drag = { kind: 'swipe' };
  };
  B.pointermove = function (p) {
    this.hoverX = p.x; this.hoverY = p.y;
    if (this.paused) { ui.handle(this.pauseButtons, 'pointermove', p); return; }
    ui.handle(this.hudButtons, 'pointermove', p);
    if (!p.down || !this.drag) return;
    if (this.drag.kind === 'select' && p.moved) this.drag.dragging = true;
    if (this.drag.kind === 'swipe' && this.result !== 'lost') { var d = this.dewAt(p.x, p.y); if (d) this.collectDew(d); }
  };
  B.pointerup = function (p) {
    this.hoverX = p.x; this.hoverY = p.y;
    if (this.paused) { ui.handle(this.pauseButtons, 'pointerup', p); return; }
    if (ui.handle(this.hudButtons, 'pointerup', p)) { this.drag = null; return; }
    var dr = this.drag; this.drag = null;
    if (!dr || dr.kind !== 'select' || !dr.dragging || !this.selected || p.cancelled) return;
    var t = this.tileFromPoint(p.x, p.y);
    if (t) { if (!this.tryPlaceSelected(t.row, t.col)) this.cancelSelection(); }
    else if (!this.hitCard(p.x, p.y) && !this.hitShovel(p.x, p.y)) this.cancelSelection();
    if (p.pointerType !== 'mouse') { this.hoverX = -1; this.hoverY = -1; }
  };
  B.key = function (k) {
    if (k === 'Escape' || k === 'p' || k === 'P' || k === ' ') { if (this.result === 'playing') this.setPaused(!this.paused); return; }
    if (this.paused || this.result !== 'playing') return;
    if (k === 'f' || k === 'F') { this.btnSpeed.onClick(); return; }
    if (k === 's' || k === 'S') { this.selected = this.selected && this.selected.type === 'shovel' ? null : { type: 'shovel' }; return; }
    var n = parseInt(k, 10);
    var list = this.conveyor ? this.conveyor.cards : this.cards;
    if (n >= 1 && n <= list.length) { var c = list[n - 1]; if (this.selected && this.selected.card === c) this.cancelSelection(); else this.selectCard(c); }
  };
  B.blur = function () { if (this.result === 'playing' && !this.paused && !this.leaving) this.setPaused(true); };

  B.buildPauseMenu = function () {
    var self = this, px = 390, py = 110, s = HB.save;
    this.pauseRect = { x: px, y: py, w: 500, h: 500 };
    var mk = function (o) { return new ui.Button(o); };
    this.pauseButtons = [
      mk({ x: px + 90, y: py + 96, w: 320, h: 70, label: 'Continuar', style: 'green', icon: 'play', onClick: function () { self.setPaused(false); } }),
      mk({ x: px + 90, y: py + 184, w: 320, h: 70, label: 'Reiniciar', style: 'wood', icon: 'restart', onClick: function () { self.restart(); } }),
      mk({ x: px + 90, y: py + 272, w: 320, h: 70, label: 'Sair para o mapa', style: 'red', icon: 'home', onClick: function () { self.exitToMap(); } }),
      mk({ x: px + 16, y: py + 378, w: 150, h: 62, label: 'Som', style: 'blue', size: 22, toggle: { get: function () { return s.get('settings.sfx'); }, set: function (v) { s.set('settings.sfx', v); } } }),
      mk({ x: px + 175, y: py + 378, w: 150, h: 62, label: 'Música', style: 'blue', size: 22, toggle: { get: function () { return s.get('settings.music'); }, set: function (v) { s.set('settings.music', v); } } }),
      mk({ x: px + 334, y: py + 378, w: 150, h: 62, label: 'Coleta', style: 'blue', size: 22, toggle: { get: function () { return self.autoCollect; }, set: function (v) { self.autoCollect = v; s.set('settings.autoCollect', v); } } }),
      mk({ x: px + 500 - 66, y: py + 14, w: 52, h: 52, icon: 'fullscreen', style: 'wood', visible: function () { return HB.engine.canFullscreen(); }, onClick: function () { HB.engine.toggleFullscreen(); } })
    ];
  };

  /* =====================================================================
   * Renderização
   * ===================================================================== */
  /** desenha a batalha. opts.backdrop = só cenário + entidades (fundo da tela de resultado) */
  B.draw = function (ctx, opts) {
    var t = this.uiT, backdrop = opts && opts.backdrop;
    this._flashBudget = FLASH_BUDGET;
    this._tintPrev = this._tintN || 0; this._tintN = 0; this._drawFrame = HB.engine.frame;
    ctx.save();
    ctx.translate(HB.fx.shakeX, HB.fx.shakeY);
    var self = this;
    var rowKey = this.rowActive.map(function (a) { return a ? 1 : 0; }).join('');
    art.drawCached(ctx, 'lawn:' + this.theme + ':' + rowKey, 0, 0, CFG.W, CFG.H, function (c) { drawScenery(c, self.theme, self.rowActive); });
    HB.fx.drawBack(ctx);
    this.drawPlacementHints(ctx);
    this.drawEntities(ctx);
    this.drawDews(ctx);
    HB.fx.draw(ctx);
    this.drawWeather(ctx);
    ctx.restore();
    if (backdrop) return;
    this.drawHUD(ctx);
    if (this.reward) this.drawReward(ctx);
    this.drawOverlays(ctx);
    if (this.paused) this.drawPause(ctx);
    HB.fx.drawScreen(ctx);
  };

  B.drawPlacementHints = function (ctx) {
    var s = this.selected;
    if (!s || this.paused || this.result !== 'playing') return;
    var def = s.type === 'card' ? s.card.def : null, r, c;
    // destaca tiles válidos suavemente
    if (def) {
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      for (r = 0; r < CFG.ROWS; r++) for (c = 0; c < CFG.COLS; c++) if (this.canPlace(def.id, r, c)) ctx.fillRect(grid.tileLeft(c) + 3, grid.tileTop(r) + 3, TW - 6, TH - 6);
    }
    var t = this.hoverX >= 0 ? this.tileFromPoint(this.hoverX, this.hoverY) : null;
    if (!t || !this.rowActive[t.row]) return;
    var x = grid.tileLeft(t.col), y = grid.tileTop(t.row);
    if (def) {
      var ok = this.canPlace(def.id, t.row, t.col);
      art.rrect(ctx, x + 4, y + 4, TW - 8, TH - 8, 12, ok ? 'rgba(255,255,255,0.28)' : 'rgba(255,60,40,0.35)', 3);
      if (ok) { ctx.globalAlpha = 0.5; HB.drawPlantPreview(ctx, def, grid.colX(t.col), grid.groundY(t.row), 1); ctx.globalAlpha = 1; }
    } else {
      var p = this.plantAt(t.row, t.col);
      art.rrect(ctx, x + 4, y + 4, TW - 8, TH - 8, 12, p ? 'rgba(255,90,40,0.35)' : 'rgba(255,255,255,0.15)', 3);
    }
  };

  function keySort(a, b) { return a._k - b._k; }
  B.drawEntities = function (ctx) {
    var L = this._drawList, i, e;
    L.length = 0;
    for (i = 0; i < this.graves.length; i++) { e = this.graves[i]; e._kind = 0; e._k = e.y * 10 + 0.5; L.push(e); }
    for (i = 0; i < this.plants.length; i++) { e = this.plants[i]; e._kind = 1; e._k = e.y * 10 + (e.def.ground ? 0.2 : 1) + e.col * 0.001; L.push(e); }
    for (i = 0; i < this.zombies.length; i++) { e = this.zombies[i]; e._kind = 2; e._k = e.y * 10 + 2 + (1300 - e.x) * 0.0005 + (e.dying ? -0.4 : 0); L.push(e); }
    for (i = 0; i < this.rows.length; i++) { e = this.mowers[this.rows[i]]; if (e.state !== 'gone') { e._kind = 3; e._k = e.y * 10 + 2.6; L.push(e); } }
    for (i = 0; i < this.projs.length; i++) { e = this.projs[i]; e._kind = 4; e._k = (e.kind === 'lobbed' ? 9999 : e.gy * 10 + 3); L.push(e); }
    L.sort(keySort);
    for (i = 0; i < L.length; i++) {
      e = L[i];
      switch (e._kind) {
        case 0: this.drawGrave(ctx, e); break;
        case 1: this.drawPlant(ctx, e); break;
        case 2: this.drawZombie(ctx, e); break;
        case 3: this.drawMower(ctx, e); break;
        case 4: this.drawProj(ctx, e); break;
      }
    }
  };

  /**
   * Cache do desenho tingido por entidade. Com muitas entidades tingidas no quadro anterior (lentas, piscando),
   * cada uma só é redesenhada a cada 2–3 quadros (escalonado pelo uid); nos outros reaproveita o canvas.
   * Pausado: sempre reaproveita (nada se mexe).
   */
  B.tintHolder = function (e, tints) {
    var hd = e._tint || (e._tint = {}), sig = '';
    for (var i = 0; i < tints.length; i++) sig += tints[i][0];
    this._tintN++;
    var every = this._tintPrev > 8 ? 3 : this._tintPrev > 4 ? 2 : 1;
    hd.reuse = hd.sig === sig && (this.paused || (every > 1 && (this._drawFrame + e.uid) % every !== 0));
    hd.sig = sig;
    return hd;
  };
  B.drawPlant = function (ctx, p) {
    var def = p.def, self = this;
    ctx.save();
    ctx.translate(p.x, p.y);
    var sh = def.shadow;
    if (sh !== false) art.shadow(ctx, 0, 0, (sh && sh[0]) || 34, (sh && sh[1]) || 11);
    var sc = p.born < 0.28 ? 0.55 + 0.45 * U.ease.outBack(p.born / 0.28) : 1;
    var bob = def.noBob ? 0 : Math.sin(p.t * 2.6 + p.phase) * 0.022;
    ctx.scale(sc * (1 - bob * 0.5), sc * (1 + bob));
    var tints = null;
    if (p.stunT > 0) tints = [['#ffe66a', 0.35]];
    if (p.flash > 0 && (tints || this._flashBudget-- > 0)) (tints = tints || []).push(['#ffffff', Math.min(0.65, p.flash * 5)]);
    if (tints) {
      var b = def.bounds || PLANT_BOUNDS;
      art.tinted(ctx, b.x, b.y, b.w, b.h, tints, function (c) { def.draw(c, p, self); }, this.tintHolder(p, tints));
    } else def.draw(ctx, p, this);
    ctx.restore();
  };

  B.drawZombie = function (ctx, z) {
    var def = z.def, self = this;
    ctx.save();
    ctx.translate(z.x, z.y);
    var sh = def.shadow;
    var rise = z.risingMax > 0 && z.rising > 0 ? z.rising / z.risingMax : 0;
    if (sh !== false && !(z.dying && z.deathKind === 'ash' && z.deathT > 0.75)) art.shadow(ctx, 0, 0, ((sh && sh[0]) || 32) * (1 - rise * 0.5), (sh && sh[1]) || 10, z.dying ? 0.4 * (1 - z.deathT / z.deathDur) : 0.4);
    if (rise > 0) { ctx.beginPath(); ctx.rect(-120, -320, 240, 326); ctx.clip(); ctx.translate(0, rise * 170); }
    if (z.yOff) ctx.translate(0, z.yOff);
    var alpha = 1;
    if (z.dying && !def.customDeath) {
      var dt = z.deathT;
      if (z.deathKind === 'ash') { if (dt > 0.75) { ctx.restore(); return; } }
      else if (z.deathKind === 'mower') { ctx.translate(dt * 260, -Math.sin(Math.min(1, dt / 0.9) * Math.PI) * 120); ctx.rotate(dt * 9); alpha = 1 - Math.max(0, (dt - 0.5) / 0.4); }
      else { var k = U.ease.outBounce(Math.min(1, dt / 0.75)); ctx.rotate(k * 1.45); alpha = 1 - Math.max(0, (dt - 1.0) / 0.5); }
    }
    ctx.globalAlpha *= U.clamp(alpha, 0, 1);
    var tints = null;
    if (z.dying && def.customDeath) tints = null;     // morte desenhada pela própria def (pode sair dos bounds)
    else if (z.dying && z.deathKind === 'ash') tints = [['#1c1712', 0.9]];
    else {
      if (z.freezeT > 0) tints = [['#bfe8ff', 0.55]];
      else if (z.slowT > 0) tints = [['#4fa8ff', 0.38]];
      if (z.burnT > 0) (tints = tints || []).push(['#ff6a1e', 0.3]);
      if (z.stunT > 0 && z.freezeT <= 0) (tints = tints || []).push(['#ffe66a', 0.25]);
      // flash branco: só gasta um desenho auxiliar extra se já houver tinta ou se ainda houver orçamento no quadro
      if (z.flash > 0 && (tints || this._flashBudget-- > 0)) (tints = tints || []).push(['#ffffff', Math.min(0.6, z.flash * 5)]);
    }
    if (tints) {
      var b = def.bounds || ZOMBIE_BOUNDS;
      art.tinted(ctx, b.x, b.y, b.w, b.h, tints, function (c) { def.draw(c, z, self); }, this.tintHolder(z, tints));
    } else def.draw(ctx, z, this);
    ctx.restore();
    if (z.stunT > 0 && !z.dying) { // estrelinhas girando
      for (var i = 0; i < 3; i++) { var a = z.t * 4 + i * 2.1; art.star(ctx, z.x + Math.cos(a) * 22, z.y - 165 + Math.sin(a) * 6, 6, '#ffe66a', 1.5); }
    }
  };

  B.drawProj = function (ctx, pr) {
    ctx.save();
    if (pr.kind === 'lobbed') {
      var u = Math.min(1, pr.t / pr.flight);
      art.shadow(ctx, U.lerp(pr.x0, pr.tx, u), U.lerp(pr.y0, pr.ty, u) + 24, 10, 4, 0.25);
    } else art.shadow(ctx, pr.x, pr.gy, 8, 3, 0.22);
    ctx.translate(pr.x, pr.y);
    if (pr.rot) ctx.rotate(pr.rot);
    if (pr.dir < 0) ctx.scale(-1, 1);
    if (pr.draw) pr.draw(ctx, pr, this);
    else { var sp = typeof pr.sprite === 'function' ? pr.sprite : (HB.projSprites[pr.sprite] || HB.projSprites.corn); sp(ctx, pr); }
    ctx.restore();
  };

  B.drawGrave = function (ctx, g) {
    ctx.save(); ctx.translate(g.x, g.y);
    art.shadow(ctx, 0, 0, 38, 11, 0.45);
    art.ellipse(ctx, 0, -2, 40, 12, '#5a4030', 2.5);
    var cBase = '#9aa3ad';
    ctx.beginPath();
    ctx.moveTo(-28, -2); ctx.lineTo(-28, -60); ctx.quadraticCurveTo(-28, -90, 0, -92); ctx.quadraticCurveTo(28, -90, 28, -60); ctx.lineTo(28, -2); ctx.closePath();
    art.finish(ctx, art.lin(ctx, -28, 0, 28, 0, art.shade(cBase, 0.2), art.shade(cBase, -0.2)), 3);
    ctx.strokeStyle = 'rgba(40,45,50,0.6)'; ctx.lineWidth = 3;
    if (g.variant === 0) { ctx.beginPath(); ctx.moveTo(0, -78); ctx.lineTo(0, -40); ctx.moveTo(-12, -64); ctx.lineTo(12, -64); ctx.stroke(); }
    else { ctx.beginPath(); ctx.moveTo(-14, -66); ctx.lineTo(14, -66); ctx.moveTo(-14, -54); ctx.lineTo(14, -54); ctx.moveTo(-14, -42); ctx.lineTo(8, -42); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(30,35,40,0.5)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(18, -80); ctx.lineTo(10, -70); ctx.lineTo(14, -58); ctx.stroke();
    art.leaf(ctx, -22, -4, 16, 5, -2.4, '#4a8a3a', 1.5, true); art.leaf(ctx, 20, -3, 14, 5, -0.6, '#4a8a3a', 1.5, true);
    ctx.restore();
  };

  /** Carrinho de Mão Turbo */
  B.drawMower = function (ctx, m) {
    var x = m.x, y = m.y;
    if (this.phase === 'intro') { var k = U.clamp((this.introT - 0.2 - m.row * 0.08) / 0.6, 0, 1); x = U.lerp(-80, m.x, U.ease.outBack(k)); }
    ctx.save(); ctx.translate(x, y);
    art.shadow(ctx, 0, 0, 40, 10, 0.4);
    var run = m.state === 'run', jig = run ? Math.sin(m.t * 60) * 1.5 : 0;
    ctx.translate(0, jig);
    if (run) { // chama do turbo
      var fl = 18 + Math.sin(m.t * 50) * 6;
      art.poly(ctx, [-44, -30, -44 - fl * 1.6, -24, -44, -16], '#ffb01e', 2);
      art.poly(ctx, [-44, -27, -44 - fl, -24, -44, -20], '#fff27a', 0);
    }
    // cabos
    art.stroke2(ctx, function (c) { c.moveTo(-14, -26); c.lineTo(-40, -40); }, 5, '#8a5a2a');
    art.stroke2(ctx, function (c) { c.moveTo(-10, -20); c.lineTo(-38, -30); }, 5, '#7a4a22');
    art.rrect(ctx, -46, -44, 10, 8, 3, '#3a2a1a', 2); art.rrect(ctx, -44, -34, 10, 8, 3, '#3a2a1a', 2);
    // perna
    art.stroke2(ctx, function (c) { c.moveTo(-16, -18); c.lineTo(-20, -2); }, 4, '#555');
    // roda
    var wr = run ? m.t * 25 : 0;
    art.circle(ctx, 22, -12, 12, '#3a3a3a', 3);
    art.circle(ctx, 22, -12, 5, '#c9ced4', 2);
    ctx.strokeStyle = '#c9ced4'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(22 + Math.cos(wr) * 10, -12 + Math.sin(wr) * 10); ctx.lineTo(22 - Math.cos(wr) * 10, -12 - Math.sin(wr) * 10); ctx.stroke();
    // caçamba
    ctx.beginPath();
    ctx.moveTo(-26, -46); ctx.lineTo(36, -50); ctx.lineTo(26, -20); ctx.quadraticCurveTo(0, -12, -18, -20); ctx.closePath();
    art.finish(ctx, art.lin(ctx, 0, -50, 0, -14, '#ff6a4a', '#c0301e'), 3);
    art.rrect(ctx, -30, -52, 70, 9, 4, '#ff8a6a', 3);
    // raio do turbo
    art.poly(ctx, [2, -44, -6, -32, 2, -32, -4, -20, 12, -36, 4, -36, 10, -44], '#fff27a', 2);
    ctx.restore();
  };

  B.drawDews = function (ctx) {
    for (var i = 0; i < this.dews.length; i++) {
      var d = this.dews[i];
      var blink = d.state === 'rest' && d.restT > CFG.DEW_LIFETIME - 2.5 ? (Math.sin(d.restT * 18) > 0 ? 1 : 0.4) : 1;
      ctx.globalAlpha = Math.max(0, d.alpha) * blink;
      var s = d.scale * (d.state === 'collect' ? 1 - Math.min(1, d.t / 0.55) * 0.4 : 1);
      if (d.state === 'rest') art.shadow(ctx, d.x, d.y + 26 * s, 14 * s, 4 * s, 0.25);
      art.dewDrop(ctx, d.x, d.y, 21 * s, d.t + i);
    }
    ctx.globalAlpha = 1;
  };

  var ffSprite = null;
  /** brilho do vagalume pré-renderizado (evita um gradiente radial por vagalume a cada quadro) */
  function fireflySprite() {
    if (ffSprite) return ffSprite;
    ffSprite = document.createElement('canvas'); ffSprite.width = ffSprite.height = 48;
    var c = ffSprite.getContext('2d');
    c.fillStyle = art.rad(c, 24, 24, 0, 24, 'rgba(230,255,140,0.9)', 'rgba(230,255,140,0)'); c.fillRect(0, 0, 48, 48);
    art.circle(c, 24, 24, 4.4, '#f4ffc0', 0);
    return ffSprite;
  }
  B.drawWeather = function (ctx) {
    var t = this.time, i;
    if (this.theme === 'rain') {
      ctx.strokeStyle = 'rgba(200,220,255,0.45)'; ctx.lineWidth = 2;
      ctx.beginPath();
      for (i = 0; i < 90; i++) {
        var sx = (i * 137.5) % (CFG.W + 200), sy = (i * 89.3 + t * 900) % (CFG.H + 60) - 30;
        var x = sx - (sy * 0.25) % 200;
        ctx.moveTo(x, sy); ctx.lineTo(x - 7, sy + 22);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(40,50,70,0.12)'; ctx.fillRect(0, 0, CFG.W, CFG.H);
    } else if (this.theme === 'night') {
      for (i = 0; i < 10; i++) {
        var fx = 220 + ((i * 211 + Math.sin(t * 0.3 + i) * 120) % 980), fy = 170 + ((i * 97 + Math.cos(t * 0.4 + i * 2) * 60) % 500);
        var a = 0.4 + 0.6 * Math.max(0, Math.sin(t * 2 + i * 1.7));
        ctx.globalAlpha = a;
        ctx.drawImage(fireflySprite(), fx - 12, fy - 12, 24, 24);
      }
      ctx.globalAlpha = 1;
    }
  };

  /* ---------------- HUD ---------------- */
  B.drawHUD = function (ctx) {
    var t = this.uiT, i;
    var bw = (this.shovelRect.x + this.shovelRect.w + 10) - HUD.barX;
    ui.panel(ctx, HUD.barX, HUD.barY, bw, HUD.barH, { style: 'wood', r: 16 });
    // contador de orvalho
    var cp = this.counterPulse, sc = cp > 0 ? 1 + cp * 0.6 : 1;
    art.rrect(ctx, 16, 14, 88, 96, 12, 'rgba(40,22,8,0.45)', 0);
    if (this.conveyor) {
      art.icon(ctx, 'gear', 60, 50, 54, '#c9ced4');
      ui.text(ctx, 'Esteira', 60, 94, { size: 18 });
    } else {
      ctx.save(); ctx.translate(CFG.DEW_COUNTER_X, CFG.DEW_COUNTER_Y); ctx.scale(sc, sc);
      art.dewDrop(ctx, 0, 0, 20, t);
      ctx.restore();
      var shk = this.dewErrT > 0 ? Math.sin(this.dewErrT * 50) * 4 : 0;
      ui.text(ctx, String(Math.floor(this.dew)), 60 + shk, 92, { size: 28, color: this.dewErrT > 0 ? '#ff6a5a' : '#fff8e6', maxWidth: 84 });
    }
    // cartões
    if (this.conveyor) this.drawBelt(ctx);
    else for (i = 0; i < this.cards.length; i++) {
      var c = this.cards[i], sel = this.selected && this.selected.card === c;
      var shake = c.errT > 0 ? Math.sin(c.errT * 60) * 4 : 0;
      HB.drawSeedCard(ctx, c.def, c.x + shake, c.y - (sel ? 6 : 0), c.w, c.h, { dim: this.dew < c.def.cost, cdFrac: c.cd / c.cdMax, selected: sel });
    }
    // pá
    var sr = this.shovelRect, shSel = this.selected && this.selected.type === 'shovel';
    art.rrect(ctx, sr.x, sr.y, sr.w, sr.h, 12, shSel ? '#fff1a8' : 'rgba(40,22,8,0.45)', 3);
    if (!shSel || this.drag) art.icon(ctx, 'shovel', sr.x + sr.w / 2, sr.y + sr.h / 2 + 2, 62);
    else ui.text(ctx, 'pá', sr.x + sr.w / 2, sr.y + sr.h / 2, { size: 24, color: '#7a4a22', stroke: false, shadow: false });
    // botões
    ui.drawAll(ctx, this.hudButtons);
    this.drawProgress(ctx);
    if (this.boss && !this.boss.dying) this.drawBossBar(ctx);
    // item arrastado acompanhando o dedo
    if (this.selected && this.drag && this.drag.dragging && this.hoverX >= 0) {
      ctx.globalAlpha = 0.9;
      // no toque o item fica acima do dedo (senão o dedo esconde); o alvo continua sendo o ponto tocado
      var lift = HB.input.isTouch() ? -52 : 0;
      if (this.selected.type === 'card') HB.drawPlantPreview(ctx, this.selected.card.def, this.hoverX, this.hoverY + 22 + lift, 0.8);
      else art.icon(ctx, 'shovel', this.hoverX + 10, this.hoverY - 20 + lift, 64);
      ctx.globalAlpha = 1;
    } else if (this.selected && this.selected.type === 'shovel' && this.hoverX >= 0 && HB.input.lastType === 'mouse') {
      art.icon(ctx, 'shovel', this.hoverX + 16, this.hoverY - 24, 56);
    }
  };

  B.drawBelt = function (ctx) {
    var cv = this.conveyor, x0 = HUD.cardX - 4, x1 = this.barEnd, y0 = HUD.cardY + 64, h = 40;
    art.rrect(ctx, x0, y0, x1 - x0, h, 12, '#3b3b3b', 3);
    ctx.save(); art.rrectPath(ctx, x0, y0, x1 - x0, h, 12); ctx.clip();
    ctx.strokeStyle = '#555'; ctx.lineWidth = 6;
    for (var x = x0 - 40 + (-cv.belt % 30 + 30) % 30; x < x1 + 40; x += 30) { ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x - 14, y0 + h); ctx.stroke(); }
    ctx.restore();
    for (var i = 0; i < cv.cards.length; i++) {
      var c = cv.cards[i], sel = this.selected && this.selected.card === c;
      var pop = c.born < 0.25 ? U.ease.outBack(c.born / 0.25) : 1;
      ctx.save(); ctx.translate(c.x + c.w / 2, c.y + c.h); ctx.scale(pop, pop);
      HB.drawSeedCard(ctx, c.def, -c.w / 2, -c.h - (sel ? 6 : 0), c.w, c.h, { free: true, selected: sel });
      ctx.restore();
    }
  };

  B.drawProgress = function (ctx) {
    var bx = 1018, by = 692, bw = 236, bh = 20, prog = this.director.progress();
    if (prog === null) {
      ui.panel(ctx, 1080, 684, 180, 32, { style: 'dark', r: 10, lw: 3 });
      ui.text(ctx, 'Onda ' + Math.max(1, this.director.index), 1170, 700, { size: 22 });
      return;
    }
    ui.text(ctx, this.level.name ? this.level.name : 'Fase ' + this.level.id, bx - 12, by + bh / 2, { size: 20, align: 'right' });
    art.rrect(ctx, bx, by, bw, bh, 10, '#3b2a14', 3);
    var fw = (bw - 6) * prog;
    if (fw > 1) art.rrect(ctx, bx + bw - 3 - fw, by + 3, fw, bh - 6, 7, art.lin(ctx, 0, by, 0, by + bh, '#b6f27a', '#4fae2e'), 0);
    var flags = this.director.flags();
    for (var i = 0; i < flags.length; i++) {
      var fx = bx + bw - 3 - (bw - 6) * flags[i], up = prog >= flags[i] - 0.001 ? -10 : 0;
      art.icon(ctx, 'flag', fx + 4, by - 2 + up, 26, '#e8473a', 2);
    }
    var hx = bx + bw - 3 - fw;
    art.circle(ctx, hx, by + bh / 2, 13, art.vol(ctx, hx, by + bh / 2, 13, '#9bb87a'), 3);
    art.circle(ctx, hx - 4, by + bh / 2 - 2, 3.5, '#fff', 1.5); art.circle(ctx, hx + 4, by + bh / 2 - 3, 3, '#fff', 1.5);
  };

  B.drawBossBar = function (ctx) {
    var z = this.boss, x = 330, y = 690, w = 580, h = 22;
    var k = U.clamp(z.hp / z.maxHp, 0, 1);
    ui.text(ctx, z.def.name || 'Chefe', x + w / 2, y - 14, { size: 20, color: '#ffd84a' });
    art.rrect(ctx, x, y, w, h, 11, '#2a1010', 3);
    if (k > 0) art.rrect(ctx, x + 3, y + 3, (w - 6) * k, h - 6, 8, art.lin(ctx, 0, y, 0, y + h, '#ff8a6a', '#c0301e'), 0);
  };

  B.drawReward = function (ctx) {
    var r = this.reward, t = this.uiT;
    var sc = r.state === 'collect' ? 1 + U.ease.outCubic(Math.min(1, r.t / 1.1)) * 1.4 : 1 + Math.sin(t * 4) * 0.04;
    ctx.save(); ctx.translate(r.x, r.y + (r.state === 'wait' ? Math.sin(t * 3) * 5 : 0));
    // raios
    ctx.save(); ctx.rotate(t * 0.8);
    ctx.fillStyle = 'rgba(255,240,150,0.35)';
    for (var i = 0; i < 10; i++) { ctx.rotate(Math.PI / 5); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-16 * sc, -110 * sc); ctx.lineTo(16 * sc, -110 * sc); ctx.closePath(); ctx.fill(); }
    ctx.restore();
    ctx.fillStyle = art.rad(ctx, 0, 0, 10, 80 * sc, 'rgba(255,250,200,0.8)', 'rgba(255,250,200,0)'); ctx.beginPath(); ctx.arc(0, 0, 80 * sc, 0, 6.3); ctx.fill();
    ctx.scale(sc, sc);
    if (r.plantId) HB.drawSeedCard(ctx, HB.PLANTS[r.plantId], -37, -50, 74, 100, { cost: true });
    else { art.circle(ctx, 0, 0, 42, art.lin(ctx, 0, -42, 0, 42, '#fff6a0', '#f2b51e'), 3); art.icon(ctx, 'trophy', 0, 2, 52); }
    ctx.restore();
    if (r.state === 'wait') ui.text(ctx, 'Toque no prêmio!', r.x, r.y + 82, { size: 24, color: '#fff27a' });
    if (r.state === 'collect' && r.t > 1.2) { ctx.globalAlpha = Math.min(1, (r.t - 1.2) / 1.0); ctx.fillStyle = '#fffbe8'; ctx.fillRect(0, 0, CFG.W, CFG.H); ctx.globalAlpha = 1; }
  };

  B.drawOverlays = function (ctx) {
    var t = this.uiT, i;
    // intro
    if (this.phase === 'intro') {
      var it = this.introT, word, k;
      if (it < 0.9) { word = 'Preparar...'; k = it / 0.9; }
      else if (it < 1.7) { word = 'Apontar...'; k = (it - 0.9) / 0.8; }
      else { word = 'PLANTAR!'; k = (it - 1.7) / 0.9; }
      var s = U.ease.outBack(Math.min(1, k * 3));
      ctx.save(); ctx.translate(CFG.W / 2, CFG.H / 2); ctx.scale(s, s);
      ctx.globalAlpha = k > 0.8 ? Math.max(0, 1 - (k - 0.8) * 5) : 1;
      ui.text(ctx, word, 0, 0, { size: word === 'PLANTAR!' ? 110 : 84, color: word === 'PLANTAR!' ? '#ff5a3a' : '#fff8e6', lw: 12 });
      ctx.restore();
    }
    // banners
    for (i = 0; i < this.banners.length; i++) {
      var b = this.banners[i], el = b.max - b.time;
      var bs = U.ease.outBack(Math.min(1, el / 0.35)), ba = Math.min(1, b.time / 0.4);
      ctx.globalAlpha = ba;
      ctx.fillStyle = 'rgba(20,10,5,0.45)'; ctx.fillRect(0, CFG.H / 2 - 70 + i * 120, CFG.W, 140);
      ctx.save(); ctx.translate(CFG.W / 2, CFG.H / 2 + i * 120); ctx.scale(bs, bs);
      ui.text(ctx, b.text, 0, 0, { size: b.size, color: b.color, lw: 12, maxWidth: CFG.W - 80 });
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    // dica
    if (this.hintObj) {
      var h = this.hintObj, lines = ui.wrap(ctx, h.text, 720, 26, 800);
      var hh = 26 + lines.length * 32, hy = 128;
      ctx.globalAlpha = Math.min(1, h.t * 4);
      ui.panel(ctx, CFG.W / 2 - 390, hy, 780, hh, { style: 'dark', r: 16, lw: 3 });
      for (i = 0; i < lines.length; i++) ui.text(ctx, lines[i], CFG.W / 2, hy + 29 + i * 32, { size: 26, weight: 800 });
      ctx.globalAlpha = 1;
    }
    for (i = 0; i < this.arrows.length; i++) {
      var a = this.arrows[i], off = Math.sin(t * 7) * 10;
      ctx.save(); ctx.translate(a.x, a.y);
      ctx.rotate({ down: 0, up: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 }[a.dir] || 0);
      ctx.translate(0, -off - 16);
      art.poly(ctx, [-14, -46, 14, -46, 14, -22, 28, -22, 0, 4, -28, -22, -14, -22], '#ffe14a', 4);
      ctx.restore();
    }
    // derrota
    if (this.result === 'lost') {
      var lk = Math.min(1, this.endT / 1.2);
      ctx.fillStyle = 'rgba(30,0,0,' + (0.55 * lk) + ')'; ctx.fillRect(0, 0, CFG.W, CFG.H);
      if (this.endT > 0.8) {
        var ls = U.ease.outElastic(Math.min(1, (this.endT - 0.8) / 0.9));
        ctx.save(); ctx.translate(CFG.W / 2 + Math.sin(t * 30) * 2, CFG.H / 2); ctx.scale(ls, ls);
        ui.text(ctx, 'Os zumbis invadiram', 0, -48, { size: 76, color: '#9be35f', lw: 12 });
        ui.text(ctx, 'a horta!', 0, 40, { size: 76, color: '#9be35f', lw: 12 });
        ctx.restore();
      }
    }
  };

  B.drawPause = function (ctx) {
    ui.dim(ctx, 0.55);
    var r = this.pauseRect;
    ui.panel(ctx, r.x, r.y, r.w, r.h, { style: 'wood', r: 26 });
    ui.text(ctx, 'Pausado', r.x + r.w / 2, r.y + 48, { size: 50 });
    ui.text(ctx, 'Configurações rápidas', r.x + r.w / 2, r.y + 360, { size: 18, weight: 700, color: '#ffe9c2' });
    ui.drawAll(ctx, this.pauseButtons);
  };

  /* =====================================================================
   * Cena
   * ===================================================================== */
  HB.scenes.battle = {
    enter: function (params) {
      try { new Battle(params); }
      catch (e) {
        console.error('[HB] falha ao iniciar batalha', e);
        HB.game = null;
        HB.engine.go(HB.scenes.map ? 'map' : 'title');
      }
    },
    exit: function () { if (HB.game) HB.game.leaving = true; },
    update: function (dt) { if (HB.game) HB.game.update(dt); },
    draw: function (ctx) { if (HB.game) HB.game.draw(ctx); },
    pointerdown: function (p) { if (HB.game) HB.game.pointerdown(p); },
    pointermove: function (p) { if (HB.game) HB.game.pointermove(p); },
    pointerup: function (p) { if (HB.game) HB.game.pointerup(p); },
    key: function (k) { if (HB.game) HB.game.key(k); },
    blur: function () { if (HB.game) HB.game.blur(); }
  };
})();
