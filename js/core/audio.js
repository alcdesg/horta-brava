/* Horta Brava — audio.js [audio]
 * HB.audio: efeitos 100% sintetizados com WebAudio (nenhum arquivo) + música procedural com sequenciador.
 *
 * Contrato (ARCHITECTURE §13):
 *   HB.audio.unlock()            chamado pelo input no primeiro gesto (cria/resume o AudioContext; truque do iOS)
 *   HB.audio.play(name, opts)    toca efeito; opts {vol:0..1, pitch:multiplicador, pan:-1..1}
 *                                nomes desconhecidos tocam um blip genérico baixinho (nunca lança)
 *   HB.audio.music(name)         'menu'|'title'|'map'|'day'|'night'|'rain'|'boss'|'win'|'lose'|null (null = para, com fade)
 *   HB.audio.stopMusic()
 *   HB.audio.applySettings()     relê HB.save.settings() (sfx, music, volume)
 *   HB.audio.setVolume(v)        0..1 (também grava em settings)
 *   HB.audio.ready               true quando o contexto está rodando
 * Extras:
 *   HB.audio.has(name)           existe som com esse nome (ou alias)?
 *   HB.audio.vibrate(ms|padrão)  vibração curta (só toque; respeita settings.vibrate !== false)
 *   HB.audio.NAMES / TRACKS      listas de efeitos e músicas
 *   HB.audio.current()           nome da música atual
 *   HB.audio.renderOffline(name, seconds) -> Promise<{peak, rms}>  (teste: renderiza um efeito num OfflineAudioContext)
 *
 * Robustez: o contexto só nasce num gesto do usuário (sem avisos de autoplay), é suspenso quando a aba some,
 * repetições do mesmo som são limitadas (tempo real), há um orçamento global de vozes (20x de velocidade ou
 * HB.debug.step não inundam), compressor mestre evita clipping. Nada aqui lança exceção para fora.
 */
