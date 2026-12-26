/* Horta Brava — scenes.js [ui]  (VERSÃO PROVISÓRIA DO CORE: título → lista de fases → batalha → resultado)
 * O especialista de UI reescreve com: título, mapa de fases, escolha de sementes, almanaque,
 * configurações, vitória/derrota. Contrato de cenas em docs/ARCHITECTURE.md §4.
 */
(function () {
  'use strict';
  var HB = window.HB, CFG = HB.CFG, ui = HB.ui, art = HB.art, U = HB.util;

  /** inicia uma fase respeitando a escolha de sementes (se a cena existir) */
  HB.startLevel = function (levelId) {
    var lv = HB.LEVELS[levelId];
    if (!lv) return;
    if (lv.choosePlants && HB.scenes.seeds) HB.engine.go('seeds', { levelId: levelId });
    else HB.engine.go('battle', { levelId: levelId });
  };

  function backdrop(ctx, theme, dim) {
    art.drawCached(ctx, 'menu-bg:' + theme, 0, 0, CFG.W, CFG.H, function (c) { HB.drawScenery(c, theme, [true, true, true, true, true]); });
    if (dim) ui.dim(ctx, dim);
  }

  /* ---------------- Título ---------------- */
  HB.scenes.title = {
    enter: function () {
      var self = this;
      this.t = 0;
      if (HB.audio) HB.audio.music('menu');
      this.buttons = [
        new ui.Button({ x: 490, y: 430, w: 300, h: 92, label: 'Jogar', style: 'green', size: 44, onClick: function () { HB.engine.go('map'); } }),
        new ui.Button({ x: 1180, y: 24, w: 76, h: 76, icon: 'fullscreen', style: 'wood', visible: function () { return HB.engine.canFullscreen(); }, onClick: function () { HB.engine.toggleFullscreen(); } })
      ];
    },
    update: function (dt) { this.t += dt; },
    draw: function (ctx) {
      var t = this.t;
      backdrop(ctx, 'day', 0);
      ctx.fillStyle = art.lin(ctx, 0, 0, 0, CFG.H, 'rgba(10,30,5,0.1)', 'rgba(10,30,5,0.55)'); ctx.fillRect(0, 0, CFG.W, CFG.H);
      var pl = ['orvalheira', 'milho', 'coco'];
      for (var i = 0; i < pl.length; i++) if (HB.PLANTS[pl[i]]) HB.drawPlantPreview(ctx, HB.PLANTS[pl[i]], 300 + i * 120, 660, 1.1);
      if (HB.ZOMBIES.comum) HB.drawZombiePreview(ctx, HB.ZOMBIES.comum, 900 + Math.sin(t) * 6, 670, 1.1);
      if (HB.ZOMBIES.capacete) HB.drawZombiePreview(ctx, HB.ZOMBIES.capacete, 1040, 650, 1.0);
      ctx.save(); ctx.translate(CFG.W / 2, 210 + Math.sin(t * 2) * 5); ctx.rotate(Math.sin(t * 1.3) * 0.015);
      ui.text(ctx, 'Horta', -10, -60, { size: 120, color: '#9be35f', lw: 16 });
      ui.text(ctx, 'Brava', 30, 60, { size: 120, color: '#ffd23a', lw: 16 });
      ctx.restore();
      ui.text(ctx, 'Defenda seu quintal dos zumbis!', CFG.W / 2, 380, { size: 30 });
      ui.drawAll(ctx, this.buttons);
      ui.text(ctx, 'v' + HB.VERSION, 1240, 700, { size: 16, weight: 700, color: 'rgba(255,255,255,0.7)', stroke: false });
    },
    pointerdown: function (p) { ui.handle(this.buttons, 'pointerdown', p); },
    pointermove: function (p) { ui.handle(this.buttons, 'pointermove', p); },
    pointerup: function (p) { ui.handle(this.buttons, 'pointerup', p); },
    key: function (k) { if (k === 'Enter' || k === ' ') HB.engine.go('map'); }
  };

  /* ---------------- Lista de fases (mapa provisório) ---------------- */
  HB.scenes.map = {
    enter: function () {
      var self = this;
      if (HB.audio) HB.audio.music('menu');
      this.buttons = [new ui.Button({ x: 24, y: 24, w: 76, h: 76, icon: 'back', style: 'wood', onClick: function () { HB.engine.go('title'); } })];
      var order = HB.LEVEL_ORDER || Object.keys(HB.LEVELS);
      order.forEach(function (id, i) {
        var lv = HB.LEVELS[id];
        var unlocked = HB.save.isLevelUnlocked(id);
        var b = new ui.Button({ x: 160 + (i % 6) * 165, y: 200 + Math.floor(i / 6) * 170, w: 140, h: 140, label: id, size: 40,
          style: unlocked ? 'green' : 'gray', enabled: unlocked, data: lv, onClick: function () { HB.startLevel(id); } });
        self.buttons.push(b);
      });
    },
    draw: function (ctx) {
      backdrop(ctx, 'day', 0.45);
      ui.text(ctx, 'Escolha a fase', CFG.W / 2, 90, { size: 60 });
      ui.drawAll(ctx, this.buttons);
      for (var i = 1; i < this.buttons.length; i++) {
        var b = this.buttons[i], id = b.label;
        if (!b.isEnabled()) art.icon(ctx, 'lock', b.x + b.w / 2, b.y + b.h - 28, 34);
        else ui.stars(ctx, b.x + b.w / 2, b.y + b.h - 26, HB.save.levelStars(id), 3, 30);
        if (b.data && b.data.title) ui.text(ctx, b.data.title, b.x + b.w / 2, b.y + b.h + 24, { size: 18, maxWidth: 160 });
      }
    },
    pointerdown: function (p) { ui.handle(this.buttons, 'pointerdown', p); },
    pointermove: function (p) { ui.handle(this.buttons, 'pointermove', p); },
    pointerup: function (p) { ui.handle(this.buttons, 'pointerup', p); },
    key: function (k) { if (k === 'Escape') HB.engine.go('title'); }
  };

  /* ---------------- Resultado (vitória / derrota) ---------------- */
  HB.scenes.result = {
    enter: function (r) {
      var self = this;
      this.r = r; this.t = 0;
      var order = HB.LEVEL_ORDER || [];
      var next = order[order.indexOf(r.levelId) + 1];
      this.buttons = [];
      if (r.won) {
        if (next) this.buttons.push(new ui.Button({ x: 470, y: 560, w: 340, h: 84, label: 'Próxima fase', style: 'green', size: 34, onClick: function () { HB.startLevel(next); } }));
        else this.buttons.push(new ui.Button({ x: 470, y: 560, w: 340, h: 84, label: 'Continuar', style: 'green', size: 34, onClick: function () { HB.engine.go('map'); } }));
      } else {
        this.buttons.push(new ui.Button({ x: 470, y: 560, w: 340, h: 84, label: 'Tentar de novo', style: 'green', size: 34, onClick: function () { HB.engine.go('battle', { levelId: r.levelId, plants: r.plants }); } }));
      }
      this.buttons.push(new ui.Button({ x: 24, y: 24, w: 76, h: 76, icon: 'map', style: 'wood', onClick: function () { HB.engine.go('map'); } }));
    },
    update: function (dt) { this.t += dt; },
    draw: function (ctx) {
      var r = this.r, t = this.t;
      if (HB.game && HB.game.levelId === r.levelId) HB.game.draw(ctx, { backdrop: true }); else backdrop(ctx, 'day', 0);
      ui.dim(ctx, 0.6);
      if (r.won) {
        ui.text(ctx, 'Vitória!', CFG.W / 2, 110, { size: 90, color: '#ffd23a', lw: 14 });
        ui.stars(ctx, CFG.W / 2, 210, r.stars, 3, 64);
        if (r.reward && HB.PLANTS[r.reward]) {
          var def = HB.PLANTS[r.reward];
          ctx.save(); ctx.translate(CFG.W / 2, 370);
          ctx.scale(Math.cos(t * 2.5) * 1.6, 1.6);
          HB.drawSeedCard(ctx, def, -37, -50, 74, 100, {});
          ctx.restore();
          ui.text(ctx, (r.newPlant ? 'Nova planta: ' : '') + def.name, CFG.W / 2, 490, { size: 34, color: '#9be35f' });
          if (def.desc) ui.text(ctx, def.desc, CFG.W / 2, 526, { size: 20, weight: 700, maxWidth: 900 });
        } else ui.text(ctx, 'Fase concluída!', CFG.W / 2, 380, { size: 44 });
      } else {
        ui.text(ctx, 'Os zumbis invadiram', CFG.W / 2, 220, { size: 76, color: '#9be35f', lw: 12 });
        ui.text(ctx, 'a horta!', CFG.W / 2, 310, { size: 76, color: '#9be35f', lw: 12 });
        ui.text(ctx, 'Não desista — tente outra estratégia.', CFG.W / 2, 420, { size: 28 });
      }
      ui.drawAll(ctx, this.buttons);
    },
    pointerdown: function (p) { ui.handle(this.buttons, 'pointerdown', p); },
    pointermove: function (p) { ui.handle(this.buttons, 'pointermove', p); },
    pointerup: function (p) { ui.handle(this.buttons, 'pointerup', p); }
  };
})();
