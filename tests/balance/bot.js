/* Horta Brava — bot de balanceamento (Playwright + Chromium, headless).
 *
 * Uso:
 *   node tests/balance/bot.js [--levels all|1-1,2-3,...] [--seeds 1,2,3] [--profiles strong,weak]
 *                             [--survival] [--json saida.json] [--verbose] [--jobs 4] [--trace 30]
 *                             [--exp overrides.js] [--override '{...}'] [--zover '{"reimomo":{"hp":9000}}'] [--pover '{...}']
 *
 * Simula a fase com g.simStep (passo fixo, sem renderizar) e um jogador heurístico com "handicap humano":
 *   - uma única "mão": coletar uma gota ocupa ~0,3 s; plantar (cartão + tile) ocupa ~0,6–1,2 s de reação;
 *   - gotas são percebidas com atraso (0,8–2 s no forte; 1,2–3,5 s no fraco, que esquece ~5% delas);
 *   - respeita custo, recarga dos cartões, vagas de semente e lápides; usa HB.game.tryPlaceSelected
 *     (o mesmo caminho do toque real), nada de plantio grátis nem orvalho extra.
 * Estratégia (forte): 5–10 Orvalheiras no fundo, atiradores nas linhas mais ameaçadas, Hortelã por linha,
 * Coco na frente das linhas atacadas, Romã/Pimenta em aglomerados grandes ou emergências, Pinha em
 * zumbis longe, Dioneia contra Panela, Bambu/Abacaxi contra escudos, Caju contra grupos.
 * Perfil fraco: menos Orvalheiras, reação lenta, instantâneas só em emergência, sem Hortelã/Coco
 * preventivos, escolha de linha às vezes errada, sementes na ordem em que foram ganhas.
 */
'use strict';
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const URL = 'file://' + path.resolve(__dirname, '..', '..', 'index.html');
const args = process.argv.slice(2);
function opt(name, def) { const i = args.indexOf('--' + name); if (i < 0) return def; const v = args[i + 1]; return v && !v.startsWith('--') ? v : true; }

/* ===================================================================
 * O bot (executa DENTRO da página; precisa ser autocontido)
 * =================================================================== */
