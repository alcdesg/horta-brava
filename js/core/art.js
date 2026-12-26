/* Horta Brava — art.js [core]
 * Helpers de desenho procedural com estilo unificado:
 * contorno escuro grosso (~3px, #2a2a1a), cores saturadas com gradiente, sombra elíptica suave.
 * Todas as funções recebem ctx primeiro e trabalham em coordenadas lógicas do ctx atual.
 */
(function () {
  'use strict';
  var HB = window.HB, CFG = HB.CFG;
  var PI2 = Math.PI * 2;
  var OUT = CFG.OUTLINE;

  var art = HB.art = {};
  art.OUTLINE = OUT;
  art.LINE = CFG.LINE;

  /** paleta base compartilhada */
  art.PAL = {
    outline: OUT,
    leaf: '#4caf3a', leafDark: '#2f7d24', leafLight: '#8bd96a',
    stem: '#3f9a33',
    dew: '#5fe3e8', dewDeep: '#1aa7c9', dewLight: '#d9fffb',
    skin: '#9bb87a', skinDark: '#6f8f55', skinLight: '#bcd59c',  // pele de zumbi
    eyeWhite: '#fffdf2', pupil: '#1c1a12',
    blush: 'rgba(255,110,120,0.45)',
    gold: '#ffcf3a', red: '#e8473a', wood: '#b97a3e', woodDark: '#7a4a22',
    text: '#fff8e6', textDark: '#3a2a12'
  };

  /* ================= cores ================= */
  var colorCache = {};
  function parseColor(c) {
    if (c.charAt(0) === '#') {
      var h = c.slice(1);
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      var n = parseInt(h, 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    var m = c.match(/[\d.]+/g);
    return m ? [+m[0], +m[1], +m[2]] : [0, 0, 0];
  }
  function toHex(r, g, b) {
    return '#' + ((1 << 24) | (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)).toString(16).slice(1);
  }
  /** clareia (amt>0) ou escurece (amt<0) uma cor; amt em [-1,1]. Resultado em cache. */
  art.shade = function (c, amt) {
    var key = c + '|' + amt;
    var v = colorCache[key];
    if (v) return v;
    var p = parseColor(c), t = amt < 0 ? 0 : 255, a = Math.abs(amt);
    v = toHex(p[0] + (t - p[0]) * a, p[1] + (t - p[1]) * a, p[2] + (t - p[2]) * a);
    colorCache[key] = v;
    return v;
  };
  /** mistura duas cores hex */
  art.mix = function (c1, c2, t) {
    var key = c1 + '>' + c2 + '|' + t;
    var v = colorCache[key];
    if (v) return v;
    var a = parseColor(c1), b = parseColor(c2);
    v = toHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
    colorCache[key] = v;
    return v;
  };
  art.rgba = function (c, alpha) { var p = parseColor(c); return 'rgba(' + p[0] + ',' + p[1] + ',' + p[2] + ',' + alpha + ')'; };

  /* ================= gradientes ================= */
  /** gradiente linear vertical/qualquer. stops: cores igualmente espaçadas */
  art.lin = function (ctx, x0, y0, x1, y1, c0, c1, c2) {
    var g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, c0);
    if (c2 !== undefined) { g.addColorStop(0.5, c1); g.addColorStop(1, c2); } else g.addColorStop(1, c1);
    return g;
  };
  art.rad = function (ctx, x, y, r0, r1, c0, c1) {
    var g = ctx.createRadialGradient(x, y, r0, x, y, r1);
    g.addColorStop(0, c0); g.addColorStop(1, c1);
    return g;
  };
  /** gradiente "volume": claro em cima-esquerda, base, escuro embaixo. Útil para corpos redondos. */
  art.vol = function (ctx, x, y, r, base) {
    var g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.15);
    g.addColorStop(0, art.shade(base, 0.35));
    g.addColorStop(0.55, base);
    g.addColorStop(1, art.shade(base, -0.3));
    return g;
  };

  /* ================= formas básicas ================= */
  function finish(ctx, fill, lw, strokeColor) {
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (lw !== 0) {
      ctx.lineWidth = lw === undefined || lw === null ? CFG.LINE : lw;
      ctx.strokeStyle = strokeColor || OUT;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.stroke();
    }
  }
  art.finish = finish;

  /** elipse preenchida + contorno (lw=0 sem contorno) */
  art.ellipse = function (ctx, x, y, rx, ry, fill, lw, rot) {
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot || 0, 0, PI2);
    finish(ctx, fill, lw);
  };
  art.circle = function (ctx, x, y, r, fill, lw) {
    ctx.beginPath(); ctx.arc(x, y, Math.max(0.01, r), 0, PI2);
    finish(ctx, fill, lw);
  };
  art.rrectPath = function (ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  art.rrect = function (ctx, x, y, w, h, r, fill, lw) {
    art.rrectPath(ctx, x, y, w, h, r);
    finish(ctx, fill, lw);
  };
  /** polígono a partir de array plano [x0,y0,x1,y1,...] */
  art.poly = function (ctx, pts, fill, lw, open) {
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    for (var i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    if (!open) ctx.closePath();
    finish(ctx, open ? null : fill, lw);
  };
  /** linha grossa com contorno (ex.: caule, braço). color=preenchimento, w=espessura interna */
  art.stroke2 = function (ctx, pathFn, w, color, lw) {
    lw = lw === undefined ? CFG.LINE : lw;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); pathFn(ctx);
    if (lw > 0) { ctx.strokeStyle = OUT; ctx.lineWidth = w + lw * 2; ctx.stroke(); }
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke();
  };
  /** caule curvo (quadrática) de (x0,y0) a (x1,y1) passando perto de (cx,cy) */
  art.stem = function (ctx, x0, y0, cx, cy, x1, y1, w, color, lw) {
    art.stroke2(ctx, function (c) { c.moveTo(x0, y0); c.quadraticCurveTo(cx, cy, x1, y1); }, w, color || art.PAL.stem, lw);
  };

  /** folha: base em (x,y), comprimento len, largura wid, ângulo ang (rad; 0 = direita, -PI/2 = cima) */
  art.leaf = function (ctx, x, y, len, wid, ang, fill, lw, noVein) {
    fill = fill || art.PAL.leaf;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.25, -wid, len * 0.75, -wid * 0.8, len, 0);
    ctx.bezierCurveTo(len * 0.75, wid * 0.8, len * 0.25, wid, 0, 0);
    ctx.closePath();
    var g = ctx.createLinearGradient(0, -wid, 0, wid);
    g.addColorStop(0, art.shade(fill, 0.25)); g.addColorStop(1, art.shade(fill, -0.2));
    finish(ctx, g, lw);
    if (!noVein) {
      ctx.beginPath(); ctx.moveTo(len * 0.08, 0); ctx.quadraticCurveTo(len * 0.5, -wid * 0.12, len * 0.86, 0);
      ctx.strokeStyle = art.shade(fill, -0.35); ctx.lineWidth = 2; ctx.stroke();
    }
    ctx.restore();
  };

  /** sombra elíptica suave no chão (centro x,y). Sprite em cache = barata. */
  var shadowSprite = null;
  art.shadow = function (ctx, x, y, rx, ry, alpha) {
    if (!shadowSprite) {
      shadowSprite = document.createElement('canvas');
      shadowSprite.width = shadowSprite.height = 64;
      var c = shadowSprite.getContext('2d');
      var g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(20,30,5,0.85)'); g.addColorStop(0.55, 'rgba(20,30,5,0.5)'); g.addColorStop(1, 'rgba(20,30,5,0)');
      c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    }
    var a = ctx.globalAlpha;
    ctx.globalAlpha = a * (alpha === undefined ? 0.4 : alpha);
    ctx.drawImage(shadowSprite, x - rx, y - ry, rx * 2, ry * 2);
    ctx.globalAlpha = a;
  };

  /* ================= rostos ================= */
  /**
   * Olho fofo. opts: { lookX, lookY (-1..1), blink (0 aberto..1 fechado), pupil (fração 0..1, padrão 0.52),
   *  sclera, iris (cor opcional), lw, angry (0..1 corta topo), sad (0..1), highlight (bool, padrão true) }
   */
  art.eye = function (ctx, x, y, r, o) {
    o = o || {};
    var blink = o.blink || 0;
    var ry = r * (1 - blink * 0.92);
    var lw = o.lw === undefined ? Math.max(2, r * 0.22) : o.lw;
    ctx.beginPath(); ctx.ellipse(x, y, r * 0.9, Math.max(0.5, ry), 0, 0, PI2);
    finish(ctx, o.sclera || art.PAL.eyeWhite, lw);
    if (blink > 0.85) return;
    ctx.save();
    ctx.beginPath(); ctx.ellipse(x, y, r * 0.9, Math.max(0.5, ry), 0, 0, PI2); ctx.clip();
    var pr = r * (o.pupil || 0.52);
    var px = x + (o.lookX || 0) * r * 0.32, py = y + (o.lookY || 0) * r * 0.32;
    if (o.iris) art.circle(ctx, px, py, pr * 1.35, o.iris, 0);
    art.circle(ctx, px, py, pr, o.pupilColor || art.PAL.pupil, 0);
    if (o.highlight !== false) {
      art.circle(ctx, px - pr * 0.35, py - pr * 0.4, pr * 0.42, '#ffffff', 0);
      art.circle(ctx, px + pr * 0.4, py + pr * 0.35, pr * 0.18, 'rgba(255,255,255,0.85)', 0);
    }
    // pálpebra raivosa / triste: corta o topo com a cor da pele
    if (o.angry || o.sad) {
      ctx.fillStyle = o.lid || '#000';
      ctx.beginPath();
      var k = (o.angry || o.sad) * r * 1.2, dir = o.angry ? 1 : -1, side = o.side || 1;
      ctx.moveTo(x - r, y - r - 1);
      ctx.lineTo(x + r, y - r - 1);
      ctx.lineTo(x + r, y - r + (dir * side > 0 ? k : k * 0.2));
      ctx.lineTo(x - r, y - r + (dir * side > 0 ? k * 0.2 : k));
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    if (blink > 0.01) { // linha da pálpebra
      ctx.beginPath(); ctx.ellipse(x, y, r * 0.9, Math.max(0.5, ry), 0, 0, PI2);
      ctx.lineWidth = lw; ctx.strokeStyle = OUT; ctx.stroke();
    }
  };
  /** sobrancelha: linha grossa centrada em (x,y), largura w, inclinação ang (rad) */
  art.brow = function (ctx, x, y, w, ang, lw, color) {
    var dx = Math.cos(ang) * w / 2, dy = Math.sin(ang) * w / 2;
    ctx.beginPath(); ctx.moveTo(x - dx, y - dy); ctx.lineTo(x + dx, y + dy);
    ctx.lineCap = 'round'; ctx.strokeStyle = color || OUT; ctx.lineWidth = lw || 4; ctx.stroke();
  };
  /**
   * Boca. kind: 'smile' | 'grin' | 'open' | 'o' | 'frown' | 'flat' | 'zombie'
   * open (0..1) controla abertura para 'open'/'zombie'.
   */
  art.mouth = function (ctx, x, y, w, kind, open) {
    open = open === undefined ? 1 : open;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    switch (kind) {
      case 'smile':
        ctx.beginPath(); ctx.arc(x, y - w * 0.35, w * 0.5, 0.25 * Math.PI, 0.75 * Math.PI);
        ctx.strokeStyle = OUT; ctx.lineWidth = Math.max(2.5, w * 0.16); ctx.stroke(); break;
      case 'frown':
        ctx.beginPath(); ctx.arc(x, y + w * 0.45, w * 0.5, 1.25 * Math.PI, 1.75 * Math.PI);
        ctx.strokeStyle = OUT; ctx.lineWidth = Math.max(2.5, w * 0.16); ctx.stroke(); break;
      case 'flat':
        ctx.beginPath(); ctx.moveTo(x - w / 2, y); ctx.lineTo(x + w / 2, y);
        ctx.strokeStyle = OUT; ctx.lineWidth = Math.max(2.5, w * 0.16); ctx.stroke(); break;
      case 'o':
        art.ellipse(ctx, x, y, w * 0.28, w * 0.32 * (0.6 + open * 0.4), '#5a1d1d', Math.max(2, w * 0.12)); break;
      case 'grin':
        ctx.beginPath(); ctx.moveTo(x - w / 2, y); ctx.quadraticCurveTo(x, y + w * 0.75, x + w / 2, y); ctx.closePath();
        finish(ctx, '#5a1d1d', Math.max(2, w * 0.12));
        ctx.save(); ctx.clip();
        ctx.fillStyle = '#fff'; ctx.fillRect(x - w / 2, y - 2, w, w * 0.18);
        ctx.restore();
        break;
      case 'zombie': {
        var h = w * 0.55 * (0.35 + open * 0.65);
        ctx.beginPath();
        ctx.moveTo(x - w / 2, y);
        ctx.quadraticCurveTo(x, y - h * 0.25, x + w / 2, y + 1);
        ctx.quadraticCurveTo(x + w * 0.1, y + h * 1.2, x - w / 2, y);
        ctx.closePath();
        finish(ctx, '#3b1616', Math.max(2, w * 0.1));
        // dente
        ctx.beginPath(); ctx.moveTo(x - w * 0.12, y - 0.5); ctx.lineTo(x + w * 0.05, y); ctx.lineTo(x - w * 0.04, y + w * 0.16); ctx.closePath();
        finish(ctx, '#f3ecc8', 1.5);
        break;
      }
      default: // 'open'
        art.ellipse(ctx, x, y + w * 0.1, w * 0.45, w * 0.35 * open + 1, '#5a1d1d', Math.max(2, w * 0.12));
        if (open > 0.4) art.ellipse(ctx, x, y + w * 0.28 * open, w * 0.25, w * 0.12, '#e86a6a', 0);
    }
  };
  art.blush = function (ctx, x, y, r) { art.ellipse(ctx, x, y, r, r * 0.6, art.PAL.blush, 0); };

  /* ================= enfeites ================= */
  /** estrela de n pontas */
  art.star = function (ctx, x, y, r, fill, lw, n, inner, rot) {
    n = n || 5; inner = inner || 0.5;
    ctx.beginPath();
    for (var i = 0; i < n * 2; i++) {
      var a = (rot || -Math.PI / 2) + i * Math.PI / n, rr = i % 2 ? r * inner : r;
      if (i === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    finish(ctx, fill, lw);
  };
  /** brilho de 4 pontas (sem contorno) */
  art.sparkle = function (ctx, x, y, r, color) {
    ctx.fillStyle = color || '#ffffff';
    ctx.beginPath();
    ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.fill();
  };

  /** gota de orvalho (moeda do jogo). r ≈ 22 no gramado. t = tempo para animar brilho. */
  art.dewDrop = function (ctx, x, y, r, t, glow) {
    t = t || 0;
    if (glow !== false) {
      var ga = 0.35 + 0.15 * Math.sin(t * 4);
      var g0 = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 1.9);
      g0.addColorStop(0, 'rgba(160,255,250,' + ga + ')'); g0.addColorStop(1, 'rgba(160,255,250,0)');
      ctx.fillStyle = g0; ctx.beginPath(); ctx.arc(x, y, r * 1.9, 0, PI2); ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(x, y - r * 1.35);
    ctx.bezierCurveTo(x + r * 0.35, y - r * 0.85, x + r, y - r * 0.35, x + r, y + r * 0.15);
    ctx.arc(x, y + r * 0.15, r, 0, Math.PI, false);
    ctx.bezierCurveTo(x - r, y - r * 0.35, x - r * 0.35, y - r * 0.85, x, y - r * 1.35);
    ctx.closePath();
    var g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.2, r * 0.1, x, y + r * 0.1, r * 1.3);
    g.addColorStop(0, art.PAL.dewLight); g.addColorStop(0.45, art.PAL.dew); g.addColorStop(1, art.PAL.dewDeep);
    finish(ctx, g, Math.max(2, r * 0.13), '#0d5a6e');
    // reflexos
    ctx.beginPath(); ctx.ellipse(x - r * 0.38, y - r * 0.05, r * 0.18, r * 0.36, 0.35, 0, PI2);
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill();
    art.circle(ctx, x + r * 0.35, y + r * 0.5, r * 0.11, 'rgba(255,255,255,0.7)', 0);
    var s = 0.5 + 0.5 * Math.sin(t * 3 + x);
    if (s > 0.6) art.sparkle(ctx, x + r * 0.55, y - r * 0.75, r * 0.5 * (s - 0.4), 'rgba(255,255,255,0.95)');
  };

  /* ================= ícones de UI ================= */
  /**
   * Ícone simples centrado em (x,y), tamanho s (lado da caixa).
   * nomes: pause, play, speed, shovel, restart, home, gear, lock, star, starEmpty, sound, soundOff,
   *        music, musicOff, fullscreen, back, close, check, book, map, trophy, flag, skull, plus
   */
  art.icon = function (ctx, name, x, y, s, color, lw) {
    var c = color || '#fff8e6', h = s / 2;
    lw = lw === undefined ? Math.max(2, s * 0.09) : lw;
    ctx.save(); ctx.translate(x, y);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    switch (name) {
      case 'pause':
        art.rrect(ctx, -h * 0.6, -h * 0.7, h * 0.42, h * 1.4, 3, c, lw);
        art.rrect(ctx, h * 0.18, -h * 0.7, h * 0.42, h * 1.4, 3, c, lw); break;
      case 'play':
        art.poly(ctx, [-h * 0.5, -h * 0.7, h * 0.7, 0, -h * 0.5, h * 0.7], c, lw); break;
      case 'speed':
        art.poly(ctx, [-h * 0.8, -h * 0.6, 0, 0, -h * 0.8, h * 0.6], c, lw);
        art.poly(ctx, [0, -h * 0.6, h * 0.8, 0, 0, h * 0.6], c, lw); break;
      case 'shovel':
        ctx.rotate(-0.7);
        art.rrect(ctx, -h * 0.1, -h * 0.95, h * 0.2, h * 1.1, 3, '#a8733d', lw);
        art.rrect(ctx, -h * 0.32, -h * 1.02, h * 0.64, h * 0.2, 4, '#a8733d', lw);
        ctx.beginPath(); ctx.moveTo(-h * 0.42, h * 0.1); ctx.lineTo(h * 0.42, h * 0.1);
        ctx.lineTo(h * 0.4, h * 0.55); ctx.quadraticCurveTo(0, h * 1.05, -h * 0.4, h * 0.55); ctx.closePath();
        finish(ctx, art.lin(ctx, -h * 0.4, 0, h * 0.4, 0, '#e8eef2', '#9aa6ad'), lw); break;
      case 'restart':
        ctx.beginPath(); ctx.arc(0, 0, h * 0.62, -0.4 * Math.PI, 1.3 * Math.PI);
        ctx.strokeStyle = OUT; ctx.lineWidth = lw + h * 0.28; ctx.stroke();
        ctx.strokeStyle = c; ctx.lineWidth = h * 0.28; ctx.stroke();
        art.poly(ctx, [h * 0.1, -h * 0.95, h * 0.55, -h * 0.62, h * 0.05, -h * 0.3], c, lw); break;
      case 'home':
        art.poly(ctx, [0, -h * 0.85, h * 0.85, -h * 0.05, h * 0.6, -h * 0.05, h * 0.6, h * 0.75, -h * 0.6, h * 0.75, -h * 0.6, -h * 0.05, -h * 0.85, -h * 0.05], c, lw);
        art.rrect(ctx, -h * 0.18, h * 0.2, h * 0.36, h * 0.55, 2, art.shade(c, -0.45), 0); break;
      case 'gear': {
        ctx.beginPath();
        for (var i = 0; i < 16; i++) {
          var a = i * Math.PI / 8, rr = i % 2 ? h * 0.62 : h * 0.88;
          ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath(); finish(ctx, c, lw);
        art.circle(ctx, 0, 0, h * 0.28, art.shade(c, -0.45), lw); break;
      }
      case 'lock':
        ctx.beginPath(); ctx.arc(0, -h * 0.2, h * 0.38, Math.PI, 0);
        ctx.strokeStyle = OUT; ctx.lineWidth = h * 0.22 + lw * 2; ctx.stroke();
        ctx.strokeStyle = '#c9ced4'; ctx.lineWidth = h * 0.22; ctx.stroke();
        art.rrect(ctx, -h * 0.62, -h * 0.2, h * 1.24, h * 0.95, h * 0.15, art.lin(ctx, 0, -h * 0.2, 0, h * 0.75, '#ffd24a', '#d79a16'), lw);
        art.circle(ctx, 0, h * 0.2, h * 0.12, OUT, 0); break;
      case 'star':
        art.star(ctx, 0, h * 0.05, h * 0.95, art.lin(ctx, 0, -h, 0, h, '#fff27a', '#ffb01e'), lw); break;
      case 'starEmpty':
        art.star(ctx, 0, h * 0.05, h * 0.95, 'rgba(40,30,10,0.55)', lw); break;
      case 'sound': case 'soundOff':
        art.poly(ctx, [-h * 0.75, -h * 0.3, -h * 0.35, -h * 0.3, h * 0.1, -h * 0.75, h * 0.1, h * 0.75, -h * 0.35, h * 0.3, -h * 0.75, h * 0.3], c, lw);
        if (name === 'sound') {
          ctx.strokeStyle = c; ctx.lineWidth = lw * 1.2;
          ctx.beginPath(); ctx.arc(h * 0.15, 0, h * 0.45, -0.9, 0.9); ctx.stroke();
          ctx.beginPath(); ctx.arc(h * 0.15, 0, h * 0.75, -0.9, 0.9); ctx.stroke();
        } else {
          ctx.strokeStyle = '#e8473a'; ctx.lineWidth = lw * 1.5;
          ctx.beginPath(); ctx.moveTo(h * 0.3, -h * 0.4); ctx.lineTo(h * 0.85, h * 0.4); ctx.moveTo(h * 0.85, -h * 0.4); ctx.lineTo(h * 0.3, h * 0.4); ctx.stroke();
        }
        break;
      case 'music': case 'musicOff':
        art.ellipse(ctx, -h * 0.4, h * 0.5, h * 0.3, h * 0.24, c, lw, -0.4);
        art.ellipse(ctx, h * 0.45, h * 0.35, h * 0.3, h * 0.24, c, lw, -0.4);
        ctx.strokeStyle = OUT; ctx.lineWidth = lw * 2.2;
        ctx.beginPath(); ctx.moveTo(-h * 0.13, h * 0.45); ctx.lineTo(-h * 0.13, -h * 0.65); ctx.lineTo(h * 0.72, -h * 0.85); ctx.lineTo(h * 0.72, h * 0.3); ctx.stroke();
        ctx.strokeStyle = c; ctx.lineWidth = lw;
        ctx.stroke();
        if (name === 'musicOff') {
          ctx.strokeStyle = '#e8473a'; ctx.lineWidth = lw * 1.5;
          ctx.beginPath(); ctx.moveTo(-h * 0.8, -h * 0.8); ctx.lineTo(h * 0.8, h * 0.8); ctx.stroke();
        }
        break;
      case 'fullscreen':
        ctx.strokeStyle = OUT; ctx.lineWidth = lw * 2.4;
        var fs = function () {
          ctx.beginPath();
          ctx.moveTo(-h * 0.8, -h * 0.3); ctx.lineTo(-h * 0.8, -h * 0.8); ctx.lineTo(-h * 0.3, -h * 0.8);
          ctx.moveTo(h * 0.3, -h * 0.8); ctx.lineTo(h * 0.8, -h * 0.8); ctx.lineTo(h * 0.8, -h * 0.3);
          ctx.moveTo(h * 0.8, h * 0.3); ctx.lineTo(h * 0.8, h * 0.8); ctx.lineTo(h * 0.3, h * 0.8);
          ctx.moveTo(-h * 0.3, h * 0.8); ctx.lineTo(-h * 0.8, h * 0.8); ctx.lineTo(-h * 0.8, h * 0.3);
          ctx.stroke();
        };
        fs(); ctx.strokeStyle = c; ctx.lineWidth = lw; fs(); break;
      case 'back':
        art.poly(ctx, [-h * 0.85, 0, -h * 0.1, -h * 0.75, -h * 0.1, -h * 0.32, h * 0.8, -h * 0.32, h * 0.8, h * 0.32, -h * 0.1, h * 0.32, -h * 0.1, h * 0.75], c, lw); break;
      case 'close':
        ctx.strokeStyle = OUT; ctx.lineWidth = h * 0.35 + lw * 2;
        ctx.beginPath(); ctx.moveTo(-h * 0.55, -h * 0.55); ctx.lineTo(h * 0.55, h * 0.55); ctx.moveTo(h * 0.55, -h * 0.55); ctx.lineTo(-h * 0.55, h * 0.55); ctx.stroke();
        ctx.strokeStyle = c; ctx.lineWidth = h * 0.35; ctx.stroke(); break;
      case 'check':
        ctx.strokeStyle = OUT; ctx.lineWidth = h * 0.35 + lw * 2;
        ctx.beginPath(); ctx.moveTo(-h * 0.65, 0); ctx.lineTo(-h * 0.15, h * 0.5); ctx.lineTo(h * 0.7, -h * 0.55); ctx.stroke();
        ctx.strokeStyle = c; ctx.lineWidth = h * 0.35; ctx.stroke(); break;
      case 'book':
        art.rrect(ctx, -h * 0.8, -h * 0.7, h * 0.8, h * 1.4, 4, '#4d9be0', lw);
        art.rrect(ctx, 0, -h * 0.7, h * 0.8, h * 1.4, 4, '#3b86c9', lw);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-h * 0.6, -h * 0.35); ctx.lineTo(-h * 0.2, -h * 0.35); ctx.moveTo(-h * 0.6, -h * 0.05); ctx.lineTo(-h * 0.2, -h * 0.05); ctx.stroke(); break;
      case 'map':
        art.poly(ctx, [-h * 0.85, -h * 0.6, -h * 0.3, -h * 0.8, h * 0.3, -h * 0.6, h * 0.85, -h * 0.8, h * 0.85, h * 0.6, h * 0.3, h * 0.8, -h * 0.3, h * 0.6, -h * 0.85, h * 0.8], '#f3e2b0', lw);
        ctx.strokeStyle = '#d24a3a'; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(-h * 0.6, h * 0.4); ctx.quadraticCurveTo(0, -h * 0.6, h * 0.55, h * 0.1); ctx.stroke(); ctx.setLineDash([]); break;
      case 'trophy':
        art.rrect(ctx, -h * 0.35, h * 0.55, h * 0.7, h * 0.3, 3, '#a8733d', lw);
        ctx.beginPath(); ctx.moveTo(-h * 0.7, -h * 0.8); ctx.lineTo(h * 0.7, -h * 0.8); ctx.quadraticCurveTo(h * 0.65, h * 0.25, 0, h * 0.3);
        ctx.quadraticCurveTo(-h * 0.65, h * 0.25, -h * 0.7, -h * 0.8); ctx.closePath();
        finish(ctx, art.lin(ctx, -h, 0, h, 0, '#ffe46a', '#e0a114'), lw);
        art.rrect(ctx, -h * 0.1, h * 0.25, h * 0.2, h * 0.35, 2, '#e0a114', lw); break;
      case 'flag':
        art.stroke2(ctx, function (k) { k.moveTo(-h * 0.5, h * 0.9); k.lineTo(-h * 0.5, -h * 0.85); }, h * 0.12, '#7a4a22', lw * 0.8);
        art.poly(ctx, [-h * 0.45, -h * 0.85, h * 0.75, -h * 0.55, -h * 0.45, -h * 0.15], c === '#fff8e6' ? '#e8473a' : c, lw); break;
      case 'skull':
        art.ellipse(ctx, 0, -h * 0.15, h * 0.7, h * 0.62, c, lw);
        art.rrect(ctx, -h * 0.35, h * 0.25, h * 0.7, h * 0.45, 4, c, lw);
        art.circle(ctx, -h * 0.27, -h * 0.12, h * 0.17, OUT, 0); art.circle(ctx, h * 0.27, -h * 0.12, h * 0.17, OUT, 0); break;
      case 'plus':
        ctx.strokeStyle = OUT; ctx.lineWidth = h * 0.35 + lw * 2;
        ctx.beginPath(); ctx.moveTo(-h * 0.6, 0); ctx.lineTo(h * 0.6, 0); ctx.moveTo(0, -h * 0.6); ctx.lineTo(0, h * 0.6); ctx.stroke();
        ctx.strokeStyle = c; ctx.lineWidth = h * 0.35; ctx.stroke(); break;
      default:
        art.circle(ctx, 0, 0, h * 0.6, c, lw);
    }
    ctx.restore();
  };

  /* ================= cache de sprites e tinta ================= */
  var cache = {};
  /**
   * Desenha (com cache em canvas offscreen na resolução real) algo estático.
   * key: string única; (x,y): canto sup. esq. lógico onde desenhar; w,h: tamanho lógico;
   * drawFn(c) desenha em coordenadas locais 0..w, 0..h. Cache limpo automaticamente ao redimensionar.
   */
  art.drawCached = function (ctx, key, x, y, w, h, drawFn) {
    var s = HB.engine ? HB.engine.renderScale : 1;
    var e = cache[key];
    if (!e || e.s !== s) {
      var cv = e ? e.cv : document.createElement('canvas');
      cv.width = Math.max(1, Math.ceil(w * s)); cv.height = Math.max(1, Math.ceil(h * s));
      var c = cv.getContext('2d');
      c.setTransform(s, 0, 0, s, 0, 0);
      c.clearRect(0, 0, w, h);
      try { drawFn(c); } catch (err) { console.error('art.drawCached(' + key + ')', err); }
      e = cache[key] = { cv: cv, s: s };
    }
    ctx.drawImage(e.cv, 0, 0, e.cv.width, e.cv.height, x, y, w, h);
  };
  art.clearCache = function (prefix) {
    for (var k in cache) if (!prefix || k.indexOf(prefix) === 0) delete cache[k];
  };

  /* Pool de canvases auxiliares: cada chamada no mesmo quadro usa um canvas diferente. Reusar um único
   * canvas logo depois de desenhá-lo no principal força o navegador a sincronizar/copiar (muito caro em
   * GPU de celular quando vários zumbis piscam ao mesmo tempo). */
  var SCRATCH_N = 12, scratchPool = [], scratchI = 0;
  /**
   * Desenha drawFn(ctx2) num canvas auxiliar e aplica tintas (ex.: flash branco, lentidão azul)
   * só sobre os pixels desenhados (source-atop). bounds em coords locais do ctx atual.
   * tints: array de [cor, alpha]. Usado pelo core para flash/lento/queimado.
   * holder (opcional): objeto da entidade que guarda o próprio canvas. Com holder.reuse = true e o mesmo
   * tamanho/escala, reaproveita o desenho anterior (só um drawImage) — o core usa isso para atualizar
   * entidades tingidas a cada 2–3 quadros quando há muitas ao mesmo tempo.
   */
  art.tinted = function (ctx, bx, by, bw, bh, tints, drawFn, holder) {
    var s = 1;
    if (ctx.getTransform) { var m = ctx.getTransform(); s = Math.sqrt(m.a * m.a + m.b * m.b); }
    else if (HB.engine) s = HB.engine.renderScale;
    s = Math.min(s, 4);
    var w = Math.ceil(bw * s), h = Math.ceil(bh * s);
    var slot;
    if (holder) {
      if (holder.reuse && holder.cv && Math.abs(holder.s - s) < s * 0.08 && holder.bx === bx && holder.by === by && holder.bw === bw && holder.bh === bh) {
        ctx.drawImage(holder.cv, 0, 0, holder.w, holder.h, bx, by, holder.w / holder.s, holder.h / holder.s);
        return;
      }
      if (!holder.cv) { holder.cv = document.createElement('canvas'); holder.c = holder.cv.getContext('2d'); }
      holder.w = w; holder.h = h; holder.s = s; holder.bx = bx; holder.by = by; holder.bw = bw; holder.bh = bh;
      slot = holder;
    } else {
      slot = scratchPool[scratchI];
      if (!slot) { var cv0 = document.createElement('canvas'); slot = scratchPool[scratchI] = { cv: cv0, c: cv0.getContext('2d') }; }
      scratchI = (scratchI + 1) % SCRATCH_N;
    }
    var scratch = slot.cv, sctx = slot.c;
    if (scratch.width < w) scratch.width = w;
    if (scratch.height < h) scratch.height = h;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalAlpha = 1; sctx.globalCompositeOperation = 'source-over';
    sctx.clearRect(0, 0, w + 2, h + 2);
    sctx.setTransform(s, 0, 0, s, -bx * s, -by * s);
    try { drawFn(sctx); } catch (err) { console.error('art.tinted', err); }
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalCompositeOperation = 'source-atop';
    for (var i = 0; i < tints.length; i++) {
      if (tints[i][1] <= 0) continue;
      sctx.globalAlpha = tints[i][1]; sctx.fillStyle = tints[i][0];
      sctx.fillRect(0, 0, w, h);
    }
    sctx.globalAlpha = 1; sctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(scratch, 0, 0, w, h, bx, by, w / s, h / s);
  };
})();
