/* Horta Brava — cloud.js [core]
 * HB.cloud: contas na nuvem (apelido + senha) e progresso salvo no servidor (Supabase, funções RPC hb_*).
 *
 * - Sessão (token + resumo do jogador) em localStorage "hortabrava.session"; último apelido em "hortabrava.lastUser".
 * - Cada conta tem um cache local próprio ("hortabrava.p.<apelido>"), então vários amigos no mesmo aparelho
 *   nunca misturam progresso. O HB.save entra em "modo de perfil" (ver save.js): toda gravação de progresso
 *   passa pelo sink daqui, que guarda no cache da conta e agenda o envio (debounce de 1,5 s).
 * - Login / retomada: o progresso do servidor é MESCLADO com o cache local daquela conta (maior número de
 *   estrelas por fase, união de plantas e zumbis vistos, maior recorde) e reenviado se o local tinha mais.
 * - Sem rede: joga com o cache e tenta de novo ao voltar a conexão ('online'), a cada 30 s e ao esconder a aba
 *   (fetch keepalive). Configurações continuam só no aparelho.
 * - window.HB_CLOUD_DISABLED = true (antes de carregar) desliga tudo: o jogo volta ao save local de sempre (testes).
 *
 * Erros: as promessas rejeitam com Error cujo .code é um dos códigos do servidor (usuario_invalido, senha_invalida,
 * usuario_existe, login_invalido, muitas_tentativas, sessao_invalida, progresso_invalido) ou 'rede' / 'servidor'.
 * HB.cloud.message(err) devolve o texto amigável em pt-BR.
 */
