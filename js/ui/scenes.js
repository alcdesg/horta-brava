/* Horta Brava — scenes.js [ui]
 * Cenas de menu: title, map, seeds, almanac, settings, result, credits + HB.startLevel.
 * Contrato de cenas: docs/ARCHITECTURE.md §4. Dados de fases: js/content/levels.js. Notas: docs/notes-levels.md.
 * Tudo desenhado no canvas (1280×720 lógico), alvos de toque ≥ 64 px, textos em pt-BR.
 */
(function () {
  'use strict';
  var HB = window.HB, CFG = HB.CFG, ui = HB.ui, art = HB.art, U = HB.util;
  var W = CFG.W, H = CFG.H, OUT = CFG.OUTLINE;

  /* =====================================================================
   * Utilidades
   * ===================================================================== */
  function sfx(n, o) { if (HB.audio) HB.audio.play(n, o); }
  function music(n) { if (HB.audio) HB.audio.music(n); }
  function P(id) { return HB.PLANTS ? HB.PLANTS[id] : null; }
  function Z(id) { return HB.ZOMBIES ? HB.ZOMBIES[id] : null; }
  function LV(id) { return HB.LEVELS ? HB.LEVELS[id] : null; }
  function prog() { return HB.save.progress(); }
  function worldOf(id) { var ws = HB.WORLDS || []; for (var i = 0; i < ws.length; i++) if (ws[i].id === id) return ws[i]; return ws[0]; }
  function order() { return HB.LEVEL_ORDER || Object.keys(HB.LEVELS || {}); }
  function nextLevelId(id) { var o = order(); var i = o.indexOf(id); return i >= 0 ? o[i + 1] || null : null; }
  function fmtNum(n) { return String(n).replace('.', ','); }
  function fmtTime(s) { s = Math.max(0, Math.round(s || 0)); var m = (s / 60) | 0, r = s % 60; return m + ':' + (r < 10 ? '0' : '') + r; }

  /** ids na ordem canônica + extras que existirem no conteúdo */
  function plantIds() {
    var base = (HB.PLANT_ORDER || []).slice();
    for (var k in (HB.PLANTS || {})) if (base.indexOf(k) < 0) base.push(k);
    return base;
  }
  function zombieIds() {
    var base = (HB.ZOMBIE_ORDER || []).slice();
    for (var k in (HB.ZOMBIES || {})) {
      var d = HB.ZOMBIES[k];
      if (base.indexOf(k) >= 0 || d.hidden) continue;
      if (d.extra && !zombieSeen(k) && !zombieSeen('brutamontes')) continue;   // ex.: mirim (arremessado pelo Brutamontes)
      base.push(k);
    }
    return base.filter(function (id) { return !(Z(id) && Z(id).hidden); });
  }
  function unlockedPlants() {
    return plantIds().filter(function (id) { return P(id) && HB.save.isPlantUnlocked(id); });
  }
  function zombieSeen(id) { var p = prog(); return !!(p.allUnlocked || (p.seenZombies && p.seenZombies[id])); }
  /** fase que dá a planta como prêmio */
  function rewardLevelOf(plantId) {
    if (plantId === 'milho') return null;
    var o = order();
    for (var i = 0; i < o.length; i++) { var l = LV(o[i]); if (l && l.reward === plantId) return o[i]; }
    return null;
  }
  function firstLevelWithZombie(zid) {
    var o = order();
    for (var i = 0; i < o.length; i++) if ((LV(o[i]).zombiesPreview || []).indexOf(zid) >= 0) return o[i];
    return null;
  }
  function totalStars() {
    var c = prog().completed, n = 0;
    order().forEach(function (id) { n += c[id] || 0; });
    return n;
  }
  function worldUnlocked(w) { return !w || !w.levels.length || HB.save.isLevelUnlocked(w.levels[0]); }
  function worldDone(w) { return w && w.levels.length && HB.save.isLevelCompleted(w.levels[w.levels.length - 1]); }
  /** primeira fase liberada e não concluída (ou a última) */
  function frontierLevel() {
    var o = order();
    for (var i = 0; i < o.length; i++) if (HB.save.isLevelUnlocked(o[i]) && !HB.save.isLevelCompleted(o[i])) return o[i];
    return o[o.length - 1];
  }
  function uiSave(key, val) {
    var d = HB.save.get();
    if (!d.ui || typeof d.ui !== 'object') d.ui = {};
    if (val === undefined) return d.ui[key];
    d.ui[key] = val; HB.save.write();
    return val;
  }

  /** inicia uma fase respeitando a escolha de sementes. Filtra plantas inexistentes (conteúdo em produção). */
  HB.startLevel = function (levelId) {
    var lv = LV(levelId);
    if (!lv) { console.warn('[HB] fase inexistente: ' + levelId); return false; }
    if (lv.survival) HB.lastSurvivalBest = prog().survivalBest || 0;
    if (lv.choosePlants && !lv.conveyor && HB.scenes.seeds) { HB.engine.go('seeds', { levelId: levelId }); return true; }
    var plants;
    if (lv.plants) plants = lv.plants.filter(function (id) { return !!P(id); });
    HB.engine.go('battle', { levelId: levelId, plants: plants && plants.length ? plants : undefined });
    return true;
  };

  /* ---------- desenho de entidades animadas (com game = null) ---------- */
  var broken = {}, stubs = {};
  function safeDraw(key, fn) {
    if (broken[key]) return false;
    try { fn(); return true; }
    catch (e) { broken[key] = true; console.warn('[HB] desenho falhou (' + key + '): ' + e.message); return false; }
  }
  /** planta animada (pés em x,y). o: { kick, t } */
  function drawLivePlant(ctx, id, x, y, scale, t, o) {
    var def = P(id);
    if (!def || !def.draw) return false;
    o = o || {};
    var st = stubs['p' + id] || (stubs['p' + id] = HB.makePlantStub(def));
    st.t = 1 + t; st.born = 9; st.kick = o.kick || 0; st.phase = o.phase || 0; st.flash = 0; st.data = st.data || {};
    var ok;
    ctx.save();
    ctx.translate(x, y); ctx.scale(scale, scale);
    if (def.shadow !== false) art.shadow(ctx, 0, 0, (def.shadow && def.shadow[0]) || 34, (def.shadow && def.shadow[1]) || 11);
    if (!def.noBob) { var b = Math.sin(t * 2.4 + (o.phase || 0)); ctx.scale(1 + b * 0.015, 1 - b * 0.025); }
    ok = safeDraw('p:' + id, function () { if (def.preview && o.usePreview) def.preview(ctx, st); else def.draw(ctx, st, null); });
    ctx.restore();
    if (!ok) HB.drawPlantPreview(ctx, def, x, y, scale);
    return true;
  }
  /** zumbi animado andando no lugar (ou parado se walk=0) */
  function drawLiveZombie(ctx, id, x, y, scale, t, o) {
    var def = Z(id);
    if (!def || !def.draw) return false;
    o = o || {};
    var st = stubs['z' + id] || (stubs['z' + id] = HB.makeZombieStub(def));
    var sp = (def.speed || 1) * (o.walk === undefined ? 1 : o.walk);
    st.t = t; st.walkPhase = 0.8 + t * 1.1 * sp; st.state = o.state || 'walk'; st.eatPhase = t * 7; st.flash = o.flash || 0;
    var ok;
    ctx.save();
    ctx.translate(x, y); ctx.scale(scale, scale);
    if (def.shadow !== false) art.shadow(ctx, 0, 0, (def.shadow && def.shadow[0]) || 32, (def.shadow && def.shadow[1]) || 10);
    ok = safeDraw('z:' + id, function () { def.draw(ctx, st, null); });
    ctx.restore();
    if (!ok) HB.drawZombiePreview(ctx, def, x, y, scale);
    return true;
  }
  /** silhueta (cache) de planta/zumbi bloqueado */
  function drawSilhouette(ctx, kind, id, x, y, scale) {
    var def = kind === 'p' ? P(id) : Z(id);
    var b = (def && def.bounds) || (kind === 'p' ? { x: -64, y: -132, w: 128, h: 150 } : { x: -80, y: -196, w: 160, h: 214 });
    if (!def || !def.draw) {
      art.circle(ctx, x, y - b.h * scale * 0.45, 30 * scale + 10, 'rgba(20,24,12,0.55)', 0);
      ui.text(ctx, '?', x, y - b.h * scale * 0.45, { size: 54 * Math.max(0.6, scale), color: '#2a2a1a', stroke: false, shadow: false });
      return;
    }
    art.drawCached(ctx, 'sil:' + kind + id + ':' + scale.toFixed(3), x + b.x * scale, y + b.y * scale, b.w * scale, b.h * scale, function (c) {
      c.save(); c.scale(scale, scale); c.translate(-b.x, -b.y);
      var stub = kind === 'p' ? HB.makePlantStub(def) : HB.makeZombieStub(def);
      try { if (def.preview) def.preview(c, stub); else def.draw(c, stub, null); } catch (e) { }
      c.restore();
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = '#24281c'; c.fillRect(0, 0, b.w * scale, b.h * scale);
      c.globalCompositeOperation = 'source-over';
    });
  }
  function zombiePreview(ctx, id, x, y, scale) {
    var def = Z(id);
    if (def && def.draw) HB.drawZombiePreview(ctx, def, x, y, scale);
    else drawSilhouette(ctx, 'z', id, x, y, scale);
  }

  /* ---------- fundos ---------- */
  function scenery(ctx, theme) {
    art.drawCached(ctx, 'menu-bg:' + theme, 0, 0, W, H, function (c) { HB.drawScenery(c, theme, [true, true, true, true, true]); });
  }
  function vignette(ctx, a) {
    ctx.fillStyle = art.rad(ctx, W / 2, H / 2, 260, 820, 'rgba(0,0,0,0)', 'rgba(0,0,0,' + (a || 0.45) + ')');
    ctx.fillRect(0, 0, W, H);
  }
  /** fundo de "tábua" de jardim usado no almanaque/configurações */
  function gardenBoard(ctx, theme) {
    scenery(ctx, theme || 'day');
    ctx.fillStyle = 'rgba(20,34,10,0.5)'; ctx.fillRect(0, 0, W, H);
    vignette(ctx, 0.5);
  }

  /* ---------- toast / modal / botões ---------- */
  function toast(sc, text, time) { sc.toastObj = { text: text, t: 0, time: time || 2.6 }; }
  function updToast(sc, dt) { if (sc.toastObj) { sc.toastObj.t += dt; if (sc.toastObj.t > sc.toastObj.time) sc.toastObj = null; } }
  function drawToast(ctx, sc, y) {
    var o = sc.toastObj; if (!o) return;
    var a = Math.min(1, o.t * 5, (o.time - o.t) * 3);
    ctx.globalAlpha = Math.max(0, a);
    ctx.font = ui.font(26, 800);
    var tw = Math.min(1100, ctx.measureText(o.text).width + 60);
    var yy = (y || 600) - (1 - Math.min(1, o.t * 5)) * 16;
    ui.panel(ctx, W / 2 - tw / 2, yy - 30, tw, 60, { style: 'dark', r: 16, lw: 3 });
    ui.text(ctx, o.text, W / 2, yy, { size: 26, weight: 800, maxWidth: tw - 30 });
    ctx.globalAlpha = 1;
  }
  function btn(o) { return new ui.Button(o); }
  function backBtn(onClick) { return btn({ x: 20, y: 18, w: 80, h: 80, icon: 'back', style: 'wood', onClick: onClick }); }
  /** encaminha eventos: modal (se aberto) tem prioridade */
  function route(sc, type, p) {
    if (sc.modal) { ui.handle(sc.modal.buttons, type, p); return true; }
    return ui.handle(sc.buttons || [], type, p);
  }
  function stdHandlers(sc) {
    sc.pointerdown = sc.pointerdown || function (p) { route(this, 'pointerdown', p); };
    sc.pointermove = sc.pointermove || function (p) { route(this, 'pointermove', p); };
    sc.pointerup = sc.pointerup || function (p) { route(this, 'pointerup', p); };
    return sc;
  }
  function drawModal(ctx, sc) {
    var m = sc.modal; if (!m) return;
    m.t = (m.t || 0) + 1 / 60;
    ui.dim(ctx, 0.6);
    var s = U.ease.outBack(Math.min(1, m.t / 0.25));
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2);
    ui.panel(ctx, 300, 170, 680, 380, { style: 'wood', r: 26 });
    ui.text(ctx, m.title, W / 2, 232, { size: 42, color: '#fff2c8', maxWidth: 620 });
    ui.textBlock(ctx, m.text, W / 2, 280, 600, { size: 24, align: 'center', color: '#fff8e6' });
    ui.drawAll(ctx, m.buttons);
    ctx.restore();
  }
  /** rosto pequeno de zumbi "?" etc. */
  function plaque(ctx, x, y, w, h, text, o) {
    o = o || {};
    ui.panel(ctx, x, y, w, h, { style: o.style || 'wood', r: o.r || 14, lw: 3 });
    if (text) ui.text(ctx, text, x + w / 2, y + h / 2 + 1, { size: o.size || 24, color: o.color, maxWidth: w - 20 });
  }
  /** raios giratórios (prêmio) */
  function rays(ctx, x, y, r, t, color) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(t * 0.6);
    ctx.fillStyle = color || 'rgba(255,240,150,0.28)';
    for (var i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-r * 0.16, -r); ctx.lineTo(r * 0.16, -r); ctx.closePath(); ctx.fill(); }
    ctx.restore();
    ctx.fillStyle = art.rad(ctx, x, y, 8, r * 0.75, 'rgba(255,250,200,0.75)', 'rgba(255,250,200,0)');
    ctx.beginPath(); ctx.arc(x, y, r * 0.75, 0, 6.3); ctx.fill();
  }
  /** verso do cartão (antes de revelar) */
  function cardBack(ctx, x, y, w, h) {
    var k = w / 74;
    art.rrect(ctx, x, y, w, h, 10 * k, art.lin(ctx, 0, y, 0, y + h, '#79c94f', '#2f7d24'), 3);
    art.rrect(ctx, x + 6 * k, y + 6 * k, w - 12 * k, h - 12 * k, 7 * k, 'rgba(255,255,255,0.12)', 2);
    art.leaf(ctx, x + w / 2 - 2 * k, y + h * 0.62, 26 * k, 10 * k, -2.2, '#b6f27a', 2);
    art.leaf(ctx, x + w / 2 + 2 * k, y + h * 0.62, 26 * k, 10 * k, -0.9, '#9be35f', 2);
    ui.text(ctx, '?', x + w / 2, y + h * 0.34, { size: 34 * k, color: '#fff27a', lw: 5 * k });
  }

  /* ---------- confete (créditos / vitória final) ---------- */
  function Confetti(n) {
    this.p = [];
    for (var i = 0; i < n; i++) this.p.push(this.spawn({}, true));
  }
  Confetti.prototype.spawn = function (o, any) {
    o.x = Math.random() * W; o.y = any ? Math.random() * H : -20;
    o.vy = 60 + Math.random() * 90; o.vx = -30 + Math.random() * 60; o.r = Math.random() * 6.3; o.vr = -4 + Math.random() * 8;
    o.c = ['#ff5a6a', '#ffd84a', '#7bd14a', '#4fb8ff', '#ff9ad0', '#b07aff'][(Math.random() * 6) | 0];
    o.s = 6 + Math.random() * 6;
    return o;
  };
  Confetti.prototype.update = function (dt) {
    for (var i = 0; i < this.p.length; i++) {
      var o = this.p[i]; o.y += o.vy * dt; o.x += o.vx * dt + Math.sin(o.y * 0.02) * 0.6; o.r += o.vr * dt;
      if (o.y > H + 20) this.spawn(o);
    }
  };
  Confetti.prototype.draw = function (ctx) {
    for (var i = 0; i < this.p.length; i++) {
      var o = this.p[i];
      ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(o.r); ctx.scale(1, Math.cos(o.r * 1.7));
      ctx.fillStyle = o.c; ctx.fillRect(-o.s / 2, -o.s / 4, o.s, o.s / 2);
      ctx.restore();
    }
  };

  /* =====================================================================
   * TÍTULO
   * ===================================================================== */
  HB.scenes.title = stdHandlers({
    enter: function () {
      var self = this;
      this.t = 0; this.shots = []; this.shotT = 1.2; this.kick = 0; this.hitT = 0; this.drops = [];
      for (var i = 0; i < 7; i++) this.drops.push({ x: 120 + Math.random() * 1040, y: Math.random() * 720, s: 0.5 + Math.random() * 0.5, v: 18 + Math.random() * 22, ph: Math.random() * 6 });
      music('menu');
      var surv = function () { return HB.isSurvivalUnlocked && HB.isSurvivalUnlocked() && LV(HB.SURVIVAL_ID); };
      this.buttons = [
        btn({ x: 490, y: 430, w: 300, h: 92, label: 'Jogar', icon: 'play', iconSize: 44, style: 'green', size: 46, onClick: function () { HB.engine.go('map'); } }),
        btn({ x: 230, y: 552, w: 300, h: 84, label: 'Sobrevivência', style: 'purple', size: 28, icon: 'trophy', iconSize: 40,
          sub: '', onClick: function () {
            if (surv()) HB.startLevel(HB.SURVIVAL_ID);
            else { sfx('error'); toast(self, 'Termine o Mundo 1 (fase 1-8) para liberar a Sobrevivência!'); }
          } }),
        btn({ x: 550, y: 552, w: 240, h: 84, label: 'Almanaque', icon: 'book', iconSize: 40, style: 'blue', size: 28, onClick: function () { HB.engine.go('almanac', { from: 'title' }); } }),
        btn({ x: 810, y: 552, w: 240, h: 84, label: 'Opções', icon: 'gear', iconSize: 40, style: 'wood', size: 28, onClick: function () { HB.engine.go('settings', { from: 'title' }); } }),
        btn({ x: 1180, y: 20, w: 80, h: 80, icon: 'fullscreen', style: 'wood', visible: function () { return HB.engine.canFullscreen(); }, onClick: function () { HB.engine.toggleFullscreen(); } })
      ];
      this.survBtn = this.buttons[1];
      // conta na nuvem: cartão do jogador (abre "Minha conta") e ranking
      var C = HB.cloud;
      if (C && C.enabled) {
        if (!C.isLoggedIn() || C.needsLogin) { HB.engine.go('login', { reason: C.needsLogin ? 'expired' : undefined }); return; }
        var chip = btn({ x: 16, y: 16, w: 300, h: 84, style: 'wood', onClick: function () { HB.engine.go('account', { from: 'title' }); } });
        chip.draw = function (ctx) { if (HB.accountUI) HB.accountUI.drawPlayerChip(ctx, this.x, this.y + (this.pressed ? 3 : 0), this.w, self.t); };
        this.buttons.push(chip);
        this.buttons.push(btn({ x: HB.engine.canFullscreen() ? 986 : 1080, y: 20, w: 180, h: 80, label: 'Ranking', icon: 'trophy', iconSize: 38, style: 'gold', size: 26,
          onClick: function () { HB.engine.go('ranking', { from: 'title' }); } }));
        if (HB.welcome) { toast(this, HB.welcome, 3); HB.welcome = null; }
      }
    },
    update: function (dt) {
      this.t += dt; updToast(this, dt);
      if (HB.cloud && HB.cloud.enabled && HB.cloud.needsLogin && !HB.engine.transitioning) { HB.engine.go('login', { reason: 'expired' }); return; }
      this.kick = Math.max(0, this.kick - dt * 4); this.hitT = Math.max(0, this.hitT - dt);
      for (var i = 0; i < this.drops.length; i++) { var d = this.drops[i]; d.y += d.v * dt; if (d.y > 760) { d.y = -30; d.x = 120 + Math.random() * 1040; } }
      // o Milho do título atira no zumbi de vez em quando
      this.shotT -= dt;
      if (this.shotT <= 0 && P('milho')) { this.shotT = 2.4; this.kick = 1; this.shots.push({ x: 222, y: 650 }); }
      for (i = this.shots.length - 1; i >= 0; i--) {
        var s = this.shots[i]; s.x += 520 * dt;
        if (s.x > 1090) { this.shots.splice(i, 1); this.hitT = 0.18; }
      }
      var unlocked = HB.isSurvivalUnlocked && HB.isSurvivalUnlocked();
      this.survBtn.style = unlocked ? 'purple' : 'gray';
      this.survBtn.icon = unlocked ? 'trophy' : 'lock';
      this.survBtn.sub = unlocked ? (prog().survivalBest ? 'Recorde: ' + prog().survivalBest + ' ondas' : '') : 'Termine o Mundo 1';
    },
    draw: function (ctx) {
      var t = this.t, i;
      scenery(ctx, 'day');
      ctx.fillStyle = art.lin(ctx, 0, 0, 0, H, 'rgba(10,30,5,0.05)', 'rgba(10,30,5,0.5)'); ctx.fillRect(0, 0, W, H);
      // gotas de orvalho flutuando
      for (i = 0; i < this.drops.length; i++) { var d = this.drops[i]; ctx.globalAlpha = 0.75; art.dewDrop(ctx, d.x + Math.sin(t + d.ph) * 14, d.y, 12 * d.s, t + i, true); }
      ctx.globalAlpha = 1;
      // plantas e zumbis "de bobeira"
      drawLivePlant(ctx, 'coco', 74, 706, 0.9, t, { phase: 1 });
      drawLivePlant(ctx, 'orvalheira', 150, 640, 0.75, t, { phase: 2 });
      drawLivePlant(ctx, 'milho', 190, 708, 0.95, t, { kick: this.kick });
      for (i = 0; i < this.shots.length; i++) { var s = this.shots[i]; ctx.save(); ctx.translate(s.x, s.y); HB.projSprites.corn(ctx, { r: 9 }); ctx.restore(); }
      var zx = 1140 + (this.hitT > 0 ? 6 : 0);
      drawLiveZombie(ctx, 'capacete', 1222, 690, 0.82, t * 0.9, { walk: 0.6 });
      drawLiveZombie(ctx, 'comum', zx, 712, 0.95, t, { walk: 0.8 });
      // logotipo
      this.drawLogo(ctx, t);
      ui.drawAll(ctx, this.buttons);
      drawToast(ctx, this, 680);
      ui.text(ctx, 'v' + HB.VERSION, 1250, 706, { size: 16, weight: 700, color: 'rgba(255,255,255,0.75)', stroke: false, align: 'right' });
    },
    drawLogo: function (ctx, t) {
      var y0 = 188 + Math.sin(t * 1.6) * 4;
      // placa de madeira atrás
      ctx.save(); ctx.translate(W / 2, y0 + 10); ctx.rotate(Math.sin(t * 0.9) * 0.008);
      art.rrect(ctx, -60, 150, 14, 120, 4, '#8a5a2a', 3); art.rrect(ctx, 46, 150, 14, 120, 4, '#8a5a2a', 3);
      ui.panel(ctx, -330, 128, 660, 64, { style: 'wood', r: 18 });
      ui.text(ctx, 'Defenda seu quintal dos zumbis!', 0, 160, { size: 30, color: '#fff2c8' });
      // folhas decorativas
      art.leaf(ctx, -318, -62, 70, 26, -2.6, '#4fae2e'); art.leaf(ctx, -300, -70, 56, 20, -1.9, '#7bd14a');
      art.leaf(ctx, 316, 76, 64, 24, -0.4, '#4fae2e'); art.leaf(ctx, 300, 84, 50, 18, -1.1, '#7bd14a');
      this.word(ctx, 'Horta', -12, -46, 112, '#9be35f', '#3f8f2b', t, 0);
      this.word(ctx, 'Brava', 26, 62, 112, '#ffd23a', '#e0882a', t, 5);
      // gotinha no "a"
      art.dewDrop(ctx, 268, -98 + Math.sin(t * 3) * 5, 18, t, true);
      ctx.restore();
    },
    word: function (ctx, str, cx, cy, size, c1, c2, t, off) {
      ctx.font = ui.font(size, 900);
      var widths = [], total = 0, i;
      for (i = 0; i < str.length; i++) { widths.push(ctx.measureText(str[i]).width - size * 0.02); total += widths[i]; }
      var x = cx - total / 2;
      for (i = 0; i < str.length; i++) {
        var lx = x + widths[i] / 2, ph = t * 3 - (i + off) * 0.55;
        var by = Math.sin(ph) * 6, rot = Math.sin(ph * 0.8) * 0.05;
        ctx.save(); ctx.translate(lx, cy + by); ctx.rotate(rot);
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.font = ui.font(size, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round'; ctx.lineWidth = 22; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.strokeText(str[i], 0, 9);
        ctx.strokeStyle = OUT; ctx.strokeText(str[i], 0, 0);
        ctx.fillStyle = art.lin(ctx, 0, -size * 0.4, 0, size * 0.4, c1, c2); ctx.fillText(str[i], 0, 0);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.save(); ctx.beginPath(); ctx.rect(-size, -size * 0.5, size * 2, size * 0.42); ctx.clip(); ctx.fillText(str[i], 0, 0); ctx.restore();
        ctx.restore();
        x += widths[i];
      }
    },
    key: function (k) { if (k === 'Enter' || k === ' ') HB.engine.go('map'); }
  });

  /* =====================================================================
   * MAPA DE FASES
   * ===================================================================== */
  var NODES8 = [[230, 270], [420, 228], [612, 272], [804, 226], [1010, 290], [935, 468], [700, 500], [460, 470]];
  var NODES6 = [[230, 270], [450, 226], [680, 276], [930, 250], [880, 470], [575, 488]];
  var NODE_R = 50;

  function drawMapBg(c, theme) {
    var T = HB.THEMES[theme] || HB.THEMES.day, r = U.makeRng(theme === 'day' ? 11 : theme === 'night' ? 22 : 33), i;
    c.fillStyle = art.lin(c, 0, 0, 0, 160, T.sky[0], T.sky[1]); c.fillRect(0, 0, W, 170);
    // morros
    c.fillStyle = T.hill; c.beginPath(); c.moveTo(0, 170);
    for (i = 0; i <= 8; i++) c.quadraticCurveTo(i * 160 + 80, 110 + (i % 2) * 30, (i + 1) * 160, 160);
    c.lineTo(W, 200); c.lineTo(0, 200); c.closePath(); c.fill();
    // gramado
    c.fillStyle = art.lin(c, 0, 150, 0, H, T.lawnA, T.lawnB); c.fillRect(0, 150, W, H);
    c.fillStyle = 'rgba(255,255,255,0.05)';
    for (i = 0; i < 14; i++) { c.beginPath(); c.ellipse(r.range(0, W), r.range(190, H), r.range(80, 200), r.range(20, 50), 0, 0, 6.3); c.fill(); }
    // tufos de grama
    c.strokeStyle = art.shade(T.lawnB, -0.25); c.lineWidth = 2;
    for (i = 0; i < 120; i++) { var gx = r.range(0, W), gy = r.range(190, H); c.beginPath(); c.moveTo(gx, gy); c.lineTo(gx - 3, gy - 8); c.moveTo(gx + 3, gy); c.lineTo(gx + 4, gy - 9); c.stroke(); }
    if (theme === 'night') {
      for (i = 0; i < 40; i++) { c.globalAlpha = r.range(0.3, 1); art.sparkle(c, r.range(0, W), r.range(0, 120), r.range(1.5, 3.5), '#fff'); }
      c.globalAlpha = 1;
      art.circle(c, 1180, 52, 30, '#fff8d8', 3); art.circle(c, 1172, 45, 6, 'rgba(200,190,150,0.6)', 0);
      for (i = 0; i < 9; i++) {
        var tx = r.range(60, W - 60), ty = r.range(200, 690);
        if (Math.abs(ty - 380) < 60 && tx > 200 && tx < 1080) continue;
        art.rrect(c, tx - 16, ty - 40, 32, 42, 14, art.lin(c, 0, ty - 40, 0, ty, '#a9aeb4', '#6b7178'), 3);
        c.strokeStyle = '#4a4f55'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(tx, ty - 32); c.lineTo(tx, ty - 14); c.moveTo(tx - 7, ty - 26); c.lineTo(tx + 7, ty - 26); c.stroke();
      }
    } else if (theme === 'rain') {
      // barracas de feira
      var cols = [['#e8473a', '#fff3d6'], ['#3a98d8', '#fff3d6'], ['#f2b51e', '#fff3d6'], ['#4fae2e', '#fff3d6']];
      for (i = 0; i < 6; i++) {
        var bx = 40 + i * 210 + r.range(-20, 20), by = 150, cc = cols[i % 4];
        art.rrect(c, bx + 6, by - 8, 6, 52, 2, '#6b4a2a', 2); art.rrect(c, bx + 150, by - 8, 6, 52, 2, '#6b4a2a', 2);
        for (var s = 0; s < 6; s++) art.poly(c, [bx + s * 27, by - 30, bx + s * 27 + 27, by - 30, bx + s * 27 + 27, by - 6, bx + s * 27 + 13, by + 2, bx + s * 27, by - 6], s % 2 ? cc[1] : cc[0], 2);
        art.rrect(c, bx, by + 30, 162, 20, 4, '#a07a52', 2);
      }
      c.fillStyle = 'rgba(60,70,90,0.18)'; c.fillRect(0, 0, W, H);
    } else {
      c.fillStyle = art.rad(c, 1180, 52, 10, 80, 'rgba(255,245,170,0.7)', 'rgba(255,245,170,0)'); c.fillRect(1090, 0, 190, 140);
      art.circle(c, 1180, 52, 30, '#ffe14a', 3);
      for (i = 0; i < 4; i++) { var cx = r.range(80, 1000), cy = r.range(30, 90); art.ellipse(c, cx, cy, 50, 18, 'rgba(255,255,255,0.9)', 0); art.ellipse(c, cx + 30, cy - 10, 34, 18, 'rgba(255,255,255,0.9)', 0); }
    }
    // arbustos e flores
    for (i = 0; i < 16; i++) {
      var x = r.range(20, W - 20), y = r.range(200, 700);
      var nearPath = false;
      if (nearPath) continue;
      var bc = theme === 'night' ? '#1d3d34' : T.bush;
      if (r() < 0.5) { art.circle(c, x, y, 22, bc, 3); art.circle(c, x + 20, y + 4, 18, art.shade(bc, 0.1), 3); art.circle(c, x - 18, y + 6, 16, art.shade(bc, -0.05), 3); }
      else for (var f = 0; f < 3; f++) {
        var fx = x + f * 16, fy = y + (f % 2) * 8, fc = r.pick(theme === 'night' ? ['#9ab0ff', '#d0b0ff'] : ['#ff5a6a', '#ffd84a', '#ffffff', '#ff9ad0']);
        for (var k = 0; k < 5; k++) art.circle(c, fx + Math.cos(k * 1.256) * 5, fy + Math.sin(k * 1.256) * 5, 4, fc, 1.5);
        art.circle(c, fx, fy, 3, '#f2a21e', 1);
      }
    }
  }
  function pathThrough(ctx, pts) {
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length - 1; i++) {
      var mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    var l = pts[pts.length - 1]; ctx.lineTo(l[0], l[1]);
  }

  HB.scenes.map = {
    enter: function (params) {
      var self = this;
      params = params || {};
      this.t = 0; this.press = null; this.toastObj = null; this.slide = 0;
      music('menu');
      var fl = LV(frontierLevel());
      this.world = params.world || (fl ? fl.world : 1);
      if (!worldUnlocked(worldOf(this.world))) this.world = 1;
      this.buttons = [backBtn(function () { HB.engine.go('title'); })];
      this.tabs = [];
      (HB.WORLDS || []).forEach(function (w, i) {
        self.tabs.push({ w: w, x: 128 + i * 316, y: 20, wd: 300, h: 76 });
      });
      this.layout();
    },
    layout: function () {
      var w = worldOf(this.world);
      var pts = w.levels.length > 6 ? NODES8 : NODES6;
      this.nodes = w.levels.map(function (id, i) { return { id: id, x: pts[i % pts.length][0], y: pts[i % pts.length][1] }; });
      var front = null;
      for (var i = 0; i < this.nodes.length; i++) if (HB.save.isLevelUnlocked(this.nodes[i].id) && !HB.save.isLevelCompleted(this.nodes[i].id)) { front = this.nodes[i].id; break; }
      this.focus = front || (this.nodes.length ? this.nodes[this.nodes.length - 1].id : null);
      this.front = front;
    },
    setWorld: function (id, dir) {
      var w = worldOf(id);
      if (!w || w.id === this.world) return;
      if (!worldUnlocked(w)) {
        var prev = worldOf(id - 1);
        sfx('error'); toast(this, 'Complete a fase ' + (prev ? prev.levels[prev.levels.length - 1] : '') + ' para liberar ' + w.name + '!');
        return;
      }
      sfx('select');
      this.world = id; this.slide = dir || 0; this.layout();
    },
    update: function (dt) {
      this.t += dt; updToast(this, dt);
      if (this.slide) this.slide = U.approach ? U.approach(this.slide, 0, dt * 6) : 0;
    },
    draw: function (ctx) {
      var t = this.t, w = worldOf(this.world), i;
      art.drawCached(ctx, 'map-bg:' + w.theme, 0, 0, W, H, function (c) { drawMapBg(c, w.theme); });
      this.drawWeather(ctx, w.theme, t);
      ctx.save();
      if (this.slide) { ctx.globalAlpha = 1 - Math.abs(this.slide) * 0.8; ctx.translate(this.slide * 160, 0); }
      this.drawPath(ctx);
      for (i = 0; i < this.nodes.length; i++) this.drawNode(ctx, this.nodes[i], t);
      ctx.restore();
      ctx.globalAlpha = 1;
      this.drawTop(ctx);
      this.drawInfo(ctx);
      ui.drawAll(ctx, this.buttons);
      drawToast(ctx, this, 560);
    },
    drawWeather: function (ctx, theme, t) {
      var i;
      if (theme === 'rain') {
        ctx.strokeStyle = 'rgba(210,225,255,0.4)'; ctx.lineWidth = 2; ctx.beginPath();
        for (i = 0; i < 70; i++) { var sx = (i * 137.5) % (W + 200), sy = (i * 89.3 + t * 800) % (H + 60) - 30; var x = sx - (sy * 0.25) % 200; ctx.moveTo(x, sy); ctx.lineTo(x - 7, sy + 22); }
        ctx.stroke();
        var fl = Math.sin(t * 0.7) > 0.985 ? 0.35 : 0;
        if (fl) { ctx.fillStyle = 'rgba(240,245,255,' + fl + ')'; ctx.fillRect(0, 0, W, H); }
      } else if (theme === 'night') {
        for (i = 0; i < 12; i++) {
          var fx = 100 + ((i * 211 + Math.sin(t * 0.3 + i) * 120) % 1080), fy = 200 + ((i * 97 + Math.cos(t * 0.4 + i * 2) * 60) % 420);
          ctx.globalAlpha = 0.4 + 0.6 * Math.max(0, Math.sin(t * 2 + i * 1.7));
          ctx.fillStyle = art.rad(ctx, fx, fy, 0, 12, 'rgba(230,255,140,0.9)', 'rgba(230,255,140,0)'); ctx.fillRect(fx - 12, fy - 12, 24, 24);
        }
        ctx.globalAlpha = 1;
      } else {
        for (i = 0; i < 3; i++) {
          var bx = ((t * (18 + i * 6) + i * 420) % (W + 300)) - 150, by = 60 + i * 22;
          art.ellipse(ctx, bx, by, 44, 15, 'rgba(255,255,255,0.75)', 0); art.ellipse(ctx, bx + 26, by - 9, 28, 15, 'rgba(255,255,255,0.75)', 0);
        }
      }
    },
    drawPath: function (ctx) {
      var pts = this.nodes.map(function (n) { return [n.x, n.y]; });
      if (pts.length < 2) return;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      pathThrough(ctx, pts); ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 50; ctx.save(); ctx.translate(0, 6); ctx.stroke(); ctx.restore();
      pathThrough(ctx, pts); ctx.strokeStyle = OUT; ctx.lineWidth = 46; ctx.stroke();
      var T = HB.THEMES[worldOf(this.world).theme] || HB.THEMES.day;
      pathThrough(ctx, pts); ctx.strokeStyle = T.dirtA; ctx.lineWidth = 40; ctx.stroke();
      pathThrough(ctx, pts); ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 5; ctx.setLineDash([2, 18]); ctx.stroke(); ctx.setLineDash([]);
    },
    nodeState: function (id) {
      if (HB.save.isLevelCompleted(id)) return 'done';
      if (HB.save.isLevelUnlocked(id)) return id === this.front ? 'next' : 'open';
      return 'locked';
    },
    drawNode: function (ctx, n, t) {
      var st = this.nodeState(n.id), lv = LV(n.id), pressed = this.press && this.press.id === n.id;
      var bob = st === 'next' ? Math.sin(t * 4) * 4 : 0, sc = (st === 'next' ? 1 + Math.sin(t * 4) * 0.05 : 1) * (pressed ? 0.92 : 1);
      var x = n.x, y = n.y + bob, R = NODE_R;
      art.shadow(ctx, n.x, n.y + R * 0.8, R * 0.9, R * 0.28, 0.35);
      if (st === 'next') {
        var k = (t * 0.9) % 1;
        ctx.globalAlpha = 1 - k; art.circle(ctx, x, y, R + 8 + k * 26, 'rgba(255,240,120,0.5)', 0); ctx.globalAlpha = 1;
      }
      ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
      var cols = st === 'done' ? ['#b6f27a', '#3f8f2b'] : st === 'locked' ? ['#c9cdd1', '#6b7178'] : ['#fff07a', '#e0942a'];
      if (lv && lv.boss && st !== 'locked') cols = ['#ff9a7a', '#c0301e'];
      art.circle(ctx, 0, 6, R, art.shade(cols[1], -0.35), 3);
      art.circle(ctx, 0, 0, R, art.lin(ctx, 0, -R, 0, R, cols[0], cols[1]), 3.5);
      art.circle(ctx, 0, 0, R - 9, 'rgba(255,255,255,0.14)', 2);
      ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.beginPath(); ctx.ellipse(-8, -R * 0.45, R * 0.55, R * 0.22, -0.2, 0, 6.3); ctx.fill();
      if (st === 'locked') art.icon(ctx, 'lock', 0, -2, 44, '#f4f4f4');
      else ui.text(ctx, n.id, 0, 0, { size: 32, color: '#fff8e6', lw: 6 });
      // emblemas
      if (lv && lv.boss) { art.circle(ctx, R * 0.72, -R * 0.72, 20, '#3a1a1a', 3); art.icon(ctx, 'skull', R * 0.72, -R * 0.72, 26, '#fff'); }
      else if (lv && lv.conveyor) { art.circle(ctx, R * 0.72, -R * 0.72, 20, '#4a4f55', 3); art.icon(ctx, 'gear', R * 0.72, -R * 0.72, 26, '#e8ecef'); }
      else if (lv && lv.newZombie && st !== 'locked' && Z(lv.newZombie) && st !== 'done') { art.circle(ctx, R * 0.72, -R * 0.72, 18, '#e8473a', 3); ui.text(ctx, '!', R * 0.72, -R * 0.72, { size: 26, lw: 4 }); }
      ctx.restore();
      if (st === 'done') {
        art.rrect(ctx, x - 52, y + R - 10, 104, 34, 14, 'rgba(40,22,8,0.75)', 2.5);
        ui.stars(ctx, x, y + R + 7, HB.save.levelStars(n.id), 3, 28);
      }
      if (lv && lv.title) ui.text(ctx, lv.title, x, y + R + (st === 'done' ? 44 : 22), { size: 20, color: st === 'locked' ? '#d8dccf' : '#fff8e6', maxWidth: 200 });
    },
    drawTop: function (ctx) {
      for (var i = 0; i < this.tabs.length; i++) {
        var tb = this.tabs[i], sel = tb.w.id === this.world, unl = worldUnlocked(tb.w), done = worldDone(tb.w);
        var y = tb.y + (sel ? 0 : 6);
        var style = sel ? 'green' : unl ? 'wood' : 'stone';
        ui.panel(ctx, tb.x, y, tb.wd, tb.h - (sel ? 0 : 6), { style: style, r: 18 });
        var lx = tb.x + 16;
        if (!unl) art.icon(ctx, 'lock', lx + 18, y + tb.h / 2 - 3, 30, '#eef');
        else if (done) art.icon(ctx, 'trophy', lx + 18, y + tb.h / 2 - 3, 32, '#ffe14a');
        else ui.text(ctx, String(tb.w.id), lx + 18, y + tb.h / 2 - 2, { size: 34, color: '#fff27a' });
        ui.text(ctx, tb.w.name, tb.x + tb.wd / 2 + 22, y + tb.h / 2 - 3, { size: 24, maxWidth: tb.wd - 70, color: unl ? '#fff8e6' : '#e0e3e6' });
      }
      // estrelas totais
      var tot = order().length * 3;
      ui.panel(ctx, 1080, 104, 180, 52, { style: 'dark', r: 14, lw: 3 });
      art.icon(ctx, 'star', 1110, 130, 34);
      ui.text(ctx, totalStars() + '/' + tot, 1188, 131, { size: 26 });
    },
    drawInfo: function (ctx) {
      var id = this.focus, lv = LV(id), w = worldOf(this.world);
      var x = 140, y = 608, wd = 1000, h = 96;
      ui.panel(ctx, x, y, wd, h, { style: 'wood', r: 20 });
      if (!lv) return;
      var done = worldDone(w) && !this.front;
      if (done) {
        var ws = 0; w.levels.forEach(function (l) { ws += HB.save.levelStars(l); });
        art.icon(ctx, 'trophy', x + 52, y + h / 2, 56, '#ffe14a');
        ui.text(ctx, w.name + ' concluído!', x + 100, y + 32, { size: 28, align: 'left', color: '#fff27a' });
        ui.text(ctx, 'Estrelas neste mundo: ' + ws + '/' + (w.levels.length * 3) + ' — tente 3★ em todas as fases!', x + 100, y + 66, { size: 20, align: 'left', weight: 800, maxWidth: wd - 130 });
        return;
      }
      ui.text(ctx, 'Fase ' + id + ' · ' + (lv.title || ''), x + 24, y + 30, { size: 28, align: 'left', color: '#fff27a', maxWidth: 640 });
      ui.text(ctx, lv.intro || '', x + 24, y + 66, { size: 20, align: 'left', weight: 800, maxWidth: lv.newZombie && Z(lv.newZombie) ? 720 : 940 });
      if (lv.newZombie && Z(lv.newZombie)) {
        ctx.save(); art.rrectPath(ctx, x + wd - 240, y + 8, 228, h - 16, 14); ctx.clip();
        art.rrect(ctx, x + wd - 240, y + 8, 228, h - 16, 14, 'rgba(40,22,8,0.45)', 0);
        zombiePreview(ctx, lv.newZombie, x + wd - 196, y + h + 22, 0.5);
        ctx.restore();
        ui.text(ctx, 'Novo zumbi!', x + wd - 88, y + 34, { size: 20, color: '#ff8a6a' });
        ui.text(ctx, Z(lv.newZombie).name || '', x + wd - 88, y + 62, { size: 15, weight: 800, maxWidth: 140 });
      }
    },
    hitNode: function (x, y) {
      for (var i = 0; i < this.nodes.length; i++) { var n = this.nodes[i]; if (U.dist(x, y, n.x, n.y) < NODE_R + 14) return n; }
      return null;
    },
    hitTab: function (x, y) {
      for (var i = 0; i < this.tabs.length; i++) { var tb = this.tabs[i]; if (x >= tb.x && x <= tb.x + tb.wd && y >= tb.y && y <= tb.y + tb.h + 6) return tb; }
      return null;
    },
    pointerdown: function (p) {
      if (route(this, 'pointerdown', p)) return;
      this.press = this.hitNode(p.x, p.y) || null;
      this.pressTab = this.press ? null : this.hitTab(p.x, p.y);
    },
    pointermove: function (p) { route(this, 'pointermove', p); },
    pointerup: function (p) {
      if (route(this, 'pointerup', p)) { this.press = null; return; }
      var n = this.press; this.press = null;
      if (p.moved && Math.abs(p.dx) > 120 && Math.abs(p.dx) > Math.abs(p.dy) * 1.5) {   // deslizar troca de mundo
        this.setWorld(this.world + (p.dx < 0 ? 1 : -1), p.dx < 0 ? 1 : -1);
        return;
      }
      if (this.pressTab) {
        var tb = this.hitTab(p.x, p.y);
        if (tb === this.pressTab) this.setWorld(tb.w.id, tb.w.id > this.world ? 1 : -1);
        this.pressTab = null; return;
      }
      if (!n || this.hitNode(p.x, p.y) !== n) return;
      if (!HB.save.isLevelUnlocked(n.id)) {
        sfx('error');
        var o = order(); toast(this, 'Termine a fase ' + o[o.indexOf(n.id) - 1] + ' para liberar esta!');
        return;
      }
      sfx('click');
      HB.startLevel(n.id);
    },
    key: function (k) {
      if (k === 'Escape') HB.engine.go('title');
      if (k === 'ArrowRight') this.setWorld(this.world + 1, 1);
      if (k === 'ArrowLeft') this.setWorld(this.world - 1, -1);
      if (k === 'Enter' && this.front) HB.startLevel(this.front);
    }
  };

  /* =====================================================================
   * ESCOLHA DE SEMENTES
   * ===================================================================== */
  var SG = { px: 20, py: 238, pw: 840, ph: 470, cols: 8, cw: 86, ch: 116, gx: 16, gy: 16 };
  var SLOT = { x: 40, y: 112, w: 86, h: 116, gap: 15 };

  HB.scenes.seeds = {
    enter: function (params) {
      var self = this;
      this.levelId = params.levelId; this.lv = LV(this.levelId) || {};
      this.t = 0; this.toastObj = null; this.shakeT = 0; this.flying = [];
      this.slots = Math.max(1, this.lv.seedSlots || CFG.SEED_SLOTS);
      this.forced = (this.lv.forcedPlants || []).filter(function (id) { return !!P(id); });
      this.avail = plantIds().filter(function (id) { return P(id); });
      this.unlocked = unlockedPlants();
      var last = uiSave('lastSeeds') || [];
      var sel = this.forced.slice();
      last.forEach(function (id) { if (sel.length < self.slots && sel.indexOf(id) < 0 && self.unlocked.indexOf(id) >= 0) sel.push(id); });
      if (!last.length || sel.length < Math.min(2, this.unlocked.length)) {
        ['orvalheira', 'milho'].concat(this.unlocked).forEach(function (id) { if (sel.length < self.slots && sel.indexOf(id) < 0 && self.unlocked.indexOf(id) >= 0) sel.push(id); });
      }
      // planta recém-ganha entra se houver espaço
      var newest = this.unlocked[this.unlocked.length - 1];
      if (newest && sel.indexOf(newest) < 0 && sel.length < this.slots && uiSave('lastNew') !== newest) { sel.push(newest); uiSave('lastNew', newest); }
      this.sel = sel;
      this.focusId = sel[sel.length - 1] || this.unlocked[0];
      this.zombies = (this.lv.zombiesPreview || (HB.levelZombies ? HB.levelZombies(this.lv) : [])).slice(0, 12);
      music('menu');
      this.buttons = [
        backBtn(function () { HB.engine.go(self.lv.survival ? 'title' : 'map', { world: self.lv.world }); }),
        btn({ x: 880, y: 600, w: 380, h: 100, label: 'Começar!', icon: 'play', iconSize: 46, style: 'green', size: 44,
          enabled: function () { return self.sel.length > 0; }, onClick: function () { self.start(); } })
      ];
    },
    start: function () {
      uiSave('lastSeeds', this.sel.slice());
      HB.engine.go('battle', { levelId: this.levelId, plants: this.sel.slice() });
    },
    gridPos: function (i) {
      var c = i % SG.cols, r = (i / SG.cols) | 0;
      var tw = SG.cols * SG.cw + (SG.cols - 1) * SG.gx;
      return { x: SG.px + (SG.pw - tw) / 2 + c * (SG.cw + SG.gx), y: SG.py + 52 + r * (SG.ch + SG.gy) };
    },
    slotPos: function (i) { return { x: SLOT.x + i * (SLOT.w + SLOT.gap), y: SLOT.y }; },
    update: function (dt) {
      this.t += dt; updToast(this, dt);
      if (this.shakeT > 0) this.shakeT -= dt;
      for (var i = this.flying.length - 1; i >= 0; i--) { this.flying[i].t += dt * 4.5; if (this.flying[i].t >= 1) this.flying.splice(i, 1); }
    },
    toggle: function (id) {
      var i = this.sel.indexOf(id);
      this.focusId = id;
      if (i >= 0) {
        if (this.forced.indexOf(id) >= 0) { sfx('error'); toast(this, 'Esta planta é obrigatória nesta fase.'); return; }
        this.sel.splice(i, 1); sfx('shovel', { pitch: 1.4 });
        return;
      }
      if (this.sel.length >= this.slots) { sfx('error'); this.shakeT = 0.35; toast(this, 'Máximo de ' + this.slots + ' sementes. Toque numa semente escolhida para tirá-la.'); return; }
      var gi = this.avail.indexOf(id), from = this.gridPos(gi), to = this.slotPos(this.sel.length);
      this.flying.push({ id: id, fx: from.x, fy: from.y, tx: to.x, ty: to.y, t: 0, slot: this.sel.length });
      this.sel.push(id); sfx('select');
    },
    draw: function (ctx) {
      var t = this.t, lv = this.lv, i, self = this;
      var theme = lv.theme || (worldOf(lv.world) || {}).theme || 'day';
      scenery(ctx, theme);
      ui.dim(ctx, 0.45);
      ui.text(ctx, 'Escolha suas sementes', 420, 58, { size: 44, color: '#fff27a', maxWidth: 600 });
      // barra de escolhidas
      var shk = this.shakeT > 0 ? Math.sin(this.shakeT * 60) * 6 : 0;
      ui.panel(ctx, 20 + shk, 100, 840, 128, { style: 'wood', r: 18 });
      for (i = 0; i < this.slots; i++) {
        var sp = this.slotPos(i);
        art.rrect(ctx, sp.x + shk, sp.y, SLOT.w, SLOT.h, 10, 'rgba(40,22,8,0.45)', 2);
        if (i >= this.sel.length) art.icon(ctx, 'plus', sp.x + SLOT.w / 2 + shk, sp.y + SLOT.h / 2, 30, 'rgba(255,240,200,0.35)', 0);
      }
      for (i = 0; i < this.sel.length; i++) {
        if (this.flyingSlot(i)) continue;
        var s = this.slotPos(i), d = P(this.sel[i]);
        if (d) HB.drawSeedCard(ctx, d, s.x + shk, s.y, SLOT.w, SLOT.h, {});
      }
      plaque(ctx, 744, 30, 116, 58, this.sel.length + '/' + this.slots, { style: this.sel.length >= this.slots ? 'green' : 'dark', size: 30, color: '#fff27a' });
      // grade de plantas
      ui.panel(ctx, SG.px, SG.py, SG.pw, SG.ph, { style: 'paper', r: 20 });
      ui.text(ctx, 'Plantas disponíveis', SG.px + 24, SG.py + 28, { size: 24, align: 'left', color: '#6b3f1a', stroke: false, shadow: false });
      ui.text(ctx, 'Toque para escolher ou tirar', SG.px + SG.pw - 24, SG.py + 28, { size: 18, align: 'right', color: '#8a6a3a', stroke: false, shadow: false, weight: 800 });
      for (i = 0; i < this.avail.length && i < 16; i++) {
        var id = this.avail[i], gp = this.gridPos(i), def = P(id);
        var unl = this.unlocked.indexOf(id) >= 0, chosen = this.sel.indexOf(id) >= 0;
        if (!unl) {
          art.rrect(ctx, gp.x, gp.y, SG.cw, SG.ch, 12, art.lin(ctx, 0, gp.y, 0, gp.y + SG.ch, '#d8c8a0', '#bba77a'), 3);
          ctx.save(); ctx.globalAlpha = 0.55; drawSilhouette(ctx, 'p', id, gp.x + SG.cw / 2, gp.y + SG.ch - 30, 0.5); ctx.restore();
          art.icon(ctx, 'lock', gp.x + SG.cw / 2, gp.y + SG.ch - 22, 26, '#8a7a5a');
          continue;
        }
        HB.drawSeedCard(ctx, def, gp.x, gp.y, SG.cw, SG.ch, {});
        if (chosen) {
          ctx.save(); art.rrectPath(ctx, gp.x, gp.y, SG.cw, SG.ch, 11); ctx.fillStyle = 'rgba(40,30,15,0.5)'; ctx.fill(); ctx.restore(); art.circle(ctx, gp.x + SG.cw - 10, gp.y + 10, 15, '#4fae2e', 3); art.icon(ctx, 'check', gp.x + SG.cw - 10, gp.y + 10, 18, '#fff', 2); }
        if (id === this.focusId) { ctx.strokeStyle = '#ffe14a'; ctx.lineWidth = 4; art.rrectPath(ctx, gp.x - 4, gp.y - 4, SG.cw + 8, SG.ch + 8, 14); ctx.stroke(); }
      }
      // detalhes da planta em foco
      var fd = P(this.focusId), iy = SG.py + 52 + 2 * (SG.ch + SG.gy) + 2;
      art.rrect(ctx, SG.px + 16, iy, SG.pw - 32, SG.py + SG.ph - iy - 16, 14, 'rgba(120,80,30,0.14)', 0);
      if (fd) {
        ui.text(ctx, fd.name || this.focusId, SG.px + 36, iy + 26, { size: 26, align: 'left', color: '#3f8f2b', stroke: false, shadow: false });
        ui.text(ctx, 'Custo ' + fd.cost + ' · Recarga ' + fmtNum(fd.recharge || 7.5) + ' s', SG.px + SG.pw - 36, iy + 26, { size: 20, align: 'right', color: '#6b3f1a', stroke: false, shadow: false, weight: 800 });
        var desc = (fd.desc || '') + (fd.stats ? '  (' + fd.stats + ')' : '');
        ui.textBlock(ctx, desc, SG.px + 36, iy + 46, SG.pw - 72, { size: 19, color: '#4a3418', stroke: false, shadow: false, align: 'left', lineH: 23 });
      }
      // painel da fase
      ui.panel(ctx, 880, 18, 380, 566, { style: 'wood', r: 20 });
      ui.text(ctx, lv.survival ? 'Modo extra' : 'Fase ' + this.levelId, 1070, 50, { size: 22, color: '#ffe9c2', weight: 800 });
      ui.text(ctx, lv.title || '', 1070, 84, { size: 30, color: '#fff27a', maxWidth: 350 });
      var hh = ui.textBlock(ctx, lv.intro || '', 1070, 108, 340, { size: 19, align: 'center', lineH: 23 });
      var zy = 116 + hh + 8;
      if (lv.survival) { ui.text(ctx, 'Recorde: ' + (prog().survivalBest || 0) + ' ondas', 1070, zy + 8, { size: 22, color: '#9be35f' }); zy += 30; }
      art.rrect(ctx, 896, zy, 348, 584 - zy - 16, 14, 'rgba(40,22,8,0.4)', 0);
      ui.text(ctx, 'Zumbis à vista', 1070, zy + 22, { size: 22, color: '#ff9a7a' });
      var n = this.zombies.length, colsZ = 4, cell = 84, rowsZ = Math.ceil(n / colsZ), availH = 584 - zy - 60;
      var rowH = Math.min(150, availH / Math.max(1, rowsZ)), zsc = U.clamp((rowH - 14) / 175, 0.3, 0.62);
      for (i = 0; i < n; i++) {
        var zc = i % colsZ, zr = (i / colsZ) | 0, rowN = Math.min(colsZ, n - zr * colsZ);
        var zx = 1070 + (zc - (rowN - 1) / 2) * cell, zyy = zy + 44 + (zr + 1) * rowH - 8;
        var zid = this.zombies[i];
        if (zombieSeen(zid) || !Z(zid)) zombiePreview(ctx, zid, zx, zyy, zsc);
        else { drawSilhouette(ctx, 'z', zid, zx, zyy, zsc); ui.text(ctx, '?', zx, zyy - 40, { size: 30, color: '#fff27a' }); }
      }
      // cartões voando para a barra
      for (i = 0; i < this.flying.length; i++) {
        var f = this.flying[i], e = U.ease.outCubic(f.t), d2 = P(f.id);
        var fx = U.lerp(f.fx, f.tx, e), fy = U.lerp(f.fy, f.ty, e) - Math.sin(e * Math.PI) * 60;
        if (d2) HB.drawSeedCard(ctx, d2, fx, fy, SLOT.w, SLOT.h, { selected: true });
      }
      ui.drawAll(ctx, this.buttons);
      drawToast(ctx, this, 650);
    },
    flyingSlot: function (i) { for (var k = 0; k < this.flying.length; k++) if (this.flying[k].slot === i) return true; return false; },
    hit: function (x, y) {
      for (var i = 0; i < this.sel.length; i++) { var s = this.slotPos(i); if (x >= s.x - 4 && x <= s.x + SLOT.w + 4 && y >= s.y - 4 && y <= s.y + SLOT.h + 4) return { kind: 'slot', id: this.sel[i] }; }
      for (i = 0; i < this.avail.length && i < 16; i++) {
        var g = this.gridPos(i);
        if (x >= g.x - 6 && x <= g.x + SG.cw + 6 && y >= g.y - 6 && y <= g.y + SG.ch + 6) return { kind: 'grid', id: this.avail[i] };
      }
      return null;
    },
    pointerdown: function (p) { if (route(this, 'pointerdown', p)) return; this.press = this.hit(p.x, p.y); },
    pointermove: function (p) { route(this, 'pointermove', p); },
    pointerup: function (p) {
      if (route(this, 'pointerup', p)) { this.press = null; return; }
      var h = this.hit(p.x, p.y), pr = this.press; this.press = null;
      if (!h || !pr || h.id !== pr.id || h.kind !== pr.kind) return;
      if (h.kind === 'grid' && this.unlocked.indexOf(h.id) < 0) {
        sfx('error'); var rl = rewardLevelOf(h.id);
        toast(this, rl ? 'Planta bloqueada: vença a fase ' + rl + ' para ganhá-la!' : 'Planta bloqueada.');
        return;
      }
      this.toggle(h.id);
    },
    key: function (k) {
      if (k === 'Escape') HB.engine.go(this.lv.survival ? 'title' : 'map', { world: this.lv.world });
      if (k === 'Enter' && this.sel.length) this.start();
    }
  };

  /* =====================================================================
   * ALMANAQUE
   * ===================================================================== */
  var AG = { x: 20, y: 112, w: 600, h: 594, cols: 4, cell: 136, gap: 8 };
  HB.scenes.almanac = {
    enter: function (params) {
      var self = this;
      params = params || {};
      this.from = params.from || 'title';
      this.tab = params.tab || 'p';
      this.t = 0; this.toastObj = null; this.press = null; this.selT = 0;
      music('menu');
      this.pick(this.tab === 'p' ? 'milho' : 'comum');
      this.buttons = [
        backBtn(function () { HB.engine.go(self.from === 'map' ? 'map' : 'title'); }),
        btn({ x: 130, y: 20, w: 236, h: 76, label: 'Plantas', style: 'green', size: 30, onClick: function () { self.setTab('p'); } }),
        btn({ x: 384, y: 20, w: 236, h: 76, label: 'Zumbis', style: 'wood', size: 30, onClick: function () { self.setTab('z'); } })
      ];
      this.tabBtns = [this.buttons[1], this.buttons[2]];
      this.setTab(this.tab, true);
    },
    setTab: function (tab, silent) {
      this.tab = tab;
      this.tabBtns[0].style = tab === 'p' ? 'green' : 'wood';
      this.tabBtns[1].style = tab === 'z' ? 'red' : 'wood';
      this.ids = tab === 'p' ? plantIds() : zombieIds();
      this.ids = this.ids.slice(0, 16);
      var first = null;
      for (var i = 0; i < this.ids.length; i++) if (this.known(this.ids[i])) { first = this.ids[i]; break; }
      this.pick(first || this.ids[0]);
    },
    pick: function (id) { this.selId = id; this.selT = 0; },
    known: function (id) { return this.tab === 'p' ? !!(P(id) && HB.save.isPlantUnlocked(id)) : !!(Z(id) && zombieSeen(id)); },
    grid: function () {
      var n = this.ids.length, cols = n > 12 && this.tab === 'z' ? 5 : 4, rows = Math.max(1, Math.ceil(n / cols));
      var cw = Math.min(AG.cell, (AG.w - 24 - (cols - 1) * AG.gap) / cols);
      var ch = Math.min(this.tab === 'z' ? 184 : AG.cell, (AG.h - 24 - (rows - 1) * AG.gap) / rows);
      return { cols: cols, cw: cw, ch: ch };
    },
    cellPos: function (i) {
      var g = this.grid(), c = i % g.cols, r = (i / g.cols) | 0;
      var tw = g.cols * g.cw + (g.cols - 1) * AG.gap;
      return { x: AG.x + (AG.w - tw) / 2 + c * (g.cw + AG.gap), y: AG.y + 12 + r * (g.ch + AG.gap), w: g.cw, h: g.ch };
    },
    update: function (dt) { this.t += dt; this.selT += dt; updToast(this, dt); },
    draw: function (ctx) {
      var t = this.t, i, GR = this.grid(), CH = GR.ch, CW = GR.cw;
      gardenBoard(ctx, this.tab === 'p' ? 'day' : 'night');
      ui.text(ctx, 'Almanaque', 860, 58, { size: 50, color: '#fff27a' });
      var count = 0; for (i = 0; i < this.ids.length; i++) if (this.known(this.ids[i])) count++;
      ui.text(ctx, count + '/' + this.ids.length + (this.tab === 'p' ? ' plantas' : ' zumbis'), 1150, 60, { size: 24, color: '#e8f5d0' });
      ui.panel(ctx, AG.x, AG.y - 4, AG.w, AG.h + 6, { style: 'wood', r: 20 });
      for (i = 0; i < this.ids.length; i++) {
        var id = this.ids[i], cp = this.cellPos(i), known = this.known(id), sel = id === this.selId;
        var pr = this.press && this.press === id ? 3 : 0;
        art.rrect(ctx, cp.x, cp.y + pr, CW, CH, 16, known ? art.lin(ctx, 0, cp.y, 0, cp.y + CH, this.tab === 'p' ? '#d4f5b8' : '#c9d8c0', this.tab === 'p' ? '#8fd16a' : '#7f9a7a') : art.lin(ctx, 0, cp.y, 0, cp.y + CH, '#a8a08a', '#7d7666'), 3);
        ctx.save(); art.rrectPath(ctx, cp.x, cp.y + pr, CW, CH, 16); ctx.clip();
        var fy = cp.y + pr + CH - 34;
        if (this.tab === 'p') {
          if (known) HB.drawPlantPreview(ctx, P(id), cp.x + CW / 2, fy + 6, 0.62);
          else drawSilhouette(ctx, 'p', id, cp.x + CW / 2, fy + 6, 0.62);
        } else {
          if (known) HB.drawZombiePreview(ctx, Z(id), cp.x + CW / 2, fy + 8, 0.72);
          else drawSilhouette(ctx, 'z', id, cp.x + CW / 2, fy + 8, 0.72);
        }
        ctx.restore();
        art.rrect(ctx, cp.x + 4, cp.y + pr + CH - 30, CW - 8, 26, 10, 'rgba(40,22,8,0.7)', 0);
        var nm = known ? (this.tab === 'p' ? P(id).name : Z(id).name) : '???';
        ui.text(ctx, shortName(nm), cp.x + CW / 2, cp.y + pr + CH - 17, { size: 16, weight: 800, maxWidth: CW - 14, lw: 3 });
        if (sel) { ctx.strokeStyle = '#ffe14a'; ctx.lineWidth = 5; art.rrectPath(ctx, cp.x - 4, cp.y - 4 + pr, CW + 8, CH + 8, 18); ctx.stroke(); }
      }
      this.drawDetail(ctx, t);
      ui.drawAll(ctx, this.buttons);
      drawToast(ctx, this, 650);
    },
    drawDetail: function (ctx, t) {
      var id = this.selId, known = this.known(id), isP = this.tab === 'p';
      var def = isP ? P(id) : Z(id);
      var x = 640, y = 108, w = 620, h = 598;
      ui.panel(ctx, x, y, w, h, { style: 'paper', r: 22 });
      // palco
      var sx = x + 20, sy = y + 20, sw = w - 40, sh = 300;
      art.rrect(ctx, sx, sy, sw, sh, 16, art.lin(ctx, 0, sy, 0, sy + sh, isP ? '#9fd8f5' : '#2a3a6a', isP ? '#e0f4ff' : '#5a6a9a'), 3);
      ctx.save(); art.rrectPath(ctx, sx, sy, sw, sh, 16); ctx.clip();
      var T = HB.THEMES[isP ? 'day' : 'night'];
      art.ellipse(ctx, sx + sw / 2, sy + sh + 40, sw * 0.7, 120, art.lin(ctx, 0, sy + sh - 80, 0, sy + sh, T.lawnA, T.lawnB), 3);
      var pop = U.ease.outBack(Math.min(1, this.selT / 0.35));
      var fx = sx + sw / 2, fy = sy + sh - 34;
      if (!known) {
        drawSilhouette(ctx, isP ? 'p' : 'z', id, fx, fy, isP ? 1.6 * pop : 1.25 * pop);
      } else if (isP) {
        var kick = Math.max(0, 1 - ((t * 0.7) % 1) * 4);
        if (!drawLivePlant(ctx, id, fx, fy, 1.7 * pop, t, { kick: kick })) HB.drawPlantPreview(ctx, def, fx, fy, 1.7 * pop);
      } else {
        var sc = def && def.boss ? 0.62 : 1.25;
        if (!drawLiveZombie(ctx, id, fx + (def && def.boss ? 40 : 0), fy + 6, sc * pop, t, { walk: 0.9 })) HB.drawZombiePreview(ctx, def, fx, fy, sc * pop);
      }
      ctx.restore();
      // textos
      var ty = sy + sh + 34;
      if (!known) {
        ui.text(ctx, '???', x + w / 2, ty, { size: 40, color: '#8a6a3a', stroke: false, shadow: false });
        var how;
        if (isP) { var rl = rewardLevelOf(id); how = rl ? 'Vença a fase ' + rl + ' para descobrir esta planta.' : 'Continue jogando para descobrir!'; }
        else { var zl = firstLevelWithZombie(id); how = zl ? 'Encontre este zumbi a partir da fase ' + zl + '.' : 'Continue jogando para descobrir!'; }
        ui.textBlock(ctx, how, x + w / 2, ty + 36, w - 80, { size: 22, align: 'center', color: '#6b4a2a', stroke: false, shadow: false });
        return;
      }
      ui.text(ctx, def.name || id, x + w / 2, ty, { size: 38, color: isP ? '#3f8f2b' : '#7a2a1a', stroke: false, shadow: false, maxWidth: w - 40 });
      var by = ty + 30;
      var used = ui.textBlock(ctx, def.desc || 'Sem descrição ainda.', x + 34, by, w - 68, { size: 21, align: 'left', color: '#3a2a12', stroke: false, shadow: false, lineH: 26 });
      by += used + 10;
      var lines = [];
      if (def.stats) lines.push(def.stats);
      if (def.special) lines.push('Especial: ' + def.special);
      if (isP) {
        lines.push('Custo: ' + def.cost + ' · Recarga: ' + fmtNum(def.recharge || 7.5) + ' s' + (def.instant ? ' · Uso instantâneo' : ' · Vida: ' + (def.hp || 300)));
      } else if (!def.stats) {
        var hp = 'Vida: ' + (def.hp || 200) + (def.armor ? ' + ' + def.armor + ' de armadura' : '') + (def.shield ? ' + escudo ' + def.shield : '');
        lines.push(hp + ' · Velocidade: ' + fmtNum(def.speed || 1) + '×');
      }
      for (var i = 0; i < lines.length; i++) {
        art.rrect(ctx, x + 24, by, w - 48, 34, 10, 'rgba(120,80,30,0.16)', 0);
        ui.text(ctx, lines[i], x + w / 2, by + 18, { size: 19, weight: 800, color: '#6b3f1a', stroke: false, shadow: false, maxWidth: w - 70 });
        by += 40;
      }
    },
    hit: function (x, y) {
      for (var i = 0; i < this.ids.length; i++) { var c = this.cellPos(i); if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) return this.ids[i]; }
      return null;
    },
    pointerdown: function (p) { if (route(this, 'pointerdown', p)) return; this.press = this.hit(p.x, p.y); },
    pointermove: function (p) { route(this, 'pointermove', p); },
    pointerup: function (p) {
      if (route(this, 'pointerup', p)) { this.press = null; return; }
      var h = this.hit(p.x, p.y), pr = this.press; this.press = null;
      if (!h || h !== pr) return;
      sfx(this.known(h) ? 'select' : 'error');
      this.pick(h);
    },
    key: function (k) { if (k === 'Escape') HB.engine.go(this.from === 'map' ? 'map' : 'title'); }
  };
  function shortName(n) { return String(n || '').replace(/^Zumbi (de |do |da )?/, ''); }

  /* =====================================================================
   * CONFIGURAÇÕES
   * ===================================================================== */
  var VOL = { x: 370, y: 432, w: 540, h: 28 };
  HB.scenes.settings = {
    enter: function (params) {
      var self = this, S = HB.save;
      params = params || {};
      this.from = params.from || 'title'; this.t = 0; this.toastObj = null; this.modal = null; this.dragVol = false;
      music('menu');
      function tog(key) { return { get: function () { return !!S.settings()[key]; }, set: function (v) { S.set('settings.' + key, !!v); if (HB.audio) HB.audio.applySettings(); } }; }
      var cx = 250, cw = 780, bw = 380, c2 = cx + cw - bw;
      var vib = { get: function () { return S.settings().vibrate !== false; }, set: function (v) { S.set('settings.vibrate', !!v); if (v && HB.audio && HB.audio.vibrate) HB.audio.vibrate(30); } };
      this.buttons = [
        backBtn(function () { self.back(); }),
        btn({ x: cx, y: 118, w: bw, h: 76, label: 'Efeitos sonoros', style: 'blue', size: 28, toggle: tog('sfx') }),
        btn({ x: c2, y: 118, w: bw, h: 76, label: 'Música', style: 'blue', size: 28, toggle: tog('music') }),
        btn({ x: cx, y: 210, w: bw, h: 76, label: 'Coleta automática', style: 'green', size: 28, toggle: tog('autoCollect') }),
        btn({ x: c2, y: 210, w: bw, h: 76, label: 'Mostrar FPS', style: 'green', size: 28, toggle: tog('showFps') }),
        btn({ x: cx, y: 302, w: bw, h: 76, label: 'Vibração', style: 'purple', size: 28, toggle: vib }),
        btn({ x: c2, y: 302, w: bw, h: 76, label: 'Menos movimento', style: 'purple', size: 28, toggle: tog('reducedMotion') }),
        btn({ x: cx, y: 410, w: 72, h: 72, icon: 'soundOff', style: 'wood', onClick: function () { self.setVol(self.vol() - 0.1); } }),
        btn({ x: cx + cw - 72, y: 410, w: 72, h: 72, icon: 'sound', style: 'wood', onClick: function () { self.setVol(self.vol() + 0.1); } }),
        btn({ x: cx, y: 512, w: bw, h: 76, label: 'Tela cheia', icon: 'fullscreen', style: 'wood', size: 28,
          visible: function () { return HB.engine.canFullscreen(); }, onClick: function () { HB.engine.toggleFullscreen(); } }),
        btn({ x: c2, y: 512, w: bw, h: 76, label: 'Apagar progresso', icon: 'close', style: 'red', size: 28, onClick: function () { self.askReset(); } })
      ];
      if (this.cloud()) {   // com conta: três botões na última fileira (Tela cheia · Conta · Apagar progresso)
        var b3 = 250, g3 = (cw - 3 * b3) / 2;
        this.buttons[9].w = b3; this.buttons[9].size = 24;
        this.buttons[10].x = cx + 2 * (b3 + g3); this.buttons[10].w = b3; this.buttons[10].size = 22;
        this.buttons.push(btn({ x: cx + b3 + g3, y: 512, w: b3, h: 76, label: 'Minha conta', icon: 'home', style: 'blue', size: 24,
          onClick: function () { HB.engine.go('account', { from: 'settings', settingsFrom: self.from }); } }));
      }
    },
    cloud: function () { return !!(HB.cloud && HB.cloud.enabled && HB.cloud.isLoggedIn()); },
    back: function () { HB.engine.go(this.from === 'map' ? 'map' : 'title'); },
    vol: function () { var v = HB.save.settings().volume; return v === undefined ? 0.8 : v; },
    setVol: function (v) {
      v = Math.round(U.clamp(v, 0, 1) * 20) / 20;
      if (HB.audio && HB.audio.setVolume) HB.audio.setVolume(v); else HB.save.set('settings.volume', v);
      sfx('click');
    },
    askReset: function () {
      var self = this;
      var withCloud = this.cloud();
      this.modal = { title: 'Apagar progresso?', t: 0,
        text: withCloud ? 'Todas as estrelas, plantas ganhas e recordes desta conta serão perdidos, também na nuvem. Isso não pode ser desfeito.' : 'Todas as estrelas, plantas ganhas e recordes serão perdidos. Isso não pode ser desfeito.',
        buttons: [
          btn({ x: 350, y: 440, w: 280, h: 84, label: 'Cancelar', style: 'green', size: 32, onClick: function () { self.modal = null; } }),
          btn({ x: 650, y: 440, w: 280, h: 84, label: 'Apagar', style: 'red', size: 32, onClick: function () {
            if (withCloud) HB.cloud.resetProgress();
            else { var keep = {}; var st = HB.save.settings(); for (var k in st) keep[k] = st[k]; HB.save.reset(); HB.save.patch({ settings: keep }); }
            self.modal = null; toast(self, 'Progresso apagado. Uma nova horta começa!');
          } })
        ] };
    },
    update: function (dt) { this.t += dt; updToast(this, dt); },
    draw: function (ctx) {
      gardenBoard(ctx, 'day');
      ui.panel(ctx, 220, 20, 840, 660, { style: 'wood', r: 26 });
      ui.text(ctx, 'Configurações', W / 2, 70, { size: 46, color: '#fff27a' });
      // volume
      var v = this.vol();
      ui.text(ctx, 'Volume geral: ' + Math.round(v * 100) + '%', W / 2, 404, { size: 22, color: '#ffe9c2', weight: 800 });
      art.rrect(ctx, VOL.x, VOL.y + 8, VOL.w, VOL.h, 14, '#3b2a14', 3);
      if (v > 0) art.rrect(ctx, VOL.x + 3, VOL.y + 11, (VOL.w - 6) * v, VOL.h - 6, 11, art.lin(ctx, 0, VOL.y, 0, VOL.y + VOL.h, '#8fd8ff', '#3a98d8'), 0);
      var kx = VOL.x + VOL.w * v;
      art.circle(ctx, kx, VOL.y + 8 + VOL.h / 2, 22, art.vol(ctx, kx, VOL.y + 22, 22, '#fff07a'), 3);
      ui.drawAll(ctx, this.buttons);
      var note = this.cloud() ? 'Progresso salvo na nuvem na conta @' + HB.cloud.username() + ' (' + (HB.accountUI ? HB.accountUI.statusText(HB.cloud.status).toLowerCase() : '') + '). Som e tela ficam neste aparelho.' :
        HB.save.available() ? 'Seu progresso fica salvo neste navegador.' : 'Atenção: este navegador não permite salvar — o progresso some ao fechar.';
      ui.text(ctx, note, W / 2, 618, { size: 19, weight: 800, color: '#ffe9c2', maxWidth: 620 });
      ui.text(ctx, 'Horta Brava v' + HB.VERSION, W / 2, 648, { size: 17, weight: 700, color: 'rgba(255,240,210,0.75)', stroke: false });
      drawModal(ctx, this);
      drawToast(ctx, this, 650);
    },
    inVol: function (p) { return p.x >= VOL.x - 24 && p.x <= VOL.x + VOL.w + 24 && p.y >= VOL.y - 22 && p.y <= VOL.y + VOL.h + 38; },
    volAt: function (x) { return U.clamp((x - VOL.x) / VOL.w, 0, 1); },
    pointerdown: function (p) {
      if (route(this, 'pointerdown', p)) return;
      if (this.inVol(p)) { this.dragVol = true; var v = Math.round(this.volAt(p.x) * 20) / 20; if (HB.audio && HB.audio.setVolume) HB.audio.setVolume(v); else HB.save.set('settings.volume', v); }
    },
    pointermove: function (p) {
      if (this.dragVol && p.down) { var v = Math.round(this.volAt(p.x) * 20) / 20; if (v !== this.vol()) { if (HB.audio && HB.audio.setVolume) HB.audio.setVolume(v); else HB.save.set('settings.volume', v); } return; }
      route(this, 'pointermove', p);
    },
    pointerup: function (p) { if (this.dragVol) { this.dragVol = false; sfx('click'); return; } route(this, 'pointerup', p); },
    key: function (k) { if (k === 'Escape') { if (this.modal) this.modal = null; else this.back(); } }
  };

  /* =====================================================================
   * RESULTADO (vitória / derrota / sobrevivência)
   * ===================================================================== */
  var LOSE_TIPS = [
    'Plante Orvalheiras logo no começo: orvalho cedo é defesa forte depois.',
    'Barreiras como o Coco-Muralha dão tempo para seus atiradores.',
    'Guarde a Romã-Bomba para quando vários zumbis se juntarem.',
    'Linhas com zumbis mais fortes precisam de dois ou três atiradores.',
    'Use o 2× só quando a defesa estiver firme!',
    'Os carrinhos salvam uma vez por linha. Depois, cuidado redobrado.'
  ];
  HB.scenes.result = stdHandlers({
    enter: function (r) {
      var self = this;
      r = r || {};
      this.r = r; this.t = 0; this.lv = LV(r.levelId) || {}; this.starFx = [false, false, false];
      this.isSurv = !!(r.survival || this.lv.survival);
      this.next = nextLevelId(r.levelId);
      this.tip = LOSE_TIPS[(Math.random() * LOSE_TIPS.length) | 0];
      this.checks = HB.levelStarChecks ? HB.levelStarChecks(this.lv, r.stats) : [true, false, false];
      this.texts = this.lv.starText || ['Vencer a fase', 'Não usar nenhum carrinho', 'Sem carrinho e sem perder plantas'];
      this.confetti = r.won ? new Confetti(60) : null;
      var prevBest = r.survival && typeof r.survival.prevBest === 'number' ? r.survival.prevBest : (HB.lastSurvivalBest || 0);
      this.waves = r.survival ? r.survival.waves : 0;
      this.record = this.isSurv && this.waves > prevBest;
      this.best = prog().survivalBest || 0;
      var lvId = r.levelId, world = this.lv.world || 1;
      var retry = function () { HB.lastSurvivalBest = prog().survivalBest || 0; HB.engine.go('battle', { levelId: lvId, plants: r.plants }); };
      var bw = 300, bh = 88, by = 616;
      this.buttons = [];
      if (this.isSurv) {
        this.buttons.push(btn({ x: 330, y: by, w: bw, h: bh, label: 'Jogar de novo', icon: 'restart', style: 'green', size: 30, onClick: retry }));
        this.buttons.push(btn({ x: 650, y: by, w: bw, h: bh, label: 'Título', icon: 'home', style: 'wood', size: 30, onClick: function () { HB.engine.go('title'); } }));
      } else if (r.won) {
        if (r.levelId === '3-6') this.buttons.push(btn({ x: 330, y: by, w: bw, h: bh, label: 'Ver o final', icon: 'trophy', style: 'gold', size: 30, onClick: function () { HB.engine.go('credits'); } }));
        else if (this.next) this.buttons.push(btn({ x: 330, y: by, w: bw, h: bh, label: 'Próxima fase', icon: 'play', style: 'green', size: 30, onClick: function () { HB.startLevel(self.next); } }));
        this.buttons.push(btn({ x: this.buttons.length ? 650 : 490, y: by, w: bw, h: bh, label: 'Mapa', icon: 'map', style: 'wood', size: 30,
          onClick: function () { HB.engine.go('map', { world: self.next && LV(self.next) && r.levelId !== '3-6' ? LV(self.next).world : world }); } }));
      } else {
        var canSeeds = this.lv.choosePlants && !this.lv.conveyor;
        var x0 = canSeeds ? 170 : 330;
        this.buttons.push(btn({ x: x0, y: by, w: bw, h: bh, label: 'Tentar de novo', icon: 'restart', style: 'green', size: 28, onClick: retry }));
        if (canSeeds) this.buttons.push(btn({ x: x0 + 320, y: by, w: bw, h: bh, label: 'Trocar sementes', icon: 'shovel', style: 'blue', size: 26, onClick: function () { HB.startLevel(lvId); } }));
        this.buttons.push(btn({ x: x0 + (canSeeds ? 640 : 320), y: by, w: bw, h: bh, label: 'Mapa', icon: 'map', style: 'wood', size: 30, onClick: function () { HB.engine.go('map', { world: world }); } }));
      }
      music(r.won ? 'win' : 'lose');
    },
    update: function (dt) {
      this.t += dt;
      if (this.confetti) this.confetti.update(dt);
      if (this.r.won && !this.isSurv) {
        for (var i = 0; i < 3; i++) {
          if (!this.starFx[i] && i < this.r.stars && this.t > 0.55 + i * 0.42) { this.starFx[i] = true; sfx('select', { pitch: 1 + i * 0.25 }); }
        }
      }
    },
    draw: function (ctx) {
      var r = this.r;
      if (HB.game && HB.game.levelId === r.levelId) HB.game.draw(ctx, { backdrop: true });
      else scenery(ctx, (worldOf(this.lv.world) || {}).theme || 'day');
      ui.dim(ctx, r.won ? 0.55 : 0.65);
      if (this.isSurv) this.drawSurvival(ctx);
      else if (r.won) this.drawWin(ctx);
      else this.drawLose(ctx);
      ui.drawAll(ctx, this.buttons);
    },
    drawWin: function (ctx) {
      var r = this.r, t = this.t, lv = this.lv, i;
      if (this.confetti) this.confetti.draw(ctx);
      var s = U.ease.outBack(Math.min(1, t / 0.45));
      ctx.save(); ctx.translate(W / 2, 74); ctx.scale(s, s);
      ui.text(ctx, r.levelId === '3-6' ? 'O Rei caiu!' : 'Vitória!', 0, 0, { size: 88, color: '#ffd23a', lw: 14 });
      ctx.restore();
      ui.text(ctx, 'Fase ' + r.levelId + ' · ' + (lv.title || ''), W / 2, 136, { size: 26, color: '#e8f5d0' });
      // estrelas
      for (i = 0; i < 3; i++) {
        var sx = W / 2 + (i - 1) * 92, sy = 200 + (i === 1 ? -10 : 0), size = i === 1 ? 84 : 72;
        art.icon(ctx, 'starEmpty', sx, sy, size);
        if (i < r.stars) {
          var k = U.clamp((t - 0.55 - i * 0.42) / 0.35, 0, 1);
          if (k > 0) {
            var ss = U.ease.outBack(k);
            ctx.save(); ctx.translate(sx, sy); ctx.scale(ss, ss); ctx.rotate((1 - k) * 1.2);
            art.icon(ctx, 'star', 0, 0, size);
            ctx.restore();
            if (k < 1) { ctx.globalAlpha = 1 - k; art.circle(ctx, sx, sy, size * (0.5 + k), 'rgba(255,240,140,0.6)', 0); ctx.globalAlpha = 1; }
          }
        }
      }
      if (r.stars > (r.prevStars || 0) && r.prevStars > 0 && t > 2) ui.text(ctx, 'Novo recorde de estrelas!', W / 2 + 290, 200, { size: 22, color: '#9be35f' });
      // prêmio
      var def = r.reward ? P(r.reward) : null;
      var cx = 400, cy = 400;
      if (def) {
        rays(ctx, cx, cy, 170, t, 'rgba(255,240,150,0.25)');
        var spinK = U.clamp((t - 0.3) / 1.8, 0, 1), ang = (1 - U.ease.outCubic(spinK)) * Math.PI * 6;
        var cs = Math.cos(ang), sc = 1.75 + Math.sin(t * 3) * 0.04;
        ctx.save(); ctx.translate(cx, cy); ctx.scale(sc * Math.max(0.04, Math.abs(cs)), sc);
        if (cs >= 0) HB.drawSeedCard(ctx, def, -37, -50, 74, 100, {}); else cardBack(ctx, -37, -50, 74, 100);
        ctx.restore();
        var tk = U.clamp((t - 1.6) / 0.4, 0, 1);
        ctx.globalAlpha = tk;
        ui.text(ctx, r.newPlant ? 'NOVA PLANTA!' : 'Prêmio', 600, 290, { size: 26, color: '#ff9a5a', align: 'left' });
        ui.text(ctx, def.name || r.reward, 600, 334, { size: 44, color: '#9be35f', align: 'left', maxWidth: 560 });
        var hh = ui.textBlock(ctx, def.desc || '', 600, 366, 540, { size: 22, align: 'left', lineH: 27 });
        var info = def.stats || ('Custo ' + def.cost + ' de orvalho');
        ui.text(ctx, info, 600, 382 + hh, { size: 19, color: '#ffe9a0', align: 'left', weight: 800, maxWidth: 560 });
        ctx.globalAlpha = 1;
      } else {
        rays(ctx, cx, cy, 160, t, 'rgba(255,240,150,0.22)');
        var ts = U.ease.outElastic(U.clamp((t - 0.3) / 1.2, 0, 1));
        ctx.save(); ctx.translate(cx, cy); ctx.scale(ts, ts);
        art.circle(ctx, 0, 0, 82, art.lin(ctx, 0, -82, 0, 82, '#fff6a0', '#f2b51e'), 4);
        art.icon(ctx, 'trophy', 0, 4, 100);
        ctx.restore();
        var msg = this.winMessage();
        ctx.globalAlpha = U.clamp((t - 0.8) / 0.4, 0, 1);
        ui.text(ctx, msg[0], 600, 330, { size: 40, color: '#fff27a', align: 'left', maxWidth: 600 });
        ui.textBlock(ctx, msg[1], 600, 366, 560, { size: 23, align: 'left', lineH: 28 });
        ctx.globalAlpha = 1;
      }
      // critérios das estrelas + resumo
      var st = r.stats || {};
      var cy2 = 540;
      ui.panel(ctx, 110, cy2 - 32, 1060, 92, { style: 'dark', r: 16, lw: 3 });
      for (i = 0; i < 3; i++) {
        var ix = 130 + [0, 300, 640][i], ok = this.checks[i];
        art.circle(ctx, ix + 16, cy2 - 6, 15, ok ? '#4fae2e' : '#8a2317', 2.5);
        art.icon(ctx, ok ? 'check' : 'close', ix + 16, cy2 - 6, 17, '#fff', 2);
        ui.text(ctx, this.texts[i] || '', ix + 40, cy2 - 6, { size: 18, align: 'left', weight: 800, maxWidth: i === 2 ? 370 : 250, color: ok ? '#e8f5d0' : '#d0b8a8' });
      }
      ui.text(ctx, 'Zumbis derrotados: ' + (st.zombiesKilled || 0) + '   ·   Plantas plantadas: ' + (st.plantsPlaced || 0) +
        '   ·   Plantas perdidas: ' + (st.plantsLost || 0) + '   ·   Tempo: ' + fmtTime(st.time), W / 2, cy2 + 32, { size: 17, weight: 700, color: '#cfe0bf', stroke: false });
    },
    winMessage: function () {
      var id = this.r.levelId, w = LV(id) ? worldOf(LV(id).world) : null;
      if (id === '1-8') return ['Mundo 1 concluído!', 'O Mundo 2 — Noite de Lua Cheia — e o modo Sobrevivência foram liberados!'];
      if (id === '2-8') return ['Troféu da Noite!', 'Você venceu o Brutamontes. A Tempestade na Feira espera por você!'];
      if (id === '3-6') return ['A feira está salva!', 'O Rei Momo Zumbi foi derrotado. Hora de comemorar!'];
      if (w && w.levels[w.levels.length - 1] === id) return [w.name + ' concluído!', 'Novas aventuras liberadas.'];
      return ['Fase concluída!', this.next ? 'A fase ' + this.next + (LV(this.next) && LV(this.next).title ? ' (' + LV(this.next).title + ')' : '') + ' foi liberada.' : 'Muito bem, jardineiro!'];
    },
    drawLose: function (ctx) {
      var t = this.t, r = this.r;
      var s = U.ease.outElastic(Math.min(1, t / 0.9));
      ctx.save(); ctx.translate(W / 2 + Math.sin(t * 20) * (t < 0.6 ? 3 : 0), 200); ctx.scale(s, s);
      ui.text(ctx, 'Os zumbis invadiram', 0, -48, { size: 76, color: '#9be35f', lw: 12 });
      ui.text(ctx, 'a horta!', 0, 40, { size: 76, color: '#9be35f', lw: 12 });
      ctx.restore();
      // zumbi comemorando
      var zid = (HB.game && HB.game.invader && HB.game.invader.id) || 'comum';
      if (!drawLiveZombie(ctx, zid, 1080, 600 + Math.abs(Math.sin(t * 5)) * -14, 1.0, t, { walk: 0.5, state: 'eat' })) drawLiveZombie(ctx, 'comum', 1080, 600, 1, t);
      ui.panel(ctx, 220, 340, 740, 170, { style: 'wood', r: 22 });
      ui.text(ctx, 'Fase ' + r.levelId + ' · ' + (this.lv.title || ''), 590, 378, { size: 26, color: '#fff27a', maxWidth: 680 });
      ui.text(ctx, 'Dica', 270, 430, { size: 22, color: '#9be35f', align: 'left' });
      ui.textBlock(ctx, this.tip, 330, 416, 600, { size: 22, align: 'left', lineH: 27 });
      var st = r.stats || {};
      ui.text(ctx, 'Zumbis derrotados: ' + (st.zombiesKilled || 0) + '  ·  Tempo: ' + fmtTime(st.time || (HB.game && HB.game.time)), 590, 545, { size: 20, weight: 800, color: '#e8d8c8' });
    },
    drawSurvival: function (ctx) {
      var t = this.t;
      var s = U.ease.outBack(Math.min(1, t / 0.5));
      ctx.save(); ctx.translate(W / 2, 110); ctx.scale(s, s);
      ui.text(ctx, 'Fim da Sobrevivência', 0, 0, { size: 72, color: '#d6a6ff', lw: 12 });
      ctx.restore();
      ui.panel(ctx, 340, 200, 600, 330, { style: 'wood', r: 24 });
      ui.text(ctx, 'Você aguentou', W / 2, 250, { size: 30, color: '#ffe9c2' });
      var n = Math.min(this.waves, Math.floor(U.clamp((t - 0.4) / 1.2, 0, 1) * this.waves + 0.0001));
      ui.text(ctx, String(n), W / 2, 330, { size: 110, color: '#fff27a', lw: 14 });
      ui.text(ctx, this.waves === 1 ? 'onda' : 'ondas', W / 2, 404, { size: 32, color: '#ffe9c2' });
      if (this.record && t > 1.7) {
        var p = 1 + Math.sin(t * 6) * 0.06;
        ctx.save(); ctx.translate(W / 2, 470); ctx.scale(p, p); ctx.rotate(-0.04);
        plaque(ctx, -170, -30, 340, 60, 'NOVO RECORDE!', { style: 'green', size: 32, color: '#fff27a' });
        ctx.restore();
      } else ui.text(ctx, 'Recorde: ' + this.best + ' ondas', W / 2, 470, { size: 28, color: '#9be35f' });
      var st = this.r.stats || {};
      ui.text(ctx, 'Zumbis derrotados: ' + (st.zombiesKilled || 0) + '  ·  Tempo: ' + fmtTime(st.time || (HB.game && HB.game.time)), W / 2, 566, { size: 20, weight: 800, color: '#e8d8c8' });
    },
    key: function (k) { if (k === 'Enter' && this.buttons[0]) this.buttons[0].onClick(); if (k === 'Escape') HB.engine.go('map'); }
  });

  /* =====================================================================
   * CRÉDITOS (depois da 3-6)
   * ===================================================================== */
  var CREDITS = [
    ['Horta Brava', 64, '#ffd23a'],
    ['', 30],
    ['Parabéns, jardineiro!', 40, '#9be35f'],
    ['O Rei Momo Zumbi foi derrotado', 28],
    ['e a feira voltou a ter paz (e pastel).', 28],
    ['', 40],
    ['Ideia, design e código', 26, '#ffe9a0'],
    ['Esquadrão Horta Brava', 32],
    ['', 24],
    ['Plantas · Zumbis · Fases · Sons · Efeitos', 26, '#ffe9a0'],
    ['Tudo desenhado e sintetizado em tempo real', 26],
    ['com HTML5 Canvas e WebAudio', 26],
    ['', 24],
    ['Agradecimento especial', 26, '#ffe9a0'],
    ['A você, por defender a horta até o fim!', 30],
    ['', 40],
    ['Experimente a Sobrevivência e tente 3★ em todas as fases.', 24, '#cfe0bf'],
    ['', 30]
  ];
  HB.scenes.credits = stdHandlers({
    enter: function () {
      this.t = 0; this.confetti = new Confetti(80);
      music('day');
      this.buttons = [
        btn({ x: 980, y: 616, w: 280, h: 84, label: 'Título', icon: 'home', style: 'wood', size: 30, onClick: function () { HB.engine.go('title'); } })
      ];
    },
    update: function (dt) { this.t += dt; this.confetti.update(dt); },
    draw: function (ctx) {
      var t = this.t, i;
      scenery(ctx, 'day');
      ctx.fillStyle = 'rgba(10,30,5,0.55)'; ctx.fillRect(0, 0, W, H);
      vignette(ctx, 0.4);
      this.confetti.draw(ctx);
      // rolagem
      var y = 560 - t * 46, total = 0;
      for (i = 0; i < CREDITS.length; i++) {
        var c = CREDITS[i];
        var yy = y + total;
        if (yy > 20 && yy < 580 && c[0]) {
          ctx.globalAlpha = U.clamp(Math.min((yy - 20) / 90, (580 - yy) / 60), 0, 1);
          ui.text(ctx, c[0], W / 2, yy, { size: c[1], color: c[2] || '#fff8e6', maxWidth: 1100 });
          ctx.globalAlpha = 1;
        }
        total += c[1] * 1.35;
      }
      if (y + total < 200) { ui.text(ctx, 'FIM', W / 2, 220, { size: 90, color: '#ff9a5a', lw: 14 }); ui.text(ctx, 'Obrigado por jogar Horta Brava!', W / 2, 310, { size: 34 }); }
      // desfile de plantas
      var ids = unlockedPlants();
      var n = Math.min(ids.length, 9);
      for (i = 0; i < n; i++) {
        var px = 70 + i * 104, hop = Math.abs(Math.sin(t * 3 + i * 0.7)) * 16;
        drawLivePlant(ctx, ids[i], px, 700 - hop, 0.72, t + i, { phase: i });
      }
      ui.drawAll(ctx, this.buttons);
    },
    key: function (k) { if (k === 'Escape' || k === 'Enter') HB.engine.go('title'); }
  });
})();
