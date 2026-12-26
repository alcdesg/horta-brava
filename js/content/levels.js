/* Horta Brava — levels.js [levels]  (VERSÃO PROVISÓRIA DO CORE com 3 fases de exemplo)
 * O especialista de fases reescreve este arquivo com os 3 mundos e as 22 fases do DESIGN.md.
 * Esquema completo em docs/ARCHITECTURE.md §9 (fase) e waves.js (ondas).
 */
(function () {
  'use strict';
  var HB = window.HB;

  HB.WORLDS = [
    { id: 1, name: 'Quintal ao Sol', theme: 'day', music: 'day', levels: ['1-1', '1-2', '1-3'] },
    { id: 2, name: 'Noite de Lua Cheia', theme: 'night', music: 'night', levels: [] },
    { id: 3, name: 'Tempestade na Feira', theme: 'rain', music: 'rain', levels: [] }
  ];

  HB.LEVELS = {
    '1-1': {
      id: '1-1', world: 1, title: 'Primeiro Plantio', rows: 1, startDew: 150,
      plants: ['milho'], reward: 'orvalheira',
      starText: ['Vencer', 'Não usar carrinho', 'Não perder plantas'],
      waves: { firstDelay: 22, interval: 20, minInterval: 14, list: [['comum'], ['comum'], ['comum', 'comum'], { zombies: ['comum', 'comum', 'comum'], big: true }] },
      onStart: function (g) {
        g.hint('Toque no cartão do Milho-Atirador e depois num quadrado do gramado.');
        var r = g.cardRect('milho');
        if (r) g.arrow(r.x + r.w / 2, r.y + r.h + 54, { dir: 'up' });
        g.data = { planted: 0 };
      },
      onEvent: function (g, name) {
        if (name === 'plant' && !g.data.planted++) {
          g.clearArrows();
          g.hint('Muito bem! Toque nas gotas de orvalho para coletar e plantar mais.', { time: 7 });
        }
        if (name === 'wave' && g.director.index === 1) g.hint('Lá vêm eles! Plante mais Milhos na linha.', { time: 5 });
      }
    },
    '1-2': {
      id: '1-2', world: 1, title: 'Três Canteiros', rows: 3, startDew: 50,
      plants: ['orvalheira', 'milho'], reward: 'coco',
      waves: { firstDelay: 24, interval: 24, list: [['comum'], ['comum', 'comum'], ['comum', 'comum'], ['comum', 'comum', 'comum'], { zombies: [{ id: 'comum', count: 6 }], big: true }] },
      onStart: function (g) { g.hint('Plante Orvalheiras atrás para ter mais orvalho!', { time: 6 }); }
    },
    '1-3': {
      id: '1-3', world: 1, title: 'Capacetes à Vista', rows: 5, startDew: 50,
      plants: ['orvalheira', 'milho', 'coco'], reward: null,
      waves: { firstDelay: 22, interval: 24, list: [
        ['comum'], ['comum', 'comum'], ['capacete', 'comum'], { zombies: [{ id: 'comum', count: 4 }, 'capacete'], big: true },
        ['comum', 'capacete', 'comum'], ['capacete', 'capacete', 'comum'], ['comum', 'comum', 'capacete', 'comum'],
        { zombies: [{ id: 'comum', count: 6 }, { id: 'capacete', count: 3 }], big: true }
      ] }
    }
  };

  HB.LEVEL_ORDER = ['1-1', '1-2', '1-3'];
})();