(function () {
  'use strict';
  var HB = window.HB;
  var BASE = 'https://lbaotlkcmjnqunstxbvr.supabase.co';
  var APIKEY = 'sb_publishable_fvOX_3F-4E7lt8hu5YmUBQ_jHBlPinR';   // chave pública por definição (só chama as RPCs hb_*)
  var SESSION_KEY = 'hortabrava.session', LAST_KEY = 'hortabrava.lastUser', CACHE_PREFIX = 'hortabrava.p.';
  var TIMEOUT_MS = 10000, DEBOUNCE_MS = 1500, RETRY_MS = 30000, RECONCILE_MIN_MS = 60000;
  var USER_RE = /^[a-z0-9_.-]{3,20}$/;

  var MSG = {
    usuario_invalido: 'Apelido inválido: use de 3 a 20 letras minúsculas, números, _ . ou -.',
    senha_invalida: 'Senha inválida.',
    senha_curta: 'A senha precisa ter pelo menos 6 caracteres.',
    senhas_diferentes: 'As senhas não conferem.',
    usuario_existe: 'Esse apelido já está em uso. Escolha outro.',
    login_invalido: 'Apelido ou senha incorretos.',
    muitas_tentativas: 'Muitas tentativas erradas. Espere uns minutos e tente de novo.',
    sessao_invalida: 'Sua sessão expirou. Entre de novo.',
    progresso_invalido: 'O servidor recusou o progresso enviado.',
    rede: 'Sem conexão com o servidor.',
    servidor: 'O servidor teve um problema. Tente de novo daqui a pouco.'
  };

  function store() { try { return window.localStorage || null; } catch (e) { return null; } }
  function lsGet(k) { try { var s = store(); var v = s && s.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function lsSet(k, v) { try { var s = store(); if (s) s.setItem(k, JSON.stringify(v)); } catch (e) { } }
  function lsDel(k) { try { var s = store(); if (s) s.removeItem(k); } catch (e) { } }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  function err(code, extra) { var e = new Error(MSG[code] || code); e.code = code; if (extra) e.detail = extra; return e; }
  function normUser(u) { return String(u || '').trim().toLowerCase(); }
  function ts(v) { var n = typeof v === 'number' ? v : Date.parse(v || ''); return isFinite(n) ? n : 0; }

  /* ------------------------------------------------------------------ RPC */
  /** POST /rest/v1/rpc/<fn>. opts: { timeout, keepalive }. Resolve com o JSON; rejeita com err(code). */
  function rpc(fn, args, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      var done = false, timer = null, ctrl = null;
      function fail(e) { if (done) return; done = true; if (timer) clearTimeout(timer); reject(e); }
      function ok(v) { if (done) return; done = true; if (timer) clearTimeout(timer); resolve(v); }
      try {
        if (typeof fetch !== 'function') return fail(err('rede', 'sem fetch'));
        ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        timer = setTimeout(function () { try { if (ctrl) ctrl.abort(); } catch (e) { } fail(err('rede', 'timeout')); }, opts.timeout || TIMEOUT_MS);
        var init = {
          method: 'POST',
          headers: { apikey: APIKEY, Authorization: 'Bearer ' + APIKEY, 'Content-Type': 'application/json' },
          body: JSON.stringify(args || {}),
          cache: 'no-store'
        };
        if (ctrl) init.signal = ctrl.signal;
        if (opts.keepalive) init.keepalive = true;
        fetch(BASE + '/rest/v1/rpc/' + fn, init).then(function (res) {
          return res.text().then(function (txt) {
            var body = null;
            try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = null; }
            if (res.ok) return ok(body);
            var m = body && typeof body.message === 'string' ? body.message : '';
            if (m.indexOf('hb:') === 0) return fail(err(m.slice(3)));
            fail(err('servidor', res.status + ' ' + m));
          });
        }).catch(function (e) { fail(err('rede', e && e.message)); });
      } catch (e) { fail(err('rede', e && e.message)); }
    });
  }

  /* ------------------------------------------------------------------ mescla de progresso */
  /**
   * Mescla dois progressos (a = servidor, b = local). newerB: true se o local é mais recente (decide os campos
   * "outros"). Se as "épocas" diferem (alguém apagou o progresso), vale inteiro o de época maior.
   */
  function merge(a, b, newerB) {
    var S = HB.save;
    a = S.sanitizeProgress(a); b = S.sanitizeProgress(b);
    var ea = +a.epoch || 0, eb = +b.epoch || 0;
    if (ea !== eb) return clone(eb > ea ? b : a);
    var out = clone(newerB ? b : a), k;
    out.completed = {};
    for (k in a.completed) out.completed[k] = a.completed[k];
    for (k in b.completed) out.completed[k] = Math.max(out.completed[k] || 0, b.completed[k]);
    out.unlockedPlants = a.unlockedPlants.slice();
    b.unlockedPlants.forEach(function (id) { if (out.unlockedPlants.indexOf(id) < 0) out.unlockedPlants.push(id); });
    out.seenZombies = {};
    for (k in a.seenZombies) out.seenZombies[k] = true;
    for (k in b.seenZombies) out.seenZombies[k] = true;
    out.survivalBest = Math.max(a.survivalBest || 0, b.survivalBest || 0);
    if (ea) out.epoch = ea;
    return out;
  }

  /* ------------------------------------------------------------------ estado */
  var C = HB.cloud = {
    enabled: !window.HB_CLOUD_DISABLED,
    BASE: BASE,
    status: 'offline',            // 'ok' | 'syncing' | 'pending' | 'offline'
    player: null,                 // { id, username, displayName, avatar, stars, levelsDone, survivalBest, updatedAt }
    lastError: null,
    needsLogin: false,            // a sessão expirou no meio do jogo (cena de título manda para o login)
    rpc: rpc,
    merge: merge,
    MSG: MSG
  };

  var session = null;             // { token, username, player }
  var user = null;                // apelido (minúsculo) da conta ativa
  var curJson = '';               // JSON do progresso atual da conta (para detectar mudanças)
  var dirty = false;              // há mudança local ainda não enviada
  var localT = 0;                 // ms da última mudança local
  var applying = false;           // true enquanto o próprio cloud troca o progresso (o sink ignora)
  var reconciled = false;         // já mesclou com o servidor nesta sessão
  var lastReconcile = 0;
  var inflight = null, debTimer = null, retryTimer = null;
  var statusFns = [];

  function setStatus(s) {
    if (C.status === s) return;
    C.status = s;
    for (var i = 0; i < statusFns.length; i++) { try { statusFns[i](s); } catch (e) { console.error(e); } }
  }
  C.onStatus = function (fn) { statusFns.push(fn); };

  function cacheKey(u) { return CACHE_PREFIX + u; }
  function persistCache() {
    if (!user) return;
    lsSet(cacheKey(user), { v: 1, progress: HB.save.progress(), t: localT, dirty: dirty });
  }
  function readCache(u) {
    var c = lsGet(cacheKey(u));
    return c && isObj(c.progress) ? c : null;
  }
  function saveSession() {
    if (session) lsSet(SESSION_KEY, session); else lsDel(SESSION_KEY);
  }
  function summary(p) {
    if (!p) return null;
    return { id: p.id, username: p.username, displayName: p.displayName, avatar: p.avatar | 0, stars: p.stars | 0,
      levelsDone: p.levelsDone | 0, survivalBest: p.survivalBest | 0, updatedAt: p.updatedAt || null };
  }
  /** troca o progresso em memória sem que o sink o marque como mudança local */
  function applyProgress(p) {
    applying = true;
    try { HB.save.setProgress(p); } finally { applying = false; }
    curJson = JSON.stringify(HB.save.progress());
  }

  /** sink do HB.save: chamado a cada write() */
  function sink(progress) {
    if (applying || !user) return;
    var j = JSON.stringify(progress);
    if (j === curJson) return;
    curJson = j; dirty = true; localT = Date.now();
    persistCache();
    if (C.status !== 'syncing') setStatus(C.status === 'offline' ? 'offline' : 'pending');
    schedule(DEBOUNCE_MS);
  }

  function schedule(ms) {
    if (!user) return;
    if (debTimer) clearTimeout(debTimer);
    debTimer = setTimeout(function () { debTimer = null; C.syncNow(); }, ms);
  }

  function stats(p) {
    var st = 0, n = 0;
    for (var k in p.completed) { st += Math.max(0, Math.min(3, p.completed[k] | 0)); n++; }
    return { stars: st, levelsDone: n, survivalBest: p.survivalBest || 0 };
  }

  function sessionLost() {
    C.needsLogin = true;
    setStatus('pending');
  }

  /** envia o progresso atual. Resolve true se sincronizou. */
  function push(opts) {
    opts = opts || {};
    if (!session || !user) return Promise.resolve(false);
    var sentJson = curJson || JSON.stringify(HB.save.progress());
    // sempre manda o avatar atual: no servidor, least(NULL, 31) dá 31, então p_avatar nulo trocaria o avatar
    var av = opts.avatar !== undefined && opts.avatar !== null ? opts.avatar | 0 : (C.player && typeof C.player.avatar === 'number' ? C.player.avatar : null);
    var body = { p_token: session.token, p_progress: JSON.parse(sentJson), p_display_name: opts.displayName || null, p_avatar: av };
    setStatus('syncing');
    return rpc('hb_save_progress', body, { keepalive: !!opts.keepalive, timeout: opts.timeout }).then(function (pl) {
      var s = summary(pl);
      if (s) { C.player = s; session.player = s; saveSession(); }
      if (curJson === sentJson) { dirty = false; persistCache(); setStatus('ok'); }
      else { setStatus('pending'); schedule(DEBOUNCE_MS); }
      C.lastError = null;
      return true;
    }, function (e) {
      C.lastError = e;
      if (e.code === 'sessao_invalida') sessionLost();
      else setStatus(e.code === 'rede' ? 'offline' : 'pending');
      throw e;
    });
  }

  /** busca o jogador no servidor, mescla com o cache local e reenvia se o local tinha mais */
  function reconcile() {
    if (!session) return Promise.reject(err('sessao_invalida'));
    setStatus('syncing');
    return rpc('hb_me', { p_token: session.token }).then(function (pl) {
      return adopt(pl, { fromServer: true });
    }, function (e) {
      C.lastError = e;
      if (e.code === 'sessao_invalida') sessionLost();
      else setStatus(e.code === 'rede' ? 'offline' : 'pending');
      throw e;
    });
  }

  /** aplica um jogador (com progresso) vindo do servidor: mescla com o cache da conta + legado do aparelho */
  function adopt(pl, o) {
    o = o || {};
    if (!pl || !pl.username) throw err('servidor', 'resposta sem jogador');
    var u = normUser(pl.username);
    if (user !== u) {                       // trocou de conta: zera o estado da anterior
      user = u; curJson = ''; dirty = false; localT = 0;
    }
    C.player = summary(pl); session.username = u; session.player = C.player; saveSession();
    lsSet(LAST_KEY, u);
    var server = isObj(pl.progress) ? pl.progress : {};
    var cache = readCache(u);
    var local = user && curJson ? HB.save.progress() : (cache ? cache.progress : null);
    var localTime = curJson ? localT : (cache ? cache.t || 0 : 0);
    var merged = local ? merge(server, local, localTime > ts(pl.updatedAt)) : HB.save.sanitizeProgress(server);
    var legacy = o.allowLegacy ? HB.save.takeLegacyProgress() : null;
    if (legacy) merged = merge(merged, legacy, false);
    var serverJson = JSON.stringify(HB.save.sanitizeProgress(server));
    applyProgress(merged);
    localT = Math.max(localTime, Date.now() - 1);
    reconciled = true; lastReconcile = Date.now(); C.needsLogin = false;
    if (curJson !== serverJson) {
      dirty = true; persistCache();
      return push().then(function () { return C.player; }, function () { return C.player; });
    }
    dirty = false; persistCache(); setStatus('ok');
    return C.player;
  }

  function startSession(res, opts) {
    if (!res || !res.token || !res.player) throw err('servidor', 'resposta inválida');
    var u = normUser(res.player.username);
    if (user && user !== u) dropUser();
    session = { token: res.token, username: u, player: summary(res.player) };
    saveSession();
    return adopt(res.player, opts);
  }

  /** esquece a conta ativa em memória (o cache dela fica no aparelho) */
  function dropUser() {
    if (debTimer) { clearTimeout(debTimer); debTimer = null; }
    if (user && dirty) persistCache();
    user = null; curJson = ''; dirty = false; localT = 0; reconciled = false;
    C.player = null; C.needsLogin = false;
    applyProgress(HB.save.defaultProgress());
    curJson = '';
    setStatus('offline');
  }

  /* ------------------------------------------------------------------ API pública */
  C.isLoggedIn = function () { return !!(session && user); };
  C.hasSession = function () { return !!(session && session.token); };
  /** há sessão gravada no aparelho (boot decide entre "Conectando…" e a tela de login) */
  C.hasSessionStored = function () { var s = lsGet(SESSION_KEY); return !!(s && typeof s.token === 'string' && s.token && s.username); };
  C.username = function () { return user; };
  C.lastUsername = function () { var v = lsGet(LAST_KEY); return typeof v === 'string' ? v : ''; };
  C.isDirty = function () { return dirty; };
  C.message = function (e) {
    if (!e) return '';
    if (typeof e === 'string') return MSG[e] || e;
    return MSG[e.code] || e.message || MSG.servidor;
  };
  C.validUsername = function (u) { return USER_RE.test(normUser(u)); };
  C.localStats = function () { return stats(HB.save.progress()); };

  /** avatar (0..31) → id de planta (HB.PLANT_ORDER). Funciona mesmo se o conteúdo mudar. */
  C.avatarPlant = function (i) {
    var ids = (HB.PLANT_ORDER || []).filter(function (id) { return HB.PLANTS && HB.PLANTS[id]; });
    if (!ids.length) ids = Object.keys(HB.PLANTS || {});
    if (!ids.length) return null;
    i = Math.max(0, i | 0);
    return ids[i % ids.length];
  };
  C.avatarCount = function () { return Math.min(32, ((HB.PLANT_ORDER || []).length) || 16); };

  C.register = function (username, password, displayName, avatar) {
    var u = normUser(username);
    if (!USER_RE.test(u)) return Promise.reject(err('usuario_invalido'));
    if (String(password || '').length < 6) return Promise.reject(err('senha_curta'));
    if (String(password).length > 72) return Promise.reject(err('senha_invalida'));
    var d = String(displayName || '').trim().slice(0, 20) || u;
    return rpc('hb_register', { p_username: u, p_password: String(password), p_display_name: d, p_avatar: Math.max(0, Math.min(31, avatar | 0)) })
      .then(function (res) { return startSession(res, { allowLegacy: true }); });
  };

  C.login = function (username, password) {
    var u = normUser(username);
    if (!USER_RE.test(u)) return Promise.reject(err('login_invalido'));
    if (!password) return Promise.reject(err('login_invalido'));
    return rpc('hb_login', { p_username: u, p_password: String(password) })
      .then(function (res) { return startSession(res, { allowLegacy: true }); });
  };

  /**
   * Retomada no boot. Resolve com:
   *  'none'    sem sessão salva            → tela de login
   *  'ok'      sessão válida, mesclado      → título
   *  'offline' sem rede, mas com cache      → título (joga com o cache, sincroniza depois)
   *  'invalid' sessão expirada/revogada     → tela de login
   *  'error'   sem rede e sem cache         → tela de login com erro de conexão
   */
  C.resume = function () {
    if (!C.enabled) return Promise.resolve('none');
    var s = lsGet(SESSION_KEY);
    if (!s || typeof s.token !== 'string' || !s.token || !s.username) { session = null; return Promise.resolve('none'); }
    session = { token: s.token, username: normUser(s.username), player: s.player || null };
    return rpc('hb_me', { p_token: session.token }).then(function (pl) {
      return Promise.resolve(adopt(pl, { allowLegacy: true })).then(function () { return 'ok'; });
    }, function (e) {
      C.lastError = e;
      if (e.code === 'sessao_invalida') {
        session = null; saveSession();
        return 'invalid';
      }
      var cache = readCache(session.username);
      if (!cache) return 'error';
      // joga offline com o cache desta conta
      user = session.username; localT = cache.t || 0;
      applyProgress(cache.progress);
      dirty = !!cache.dirty; reconciled = false;
      C.player = session.player || { username: user, displayName: user, avatar: 0, stars: 0, levelsDone: 0, survivalBest: 0 };
      setStatus('offline');
      return 'offline';
    });
  };

  /** envia já (ou mescla, se ainda não mesclou nesta sessão). Nunca rejeita: resolve true/false. */
  C.syncNow = function (opts) {
    opts = opts || {};
    if (!C.isLoggedIn() || C.needsLogin) return Promise.resolve(false);
    if (debTimer) { clearTimeout(debTimer); debTimer = null; }
    if (inflight) {
      if (!opts.keepalive) return inflight.then(function () { return dirty ? C.syncNow() : true; });
    }
    var p = !reconciled ? reconcile().then(function () { return true; }) : (dirty || opts.force ? push(opts) : Promise.resolve(true));
    var me = inflight = p.then(function (v) { return v; }, function () { return false; });
    me.then(function () { if (inflight === me) inflight = null; });
    return me;
  };

  /** mescla de novo com o servidor (outro aparelho pode ter jogado) e envia o que faltar */
  C.refresh = function () { if (!C.isLoggedIn()) return Promise.resolve(false); reconciled = false; return C.syncNow(); };

  /** troca nome de exibição e/ou avatar (envia o progresso junto) */
  C.updateProfile = function (displayName, avatar) {
    if (!C.isLoggedIn()) return Promise.reject(err('sessao_invalida'));
    var d = displayName === null || displayName === undefined ? null : String(displayName).trim().slice(0, 20) || null;
    var a = avatar === null || avatar === undefined ? null : Math.max(0, Math.min(31, avatar | 0));
    var run = function () { return push({ displayName: d, avatar: a }); };
    return (inflight ? inflight.then(run, run) : run()).then(function () { return C.player; });
  };

  C.leaderboard = function (limit) {
    return rpc('hb_leaderboard', { p_limit: Math.max(1, Math.min(100, limit || 50)) }).then(function (rows) {
      return Array.isArray(rows) ? rows : [];
    });
  };

  /** testa se o servidor responde (usado pela tela de login) */
  C.ping = function () { return rpc('hb_leaderboard', { p_limit: 1 }, { timeout: TIMEOUT_MS }).then(function () { return true; }); };

  /** sai da conta: envia o que faltar (sem esperar muito), revoga o token e limpa o progresso em memória */
  C.logout = function () {
    var s = session;
    var flush = dirty && s && !C.needsLogin ? push({ timeout: 5000 }).catch(function () { }) : Promise.resolve();
    return flush.then(function () {
      if (s) rpc('hb_logout', { p_token: s.token }, { timeout: 5000 }).catch(function () { });
      session = null; saveSession();
      dropUser();
      return true;
    });
  };

  /** exclui a conta no servidor (pede a senha) e apaga o cache local dela */
  C.deleteAccount = function (password) {
    if (!session) return Promise.reject(err('sessao_invalida'));
    if (!password) return Promise.reject(err('login_invalido'));
    var u = user;
    return rpc('hb_delete_account', { p_token: session.token, p_password: String(password) }).then(function () {
      session = null; saveSession();
      dirty = false;
      dropUser();
      if (u) lsDel(cacheKey(u));
      if (C.lastUsername() === u) lsDel(LAST_KEY);
      return true;
    });
  };

  /** "Apagar progresso" com conta: zera e sobe a época, para que caches antigos de outros aparelhos não ressuscitem */
  C.resetProgress = function () {
    var ep = (+HB.save.progress().epoch || 0) + 1;
    var p = HB.save.defaultProgress(); p.epoch = ep;
    HB.save.setProgress(p);      // passa pelo sink → marca mudança e agenda envio
    return C.syncNow();
  };

  /* ------------------------------------------------------------------ ganchos */
  if (C.enabled) {
    HB.save.enterProfileMode(sink);
    var retry = function () {
      if (!C.isLoggedIn() || C.needsLogin || inflight) return;
      if (dirty || !reconciled) C.syncNow();
    };
    try {
      window.addEventListener('online', function () { setTimeout(retry, 300); });
      retryTimer = setInterval(retry, RETRY_MS);
      document.addEventListener('visibilitychange', function () {
        if (!C.isLoggedIn() || C.needsLogin) return;
        if (document.hidden) { if (dirty) C.syncNow({ keepalive: true }); }
        else if (!inflight && (dirty || Date.now() - lastReconcile > RECONCILE_MIN_MS)) {
          // outro aparelho pode ter jogado nesse meio-tempo: mescla de novo
          reconciled = false; C.syncNow();
        }
      });
      window.addEventListener('pagehide', function () { if (C.isLoggedIn() && dirty && !C.needsLogin) C.syncNow({ keepalive: true }); });
    } catch (e) { }
  }

  /* ganchos de teste */
  C._debug = {
    state: function () { return { user: user, dirty: dirty, status: C.status, reconciled: reconciled, inflight: !!inflight, needsLogin: C.needsLogin, curJson: curJson }; },
    setTimeouts: function (o) { if (o.timeout) TIMEOUT_MS = o.timeout; if (o.debounce) DEBOUNCE_MS = o.debounce; },
    forceReconcile: function () { reconciled = false; return C.syncNow(); }
  };
})();
