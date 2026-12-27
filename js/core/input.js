/* Horta Brava — input.js [core]
 * Pointer Events (toque, mouse, caneta) → coordenadas lógicas 1280x720.
 * Só o ponteiro "primário" (o primeiro que encostou) é repassado às cenas; toques extras
 * simultâneos são ignorados (tolerante a multi-toque). Mouse sem botão gera pointermove (hover).
 *
 * Objeto de evento entregue às cenas (p):
 *   { id, x, y, startX, startY, dx, dy, moved (arrastou > 12px lógicos), down (botão pressionado),
 *     duration (s desde o pointerdown), pointerType: 'mouse'|'touch'|'pen', cancelled }
 */
(function () {
  'use strict';
  var HB = window.HB, CFG = HB.CFG;
  var MOVE_TOL = 12;

  var I = HB.input = {
    x: -1, y: -1, down: false, primaryId: null,
    canvas: null,
    lastType: 'mouse',
    /** converte coordenadas de cliente para lógicas */
    toLogical: function (cx, cy) {
      var r = I.canvas.getBoundingClientRect();
      return { x: (cx - r.left) / r.width * CFG.W, y: (cy - r.top) / r.height * CFG.H };
    },
    isTouch: function () { return I.lastType !== 'mouse'; },
    /** true se o alvo do evento é um campo/controle de formulário HTML (overlay de conta) */
    isFormTarget: function (t) {
      if (!t || t.nodeType !== 1) return false;
      var tag = t.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'LABEL' || t.isContentEditable) return true;
      return !!(t.closest && t.closest('.hb-form'));
    }
  };

  var start = null;   // {x,y,time}
  var dispatch = null;
  var unlocked = false;

  function unlockAudio() {
    if (HB.audio && HB.audio.unlock) { try { HB.audio.unlock(); } catch (e) { } }
    unlocked = true;
  }

  function make(e, down) {
    var l = I.toLogical(e.clientX, e.clientY);
    I.x = l.x; I.y = l.y;
    var p = {
      id: e.pointerId, x: l.x, y: l.y, down: down, pointerType: e.pointerType || 'mouse',
      startX: start ? start.x : l.x, startY: start ? start.y : l.y,
      dx: start ? l.x - start.x : 0, dy: start ? l.y - start.y : 0,
      moved: false, duration: start ? (performance.now() - start.time) / 1000 : 0, cancelled: false
    };
    if (start) {
      if (Math.abs(p.dx) > MOVE_TOL || Math.abs(p.dy) > MOVE_TOL) start.moved = true;
      p.moved = start.moved;
    }
    return p;
  }

  I.init = function (canvas, dispatchFn) {
    I.canvas = canvas; dispatch = dispatchFn;

    canvas.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      I.lastType = e.pointerType || 'mouse';
      unlockAudio();
      if (I.primaryId !== null) return; // toque secundário: ignora
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      I.primaryId = e.pointerId; I.down = true;
      var l = I.toLogical(e.clientX, e.clientY);
      start = { x: l.x, y: l.y, time: performance.now(), moved: false };
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { }
      dispatch('pointerdown', make(e, true));
    }, { passive: false });

    canvas.addEventListener('pointermove', function (e) {
      if (I.primaryId === null) {
        if (e.pointerType === 'mouse') { I.lastType = 'mouse'; dispatch('pointermove', make(e, false)); }
        return;
      }
      if (e.pointerId !== I.primaryId) return;
      e.preventDefault();
      dispatch('pointermove', make(e, true));
    }, { passive: false });

    function end(e, cancelled) {
      if (e.pointerId !== I.primaryId) return;
      var p = make(e, false); p.cancelled = cancelled;
      I.primaryId = null; I.down = false; start = null;
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) { }
      dispatch('pointerup', p);
    }
    canvas.addEventListener('pointerup', function (e) { e.preventDefault(); end(e, false); }, { passive: false });
    canvas.addEventListener('pointercancel', function (e) { end(e, true); });
    canvas.addEventListener('lostpointercapture', function (e) { if (e.pointerId === I.primaryId) end(e, true); });

    // bloquear gestos do navegador (exceto nos formulários HTML de conta: lá precisa selecionar/colar texto)
    var stop = function (e) { if (!I.isFormTarget(e.target)) e.preventDefault(); };
    canvas.addEventListener('contextmenu', stop);
    document.addEventListener('contextmenu', stop);
    document.addEventListener('gesturestart', stop, { passive: false });
    document.addEventListener('dblclick', stop, { passive: false });
    document.addEventListener('selectstart', stop);
    document.addEventListener('touchmove', function (e) { if (e.target === canvas || e.target === document.body) e.preventDefault(); }, { passive: false });
    document.addEventListener('touchend', function () { if (!unlocked) unlockAudio(); }, { passive: true });

    window.addEventListener('keydown', function (e) {
      unlockAudio();
      if (I.isFormTarget(e.target)) return;   // digitando num campo de texto: não é atalho do jogo
      if (e.key === ' ' || e.key.indexOf('Arrow') === 0) e.preventDefault();
      dispatch('key', e.key, e);
    });
  };
})();
