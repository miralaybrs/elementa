import { ELEMENTS } from './constants.js';

const ORTHOGONAL_DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

function coordKey(x, y) {
  return `${x},${y}`;
}

function hasAdjacentElement(grid, x, y, targetElement) {
  for (const [dx, dy] of ORTHOGONAL_DIRS) {
    const neighbor = grid.getCell(x + dx, y + dy);
    if (neighbor && neighbor.element === targetElement) {
      return true;
    }
  }
  return false;
}

function findWaterDropTarget(grid, x, y) {
  if (hasAdjacentElement(grid, x, y, ELEMENTS.FIRE)) {
    return null;
  }

  // 1. Direct downward fall
  if (y + 1 < grid.rows && grid.getCell(x, y + 1) === null) {
    let targetY = y + 1;
    while (targetY + 1 < grid.rows && grid.getCell(x, targetY + 1) === null) {
      if (hasAdjacentElement(grid, x, targetY, ELEMENTS.FIRE)) {
        break;
      }
      targetY++;
    }
    return { x, y: targetY };
  }

  // Bottom row cannot fall lower
  if (y + 1 >= grid.rows) {
    return null;
  }

  // 2. Horizontal scan along current row to find nearest drop-off into a lower empty space
  let leftDrop = null;
  for (let lx = x - 1; lx >= 0; lx--) {
    if (grid.getCell(lx, y) !== null) {
      break;
    }
    if (grid.getCell(lx, y + 1) === null) {
      leftDrop = { x: lx, dist: x - lx };
      break;
    }
  }

  let rightDrop = null;
  for (let rx = x + 1; rx < grid.cols; rx++) {
    if (grid.getCell(rx, y) !== null) {
      break;
    }
    if (grid.getCell(rx, y + 1) === null) {
      rightDrop = { x: rx, dist: rx - x };
      break;
    }
  }

  if (!leftDrop && !rightDrop) {
    return null;
  }

  let chosenDrop;
  if (leftDrop && rightDrop) {
    if (leftDrop.dist < rightDrop.dist) {
      chosenDrop = leftDrop;
    } else if (rightDrop.dist < leftDrop.dist) {
      chosenDrop = rightDrop;
    } else {
      chosenDrop = (x + y) % 2 === 0 ? leftDrop : rightDrop;
    }
  } else {
    chosenDrop = leftDrop || rightDrop;
  }

  // Check if water passes directly adjacent to Fire on its way to the drop-off
  const stepDir = chosenDrop.x < x ? -1 : 1;
  for (let cx = x + stepDir; cx !== chosenDrop.x + stepDir; cx += stepDir) {
    if (hasAdjacentElement(grid, cx, y, ELEMENTS.FIRE)) {
      return { x: cx, y };
    }
  }

  let targetY = y + 1;
  while (targetY + 1 < grid.rows && grid.getCell(chosenDrop.x, targetY + 1) === null) {
    if (hasAdjacentElement(grid, chosenDrop.x, targetY, ELEMENTS.FIRE)) {
      break;
    }
    targetY++;
  }

  return { x: chosenDrop.x, y: targetY };
}

export class ElementsEngine {
  static findChemicalReactions(grid) {
    const vaporizeMap = new Map();
    const burnMap = new Map();

    // Pass 1: Detect Fire <-> Water mutual vaporization
    for (let y = 0; y < grid.rows; y++) {
      for (let x = 0; x < grid.cols; x++) {
        const cell = grid.cells[y][x];
        if (!cell || cell.element !== ELEMENTS.FIRE) {
          continue;
        }

        let touchedWater = false;
        for (const [dx, dy] of ORTHOGONAL_DIRS) {
          const nx = x + dx;
          const ny = y + dy;
          const neighbor = grid.getCell(nx, ny);
          if (neighbor && neighbor.element === ELEMENTS.WATER) {
            touchedWater = true;
            vaporizeMap.set(coordKey(nx, ny), {
              x: nx,
              y: ny,
              element: neighbor.element,
              id: neighbor.id,
            });
          }
        }

        if (touchedWater) {
          vaporizeMap.set(coordKey(x, y), {
            x,
            y,
            element: cell.element,
            id: cell.id,
          });
        }
      }
    }

    // Pass 2: Surviving Fire destroys orthogonally adjacent Wood
    for (let y = 0; y < grid.rows; y++) {
      for (let x = 0; x < grid.cols; x++) {
        const cell = grid.cells[y][x];
        if (!cell || cell.element !== ELEMENTS.FIRE) {
          continue;
        }
        if (vaporizeMap.has(coordKey(x, y))) {
          continue;
        }

        for (const [dx, dy] of ORTHOGONAL_DIRS) {
          const nx = x + dx;
          const ny = y + dy;
          const neighbor = grid.getCell(nx, ny);
          if (neighbor && neighbor.element === ELEMENTS.WOOD) {
            burnMap.set(coordKey(nx, ny), {
              x: nx,
              y: ny,
              element: neighbor.element,
              id: neighbor.id,
            });
          }
        }
      }
    }

    const vaporized = Array.from(vaporizeMap.values());
    const burned = Array.from(burnMap.values());

    return {
      vaporized,
      burned,
      hasChemicalReaction: vaporized.length > 0 || burned.length > 0,
    };
  }

