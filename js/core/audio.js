/* Horta Brava — audio.js [audio]  (VERSÃO PROVISÓRIA DO CORE — o especialista de áudio reescreve)
 * HB.audio: efeitos sintetizados com WebAudio + música procedural.
 * Contrato (manter ao reescrever):
 *   HB.audio.unlock()            chamado pelo input no primeiro gesto (cria/resume o AudioContext)
 *   HB.audio.play(name, opts)    toca efeito; opts {vol:0..1, pitch:multiplicador}; nomes desconhecidos = blip genérico
 *   HB.audio.music(name)         'menu'|'day'|'night'|'rain'|'boss'|null (null para a música)
 *   HB.audio.stopMusic()
 *   HB.audio.applySettings()     relê HB.save.settings() (sfx, music, volume)
 *   HB.audio.setVolume(v)        0..1 (também grava em settings)
 *   HB.audio.ready               true quando o contexto está rodando
 * Nunca lançar exceção para fora: tudo em try/catch.
 */
(function () {
  'use strict';
  var HB = window.HB;
  var ctx = null, master = null, sfxGain = null, musGain = null;
  var last = {};
  var musicName = null, musicTimer = null, musicStep = 0, nextNoteTime = 0;

  // tabela simples: [tipo, freqInicial, freqFinal, duração, volume, ruído?]
  var SFX = {
    plant: ['sine', 220, 90, 0.16, 0.5, 0.25],
    shoot: ['square', 520, 260, 0.07, 0.18],
    hit: ['triangle', 300, 120, 0.08, 0.35, 0.3],
    hitMetal: ['square', 1400, 900, 0.09, 0.18],
    dew: ['sine', 880, 1500, 0.18, 0.35],
    produce: ['sine', 600, 900, 0.12, 0.2],
    explode: ['sawtooth', 120, 30, 0.6, 0.6, 1],
    chomp: ['square', 140, 80, 0.06, 0.2, 0.5],
    bite: ['square', 160, 90, 0.07, 0.2, 0.5],
    groan: ['sawtooth', 110, 80, 0.6, 0.12],
    mower: ['sawtooth', 90, 140, 0.8, 0.3, 0.4],
    wave: ['sawtooth', 300, 600, 0.9, 0.3],
    finalWave: ['square', 400, 200, 1.0, 0.3],
    win: ['triangle', 523, 1046, 0.8, 0.4],
    lose: ['sawtooth', 300, 60, 1.4, 0.4],
    click: ['sine', 700, 500, 0.05, 0.3],
    select: ['triangle', 600, 800, 0.07, 0.3],
    shovel: ['triangle', 200, 120, 0.18, 0.4, 0.5],
    error: ['square', 160, 140, 0.15, 0.2],
    reward: ['triangle', 660, 1320, 0.5, 0.4],
    armorBreak: ['square', 900, 300, 0.2, 0.25, 0.4],
    zombieDie: ['sawtooth', 160, 60, 0.35, 0.15],
    splat: ['sine', 300, 100, 0.1, 0.3, 0.4],
    freeze: ['sine', 1200, 1600, 0.2, 0.2],
    fire: ['sawtooth', 200, 60, 0.6, 0.4, 1],
    zap: ['square', 1800, 200, 0.18, 0.2],
    pop: ['sine', 500, 900, 0.07, 0.3],
    ready: ['triangle', 440, 440, 0.25, 0.35],
    go: ['triangle', 660, 990, 0.4, 0.4],
    thunder: ['sawtooth', 60, 30, 1.2, 0.35, 1]
  };

  function settings() { return HB.save ? HB.save.settings() : { sfx: true, music: true, volume: 0.8 }; }

  function ensure() {
    if (ctx) return ctx;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain(); master.connect(ctx.destination);
      sfxGain = ctx.createGain(); sfxGain.connect(master);
      musGain = ctx.createGain(); musGain.connect(master);
      A.applySettings();
    } catch (e) { ctx = null; }
    return ctx;
  }

  var noiseBuf = null;
  function noise(dur, vol, t0) {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    var src = ctx.createBufferSource(); src.buffer = noiseBuf;
    var g = ctx.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1200;
    src.connect(f); f.connect(g); g.connect(sfxGain);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }
  function tone(type, f0, f1, dur, vol, t0, dest) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest || sfxGain);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  var A = HB.audio = {
    ready: false,
    NAMES: Object.keys(SFX),
    unlock: function () {
      if (!ensure()) return;
      try { if (ctx.state !== 'running') ctx.resume(); } catch (e) { }
      A.ready = true;
      if (musicName && !musicTimer) startMusic();
    },
    play: function (name, opts) {
      try {
        if (!ctx || !A.ready || !settings().sfx) return;
        var now = ctx.currentTime;
        if (last[name] && now - last[name] < 0.045) return; // limita repetição
        last[name] = now;
        var s = SFX[name] || ['sine', 600, 400, 0.05, 0.15];
        var vol = s[4] * (opts && opts.vol !== undefined ? opts.vol : 1);
        var p = (opts && opts.pitch) || 1;
        tone(s[0], s[1] * p, s[2] * p, s[3], vol * 0.6, now);
        if (s[5]) noise(s[3], vol * s[5] * 0.6, now);
      } catch (e) { }
    },
    music: function (name) {
      if (name === musicName) return;
      musicName = name;
      stopMusicTimer();
      if (name && ctx && A.ready) startMusic();
    },
    stopMusic: function () { A.music(null); },
    applySettings: function () {
      var s = settings();
      if (!master) return;
      master.gain.value = s.volume === undefined ? 0.8 : s.volume;
      sfxGain.gain.value = s.sfx ? 1 : 0;
      musGain.gain.value = s.music ? 0.18 : 0;
    },
    setVolume: function (v) { if (HB.save) HB.save.set('settings.volume', v); A.applySettings(); }
  };

  /* música provisória: arpejo pentatônico suave */
  var SCALES = {
    menu: [262, 294, 330, 392, 440], day: [294, 330, 370, 440, 494],
    night: [220, 262, 294, 330, 392], rain: [233, 262, 311, 349, 392], boss: [196, 233, 262, 294, 349]
  };
  function stopMusicTimer() { if (musicTimer) { clearInterval(musicTimer); musicTimer = null; } }
  function startMusic() {
    stopMusicTimer();
    if (!ctx) return;
    nextNoteTime = ctx.currentTime + 0.1; musicStep = 0;
    musicTimer = setInterval(function () {
      try {
        if (!musicName || !ctx) return;
        var sc = SCALES[musicName] || SCALES.day;
        while (nextNoteTime < ctx.currentTime + 0.3) {
          var pat = [0, 2, 4, 2, 1, 3, 4, 3];
          var f = sc[pat[musicStep % 8]] * (musicStep % 16 < 8 ? 1 : 0.75);
          tone('triangle', f, f, 0.32, 0.25, nextNoteTime, musGain);
          if (musicStep % 4 === 0) tone('sine', sc[0] / 2, sc[0] / 2, 0.5, 0.3, nextNoteTime, musGain);
          nextNoteTime += 0.3; musicStep++;
        }
      } catch (e) { }
    }, 100);
  }
  if (HB.save) HB.save.onChange(function () { A.applySettings(); });
})();
