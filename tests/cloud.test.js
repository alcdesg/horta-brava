/* Horta Brava — testes das contas na nuvem (Playwright + Chromium, celular deitado com toque).
 * Uso:
 *   node tests/cloud.test.js [pastaDeScreenshots]          servidor simulado (page.route intercepta /rest/v1/rpc/*)
 *   node tests/cloud.test.js --live [pastaDeScreenshots]   servidor real: cria qa_<aleatório>, joga, confere o ranking
 *                                                           e SEMPRE exclui a conta no fim
 * Simulado: criar conta (validações), senha errada, login, mescla de progresso, envio automático depois de vencer
 * uma fase, offline → pendente → reenvio, sair, duas contas no mesmo aparelho sem misturar, retomada no boot
 * (online/offline/sessão expirada), ranking, editar perfil, excluir conta, servidor inacessível, layout do formulário
 * (iPhone 13 e iPhone SE deitados, teclado aberto simulado).
 */
'use strict';
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const args = process.argv.slice(2);
const LIVE = args.includes('--live');
const OUT = args.filter(a => !a.startsWith('--'))[0] || process.env.SHOTS || path.join(__dirname, 'shots', 'cloud');
fs.mkdirSync(OUT, { recursive: true });
const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const BASE = 'https://lbaotlkcmjnqunstxbvr.supabase.co';
const APIKEY = 'sb_publishable_fvOX_3F-4E7lt8hu5YmUBQ_jHBlPinR';

let failures = 0, passes = 0;
const errors = [];
function check(cond, msg) { if (cond) { passes++; console.log('  ok: ' + msg); } else { failures++; console.log('  FALHOU: ' + msg); } }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms, step) {
  const end = Date.now() + (ms || 5000);
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return v; await sleep(step || 100); }
}

/* =====================================================================
 * Servidor simulado (mesmo contrato das funções hb_* do Supabase)
 * ===================================================================== */
