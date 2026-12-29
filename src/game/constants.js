export const GRID_COLS = 10;
export const GRID_ROWS = 20;

export const REACTION_DELAY_MS = 400;

export const GAME_STATES = Object.freeze({
  MENU: 'MENU',
  PLAYING: 'PLAYING',
  REACTION: 'REACTION',
  PAUSED: 'PAUSED',
  GAME_OVER: 'GAME_OVER',
});

export const ELEMENTS = Object.freeze({
  WOOD: 'WOOD',
  STONE: 'STONE',
  FIRE: 'FIRE',
  WATER: 'WATER',
});

export const ELEMENT_META = Object.freeze({
  [ELEMENTS.WOOD]: {
    id: ELEMENTS.WOOD,
    label: 'Ahşap',
    color: 0xb87338,
    cssColor: '#b87338',
    highlight: '#d99557',
    roughness: 0.72,
    metalness: 0.05,
    description: 'Sabit durur; ateş değerse yanar.',
  },
  [ELEMENTS.STONE]: {
    id: ELEMENTS.STONE,
    label: 'Taş',
    color: 0x7a8594,
    cssColor: '#7a8594',
    highlight: '#a0abb8',
    roughness: 0.82,
    metalness: 0.14,
    description: 'Altı boşalınca tekil olarak düşer.',
  },
  [ELEMENTS.FIRE]: {
    id: ELEMENTS.FIRE,
    label: 'Ateş',
    color: 0xe84d25,
    cssColor: '#e84d25',
    highlight: '#ff7d52',
    roughness: 0.35,
    metalness: 0.08,
    description: 'Komşu ahşabı yakar; suyla buharlaşır.',
  },
  [ELEMENTS.WATER]: {
    id: ELEMENTS.WATER,
    label: 'Su',
    color: 0x2698e6,
    cssColor: '#2698e6',
    highlight: '#63bffc',
    roughness: 0.2,
    metalness: 0.1,
    description: 'Boşluklara akar; ateşi söndürür.',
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
  SINGLE: [
    [1],
  ],
  DOUBLE: [
    [1, 1],
    [0, 0],
  ],
});

export const CLASSIC_SHAPE_KEYS = Object.freeze(['I', 'O', 'T', 'S', 'Z', 'J', 'L']);
export const SPECIAL_SHAPE_KEYS = Object.freeze(['SINGLE', 'DOUBLE']);
export const ALL_SHAPE_KEYS = Object.freeze([...CLASSIC_SHAPE_KEYS, ...SPECIAL_SHAPE_KEYS]);

export const CLASSIC_ELEMENT_WEIGHTS = Object.freeze([
  { element: ELEMENTS.WOOD, weight: 38 },
  { element: ELEMENTS.STONE, weight: 34 },
  { element: ELEMENTS.WATER, weight: 16 },
  { element: ELEMENTS.FIRE, weight: 12 },
]);

export const SPECIAL_ELEMENT_WEIGHTS = Object.freeze([
  { element: ELEMENTS.FIRE, weight: 40 },
  { element: ELEMENTS.WATER, weight: 40 },
  { element: ELEMENTS.STONE, weight: 10 },
  { element: ELEMENTS.WOOD, weight: 10 },
]);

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
  1: 100,
  2: 300,
  3: 500,
  4: 800,
});

export const REACTION_BLOCK_SCORE = 15;
export const SOFT_DROP_SCORE = 1;
export const HARD_DROP_SCORE = 2;

export const BASE_DROP_INTERVAL_MS = 820;
export const MIN_DROP_INTERVAL_MS = 110;
export const LINES_PER_LEVEL = 10;

export function getDropIntervalMs(level) {
  const clampedLevel = Math.max(1, level);
  return Math.max(
    MIN_DROP_INTERVAL_MS,
    Math.round(BASE_DROP_INTERVAL_MS * Math.pow(0.87, clampedLevel - 1))
  );
}
