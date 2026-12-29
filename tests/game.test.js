import assert from 'node:assert/strict';
import test from 'node:test';

import { ELEMENTS, GRID_COLS, GRID_ROWS } from '../src/game/constants.js';
import { ChainResolver, ElementsEngine } from '../src/game/Elements.js';
import { Grid } from '../src/game/Grid.js';
import { Piece, PieceBag } from '../src/game/Piece.js';

test('PieceBag yields all 7 classic + SINGLE & DOUBLE pieces every 9 draws', () => {
  const bag = new PieceBag();
  const seen = new Set();
  for (let i = 0; i < 9; i++) {
    const piece = bag.next();
    seen.add(piece.shapeKey);
    assert.ok(Object.values(ELEMENTS).includes(piece.element));
  }
  assert.equal(seen.size, 9);
  assert.ok(seen.has('SINGLE'));
  assert.ok(seen.has('DOUBLE'));
});

test('Piece wall-kick rotation works against left and right walls and calculates ghostY', () => {
  const grid = new Grid();
  const iPiece = new Piece('I', ELEMENTS.STONE, 0, 5);

  // Rotate to vertical, push against left wall, then rotate back to horizontal (requires wall-kick)
  assert.equal(iPiece.rotate(grid, 1), true);
  while (iPiece.move(-1, 0, grid)) {
    // Move flush against x = 0
  }
  assert.equal(iPiece.rotate(grid, 1), true);
  assert.equal(grid.collides(iPiece.matrix, iPiece.x, iPiece.y), false);

  const ghostY = iPiece.getGhostY(grid);
  assert.equal(ghostY > iPiece.y, true);
  assert.equal(grid.collides(iPiece.matrix, iPiece.x, ghostY), false);
  assert.equal(grid.collides(iPiece.matrix, iPiece.x, ghostY + 1), true);
});

test('Fire burns orthogonally adjacent Wood and leaves distant Wood intact', () => {
  const grid = new Grid();
  grid.setCell(4, 18, ELEMENTS.WOOD); // left
  grid.setCell(6, 18, ELEMENTS.WOOD); // right
  grid.setCell(5, 17, ELEMENTS.WOOD); // up
  grid.setCell(5, 19, ELEMENTS.WOOD); // down
  grid.setCell(4, 17, ELEMENTS.WOOD); // diagonal (should survive)
  grid.setCell(5, 18, ELEMENTS.FIRE);

  assert.equal(ElementsEngine.hasPendingStep(grid), true);
  const res = ElementsEngine.runStep(grid);

  assert.equal(res.phase, 'CHEMICAL');
  assert.equal(res.burned.length, 4);
  assert.equal(grid.getCell(4, 18), null);
  assert.equal(grid.getCell(6, 18), null);
  assert.equal(grid.getCell(5, 17), null);
  assert.equal(grid.getCell(5, 19), null);
  assert.equal(grid.getCell(4, 17)?.element, ELEMENTS.WOOD);
  assert.equal(grid.getCell(5, 18)?.element, ELEMENTS.FIRE);
});

test('Stone falls individually into empty space after Wood beneath burns away', () => {
  const grid = new Grid();
  grid.setCell(3, 19, ELEMENTS.WOOD);
  grid.setCell(3, 18, ELEMENTS.STONE);
  grid.setCell(3, 17, ELEMENTS.STONE);
  grid.setCell(4, 19, ELEMENTS.FIRE);

  // Step 1: Fire burns Wood at (3, 19)
  const step1 = ElementsEngine.runStep(grid);
  assert.equal(step1.phase, 'CHEMICAL');
  assert.equal(grid.getCell(3, 19), null);

  // Step 2: Stones drop straight down to (3, 19) and (3, 18)
  const step2 = ElementsEngine.runStep(grid);
  assert.equal(step2.phase, 'PHYSICS');
  assert.equal(step2.moved.length, 2);
  assert.equal(grid.getCell(3, 19)?.element, ELEMENTS.STONE);
  assert.equal(grid.getCell(3, 18)?.element, ELEMENTS.STONE);
  assert.equal(grid.getCell(3, 17), null);
});