function makeMock() {
  const M = { players: {}, sessions: {}, fails: {}, calls: [], offline: false, slow: 0, seq: 0 };
  const E = code => ({ status: 400, body: { code: 'P0001', message: 'hb:' + code } });
  const summary = (p, withProg) => {
    const comp = (p.progress && typeof p.progress.completed === 'object' && p.progress.completed) || {};
    let stars = 0, lv = 0;
    for (const k in comp) { stars += Math.max(0, Math.min(3, +comp[k] || 0)); lv++; }
    const o = { id: p.id, username: p.username, displayName: p.displayName, avatar: p.avatar, stars, levelsDone: lv,
      survivalBest: Math.max(0, +(p.progress && p.progress.survivalBest) || 0), updatedAt: p.updatedAt };
    if (withProg) o.progress = p.progress;
    return o;
  };
  const newSession = u => { const t = 'tok_' + (++M.seq) + '_' + Math.random().toString(36).slice(2); M.sessions[t] = u; return t; };
  const who = t => M.sessions[t] && M.players[M.sessions[t]] ? M.sessions[t] : null;
  M.handle = function (fn, a) {
    M.calls.push({ fn, a });
    const u = String(a.p_username || '').trim().toLowerCase();
    switch (fn) {
      case 'hb_register': {
        if (!/^[a-z0-9_.-]{3,20}$/.test(u)) return E('usuario_invalido');
        if (!a.p_password || a.p_password.length < 4 || a.p_password.length > 72) return E('senha_invalida');
        if (M.players[u]) return E('usuario_existe');
        M.players[u] = { id: 'id-' + u, username: u, pass: a.p_password, displayName: (String(a.p_display_name || '').trim() || u).slice(0, 20),
          avatar: Math.max(0, Math.min(31, a.p_avatar | 0)), progress: {}, updatedAt: new Date().toISOString() };
        return { status: 200, body: { token: newSession(u), player: summary(M.players[u], true) } };
      }
      case 'hb_login': {
        if ((M.fails[u] || 0) >= 8) return E('muitas_tentativas');
        const p = M.players[u];
        if (!p || p.pass !== a.p_password) { M.fails[u] = (M.fails[u] || 0) + 1; return E('login_invalido'); }
        return { status: 200, body: { token: newSession(u), player: summary(p, true) } };
      }
      case 'hb_me': { const w = who(a.p_token); if (!w) return E('sessao_invalida'); return { status: 200, body: summary(M.players[w], true) }; }
      case 'hb_logout': delete M.sessions[a.p_token]; return { status: 200, body: null };
      case 'hb_save_progress': {
        const w = who(a.p_token); if (!w) return E('sessao_invalida');
        const pr = a.p_progress;
        if (!pr || typeof pr !== 'object' || Array.isArray(pr) || JSON.stringify(pr).length > 32768) return E('progresso_invalido');
        const p = M.players[w];
        p.progress = pr; p.updatedAt = new Date().toISOString();
        if (a.p_display_name && String(a.p_display_name).trim()) p.displayName = String(a.p_display_name).trim().slice(0, 20);
        // como no servidor real: p_avatar nulo mantém o avatar atual
        if (a.p_avatar !== null && a.p_avatar !== undefined) p.avatar = Math.max(0, Math.min(31, a.p_avatar | 0));
        return { status: 200, body: summary(p, false) };
      }
      case 'hb_leaderboard': {
        const rows = Object.values(M.players).map(p => summary(p, false))
          .sort((x, y) => y.stars - x.stars || y.levelsDone - x.levelsDone || y.survivalBest - x.survivalBest)
          .slice(0, Math.min(100, a.p_limit || 50))
          .map(r => ({ username: r.username, displayName: r.displayName, avatar: r.avatar, stars: r.stars, levelsDone: r.levelsDone, survivalBest: r.survivalBest }));
        return { status: 200, body: rows };
      }
      case 'hb_delete_account': {
        const w = who(a.p_token); if (!w) return E('sessao_invalida');
        if (M.players[w].pass !== a.p_password) return E('login_invalido');
        delete M.players[w];
        for (const t in M.sessions) if (M.sessions[t] === w) delete M.sessions[t];
        return { status: 200, body: null };
      }
    }
    return { status: 404, body: { message: 'not found' } };
  };
  M.count = fn => M.calls.filter(c => c.fn === fn).length;
  M.lastSave = () => { const c = M.calls.filter(c => c.fn === 'hb_save_progress'); return c.length ? c[c.length - 1].a : null; };
  return M;
}
async function attachMock(ctx, M) {
  await ctx.route('**/rest/v1/rpc/*', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors() });
    if (M.offline) return route.abort('internetdisconnected');
    if (M.slow) await sleep(M.slow);
    const fn = req.url().split('/').pop().split('?')[0];
    let a = {};
    try { a = JSON.parse(req.postData() || '{}'); } catch (e) { }
    const ok = req.headers()['apikey'] === APIKEY;
    const r = ok ? M.handle(fn, a) : { status: 401, body: { message: 'Invalid API key' } };
    await route.fulfill({ status: r.status, headers: Object.assign({ 'content-type': 'application/json' }, cors()), body: r.body === null ? 'null' : JSON.stringify(r.body) });
  });
}
function cors() { return { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' }; }

/* =====================================================================
 * Ajudantes de página
 * ===================================================================== */
async function newPhone(browser, devName, tag, M) {
  const ctx = await browser.newContext({ ...devices[devName] });
  if (M) await attachMock(ctx, M);
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error') errors.push(`[${tag}] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`[${tag}] pageerror: ${e.message}`));
  page._ctx = ctx; page._tag = tag;
  return page;
}
const scene = page => page.evaluate(() => HB.engine.sceneName);
const waitScene = (page, name, t) => page.waitForFunction(n => window.HB && HB.engine && HB.engine.sceneName === n && !HB.engine.transitioning, name, { timeout: t || 8000 });
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.png') });
async function L(page, x, y) {
  const r = await page.evaluate(() => { const b = document.getElementById('game').getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, h: b.height }; });
  return { x: r.l + x / 1280 * r.w, y: r.t + y / 720 * r.h };
}
async function tapL(page, x, y) { const p = await L(page, x, y); await page.touchscreen.tap(p.x, p.y); await sleep(60); }
const buttons = page => page.evaluate(() => {
  const s = HB.engine.scene, out = [];
  (s.buttons || []).forEach(b => { if (b.isVisible()) out.push({ l: b.label || b.icon || (b.w === 300 && b.h === 84 ? 'chip' : ''), x: b.x + b.w / 2, y: b.y + b.h / 2 }); });
  if (s.modal) s.modal.buttons.forEach(b => out.push({ l: 'modal:' + b.label, x: b.x + b.w / 2, y: b.y + b.h / 2 }));
  return out;
});
async function tapButton(page, re) {
  const b = (await buttons(page)).find(b => re.test(b.l));
  if (!b) throw new Error('botão ' + re + ' não encontrado em ' + (await scene(page)));
  await tapL(page, b.x, b.y);
}
/** toca num elemento do formulário HTML (toque real no centro dele) */
async function tapEl(page, sel) {
  const loc = page.locator(sel).first();
  await loc.waitFor({ state: 'visible', timeout: 5000 });
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await sleep(60);
}
async function typeInto(page, sel, text) { await tapEl(page, sel); await page.locator(sel).first().fill(''); await page.keyboard.type(text, { delay: 5 }); }
const msgText = page => page.evaluate(() => { const m = document.querySelector('#hb-form .hb-msg'); return m && m.classList.contains('show') ? m.textContent : ''; });
const cloudState = page => page.evaluate(() => Object.assign(HB.cloud._debug.state(), { player: HB.cloud.player, completed: HB.save.progress().completed, plants: HB.save.progress().unlockedPlants }));

/** confere o formulário: dentro da tela, fontes ≥ 16px, campos tocáveis */
async function checkFormLayout(page, tag) {
  const info = await page.evaluate(() => {
    const root = document.getElementById('hb-form'); if (!root) return null;
    const pr = root.querySelector('.hb-panel').getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const inputs = Array.from(root.querySelectorAll('input.hb-input')).filter(i => i.offsetParent);
    const fonts = inputs.map(i => parseFloat(getComputedStyle(i).fontSize));
    const tappable = inputs.every(i => { i.scrollIntoView({ block: 'nearest' }); const r = i.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e === i; });
    const panel = root.querySelector('.hb-panel');
    return { l: pr.left, t: pr.top, r: pr.right, b: pr.bottom, vw, vh, fonts, tappable, n: inputs.length, scrollable: panel.scrollHeight > panel.clientHeight + 1 };
  });
  check(!!info, tag + ': formulário presente');
  if (!info) return;
  check(info.l >= 0 && info.t >= 0 && info.r <= info.vw + 0.5 && info.b <= info.vh + 0.5, `${tag}: painel dentro da tela (${Math.round(info.l)},${Math.round(info.t)}–${Math.round(info.r)},${Math.round(info.b)} em ${info.vw}×${info.vh})`);
  check(info.fonts.length > 0 && info.fonts.every(f => f >= 16), tag + ': campos com fonte ≥ 16px (' + info.fonts.join(',') + ')');
  check(info.tappable, tag + ': todos os ' + info.n + ' campos são tocáveis (nada por cima)');
  return info;
}

/* =====================================================================
 * MODO SIMULADO
 * ===================================================================== */
async function mocked(browser) {
  const M = makeMock();
  console.log('Servidor simulado — iPhone 13 deitado');
  const p = await newPhone(browser, 'iPhone 13 landscape', 'i13', M);
  await p.goto(URL);
  await waitScene(p, 'login');
  check(true, 'sem sessão: abre direto na tela de login');
  await until(() => p.evaluate(() => HB.engine.scene.conn === 'ok'), 4000);
  check(await p.evaluate(() => HB.engine.scene.conn === 'ok'), 'tela de login testa o servidor (online)');
  await sleep(300);
  await shot(p, 'm01-login-i13');
  await checkFormLayout(p, 'login i13');
  check(await p.evaluate(() => { const u = document.querySelector('input[name=username]'), pw = document.querySelector('input[name=password]'); return u.autocomplete === 'username' && pw.autocomplete === 'current-password' && u.getAttribute('autocapitalize') === 'none'; }), 'autocomplete/autocapitalize corretos no login');
  // não dá para chegar ao mapa sem conta
  await p.evaluate(() => HB.engine.go('title'));
  await sleep(700);
  check(await scene(p) === 'login', 'título sem conta volta para o login');

  /* ---- criar conta ---- */
  await tapEl(p, '.hb-tab:nth-child(2)');
  await p.waitForSelector('input[name=confirm-password]');
  await checkFormLayout(p, 'cadastro i13');
  check(await p.evaluate(() => document.querySelector('input[name=new-password]').autocomplete === 'new-password'), 'cadastro usa autocomplete=new-password');
  await sleep(250);
  await shot(p, 'm02-register-i13');
  await typeInto(p, 'input[name=username]', 'Ana Teste');
  check(await p.locator('input[name=username]').inputValue() === 'anateste', 'apelido vira minúsculo e sem espaços enquanto digita');
  await typeInto(p, 'input[name=username]', 'ana_teste');
  await typeInto(p, 'input[name=display]', 'Ana');
  await typeInto(p, 'input[name=new-password]', 'abc');
  await typeInto(p, 'input[name=confirm-password]', 'abc');
  await p.keyboard.press('Enter');
  await sleep(150);
  check(/6 caracteres/.test(await msgText(p)), 'senha curta: mensagem em pt-BR (' + await msgText(p) + ')');
  await typeInto(p, 'input[name=new-password]', 'segredo1');
  await typeInto(p, 'input[name=confirm-password]', 'segredo2');
  await p.keyboard.press('Enter');
  await sleep(150);
  check(/não conferem/.test(await msgText(p)), 'senhas diferentes: avisa');
  await tapEl(p, '.hb-av:nth-child(4)');
  M.players['ana_teste'] = undefined; delete M.players['ana_teste'];
  M.players['tomado'] = { id: 'x', username: 'tomado', pass: 'zzzzzz', displayName: 'T', avatar: 0, progress: {}, updatedAt: new Date().toISOString() };
  await typeInto(p, 'input[name=username]', 'tomado');
  await typeInto(p, 'input[name=confirm-password]', 'segredo1');
  await p.keyboard.press('Enter');
  await until(async () => /em uso/.test(await msgText(p)), 3000);
  check(/em uso/.test(await msgText(p)), 'apelido já usado: avisa (' + await msgText(p) + ')');
  delete M.players['tomado'];
  // estado de espera: botão desativado
  M.slow = 900;
  await typeInto(p, 'input[name=username]', 'ana_teste');
  await typeInto(p, 'input[name=new-password]', 'segredo1');
  await typeInto(p, 'input[name=confirm-password]', 'segredo1');
  await p.keyboard.press('Enter');
  await sleep(250);
  check(await p.evaluate(() => document.querySelector('#hb-form button[type=submit]').disabled && !!document.querySelector('#hb-form .hb-spin')), 'enviando: botões desativados e girando');
  await shot(p, 'm03-register-busy');
  M.slow = 0;
  await waitScene(p, 'title');
  check(await p.evaluate(() => !document.getElementById('hb-form')), 'formulário removido ao sair da cena');
  let cs = await cloudState(p);
  check(cs.player && cs.player.username === 'ana_teste' && cs.player.displayName === 'Ana' && cs.player.avatar === 3, 'conta criada (apelido, nome e avatar)');
  await sleep(800);
  await shot(p, 'm04-title-logged');

  /* ---- vencer uma fase → envio automático ---- */
  const saves0 = M.count('hb_save_progress');
  await p.evaluate(() => {
    HB.debug.startLevel('1-1', ['milho'], { seed: 1, autoCollect: true });
    for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) HB.debug.place('milho', r, c, true);
  });
  const res = await p.evaluate(() => HB.debug.runToEnd(900));
  await p.evaluate(() => HB.debug.collectReward());
  check(res.result === 'won', 'fase 1-1 vencida pelos ganchos de depuração');
  await until(() => M.players.ana_teste.progress.completed && M.players.ana_teste.progress.completed['1-1'], 5000);
  check(M.players.ana_teste.progress.completed && M.players.ana_teste.progress.completed['1-1'] >= 1, 'progresso subiu sozinho depois de vencer (debounce ~1,5 s)');
  check(M.players.ana_teste.avatar === 3, 'envio automático não troca o avatar ');
  check(M.count('hb_save_progress') - saves0 <= 2, 'envios agrupados pelo debounce (' + (M.count('hb_save_progress') - saves0) + ')');
  await until(() => p.evaluate(() => HB.cloud.status === 'ok'), 3000);
  check(await p.evaluate(() => HB.cloud.status === 'ok'), 'status volta a "sincronizado"');

  /* ---- offline → pendente → reenvio ---- */
  M.offline = true;
  await p.evaluate(() => HB.save.completeLevel('1-2', 3));
  await until(() => p.evaluate(() => HB.cloud.status === 'offline'), 13000);
  check(await p.evaluate(() => HB.cloud.status === 'offline' && HB.cloud.isDirty()), 'sem rede: status offline e mudança guardada');
  check(await p.evaluate(() => JSON.parse(localStorage.getItem('hortabrava.p.ana_teste')).progress.completed['1-2'] === 3), 'cache local da conta tem a fase nova');
  await p.evaluate(() => HB.engine.go('title'));
  await waitScene(p, 'title'); await sleep(400);
  await shot(p, 'm05-title-offline');
  M.offline = false;
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(() => M.players.ana_teste.progress.completed['1-2'] === 3, 6000);
  check(M.players.ana_teste.progress.completed['1-2'] === 3, 'conexão voltou: pendência enviada');
  check(await until(() => p.evaluate(() => HB.cloud.status === 'ok'), 3000), 'status "sincronizado" de novo');

  /* ---- editar perfil ---- */
  await tapButton(p, /^chip$/);
  await waitScene(p, 'account');
  await sleep(300);
  await shot(p, 'm06-account');
  await tapButton(p, /Editar perfil/);
  await p.waitForSelector('#hb-form input[name=display]');
  await checkFormLayout(p, 'editar perfil');
  await typeInto(p, 'input[name=display]', 'Ana Brava');
  await tapEl(p, '.hb-av:nth-child(6)');
  await shot(p, 'm07-edit-profile');
  await tapEl(p, '#hb-form button[type=submit]');
  await until(() => M.players.ana_teste.displayName === 'Ana Brava', 4000);
  check(M.players.ana_teste.displayName === 'Ana Brava' && M.players.ana_teste.avatar === 5, 'perfil atualizado no servidor (nome e avatar)');
  check(await p.evaluate(() => !document.getElementById('hb-form') && HB.cloud.player.displayName === 'Ana Brava'), 'diálogo fecha e o jogo mostra o nome novo');

  /* ---- sair ---- */
  await tapButton(p, /Sair da conta/);
  await shot(p, 'm08-logout-confirm');
  await tapButton(p, /modal:Sair/);
  await waitScene(p, 'login');
  cs = await cloudState(p);
  check(!cs.player && Object.keys(cs.completed).length === 0, 'sair: progresso em memória volta ao padrão');
  check(await p.evaluate(() => !localStorage.getItem('hortabrava.session')), 'sair: sessão apagada do aparelho');
  check(M.count('hb_logout') === 1, 'sair: token revogado no servidor');
  check(await p.locator('input[name=username]').inputValue() === 'ana_teste', 'login lembra o último apelido');

  /* ---- senha errada ---- */
  await typeInto(p, 'input[name=password]', 'errada');
  await p.keyboard.press('Enter');
  await until(async () => /incorretos/.test(await msgText(p)), 3000);
  check(/incorretos/.test(await msgText(p)), 'senha errada: "Apelido ou senha incorretos."');
  await shot(p, 'm09-login-wrong');

  /* ---- segunda conta no mesmo aparelho ---- */
  await tapEl(p, '.hb-tab:nth-child(2)');
  await typeInto(p, 'input[name=username]', 'bruno');
  await typeInto(p, 'input[name=new-password]', 'senhab1');
  await typeInto(p, 'input[name=confirm-password]', 'senhab1');
  await p.keyboard.press('Enter');
  await waitScene(p, 'title');
  cs = await cloudState(p);
  check(cs.player.username === 'bruno' && Object.keys(cs.completed).length === 0 && cs.plants.length === 1, 'segunda conta começa do zero (não herda a da Ana)');
  await p.evaluate(() => { HB.save.completeLevel('1-1', 1); HB.save.setSurvivalBest(2); });
  await until(() => M.players.bruno.progress.completed && M.players.bruno.progress.completed['1-1'] === 1, 5000);
  check(M.players.bruno.progress.completed['1-1'] === 1 && !M.players.ana_teste.progress.completed['9-9'], 'progresso do Bruno vai para a conta dele');
  await p.evaluate(() => HB.cloud.logout());
  await p.evaluate(() => HB.engine.go('login'));
  await waitScene(p, 'login');

  /* ---- mescla: outro aparelho jogou + cache local com mais ---- */
  const ana = M.players.ana_teste;
  ana.progress = JSON.parse(JSON.stringify(ana.progress));
  ana.progress.completed['1-3'] = 2; ana.progress.completed['1-1'] = 1; ana.progress.survivalBest = 7;
  ana.progress.unlockedPlants = (ana.progress.unlockedPlants || ['milho']).concat(['pinha']);
  ana.updatedAt = new Date(Date.now() - 3600e3).toISOString();
  await p.evaluate(() => {   // jogou offline neste aparelho e não chegou a enviar
    const k = 'hortabrava.p.ana_teste', c = JSON.parse(localStorage.getItem(k));
    c.progress.completed['1-4'] = 1; c.progress.completed['1-1'] = 3; c.dirty = true; c.t = Date.now();
    localStorage.setItem(k, JSON.stringify(c));
  });
  await typeInto(p, 'input[name=username]', 'ana_teste');
  await typeInto(p, 'input[name=password]', 'segredo1');
  await tapEl(p, '#hb-form button[type=submit]');
  await waitScene(p, 'title');
  cs = await cloudState(p);
  const c = cs.completed;
  check(c['1-1'] === 3 && c['1-2'] === 3 && c['1-3'] === 2 && c['1-4'] === 1, 'mescla: maior número de estrelas por fase (' + JSON.stringify(c) + ')');
  check(cs.plants.includes('pinha') && cs.plants.includes('orvalheira'), 'mescla: união das plantas ganhas');
  check(await p.evaluate(() => HB.save.progress().survivalBest === 7), 'mescla: maior recorde de sobrevivência');
  await until(() => ana.progress.completed['1-4'] === 1, 4000);
  check(ana.progress.completed['1-4'] === 1 && ana.progress.completed['1-1'] === 3 && ana.progress.survivalBest === 7, 'mescla reenviada ao servidor (local tinha mais)');
  check(Object.keys(M.players.bruno.progress.completed).length === 1, 'contas não se misturam no servidor');

  /* ---- boot com sessão / offline / sessão expirada ---- */
  M.slow = 700;
  await p.reload();
  await waitScene(p, 'boot', 4000);
  await sleep(250);
  await shot(p, 'm10-boot-connecting');
  M.slow = 0;
  await waitScene(p, 'title');
  check((await cloudState(p)).player.username === 'ana_teste', 'boot com sessão: "Conectando…" e depois título logado');
  M.offline = true;
  await p.reload();
  await waitScene(p, 'title', 15000);
  cs = await cloudState(p);
  check(cs.status === 'offline' && cs.completed['1-4'] === 1, 'boot sem rede com cache: joga offline com o progresso da conta');
  await p.evaluate(() => HB.save.completeLevel('1-5', 2));
  M.offline = false;
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(() => ana.progress.completed['1-5'] === 2, 6000);
  check(ana.progress.completed['1-5'] === 2, 'voltou a rede: mescla e envia o que foi jogado offline');
  for (const t in M.sessions) if (M.sessions[t] === 'ana_teste') delete M.sessions[t];
  await p.reload();
  await waitScene(p, 'login');
  check(/expirou/.test(await msgText(p)), 'sessão revogada: volta ao login com aviso');
  await typeInto(p, 'input[name=password]', 'segredo1');
  await p.keyboard.press('Enter');
  await waitScene(p, 'title');
  check((await cloudState(p)).completed['1-5'] === 2, 'login de novo recupera tudo');

  /* ---- sessão expira no meio do jogo ---- */
  for (const t in M.sessions) if (M.sessions[t] === 'ana_teste') delete M.sessions[t];
  await p.evaluate(() => HB.save.completeLevel('1-6', 1));
  await waitScene(p, 'login', 8000);
  check(true, 'sessão expirada durante o jogo: título manda para o login');
  await typeInto(p, 'input[name=password]', 'segredo1');
  await p.keyboard.press('Enter');
  await waitScene(p, 'title');
  await until(() => ana.progress.completed['1-6'] === 1, 4000);
  check(ana.progress.completed['1-6'] === 1, 'depois do novo login a mudança pendente sobe');

  /* ---- ranking ---- */
  for (let i = 0; i < 14; i++) M.players['amigo' + i] = { id: 'a' + i, username: 'amigo' + i, pass: 'x', displayName: 'Amigo ' + i, avatar: i, progress: { completed: Object.fromEntries(Array.from({ length: i }, (_, k) => ['1-' + (k + 1), (k % 3) + 1])), survivalBest: i * 2 }, updatedAt: new Date().toISOString() };
  await tapButton(p, /Ranking/);
  await waitScene(p, 'ranking');
  await until(() => p.evaluate(() => HB.engine.scene.state === 'ok'), 4000);
  const rk = await p.evaluate(() => ({ n: HB.engine.scene.rows.length, me: HB.engine.scene.myIndex(), first: HB.engine.scene.rows[0] }));
  check(rk.n === 16 && rk.me >= 0, `ranking renderiza ${rk.n} jogadores e destaca o atual (posição ${rk.me + 1})`);
  await sleep(300);
  await shot(p, 'm11-ranking');
  // rolar com o dedo
  const a1 = await L(p, 640, 600), a2 = await L(p, 640, 250);
  const cdp = await p._ctx.newCDPSession(p);
  const swipe = async (from, to) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
    for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x, y: from.y + (to.y - from.y) * i / 8 }] }); await sleep(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await swipe(a1, a2);
  await sleep(500);
  check(await p.evaluate(() => HB.engine.scene.scroll > 50), 'ranking rola com o dedo');
  await p.evaluate(() => { HB.engine.scene.scroll = 0; });
  const lb0 = M.count('hb_leaderboard');
  await swipe(await L(p, 640, 220), await L(p, 640, 520));
  await sleep(300);
  check(M.count('hb_leaderboard') > lb0, 'puxar para baixo atualiza o ranking');
  M.offline = true;
  await tapButton(p, /Atualizar/);
  await until(() => p.evaluate(() => HB.engine.scene.state === 'error'), 12000);
  check(await p.evaluate(() => HB.engine.scene.state === 'error' && /conexão/.test(HB.engine.scene.err)), 'ranking sem rede: mostra erro');
  M.offline = false;
  await tapButton(p, /^back$/);
  await waitScene(p, 'title');

  /* ---- excluir conta ---- */
  await tapButton(p, /Opções/);
  await waitScene(p, 'settings');
  await sleep(250);
  await shot(p, 'm12-settings-cloud');
  await tapButton(p, /Minha conta/);
  await waitScene(p, 'account');
  await tapButton(p, /Excluir conta/);
  await sleep(300);
  await shot(p, 'm13-delete-confirm');
  await tapButton(p, /modal:Continuar/);
  await p.waitForSelector('#hb-form input[name=password]');
  await checkFormLayout(p, 'excluir conta');
  await typeInto(p, '#hb-form input[name=password]', 'nao-e-essa');
  await p.keyboard.press('Enter');
  await until(async () => /incorreta/.test(await msgText(p)), 3000);
  check(/incorreta/.test(await msgText(p)) && !!M.players.ana_teste, 'excluir com senha errada: recusa');
  await shot(p, 'm14-delete-password');
  await typeInto(p, '#hb-form input[name=password]', 'segredo1');
  await p.keyboard.press('Enter');
  await waitScene(p, 'login');
  check(!M.players.ana_teste && await p.evaluate(() => !localStorage.getItem('hortabrava.p.ana_teste') && !localStorage.getItem('hortabrava.session')), 'conta excluída no servidor e cache local apagado');
  check(!!M.players.bruno && await p.evaluate(() => !!localStorage.getItem('hortabrava.p.bruno')), 'outra conta do aparelho continua intacta');
  await shot(p, 'm15-after-delete');
  await p._ctx.close();

  /* ---- servidor inacessível (ex.: iframe com CSP) ---- */
  console.log('Servidor inacessível');
  const q = await newPhone(browser, 'iPhone 13 landscape', 'down', null);
  let block = true;
  await q._ctx.route('**/rest/v1/rpc/*', route => block ? route.abort('blockedbyclient') : route.fulfill({ status: 200, headers: Object.assign({ 'content-type': 'application/json' }, cors()), body: '[]' }));
  await q.goto(URL);
  await waitScene(q, 'login');
  await until(async () => /conexão/.test(await msgText(q)), 12000);
  check(/Sem conexão com o servidor/.test(await msgText(q)), 'servidor bloqueado: "Sem conexão com o servidor"');
  check(await q.evaluate(() => !document.querySelector('#hb-form .hb-btn.small').hidden), 'botão "Tentar de novo" aparece');
  await sleep(200);
  await shot(q, 'm16-unreachable');
  block = false;
  await tapEl(q, '#hb-form .hb-btn.small');
  await until(async () => !(await msgText(q)), 5000);
  check(!(await msgText(q)) && await q.evaluate(() => HB.engine.scene.conn === 'ok'), '"Tentar de novo" reconecta e limpa o erro');
  // fetch inexistente/lançando não derruba o jogo
  await q.evaluate(() => { window.fetch = () => { throw new Error('CSP'); }; });
  await typeInto(q, 'input[name=username]', 'qualquer');
  await typeInto(q, 'input[name=password]', 'qualquer');
  await q.keyboard.press('Enter');
  await until(async () => /conexão/.test(await msgText(q)), 3000);
  check(/conexão/.test(await msgText(q)), 'fetch que lança (CSP): erro de conexão, sem travar');
  await q._ctx.close();

  /* ---- iPhone SE deitado + teclado aberto ---- */
  console.log('iPhone SE deitado');
  const M2 = makeMock();
  const s = await newPhone(browser, 'iPhone SE landscape', 'se', M2);
  await s.goto(URL);
  await waitScene(s, 'login');
  await sleep(400);
  await shot(s, 'm17-login-se');
  await checkFormLayout(s, 'login SE');
  await tapEl(s, '.hb-tab:nth-child(2)');
  await sleep(300);
  await shot(s, 'm18-register-se');
  const reg = await checkFormLayout(s, 'cadastro SE');
  // teclado aberto: a área visível encolhe (Android redimensiona a janela)
  await tapEl(s, 'input[name=confirm-password]');
  await s.setViewportSize({ width: 568, height: 170 });
  await sleep(700);
  const kb = await s.evaluate(() => {
    const i = document.activeElement, r = i.getBoundingClientRect(), pr = document.querySelector('#hb-form .hb-panel').getBoundingClientRect();
    return { name: i.name, top: r.top, bottom: r.bottom, vh: window.innerHeight, ptop: pr.top, pbottom: pr.bottom };
  });
  check(kb.name === 'confirm-password' && kb.top >= 0 && kb.bottom <= kb.vh + 0.5, `teclado aberto: campo focado continua visível (${Math.round(kb.top)}–${Math.round(kb.bottom)} de ${kb.vh})`);
  check(kb.ptop >= 0 && kb.pbottom <= kb.vh + 0.5, 'teclado aberto: painel cabe na área visível (rola por dentro)');
  await shot(s, 'm19-register-se-keyboard');
  await s.setViewportSize({ width: 568, height: 320 });
  await sleep(300);
  await typeInto(s, 'input[name=username]', 'zeca');
  await typeInto(s, 'input[name=new-password]', 'zeca123');
  await typeInto(s, 'input[name=confirm-password]', 'zeca123');
  await tapEl(s, '#hb-form button[type=submit]');
  await waitScene(s, 'title');
  await sleep(600);
  await shot(s, 'm20-title-se');
  check((await cloudState(s)).player.username === 'zeca', 'cadastro pelo toque no iPhone SE');
  await s._ctx.close();

  /* ---- computador (mouse) ---- */
  console.log('Computador 1280×720');
  const dctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await attachMock(dctx, makeMock());
  const d = await dctx.newPage();
  d.on('pageerror', e => errors.push('[desk] pageerror: ' + e.message));
  await d.goto(URL);
  await waitScene(d, 'login');
  await sleep(400);
  await shot(d, 'm21-login-desktop');
  await checkFormLayout(d, 'login computador');
  await d.click('.hb-tab:nth-child(2)');
  await d.fill('input[name=username]', 'mesa');
  await d.fill('input[name=new-password]', 'mesa123');
  await d.fill('input[name=confirm-password]', 'mesa123');
  await sleep(200);
  await shot(d, 'm22-register-desktop');
  await d.press('input[name=confirm-password]', 'Enter');
  await waitScene(d, 'title');
  check(true, 'cadastro com mouse/teclado no computador');
  await dctx.close();

  // migração: progresso de antes das contas vai para a primeira conta do aparelho
  const M3 = makeMock();
  const g = await newPhone(browser, 'iPhone 13 landscape', 'legacy', M3);
  await g._ctx.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('hortabrava.v1', JSON.stringify({ v: 1, progress: { completed: { '1-1': 2, '1-2': 1 }, unlockedPlants: ['milho', 'orvalheira'], seenZombies: {}, survivalBest: 0 }, settings: { sfx: false, music: true, volume: 0.5 } })); } });
  await g.goto(URL);
  await waitScene(g, 'login');
  check(await g.evaluate(() => HB.save.settings().sfx === false && HB.save.settings().volume === 0.5), 'configurações antigas do aparelho continuam valendo');
  await tapEl(g, '.hb-tab:nth-child(2)');
  await typeInto(g, 'input[name=username]', 'veterano');
  await typeInto(g, 'input[name=new-password]', 'vet1234');
  await typeInto(g, 'input[name=confirm-password]', 'vet1234');
  await g.keyboard.press('Enter');
  await waitScene(g, 'title');
  await until(() => M3.players.veterano && M3.players.veterano.progress.completed, 4000);
  check(M3.players.veterano.progress.completed && M3.players.veterano.progress.completed['1-1'] === 2, 'progresso antigo do aparelho migra para a primeira conta criada');
  check(await g.evaluate(() => !JSON.parse(localStorage.getItem('hortabrava.v1')).progress), 'progresso antigo sai da chave do aparelho depois de migrar');
  await g._ctx.close();
}

