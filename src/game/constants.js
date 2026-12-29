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
    weight: 1.0,
    color: 0xa6bad0,
    cssColor: '#a6bad0',
    highlight: '#d4e4f5',
    roughness: 0.28,
    metalness: 0.68,
    description: 'Hafif metal (1.0 t) — hızlı yerleşir.',
  },
  [METALS.BRONZE]: {
    id: METALS.BRONZE,
    label: 'Bronz',
    shortLabel: 'Bronz',
    weight: 1.6,
    color: 0xc98542,
    cssColor: '#c98542',
    highlight: '#f0b673',
    roughness: 0.34,
    metalness: 0.65,
    description: 'Orta ağırlık (1.6 t) — dengeli baskı.',
  },
  [METALS.IRON]: {
    id: METALS.IRON,
    label: 'Ağır Demir',
    shortLabel: 'Demir',
    weight: 2.6,
    color: 0x68778a,
    cssColor: '#68778a',
    highlight: '#92a3b8',
    roughness: 0.42,
    metalness: 0.78,
    description: 'Çok ağır (2.6 t) — suyu frenler, satırda vanayı hızla kapatır.',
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
  1: 120,
  2: 340,
  3: 620,
  4: 1000,
});

export const LINE_VALVE_BONUS = Object.freeze({
  1: 6,
  2: 20,
  3: 36,
  4: 56,
});

export const SOFT_DROP_SCORE = 1;
export const HARD_DROP_SCORE = 2;
export const LOCK_DELAY_MS = 460;
export const MAX_LOCK_RESETS = 8;

export function computeValveReduction(clearedWeight, lineCount) {
  if (lineCount <= 0) return 0;
  const bonus = LINE_VALVE_BONUS[lineCount] ?? lineCount * 15;
  return Math.round(clearedWeight + bonus);
}

export function getLevelConfig(level) {
  const lv = Math.max(1, Math.floor(level));

  if (lv === 1) {
    return {
      level: 1,
      startPressure: 50,
      creepPerSec: 0,
      startWaterRows: 3.6,
      parTimeSec: 55,
      dropIntervalMs: 820,
      riseScale: 0.92,
      rampDurationSec: 11,
      surgeEnabled: false,
      surgeIntervalSec: 22,
      surgeDurationSec: 3.5,
      surgeBonusBar: 14,
      metalWeights: [
        { metal: METALS.IRON, weight: 34 },
        { metal: METALS.BRONZE, weight: 40 },
        { metal: METALS.ALUMINUM, weight: 26 },
      ],
    };
  }

  if (lv === 2) {
    return {
      level: 2,
      startPressure: 72,
      creepPerSec: 0.35,
      startWaterRows: 4.1,
      parTimeSec: 62,
      dropIntervalMs: 720,
      riseScale: 1.05,
      rampDurationSec: 9,
      surgeEnabled: false,
      surgeIntervalSec: 22,
      surgeDurationSec: 3.5,
      surgeBonusBar: 15,
      metalWeights: [
        { metal: METALS.IRON, weight: 28 },
        { metal: METALS.BRONZE, weight: 40 },
        { metal: METALS.ALUMINUM, weight: 32 },
      ],
    };
  }

  const extra = lv - 3;
  const ironWeight = Math.max(18, 24 - extra * 2);
  const bronzeWeight = Math.max(32, 38 - extra * 2);
  const aluminumWeight = 100 - ironWeight - bronzeWeight;

  return {
    level: lv,
    startPressure: 95 + extra * 25,
    creepPerSec: Math.min(1.35, 0.55 + extra * 0.2),
    startWaterRows: Math.min(6.6, 4.6 + extra * 0.45),
    parTimeSec: 70 + extra * 10,
    dropIntervalMs: Math.max(240, Math.round(620 * Math.pow(0.88, extra))),
    riseScale: Math.min(1.58, 1.15 + extra * 0.1),
    rampDurationSec: Math.max(5.5, 7.5 - extra * 0.5),
    surgeEnabled: true,
    surgeIntervalSec: Math.max(14, 20 - extra),
    surgeDurationSec: 3.5,
    surgeBonusBar: Math.min(24, 15 + extra * 2),
    metalWeights: [
      { metal: METALS.IRON, weight: ironWeight },
      { metal: METALS.BRONZE, weight: bronzeWeight },
      { metal: METALS.ALUMINUM, weight: aluminumWeight },
    ],
  };
}