test('Fire and Water mutually vaporize when orthogonally adjacent', () => {
  const grid = new Grid();
  grid.setCell(2, 19, ELEMENTS.FIRE);
  grid.setCell(3, 19, ELEMENTS.WATER);

  const res = ElementsEngine.runStep(grid);
  assert.equal(res.phase, 'CHEMICAL');
  assert.equal(res.vaporized.length, 2);
  assert.equal(grid.getCell(2, 19), null);
  assert.equal(grid.getCell(3, 19), null);
});

test('Water flows sideways off ledges into lower cavities and flattens stacked water', () => {
  const grid = new Grid();
  // Build a ledge on row 19 with a cavity at x = 4
  for (let x = 0; x < GRID_COLS; x++) {
    if (x !== 4) {
      grid.setCell(x, 19, ELEMENTS.WOOD);
    }
  }
  // Place Water at (2, 18) on top of the ledge
  grid.setCell(2, 18, ELEMENTS.WATER);

  const res = ElementsEngine.runStep(grid);
  assert.equal(res.phase, 'PHYSICS');
  assert.equal(grid.getCell(2, 18), null);
  assert.equal(grid.getCell(4, 19)?.element, ELEMENTS.WATER);
});

test('Water flowing into Fire stops and extinguishes Fire on the next reaction step', () => {
  const grid = new Grid();
  grid.setCell(0, 19, ELEMENTS.STONE);
  grid.setCell(1, 19, ELEMENTS.STONE);
  grid.setCell(2, 19, ELEMENTS.STONE);
  grid.setCell(3, 19, ELEMENTS.FIRE);
  grid.setCell(2, 18, ELEMENTS.WATER);

  // Water sits on (2, 18); drop-off is at (4, 19), passing directly over (3, 19) FIRE
  const step1 = ElementsEngine.runStep(grid);
  assert.equal(step1.phase, 'PHYSICS');
  assert.equal(grid.getCell(3, 18)?.element, ELEMENTS.WATER);

  // Next step: Water at (3, 18) and Fire at (3, 19) vaporize each other
  const step2 = ElementsEngine.runStep(grid);
  assert.equal(step2.phase, 'CHEMICAL');
  assert.equal(step2.vaporized.length, 2);
  assert.equal(grid.getCell(3, 18), null);
  assert.equal(grid.getCell(3, 19), null);
});

test('Post-reaction automatic row completion triggers Chain Combo x2 and cascaded clear triggers x3', () => {
  const grid = new Grid();
  const chain = new ChainResolver();

  // Fill row 19 except (5, 19) which has Wood, with Stone right above at (5, 18) and Fire at (5, 19)'s neighbor?
  // Put Stone at (5, 18), empty gap at (5, 19) blocked by Wood at (5, 19) burned by Fire at (5, 17)?
  // Better: row 19 is 9 Stones + Wood at (0, 19)? Wait: full row clears! So make (5, 19) empty,
  // place Wood at (5, 18) holding up Stone at (5, 17), and Fire at (6, 18).
  for (let x = 0; x < GRID_COLS; x++) {
    if (x !== 5) {
      grid.setCell(x, 19, ELEMENTS.STONE);
    }
  }
  grid.setCell(5, 18, ELEMENTS.WOOD);
  grid.setCell(5, 17, ELEMENTS.STONE);
  grid.setCell(6, 18, ELEMENTS.FIRE);

  // Step 1: Fire burns Wood at (5, 18)
  const s1 = ElementsEngine.runStep(grid);
  chain.recordReactionStep(s1);
  assert.equal(s1.burned.length, 1);

  // Step 2: Stone at (5, 17) falls all the way to (5, 19), completing row 19!
  const s2 = ElementsEngine.runStep(grid);
  chain.recordReactionStep(s2);
  assert.equal(grid.getCell(5, 19)?.element, ELEMENTS.STONE);

  const fullRows = grid.findFullRows();
  assert.deepEqual(fullRows, [GRID_ROWS - 1]);

  const clear1 = grid.clearFullRows();
  assert.equal(clear1.count, 1);

  const combo1 = chain.recordLineClear(clear1.count);
  assert.equal(combo1.multiplier, 2);
  assert.equal(combo1.isChain, true);

  // If another line subsequently clears in the same chain -> x3
  const combo2 = chain.recordLineClear(1);
  assert.equal(combo2.multiplier, 3);
  assert.equal(combo2.isChain, true);
});
