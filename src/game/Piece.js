import {
  ALL_SHAPE_KEYS,
  CLASSIC_ELEMENT_WEIGHTS,
  GRID_COLS,
  SHAPES,
  SPECIAL_ELEMENT_WEIGHTS,
  SPECIAL_SHAPE_KEYS,
  WALL_KICK_OFFSETS,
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

function pickWeightedElement(weights, rng = Math.random) {
  const total = weights.reduce((sum, item) => sum + item.weight, 0);
  let roll = rng() * total;
  for (const item of weights) {
    roll -= item.weight;
    if (roll <= 0) {
      return item.element;
    }
  }
  return weights[weights.length - 1].element;
}

export class Piece {
  constructor(shapeKey, element, x = null, y = null) {
    const baseMatrix = SHAPES[shapeKey];
    if (!baseMatrix) {
      throw new Error(`Unknown shape key: ${shapeKey}`);
    }

    this.shapeKey = shapeKey;
    this.element = element;
    this.matrix = cloneMatrix(baseMatrix);
    this.x = x ?? Math.floor((GRID_COLS - this.matrix[0].length) / 2);
    this.y = y ?? this.#getInitialY();
  }

  #getInitialY() {
    // Align the topmost occupied row of the shape matrix to y = 0 so pieces spawn cleanly at the top.
    for (let r = 0; r < this.matrix.length; r++) {
      if (this.matrix[r].some((v) => v !== 0)) {
        return -r;
      }
    }
    return 0;
  }

  getCells(offsetX = this.x, offsetY = this.y, matrix = this.matrix) {
    const cells = [];
    for (let r = 0; r < matrix.length; r++) {
      for (let c = 0; c < matrix[r].length; c++) {
        if (matrix[r][c]) {
          cells.push({
            x: offsetX + c,
            y: offsetY + r,
            element: this.element,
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
    if (this.shapeKey === 'O' || this.shapeKey === 'SINGLE') {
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

  clone() {
    const copy = new Piece(this.shapeKey, this.element, this.x, this.y);
    copy.matrix = cloneMatrix(this.matrix);
    return copy;
  }
}

export class PieceBag {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.bag = [];
  }

  #refill() {
    const nextBag = [...ALL_SHAPE_KEYS];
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
    const isSpecial = SPECIAL_SHAPE_KEYS.includes(shapeKey);
    const element = pickWeightedElement(
      isSpecial ? SPECIAL_ELEMENT_WEIGHTS : CLASSIC_ELEMENT_WEIGHTS,
      this.rng
    );
    return new Piece(shapeKey, element);
  }

  reset() {
    this.bag = [];
  }
}
