export const GRID_COLS = 10;
export const GRID_ROWS = 20;

export const GAME_STATES = Object.freeze({
  MENU: 'MENU',
  PLAYING: 'PLAYING',
  LEVEL_CLEAR: 'LEVEL_CLEAR',
  PAUSED: 'PAUSED',
  GAME_OVER: 'GAME_OVER',
});

// Vibrant, joyful arcade colors — one signature hue per classic tetromino shape
export const BLOCK_COLORS = Object.freeze({
  I: {
    id: 'I',
    label: 'Turkuaz',
    color: 0x10c8e8,
    cssColor: '#10c8e8',
    light: '#7af0ff',
    dark: '#0882a6',
  },
  O: {
    id: 'O',
    label: 'Güneş',
    color: 0xffb81c,
    cssColor: '#ffb81c',
    light: '#ffe47a',
    dark: '#d47f00',
  },
  T: {
    id: 'T',
    label: 'Pembe',
    color: 0xe84797,
    cssColor: '#e84797',
    light: '#ff94cb',
    dark: '#ad1f69',
  },
  S: {
    id: 'S',
    label: 'Zümrüt',
    color: 0x26cf68,
    cssColor: '#26cf68',
    light: '#86f5ae',
    dark: '#128f44',
  },
  Z: {
    id: 'Z',
    label: 'Mercan',
    color: 0xff4d5a,
    cssColor: '#ff4d5a',
    light: '#ff99a1',
    dark: '#c22334',
  },
  J: {
    id: 'J',
    label: 'Safir',
    color: 0x3b7cff,
    cssColor: '#3b7cff',
    light: '#91b8ff',
    dark: '#1b4cc4',
  },
  L: {
    id: 'L',
    label: 'Mandalina',
    color: 0xff7b24,
    cssColor: '#ff7b24',
    light: '#ffb97d',
    dark: '#c74c08',
  },
});

export const SHAPES = Object.freeze({
  I: [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ],
  O: [
    [1, 1],
    [1, 1],
  ],
  T: [
    [0, 1, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  S: [
    [0, 1, 1],
    [1, 1, 0],
    [0, 0, 0],
  ],
  Z: [
    [1, 1, 0],
    [0, 1, 1],
    [0, 0, 0],
  ],
  J: [
    [1, 0, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  L: [
    [0, 0, 1],
    [1, 1, 1],
    [0, 0, 0],
  ],
});

export const SHAPE_KEYS = Object.freeze(['I', 'O', 'T', 'S', 'Z', 'J', 'L']);

export const WALL_KICK_OFFSETS = Object.freeze([
  [0, 0],
  [-1, 0],
  [1, 0],
  [-2, 0],
  [2, 0],
  [0, -1],
  [-1, -1],
  [1, -1],
]);

export const LINE_CLEAR_SCORES = Object.freeze({
  1: 150,
  2: 400,
  3: 750,
  4: 1200,
});

export const LINE_DRAIN_LAYERS = Object.freeze({
  1: 1,
  2: 2,
  3: 3,
  4: 5,
});

export const SOFT_DROP_SCORE = 1;
export const HARD_DROP_SCORE = 2;
export const LOCK_DELAY_MS = 460;
export const MAX_LOCK_RESETS = 8;

export const PUMP_MAX_CHARGE = 100;
export const PUMP_FREEZE_SEC = 6.0;
export const PUMP_DRAIN_LAYERS = 1;

export function getLevelConfig(level) {
  const lv = Math.max(1, Math.floor(level));

  if (lv === 1) {
    return {
      level: 1,
      startWaterLayers: 4,
      surgeIntervalSec: 15.0,
      dropIntervalMs: 820,
      chargedChance: 0.28,
    };
  }

  if (lv === 2) {
    return {
      level: 2,
      startWaterLayers: 5,
      surgeIntervalSec: 13.0,
      dropIntervalMs: 720,
      chargedChance: 0.26,
    };
  }

  const extra = lv - 3;
  return {
    level: lv,
    startWaterLayers: Math.min(9, 6 + Math.floor(extra * 0.7)),
    surgeIntervalSec: Math.max(6.8, Number((11.2 - extra * 0.9).toFixed(1))),
    dropIntervalMs: Math.max(240, Math.round(620 * Math.pow(0.88, extra))),
    chargedChance: Math.max(0.18, 0.24 - extra * 0.015),
  };
}