function runBot(o) {
  const HB = window.HB, CFG = HB.CFG, grid = HB.grid;
  const id = o.id, lv = HB.LEVELS[id];
  // rng próprio do bot (reação humana), separado do rng do jogo
  let s = (o.seed * 2654435761 + (o.profile === 'weak' ? 99 : 7)) >>> 0;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const rr = (a, b) => a + (b - a) * rnd();

  const PROF = {
    strong: { dew: [0.8, 2.0], miss: 0, tap: 0.3, react: [0.6, 1.2], think: 0.25, sunDay: 8, sunNight: 10, sunRain: 9, sun3: 5,
      urgent: 0.9, baseMax: 5, baseEvery: 3, valueInstants: true, hortela: true, walls: true, smartRow: 1, smartSpend: true, reserve: true, dioneia: true, pinha: true },
    weak: { dew: [1.2, 3.5], miss: 0.05, tap: 0.45, react: [1.0, 2.0], think: 0.8, sunDay: 6, sunNight: 7, sunRain: 7, sun3: 4,
      urgent: 0.6, baseMax: 3, baseEvery: 4, valueInstants: false, hortela: false, walls: false, smartRow: 0.6, reserve: false, dioneia: false, pinha: false }
  };
  const P = PROF[o.profile] || PROF.strong;

  /* ---------- sementes ---------- */
  const order = HB.LEVEL_ORDER, idx = order.indexOf(id);
  const owned = ['milho'];
  (idx < 0 ? order : order.slice(0, idx)).forEach(k => { const r = HB.LEVELS[k].reward; if (r && owned.indexOf(r) < 0) owned.push(r); });
  if (idx < 0) Object.keys(HB.PLANTS).forEach(k => { if (owned.indexOf(k) < 0) owned.push(k); });
  const zset = {}; (HB.levelZombies(lv) || []).forEach(z => zset[z] = 1);
  const slots = lv.seedSlots || 6;
  let seeds;
  if (lv.plants && !lv.choosePlants) seeds = lv.plants.slice();
  else if (o.profile === 'weak') {
    // jogador casual: Orvalheira, Milho, depois o que ganhou por último (o mais "novo") e o resto na ordem de ganho
    const base = ['orvalheira', 'milho'];
    const rest = owned.filter(k => base.indexOf(k) < 0 && k !== 'cebola' && k !== 'babosa');
    seeds = base.concat(rest.reverse()).filter(k => owned.indexOf(k) >= 0).slice(0, slots);
  } else {
    const pr = { orvalheira: 100, milho: 78, coco: 80, roma: 75, pimenta: 74, jabuticaba: 72, milhoduplo: 70, hortela: 55,
      bambu: 40, caju: 35, abacaxi: 30, dioneia: 30, pinha: 25, cardo: 10, babosa: 5, cebola: 1 };
    if (zset.escudo) { pr.bambu += 30; pr.abacaxi += 10; }
    if (zset.guardachuva) pr.abacaxi -= 25;
    if (zset.panela) { pr.dioneia += 20; pr.pinha += 10; }
    if (zset.curandeiro) pr.caju += 15;
    if (zset.brutamontes) { pr.hortela += 15; pr.dioneia -= 10; }
    if (zset.corredor || zset.parkour) pr.hortela += 10;
    if (zset.reimomo) { pr.coco += 10; pr.dioneia -= 30; pr.pinha -= 20; }
    if (owned.indexOf('jabuticaba') >= 0) pr.milho -= 2;            // Milho barato continua útil para abrir a defesa
    if (owned.indexOf('milhoduplo') >= 0 && slots <= 6) pr.milho -= 5;
    seeds = owned.slice().sort((a, b) => (pr[b] || 0) - (pr[a] || 0)).slice(0, slots);
  }

  const saved = {};
  if (o.override) for (const k in o.override) { saved[k] = lv[k]; lv[k] = o.override[k]; }
  // --zover / --pover: sobrepõe números de zumbis/plantas só nesta execução (experimentos)
  const undo = [];
  for (const [tbl, ov] of [[HB.ZOMBIES, o.zover], [HB.PLANTS, o.pover]]) if (ov) for (const k in ov) for (const f in ov[k]) { undo.push([tbl[k], f, tbl[k][f]]); tbl[k][f] = ov[k][f]; }
  HB.debug.startLevel(id, seeds, { seed: o.seed, autoCollect: false });
  for (const k in saved) lv[k] = saved[k];
  const g = HB.game;
  let dewMade = 0; { const orig = g.spawnDew; g.spawnDew = function (x, y, op) { dewMade += (op && op.value) || 25; return orig.call(this, x, y, op); }; }
  const has = k => g.cards.some(c => c.id === k);
  const card = k => g.cards.find(c => c.id === k);
  const ready = k => { const c = card(k); return !!c && c.cd <= 0 && g.dew >= c.def.cost; };
  const rows = g.rows.slice();
  const night = g.theme === 'night', rain = g.theme === 'rain';
  const boss = !!lv.boss;
  const maxCol = boss ? 6 : 8;
  const sunTarget = rows.length < 5 ? P.sun3 : night ? P.sunNight : rain ? P.sunRain : P.sunDay;

  const DPS = { milho: 14, milhoduplo: 28, hortela: 18, bambu: 17, abacaxi: 16, caju: 22, jabuticaba: 40, cardo: 8, dioneia: 15 };
  const ATT = ['jabuticaba', 'milhoduplo', 'caju', 'bambu', 'abacaxi', 'hortela', 'milho'];
  const ehp = z => Math.max(0, z.hp) + (z.armor || 0) + (z.shield || 0);
  const alive = () => g.zombies.filter(z => !z.dying && z.id !== 'momoparte');
  const lawnZ = () => alive().filter(z => z.x < grid.LAWN_RIGHT + 20);

  function rowPower(r) {
    let pw = 0;
    for (const p of g.plantsInRow(r, [])) if (DPS[p.id]) pw += DPS[p.id] * (p.stunT > 0 ? 0.3 : 1);
    return pw;
  }
  function rowInfo(r) {
    const zs = lawnZ().filter(z => z.row === r);
    let hp = 0, front = 9999, shield = false, umb = false, big = false, spd = 0;
    for (const z of zs) {
      hp += z.boss ? 2500 : ehp(z); front = Math.min(front, z.x);
      if (z.shield > 0) shield = true; if (z.def.umbrella) umb = true; if (z.id === 'brutamontes') big = true;
      spd = Math.max(spd, z.speed * (z.speedMul || 1));
    }
    return { zs, hp, front, shield, umb, big, spd: spd || 22, power: rowPower(r) };
  }
  const plantsOf = k => g.plants.filter(p => p.id === k && !p.dead);
  const maxAttCol = r => { let m = -1; for (const p of g.plantsInRow(r, [])) if (DPS[p.id] || p.id === 'orvalheira') m = Math.max(m, p.col); return m; };

  /* ---------- ações (com atraso de reação) ---------- */
  let handT = 0;                      // mão ocupada até
  let pending = null;                 // { t, fn }
  const seen = new Map();             // gota -> instante em que o jogador "nota"
  const stat = { maxZ: 0, actions: 0, instants: 0, firstMowerT: null, dewMissed: 0 };

  function plant(k, r, c) {
    const cd = card(k); if (!cd || cd.cd > 0 || g.dew < cd.def.cost || !g.canPlace(k, r, c)) return false;
    g.selected = { type: 'card', card: cd };
    const ok = g.tryPlaceSelected(r, c);
    g.selected = null;
    if (ok) { stat.actions++; if (cd.def.instant) stat.instants++; }
    return ok;
  }
  function schedule(k, r, c) {
    pending = { t: g.time + rr(P.react[0], P.react[1]), k, r, c };
    handT = pending.t + 0.15;
  }
  function freeCol(r, from, to, step) {
    for (let c = from; step > 0 ? c <= to : c >= to; c += step) if (g.canPlace('milho', r, c)) return c;
    return -1;
  }

  /* ---------- decisões ---------- */
  function decide() {
    const info = {}; rows.forEach(r => info[r] = rowInfo(r));
    const zs = lawnZ();
    const waveIdx = g.director.index;
    const late = waveIdx >= 2;

    // 1) emergência: zumbi perto da casa numa linha que não vai segurar
    for (const r of rows) {
      const I = info[r]; if (!I.zs.length) continue;
      const tta = Math.max(0.5, (I.front - 250) / I.spd);
      const ttk = I.hp / Math.max(1, I.power);
      const noMower = !g.mowers[r] || g.mowers[r].state !== 'idle';
      if (I.front < 560 && ttk > tta * 1.3 && (I.hp > 250 || (noMower && I.front < 420))) {
        if (I.hp >= 700 && ready('pimenta')) return ['pimenta', r, Math.max(0, Math.min(maxCol, grid.colAt(I.front)))];
        if (ready('roma')) { const c = Math.max(0, Math.min(8, grid.colAt(I.front + 30))); return ['roma', r, c]; }
        if (ready('pimenta')) return ['pimenta', r, Math.max(0, Math.min(maxCol, grid.colAt(I.front)))];
      }
    }
    // 2) uso "de valor" das instantâneas em aglomerados (e no Brutamontes: Pimenta + Romã somam 3600)
    if (P.valueInstants) {
      const brut = zs.filter(z => z.id === 'brutamontes' && z.x < 1000 && ehp(z) > info[z.row].power * 6).sort((a, b) => a.x - b.x)[0];
      if (brut) {
        if (ready('hortela') && !plantsOf('hortela').some(p => p.row === brut.row)) { const c = freeCol(brut.row, 0, Math.min(6, grid.colAt(brut.x) - 2), 1); if (c >= 0) return ['hortela', brut.row, c]; }
        if (ready('pimenta')) { const c = freeCol(brut.row, 6, 0, -1); if (c >= 0) return ['pimenta', brut.row, c]; }
        if (ready('roma') && (ehp(brut) <= 1900 || brut.x < 800)) return ['roma', brut.row, Math.max(0, Math.min(8, grid.colAt(brut.x - 10)))];
      }
      if (ready('roma')) {
        let best = null, bv = 0;
        for (const r of rows) for (let c = 1; c <= 8; c++) {
          const x0 = grid.tileLeft(c - 1) - 24, x1 = grid.tileLeft(c + 2) + 24;
          let v = 0, n = 0;
          for (const z of zs) if (Math.abs(z.row - r) <= 1 && z.x >= x0 && z.x <= x1 && z.x < 1160) { v += Math.min(1800, z.boss ? 1800 : ehp(z)); n++; }
          if (v > bv) { bv = v; best = [r, c]; }
        }
        if (best && (bv >= 1900 || (bv >= 1300 && waveIdx >= g.director.total - 1))) {
          // mira um pouco atrás do grupo (eles andam durante a reação)
          return ['roma', best[0], Math.max(0, best[1] - (bv > 0 ? 0 : 0))];
        }
      }
      if (ready('pimenta')) {
        let best = -1, bv = 0;
        for (const r of rows) {
          let v = 0; for (const z of info[r].zs) if (z.x < 1150) v += Math.min(1800, z.boss ? 1800 : ehp(z));
          if (info[r].big && info[r].front < 900) v += 1500;
          if (v > bv) { bv = v; best = r; }
        }
        if (best >= 0 && bv >= 2200) {
          const c = freeCol(best, 6, 0, -1); if (c >= 0) return ['pimenta', best, c];
        }
      }
    }
    // 3) Dioneia na frente da linha contra Panela/Escudo
    if (P.dioneia && ready('dioneia')) {
      for (const r of rows) {
        const tgt = info[r].zs.find(z => (z.armor > 500 || z.shield > 400) && z.x > 700 && z.x < 1150);
        if (tgt && !plantsOf('dioneia').some(p => p.row === r && p.data.state === 'idle')) {
          const c = Math.min(maxCol, Math.max(maxAttCol(r) + 1, 4));
          if (c <= maxCol && g.canPlace('dioneia', r, c)) return ['dioneia', r, c];
        }
      }
    }
    // 4) Pinha em zumbi forte ainda longe
    if (P.pinha && ready('pinha')) {
      for (const r of rows) {
        const tgt = info[r].zs.find(z => (ehp(z) >= 500 || info[r].power === 0) && z.x > 640 && !z.boss);
        if (tgt) {
          const c = grid.colAt(tgt.x - tgt.speed * (tgt.speedMul || 1) * 19);
          if (c >= 2 && c <= maxCol && g.canPlace('pinha', r, c)) return ['pinha', r, c];
        }
      }
    }
    // 4b) Parkour chegando numa linha sem muralha: Coco na frente (ele não salta o Coco)
    if (P.walls && ready('coco')) {
      for (const r of rows) {
        const pk = info[r].zs.find(z => z.id === 'parkour' && !z.data.jumped && z.x > 640);
        if (!pk) continue;
        const mc = maxAttCol(r);
        if (g.plantsInRow(r, []).some(p => p.id === 'coco' && p.col > mc)) continue;
        for (let cc = Math.min(maxCol, Math.max(mc + 1, 4)); cc <= Math.min(maxCol, 7); cc++)
          if (g.canPlace('coco', r, cc) && grid.colX(cc) < pk.x - 80) return ['coco', r, cc];
      }
    }
    // 5) linha urgente sem defesa suficiente -> atacante (o melhor que der)
    const urgentRows = rows.filter(r => {
      const I = info[r]; if (!I.zs.length) return false;
      const tta = Math.max(1, (I.front - 300) / I.spd);
      return I.hp / Math.max(1, I.power) > tta * P.urgent;
    }).sort((a, b) => {
      const sl = r => Math.max(1, (info[r].front - 300) / info[r].spd) - info[r].hp / Math.max(1, info[r].power);
      return sl(a) - sl(b);
    });
    const attFor = (r, budget) => {
      const I = info[r];
      let list = ATT.filter(has);
      if (I.shield || I.umb) list = list.slice().sort((a, b) => {
        const sc = k => (I.shield && (k === 'bambu' || k === 'abacaxi' || k === 'caju') ? 30 : 0) - (I.umb && k === 'abacaxi' ? 40 : 0) + DPS[k];
        return sc(b) - sc(a);
      });
      if (!P.hortela) list = list.filter(k => k !== 'hortela');
      else if (plantsOf('hortela').some(p => p.row === r)) list = list.filter(k => k !== 'hortela' || I.big);
      for (const k of list) { const c = card(k); if (c.cd <= 0 && c.def.cost <= budget) return k; }
      return null;
    };
    const attCol = r => {
      // atrás das Orvalheiras, de trás pra frente, deixando a coluna da muralha; nunca atrás... na frente de zumbi
      const lim = Math.min(maxCol - 1, 6), fx = info[r].front, gap = info[r].big ? 230 : 70;
      const ok = c => g.canPlace('milho', r, c) && grid.colX(c) < fx - gap;
      for (let c = Math.min(2, lim); c <= lim; c++) if (ok(c)) return c;
      for (let c = 0; c <= maxCol; c++) if (ok(c)) return c;
      return -1;
    };
    for (const r of urgentRows.slice(0, 2)) {
      const k = attFor(r, g.dew); if (!k) continue;
      const c = attCol(r); if (c >= 0) return [k, r, c];
    }
    // linha atacada sem nenhuma defesa: guarda orvalho para o atacante (não gasta em economia)
    if (urgentRows.some(r => info[r].power === 0 && info[r].front < 1250)) return null;
    // 6) economia (mínimo) -> defesa básica em toda linha -> economia (alvo)
    const nSun = plantsOf('orvalheira').length;
    const wantSun = waveIdx >= g.director.total - 2 ? Math.min(sunTarget, nSun) : sunTarget;
    const minSun = Math.min(wantSun, rows.length < 5 ? 2 : 3);
    const buySun = () => {
      if (!(has('orvalheira') && nSun < wantSun && ready('orvalheira'))) return null;
      for (const c of [0, 1, 2]) {
        const rs = rows.slice().sort((a, b) => plantsOf('orvalheira').filter(p => p.row === a).length - plantsOf('orvalheira').filter(p => p.row === b).length);
        for (const r of rs) if (g.canPlace('orvalheira', r, c) && info[r].front > grid.colX(c) + 260) return ['orvalheira', r, c];
      }
      return null;
    };
    if (nSun < minSun) { const a = buySun(); if (a) return a; }
    const baseNeed = waveIdx < 1 ? 0 : 14 * Math.min(P.baseMax, 1 + Math.floor(waveIdx / P.baseEvery));
    const weakRows = rows.filter(r => info[r].power < baseNeed).sort((a, b) => info[a].power - info[b].power);
    for (const r of weakRows) {
      const k = attFor(r, g.dew); if (!k) break;
      const c = attCol(r); if (c >= 0) return [k, r, c];
    }
    { const a = buySun(); if (a) return a; }
    // 7) muralhas
    if (P.walls && has('coco') && ready('coco')) {
      const cand = rows.filter(r => info[r].zs.length && info[r].power > 0 && info[r].front < 1180 && !info[r].big)
        .sort((a, b) => info[b].hp - info[a].hp);
      for (const r of cand) {
        const ps = g.plantsInRow(r, []);
        const front = ps.filter(p => p.id === 'coco');
        const mc = maxAttCol(r);
        if (front.some(p => p.col > mc && p.hp > p.maxHp * 0.35)) continue;
        const c = Math.min(maxCol, Math.max(mc + 1, 5));
        for (let cc = c; cc <= Math.min(maxCol, c + 2); cc++) if (g.canPlace('coco', r, cc) && !info[r].zs.some(z => z.x < grid.colX(cc) + 40)) return ['coco', r, cc];
      }
    } else if (!P.walls && has('coco') && ready('coco')) {
      // jogador fraco: só põe muralha quando um zumbi já está comendo a linha
      for (const r of rows) {
        const eating = info[r].zs.find(z => z.state === 'eat' && z.target && z.target.id !== 'coco');
        if (eating) { const c = grid.colAt(eating.x) - 1; if (c >= 0 && c <= maxCol && g.canPlace('coco', r, c)) return ['coco', r, c]; }
      }
    }
    // ainda montando a economia e nada ameaçando: guarda para a próxima Orvalheira
    if (nSun < wantSun && has('orvalheira') && !zs.some(z => z.x < 1000)) return null;
    // 8) gastar em atacantes na linha mais fraca (base proporcional ao andamento da fase)
    let reserve = 0;
    if (P.reserve && late) for (const k of ['pimenta', 'roma']) { const c = card(k); if (c && c.cd < 6) reserve = Math.max(reserve, c.def.cost); }
    const scoreRow = r => info[r].power - Math.min(60, info[r].hp / 25);
    let order2 = rows.slice().sort((a, b) => scoreRow(a) - scoreRow(b));
    if (rnd() > P.smartRow) order2 = rows.slice().sort(() => rnd() - 0.5);
    const best = ATT.filter(has).filter(k => P.hortela || k !== 'hortela');
    const topCost = best.length ? Math.max(...best.map(k => card(k).def.cost)) : 0;
    if (P.smartSpend) {
      const r = order2[0], I = info[r];
      const main = ['jabuticaba', 'milhoduplo', 'caju', 'bambu', 'abacaxi'].filter(has).sort((a, b) => {
        const sc = k => DPS[k] + (I.shield && (k === 'bambu' || k === 'abacaxi' || k === 'caju') ? 30 : 0) - (I.umb && k === 'abacaxi' ? 40 : 0);
        return sc(b) - sc(a);
      });
      const cands = [];
      if (has('hortela') && I.power >= 28 && !plantsOf('hortela').some(p => p.row === r)) cands.push('hortela');
      cands.push(...main);
      if (!main.length || I.power < 14) cands.push('milho');
      const budget = g.dew - reserve;
      const c = attCol(r);
      if (c >= 0) {
        for (const k of cands) { const cd = card(k); if (cd.cd <= 0 && cd.def.cost <= budget) return [k, r, c]; }
        return null;   // espera juntar para o atacante bom
      }
    }
    for (const r of order2) {
      // só investe no atacante caro quando dá; com orvalho sobrando compra o que estiver pronto
      const budget = g.dew - reserve;
      const k = attFor(r, budget);
      if (!k) continue;
      const cost = card(k).def.cost;
      if (cost < topCost && budget < topCost + 50 && !zs.length && g.time < 400) continue;
      const c = attCol(r); if (c < 0) continue;
      return [k, r, c];
    }
    // 9) sobrou orvalho, sem espaço: mais Orvalheiras até o limite do fraco +2
    return null;
  }

  /* ---------- loop ---------- */
  const STEP = CFG.STEP;
  let nextThink = 0, traceT = 0; const trace = [];
  const tMax = o.maxTime || 900;
  while (g.result === 'playing' && g.time < tMax) {
    g.simStep(STEP);
    if (g.phase !== 'play') continue;
    // percepção das gotas
    for (const d of g.dews) {
      if (d.state === 'rest' && !seen.has(d)) {
        if (rnd() < P.miss) { seen.set(d, Infinity); stat.dewMissed++; }
        else seen.set(d, g.time + rr(P.dew[0], P.dew[1]));
      }
    }
    if (seen.size > 200) for (const k of seen.keys()) if (g.dews.indexOf(k) < 0) seen.delete(k);
    const nz = lawnZ().length; if (nz > stat.maxZ) stat.maxZ = nz;
    if (stat.firstMowerT === null && g.stats.mowersUsed > 0) stat.firstMowerT = Math.round(g.time);
    if (o.trace && g.time >= traceT) {
      traceT += o.trace;
      trace.push(Math.round(g.time) + 's dew ' + Math.round(g.dew) + ' w' + g.director.index + ' mow' + g.stats.mowersUsed + ' | ' +
        rows.map(r => r + ':' + g.plantsInRow(r, []).map(p => p.col + p.id.slice(0, 3) + (p.hp < p.maxHp * 0.5 ? '!' : '')).join(',')).join(' ') + ' || ' +
        lawnZ().map(z => z.id.slice(0, 4) + z.row + '@' + Math.round(z.x) + ':' + Math.round(ehp(z))).join(' '));
    }
    if (pending && g.time >= pending.t) { const ok = plant(pending.k, pending.r, pending.c); if (o.trace) trace.push('  ' + Math.round(g.time) + ' ' + pending.k + ' ' + pending.r + ',' + pending.c + (ok ? '' : ' FAIL')); pending = null; }
    if (g.time < handT) continue;
    // coletar gota notada (a mão vai até ela)
    let tapD = null;
    for (const d of g.dews) if (d.state === 'rest' && seen.get(d) <= g.time) { tapD = d; break; }
    if (tapD) { g.collectDew(tapD); handT = g.time + P.tap; continue; }
    if (g.time < nextThink) continue;
    nextThink = g.time + P.think;
    if (g.conveyor) {
      // esteira: coloca o primeiro cartão disponível (atacante atrás, coco na frente, instantânea no grupo)
      const cv = g.conveyor.cards[0]; if (!cv) continue;
      const k = cv.id, def = HB.PLANTS[k];
      let tgt = null;
      if (def.instant) {
        let best = null, bv = 0;
        for (const r of rows) { const I = rowInfo(r); const v = I.zs.filter(z => z.x < 1150).reduce((a, z) => a + Math.min(1800, ehp(z)), 0); if (v > bv) { bv = v; best = [r, Math.max(0, Math.min(8, grid.colAt(I.front + 40)))]; } }
        if (best && (bv > 700 || g.conveyor.cards.length >= g.conveyor.max - 1)) tgt = best;
      } else {
        const sorted = rows.slice().sort((a, b) => { const A = rowInfo(a), Bq = rowInfo(b); return (A.power - A.hp / 30) - (Bq.power - Bq.hp / 30); });
        for (const r of sorted) {
          let c = -1;
          if (k === 'coco') { const mc = maxAttCol(r); for (let cc = Math.max(mc + 1, 5); cc <= 7; cc++) if (g.canPlace(k, r, cc)) { c = cc; break; } }
          else if (k === 'pinha') { c = freeCol(r, 7, 4, -1); }
          else if (k === 'dioneia' || k === 'cardo') { c = freeCol(r, 6, 3, -1); }
          else c = freeCol(r, 0, 6, 1);
          if (c >= 0 && g.canPlace(k, r, c)) { tgt = [r, c]; break; }
        }
      }
      if (tgt) {
        const r = tgt[0], c = tgt[1];
        pending = null; handT = g.time + rr(P.react[0], P.react[1]);
        g.selected = { type: 'card', card: cv }; g.tryPlaceSelected(r, c); g.selected = null; stat.actions++;
      }
      continue;
    }
    const a = decide();
    if (a) schedule(a[0], a[1], a[2]);
  }
  for (const [obj, f, v] of undo) obj[f] = v;
  const st = HB.debug.state();
  const res = {
    id, profile: o.profile, seed: o.seed, result: g.result, time: Math.round(g.time), wave: g.director.index, waves: isFinite(g.director.total) ? g.director.total : null,
    mowersUsed: g.stats.mowersUsed, plantsLost: g.stats.plantsLost, maxZ: stat.maxZ, endDew: Math.round(g.dew), dewIn: g.stats.dewCollected, dewMade, stars: st.stars || 0,
    firstMowerT: stat.firstMowerT, seeds: seeds.join(','), plants: g.plants.length, sun: plantsOf('orvalheira').length,
    bossHp: g.boss ? Math.round(g.boss.hp) : null,
    trace: o.trace ? trace : undefined,
    left: g.result === 'lost' ? alive().map(z => z.id + '@' + z.row + ':' + Math.round(z.x)).slice(0, 12).join(' ') : ''
  };
  return res;
}

