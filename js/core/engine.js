/* Horta Brava — engine.js [core]
 * Loop de passo fixo (1/60 s) desacoplado da renderização, gerenciador de cenas com fade,
 * escala letterbox do canvas (DPR ≤ 2), tela cheia, overlay de retrato, pausa por visibilidade.
 *
 * Cena = objeto registrado em HB.scenes[nome] com métodos opcionais:
 *   enter(params, prevName)  exit(nextName)  update(dt)  draw(ctx)
 *   pointerdown(p) pointermove(p) pointerup(p)  key(key, event)
 *   blur()  (aba oculta / retrato)   focus()   resize()
 */
(function () {
  'use strict';
  var HB = window.HB, CFG = HB.CFG;
  HB.scenes = HB.scenes || {};

  var E = HB.engine = {
    canvas: null, ctx: null,
    renderScale: 1,          // pixels reais por unidade lógica
    cssScale: 1,             // pixels CSS por unidade lógica
    dpr: 1,
    time: 0,                 // tempo acumulado de passos (s, afetado por timeScale)
    realTime: 0,
    frame: 0, fps: 60,
    timeScale: 1,            // multiplicador global (debug, até 20x+)
    scene: null, sceneName: null, sceneParams: null,
    hidden: false,
    transitioning: false,
    dprLimit: Infinity,      // reduzido automaticamente se o aparelho não aguentar (qualidade adaptativa)
    portraitDismissed: false
  };

  var acc = 0, lastTs = 0, fpsAcc = 0, fpsFrames = 0;
  var fade = { a: 0, phase: 0, next: null, params: null };  // phase: 0 nada, 1 escurecendo, 2 clareando
  var FADE_T = 0.22;
  var resizeFns = [];
  var errCount = 0;

  function safe(label, fn) {
    try { return fn(); }
    catch (e) {
      if (errCount++ < 30) console.error('[HB] erro em ' + label + ':', e && e.stack ? e.stack : e);
    }
  }
  E.safe = safe;

  function callScene(method, a, b) {
    var s = E.scene;
    if (s && typeof s[method] === 'function') return safe(E.sceneName + '.' + method, function () { return s[method](a, b); });
  }
  E.callScene = callScene;

  function switchScene(name, params) {
    var next = HB.scenes[name];
    if (!next) { console.error('[HB] cena inexistente: ' + name); next = HB.scenes.title; name = 'title'; if (!next) return; }
    var prev = E.sceneName;
    callScene('exit', name);
    E.scene = next; E.sceneName = name; E.sceneParams = params || {};
    callScene('enter', E.sceneParams, prev);
  }

  /** troca de cena. opts.fade=false troca imediatamente (usado pelo debug). */
  E.go = function (name, params, opts) {
    if (!E.scene || (opts && opts.fade === false)) { fade.phase = 0; fade.a = 0; E.transitioning = false; switchScene(name, params); return; }
    fade.phase = 1; fade.next = name; fade.params = params; E.transitioning = true;
  };

  E.onResize = function (fn) { resizeFns.push(fn); };

  /* ---------------- input ---------------- */
  E.dispatch = function (type, p, ev) {
    if (E.transitioning && type !== 'key') return;
    if (type === 'key') callScene('key', p, ev);
    else callScene(type, p);
  };

  /* ---------------- escala ---------------- */
  function resize() {
    var wrap = document.getElementById('wrap') || document.body;
    var cs = window.getComputedStyle(wrap);
    var aw = wrap.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
    var ah = wrap.clientHeight - parseFloat(cs.paddingTop || 0) - parseFloat(cs.paddingBottom || 0);
    if (aw <= 0 || ah <= 0) { aw = window.innerWidth; ah = window.innerHeight; }
    var scale = Math.min(aw / CFG.W, ah / CFG.H);
    var cssW = Math.max(1, Math.floor(CFG.W * scale)), cssH = Math.max(1, Math.floor(CFG.H * scale));
    var dpr = Math.min(window.devicePixelRatio || 1, CFG.MAX_DPR, E.dprLimit);
    E.canvas.style.width = cssW + 'px'; E.canvas.style.height = cssH + 'px';
    var bw = Math.round(cssW * dpr), bh = Math.round(cssH * dpr);
    if (E.canvas.width !== bw || E.canvas.height !== bh) { E.canvas.width = bw; E.canvas.height = bh; }
    E.dpr = dpr; E.cssScale = cssW / CFG.W;
    var rs = bw / CFG.W;
    var changed = Math.abs(rs - E.renderScale) > 1e-6;
    E.renderScale = rs;
    if (changed && HB.art) HB.art.clearCache();
    for (var i = 0; i < resizeFns.length; i++) safe('onResize', resizeFns[i]);
    callScene('resize');
    updatePortrait();
  }
  E.resize = resize;

  /* ---------------- retrato ---------------- */
  E.isPortrait = function () { return window.innerHeight > window.innerWidth * 1.05; };
  function isTouchDevice() { return ('ontouchstart' in window) || (navigator.maxTouchPoints > 0); }
  function updatePortrait() {
    var el = document.getElementById('rotate');
    if (!el) return;
    var show = E.isPortrait() && isTouchDevice() && !E.portraitDismissed;
    var wasShown = !el.classList.contains('hidden');
    el.classList.toggle('hidden', !show);
    if (show && !wasShown) callScene('blur');
  }

  /* ---------------- tela cheia ---------------- */
  E.isFullscreen = function () { return !!(document.fullscreenElement || document.webkitFullscreenElement); };
  E.canFullscreen = function () {
    var el = document.documentElement;
    return !!(el.requestFullscreen || el.webkitRequestFullscreen) && document.fullscreenEnabled !== false;
  };
  /** chamar a partir de um toque/clique. Nunca lança. */
  E.toggleFullscreen = function () {
    try {
      if (E.isFullscreen()) {
        var ex = document.exitFullscreen || document.webkitExitFullscreen;
        if (ex) { var r = ex.call(document); if (r && r.catch) r.catch(function () { }); }
        return;
      }
      var el = document.documentElement;
      var req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!req) return;
      var pr = req.call(el, { navigationUI: 'hide' });
      var lock = function () {
        try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () { }); } catch (e) { }
      };
      if (pr && pr.then) pr.then(lock).catch(function () { }); else lock();
    } catch (e) { }
  };

  /* ---------------- qualidade adaptativa ----------------
   * Se a maioria dos quadros de uma janela de ~2,5 s passar de 1/40 s, baixa a resolução interna
   * do canvas um degrau (DPR 2 → 1,5 → 1,25 → 1). Nunca sobe de novo na mesma sessão (evita oscilar).
   */
  var perf = { n: 0, slow: 0, t: 0, cool: 3 };
  function perfSample(dt) {
    if (E.timeScale !== 1 || E.transitioning || dt > 1 || dt <= 0) return;
    if (perf.cool > 0) { perf.cool -= dt; return; }
    perf.n++; perf.t += dt; if (dt > 1 / 40) perf.slow++;
    if (perf.t < 2.5) return;
    var bad = perf.n >= 8 && perf.slow > perf.n * 0.6;
    perf.n = perf.slow = perf.t = 0;
    if (!bad || E.dpr <= 1) return;
    E.dprLimit = E.dpr > 1.5 ? 1.5 : E.dpr > 1.25 ? 1.25 : 1;
    perf.cool = 4;
    resize();
  }
  E.perfState = function () { return { dpr: E.dpr, dprLimit: E.dprLimit, renderScale: E.renderScale }; };

  /* ---------------- loop ---------------- */
  function update(dt) {
    E.time += dt;
    if (fade.phase === 1) {
      fade.a += dt / FADE_T;
      if (fade.a >= 1) { fade.a = 1; fade.phase = 2; switchScene(fade.next, fade.params); }
    } else if (fade.phase === 2) {
      fade.a -= dt / FADE_T;
      if (fade.a <= 0) { fade.a = 0; fade.phase = 0; E.transitioning = false; }
    }
    callScene('update', dt);
  }

  function draw() {
    var ctx = E.ctx, rs = E.renderScale;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#13200c'; ctx.fillRect(0, 0, E.canvas.width, E.canvas.height);
    ctx.setTransform(rs, 0, 0, rs, 0, 0);
    ctx.save();
    callScene('draw', ctx);
    ctx.restore();
    ctx.setTransform(rs, 0, 0, rs, 0, 0);
    if (fade.a > 0) { ctx.globalAlpha = Math.min(1, fade.a); ctx.fillStyle = '#0b1206'; ctx.fillRect(0, 0, CFG.W, CFG.H); ctx.globalAlpha = 1; }
    var st = HB.save && HB.save.settings();
    if (st && st.showFps) {
      ctx.font = 'bold 16px ' + CFG.FONT; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(CFG.W - 86, CFG.H - 26, 82, 22);
      ctx.fillStyle = '#9f9'; ctx.fillText(E.fps.toFixed(0) + ' fps', CFG.W - 80, CFG.H - 23);
    }
  }
  E.draw = draw;

  function frame(ts) {
    requestAnimationFrame(frame);
    if (!lastTs) lastTs = ts;
    var dtReal = Math.min(0.25, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    E.realTime += dtReal; E.frame++;
    fpsAcc += dtReal; fpsFrames++;
    if (fpsAcc >= 0.5) { E.fps = fpsFrames / fpsAcc; fpsAcc = 0; fpsFrames = 0; }
    if (E.hidden) return;
    perfSample(dtReal);
    acc += dtReal * E.timeScale;
    var maxSteps = Math.ceil(0.25 / CFG.STEP * Math.max(1, E.timeScale));
    var steps = 0;
    while (acc >= CFG.STEP && steps < maxSteps) { update(CFG.STEP); acc -= CFG.STEP; steps++; }
    if (steps >= maxSteps) acc = 0;
    safe('draw', draw);
  }

  /** inicializa canvas/input e entra na primeira cena */
  E.start = function (firstScene, params) {
    E.canvas = document.getElementById('game');
    E.ctx = E.canvas.getContext('2d', { alpha: false });
    HB.input.init(E.canvas, E.dispatch);
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () { setTimeout(resize, 150); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
    document.addEventListener('fullscreenchange', function () { setTimeout(resize, 50); });
    document.addEventListener('visibilitychange', function () {
      E.hidden = document.hidden;
      if (document.hidden) callScene('blur'); else { lastTs = 0; acc = 0; callScene('focus'); }
    });
    var btn = document.getElementById('rotate-btn');
    if (btn) btn.addEventListener('click', function () { E.portraitDismissed = true; updatePortrait(); resize(); });
    resize();
    switchScene(firstScene, params);
    requestAnimationFrame(frame);
  };
})();
