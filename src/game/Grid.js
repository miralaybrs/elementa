import { ELEMENTS, GRID_COLS, GRID_ROWS } from './constants.js';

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

  setCell(x, y, element, id = null) {
    if (!this.inBounds(x, y)) {
      return null;
    }
    if (!element) {
      this.cells[y][x] = null;
      return null;
    }
    const cell = {
      element,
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

  lockPiece(piece) {
    const lockedCells = [];
    let overflow = false;

    for (const cell of piece.getCells()) {
      if (cell.y < 0) {
        overflow = true;
        continue;
      }
      if (this.inBounds(cell.x, cell.y)) {
        const stored = this.setCell(cell.x, cell.y, cell.element);
        lockedCells.push({ x: cell.x, y: cell.y, element: stored.element, id: stored.id });
      }
    }

    return { lockedCells, overflow };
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
      return { clearedRows: [], count: 0 };
    }

    const rowSet = new Set(clearedRows);
    const remaining = this.cells.filter((_, y) => !rowSet.has(y));
    const emptyRows = Array.from({ length: clearedRows.length }, () =>
      Array(this.cols).fill(null)
    );

    this.cells = [...emptyRows, ...remaining];
    return { clearedRows, count: clearedRows.length };
  }

  findFloatingStones() {
    const floating = [];
    for (let y = this.rows - 2; y >= 0; y--) {
      for (let x = 0; x < this.cols; x++) {
        const cell = this.cells[y][x];
        if (cell && cell.element === ELEMENTS.STONE && this.cells[y + 1][x] === null) {
          floating.push({ x, y, id: cell.id, element: cell.element });
        }
      }
    }
    return floating;
  }

  applyStoneGravity() {
    const moved = [];

    for (let y = this.rows - 2; y >= 0; y--) {
      for (let x = 0; x < this.cols; x++) {
        const cell = this.cells[y][x];
        if (!cell || cell.element !== ELEMENTS.STONE) {
          continue;
        }

        let targetY = y;
        while (targetY + 1 < this.rows && this.cells[targetY + 1][x] === null) {
          targetY++;
        }

        if (targetY !== y) {
          this.cells[targetY][x] = cell;
          this.cells[y][x] = null;
          moved.push({
            id: cell.id,
            element: ELEMENTS.STONE,
            from: { x, y },
            to: { x, y: targetY },
          });
        }
      }
    }

    return moved;
  }

  clone() {
    const copy = new Grid(this.cols, this.rows);
    copy.nextCellId = this.nextCellId;
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const cell = this.cells[y][x];
        copy.cells[y][x] = cell ? { ...cell } : null;
      }
    }
    return copy;
  }
}
