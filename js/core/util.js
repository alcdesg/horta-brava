/* Horta Brava — util.js [core]
 * Matemática, RNG determinístico, easing e pequenos helpers. HB.util
 */
(function () {
  'use strict';
  var HB = window.HB;
  var PI2 = Math.PI * 2;

  /** RNG determinístico (mulberry32). rng() -> [0,1) */
  function makeRng(seed) {
    var s = (seed >>> 0) || 1;
    var r = function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    r.range = function (a, b) { return a + (b - a) * r(); };
    r.int = function (a, b) { return a + Math.floor((b - a + 1) * r()); }; // inclusivo
    r.pick = function (arr) { return arr[Math.floor(r() * arr.length)]; };
    r.chance = function (p) { return r() < p; };
    /** obj {chave: peso} ou array [[chave,peso],...] -> chave */
    r.weighted = function (obj) {
      var total = 0, k, entries = Array.isArray(obj) ? obj : Object.keys(obj).map(function (k) { return [k, obj[k]]; });
      for (k = 0; k < entries.length; k++) total += Math.max(0, entries[k][1]);
      var x = r() * total;
      for (k = 0; k < entries.length; k++) { x -= Math.max(0, entries[k][1]); if (x < 0) return entries[k][0]; }
      return entries.length ? entries[entries.length - 1][0] : null;
    };
    r.seed = function () { return s; };
    return r;
  }

  var U = HB.util = {
    PI2: PI2,
    makeRng: makeRng,
    clamp: function (v, a, b) { return v < a ? a : v > b ? b : v; },
    lerp: function (a, b, t) { return a + (b - a) * t; },
    invLerp: function (a, b, v) { return b === a ? 0 : (v - a) / (b - a); },
    approach: function (v, target, delta) { return v < target ? Math.min(v + delta, target) : Math.max(v - delta, target); },
    dist: function (x1, y1, x2, y2) { var dx = x2 - x1, dy = y2 - y1; return Math.sqrt(dx * dx + dy * dy); },
    dist2: function (x1, y1, x2, y2) { var dx = x2 - x1, dy = y2 - y1; return dx * dx + dy * dy; },
    /** Math.random (só para efeitos visuais; simulação usa game.rng) */
    rand: function (a, b) { return a + (b - a) * Math.random(); },
    randInt: function (a, b) { return a + Math.floor((b - a + 1) * Math.random()); },
    pick: function (arr) { return arr[Math.floor(Math.random() * arr.length)]; },
    /** remove arr[i] trocando com o último (O(1), não preserva ordem) */
    swapRemove: function (arr, i) { var last = arr.length - 1; if (i !== last) arr[i] = arr[last]; arr.length = last; },
    wave: function (t, speed, phase) { return Math.sin(t * speed + (phase || 0)); },
    /** onda 0..1 */
    pulse: function (t, speed) { return 0.5 + 0.5 * Math.sin(t * speed); },
    fmt: function (n) { return String(Math.floor(n)); },
    deepMerge: function deepMerge(dst, src) {
      for (var k in src) {
        if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
        var v = src[k];
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          if (!dst[k] || typeof dst[k] !== 'object' || Array.isArray(dst[k])) dst[k] = {};
          deepMerge(dst[k], v);
        } else dst[k] = Array.isArray(v) ? v.slice() : v;
      }
      return dst;
    },
    clone: function (o) { return JSON.parse(JSON.stringify(o)); }
  };

  /* easing: t em [0,1] */
  U.ease = {
    linear: function (t) { return t; },
    inQuad: function (t) { return t * t; },
    outQuad: function (t) { return t * (2 - t); },
    inOutQuad: function (t) { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; },
    outCubic: function (t) { t = 1 - t; return 1 - t * t * t; },
    inCubic: function (t) { return t * t * t; },
    inOutSine: function (t) { return -(Math.cos(Math.PI * t) - 1) / 2; },
    outBack: function (t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
    outElastic: function (t) {
      if (t <= 0) return 0; if (t >= 1) return 1;
      return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (PI2 / 3)) + 1;
    },
    outBounce: function (t) {
      var n1 = 7.5625, d1 = 2.75;
      if (t < 1 / d1) return n1 * t * t;
      if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
      if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
      return n1 * (t -= 2.625 / d1) * t + 0.984375;
    }
  };
})();
