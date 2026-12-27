/* Horta Brava — account.js [ui]
 * Telas de conta na nuvem: boot ("Conectando…"), login/criar conta, ranking e "Minha conta".
 * Campos de texto são um formulário HTML (HB.form) sobre o canvas — o canvas não abre o teclado do celular.
 * O formulário é sempre removido ao sair da cena. Lógica de rede/sincronização: js/core/cloud.js (HB.cloud).
 *
 * HB.accountUI: drawAvatar(ctx, idx, cx, cy, r), drawPlayerChip(ctx, x, y, w), drawStatus(ctx, x, y, size, t),
 *               statusText(status), goAfterLogin().
 */
(function () {
  'use strict';
  var HB = window.HB, CFG = HB.CFG, ui = HB.ui, art = HB.art, U = HB.util;
  var W = CFG.W, H = CFG.H;
  var cloud = function () { return HB.cloud; };

  function sfx(n, o) { if (HB.audio) HB.audio.play(n, o); }
  function btn(o) { return new ui.Button(o); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* =====================================================================
   * Avatar (planta dentro de um medalhão)
   * ===================================================================== */
  var AV_BG = [['#d4f5b8', '#7fc659'], ['#ffeeb0', '#f2b51e'], ['#c9ecff', '#4fa6dc'], ['#ffd0c4', '#e86a50']];
  function plantDraw(c, def) {
    var stub = HB.makePlantStub(def);
    try { if (def.preview) def.preview(c, stub); else def.draw(c, stub, null); } catch (e) { }
  }
  /** desenha o avatar idx no círculo (cx,cy,r). direct = desenha sem cache (canvases do formulário HTML) */
  function drawAvatar(ctx, idx, cx, cy, r, direct) {
    var id = cloud() ? cloud().avatarPlant(idx) : 'milho', def = HB.PLANTS && HB.PLANTS[id];
    var bg = AV_BG[(idx | 0) % AV_BG.length];
    art.circle(ctx, cx, cy, r, art.lin(ctx, 0, cy - r, 0, cy + r, bg[0], bg[1]), Math.max(2, r * 0.08));
    if (!def || !def.draw) return;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r - Math.max(1, r * 0.06), 0, Math.PI * 2); ctx.clip();
    var b = def.bounds || { x: -64, y: -132, w: 128, h: 150 };
    var sc = (r * 2.45) / Math.max(110, b.h - 10), fy = cy + r * 1.08;
    if (direct) { ctx.translate(cx, fy); ctx.scale(sc, sc); plantDraw(ctx, def); }
    else HB.drawPlantPreview(ctx, def, cx, fy, Math.round(sc * 200) / 200);
    ctx.restore();
    ctx.strokeStyle = CFG.OUTLINE; ctx.lineWidth = Math.max(2, r * 0.08);
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  }

  var STATUS = {
    ok: ['Sincronizado', '#7bd14a'],
    syncing: ['Salvando…', '#6cc6ee'],
    pending: ['Pendente', '#ffd23a'],
    offline: ['Offline', '#b8bcc0']
  };
  function statusText(s) { return (STATUS[s] || STATUS.offline)[0]; }
  /** nuvenzinha de status centrada em x,y */
  function drawStatus(ctx, x, y, s, st, t) {
    var col = (STATUS[st] || STATUS.offline)[1], k = s / 40;
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = CFG.OUTLINE;
    ctx.beginPath(); ctx.arc(-9 * k, 3 * k, 10 * k, 0, 7); ctx.arc(2 * k, -4 * k, 13 * k, 0, 7); ctx.arc(12 * k, 3 * k, 9 * k, 0, 7); ctx.fill();
    ctx.fillRect(-9 * k, 3 * k, 21 * k, 10 * k);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(-9 * k, 3 * k, 7.5 * k, 0, 7); ctx.arc(2 * k, -4 * k, 10.5 * k, 0, 7); ctx.arc(12 * k, 3 * k, 6.5 * k, 0, 7); ctx.fill();
    ctx.fillRect(-9 * k, 3 * k, 21 * k, 7.5 * k);
    if (st === 'ok') art.icon(ctx, 'check', 1.5 * k, 1 * k, 13 * k, '#fff', 1.5);
    else if (st === 'syncing') {
      for (var i = 0; i < 3; i++) { var a = (t || 0) * 6 - i * 0.9; art.circle(ctx, (-6 + i * 7.5) * k, (2 - Math.max(0, Math.sin(a)) * 3) * k, 2.2 * k, '#fff', 0); }
    } else if (st === 'pending') { ui.text(ctx, '!', 1.5 * k, 1.5 * k, { size: 15 * k, lw: 3 * k, shadow: false }); }
    else { ctx.strokeStyle = '#e8473a'; ctx.lineWidth = 3 * k; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-10 * k, -10 * k); ctx.lineTo(14 * k, 12 * k); ctx.stroke(); }
    ctx.restore();
  }
  /** cartão do jogador (título): avatar, nome e estado da nuvem. Retorna o retângulo. */
  function drawPlayerChip(ctx, x, y, w, t) {
    var C = cloud(), p = C && C.player; if (!p) return null;
    var h = 84;
    ui.panel(ctx, x, y, w, h, { style: 'wood', r: 20 });
    drawAvatar(ctx, p.avatar | 0, x + 44, y + h / 2, 32);
    ui.text(ctx, p.displayName || p.username, x + 86, y + 28, { size: 25, align: 'left', color: '#fff8e6', maxWidth: w - 100 });
    drawStatus(ctx, x + 100, y + 59, 26, C.status, t);
    ui.text(ctx, statusText(C.status), x + 118, y + 60, { size: 17, weight: 800, align: 'left', color: (STATUS[C.status] || STATUS.offline)[1], lw: 3, maxWidth: w - 130 });
    return { x: x, y: y, w: w, h: h };
  }
  function goAfterLogin(fromBoot) {
    var q = HB.bootQuery || {};
    if (fromBoot && q.level && HB.LEVELS && HB.LEVELS[q.level]) HB.engine.go('battle', { levelId: q.level });
    else HB.engine.go('title');
  }
  HB.accountUI = { drawAvatar: drawAvatar, drawPlayerChip: drawPlayerChip, drawStatus: drawStatus, statusText: statusText, goAfterLogin: goAfterLogin };

  /* =====================================================================
   * HB.form — formulário HTML sobre o canvas
   * ===================================================================== */
  var F = HB.form = { root: null, panel: null, place: 'right', onLayout: null };
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'cls') e.className = attrs[k];
      else if (k.indexOf('on') === 0 && typeof attrs[k] === 'function') e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] === true) e.setAttribute(k, '');
      else if (attrs[k] !== false && attrs[k] !== null && attrs[k] !== undefined) e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  F.el = el;
  /** abre (substituindo) o formulário. place: 'right' (login) | 'center' (diálogos). Retorna o painel vazio. */
  F.open = function (place, cls) {
    F.close();
    var root = el('div', { cls: 'hb-form ' + (cls || ''), id: 'hb-form' });
    var panel = el('div', { cls: 'hb-panel' });
    root.appendChild(panel);
    document.body.appendChild(root);
    F.root = root; F.panel = panel; F.place = place || 'right';
    // um toque no fundo do painel não deve rolar a página/canvas
    root.addEventListener('focusin', function (e) {
      var t = e.target;
      setTimeout(function () { F.layout(); try { if (t && t.scrollIntoView) t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (er) { } }, 320);
    });
    F.layout();
    return panel;
  };
  F.close = function () {
    if (!F.root) return;
    try { var a = document.activeElement; if (a && F.root.contains(a) && a.blur) a.blur(); } catch (e) { }
    if (F.root.parentNode) F.root.parentNode.removeChild(F.root);
    F.root = F.panel = null; F.onLayout = null;
  };
  F.isOpen = function () { return !!F.root; };
  /** retângulo do painel em coordenadas lógicas do canvas (para a cena desenhar ao redor) */
  F.logicalRect = function () {
    if (!F.root || !HB.engine.canvas) return null;
    var r = HB.engine.canvas.getBoundingClientRect(), b = F.panel.getBoundingClientRect();
    if (!r.width) return null;
    return { x: (b.left - r.left) / r.width * W, y: (b.top - r.top) / r.height * H, w: b.width / r.width * W, h: b.height / r.height * H };
  };
  F.layout = function () {
    if (!F.root || !HB.engine.canvas) return;
    var r = HB.engine.canvas.getBoundingClientRect();
    var vv = window.visualViewport;
    var vx = vv ? vv.offsetLeft : 0, vy = vv ? vv.offsetTop : 0;
    var vw = vv ? vv.width : window.innerWidth, vh = vv ? vv.height : window.innerHeight;
    var k = clamp(r.width / 760, 1, 1.3);
    F.root.style.setProperty('--k', k.toFixed(3));
    var w;
    if (F.place === 'right') w = clamp(r.width * 0.46, 288, 440 * k);
    else w = clamp(r.width * 0.5, 288, 460 * k);
    w = Math.min(w, vw - 12);
    var left = F.place === 'right' ? r.right - w - r.width * 0.025 : r.left + (r.width - w) / 2;
    left = clamp(left, vx + 6, vx + vw - w - 6);
    F.root.style.left = Math.round(left) + 'px';
    F.root.style.width = Math.round(w) + 'px';
    F.panel.style.maxHeight = Math.max(120, Math.floor(vh - 12)) + 'px';
    var ph = F.panel.offsetHeight;
    var top = vy + Math.max(6, (vh - ph) / 2);
    F.root.style.top = Math.round(top) + 'px';
    if (F.onLayout) F.onLayout();
  };
  (function () {
    var relayout = function () { if (F.root) F.layout(); };
    window.addEventListener('resize', relayout);
    window.addEventListener('orientationchange', function () { setTimeout(relayout, 200); });
    if (window.visualViewport) { window.visualViewport.addEventListener('resize', relayout); window.visualViewport.addEventListener('scroll', relayout); }
    if (HB.engine.onResize) HB.engine.onResize(relayout);
  })();

  /* ---------- peças do formulário ---------- */
  function field(label, attrs) {
    var a = { cls: 'hb-input', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' };
    for (var k in attrs) a[k] = attrs[k];
    var inp = el('input', a);
    var lab = el('label', { cls: 'hb-field' }, [el('span', { text: label }), inp]);
    lab.input = inp;
    return lab;
  }
  function setBusy(panel, busy, btnEl, busyText) {
    var els = panel.querySelectorAll('input,button');
    for (var i = 0; i < els.length; i++) els[i].disabled = !!busy;
    if (btnEl) {
      if (busy) { btnEl._label = btnEl._label || btnEl.textContent; btnEl.textContent = ''; btnEl.appendChild(el('span', { cls: 'hb-spin' })); btnEl.appendChild(document.createTextNode(busyText || 'Aguarde…')); }
      else if (btnEl._label) btnEl.textContent = btnEl._label;
    }
    panel.classList.toggle('busy', !!busy);
  }
  function showMsg(box, text, kind) {
    box.textContent = text || '';
    box.className = 'hb-msg' + (text ? ' show ' + (kind || 'err') : '');
    F.layout();
  }
  /** fileira de avatares (planta desenhada em mini-canvas). onPick(idx) */
  function avatarStrip(sel, onPick) {
    var wrap = el('div', { cls: 'hb-avatars', role: 'radiogroup', 'aria-label': 'Avatar' });
    var n = cloud().avatarCount(), dpr = Math.min(2, window.devicePixelRatio || 1);
    var items = [];
    for (var i = 0; i < n; i++) (function (i) {
      var cv = el('canvas', { width: Math.round(48 * dpr), height: Math.round(48 * dpr) });
      var id = cloud().avatarPlant(i), def = HB.PLANTS && HB.PLANTS[id];
      var b = el('button', { type: 'button', cls: 'hb-av' + (i === sel ? ' on' : ''), role: 'radio', 'aria-checked': i === sel ? 'true' : 'false', 'aria-label': def ? def.name : 'Avatar ' + (i + 1), title: def ? def.name : '',
        onclick: function () { items.forEach(function (it, j) { it.classList.toggle('on', j === i); it.setAttribute('aria-checked', j === i ? 'true' : 'false'); }); sfx('select'); onPick(i); } }, [cv]);
      try { var c = cv.getContext('2d'); c.scale(dpr, dpr); drawAvatar(c, i, 24, 24, 21, true); } catch (e) { }
      items.push(b); wrap.appendChild(b);
    })(i);
    wrap.scrollToSel = function () { var it = items[sel]; if (it && it.scrollIntoView) try { wrap.scrollLeft = Math.max(0, it.offsetLeft - wrap.clientWidth / 2 + it.offsetWidth / 2); } catch (e) { } };
    return wrap;
  }

  /* =====================================================================
   * Fundo comum das telas de conta
   * ===================================================================== */
  function backdrop(ctx, theme) {
    art.drawCached(ctx, 'menu-bg:' + (theme || 'day'), 0, 0, W, H, function (c) { HB.drawScenery(c, theme || 'day', [true, true, true, true, true]); });
    ctx.fillStyle = art.lin(ctx, 0, 0, 0, H, 'rgba(10,30,5,0.25)', 'rgba(10,30,5,0.6)'); ctx.fillRect(0, 0, W, H);
  }
  function miniLogo(ctx, cx, cy, s, t) {
    var T = HB.scenes.title;
    ctx.save(); ctx.translate(cx, cy); ctx.scale(s, s);
    T.word.call(T, ctx, 'Horta', -10, -54, 112, '#9be35f', '#3f8f2b', t, 0);
    T.word.call(T, ctx, 'Brava', 20, 50, 112, '#ffd23a', '#e0882a', t, 5);
    ctx.restore();
  }
  function spinner(ctx, x, y, r, t) {
    for (var i = 0; i < 10; i++) {
      var a = t * 5 + i * Math.PI / 5;
      ctx.globalAlpha = 0.25 + 0.75 * (i / 9);
      art.dewDrop(ctx, x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.22, t, false);
    }
    ctx.globalAlpha = 1;
  }
  function toast(sc, text, time) { sc.toastObj = { text: text, t: 0, time: time || 2.8 }; }
  function drawToast(ctx, sc, y) {
    var o = sc.toastObj; if (!o) return;
    o.t += 1 / 60; if (o.t > o.time) { sc.toastObj = null; return; }
    ctx.globalAlpha = Math.max(0, Math.min(1, o.t * 5, (o.time - o.t) * 3));
    ctx.font = ui.font(26, 800);
    var tw = Math.min(1100, ctx.measureText(o.text).width + 60);
    ui.panel(ctx, W / 2 - tw / 2, y - 30, tw, 60, { style: 'dark', r: 16, lw: 3 });
    ui.text(ctx, o.text, W / 2, y, { size: 26, weight: 800, maxWidth: tw - 30 });
    ctx.globalAlpha = 1;
  }
  function drawModal(ctx, m) {
    if (!m) return;
    m.t = (m.t || 0) + 1 / 60;
    ui.dim(ctx, 0.6);
    var s = U.ease.outBack(Math.min(1, m.t / 0.25));
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2);
    ui.panel(ctx, 300, 170, 680, 380, { style: m.danger ? 'wood' : 'wood', r: 26 });
    ui.text(ctx, m.title, W / 2, 232, { size: 42, color: m.danger ? '#ffb09a' : '#fff2c8', maxWidth: 620 });
    ui.textBlock(ctx, m.text, W / 2, 280, 600, { size: 24, align: 'center', color: '#fff8e6' });
    ui.drawAll(ctx, m.buttons);
    ctx.restore();
  }

  /* =====================================================================
   * BOOT — "Conectando…"
   * ===================================================================== */
  HB.scenes.boot = {
    enter: function () {
      var self = this;
      this.t = 0; this.done = false;
      HB.cloud.resume().then(function (r) {
        self.done = true;
        if (r === 'ok' || r === 'offline') goAfterLogin(true);
        else HB.engine.go('login', { reason: r });
      }, function () { HB.engine.go('login', { reason: 'error' }); });
    },
    update: function (dt) { this.t += dt; },
    draw: function (ctx) {
      backdrop(ctx, 'day');
      miniLogo(ctx, W / 2, 250, 0.9, this.t);
      spinner(ctx, W / 2, 470, 34, this.t);
      ui.text(ctx, 'Conectando…', W / 2, 560, { size: 38, color: '#fff8e6' });
    }
  };

  /* =====================================================================
   * LOGIN / CRIAR CONTA
   * ===================================================================== */
  HB.scenes.login = {
    enter: function (params) {
      params = params || {};
      this.t = 0; this.toastObj = null; this.mode = params.mode || 'login';
      this.avatar = (Math.random() * 16) | 0;
      this.values = { username: cloud().lastUsername() || '' };
      this.conn = 'checking';         // 'checking' | 'ok' | 'down'
      this.reason = params.reason;
      if (HB.audio) HB.audio.music('menu');
      this.build();
      if (params.reason === 'invalid' || params.reason === 'expired') this.msg(HB.cloud.MSG.sessao_invalida, 'info');
      else if (params.message) this.msg(params.message, params.kind || 'info');
      this.ping();
    },
    exit: function () { F.close(); },
    ping: function () {
      var self = this;
      this.conn = 'checking';
      HB.cloud.ping().then(function () {
        if (HB.engine.scene !== self) return;
        self.conn = 'ok';
        if (self.reason === 'error' && HB.cloud.hasSession && HB.cloud.hasSession()) {   // havia sessão: tenta retomar
          self.reason = null; HB.engine.go('boot'); return;
        }
        if (self.netErr) { self.netErr = false; self.msg(''); }
      }, function (e) {
        if (HB.engine.scene !== self) return;
        self.conn = 'down'; self.netErr = true;
        self.msg(HB.cloud.message(e) + ' Verifique a internet.', 'err', true);
      });
    },
    msg: function (text, kind, retry) {
      if (!this.box) return;
      showMsg(this.box, text, kind);
      if (this.retryBtn) this.retryBtn.hidden = !retry;
      F.layout();
    },
    build: function () {
      var self = this, reg = this.mode === 'register';
      var panel = F.open('right', 'hb-login');
      var tabs = el('div', { cls: 'hb-tabs', role: 'tablist' }, [
        el('button', { type: 'button', role: 'tab', cls: 'hb-tab' + (reg ? '' : ' on'), 'aria-selected': reg ? 'false' : 'true', text: 'Entrar', onclick: function () { self.setMode('login'); } }),
        el('button', { type: 'button', role: 'tab', cls: 'hb-tab' + (reg ? ' on' : ''), 'aria-selected': reg ? 'true' : 'false', text: 'Criar conta', onclick: function () { self.setMode('register'); } })
      ]);
      var form = el('form', { cls: 'hb-fields', novalidate: true, autocomplete: 'on', onsubmit: function (e) { e.preventDefault(); self.submit(); } });
      var user = field('Apelido', { name: 'username', type: 'text', autocomplete: 'username', maxlength: '20', inputmode: 'text', enterkeyhint: 'next', placeholder: 'ex.: joana_22', value: this.values.username || '' });
      user.input.addEventListener('input', function () {
        var v = user.input.value, nv = v.toLowerCase().replace(/\s+/g, '');
        if (nv !== v) user.input.value = nv;
        self.values.username = nv;
      });
      this.fields = { username: user.input };
      if (!reg) {
        var pass = field('Senha', { name: 'password', type: 'password', autocomplete: 'current-password', maxlength: '72', enterkeyhint: 'go' });
        this.fields.password = pass.input;
        form.appendChild(el('div', { cls: 'hb-row' }, [user, pass]));
      } else {
        var name = field('Nome no ranking', { name: 'display', type: 'text', autocomplete: 'nickname', autocapitalize: 'words', maxlength: '20', enterkeyhint: 'next', placeholder: 'opcional', value: this.values.display || '' });
        name.input.addEventListener('input', function () { self.values.display = name.input.value; });
        var p1 = field('Senha (mín. 6)', { name: 'new-password', type: 'password', autocomplete: 'new-password', maxlength: '72', minlength: '6', enterkeyhint: 'next' });
        var p2 = field('Confirmar senha', { name: 'confirm-password', type: 'password', autocomplete: 'new-password', maxlength: '72', enterkeyhint: 'go' });
        this.fields.display = name.input; this.fields.password = p1.input; this.fields.confirm = p2.input;
        form.appendChild(el('div', { cls: 'hb-row' }, [user, name]));
        form.appendChild(el('div', { cls: 'hb-row' }, [p1, p2]));
        var strip = avatarStrip(this.avatar, function (i) { self.avatar = i; });
        form.appendChild(el('div', { cls: 'hb-field hb-avfield' }, [el('span', { text: 'Escolha seu avatar' }), strip]));
        setTimeout(function () { strip.scrollToSel(); }, 0);
      }
      this.box = el('div', { cls: 'hb-msg', role: 'alert', 'aria-live': 'polite' });
      this.submitBtn = el('button', { type: 'submit', cls: 'hb-btn green', text: reg ? 'Criar conta e jogar' : 'Entrar' });
      this.retryBtn = el('button', { type: 'button', cls: 'hb-btn wood small', text: 'Tentar de novo', hidden: true, onclick: function () { self.msg(''); if (self.lastAction) self.submit(); else self.ping(); } });
      form.appendChild(this.box);
      form.appendChild(el('div', { cls: 'hb-actions' }, [this.retryBtn, this.submitBtn]));
      form.appendChild(el('p', { cls: 'hb-note' + (reg ? ' reg' : ''), text: reg ? 'Sem e-mail: só apelido e senha. Guarde bem a senha — não dá para recuperar.' : 'Seu progresso fica salvo na nuvem e vale em qualquer aparelho.' }));
      // Enter num campo com o próximo vazio: vai para o próximo em vez de enviar
      var order = reg ? ['username', 'display', 'password', 'confirm'] : ['username', 'password'];
      order.forEach(function (k, i) {
        self.fields[k].addEventListener('keydown', function (e) {
          if (e.key !== 'Enter') return;
          var next = self.fields[order[i + 1]];
          if (next && !next.value) { e.preventDefault(); next.focus(); }
        });
      });
      panel.appendChild(tabs); panel.appendChild(form);
      F.layout();
    },
    setMode: function (m) {
      if (this.mode === m || this.busy) return;
      sfx('select');
      this.mode = m; this.lastAction = null;
      this.build();
      if (this.conn === 'down') this.msg(HB.cloud.MSG.rede + ' Verifique a internet.', 'err', true);
    },
    submit: function () {
      var self = this, f = this.fields, C = HB.cloud;
      if (this.busy) return;
      var u = f.username.value.trim().toLowerCase(), pw = f.password.value;
      var p;
      if (this.mode === 'login') {
        if (!u) { this.msg('Digite seu apelido.'); f.username.focus(); return; }
        if (!pw) { this.msg('Digite sua senha.'); f.password.focus(); return; }
        p = function () { return C.login(u, pw); };
      } else {
        if (!C.validUsername(u)) { this.msg(C.MSG.usuario_invalido); f.username.focus(); return; }
        if (pw.length < 6) { this.msg(C.MSG.senha_curta); f.password.focus(); return; }
        if (pw !== f.confirm.value) { this.msg(C.MSG.senhas_diferentes); f.confirm.focus(); return; }
        var d = f.display.value.trim(), av = this.avatar;
        p = function () { return C.register(u, pw, d, av); };
      }
      this.lastAction = p;
      this.busy = true; this.msg('');
      setBusy(F.panel, true, this.submitBtn, this.mode === 'login' ? 'Entrando…' : 'Criando conta…');
      p().then(function (player) {
        self.busy = false;
        if (HB.engine.scene !== self) return;
        sfx('select');
        HB.welcome = (self.mode === 'login' ? 'Bem-vindo de volta, ' : 'Conta criada! Boa sorte, ') + ((player && player.displayName) || u) + '!';
        F.close();
        goAfterLogin(false);
      }, function (e) {
        self.busy = false;
        if (HB.engine.scene !== self || !F.panel) return;
        setBusy(F.panel, false, self.submitBtn);
        sfx('error');
        var net = e && (e.code === 'rede' || e.code === 'servidor');
        if (!net) self.lastAction = null;
        self.msg(C.message(e), 'err', net);
        if (e && (e.code === 'login_invalido' || e.code === 'senha_invalida' || e.code === 'senha_curta')) { f.password.value = ''; if (self.fields.confirm) self.fields.confirm.value = ''; }
        if (e && (e.code === 'usuario_existe' || e.code === 'usuario_invalido')) try { f.username.focus(); f.username.select(); } catch (er) { }
        if (e && e.code === 'login_invalido') try { f.password.focus(); } catch (er) { }
      });
    },
    update: function (dt) { this.t += dt; },
    draw: function (ctx) {
      var t = this.t;
      backdrop(ctx, 'day');
      var fr = F.logicalRect();
      var right = fr ? clamp(fr.x - 10, 420, W) : W * 0.55;
      var cx = right / 2;
      var sc = clamp(right / 760, 0.55, 0.85);
      miniLogo(ctx, cx, 150, sc, t);
      // placa
      var pw = Math.min(right - 60, 520), py = 290;
      ui.panel(ctx, cx - pw / 2, py, pw, 104, { style: 'wood', r: 20 });
      var reg = this.mode === 'register';
      ui.textBlock(ctx, reg ? 'Crie sua conta para salvar o progresso na nuvem e disputar o ranking com os amigos!' :
        'Entre na sua conta para continuar de onde parou — em qualquer aparelho.', cx, py + 18, pw - 40, { size: 22, align: 'center', color: '#fff8e6', lineH: 26 });
      // personagens
      var gy = 650;
      if (reg) {
        drawAvatar(ctx, this.avatar, cx - 80, 540, 92);
        ui.text(ctx, (HB.PLANTS[cloud().avatarPlant(this.avatar)] || {}).name || '', cx - 80, 656, { size: 24, color: '#fff27a', maxWidth: 260 });
        HB.drawZombiePreview && HB.ZOMBIES && HB.ZOMBIES.comum && HB.drawZombiePreview(ctx, HB.ZOMBIES.comum, cx + 140, 700, 0.8);
      } else {
        HB.drawPlantPreview(ctx, HB.PLANTS.milho, cx - 120, gy + 40, 1.1);
        if (HB.PLANTS.coco) HB.drawPlantPreview(ctx, HB.PLANTS.coco, cx - 10, gy + 50, 0.9);
        if (HB.ZOMBIES && HB.ZOMBIES.capacete) HB.drawZombiePreview(ctx, HB.ZOMBIES.capacete, cx + 150, gy + 52, 0.85);
      }
      // estado do servidor
      var cs = this.conn === 'ok' ? 'ok' : this.conn === 'down' ? 'offline' : 'syncing';
      drawStatus(ctx, 34, H - 30, 26, cs, t);
      ui.text(ctx, this.conn === 'ok' ? 'Servidor online' : this.conn === 'down' ? 'Sem conexão' : 'Verificando servidor…', 54, H - 29, { size: 18, weight: 800, align: 'left', color: '#e8f5d0', lw: 3 });
      drawToast(ctx, this, 640);
    },
    pointerdown: function () { try { var a = document.activeElement; if (a && a.blur && F.root && F.root.contains(a)) a.blur(); } catch (e) { } }
  };

  /* =====================================================================
   * RANKING
   * ===================================================================== */
  var RK = { x: 120, y: 116, w: 1040, h: 586, rowH: 64, head: 50 };
  HB.scenes.ranking = {
    enter: function (params) {
      var self = this;
      params = params || {};
      this.from = params.from || 'title';
      this.t = 0; this.rows = null; this.state = 'loading'; this.err = ''; this.scroll = 0; this.vel = 0; this.pull = 0; this.drag = null; this.toastObj = null;
      if (HB.audio) HB.audio.music('menu');
      this.buttons = [
        btn({ x: 20, y: 18, w: 80, h: 80, icon: 'back', style: 'wood', onClick: function () { self.back(); } }),
        btn({ x: 1000, y: 22, w: 260, h: 76, label: 'Atualizar', icon: 'restart', iconSize: 36, style: 'blue', size: 28, enabled: function () { return self.state !== 'loading'; }, onClick: function () { self.load(); } })
      ];
      this.load();
    },
    back: function () { HB.engine.go(this.from === 'map' ? 'map' : 'title'); },
    load: function () {
      var self = this;
      this.state = 'loading'; this.loadT = 0;
      if (HB.cloud.isLoggedIn() && HB.cloud.isDirty()) HB.cloud.syncNow();
      var start = function () {
        HB.cloud.leaderboard(50).then(function (rows) {
          if (HB.engine.scene !== self) return;
          self.rows = rows; self.state = 'ok'; self.scroll = Math.min(self.scroll, self.maxScroll());
        }, function (e) {
          if (HB.engine.scene !== self) return;
          self.state = 'error'; self.err = HB.cloud.message(e);
        });
      };
      // dá um instante para o envio pendente chegar antes de ler o ranking
      if (HB.cloud.isLoggedIn() && HB.cloud.status === 'syncing') setTimeout(start, 600); else start();
    },
    listH: function () { return RK.h - RK.head - 12 - (this.meOutside() ? RK.rowH + 8 : 0); },
    maxScroll: function () { return Math.max(0, (this.rows ? this.rows.length : 0) * RK.rowH - this.listH()); },
    myIndex: function () {
      var me = HB.cloud.username(); if (!me || !this.rows) return -1;
      for (var i = 0; i < this.rows.length; i++) if (String(this.rows[i].username).toLowerCase() === me) return i;
      return -1;
    },
    meOutside: function () { return this.state === 'ok' && HB.cloud.isLoggedIn() && this.rows && this.rows.length > 0 && this.myIndex() < 0; },
    update: function (dt) {
      this.t += dt; this.loadT = (this.loadT || 0) + dt;
      if (!this.drag) {
        if (Math.abs(this.vel) > 5) { this.scroll += this.vel * dt; this.vel *= Math.pow(0.04, dt); } else this.vel = 0;
        var mx = this.maxScroll();
        if (this.scroll < 0) this.scroll = U.approach(this.scroll, 0, Math.max(40, -this.scroll * 10) * dt);
        if (this.scroll > mx) this.scroll = U.approach(this.scroll, mx, Math.max(40, (this.scroll - mx) * 10) * dt);
        this.pull = U.approach(this.pull, 0, dt * 600);
      }
    },
    draw: function (ctx) {
      var t = this.t, i;
      backdrop(ctx, 'night');
      ui.text(ctx, 'Ranking', W / 2, 60, { size: 54, color: '#fff27a' });
      ui.panel(ctx, RK.x, RK.y, RK.w, RK.h, { style: 'wood', r: 24 });
      // cabeçalho
      var cols = this.cols();
      var hy = RK.y + 30;
      ui.text(ctx, '#', cols.pos, hy, { size: 20, color: '#ffe9c2' });
      ui.text(ctx, 'Jogador', cols.name, hy, { size: 20, color: '#ffe9c2', align: 'left' });
      art.icon(ctx, 'star', cols.stars - 56, hy, 24); ui.text(ctx, 'Estrelas', cols.stars + 8, hy, { size: 20, color: '#ffe9c2' });
      ui.text(ctx, 'Fases', cols.levels, hy, { size: 20, color: '#ffe9c2' });
      ui.text(ctx, 'Sobrevivência', cols.surv, hy, { size: 20, color: '#ffe9c2' });
      var lx = RK.x + 14, ly = RK.y + RK.head, lw = RK.w - 28, lh = this.listH();
      art.rrect(ctx, lx, ly, lw, lh, 14, 'rgba(40,22,8,0.45)', 0);
      if (this.state === 'loading' && !this.rows) {
        spinner(ctx, W / 2, ly + lh / 2 - 20, 30, t);
        ui.text(ctx, 'Carregando ranking…', W / 2, ly + lh / 2 + 50, { size: 26 });
      } else if (this.state === 'error' && !this.rows) {
        drawStatus(ctx, W / 2, ly + lh / 2 - 60, 60, 'offline', t);
        ui.text(ctx, this.err || 'Não foi possível carregar o ranking.', W / 2, ly + lh / 2 + 10, { size: 26, maxWidth: lw - 40 });
        ui.text(ctx, 'Toque em "Atualizar" para tentar de novo.', W / 2, ly + lh / 2 + 52, { size: 20, weight: 800, color: '#ffe9c2' });
      } else if (this.rows && !this.rows.length) {
        ui.text(ctx, 'Ninguém no ranking ainda. Seja o primeiro!', W / 2, ly + lh / 2, { size: 28 });
      } else if (this.rows) {
        ctx.save(); art.rrectPath(ctx, lx, ly, lw, lh, 14); ctx.clip();
        var off = -this.scroll + this.pull, me = this.myIndex();
        if (this.pull > 4) {
          ctx.globalAlpha = Math.min(1, this.pull / 90);
          ui.text(ctx, this.pull > 90 ? 'Solte para atualizar' : 'Puxe para atualizar', W / 2, ly + this.pull / 2, { size: 20, weight: 800, color: '#ffe9c2' });
          ctx.globalAlpha = 1;
        }
        var first = Math.max(0, Math.floor(-off / RK.rowH)), last = Math.min(this.rows.length, first + Math.ceil(lh / RK.rowH) + 2);
        for (i = first; i < last; i++) this.drawRow(ctx, this.rows[i], i, ly + off + i * RK.rowH, i === me, cols);
        ctx.restore();
        // barra de rolagem
        var ms = this.maxScroll();
        if (ms > 0) {
          var bh = Math.max(40, lh * lh / (lh + ms)), by = ly + (lh - bh) * clamp(this.scroll / ms, 0, 1);
          art.rrect(ctx, lx + lw - 10, by, 6, bh, 3, 'rgba(255,240,200,0.5)', 0);
        }
        if (this.state === 'loading') spinner(ctx, RK.x + RK.w - 40, RK.y + 30, 12, t);
        if (this.state === 'error') ui.text(ctx, this.err, W / 2, RK.y + RK.h + 0, { size: 18, color: '#ffb09a' });
      }
      if (this.meOutside()) {
        var p = HB.cloud.player || {}, s = HB.cloud.localStats();
        var row = { username: HB.cloud.username(), displayName: p.displayName, avatar: p.avatar, stars: Math.max(p.stars | 0, s.stars), levelsDone: Math.max(p.levelsDone | 0, s.levelsDone), survivalBest: Math.max(p.survivalBest | 0, s.survivalBest) };
        this.drawRow(ctx, row, -1, ly + lh + 8, true, cols);
      }
      ui.drawAll(ctx, this.buttons);
      drawToast(ctx, this, 640);
    },
    cols: function () { return { pos: RK.x + 58, av: RK.x + 120, name: RK.x + 164, stars: RK.x + 640, levels: RK.x + 790, surv: RK.x + 935 }; },
    drawRow: function (ctx, r, i, y, mine, cols) {
      var x = RK.x + 20, w = RK.w - 40, h = RK.rowH - 6;
      var bg = mine ? art.lin(ctx, 0, y, 0, y + h, '#fff07a', '#f2b51e') : i % 2 ? 'rgba(255,240,210,0.10)' : 'rgba(255,240,210,0.18)';
      art.rrect(ctx, x, y + 3, w, h, 14, bg, mine ? 3 : 0);
      var cy = y + 3 + h / 2;
      var tc = mine ? '#4a2a08' : '#fff8e6', st = mine ? false : undefined;
      if (i >= 0 && i < 3) {
        var medal = ['#ffd23a', '#d8dde2', '#e0965a'][i];
        art.circle(ctx, cols.pos, cy, 20, medal, 3);
        ui.text(ctx, String(i + 1), cols.pos, cy + 1, { size: 22, color: '#4a2a08', stroke: false, shadow: false });
      } else ui.text(ctx, i >= 0 ? String(i + 1) : '—', cols.pos, cy + 1, { size: 24, color: tc, stroke: st, shadow: !mine });
      drawAvatar(ctx, r.avatar | 0, cols.av, cy, 24);
      ui.text(ctx, r.displayName || r.username, cols.name, cy - 8, { size: 24, align: 'left', color: tc, stroke: st, shadow: !mine, maxWidth: 380 });
      ui.text(ctx, '@' + r.username + (mine ? '  (você)' : ''), cols.name, cy + 15, { size: 15, weight: 800, align: 'left', color: mine ? '#6b4a1a' : '#e8d8b8', stroke: false, shadow: false, maxWidth: 380 });
      ui.text(ctx, String(r.stars | 0), cols.stars, cy + 1, { size: 26, color: mine ? '#4a2a08' : '#fff27a', stroke: st, shadow: !mine });
      ui.text(ctx, String(r.levelsDone | 0), cols.levels, cy + 1, { size: 24, color: tc, stroke: st, shadow: !mine });
      ui.text(ctx, (r.survivalBest | 0) ? (r.survivalBest | 0) + ' ondas' : '—', cols.surv, cy + 1, { size: 22, color: tc, stroke: st, shadow: !mine });
    },
    inList: function (p) { return p.x >= RK.x && p.x <= RK.x + RK.w && p.y >= RK.y + RK.head && p.y <= RK.y + RK.h; },
    pointerdown: function (p) {
      if (ui.handle(this.buttons, 'pointerdown', p)) return;
      if (this.inList(p)) { this.drag = { y: p.y, s: this.scroll, last: p.y, t: performance.now() }; this.vel = 0; }
    },
    pointermove: function (p) {
      if (this.drag && p.down) {
        var dy = p.y - this.drag.y, s = this.drag.s - dy, now = performance.now();
        if (s < 0 && this.state !== 'loading') { this.pull = Math.min(140, -s * 0.6); this.scroll = 0; }
        else { this.pull = 0; this.scroll = s; }
        var dtm = Math.max(1, now - this.drag.t);
        this.vel = -(p.y - this.drag.last) / dtm * 1000; this.drag.last = p.y; this.drag.t = now;
        return;
      }
      ui.handle(this.buttons, 'pointermove', p);
    },
    pointerup: function (p) {
      if (this.drag) {
        var pulled = this.pull > 90;
        this.drag = null;
        if (pulled) { sfx('select'); this.load(); }
        return;
      }
      ui.handle(this.buttons, 'pointerup', p);
    },
    key: function (k) {
      if (k === 'Escape') this.back();
      if (k === 'ArrowDown') this.scroll = Math.min(this.maxScroll(), this.scroll + RK.rowH * 3);
      if (k === 'ArrowUp') this.scroll = Math.max(0, this.scroll - RK.rowH * 3);
    }
  };

  /* =====================================================================
   * MINHA CONTA (perfil, sair, excluir)
   * ===================================================================== */
  HB.scenes.account = {
    enter: function (params) {
      var self = this;
      params = params || {};
      this.from = params.from || 'settings'; this.settingsFrom = params.settingsFrom || 'title';
      this.t = 0; this.modal = null; this.toastObj = null; this.busy = false;
      if (HB.audio) HB.audio.music('menu');
      var bx = 640, bw = 520;
      this.buttons = [
        btn({ x: 20, y: 18, w: 80, h: 80, icon: 'back', style: 'wood', onClick: function () { self.back(); } }),
        btn({ x: bx, y: 300, w: bw, h: 80, label: 'Editar perfil', icon: 'gear', iconSize: 36, style: 'blue', size: 28, onClick: function () { self.editProfile(); } }),
        btn({ x: bx, y: 396, w: bw, h: 80, label: 'Sincronizar agora', icon: 'restart', iconSize: 36, style: 'green', size: 28, enabled: function () { return HB.cloud.status !== 'syncing'; },
          onClick: function () {
            HB.cloud.refresh().then(function (ok) { if (HB.engine.scene === self) toast(self, ok ? 'Progresso sincronizado!' : HB.cloud.message(HB.cloud.lastError || 'rede')); });
          } }),
        btn({ x: bx, y: 492, w: 250, h: 80, label: 'Sair da conta', icon: 'home', iconSize: 34, style: 'wood', size: 24, onClick: function () { self.askLogout(); } }),
        btn({ x: bx + 270, y: 492, w: 250, h: 80, label: 'Excluir conta', icon: 'close', iconSize: 30, style: 'red', size: 24, onClick: function () { self.askDelete(); } })
      ];
    },
    exit: function () { F.close(); },
    back: function () { F.close(); HB.engine.go(this.from === 'title' ? 'title' : 'settings', { from: this.settingsFrom }); },
    askLogout: function () {
      var self = this;
      var pend = HB.cloud.isDirty();
      this.modal = { title: 'Sair da conta?', t: 0,
        text: pend ? 'Ainda há progresso esperando para subir. Vamos tentar enviar agora; se estiver sem internet, ele fica guardado neste aparelho e sobe no próximo login.' : 'Seu progresso está salvo na nuvem. Para jogar de novo é só entrar com seu apelido e senha.',
        buttons: [
          btn({ x: 350, y: 440, w: 280, h: 84, label: 'Cancelar', style: 'green', size: 32, onClick: function () { self.modal = null; } }),
          btn({ x: 650, y: 440, w: 280, h: 84, label: 'Sair', style: 'wood', size: 32, onClick: function () {
            self.modal = null; self.busy = true;
            HB.cloud.logout().then(function () { self.busy = false; HB.engine.go('login', { message: 'Você saiu da conta. Até a próxima!', kind: 'info' }); });
          } })
        ] };
    },
    askDelete: function () {
      var self = this;
      this.modal = { title: 'Excluir conta?', danger: true, t: 0,
        text: 'A conta "' + HB.cloud.username() + '", as estrelas, as plantas ganhas e o lugar no ranking serão apagados para sempre. Isso não pode ser desfeito.',
        buttons: [
          btn({ x: 350, y: 440, w: 280, h: 84, label: 'Cancelar', style: 'green', size: 32, onClick: function () { self.modal = null; } }),
          btn({ x: 650, y: 440, w: 280, h: 84, label: 'Continuar', style: 'red', size: 32, onClick: function () { self.modal = null; self.deleteForm(); } })
        ] };
    },
    deleteForm: function () {
      var self = this;
      var panel = F.open('center', 'hb-danger');
      var pass = field('Digite sua senha para confirmar', { name: 'password', type: 'password', autocomplete: 'current-password', maxlength: '72', enterkeyhint: 'done' });
      var box = el('div', { cls: 'hb-msg', role: 'alert' });
      var go = el('button', { type: 'submit', cls: 'hb-btn red', text: 'Excluir conta' });
      var cancel = el('button', { type: 'button', cls: 'hb-btn wood', text: 'Cancelar', onclick: function () { F.close(); } });
      var form = el('form', { cls: 'hb-fields', novalidate: true, onsubmit: function (e) {
        e.preventDefault();
        if (!pass.input.value) { showMsg(box, 'Digite sua senha.'); pass.input.focus(); return; }
        setBusy(panel, true, go, 'Excluindo…');
        HB.cloud.deleteAccount(pass.input.value).then(function () {
          F.close();
          HB.engine.go('login', { message: 'Conta excluída. Obrigado por jogar!', kind: 'info', mode: 'register' });
        }, function (er) {
          if (!F.panel) return;
          setBusy(panel, false, go); sfx('error');
          showMsg(box, er && er.code === 'login_invalido' ? 'Senha incorreta.' : HB.cloud.message(er));
          pass.input.value = ''; pass.input.focus();
        });
      } }, [
        el('h2', { cls: 'hb-title danger', text: 'Excluir para sempre?' }),
        el('input', { type: 'text', name: 'username', autocomplete: 'username', value: HB.cloud.username() || '', cls: 'hb-hidden', tabindex: '-1', 'aria-hidden': 'true', readonly: true }),
        pass, box, el('div', { cls: 'hb-actions' }, [cancel, go])
      ]);
      panel.appendChild(form);
      F.layout();
      setTimeout(function () { try { pass.input.focus(); } catch (e) { } }, 60);
    },
    editProfile: function () {
      var self = this, C = HB.cloud, pl = C.player || {};
      var av = pl.avatar | 0;
      var panel = F.open('center', 'hb-profile');
      var name = field('Nome no ranking', { name: 'display', type: 'text', autocomplete: 'nickname', autocapitalize: 'words', maxlength: '20', value: pl.displayName || '', enterkeyhint: 'done' });
      var strip = avatarStrip(av, function (i) { av = i; });
      var box = el('div', { cls: 'hb-msg', role: 'alert' });
      var save = el('button', { type: 'submit', cls: 'hb-btn green', text: 'Salvar' });
      var cancel = el('button', { type: 'button', cls: 'hb-btn wood', text: 'Cancelar', onclick: function () { F.close(); } });
      var form = el('form', { cls: 'hb-fields', novalidate: true, onsubmit: function (e) {
        e.preventDefault();
        var d = name.input.value.trim();
        if (!d) { showMsg(box, 'Digite um nome.'); name.input.focus(); return; }
        setBusy(panel, true, save, 'Salvando…');
        C.updateProfile(d, av).then(function () {
          F.close(); if (HB.engine.scene === self) toast(self, 'Perfil atualizado!'); sfx('select');
        }, function (er) {
          if (!F.panel) return;
          setBusy(panel, false, save); sfx('error'); showMsg(box, C.message(er));
        });
      } }, [el('h2', { cls: 'hb-title', text: 'Editar perfil' }), name,
        el('div', { cls: 'hb-field hb-avfield' }, [el('span', { text: 'Avatar' }), strip]), box, el('div', { cls: 'hb-actions' }, [cancel, save])]);
      panel.appendChild(form);
      F.layout();
      setTimeout(function () { strip.scrollToSel(); }, 0);
    },
    update: function (dt) { this.t += dt; },
    draw: function (ctx) {
      var t = this.t, C = HB.cloud, p = C.player || {}, s = C.localStats();
      backdrop(ctx, 'day');
      ui.text(ctx, 'Minha conta', W / 2, 60, { size: 50, color: '#fff27a' });
      ui.panel(ctx, 100, 116, 1080, 490, { style: 'wood', r: 26 });
      // cartão do jogador
      art.rrect(ctx, 130, 146, 470, 430, 20, 'rgba(40,22,8,0.4)', 0);
      drawAvatar(ctx, p.avatar | 0, 365, 262, 92);
      ui.text(ctx, p.displayName || C.username() || '', 365, 390, { size: 36, color: '#fff8e6', maxWidth: 440 });
      ui.text(ctx, '@' + (C.username() || ''), 365, 428, { size: 20, weight: 800, color: '#ffe9c2', stroke: false });
      var stars = Math.max(s.stars, p.stars | 0), lv = Math.max(s.levelsDone, p.levelsDone | 0), sb = Math.max(s.survivalBest, p.survivalBest | 0);
      var sy = 492;
      art.icon(ctx, 'star', 196, sy, 34); ui.text(ctx, String(stars), 196, sy + 40, { size: 26, color: '#fff27a' });
      art.icon(ctx, 'flag', 365, sy, 34); ui.text(ctx, lv + (lv === 1 ? ' fase' : ' fases'), 365, sy + 40, { size: 24 });
      art.icon(ctx, 'trophy', 534, sy, 34); ui.text(ctx, sb ? sb + ' ondas' : '—', 534, sy + 40, { size: 24 });
      // estado
      ui.text(ctx, 'Progresso na nuvem', 900, 170, { size: 26, color: '#ffe9c2' });
      drawStatus(ctx, 760, 232, 44, C.status, t);
      var desc = { ok: 'Tudo salvo no servidor.', syncing: 'Enviando seu progresso…', pending: C.needsLogin ? 'Sessão expirada: entre de novo.' : 'Mudanças esperando para subir.', offline: 'Sem conexão: salvo neste aparelho e sobe quando a internet voltar.' }[C.status] || '';
      ui.text(ctx, statusText(C.status), 800, 222, { size: 28, align: 'left', color: (STATUS[C.status] || STATUS.offline)[1] });
      ui.textBlock(ctx, desc, 800, 244, 350, { size: 18, align: 'left', color: '#fff8e6', lineH: 22, weight: 800 });
      ui.drawAll(ctx, this.buttons);
      ui.text(ctx, 'Configurações de som e tela ficam só neste aparelho.', W / 2, 650, { size: 19, weight: 800, color: '#e8f5d0' });
      if (this.busy) { ui.dim(ctx, 0.5); spinner(ctx, W / 2, H / 2, 34, t); }
      if (F.isOpen()) ui.dim(ctx, 0.6);
      drawModal(ctx, this.modal);
      drawToast(ctx, this, 640);
    },
    route: function (type, p) {
      if (this.busy) return true;
      if (F.isOpen()) { if (type === 'pointerdown') F.close(); return true; }
      if (this.modal) { ui.handle(this.modal.buttons, type, p); return true; }
      return ui.handle(this.buttons, type, p);
    },
    pointerdown: function (p) { this.route('pointerdown', p); },
    pointermove: function (p) { this.route('pointermove', p); },
    pointerup: function (p) { this.route('pointerup', p); },
    key: function (k) { if (k === 'Escape') { if (F.isOpen()) F.close(); else if (this.modal) this.modal = null; else this.back(); } }
  };
})();
