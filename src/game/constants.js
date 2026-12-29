export const GRID_COLS = 10;
export const GRID_ROWS = 20;

export const GAME_STATES = Object.freeze({
  MENU: 'MENU',
  PLAYING: 'PLAYING',
  LEVEL_CLEAR: 'LEVEL_CLEAR',
  PAUSED: 'PAUSED',
  GAME_OVER: 'GAME_OVER',
});

export const METALS = Object.freeze({
  ALUMINUM: 'ALUMINUM',
  BRONZE: 'BRONZE',
  IRON: 'IRON',
});

export const METAL_META = Object.freeze({
  [METALS.ALUMINUM]: {
    id: METALS.ALUMINUM,
    label: 'Alüminyum',
    shortLabel: 'Alüm.',
    energyMult: 1.0,
    weight: 1.0,
    color: 0xa6bad0,
    cssColor: '#a6bad0',
    highlight: '#d4e4f5',
    roughness: 0.28,
    metalness: 0.68,
  },
  [METALS.BRONZE]: {
    id: METALS.BRONZE,
    label: 'Bronz',
    shortLabel: 'Bronz',
    energyMult: 1.4,
    weight: 1.6,
    color: 0xc98542,
    cssColor: '#c98542',
    highlight: '#f0b673',
    roughness: 0.34,
    metalness: 0.65,
  },
  [METALS.IRON]: {
    id: METALS.IRON,
    label: 'Ağır Demir',
    shortLabel: 'Demir',
    energyMult: 2.0,
    weight: 2.6,
    color: 0x68778a,
    cssColor: '#68778a',
    highlight: '#92a3b8',
    roughness: 0.42,
    metalness: 0.78,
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

// How many discrete water layers are drained per simultaneous line clear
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

// Emergency Drain Pump (charged by score/blocks -> freezes flood + drains 1 layer)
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
      metalWeights: [
        { metal: METALS.IRON, weight: 32 },
        { metal: METALS.BRONZE, weight: 38 },
        { metal: METALS.ALUMINUM, weight: 30 },
      ],
    };
  }

  if (lv === 2) {
    return {
      level: 2,
      startWaterLayers: 5,
      surgeIntervalSec: 13.0,
      dropIntervalMs: 720,
      metalWeights: [
        { metal: METALS.IRON, weight: 30 },
        { metal: METALS.BRONZE, weight: 38 },
        { metal: METALS.ALUMINUM, weight: 32 },
      ],
    };
  }

  const extra = lv - 3;
  return {
    level: lv,
    startWaterLayers: Math.min(9, 6 + Math.floor(extra * 0.7)),
    surgeIntervalSec: Math.max(6.8, Number((11.2 - extra * 0.9).toFixed(1))),
    dropIntervalMs: Math.max(240, Math.round(620 * Math.pow(0.88, extra))),
    metalWeights: [
      { metal: METALS.IRON, weight: Math.max(22, 28 - extra) },
      { metal: METALS.BRONZE, weight: 36 },
      { metal: METALS.ALUMINUM, weight: Math.min(42, 36 + extra) },
    ],
  };
}