  static findFlowableWater(grid) {
    const flowable = [];
    for (let y = grid.rows - 1; y >= 0; y--) {
      for (let x = 0; x < grid.cols; x++) {
        const cell = grid.cells[y][x];
        if (cell && cell.element === ELEMENTS.WATER) {
          const target = findWaterDropTarget(grid, x, y);
          if (target) {
            flowable.push({ x, y, id: cell.id, element: cell.element, target });
          }
        }
      }
    }
    return flowable;
  }

  static applyWaterFlow(grid) {
    const moved = [];
    const maxPasses = grid.rows * grid.cols;

    for (let pass = 0; pass < maxPasses; pass++) {
      let movedThisPass = false;

      for (let y = grid.rows - 1; y >= 0; y--) {
        const leftToRight = (y + pass) % 2 === 0;
        const startX = leftToRight ? 0 : grid.cols - 1;
        const endX = leftToRight ? grid.cols : -1;
        const stepX = leftToRight ? 1 : -1;

        for (let x = startX; x !== endX; x += stepX) {
          const cell = grid.cells[y][x];
          if (!cell || cell.element !== ELEMENTS.WATER) {
            continue;
          }

          const target = findWaterDropTarget(grid, x, y);
          if (!target) {
            continue;
          }

          grid.cells[target.y][target.x] = cell;
          grid.cells[y][x] = null;
          moved.push({
            id: cell.id,
            element: ELEMENTS.WATER,
            from: { x, y },
            to: { x: target.x, y: target.y },
          });
          movedThisPass = true;
        }
      }

      if (!movedThisPass) {
        break;
      }
    }

    return moved;
  }

  static getPendingHighlights(grid) {
    const chemical = ElementsEngine.findChemicalReactions(grid);
    if (chemical.hasChemicalReaction) {
      return [
        ...chemical.vaporized.map((c) => ({ ...c, kind: 'VAPORIZE' })),
        ...chemical.burned.map((c) => ({ ...c, kind: 'BURN' })),
      ];
    }

    const stones = grid.findFloatingStones().map((c) => ({ ...c, kind: 'FALL' }));
    const water = ElementsEngine.findFlowableWater(grid).map((c) => ({ ...c, kind: 'FLOW' }));
    return [...stones, ...water];
  }

  static hasPendingStep(grid) {
    const chemical = ElementsEngine.findChemicalReactions(grid);
    if (chemical.hasChemicalReaction) {
      return true;
    }
    if (grid.findFloatingStones().length > 0) {
      return true;
    }
    return ElementsEngine.findFlowableWater(grid).length > 0;
  }

  static runStep(grid) {
    const chemical = ElementsEngine.findChemicalReactions(grid);
    if (chemical.hasChemicalReaction) {
      for (const item of chemical.vaporized) {
        grid.clearCell(item.x, item.y);
      }
      for (const item of chemical.burned) {
        grid.clearCell(item.x, item.y);
      }

      return {
        happened: true,
        phase: 'CHEMICAL',
        vaporized: chemical.vaporized,
        burned: chemical.burned,
        moved: [],
      };
    }

    const movedStones = grid.applyStoneGravity();
    const movedWater = ElementsEngine.applyWaterFlow(grid);
    const moved = [...movedStones, ...movedWater];

    return {
      happened: moved.length > 0,
      phase: moved.length > 0 ? 'PHYSICS' : 'IDLE',
      vaporized: [],
      burned: [],
      moved,
    };
  }
}

export class ChainResolver {
  constructor() {
    this.reset();
  }

  reset() {
    this.chainCount = 0;
    this.hadReaction = false;
    this.totalBurned = 0;
    this.totalVaporized = 0;
    this.totalMoved = 0;
    this.totalLinesCleared = 0;
  }

  recordReactionStep(stepResult) {
    if (!stepResult || !stepResult.happened) {
      return;
    }
    this.hadReaction = true;
    this.totalBurned += stepResult.burned.length;
    this.totalVaporized += stepResult.vaporized.length;
    this.totalMoved += stepResult.moved.length;
  }

  /**
   * Computes the Chain Combo multiplier when full rows are cleared.
   * - Normal placement with no prior reaction -> x1
   * - Line formed automatically after an elemental reaction/fall -> x2, x3, x4...
   * - Subsequent automatic line clears after a prior line clear -> x2, x3, x4...
   */
  recordLineClear(lineCount) {
    if (lineCount <= 0) {
      return { multiplier: 1, isChain: false };
    }

    if (this.chainCount === 0 && this.hadReaction) {
      this.chainCount = 2;
    } else {
      this.chainCount += 1;
    }

    this.totalLinesCleared += lineCount;
    return {
      multiplier: this.chainCount,
      isChain: this.chainCount >= 2,
    };
  }
}
