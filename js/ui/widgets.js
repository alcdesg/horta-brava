/* Horta Brava — widgets.js [core]
 * HB.ui: texto com contorno, painéis, botões e toggles desenhados no canvas.
 *
 * Uso típico numa cena:
 *   this.buttons = [ new HB.ui.Button({x:540,y:400,w:200,h:80,label:'Jogar',style:'green',onClick:fn}) ];
 *   draw:        HB.ui.drawAll(ctx, this.buttons);
 *   pointerdown: if (HB.ui.handle(this.buttons, 'pointerdown', p)) return;   (idem pointermove/pointerup)
 */
(function () {
  'use strict';
  var HB = window.HB, CFG = HB.CFG, art = HB.art;
  var OUT = CFG.OUTLINE;

  var ui = HB.ui = {};

  ui.font = function (size, weight) { return (weight || 900) + ' ' + Math.round(size) + 'px ' + CFG.FONT; };

  /**
   * Texto com contorno grosso. opts: { size=28, color, stroke (cor do contorno; false = sem),
   *  lw, align='center', baseline='middle', weight=900, shadow=true, maxWidth, alpha }
   */
  ui.text = function (ctx, str, x, y, o) {
    o = o || {};
    var size = o.size || 28;
    ctx.font = ui.font(size, o.weight);
    ctx.textAlign = o.align || 'center';
    ctx.textBaseline = o.baseline || 'middle';
    ctx.lineJoin = 'round';
    var mw = o.maxWidth;
    if (mw) { var w = ctx.measureText(str).width; if (w > mw) { size = size * mw / w; ctx.font = ui.font(size, o.weight); } }
    var lw = o.lw === undefined ? Math.max(3, size * 0.2) : o.lw;
    var stroke = o.stroke === undefined ? OUT : o.stroke;
    if (o.shadow !== false && stroke) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      if (lw > 0) { ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = lw; ctx.strokeText(str, x, y + size * 0.09); }
      ctx.fillText(str, x, y + size * 0.09);
    }
    if (stroke && lw > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.strokeText(str, x, y); }
    ctx.fillStyle = o.color || art.PAL.text;
    ctx.fillText(str, x, y);
    return size;
  };

  /** quebra texto em linhas que cabem em maxW */
  ui.wrap = function (ctx, str, maxW, size, weight) {
    ctx.font = ui.font(size, weight);
    var out = [];
    String(str).split('\n').forEach(function (para) {
      var words = para.split(' '), line = '';
      for (var i = 0; i < words.length; i++) {
        var test = line ? line + ' ' + words[i] : words[i];
        if (ctx.measureText(test).width > maxW && line) { out.push(line); line = words[i]; }
        else line = test;
      }
      out.push(line);
    });
    return out;
  };
  /** bloco de texto com quebra automática. opts como ui.text + lineH. Retorna altura usada. */
  ui.textBlock = function (ctx, str, x, y, maxW, o) {
    o = o || {};
    var size = o.size || 22, lh = o.lineH || size * 1.25;
    var lines = ui.wrap(ctx, str, maxW, size, o.weight || 700);
    var oo = {}; for (var k in o) oo[k] = o[k];
    oo.size = size; oo.weight = o.weight || 700; oo.baseline = 'top';
    for (var i = 0; i < lines.length; i++) ui.text(ctx, lines[i], x, y + i * lh, oo);
    return lines.length * lh;
  };

  /* ---------------- painéis ---------------- */
  var PANEL = {
    wood: ['#c8874a', '#9a5f2c', '#6b3f1a'],
    paper: ['#fff6dc', '#f1dfae', '#c9a66a'],
    dark: ['rgba(30,36,22,0.92)', 'rgba(18,22,12,0.92)', '#0d1008'],
    green: ['#79c94f', '#3f8f2b', '#24561a'],
    blue: ['#6cc6ee', '#2f86c4', '#1d4f7a'],
    stone: ['#a9aeb4', '#7b8188', '#4a4f55']
  };
  ui.PANEL = PANEL;
  /** painel arredondado. opts: { style:'wood'|'paper'|'dark'|'green'|'blue'|'stone', r=18, lw=4, shadow=true } */
  ui.panel = function (ctx, x, y, w, h, o) {
    o = o || {};
    var p = PANEL[o.style || 'wood'] || PANEL.wood, r = o.r === undefined ? 18 : o.r, lw = o.lw === undefined ? 4 : o.lw;
    if (o.shadow !== false) { ctx.fillStyle = 'rgba(0,0,0,0.3)'; art.rrectPath(ctx, x + 3, y + 7, w, h, r); ctx.fill(); }
    art.rrect(ctx, x, y, w, h, r, art.lin(ctx, 0, y, 0, y + h, p[0], p[1]), lw);
    // brilho interno
    ctx.save(); art.rrectPath(ctx, x, y, w, h, r); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 3;
    art.rrectPath(ctx, x + 4, y + 4, w - 8, h - 8, Math.max(2, r - 4)); ctx.stroke();
    if ((o.style || 'wood') === 'wood') { // veios de madeira
      ctx.strokeStyle = 'rgba(80,40,10,0.22)'; ctx.lineWidth = 2;
      for (var yy = y + 22; yy < y + h - 8; yy += 26) {
        ctx.beginPath(); ctx.moveTo(x + 10, yy); ctx.bezierCurveTo(x + w * 0.3, yy - 4, x + w * 0.6, yy + 4, x + w - 10, yy); ctx.stroke();
      }
    }
    ctx.restore();
  };

  /* ---------------- botões ---------------- */
  var BTN = {
    green: ['#9be35f', '#4fae2e', '#2c6e1b'],
    wood: ['#e0a466', '#b06e33', '#6b3f1a'],
    red: ['#ff8a6a', '#e0442e', '#8a2317'],
    blue: ['#8fd8ff', '#3a98d8', '#1d5684'],
    gold: ['#fff07a', '#f2b51e', '#9a6a0a'],
    gray: ['#c9cdd1', '#8d9399', '#4c5156'],
    purple: ['#d6a6ff', '#9255d6', '#4f2a80']
  };
  ui.BTN = BTN;

  /**
   * new HB.ui.Button({ x, y, w, h, label, sub, icon, iconSize, style:'green', size (fonte), r,
   *   onClick(btn), enabled (bool|fn), visible (bool|fn), toggle:{get(), set(v)}, sound:'click', data })
   */
  function Button(o) {
    for (var k in o) this[k] = o[k];
    this.style = this.style || 'green';
    this.pressed = false; this.hover = false; this.anim = 0;
    if (this.r === undefined) this.r = Math.min(18, this.h * 0.3);
  }
  Button.prototype.isEnabled = function () { return typeof this.enabled === 'function' ? this.enabled() : this.enabled !== false; };
  Button.prototype.isVisible = function () { return typeof this.visible === 'function' ? this.visible() : this.visible !== false; };
  /** folga da área de toque: 6 px; no toque cresce até o alvo ter ~46 px CSS (celulares pequenos), máx. 22 */
  Button.prototype.hitPad = function () {
    var pad = 6;
    if (HB.input && HB.input.isTouch && HB.input.isTouch() && HB.engine && HB.engine.cssScale > 0) {
      var want = 46 / HB.engine.cssScale;
      pad = Math.max(6, Math.min(22, (want - Math.min(this.w, this.h)) / 2));
    }
    return pad;
  };
  Button.prototype.contains = function (x, y) {
    var pad = this.hitPad();
    return x >= this.x - pad && x <= this.x + this.w + pad && y >= this.y - pad && y <= this.y + this.h + pad;
  };
  /** distância do ponto ao retângulo do botão (0 = dentro) */
  Button.prototype.distTo = function (x, y) {
    var dx = Math.max(this.x - x, 0, x - this.x - this.w), dy = Math.max(this.y - y, 0, y - this.y - this.h);
    return Math.sqrt(dx * dx + dy * dy);
  };
  Button.prototype.pointer = function (type, p) {
    if (!this.isVisible()) return false;
    var inside = this.contains(p.x, p.y);
    if (type === 'pointerdown') {
      if (inside && this.isEnabled()) { this.pressed = true; return true; }
      if (inside) { if (HB.audio) HB.audio.play('error'); return true; }
      return false;
    }
    if (type === 'pointermove') {
      this.hover = inside && !p.down;
      if (this.pressed) return true;
      return false;
    }
    if (type === 'pointerup') {
      var was = this.pressed; this.pressed = false;
      if (was && inside && !p.cancelled && this.isEnabled()) {
        if (this.toggle) this.toggle.set(!this.toggle.get());
        if (HB.audio && this.sound !== false) HB.audio.play(this.sound || 'click');
        if (this.onClick) this.onClick(this);
        return true;
      }
      return was;
    }
    return false;
  };
  Button.prototype.draw = function (ctx) {
    if (!this.isVisible()) return;
    var en = this.isEnabled();
    var c = BTN[this.style] || BTN.green;
    if (!en) c = BTN.gray;
    var down = this.pressed ? 4 : 0;
    var x = this.x, y = this.y + down, w = this.w, h = this.h, r = this.r;
    // base (profundidade)
    if (!this.pressed) art.rrect(ctx, x, y + 6, w, h, r, c[2], CFG.LINE);
    art.rrect(ctx, x, y, w, h, r, art.lin(ctx, 0, y, 0, y + h, c[0], c[1]), CFG.LINE);
    // brilho superior
    ctx.save(); art.rrectPath(ctx, x, y, w, h, r); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    art.rrectPath(ctx, x + 5, y + 4, w - 10, h * 0.38, r * 0.7); ctx.fill();
    if (this.hover && en) { ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x, y, w, h); }
    ctx.restore();
    var cx = x + w / 2, cy = y + h / 2;
    var size = this.size || Math.min(34, h * 0.42);
    if (this.toggle) {
      var on = !!this.toggle.get();
      var bx = x + w - h * 0.5 - 6;
      art.rrect(ctx, bx - h * 0.28, cy - h * 0.28, h * 0.56, h * 0.56, 8, on ? '#fff8e6' : 'rgba(0,0,0,0.25)', CFG.LINE);
      if (on) art.icon(ctx, 'check', bx, cy, h * 0.42, '#4fae2e', 2);
      ui.text(ctx, this.label || '', x + 18, cy, { size: size, align: 'left', maxWidth: w - h - 30 });
      return;
    }
    if (this.icon && this.label) {
      var is = this.iconSize || h * 0.55;
      art.icon(ctx, this.icon, x + 14 + is / 2, cy, is);
      ui.text(ctx, this.label, cx + is / 2 + 4, this.sub ? cy - size * 0.3 : cy, { size: size, maxWidth: w - is - 36 });
    } else if (this.icon) {
      art.icon(ctx, this.icon, cx, cy, this.iconSize || Math.min(w, h) * 0.58);
    } else {
      ui.text(ctx, this.label || '', cx, this.sub ? cy - size * 0.3 : cy, { size: size, maxWidth: w - 24 });
    }
    if (this.sub) ui.text(ctx, this.sub, this.icon ? cx + (this.iconSize || h * 0.55) / 2 + 4 : cx, cy + size * 0.55, { size: size * 0.55, weight: 700, maxWidth: w - 24 });
  };
  ui.Button = Button;

  /** distribui evento aos botões (do último para o primeiro). Retorna true se algum consumiu. */
  ui.handle = function (buttons, type, p) {
    var used = false;
    if (type === 'pointerdown') {
      // com as áreas de toque ampliadas, dois botões vizinhos podem conter o ponto: vence o mais próximo
      var best = null, bd = Infinity;
      for (var k = buttons.length - 1; k >= 0; k--) {
        var b = buttons[k];
        if (!b.isVisible() || !b.contains(p.x, p.y)) continue;
        var d = b.distTo(p.x, p.y);
        if (d < bd) { bd = d; best = b; }
      }
      return best ? best.pointer(type, p) : false;
    }
    for (var i = buttons.length - 1; i >= 0; i--) {
      if (buttons[i].pointer(type, p)) { used = true; if (type !== 'pointermove') { if (type === 'pointerup') { for (var j = 0; j < buttons.length; j++) buttons[j].pressed = false; } break; } }
    }
    return used;
  };
  ui.drawAll = function (ctx, buttons) { for (var i = 0; i < buttons.length; i++) buttons[i].draw(ctx); };

  /** escurece a tela inteira */
  ui.dim = function (ctx, alpha) { ctx.fillStyle = 'rgba(8,12,4,' + (alpha === undefined ? 0.55 : alpha) + ')'; ctx.fillRect(0, 0, CFG.W, CFG.H); };

  /** estrelas (n de total) centradas em x,y */
  ui.stars = function (ctx, x, y, n, total, size) {
    total = total || 3; size = size || 40;
    for (var i = 0; i < total; i++) art.icon(ctx, i < n ? 'star' : 'starEmpty', x + (i - (total - 1) / 2) * size * 1.05, y, size);
  };
})();