(function () {
  'use strict';
  var HB = window.HB;
  var AC = window.AudioContext || window.webkitAudioContext;

  var ctx = null, comp = null, master = null, sfxBus = null, musBus = null;
  var echoIn = null, echoDelay = null, echoFb = null;
  var noiseBuf = null;
  var gestured = false, hiddenSuspended = false;
  var OUT = null;                      // destino atual dos efeitos (sfxBus ou um bus offline)
  var SFX_LEVEL = 0.9, MUSIC_LEVEL = 0.34;

  function nowReal() { return (window.performance && performance.now ? performance.now() : Date.now()) / 1000; }
  function settings() {
    try { if (HB.save && HB.save.settings) return HB.save.settings(); } catch (e) { }
    return { sfx: true, music: true, volume: 0.8 };
  }
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function rnd(a, b) { return a + (b - a) * Math.random(); }

  /* =====================================================================
   * Contexto e mixagem
   * ===================================================================== */
  function buildGraph(c) {
    noiseBuf = noiseBuf && noiseBuf.sampleRate === c.sampleRate ? noiseBuf : makeNoise(c);
    var g = {};
    g.comp = c.createDynamicsCompressor();
    try {
      g.comp.threshold.value = -14; g.comp.knee.value = 10; g.comp.ratio.value = 6;
      g.comp.attack.value = 0.003; g.comp.release.value = 0.22;
    } catch (e) { }
    g.master = c.createGain(); g.master.gain.value = 0.8;
    g.comp.connect(g.master); g.master.connect(c.destination);
    g.sfx = c.createGain(); g.sfx.gain.value = SFX_LEVEL; g.sfx.connect(g.comp);
    return g;
  }
  function makeNoise(c) {
    var len = Math.floor(c.sampleRate * 1.5), b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  function ensure() {
    if (ctx) return ctx;
    if (!AC) return null;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
    } catch (e) {
      try { ctx = new AC(); } catch (e2) { ctx = null; return null; }
    }
    try {
      var g = buildGraph(ctx);
      comp = g.comp; master = g.master; sfxBus = g.sfx; OUT = sfxBus;
      musBus = ctx.createGain(); musBus.gain.value = MUSIC_LEVEL; musBus.connect(comp);
      // eco compartilhado da música (sinos da noite etc.)
      echoIn = ctx.createGain(); echoIn.gain.value = 1;
      echoDelay = ctx.createDelay(1.5); echoDelay.delayTime.value = 0.34;
      echoFb = ctx.createGain(); echoFb.gain.value = 0.33;
      var ef = ctx.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 2400;
      var eo = ctx.createGain(); eo.gain.value = 0.5;
      echoIn.connect(echoDelay); echoDelay.connect(ef); ef.connect(echoFb); echoFb.connect(echoDelay);
      ef.connect(eo); eo.connect(musBus);
      ctx.onstatechange = syncReady;
      A.applySettings();
    } catch (e) { ctx = null; return null; }
    return ctx;
  }

  function syncReady() {
    var was = A.ready;
    A.ready = !!(ctx && ctx.state === 'running');
    if (A.ready && !was) startScheduler();
    if (A.ready && gestured) removeGestureListeners();
    else if (!A.ready && gestured && !document.hidden) addGestureListeners();   // iOS "interrupted": próximo toque retoma
  }

  function resume() {
    if (!ctx) return;
    try {
      if (ctx.state !== 'running') {
        var pr = ctx.resume();
        if (pr && pr.then) pr.then(syncReady, function () { });
      }
    } catch (e) { }
  }

  /* desbloqueio: gesto do usuário (o input chama unlock; também escutamos por conta própria) */
  var GESTURES = ['pointerdown', 'touchstart', 'touchend', 'mousedown', 'keydown', 'click'];
  var listening = false;
  function onGesture() { A.unlock(); }
  function addGestureListeners() {
    if (listening) return; listening = true;
    for (var i = 0; i < GESTURES.length; i++) window.addEventListener(GESTURES[i], onGesture, true);
  }
  function removeGestureListeners() {
    if (!listening) return; listening = false;
    for (var i = 0; i < GESTURES.length; i++) window.removeEventListener(GESTURES[i], onGesture, true);
  }

  function silentKick() {
    // truque do iOS: tocar um buffer vazio dentro do gesto destrava a saída de áudio
    try {
      var b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource();
      s.buffer = b; s.connect(ctx.destination); s.start(0);
    } catch (e) { }
  }

  document.addEventListener('visibilitychange', function () {
    try {
      if (!ctx) return;
      if (document.hidden) {
        if (ctx.state === 'running') { hiddenSuspended = true; ctx.suspend(); }
      } else if (gestured) { hiddenSuspended = false; resume(); }
    } catch (e) { }
  });
  window.addEventListener('pageshow', function () { if (ctx && gestured && !document.hidden) resume(); });

  /* =====================================================================
   * Primitivas de síntese (efeitos). Todas recebem t (tempo absoluto do contexto).
   * c = contexto atual (online ou offline), dst = nó de destino.
   * ===================================================================== */
  var C = null, DST = null;   // contexto/destino em uso durante um play()

  function fq(f) { var ny = C.sampleRate * 0.45; return f < 20 ? 20 : f > ny ? ny : f; }
  /** oscilador com envelope percussivo. f1 = frequência final (rampa exponencial). */
  function T(type, f0, f1, t, dur, vol, att, dest) {
    var o = C.createOscillator(), g = C.createGain();
    o.type = type;
    o.frequency.setValueAtTime(fq(f0), t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(fq(f1), t + dur);
    att = att || 0.004;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || DST);
    o.start(t); o.stop(t + dur + 0.03);
    return o;
  }
  /** oscilador sustentado (ataque, platô, soltura) — para notas de jingle */
  function S(type, f, t, dur, vol, att, rel, dest, filt) {
    var o = C.createOscillator(), g = C.createGain();
    o.type = type; o.frequency.setValueAtTime(fq(f), t);
    att = att || 0.01; rel = rel || 0.08;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + att);
    g.gain.setValueAtTime(vol, t + Math.max(att, dur - rel));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    var out = g;
    if (filt) { var f2 = C.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = filt; f2.Q.value = 0.7; g.connect(f2); out = f2; }
    o.connect(g); out.connect(dest || DST);
    o.start(t); o.stop(t + dur + 0.03);
    return o;
  }
  /** ruído filtrado com envelope. ftype lowpass|highpass|bandpass; f0->f1 varredura do filtro */
  function N(t, dur, vol, ftype, f0, f1, q, att, dest) {
    var s = C.createBufferSource(), f = C.createBiquadFilter(), g = C.createGain();
    s.buffer = noiseBuf;
    f.type = ftype || 'lowpass';
    f.frequency.setValueAtTime(fq(f0 || 1200), t);
    if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(fq(Math.max(30, f1)), t + dur);
    f.Q.value = q || 0.8;
    att = att || 0.003;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || DST);
    var off = Math.random() * (noiseBuf.duration - dur - 0.1);
    s.start(t, Math.max(0, off)); s.stop(t + dur + 0.03);
    return f;
  }
  /** modulação de frequência (vibrato/FM) num oscilador */
  function FM(osc, rate, depth, t, dur, type) {
    var m = C.createOscillator(), mg = C.createGain();
    m.type = type || 'sine'; m.frequency.value = rate; mg.gain.value = depth;
    m.connect(mg); mg.connect(osc.frequency);
    m.start(t); m.stop(t + dur + 0.05);
  }
  /** tremolo (modula o ganho de um nó intermediário) — retorna o nó para conectar fontes */
  function trem(rate, depth, t, dur, dest) {
    var g = C.createGain(), m = C.createOscillator(), mg = C.createGain();
    g.gain.value = 1 - depth; m.type = 'square'; m.frequency.value = rate; mg.gain.value = depth;
    m.connect(mg); mg.connect(g.gain); g.connect(dest || DST);
    m.start(t); m.stop(t + dur + 0.05);
    return g;
  }
  function bell(f, t, dur, vol, dest) {
    T('sine', f, f, t, dur, vol, 0.002, dest);
    T('sine', f * 2.76, f * 2.76, t, dur * 0.4, vol * 0.25, 0.002, dest);
    T('sine', f * 5.4, f * 5.4, t, dur * 0.15, vol * 0.1, 0.002, dest);
  }
  function chime(notes, t, gap, dur, vol) {
    for (var i = 0; i < notes.length; i++) bell(notes[i], t + i * gap, dur, vol);
  }
  function kick(t, vol, f0) { T('sine', f0 || 150, 42, t, 0.28, vol); T('triangle', 320, 60, t, 0.05, vol * 0.4); }
  function crunch(t, vol, p) { N(t, 0.05, vol, 'bandpass', 1100 * p, 600 * p, 1.4); T('square', 140 * p, 70 * p, t, 0.05, vol * 0.35); }

  /* =====================================================================
   * Banco de efeitos. Cada def: { f(t, p, v), gap (s mín. entre repetições), jit (variação de tom),
   *   d (duração aproximada, p/ contar vozes), prio (2 = sempre toca, ignora orçamento), vib (haptics) }
   * p = multiplicador de tom já com variação; v = volume 0..1.
   * ===================================================================== */
  var SFX = {
    /* ---------- interface ---------- */
    click: { d: 0.06, gap: 0.03, jit: 0.04, prio: 2, f: function (t, p, v) {
      T('sine', 1000 * p, 620 * p, t, 0.045, 0.32 * v); N(t, 0.02, 0.12 * v, 'highpass', 3000, 3000);
    } },
    select: { d: 0.12, gap: 0.04, jit: 0.03, prio: 2, f: function (t, p, v) {
      T('triangle', 640 * p, 980 * p, t, 0.08, 0.32 * v); T('sine', 1320 * p, 1500 * p, t + 0.03, 0.08, 0.12 * v);
    } },
    seedLift: { d: 0.12, gap: 0.05, jit: 0.05, prio: 2, f: function (t, p, v) {
      T('sine', 420 * p, 900 * p, t, 0.09, 0.25 * v); N(t, 0.08, 0.08 * v, 'bandpass', 1500, 4000, 1.2);
    } },
    error: { d: 0.22, gap: 0.12, jit: 0, prio: 2, f: function (t, p, v) {
      S('square', 196 * p, t, 0.08, 0.13 * v, 0.004, 0.03, null, 1100);
      S('square', 156 * p, t + 0.1, 0.1, 0.13 * v, 0.004, 0.04, null, 1100);
    } },
    toggle: { d: 0.08, gap: 0.04, prio: 2, f: function (t, p, v) {
      T('triangle', 760 * p, 760 * p, t, 0.04, 0.25 * v); T('triangle', 1140 * p, 1140 * p, t + 0.04, 0.05, 0.22 * v);
    } },
    back: { d: 0.1, gap: 0.04, prio: 2, f: function (t, p, v) {
      T('triangle', 900 * p, 520 * p, t, 0.09, 0.28 * v);
    } },
    page: { d: 0.15, gap: 0.05, jit: 0.1, prio: 2, f: function (t, p, v) {
      N(t, 0.14, 0.18 * v, 'bandpass', 2500 * p, 5000 * p, 0.9, 0.03);
    } },
    /* ---------- plantar / orvalho ---------- */
    plant: { d: 0.2, gap: 0.04, jit: 0.07, prio: 2, vib: 12, f: function (t, p, v) {
      T('sine', 330 * p, 105 * p, t, 0.14, 0.55 * v);                 // "ploc"
      T('sine', 900 * p, 520 * p, t, 0.035, 0.22 * v);
      N(t, 0.1, 0.22 * v, 'lowpass', 1500, 300, 0.7);                  // terra
      N(t + 0.05, 0.09, 0.1 * v, 'bandpass', 700, 400, 1.2);
    } },
    plantDrop: { d: 0.18, gap: 0.04, jit: 0.07, prio: 2, vib: 10, f: function (t, p, v) {
      T('sine', 240 * p, 80 * p, t, 0.15, 0.5 * v); N(t, 0.1, 0.25 * v, 'lowpass', 900, 200, 0.7);
    } },
    shovel: { d: 0.3, gap: 0.06, jit: 0.06, prio: 2, f: function (t, p, v) {
      N(t, 0.16, 0.35 * v, 'bandpass', 900 * p, 400 * p, 1.6, 0.01);    // raspa
      T('triangle', 260 * p, 120 * p, t + 0.05, 0.18, 0.3 * v);
      N(t + 0.12, 0.14, 0.18 * v, 'lowpass', 600, 200);
    } },
    dew: { d: 0.4, gap: 0.05, jit: 0.04, prio: 2, f: function (t, p, v) {
      chime([1046.5 * p, 1318.5 * p, 1568 * p, 2093 * p], t, 0.045, 0.28, 0.16 * v);
      N(t, 0.25, 0.04 * v, 'highpass', 7000, 9000, 0.7, 0.05);
    } },
    coin: { d: 0.35, gap: 0.05, jit: 0.02, prio: 1, f: function (t, p, v) {
      S('square', 988 * p, t, 0.07, 0.09 * v, 0.003, 0.02, null, 4000);
      S('square', 1318.5 * p, t + 0.07, 0.24, 0.09 * v, 0.003, 0.2, null, 4000);
    } },
    produce: { d: 0.2, gap: 0.08, jit: 0.08, prio: 1, f: function (t, p, v) {
      T('sine', 520 * p, 980 * p, t, 0.09, 0.2 * v); T('sine', 760 * p, 1400 * p, t + 0.06, 0.1, 0.16 * v);
      bell(1760 * p, t + 0.1, 0.18, 0.05 * v);
    } },
    heal: { d: 0.5, gap: 0.15, jit: 0.04, prio: 1, f: function (t, p, v) {
      T('sine', 523 * p, 1046 * p, t, 0.3, 0.18 * v, 0.05); chime([784 * p, 1046.5 * p, 1318.5 * p], t + 0.08, 0.07, 0.3, 0.1 * v);
    } },
    /* ---------- tiros ---------- */
    shoot: { d: 0.1, gap: 0.035, jit: 0.1, prio: 0, f: function (t, p, v) {
      T('triangle', 620 * p, 210 * p, t, 0.07, 0.26 * v); N(t, 0.035, 0.12 * v, 'lowpass', 2500, 800);
    } },
    shootIce: { d: 0.18, gap: 0.035, jit: 0.08, prio: 0, f: function (t, p, v) {
      T('triangle', 640 * p, 230 * p, t, 0.07, 0.22 * v);
      T('sine', 2100 * p, 1500 * p, t, 0.14, 0.07 * v); N(t, 0.12, 0.06 * v, 'highpass', 6000, 8000);
    } },
    shootFire: { d: 0.2, gap: 0.04, jit: 0.08, prio: 0, f: function (t, p, v) {
      T('triangle', 560 * p, 190 * p, t, 0.08, 0.22 * v); N(t, 0.16, 0.16 * v, 'bandpass', 600, 1800, 0.8);
    } },
    spear: { d: 0.16, gap: 0.04, jit: 0.08, prio: 0, f: function (t, p, v) {
      N(t, 0.13, 0.42 * v, 'bandpass', 700 * p, 3200 * p, 1.6, 0.02); T('triangle', 480 * p, 900 * p, t, 0.08, 0.2 * v);
    } },
    lob: { d: 0.22, gap: 0.05, jit: 0.08, prio: 0, f: function (t, p, v) {
      T('sine', 180 * p, 420 * p, t, 0.14, 0.3 * v, 0.01); N(t, 0.12, 0.12 * v, 'bandpass', 500, 1500, 1);
      T('triangle', 900 * p, 700 * p, t + 0.02, 0.05, 0.08 * v);
    } },
    whoosh: { d: 0.25, gap: 0.05, jit: 0.1, prio: 0, f: function (t, p, v) {
      N(t, 0.22, 0.4 * v, 'bandpass', 400 * p, 2400 * p, 1.1, 0.06);
    } },
    puff: { d: 0.16, gap: 0.04, jit: 0.1, prio: 0, f: function (t, p, v) {
      N(t, 0.12, 0.32 * v, 'bandpass', 1300 * p, 600 * p, 1); T('sine', 520 * p, 300 * p, t, 0.08, 0.16 * v);
    } },
    /* ---------- impactos ---------- */
    hit: { d: 0.09, gap: 0.03, jit: 0.14, prio: 0, f: function (t, p, v) {
      N(t, 0.07, 0.32 * v, 'lowpass', 1800 * p, 400, 1);                // "splut"
      T('sine', 260 * p, 120 * p, t, 0.06, 0.28 * v);
    } },
    hitMetal: { d: 0.2, gap: 0.035, jit: 0.06, prio: 0, f: function (t, p, v) {
      metalClang(t, p, 0.85 * v, 0.16);
    } },
    metal: { d: 0.3, gap: 0.05, jit: 0.06, prio: 0, f: function (t, p, v) { metalClang(t, p, v, 0.28); } },
    armorBreak: { d: 0.45, gap: 0.06, jit: 0.06, prio: 1, f: function (t, p, v) {
      metalClang(t, p * 0.8, v, 0.3);
      N(t, 0.3, 0.3 * v, 'highpass', 2500, 1200, 0.7);
      T('triangle', 900 * p, 180 * p, t + 0.04, 0.3, 0.16 * v);
      T('square', 300 * p, 120 * p, t + 0.18, 0.12, 0.06 * v);         // quica no chão
    } },
    splat: { d: 0.16, gap: 0.04, jit: 0.12, prio: 0, f: function (t, p, v) {
      N(t, 0.13, 0.3 * v, 'lowpass', 900 * p, 200, 1.2); T('sine', 200 * p, 60 * p, t, 0.1, 0.3 * v);
    } },
    smash: { d: 0.45, gap: 0.08, jit: 0.06, prio: 1, vib: 30, f: function (t, p, v) {
      kick(t, 0.8 * v, 110 * p); N(t, 0.3, 0.45 * v, 'lowpass', 1200, 150, 0.8);
      crunch(t + 0.02, 0.3 * v, p); crunch(t + 0.07, 0.2 * v, p * 0.8);
    } },
    thump: { d: 0.3, gap: 0.06, jit: 0.08, prio: 0, f: function (t, p, v) {
      kick(t, 0.6 * v, 120 * p); N(t, 0.15, 0.2 * v, 'lowpass', 700, 150);
    } },
    jump: { d: 0.25, gap: 0.08, jit: 0.08, prio: 0, f: function (t, p, v) {
      var o = T('triangle', 220 * p, 640 * p, t, 0.18, 0.26 * v, 0.01); FM(o, 30, 25, t, 0.18);
      N(t, 0.06, 0.12 * v, 'lowpass', 1000, 400);
    } },
    bounce: { d: 0.25, gap: 0.06, jit: 0.08, prio: 0, f: function (t, p, v) {
      var o = T('sine', 300 * p, 520 * p, t, 0.18, 0.28 * v, 0.01); FM(o, 22, 40, t, 0.18);
    } },
    /* ---------- comer ---------- */
    chomp: { d: 0.16, gap: 0.09, jit: 0.1, prio: 0, f: function (t, p, v) {
      crunch(t, 0.5 * v, p); crunch(t + 0.08, 0.38 * v, p * 0.9);
    } },
    bite: { d: 0.3, gap: 0.08, jit: 0.08, prio: 1, f: function (t, p, v) {
      crunch(t, 0.34 * v, p); T('sine', 320 * p, 80 * p, t + 0.06, 0.2, 0.4 * v);   // "glup"
      N(t + 0.06, 0.12, 0.12 * v, 'lowpass', 600, 200);
    } },
    gulp: { d: 0.35, gap: 0.1, jit: 0.08, prio: 1, f: function (t, p, v) {
      var o = T('sine', 380 * p, 90 * p, t, 0.28, 0.45 * v, 0.02); FM(o, 14, 40, t, 0.28);
      N(t, 0.1, 0.15 * v, 'lowpass', 800, 200);
    } },
    burp: { d: 0.45, gap: 0.2, jit: 0.1, prio: 1, f: function (t, p, v) {
      var tr = trem(26, 0.6, t, 0.4), f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; f.connect(tr);
      var o = T('sawtooth', 120 * p, 78 * p, t, 0.4, 0.4 * v, 0.03, f); FM(o, 9, 12, t, 0.4);
    } },
    /* ---------- zumbis ---------- */
    groan: { d: 1.0, gap: 1.1, jit: 0.15, prio: 0, f: function (t, p, v) {
      moan(t, 130 * p, 0.95, 0.13 * v);
    } },
    zombieDie: { d: 0.6, gap: 0.08, jit: 0.12, prio: 1, f: function (t, p, v) {
      moan(t, 170 * p, 0.5, 0.12 * v, 0.55);
      N(t + 0.3, 0.2, 0.3 * v, 'lowpass', 500, 120); T('sine', 110, 45, t + 0.3, 0.2, 0.4 * v);   // tomba
    } },
    rise: { d: 0.6, gap: 0.15, jit: 0.1, prio: 1, f: function (t, p, v) {
      N(t, 0.55, 0.35 * v, 'lowpass', 300 * p, 900 * p, 0.9, 0.1); T('sine', 70 * p, 110 * p, t, 0.5, 0.3 * v, 0.1);
      moan(t + 0.25, 120 * p, 0.45, 0.07 * v);
    } },
    bossRoar: { d: 1.8, gap: 0.8, jit: 0.04, prio: 2, vib: [60, 40, 90], f: function (t, p, v) {
      moan(t, 72 * p, 1.6, 0.22 * v, 0.7); moan(t, 74.5 * p, 1.6, 0.18 * v, 0.7);
      N(t, 1.4, 0.4 * v, 'lowpass', 700, 150, 1.2, 0.12); kick(t, 0.7 * v, 90);
    } },
    hiss: { d: 0.5, gap: 0.2, jit: 0.1, prio: 0, f: function (t, p, v) {
      N(t, 0.45, 0.2 * v, 'highpass', 4000 * p, 6000 * p, 0.7, 0.05);
    } },
    land: { d: 0.3, gap: 0.08, jit: 0.1, prio: 0, f: function (t, p, v) {
      kick(t, 0.5 * v, 110 * p); N(t, 0.14, 0.25 * v, 'lowpass', 900, 200);
    } },
    umbrella: { d: 0.35, gap: 0.1, jit: 0.08, prio: 0, f: function (t, p, v) {
      N(t, 0.2, 0.3 * v, 'bandpass', 500 * p, 1400 * p, 1.2, 0.04);     // "fwump" do tecido
      T('triangle', 320 * p, 200 * p, t + 0.02, 0.12, 0.2 * v);
    } },
    stink: { d: 0.8, gap: 0.25, jit: 0.1, prio: 0, f: function (t, p, v) {
      var tr = trem(18, 0.5, t, 0.5), f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; f.connect(tr);
      T('sawtooth', 95 * p, 70 * p, t, 0.45, 0.35 * v, 0.03, f);
      N(t + 0.05, 0.6, 0.18 * v, 'bandpass', 700 * p, 300 * p, 1.5, 0.1);
    } },
    summon: { d: 1.4, gap: 0.5, jit: 0.04, prio: 1, f: function (t, p, v) {
      var n = [220, 261.6, 311.1, 370];                                  // acorde diminuto subindo
      for (var i = 0; i < n.length; i++) {
        var o = S('sawtooth', n[i] * p, t + i * 0.08, 1.1, 0.05 * v, 0.2, 0.5, null, 1200); FM(o, 6, 4, t, 1.2);
      }
      N(t, 1.2, 0.25 * v, 'lowpass', 200, 600, 1, 0.3); T('sine', 55, 80, t, 1.0, 0.3 * v, 0.2);
    } },
    bossDie: { d: 2.6, gap: 1.0, prio: 2, vib: [80, 50, 140], f: function (t, p, v) {
      moan(t, 90 * p, 2.0, 0.22 * v, 0.45); moan(t, 93 * p, 2.0, 0.16 * v, 0.45);
      boom(t + 0.6, p * 0.75, v * 0.9, 1.6);
      chime([523.25, 659.25, 783.99, 1046.5], t + 1.4, 0.09, 0.6, 0.12 * v);
    } },
    /* ---------- elementos ---------- */
    freeze: { d: 0.45, gap: 0.06, jit: 0.06, prio: 0, f: function (t, p, v) {
      T('sine', 2000 * p, 3100 * p, t, 0.2, 0.08 * v); chime([2637 * p, 3136 * p, 3951 * p], t + 0.02, 0.05, 0.22, 0.06 * v);
      N(t, 0.3, 0.12 * v, 'highpass', 5000, 9000, 0.7, 0.02);
    } },
    fire: { d: 0.9, gap: 0.12, jit: 0.06, prio: 1, vib: 25, f: function (t, p, v) {
      N(t, 0.85, 0.5 * v, 'bandpass', 300 * p, 1400 * p, 0.7, 0.06);
      N(t + 0.05, 0.7, 0.25 * v, 'lowpass', 600, 200, 0.7, 0.1);
      var o = T('sawtooth', 70 * p, 50 * p, t, 0.8, 0.12 * v, 0.08); FM(o, 13, 18, t, 0.8);
      for (var i = 0; i < 4; i++) N(t + 0.1 + Math.random() * 0.5, 0.03, 0.12 * v, 'highpass', 3000, 3000);   // estalos
    } },
    zap: { d: 0.3, gap: 0.05, jit: 0.1, prio: 0, f: function (t, p, v) {
      var o = T('sawtooth', 1800 * p, 160 * p, t, 0.2, 0.16 * v); FM(o, 70, 600, t, 0.2, 'square');
      N(t, 0.16, 0.16 * v, 'highpass', 3000, 6000, 0.7);
    } },
    thunder: { d: 2.4, gap: 1.0, jit: 0.08, prio: 2, vib: 20, f: function (t, p, v) {
      N(t, 0.12, 0.45 * v, 'highpass', 1500, 600, 0.6);                  // estalo
      N(t + 0.03, 2.2, 0.55 * v, 'lowpass', 900 * p, 90, 0.9, 0.05);      // ronco
      T('sine', 58 * p, 34, t + 0.05, 1.6, 0.35 * v, 0.1);
      N(t + 0.5, 1.3, 0.25 * v, 'lowpass', 300, 80, 0.8, 0.2);
    } },
    rain: { d: 1.2, gap: 1.0, prio: 0, f: function (t, p, v) { N(t, 1.1, 0.15 * v, 'highpass', 2000, 3000, 0.5, 0.3); } },
    splash: { d: 0.35, gap: 0.06, jit: 0.1, prio: 0, f: function (t, p, v) {
      N(t, 0.3, 0.3 * v, 'bandpass', 1800 * p, 500 * p, 0.8); T('sine', 600 * p, 1400 * p, t, 0.06, 0.1 * v);
    } },
    /* ---------- explosões ---------- */
    fuse: { d: 0.6, gap: 0.2, jit: 0.05, prio: 1, f: function (t, p, v) {
      var tr = trem(34, 0.7, t, 0.55);
      N(t, 0.55, 0.22 * v, 'highpass', 3500 * p, 5000 * p, 0.8, 0.03, tr);
      for (var i = 0; i < 5; i++) N(t + i * 0.1 + Math.random() * 0.05, 0.02, 0.12 * v, 'bandpass', 4000, 4000, 2);
    } },
    mineArm: { d: 0.35, gap: 0.1, jit: 0.02, prio: 1, f: function (t, p, v) {
      T('square', 1300 * p, 1300 * p, t, 0.03, 0.12 * v); T('square', 1300 * p, 1300 * p, t + 0.07, 0.03, 0.12 * v);
      bell(880 * p, t + 0.14, 0.2, 0.16 * v);
      N(t, 0.15, 0.15 * v, 'lowpass', 700, 200);
    } },
    explode: { d: 1.2, gap: 0.08, jit: 0.08, prio: 2, vib: 40, f: function (t, p, v) { boom(t, p, v, 1); } },
    boom: { d: 1.8, gap: 0.12, jit: 0.05, prio: 2, vib: [50, 30, 70], f: function (t, p, v) { boom(t, p * 0.8, v, 1.5); } },
    confetti: { d: 0.6, gap: 0.2, prio: 1, f: function (t, p, v) {
      T('sine', 500 * p, 1800 * p, t, 0.12, 0.12 * v, 0.01);              // "fiu"
      N(t, 0.06, 0.4 * v, 'bandpass', 2500, 1500, 0.9);                    // "pá"
      for (var i = 0; i < 8; i++) N(t + 0.08 + Math.random() * 0.45, 0.02, 0.1 * v, 'highpass', 4000 + Math.random() * 3000, 4000, 1);
    } },
    /* ---------- última defesa / ondas ---------- */
    mower: { d: 1.1, gap: 0.3, jit: 0.05, prio: 2, vib: 30, f: function (t, p, v) { engine(t, p, v, 1.0); } },
    wheelbarrow: { d: 1.1, gap: 0.3, jit: 0.05, prio: 2, vib: 30, f: function (t, p, v) { engine(t, p * 0.9, v, 1.0); } },
    wave: { d: 1.3, gap: 0.5, prio: 2, vib: [30, 40, 30], f: function (t, p, v) {
      // "uma grande horda se aproxima!": trompa em quinta + tambor
      kick(t, 0.6 * v, 100);
      var o1 = S('sawtooth', 220 * p, t, 1.1, 0.11 * v, 0.15, 0.4, null, 1300);
      var o2 = S('sawtooth', 330 * p, t, 1.1, 0.09 * v, 0.15, 0.4, null, 1300);
      o1.frequency.linearRampToValueAtTime(232 * p, t + 0.9); o2.frequency.linearRampToValueAtTime(348 * p, t + 0.9);
      FM(o1, 5, 3, t, 1.1); N(t, 0.8, 0.08 * v, 'lowpass', 400, 120, 0.7, 0.2);
    } },
    finalWave: { d: 1.8, gap: 0.6, prio: 2, vib: [60, 50, 60, 50, 120], f: function (t, p, v) {
      kick(t, 0.8 * v, 90); kick(t + 0.38, 0.8 * v, 90);
      N(t, 1.2, 0.18 * v, 'lowpass', 800, 100, 0.7, 0.01);
      var o = S('sawtooth', 294 * p, t + 0.1, 1.5, 0.11 * v, 0.1, 0.5, null, 1500);
      o.frequency.linearRampToValueAtTime(588 * p, t + 1.2); FM(o, 6, 8, t, 1.6);
      var o2 = S('sawtooth', 147 * p, t + 0.1, 1.5, 0.1 * v, 0.1, 0.5, null, 900);
      o2.frequency.linearRampToValueAtTime(294 * p, t + 1.2);
    } },
    ready: { d: 0.3, gap: 0.2, prio: 2, f: function (t, p, v) {
      T('triangle', 880 * p, 870 * p, t, 0.14, 0.3 * v); T('sine', 1760 * p, 1760 * p, t, 0.06, 0.1 * v);
      N(t, 0.04, 0.15 * v, 'bandpass', 2000, 2000, 2);
    } },
    go: { d: 0.8, gap: 0.3, prio: 2, vib: 20, f: function (t, p, v) {
      var n = [523.25, 659.25, 783.99, 1046.5];
      for (var i = 0; i < n.length; i++) S('sawtooth', n[i] * p, t, 0.55, 0.06 * v, 0.02, 0.3, null, 2600);
      kick(t, 0.6 * v); N(t, 0.6, 0.12 * v, 'highpass', 5000, 3000, 0.7, 0.01);   // prato
      T('triangle', 523.25 * p, 1046.5 * p, t, 0.12, 0.15 * v);
    } },
    /* ---------- prêmios ---------- */
    pop: { d: 0.25, gap: 0.08, jit: 0.04, prio: 2, f: function (t, p, v) {
      T('sine', 420 * p, 1250 * p, t, 0.08, 0.35 * v); N(t, 0.03, 0.2 * v, 'bandpass', 1800, 1800, 1.5);
      bell(2093 * p, t + 0.06, 0.2, 0.06 * v);
    } },
    star: { d: 0.6, gap: 0.08, jit: 0, prio: 2, f: function (t, p, v) {
      bell(1568 * p, t, 0.55, 0.2 * v); bell(2349 * p, t + 0.05, 0.4, 0.1 * v);
      N(t, 0.3, 0.04 * v, 'highpass', 8000, 9000, 0.7, 0.05);
    } },
    unlock: { d: 0.9, gap: 0.3, prio: 2, f: function (t, p, v) {
      chime([523.25 * p, 783.99 * p, 1046.5 * p, 1318.5 * p, 1568 * p], t, 0.07, 0.5, 0.16 * v);
      S('triangle', 261.6 * p, t, 0.6, 0.12 * v, 0.02, 0.3);
    } },
    reward: { d: 1.0, gap: 0.3, prio: 2, f: function (t, p, v) {
      chime([1046.5 * p, 1318.5 * p, 1568 * p, 2093 * p, 2637 * p], t, 0.06, 0.45, 0.13 * v);
      N(t, 0.8, 0.05 * v, 'highpass', 7000, 10000, 0.7, 0.2);
    } },
    win: { d: 2.4, gap: 1.0, prio: 2, vib: [20, 40, 20], f: function (t, p, v) { jingleWin(t, p, v); } },
    lose: { d: 2.8, gap: 1.0, prio: 2, vib: [90, 60, 160], f: function (t, p, v) { jingleLose(t, p, v); } }
  };

  // nomes alternativos que outros especialistas podem usar
  var ALIAS = {
    deny: 'error', buzz: 'error', denied: 'error', noDew: 'error',
    explosion: 'explode', bomb: 'explode', kaboom: 'boom', bigBoom: 'boom',
    die: 'zombieDie', death: 'zombieDie', zombieDeath: 'zombieDie',
    eat: 'chomp', munch: 'chomp', swallow: 'gulp', devour: 'gulp',
    ice: 'freeze', frost: 'freeze', chill: 'freeze', snow: 'freeze',
    electric: 'zap', shock: 'zap', lightning: 'zap', spark: 'zap',
    spike: 'spear', thorn: 'spear', needle: 'spear', catapult: 'lob', throw: 'lob',
    mine: 'mineArm', arm: 'mineArm', roar: 'bossRoar', boss: 'bossRoar',
    clang: 'metal', clank: 'metal', squash: 'smash', crush: 'smash', stomp: 'smash', slam: 'smash',
    hop: 'jump', pole: 'jump', landing: 'land', fall: 'land', fart: 'stink', gas: 'stink', stench: 'stink', call: 'summon', bossDeath: 'bossDie', parachute: 'umbrella', vault: 'jump', boing: 'bounce',
    flame: 'fire', burn: 'fire', ignite: 'fire', shootfire: 'shootFire', fireShot: 'shootFire', fireball: 'shootFire',
    iceShot: 'shootIce', shootFrost: 'shootIce', snowShot: 'shootIce',
    collect: 'dew', sparkle: 'dew', sun: 'dew', money: 'coin',
    dig: 'shovel', remove: 'shovel', grave: 'rise', emerge: 'rise', spawn: 'rise',
    spore: 'puff', poof: 'puff', fume: 'puff', blow: 'whoosh', swoosh: 'whoosh', swing: 'whoosh',
    victory: 'win', defeat: 'lose', gameOver: 'lose', fanfare: 'win', ding: 'star', levelUp: 'unlock', newPlant: 'unlock',
    bucket: 'metal', helmet: 'metal', shield: 'metal', armor: 'armorBreak',
    water: 'splash', heal2: 'heal', regen: 'heal', grow: 'heal',
    hover: 'select', tap: 'click', button: 'click', ui: 'click', pick: 'seedLift', place: 'plantDrop'
  };
  var GENERIC = { d: 0.08, gap: 0.05, jit: 0.05, prio: 0, f: function (t, p, v) { T('sine', 640 * p, 460 * p, t, 0.06, 0.12 * v); } };

  /* ---------- sons compostos ---------- */
  function metalClang(t, p, v, dur) {
    var f = C.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 800; f.connect(DST);
    T('square', 1250 * p, 1180 * p, t, dur * 0.6, 0.1 * v, 0.002, f);
    T('square', 1250 * 1.47 * p, 1250 * 1.45 * p, t, dur * 0.5, 0.08 * v, 0.002, f);
    T('triangle', 2950 * p, 2900 * p, t, dur, 0.09 * v, 0.002);
    T('sine', 4100 * p, 4050 * p, t, dur * 0.7, 0.05 * v, 0.002);
    N(t, 0.03, 0.2 * v, 'highpass', 2000, 2000);
  }
  function moan(t, f, dur, vol, fall) {
    var bp = C.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(520, t);
    bp.frequency.linearRampToValueAtTime(780, t + dur * 0.4); bp.frequency.linearRampToValueAtTime(420, t + dur);
    bp.Q.value = 2.2; bp.connect(DST);
    var o = C.createOscillator(), g = C.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t);
    o.frequency.linearRampToValueAtTime(f * 1.08, t + dur * 0.35);
    o.frequency.exponentialRampToValueAtTime(f * (fall || 0.82), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol * 2.4, t + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bp); o.start(t); o.stop(t + dur + 0.05);
    FM(o, 5.5, f * 0.03, t, dur);
  }
  function boom(t, p, v, size) {
    N(t, 0.9 * size, 0.85 * v, 'lowpass', 3500 * p, 120, 0.8, 0.002);
    T('sine', 120 * p, 32, t, 0.6 * size, 0.95 * v, 0.003);
    T('triangle', 220 * p, 40, t, 0.25, 0.4 * v);
    N(t, 0.08, 0.5 * v, 'highpass', 1500, 800, 0.6);
    for (var i = 0; i < 6; i++) N(t + 0.1 + Math.random() * 0.6 * size, 0.03, 0.12 * v, 'bandpass', 1500 + Math.random() * 2500, 1500, 1.5);
  }
  function engine(t, p, v, dur) {
    var f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; f.Q.value = 2;
    var tr = trem(22 * p, 0.55, t, dur); f.connect(tr);
    var o = C.createOscillator(), g = C.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(70 * p, t); o.frequency.exponentialRampToValueAtTime(130 * p, t + 0.35);
    o.frequency.exponentialRampToValueAtTime(110 * p, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.4 * v, t + 0.08);
    g.gain.setValueAtTime(0.4 * v, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(f); o.start(t); o.stop(t + dur + 0.05);
    N(t, dur, 0.12 * v, 'bandpass', 1200, 800, 1, 0.05);
    T('triangle', 500 * p, 300 * p, t, 0.1, 0.12 * v);  // puxada da corda
  }
  function jingleWin(t, p, v) {
    var arp = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    for (var i = 0; i < arp.length; i++) {
      S('square', arp[i] * p, t + i * 0.1, 0.12, 0.08 * v, 0.005, 0.05, null, 3000);
      T('triangle', arp[i] * p, arp[i] * p, t + i * 0.1, 0.2, 0.12 * v);
    }
    var t2 = t + 0.62, ch = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    for (i = 0; i < ch.length; i++) S('sawtooth', ch[i] * p, t2, 1.3, 0.045 * v, 0.02, 0.8, null, 2400);
    S('triangle', 130.8 * p, t2, 1.3, 0.25 * v, 0.01, 0.7);
    kick(t2, 0.6 * v); N(t2, 1.0, 0.1 * v, 'highpass', 6000, 3000, 0.7, 0.01);
    chime([2093 * p, 2637 * p, 3136 * p], t2 + 0.2, 0.08, 0.5, 0.06 * v);
  }
  function jingleLose(t, p, v) {
    var n = [392, 370, 349.2, 329.6], i, d = 0.36;
    for (i = 0; i < 4; i++) {
      var last = i === 3, dur = last ? 1.3 : d * 0.92;
      var o = S('sawtooth', n[i] * p, t + i * d, dur, 0.12 * v, 0.03, last ? 0.6 : 0.08, null, 1100);
      if (last) { FM(o, 6, 9, t + i * d + 0.2, dur); o.frequency.linearRampToValueAtTime(n[i] * p * 0.94, t + i * d + dur); }
      S('triangle', n[i] / 2 * p, t + i * d, dur, 0.14 * v, 0.02, 0.1);
    }
    S('sine', 82.4 * p, t + 3 * d, 1.3, 0.25 * v, 0.02, 0.7);
  }

  /* =====================================================================
   * Limitação de repetição e orçamento de vozes
   * ===================================================================== */
  var lastPlay = {};
  var VOICE_MAX = 26, BURST_MAX = 9, BURST_WIN = 0.06;
  var voiceEnds = new Float64Array(48), voiceIdx = 0;
  var recent = new Float64Array(16), recentIdx = 0;
  function activeVoices(now) { var n = 0; for (var i = 0; i < voiceEnds.length; i++) if (voiceEnds[i] > now) n++; return n; }
  function recentCount(nowR) { var n = 0; for (var i = 0; i < recent.length; i++) if (nowR - recent[i] < BURST_WIN) n++; return n; }

  /* ---------- haptics ---------- */
  var lastVib = 0;
  function vibrate(pattern) {
    try {
      if (!navigator.vibrate) return false;
      if (HB.save && HB.save.get && HB.save.get('settings.vibrate') === false) return false;
      if (HB.input && HB.input.isTouch && !HB.input.isTouch()) return false;
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return false;
      if (HB.engine && HB.engine.timeScale > 2.5) return false;
      var n = nowReal();
      if (n - lastVib < 0.12) return false;
      lastVib = n;
      return navigator.vibrate(pattern) !== false;
    } catch (e) { return false; }
  }

  /* =====================================================================
   * API pública
   * ===================================================================== */
  var A = HB.audio = {
    ready: false,
    NAMES: Object.keys(SFX),
    ALIASES: ALIAS,
    TRACKS: [],
    stats: { played: 0, throttled: 0, budget: 0, unknown: {} },

    unlock: function () {
      try {
        // Chrome: só criar/retomar com ativação real (pointerdown de toque não conta; touchend/click contam)
        if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
        gestured = true;
        var fresh = !ctx;
        if (!ensure()) return;
        if (fresh || ctx.state !== 'running') silentKick();
        resume();
        syncReady();
      } catch (e) { }
    },

    has: function (name) { return !!(SFX[name] || SFX[ALIAS[name]]); },

    play: function (name, opts) {
      try {
        var def = SFX[name] || SFX[ALIAS[name]];
        if (!def) { A.stats.unknown[name] = (A.stats.unknown[name] || 0) + 1; def = GENERIC; }
        var nowR = nowReal();
        var key = def === GENERIC ? '?' + name : name;
        var lp = lastPlay[key];
        if (lp !== undefined && nowR - lp < def.gap) { A.stats.throttled++; return; }
        if (def.vib) vibrate(def.vib);
        if (!ctx || ctx.state !== 'running' || document.hidden) return;
        var s = settings();
        if (!s.sfx) return;
        var now = ctx.currentTime;
        if (def.prio !== 2) {
          if (recentCount(nowR) >= BURST_MAX || activeVoices(now) >= VOICE_MAX) { A.stats.budget++; return; }
          // muita velocidade (debug 20x) = menos sons de combate repetitivos
          if (def.prio === 0 && HB.engine && HB.engine.timeScale > 3 && Math.random() < 0.6) { A.stats.budget++; return; }
        }
        lastPlay[key] = nowR;
        recent[recentIdx] = nowR; recentIdx = (recentIdx + 1) % recent.length;
        voiceEnds[voiceIdx] = now + (def.d || 0.3); voiceIdx = (voiceIdx + 1) % voiceEnds.length;

        var vol = opts && opts.vol !== undefined ? Math.max(0, Math.min(1.5, +opts.vol || 0)) : 1;
        if (vol <= 0) return;
        var pitch = (opts && opts.pitch > 0 ? +opts.pitch : 1) * (1 + (Math.random() * 2 - 1) * (def.jit || 0));
        C = ctx; DST = sfxBus;
        if (opts && opts.pan && ctx.createStereoPanner) {
          var pn = ctx.createStereoPanner(); pn.pan.value = Math.max(-1, Math.min(1, opts.pan)); pn.connect(sfxBus); DST = pn;
        }
        def.f(now + 0.004, pitch, vol);
        A.stats.played++;
      } catch (e) { }
    },

    vibrate: vibrate,

    music: function (name) {
      try {
        var key = resolveTrack(name);
        if (key === wantTrack && (key === null || (cur && cur.key === key && !cur.fading))) return;
        wantTrack = key;
        if (ctx && A.ready) switchTrack();
      } catch (e) { }
    },
    stopMusic: function () { A.music(null); },
    current: function () { return wantTrack; },

    applySettings: function () {
      try {
        var s = settings();
        if (!master) return;
        var t = ctx.currentTime;
        var vol = s.volume === undefined ? 0.8 : Math.max(0, Math.min(1, +s.volume));
        master.gain.setTargetAtTime(vol, t, 0.03);
        sfxBus.gain.setTargetAtTime(s.sfx ? SFX_LEVEL : 0, t, 0.03);
        musBus.gain.setTargetAtTime(s.music ? MUSIC_LEVEL : 0, t, 0.08);
        musicOn = s.music !== false;
      } catch (e) { }
    },
    setVolume: function (v) {
      try { if (HB.save) HB.save.set('settings.volume', Math.max(0, Math.min(1, +v || 0))); } catch (e) { }
      A.applySettings();
    },

    /** teste: renderiza um efeito (ou trilha, com prefixo 'music:') offline e devolve pico/RMS */
    renderOffline: function (name, seconds) {
      var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!OAC) return Promise.resolve(null);
      seconds = seconds || 1.5;
      var oc = new OAC(1, Math.ceil(44100 * seconds), 44100);
      var g = buildGraph(oc), saveC = C, saveD = DST;
      try {
        C = oc; DST = g.sfx;
        if (name.indexOf('music:') === 0) {
          var tk = TRACKDEFS[resolveTrack(name.slice(6))];
          var inst = { def: prep(tk), key: name, step: 0, next: 0.05, gain: g.sfx, send: g.sfx, fading: false, endAt: 1e9 };
          makeTrackNodes(inst, g.sfx, null);
          while (inst.next < seconds - 0.3) stepTrack(inst);
        } else {
          var def = SFX[name] || SFX[ALIAS[name]] || GENERIC;
          def.f(0.02, 1, 1);
        }
      } finally { C = saveC; DST = saveD; }
      return oc.startRendering().then(function (buf) {
        var d = buf.getChannelData(0), peak = 0, sum = 0;
        for (var i = 0; i < d.length; i++) { var a = Math.abs(d[i]); if (a > peak) peak = a; sum += d[i] * d[i]; }
        return { peak: peak, rms: Math.sqrt(sum / d.length) };
      });
    }
  };

  /* =====================================================================
   * Música procedural: sequenciador em semicolcheias com agendamento antecipado.
   * Notação: melodia/baixo em colcheias (8 por compasso): 'C5' nota, '-' sustenta, '.' pausa.
   * Baixo usa graus do acorde: R raiz, 3 terça, 5 quinta, O oitava, 7 sétima, L quinta abaixo.
   * Arpejo em semicolcheias (16 por compasso): dígitos = índice da nota do acorde.
   * Bateria: 16 caracteres por compasso: x forte, o fraco, . nada. k bumbo, s caixa, c palma,
   *   h chimbal, r aro/bloco, t tom; crash nos compassos de 'crash'.
   * ===================================================================== */
  var TRACKDEFS = {
    menu: {
      bpm: 100, swing: 0.14, echo: 0.3,
      chords: 'C Am F G C Am Dm G',
      lead: { inst: 'marimba', vol: 0.24 },
      melody: [
        'G4 C5 E5 - D5 C5 D5 E5', 'C5 - A4 - . . E5 D5', 'C5 A4 F4 A4 C5 - D5 -', 'B4 - G4 - . . . .',
        'G4 C5 E5 - D5 C5 G5 -', 'E5 - C5 - . A4 C5 E5', 'F5 - E5 - D5 - C5 -', 'D5 - - B4 C5 - . .'
      ],
      bass: { inst: 'pluckBass', vol: 0.22, pat: 'R . 5 . O . 5 .' },
      pad: { vol: 0.035, cutoff: 1400 },
      drums: { k: 'x.......x.......', r: '....o.......o...', h: '..o...o...o...o.' }
    },
    day: {
      bpm: 118, swing: 0.12, echo: 0.25,
      chords: 'G Em C D G Em Am D',
      lead: { inst: 'square', vol: 0.085, cutoff: 2300 },
      melody: [
        'B4 D5 G5 - F#5 G5 A5 G5', 'E5 - - G5 B4 - . .', 'C5 E5 G5 - E5 G5 A5 G5', 'F#5 - E5 - D5 - . .',
        'B4 D5 G5 - F#5 G5 B5 A5', 'G5 - E5 - B4 - E5 F#5', 'A5 - G5 - E5 - C5 E5', 'F#5 - A5 - D5 - . .'
      ],
      arp: { inst: 'marimba', vol: 0.07, pat: '0.2.1.2.0.2.1.2.', oct: 12 },
      bass: { inst: 'pluckBass', vol: 0.24, pat: 'R . O . 5 . O 5' },
      drums: { k: 'x.......x.......', c: '....o.......o...', h: 'o.o.o.o.o.o.o.o.' }
    },
    night: {
      bpm: 84, swing: 0, echo: 0.36, echoFb: 0.4, send: 0.45,
      chords: 'Am F Dm E Am F G E',
      lead: { inst: 'bell', vol: 0.15 },
      melody: [
        'A4 - C5 - E5 - . .', 'F5 - E5 - C5 - . .', 'D5 - F5 - A5 - G5 F5', 'E5 - - - G#4 - . .',
        'A4 - C5 - E5 - A5 -', 'G5 - F5 - E5 - C5 -', 'D5 - B4 - G4 - B4 D5', 'E5 - - - . . . .'
      ],
      arp: { inst: 'glass', vol: 0.035, pat: '0...2...1...2...', oct: 12 },
      bass: { inst: 'sub', vol: 0.26, pat: 'R - - - 5 - - -' },
      pad: { vol: 0.05, cutoff: 900 },
      drums: { k: 'x...............', r: '........o.......', h: '....o.......o..o' }
    },
    rain: {
      bpm: 126, swing: 0, echo: 0.24,
      chords: 'Dm Bb C A Dm Bb Gm A',
      lead: { inst: 'strings', vol: 0.075, cutoff: 1700 },
      melody: [
        'D5 - - E5 F5 - E5 D5', 'D5 - C5 - A#4 - - .', 'C5 - - D5 E5 - G5 -', 'E5 - - - C#5 - A4 -',
        'A5 - - G5 F5 - E5 F5', 'D5 - - - F5 - D5 -', 'G5 - F5 - E5 - D5 -', 'C#5 - - - E5 - A5 -'
      ],
      arp: { inst: 'stacc', vol: 0.05, pat: '0120012001200120', oct: 0 },
      bass: { inst: 'sawBass', vol: 0.12, pat: 'R R O R R R O R' },
      drums: { k: 'x.....x.x.......', s: '....x.......x...', h: 'o.o.o.o.o.o.o.o.' },
      fill: { k: 'x.....x.x.......', s: '....x.......x...', t: '........x.x.xxxx' },
      crash: [0]
    },
    boss: {
      bpm: 144, swing: 0, echo: 0.21,
      chords: 'Em Em C D Em Em C B',
      lead: { inst: 'brass', vol: 0.085, cutoff: 1900 },
      melody: [
        'E5 - . E5 G5 - F#5 -', 'E5 - . B4 D5 - E5 -', 'G5 - . G5 A5 - G5 E5', 'F#5 - - - D5 - . .',
        'E5 - . E5 G5 - B5 -', 'A5 - G5 - F#5 - E5 -', 'C6 - B5 - A5 - G5 -', 'F#5 - - - D#5 - B4 -'
      ],
      bass: { inst: 'sawBass', vol: 0.14, pat: 'R R R R O R 5 R' },
      drums: { k: 'x...x...x...x...', s: '....x.......x..o', h: '..x...x...x...x.' },
      fill: { k: 'x...x...x...x...', s: '....x...x.x.xxxx', t: 'x.x.............' },
      crash: [0, 4]
    },
    win: {
      bpm: 108, swing: 0.12, echo: 0.28,
      chords: 'C F G C',
      lead: { inst: 'marimba', vol: 0.24 },
      melody: ['E5 G5 C6 - G5 - E5 -', 'F5 A5 C6 - A5 - F5 -', 'G5 - B5 - D6 - B5 G5', 'C6 - - - G5 - . .'],
      bass: { inst: 'pluckBass', vol: 0.22, pat: 'R . 5 . R . 5 .' },
      pad: { vol: 0.04, cutoff: 1600 },
      drums: { k: 'x.......x.......', h: '..o...o...o...o.', r: '....o.......o...' }
    },
    lose: {
      bpm: 72, swing: 0, echo: 0.4, echoFb: 0.38, send: 0.4,
      chords: 'Am Dm E Am',
      lead: { inst: 'bell', vol: 0.14 },
      melody: ['E5 - - - C5 - - -', 'D5 - - - F5 - E5 -', 'B4 - - - G#4 - - -', 'A4 - - - - - . .'],
      bass: { inst: 'sub', vol: 0.24, pat: 'R - - - - - - -' },
      pad: { vol: 0.05, cutoff: 800 },
      drums: {}
    }
  };
  var TRACK_ALIAS = {
    title: 'menu', map: 'menu', almanac: 'menu', seeds: 'menu', settings: 'menu', credits: 'menu', result: 'win',
    victory: 'win', defeat: 'lose', gameover: 'lose', storm: 'rain', fog: 'night', moon: 'night', pool: 'day',
    roof: 'day', survival: 'boss', final: 'boss', horde: 'boss'
  };
  A.TRACKS = Object.keys(TRACKDEFS);

  function resolveTrack(name) {
    if (name === null || name === undefined || name === false || name === '') return null;
    name = String(name);
    if (TRACKDEFS[name]) return name;
    var low = name.toLowerCase();
    if (TRACKDEFS[low]) return low;
    if (TRACK_ALIAS[low]) return TRACK_ALIAS[low];
    for (var k in TRACKDEFS) if (low.indexOf(k) >= 0) return k;
    return 'day';
  }

  var NOTE_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function parseNote(s) {
    var m = /^([A-G])(#|b)?(-?\d)$/.exec(s);
    if (!m) return null;
    return 12 * (+m[3] + 1) + NOTE_PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  }
  var QUAL = { '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], dim: [0, 3, 6], sus: [0, 5, 7] };
  function parseChord(s) {
    var m = /^([A-G])(#|b)?(m7|m|7|dim|sus)?$/.exec(s) || ['', 'C', '', ''];
    var pc = NOTE_PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
    pc = (pc + 12) % 12;
    var root = 60 + pc - (pc >= 7 ? 12 : 0);      // G3..F#4
    var iv = QUAL[m[3] || ''], notes = [];
    for (var i = 0; i < iv.length; i++) notes.push(root + iv[i]);
    return { root: root, notes: notes, third: iv[1] };
  }
  /** transforma linhas em colcheias em eventos {i (colcheia absoluta), midi, len} */
  function parseLine(bars) {
    var ev = [], idx = 0, lastE = null;
    for (var b = 0; b < bars.length; b++) {
      var tok = bars[b].trim().split(/\s+/);
      for (var j = 0; j < 8; j++, idx++) {
        var x = tok[j] || '.';
        if (x === '-') { if (lastE) lastE.len++; continue; }
        if (x === '.') { lastE = null; continue; }
        lastE = { i: idx, v: x, len: 1 };
        ev.push(lastE);
      }
    }
    var byIdx = [];
    for (var e = 0; e < ev.length; e++) byIdx[ev[e].i] = ev[e];
    return byIdx;
  }
  function prep(def) {
    if (def._p) return def;
    var ch = def.chords.split(/\s+/), bars = ch.length;
    def._bars = bars;
    def._chords = ch.map(parseChord);
    def._mel = def.melody ? parseLine(def.melody) : [];
    for (var k in def._mel) { var e = def._mel[k]; e.midi = parseNote(e.v); }
    if (def.bass) {
      var bl = []; for (var i = 0; i < bars; i++) bl.push(def.bass.pat);
      def._bass = parseLine(bl);
    }
    def._p = true;
    return def;
  }

  var cur = null, old = [], wantTrack = null, musicOn = true, schedTimer = null;
  var LOOKAHEAD = 0.22, TICK_MS = 50, FADE = 1.1;

  function makeTrackNodes(inst, dest, send) {
    var c = C;
    inst.gain = c.createGain(); inst.gain.connect(dest);
    inst.leadF = c.createBiquadFilter(); inst.leadF.type = 'lowpass';
    inst.leadF.frequency.value = (inst.def.lead && inst.def.lead.cutoff) || 2400; inst.leadF.Q.value = 1;
    inst.leadF.connect(inst.gain);
    inst.bassF = c.createBiquadFilter(); inst.bassF.type = 'lowpass'; inst.bassF.frequency.value = 650; inst.bassF.Q.value = 3;
    inst.bassF.connect(inst.gain);
    inst.padF = c.createBiquadFilter(); inst.padF.type = 'lowpass';
    inst.padF.frequency.value = (inst.def.pad && inst.def.pad.cutoff) || 1200; inst.padF.connect(inst.gain);
    inst.send = null;
    if (send) { inst.send = c.createGain(); inst.send.gain.value = inst.def.send || 0.25; inst.send.connect(send); }
  }

  function switchTrack() {
    var t = ctx.currentTime;
    if (cur && (!wantTrack || cur.key !== wantTrack || cur.fading)) {
      fadeOut(cur, t); old.push(cur); cur = null;
    }
    if (wantTrack && !cur) {
      C = ctx;
      var def = prep(TRACKDEFS[wantTrack]);
      var inst = { key: wantTrack, def: def, step: 0, next: t + 0.12, fading: false, endAt: 1e12 };
      makeTrackNodes(inst, musBus, echoIn);
      inst.gain.gain.setValueAtTime(0.0001, t);
      inst.gain.gain.exponentialRampToValueAtTime(1, t + (old.length ? FADE : 0.25));
      try {
        echoDelay.delayTime.setTargetAtTime(def.echo || 0.3, t, 0.1);
        echoFb.gain.setTargetAtTime(def.echoFb || 0.3, t, 0.1);
      } catch (e) { }
      cur = inst;
    }
    startScheduler();
  }
  function fadeOut(inst, t) {
    inst.fading = true; inst.endAt = t + FADE;
    try {
      inst.gain.gain.cancelScheduledValues(t);
      inst.gain.gain.setValueAtTime(Math.max(0.0001, inst.gain.gain.value), t);
      inst.gain.gain.exponentialRampToValueAtTime(0.0001, t + FADE);
    } catch (e) { }
  }
  function startScheduler() {
    if (schedTimer || !ctx || !A.ready) return;
    if (wantTrack && (!cur || cur.key !== wantTrack)) { switchTrack(); return; }
    if (!cur && !old.length) return;
    schedTimer = setInterval(tick, TICK_MS);
    tick();
  }
  function stopScheduler() { if (schedTimer) { clearInterval(schedTimer); schedTimer = null; } }

  function tick() {
    try {
      if (!ctx || ctx.state !== 'running') return;
      var now = ctx.currentTime, horizon = now + LOOKAHEAD;
      C = ctx;
      if (cur) {
        if (cur.next < now - 0.15) { cur.next = now + 0.05; }      // atrasou (aba ocupada): pula notas velhas
        while (cur.next < horizon) stepTrack(cur);
      }
      for (var i = old.length - 1; i >= 0; i--) {
        var o = old[i];
        if (now > o.endAt + 0.2) { try { o.gain.disconnect(); if (o.send) o.send.disconnect(); } catch (e) { } old.splice(i, 1); continue; }
        if (o.next < now - 0.15) o.next = now + 0.05;
        while (o.next < horizon && o.next < o.endAt) stepTrack(o);
      }
      if (!cur && !old.length) stopScheduler();
    } catch (e) { }
  }

  function stepTrack(inst) {
    var def = inst.def, sd = 60 / def.bpm / 4;
    var total = def._bars * 16, s = inst.step % total, bar = (s / 16) | 0, pos = s & 15;
    var t = inst.next + ((pos & 1) ? sd * (def.swing || 0) : 0);
    if (musicOn) playStep(inst, def, s, bar, pos, t, sd);
    inst.step++;
    inst.next += sd;
  }

  function playStep(inst, def, s, bar, pos, t, sd) {
    var ch = def._chords[bar], i;
    // bateria
    var dr = (def.fill && bar === def._bars - 1) ? def.fill : def.drums;
    if (dr) {
      for (var k in dr) {
        var pat = dr[k], c = pat.charAt(pos % pat.length);
        if (c === 'x' || c === 'o') drum(k, t, c === 'x' ? 1 : 0.5, inst.gain);
      }
    }
    if (def.crash && pos === 0 && def.crash.indexOf(bar) >= 0) drum('crash', t, 1, inst.gain);
    // pad (acorde inteiro no começo do compasso)
    if (def.pad && pos === 0) {
      for (i = 0; i < ch.notes.length; i++) padNote(mtof(ch.notes[i]), t, sd * 16, def.pad.vol, inst.padF);
    }
    // arpejo
    if (def.arp) {
      var ac = def.arp.pat.charAt(pos);
      if (ac >= '0' && ac <= '9') {
        var ai = +ac, n = ch.notes[ai % ch.notes.length] + 12 * ((ai / ch.notes.length) | 0) + (def.arp.oct || 0);
        inst_(def.arp.inst, mtof(n), t, sd * 1.5, def.arp.vol, inst);
      }
    }
    if (pos & 1) return;
    var ei = bar * 8 + (pos >> 1);
    // baixo
    if (def._bass) {
      var be = def._bass[ei];
      if (be) {
        var semi = be.v === 'R' ? 0 : be.v === '5' ? 7 : be.v === 'O' ? 12 : be.v === '3' ? ch.third : be.v === '7' ? 10 : be.v === 'L' ? -5 : 0;
        inst_(def.bass.inst, mtof(ch.root - 12 + semi), t, be.len * sd * 2, def.bass.vol, inst);
      }
    }
    // melodia
    var me = def._mel[ei];
    if (me && me.midi) inst_(def.lead.inst, mtof(me.midi), t, me.len * sd * 2, def.lead.vol, inst);
  }

  /* instrumentos da música */
  function inst_(name, f, t, dur, vol, inst) {
    var dst = inst.gain;
    switch (name) {
      case 'marimba':
        T('sine', f, f, t, 0.42, vol, 0.003, dst); T('sine', f * 4, f * 4, t, 0.06, vol * 0.25, 0.002, dst);
        T('triangle', f * 2, f * 2, t, 0.12, vol * 0.18, 0.002, dst); break;
      case 'square':
        S('square', f, t, Math.max(0.09, dur * 0.9), vol, 0.008, 0.06, inst.leadF);
        S('triangle', f * 2, t, Math.max(0.09, dur * 0.6), vol * 0.5, 0.008, 0.05, inst.leadF); break;
      case 'bell':
        bell(f, t, Math.max(1.2, dur * 1.5), vol, dst); if (inst.send) bell(f, t, 0.8, vol * 0.8, inst.send); break;
      case 'glass':
        T('sine', f * 2, f * 2, t, 0.6, vol, 0.004, dst); if (inst.send) T('sine', f * 2, f * 2, t, 0.4, vol, 0.004, inst.send); break;
      case 'strings':
        S('sawtooth', f, t, Math.max(0.12, dur * 0.95), vol, 0.04, 0.12, inst.leadF);
        S('sawtooth', f * 1.004, t, Math.max(0.12, dur * 0.95), vol * 0.7, 0.05, 0.12, inst.leadF); break;
      case 'brass':
        var ob = S('sawtooth', f, t, Math.max(0.1, dur * 0.85), vol, 0.025, 0.07, inst.leadF);
        if (dur > 0.3) FM(ob, 5.5, f * 0.008, t + 0.15, dur);
        S('square', f / 2, t, Math.max(0.1, dur * 0.85), vol * 0.35, 0.02, 0.07, inst.leadF); break;
      case 'stacc':
        T('sawtooth', f, f, t, 0.1, vol, 0.004, inst.leadF); break;
      case 'pluckBass':
        T('triangle', f, f, t, Math.min(0.5, dur + 0.15), vol, 0.004, dst);
        T('square', f, f, t, Math.min(0.25, dur), vol * 0.25, 0.004, inst.bassF); break;
      case 'sawBass':
        S('sawtooth', f, t, Math.max(0.08, dur * 0.8), vol, 0.005, 0.04, inst.bassF);
        S('square', f / 2, t, Math.max(0.08, dur * 0.8), vol * 0.5, 0.005, 0.04, inst.bassF); break;
      case 'sub':
        S('triangle', f, t, dur, vol, 0.03, Math.min(0.4, dur * 0.5), dst); break;
      default:
        T('triangle', f, f, t, 0.3, vol, 0.004, dst);
    }
  }
  function padNote(f, t, dur, vol, dst) {
    S('triangle', f, t, dur, vol, Math.min(0.4, dur * 0.25), Math.min(0.5, dur * 0.3), dst);
    S('sawtooth', f * 1.003, t, dur, vol * 0.35, Math.min(0.5, dur * 0.3), Math.min(0.5, dur * 0.3), dst);
  }
  function drum(k, t, a, dst) {
    switch (k) {
      case 'k': T('sine', 140, 45, t, 0.22, 0.55 * a, 0.002, dst); T('triangle', 260, 70, t, 0.04, 0.2 * a, 0.002, dst); break;
      case 's': N(t, 0.14, 0.3 * a, 'bandpass', 1800, 1200, 0.8, 0.002, dst); T('triangle', 220, 160, t, 0.08, 0.18 * a, 0.002, dst); break;
      case 'c': N(t, 0.1, 0.24 * a, 'bandpass', 1400, 1100, 1.2, 0.002, dst); N(t + 0.012, 0.08, 0.18 * a, 'bandpass', 1500, 1200, 1.2, 0.002, dst); break;
      case 'h': N(t, 0.035, 0.1 * a, 'highpass', 7500, 7500, 0.7, 0.001, dst); break;
      case 'r': T('triangle', 1700, 1500, t, 0.035, 0.12 * a, 0.001, dst); T('sine', 820, 800, t, 0.05, 0.1 * a, 0.001, dst); break;
      case 't': T('sine', 220, 95, t, 0.18, 0.4 * a, 0.002, dst); break;
      case 'crash': N(t, 1.1, 0.12 * a, 'highpass', 5000, 3500, 0.6, 0.002, dst); break;
    }
  }

  /* ---------- ligações ---------- */
  addGestureListeners();
  try { if (HB.save && HB.save.onChange) HB.save.onChange(function () { A.applySettings(); if (ctx && A.ready && wantTrack) startScheduler(); }); } catch (e) { }
})();