/* ===================================================================
 * Driver
 * =================================================================== */
(async () => {
  const levelsArg = opt('levels', 'all');
  const seeds = String(opt('seeds', '1,2,3')).split(',').map(Number);
  const profiles = String(opt('profiles', 'strong,weak')).split(',');
  const survival = !!opt('survival', false);
  const verbose = !!opt('verbose', false);
  const conc = +opt('jobs', 4);
  const browser = require('../nocloud')(await chromium.launch());   // sem contas na nuvem: save local
  const ids = await (async () => {
    const p = await browser.newPage(); await p.goto(URL);
    await p.waitForFunction(() => window.HB && HB.engine && HB.engine.sceneName === 'title');
    const all = await p.evaluate(() => HB.LEVEL_ORDER.slice()); await p.close();
    let l = levelsArg === 'all' ? all : String(levelsArg).split(',');
    if (survival) l = l.concat(['sobrevivencia']);
    if (levelsArg === 'none') l = survival ? ['sobrevivencia'] : [];
    return l;
  })();
  const jobs = [];
  const tr = +opt('trace', 0);
  const override = opt('override', null) ? JSON.parse(opt('override')) : null;
  // --exp arquivo.js: module.exports = { '2-3': { startDew, skyDew, waves: {...} }, ... } (sobrepõe só nesta execução)
  const exp = opt('exp', null) ? require(path.resolve(opt('exp'))) : {};
  for (const id of ids) for (const profile of profiles) for (const seed of seeds) jobs.push({ id, profile, seed, maxTime: id === 'sobrevivencia' ? 1500 : 900, trace: tr, zover: opt('zover', null) ? JSON.parse(opt('zover')) : null, pover: opt('pover', null) ? JSON.parse(opt('pover')) : null, override: Object.assign({}, override || {}, exp[id] || {}) });
  const results = [];
  let next = 0;
  async function worker() {
    const p = await browser.newPage();
    p.on('pageerror', e => console.log('PAGEERROR', e.message));
    p.on('console', m => { if (m.type() === 'error') console.log('console.error', m.text()); });
    await p.goto(URL);
    await p.waitForFunction(() => window.HB && HB.engine && HB.engine.sceneName === 'title');
    await p.evaluate(() => { try { HB.save.reset(); } catch (e) {} if (HB.audio && HB.audio.setMuted) try { HB.audio.setMuted(true); } catch (e) {} });
    while (next < jobs.length) {
      const j = jobs[next++];
      let r;
      try { r = await p.evaluate(runBot, j); } catch (e) { r = { id: j.id, profile: j.profile, seed: j.seed, result: 'error', err: String(e).slice(0, 200) }; }
      results.push(r);
      if (r.trace) { console.log(r.trace.join('\n')); delete r.trace; }
      if (verbose) console.log(JSON.stringify(r));
      else console.log(`${r.id.padEnd(13)} ${r.profile.padEnd(6)} s${r.seed} ${r.result.padEnd(4)} t=${r.time}s wave ${r.wave}/${r.waves} mowers ${r.mowersUsed} lost ${r.plantsLost} maxZ ${r.maxZ} dew ${r.endDew} in ${r.dewIn}/${r.dewMade}${r.left ? ' | ' + r.left : ''}`);
    }
    await p.close();
  }
  await Promise.all(Array.from({ length: Math.min(conc, jobs.length) }, worker));
  await browser.close();

  // resumo
  const by = {};
  for (const r of results) { const k = r.id + '|' + r.profile; (by[k] = by[k] || []).push(r); }
  const avg = (a, f) => a.length ? a.reduce((s, x) => s + (f(x) || 0), 0) / a.length : 0;
  const rowsOut = [];
  for (const id of ids) {
    const S = by[id + '|strong'] || [], W = by[id + '|weak'] || [];
    const wr = a => a.length ? Math.round(100 * a.filter(x => x.result === 'won').length / a.length) + '%' : '—';
    rowsOut.push({ id, strong: wr(S), weak: wr(W),
      mowers: avg(S, x => x.mowersUsed).toFixed(1), lost: avg(S, x => x.plantsLost).toFixed(1), time: Math.round(avg(S, x => x.time)),
      maxZ: Math.round(avg(S, x => x.maxZ)), dew: Math.round(avg(S, x => x.endDew)), waveS: avg(S, x => x.wave).toFixed(1), waveW: avg(W, x => x.wave).toFixed(1),
      mowersW: avg(W, x => x.mowersUsed).toFixed(1) });
  }
  console.log('\n| Fase | Vitória forte | Vitória fraco | Carrinhos (forte) | Carrinhos (fraco) | Plantas perdidas | Duração (s) | Máx. zumbis | Orvalho final |');
  console.log('|---|---|---|---|---|---|---|---|---|');
  for (const r of rowsOut) {
    if (r.id === 'sobrevivencia') console.log(`| ${r.id} | ondas ${r.waveS} | ondas ${r.waveW} | ${r.mowers} | ${r.mowersW} | ${r.lost} | ${r.time} | ${r.maxZ} | ${r.dew} |`);
    else console.log(`| ${r.id} | ${r.strong} | ${r.weak} | ${r.mowers} | ${r.mowersW} | ${r.lost} | ${r.time} | ${r.maxZ} | ${r.dew} |`);
  }
  const out = opt('json', null);
  if (out && out !== true) fs.writeFileSync(out, JSON.stringify(results, null, 1));
})();
