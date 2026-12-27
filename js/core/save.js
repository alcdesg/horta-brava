/* Horta Brava — save.js [core]
 * HB.save: progresso e configurações em localStorage (chave versionada), sempre com try/catch.
 * Funciona sem localStorage (fica só em memória).
 *
 * Modo de perfil (contas na nuvem, ver js/core/cloud.js): HB.save.enterProfileMode(sink) tira o progresso da
 * chave do aparelho. A partir daí a chave KEY guarda só configurações/ui (e o progresso "legado" de antes das
 * contas, até ser migrado com takeLegacyProgress()), e cada write() entrega o progresso a sink(progress), que o
 * guarda no cache da conta logada. setProgress(p) troca o progresso inteiro (login/logout/mescla).
 */
(function () {
  'use strict';
  var HB = window.HB, U = HB.util;
  var KEY = 'hortabrava.v1';

  function defaults() {
    return {
      v: 1,
      progress: {
        completed: {},            // { '1-1': 3, ... } estrelas (1..3)
        unlockedPlants: ['milho'],
        seenZombies: {},          // { comum: true } (almanaque)
        survivalBest: 0,
        allUnlocked: false        // debug/unlockAll: todas as fases liberadas
      },
      settings: { sfx: true, music: true, volume: 0.8, autoCollect: false, showFps: false }
    };
  }

  var data = defaults();
  var storageOk = false;
  var sink = null;        // modo de perfil: function(progress) chamada a cada write()
  var legacy = null;      // progresso salvo no aparelho antes do modo de perfil (para migrar para a conta)

  function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  /** corrige um save corrompido/editado à mão: tipos errados voltam ao padrão, nunca lança */
  function sanitize(d) {
    var def = defaults(), k;
    if (!isObj(d)) return def;
    if (!isObj(d.progress)) d.progress = def.progress;
    if (!isObj(d.settings)) d.settings = def.settings;
    var p = d.progress, s = d.settings;
    var comp = {};
    if (isObj(p.completed)) for (k in p.completed) { var n = parseInt(p.completed[k], 10); if (n > 0) comp[k] = Math.min(3, n); }
    p.completed = comp;
    var up = ['milho'];
    if (Array.isArray(p.unlockedPlants)) p.unlockedPlants.forEach(function (id) { if (typeof id === 'string' && id && up.indexOf(id) < 0) up.push(id); });
    p.unlockedPlants = up;
    var seen = {};
    if (isObj(p.seenZombies)) for (k in p.seenZombies) if (p.seenZombies[k]) seen[k] = true;
    p.seenZombies = seen;
    var best = Math.floor(+p.survivalBest);
    p.survivalBest = isFinite(best) && best > 0 ? best : 0;
    p.allUnlocked = p.allUnlocked === true;
    for (k in s) if (k !== 'volume' && typeof s[k] !== 'boolean') { if (k in def.settings) s[k] = def.settings[k]; else delete s[k]; }
    var vol = +s.volume;
    s.volume = isFinite(vol) ? Math.max(0, Math.min(1, vol)) : def.settings.volume;
    if (d.ui !== undefined && !isObj(d.ui)) d.ui = {};
    if (d.ui && d.ui.lastSeeds !== undefined && !Array.isArray(d.ui.lastSeeds)) delete d.ui.lastSeeds;
    d.v = 1;
    return d;
  }

  function load() {
    var raw = null;
    try {
      var ls = window.localStorage;
      raw = ls ? ls.getItem(KEY) : null;
      if (ls) { ls.setItem(KEY + '.t', '1'); ls.removeItem(KEY + '.t'); }   // escrita também precisa funcionar
      storageOk = !!ls;
    } catch (e) { storageOk = false; }
    if (!raw) return;
    try {
      var parsed = JSON.parse(raw);
      if (isObj(parsed)) data = sanitize(U.deepMerge(defaults(), parsed));
    } catch (e) { data = defaults(); }
  }
  function write() {
    var ok = false;
    try {
      if (window.localStorage) {
        var out = data;
        if (sink) { out = { v: 1, settings: data.settings }; if (data.ui) out.ui = data.ui; if (legacy) out.progress = legacy; }
        window.localStorage.setItem(KEY, JSON.stringify(out)); ok = true;
      }
    } catch (e) { ok = false; }
    if (sink) { try { sink(data.progress); } catch (e2) { console.error(e2); } }
    return ok;
  }
  function meaningful(p) {
    if (!isObj(p)) return false;
    return Object.keys(p.completed || {}).length > 0 || (p.unlockedPlants || []).length > 1 || (+p.survivalBest || 0) > 0;
  }
  function getPath(path) {
    if (!path) return data;
    var parts = path.split('.'), o = data;
    for (var i = 0; i < parts.length; i++) { if (o == null) return undefined; o = o[parts[i]]; }
    return o;
  }

  var listeners = [];

  var S = HB.save = {
    KEY: KEY,
    /** get() -> objeto vivo inteiro; get('settings.sfx') -> valor */
    get: getPath,
    /** set('settings.sfx', false) — grava imediatamente */
    set: function (path, value) {
      var parts = path.split('.'), o = data;
      for (var i = 0; i < parts.length - 1; i++) { if (!o[parts[i]] || typeof o[parts[i]] !== 'object') o[parts[i]] = {}; o = o[parts[i]]; }
      o[parts[parts.length - 1]] = value;
      write(); S._emit(path);
    },
    /** patch({settings:{music:false}}) — merge profundo + grava */
    patch: function (obj) { U.deepMerge(data, obj); write(); S._emit('*'); },
    /** grava o estado atual (após mutar get() diretamente) */
    write: write,
    reset: function () { data = defaults(); write(); S._emit('*'); },
    available: function () { return storageOk; },
    settings: function () { return data.settings; },
    progress: function () { return data.progress; },
    onChange: function (fn) { listeners.push(fn); },
    /** progresso padrão (cópia nova) */
    defaultProgress: function () { return defaults().progress; },
    /** corrige um objeto de progresso qualquer (do servidor/cache) e devolve a versão limpa */
    sanitizeProgress: function (p) { var d = defaults(); d.progress = U.deepMerge(defaults().progress, isObj(p) ? JSON.parse(JSON.stringify(p)) : {}); return sanitize(d).progress; },
    /** troca o progresso inteiro (sanitizado), grava e avisa os ouvintes */
    setProgress: function (p) { data.progress = S.sanitizeProgress(p); write(); S._emit('progress'); return data.progress; },
    /** liga o modo de perfil (ver cabeçalho). O progresso atual vira "legado" e o progresso em memória volta ao padrão. */
    enterProfileMode: function (fn) {
      if (sink) { sink = fn; return; }
      legacy = meaningful(data.progress) ? data.progress : null;
      data.progress = defaults().progress;
      sink = fn;
    },
    inProfileMode: function () { return !!sink; },
    /** devolve (e remove do aparelho) o progresso legado, se tiver algo que valha migrar; senão null */
    takeLegacyProgress: function () { var l = legacy; legacy = null; if (l) write(); return l; },
    _emit: function (path) { for (var i = 0; i < listeners.length; i++) { try { listeners[i](path); } catch (e) { console.error(e); } } },

    /* ---- helpers de progresso ---- */
    isPlantUnlocked: function (id) { return data.progress.unlockedPlants.indexOf(id) >= 0; },
    unlockPlant: function (id) {
      if (!id || S.isPlantUnlocked(id)) return false;
      data.progress.unlockedPlants.push(id); write(); S._emit('progress'); return true;
    },
    levelStars: function (id) { return data.progress.completed[id] || 0; },
    isLevelCompleted: function (id) { return !!data.progress.completed[id]; },
    /** registra vitória: mantém o maior número de estrelas. Retorna estrelas anteriores. */
    completeLevel: function (id, stars) {
      var prev = data.progress.completed[id] || 0;
      data.progress.completed[id] = Math.max(prev, stars || 1);
      write(); S._emit('progress');
      return prev;
    },
    /** fase liberada se for a primeira da ordem ou se a anterior foi concluída (HB.LEVEL_ORDER) */
    isLevelUnlocked: function (id) {
      if (data.progress.allUnlocked) return true;
      var order = HB.LEVEL_ORDER || Object.keys(HB.LEVELS || {});
      var i = order.indexOf(id);
      if (i <= 0) return true;
      return !!data.progress.completed[order[i - 1]];
    },
    markZombieSeen: function (id) {
      if (data.progress.seenZombies[id]) return;
      data.progress.seenZombies[id] = true; write();
    },
    setSurvivalBest: function (n) {
      if (n > (data.progress.survivalBest || 0)) { data.progress.survivalBest = n; write(); return true; }
      return false;
    }
  };

  load();
})();
