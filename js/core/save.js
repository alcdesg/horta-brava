/* Horta Brava — save.js [core]
 * HB.save: progresso e configurações em localStorage (chave versionada), sempre com try/catch.
 * Funciona sem localStorage (fica só em memória).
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

  function load() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(KEY);
      storageOk = !!window.localStorage;
      if (raw) {
        var parsed = JSON.parse(raw);
        data = U.deepMerge(defaults(), parsed);
      }
    } catch (e) { storageOk = false; }
  }
  function write() {
    try { if (window.localStorage) window.localStorage.setItem(KEY, JSON.stringify(data)); return true; }
    catch (e) { return false; }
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
