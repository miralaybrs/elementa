import { GRID_COLS, GRID_ROWS, METAL_META } from './constants.js';

export class Grid {
  constructor(cols = GRID_COLS, rows = GRID_ROWS) {
    this.cols = cols;
    this.rows = rows;
    this.nextCellId = 1;
    this.cells = this.#createEmptyMatrix();
  }

  #createEmptyMatrix() {
    return Array.from({ length: this.rows }, () => Array(this.cols).fill(null));
  }

  reset() {
    this.cells = this.#createEmptyMatrix();
    this.nextCellId = 1;
  }

  inBounds(x, y) {
    return x >= 0 && x < this.cols && y >= 0 && y < this.rows;
  }

  getCell(x, y) {
    if (!this.inBounds(x, y)) {
      return null;
    }
    return this.cells[y][x];
  }

  setCell(x, y, metal, id = null) {
    if (!this.inBounds(x, y)) {
      return null;
    }
    if (!metal) {
      this.cells[y][x] = null;
      return null;
    }
    const cell = {
      metal,
      id: id ?? this.nextCellId++,
    };
    this.cells[y][x] = cell;
    return cell;
  }

  clearCell(x, y) {
    if (!this.inBounds(x, y)) {
      return null;
    }
    const prev = this.cells[y][x];
    this.cells[y][x] = null;
    return prev;
  }

  collides(matrix, offsetX, offsetY) {
    for (let r = 0; r < matrix.length; r++) {
      for (let c = 0; c < matrix[r].length; c++) {
        if (!matrix[r][c]) {
          continue;
        }
        const x = offsetX + c;
        const y = offsetY + r;

        if (x < 0 || x >= this.cols || y >= this.rows) {
          return true;
        }
        if (y >= 0 && this.cells[y][x] !== null) {
          return true;
        }
      }
    }
    return false;
  }

  lockPiece(piece, ceilingGridY = 0) {
    const lockedCells = [];
    let overflow = false;

    for (const cell of piece.getCells()) {
      if (cell.y < ceilingGridY) {
        overflow = true;
      }
      if (cell.y < 0) {
        overflow = true;
        continue;
      }
      if (this.inBounds(cell.x, cell.y)) {
        const stored = this.setCell(cell.x, cell.y, cell.metal);
        lockedCells.push({
          x: cell.x,
          y: cell.y,
          metal: stored.metal,
          id: stored.id,
        });
      }
    }

    return { lockedCells, overflow };
  }

  getRowWeight(y) {
    if (y < 0 || y >= this.rows) return 0;
    let sum = 0;
    for (let x = 0; x < this.cols; x++) {
      const cell = this.cells[y][x];
      if (cell) {
        sum += METAL_META[cell.metal]?.weight ?? 1.0;
      }
    }
    return sum;
  }

  getTotalWeight() {
    let total = 0;
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const cell = this.cells[y][x];
        if (cell) {
          total += METAL_META[cell.metal]?.weight ?? 1.0;
        }
      }
    }
    return Math.round(total * 10) / 10;
  }

  getStackHeight() {
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        if (this.cells[y][x] !== null) {
          return this.rows - y;
        }
      }
    }
    return 0;
  }

  findFullRows() {
    const fullRows = [];
    for (let y = 0; y < this.rows; y++) {
      if (this.cells[y].every((cell) => cell !== null)) {
        fullRows.push(y);
      }
    }
    return fullRows;
  }

  clearFullRows() {
    const clearedRows = this.findFullRows();
    if (clearedRows.length === 0) {
      return { clearedRows: [], count: 0, clearedWeight: 0, clearedEnergy: 0, clearedCells: [] };
    }

    let clearedWeight = 0;
    let clearedEnergy = 0;
    const clearedCells = [];

    for (const y of clearedRows) {
      for (let x = 0; x < this.cols; x++) {
        const cell = this.cells[y][x];
        if (cell) {
          const meta = METAL_META[cell.metal];
          clearedWeight += meta?.weight ?? 1.0;
          clearedEnergy += meta?.energyMult ?? 1.0;
          clearedCells.push({ x, y, metal: cell.metal, id: cell.id });
        }
      }
    }

    const rowSet = new Set(clearedRows);
    const remaining = this.cells.filter((_, y) => !rowSet.has(y));
    const emptyRows = Array.from({ length: clearedRows.length }, () =>
      Array(this.cols).fill(null)
    );

    this.cells = [...emptyRows, ...remaining];
    return {
      clearedRows,
      count: clearedRows.length,
      clearedWeight: Math.round(clearedWeight * 10) / 10,
      clearedEnergy: Math.round(clearedEnergy * 10) / 10,
      clearedCells,
    };
  }
}
