import {
  GRID_COLS,
  METAL_META,
  SHAPE_KEYS,
  SHAPES,
  WALL_KICK_OFFSETS,
  getLevelConfig,
} from './constants.js';

function cloneMatrix(matrix) {
  return matrix.map((row) => [...row]);
}

export function rotateMatrixCW(matrix) {
  const size = matrix.length;
  const cols = matrix[0].length;
  const rotated = Array.from({ length: cols }, () => Array(size).fill(0));
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < cols; c++) {
      rotated[c][size - 1 - r] = matrix[r][c];
    }
  }
  return rotated;
}

export function rotateMatrixCCW(matrix) {
  const size = matrix.length;
  const cols = matrix[0].length;
  const rotated = Array.from({ length: cols }, () => Array(size).fill(0));
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < cols; c++) {
      rotated[cols - 1 - c][r] = matrix[r][c];
    }
  }
  return rotated;
}

function pickWeightedMetal(weights, rng = Math.random) {
  const total = weights.reduce((sum, item) => sum + item.weight, 0);
  let roll = rng() * total;
  for (const item of weights) {
    roll -= item.weight;
    if (roll <= 0) {
      return item.metal;
    }
  }
  return weights[weights.length - 1].metal;
}

export class Piece {
  constructor(shapeKey, metal, x = null, y = null) {
    const baseMatrix = SHAPES[shapeKey];
    if (!baseMatrix) {
      throw new Error(`Unknown shape key: ${shapeKey}`);
    }

    this.shapeKey = shapeKey;
    this.metal = metal;
    this.matrix = cloneMatrix(baseMatrix);
    this.x = x ?? Math.floor((GRID_COLS - this.matrix[0].length) / 2);
    this.y = y ?? this.getSpawnYForCeiling(0);
  }

  getTopRowOffset() {
    for (let r = 0; r < this.matrix.length; r++) {
      if (this.matrix[r].some((v) => v !== 0)) {
        return r;
      }
    }
    return 0;
  }

  getSpawnYForCeiling(ceilingGridY = 0) {
    return Math.max(0, Math.ceil(ceilingGridY)) - this.getTopRowOffset();
  }

  getTotalWeight() {
    const unit = METAL_META[this.metal]?.weight ?? 1.0;
    return Math.round(this.getCells().length * unit * 10) / 10;
  }

  getCells(offsetX = this.x, offsetY = this.y, matrix = this.matrix) {
    const cells = [];
    for (let r = 0; r < matrix.length; r++) {
      for (let c = 0; c < matrix[r].length; c++) {
        if (matrix[r][c]) {
          cells.push({
            x: offsetX + c,
            y: offsetY + r,
            metal: this.metal,
          });
        }
      }
    }
    return cells;
  }

  move(dx, dy, grid) {
    if (!grid.collides(this.matrix, this.x + dx, this.y + dy)) {
      this.x += dx;
      this.y += dy;
      return true;
    }
    return false;
  }

  rotate(grid, direction = 1) {
    if (this.shapeKey === 'O') {
      return true;
    }

    const rotated =
      direction >= 0 ? rotateMatrixCW(this.matrix) : rotateMatrixCCW(this.matrix);

    for (const [kickX, kickY] of WALL_KICK_OFFSETS) {
      if (!grid.collides(rotated, this.x + kickX, this.y + kickY)) {
        this.matrix = rotated;
        this.x += kickX;
        this.y += kickY;
        return true;
      }
    }
    return false;
  }

  getGhostY(grid) {
    let ghostY = this.y;
    while (!grid.collides(this.matrix, this.x, ghostY + 1)) {
      ghostY++;
    }
    return ghostY;
  }

  getGhostCells(grid) {
    const ghostY = this.getGhostY(grid);
    return this.getCells(this.x, ghostY);
  }

  hardDrop(grid) {
    const ghostY = this.getGhostY(grid);
    const distance = Math.max(0, ghostY - this.y);
    this.y = ghostY;
    return distance;
  }
}

export class PieceBag {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.bag = [];
    this.level = 1;
  }

  setLevel(level) {
    this.level = Math.max(1, Math.floor(level));
  }

  #refill() {
    const nextBag = [...SHAPE_KEYS];
    for (let i = nextBag.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [nextBag[i], nextBag[j]] = [nextBag[j], nextBag[i]];
    }
    this.bag.push(...nextBag);
  }

  next() {
    if (this.bag.length === 0) {
      this.#refill();
    }
    const shapeKey = this.bag.pop();
    const { metalWeights } = getLevelConfig(this.level);
    const metal = pickWeightedMetal(metalWeights, this.rng);
    return new Piece(shapeKey, metal);
  }

  reset(level = 1) {
    this.level = Math.max(1, Math.floor(level));
    this.bag = [];
  }
}