/* =====================================================================
 * MODO REAL (--live)
 * ===================================================================== */
function curlRpc(fn, body) {
  const out = execFileSync('curl', ['-s', '-m', '20', '-X', 'POST', BASE + '/rest/v1/rpc/' + fn, '-H', 'apikey: ' + APIKEY, '-H', 'Authorization: Bearer ' + APIKEY,
    '-H', 'Content-Type: application/json', '--data-binary', JSON.stringify(body)], { encoding: 'utf8' });
  try { return JSON.parse(out); } catch (e) { return out; }
}
async function live(browser) {
  const user = 'qa_' + Math.random().toString(36).slice(2, 10);
  const pass = 'qa-' + Math.random().toString(36).slice(2, 12);
  console.log('Servidor real — usuário de teste ' + user);
  let created = false;
  const p = await newPhone(browser, 'iPhone 13 landscape', 'live', null);
  try {
    await p.goto(URL);
    await waitScene(p, 'login');
    await until(() => p.evaluate(() => HB.engine.scene.conn !== 'checking'), 12000);
    check(await p.evaluate(() => HB.engine.scene.conn === 'ok'), 'servidor real responde');
    await tapEl(p, '.hb-tab:nth-child(2)');
    await typeInto(p, 'input[name=username]', user);
    await typeInto(p, 'input[name=display]', 'QA Robô');
    await typeInto(p, 'input[name=new-password]', pass);
    await typeInto(p, 'input[name=confirm-password]', pass);
    await tapEl(p, '.hb-av:nth-child(7)');
    await tapEl(p, '#hb-form button[type=submit]');
    created = true;
    await waitScene(p, 'title', 15000);
    check((await cloudState(p)).player.username === user, 'cadastro real pelo formulário');
    await sleep(500);
    await shot(p, 'l01-title');
    await p.evaluate(() => { HB.save.completeLevel('1-1', 3); HB.save.completeLevel('1-2', 2); HB.save.unlockPlant('orvalheira'); HB.save.setSurvivalBest(4); });
    await until(() => p.evaluate(() => HB.cloud.status === 'ok' && !HB.cloud.isDirty()), 12000);
    check(await p.evaluate(() => HB.cloud.status === 'ok' && HB.cloud.player.stars === 5 && HB.cloud.player.levelsDone === 2 && HB.cloud.player.survivalBest === 4), 'progresso sincronizado (servidor conta 5★, 2 fases, recorde 4)');
    const lb = await p.evaluate(() => HB.cloud.leaderboard(100));
    const me = lb.find(r => r.username === user);
    check(!!me && me.stars === 5 && me.displayName === 'QA Robô' && me.avatar === 6, 'aparece no ranking real com estrelas, nome e avatar (' + JSON.stringify(me || lb.slice(0, 3)) + ')');
    await tapButton(p, /Ranking/);
    await waitScene(p, 'ranking');
    await until(() => p.evaluate(() => HB.engine.scene.state !== 'loading'), 12000);
    check(await p.evaluate(() => HB.engine.scene.state === 'ok' && (HB.engine.scene.myIndex() >= 0 || HB.engine.scene.meOutside())), 'cena do ranking carrega do servidor real');
    await sleep(300);
    await shot(p, 'l02-ranking');
    // sair e entrar de novo em outro "aparelho" (contexto limpo)
    await p.evaluate(() => HB.cloud.logout());
    const p2 = await newPhone(browser, 'iPhone SE landscape', 'live2', null);
    await p2.goto(URL);
    await waitScene(p2, 'login');
    await typeInto(p2, 'input[name=username]', user.toUpperCase());
    await typeInto(p2, 'input[name=password]', pass + 'x');
    await p2.keyboard.press('Enter');
    await until(async () => /incorretos/.test(await msgText(p2)), 12000);
    check(/incorretos/.test(await msgText(p2)), 'senha errada no servidor real: recusada');
    await typeInto(p2, 'input[name=password]', pass);
    await p2.keyboard.press('Enter');
    await waitScene(p2, 'title', 15000);
    const cs = await cloudState(p2);
    check(cs.completed['1-1'] === 3 && cs.completed['1-2'] === 2 && cs.plants.includes('orvalheira'), 'outro aparelho recupera o progresso (apelido sem diferenciar maiúsculas)');
    await shot(p2, 'l03-title-se');
    // excluir pela interface
    await tapButton(p2, /^chip$/);
    await waitScene(p2, 'account');
    await tapButton(p2, /Excluir conta/);
    await tapButton(p2, /modal:Continuar/);
    await typeInto(p2, '#hb-form input[name=password]', pass);
    await p2.keyboard.press('Enter');
    await waitScene(p2, 'login', 15000);
    const after = curlRpc('hb_login', { p_username: user, p_password: pass });
    check(after && after.message === 'hb:login_invalido', 'conta excluída de verdade no servidor');
    if (after && after.message === 'hb:login_invalido') created = false;
    await p2._ctx.close();
  } finally {
    if (created) {   // limpeza garantida
      try {
        const r = curlRpc('hb_login', { p_username: user, p_password: pass });
        if (r && r.token) { curlRpc('hb_delete_account', { p_token: r.token, p_password: pass }); console.log('  (limpeza: conta de teste excluída)'); }
      } catch (e) { console.log('  AVISO: não consegui excluir ' + user + ': ' + e.message); }
    }
    await p._ctx.close().catch(() => { });
  }
}

(async () => {
  const opts = {};
  if (LIVE && process.env.HTTPS_PROXY) opts.proxy = { server: process.env.HTTPS_PROXY };
  const browser = await chromium.launch(opts);
  try {
    if (LIVE) await live(browser); else await mocked(browser);
  } catch (e) {
    failures++; console.log('  FALHOU (exceção): ' + (e && e.stack || e));
  } finally {
    await browser.close();
  }
  const errs = errors.filter(e => !/net::ERR_|Failed to load resource/.test(e));
  console.log('\nErros de console: ' + errs.length);
  errs.slice(0, 20).forEach(e => console.log('  ' + e));
  if (errs.length) failures++;
  console.log(`\n${passes} ok, ${failures} falha(s). Screenshots em ${OUT}`);
  process.exit(failures ? 1 : 0);
})();
