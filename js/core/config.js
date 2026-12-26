/* Horta Brava — config.js [core]
 * Constantes globais e helpers da grade. Primeiro script carregado: cria window.HB.
 */
(function () {
  'use strict';
  var HB = window.HB = window.HB || {};
  HB.VERSION = '0.1.0';

  var CFG = HB.CFG = {
    W: 1280, H: 720,               // resolução lógica
    STEP: 1 / 60,                  // passo fixo da simulação (s)
    MAX_DPR: 2,
    FONT: '"Trebuchet MS","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif',

    // grade do gramado
    COLS: 9, ROWS: 5,
    TILE_W: 112, TILE_H: 110,
    LAWN_X: 180, LAWN_Y: 136,      // canto superior esquerdo do gramado
    FEET: 86,                      // y dos "pés" dentro do tile (a partir do topo do tile)

    // estilo de arte
    OUTLINE: '#2a2a1a', LINE: 3,

    // zumbis
    ZOMBIE_SPEED: 22.4,            // px/s para speed 1.0 (≈ 1 tile a cada 5 s)
    BITE_DPS: 100,                 // dano/s padrão da mordida
    SPAWN_X: 1310,                 // x onde zumbis nascem (fora da tela)
    VISIBLE_X: 1236,               // plantas só miram zumbis com x < VISIBLE_X
    HIT_MAX_X: 1270,               // projéteis só acertam zumbis com x < HIT_MAX_X

    // carrinho de mão (última defesa)
    MOWER_X: 128,                  // x de repouso do carrinho
    MOWER_TRIGGER_X: 150,          // zumbi com frente (x - w/2) < isso aciona o carrinho
    MOWER_SPEED: 640,
    LOSE_X: 60,                    // zumbi com x < isso numa linha sem carrinho = derrota

    // orvalho
    START_DEW: 50,
    DEW_VALUE: 25,
    DEW_RADIUS: 56,                // raio de toque
    DEW_LIFETIME: 10,              // s parado no chão antes de sumir
    SKY_DEW_MIN: 7, SKY_DEW_MAX: 10,
    DEW_COUNTER_X: 58, DEW_COUNTER_Y: 44,

    SEED_SLOTS: 6,
    PARTICLE_CAP: 450,

    // HUD da batalha
    HUD: {
      barX: 8, barY: 6, barH: 112,
      cardX: 112, cardY: 12, cardW: 74, cardH: 100, cardGap: 5,
      shovelW: 84,
      pauseX: 1196, pauseY: 12, btnSize: 72,
      speedX: 1114
    }
  };

  /* ---------- helpers de grade ---------- */
  var grid = HB.grid = {
    /** x do centro da coluna */
    colX: function (col) { return CFG.LAWN_X + (col + 0.5) * CFG.TILE_W; },
    /** y do centro da linha */
    rowY: function (row) { return CFG.LAWN_Y + (row + 0.5) * CFG.TILE_H; },
    /** y dos pés (onde plantas/zumbis "pisam") da linha */
    groundY: function (row) { return CFG.LAWN_Y + row * CFG.TILE_H + CFG.FEET; },
    tileLeft: function (col) { return CFG.LAWN_X + col * CFG.TILE_W; },
    tileTop: function (row) { return CFG.LAWN_Y + row * CFG.TILE_H; },
    /** coluna em x (pode ser <0 ou >=COLS fora do gramado) */
    colAt: function (x) { return Math.floor((x - CFG.LAWN_X) / CFG.TILE_W); },
    rowAt: function (y) { return Math.floor((y - CFG.LAWN_Y) / CFG.TILE_H); },
    /** linha mais próxima de um y de pés */
    rowOfGround: function (gy) { return Math.round((gy - CFG.LAWN_Y - CFG.FEET) / CFG.TILE_H); },
    inLawn: function (x, y) {
      return x >= CFG.LAWN_X && x < CFG.LAWN_X + CFG.COLS * CFG.TILE_W &&
             y >= CFG.LAWN_Y && y < CFG.LAWN_Y + CFG.ROWS * CFG.TILE_H;
    },
    lawnRight: function () { return CFG.LAWN_X + CFG.COLS * CFG.TILE_W; },
    lawnBottom: function () { return CFG.LAWN_Y + CFG.ROWS * CFG.TILE_H; }
  };
  grid.LAWN_RIGHT = grid.lawnRight();
  grid.LAWN_BOTTOM = grid.lawnBottom();
})();
