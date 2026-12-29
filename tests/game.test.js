import assert from 'node:assert/strict';
import test from 'node:test';

import {
  GRID_COLS,
  GRID_ROWS,
  METAL_META,
  METALS,
  computeValveReduction,
  getLevelConfig,
} from '../src/game/constants.js';
import { Grid } from '../src/game/Grid.js';
import { HydraulicsEngine } from '../src/game/Hydraulics.js';
import { Piece, PieceBag } from '../src/game/Piece.js';

test('PieceBag yields all 7 classic tetrominoes every 7 draws with valid metals', () => {
  const bag = new PieceBag();
  const seen = new Set();
  for (let i = 0; i < 7; i++) {
    const piece = bag.next();
    seen.add(piece.shapeKey);
    assert.ok(Object.values(METALS).includes(piece.metal));
  }
  assert.equal(seen.size, 7);
});

test('Piece wall-kick rotation works flush against wall and calculates ghostY', () => {
  const grid = new Grid();
  const iPiece = new Piece('I', METALS.IRON, 0, 6);

  assert.equal(iPiece.rotate(grid, 1), true);
  while (iPiece.move(-1, 0, grid)) {
    // push flush to left wall
  }
  assert.equal(iPiece.rotate(grid, 1), true);
  assert.equal(grid.collides(iPiece.matrix, iPiece.x, iPiece.y), false);

  const ghostY = iPiece.getGhostY(grid);
  assert.equal(ghostY > iPiece.y, true);
  assert.equal(grid.collides(iPiece.matrix, iPiece.x, ghostY + 1), true);
});

test('Grid computes exact metal weight and stack height', () => {
  const grid = new Grid();
  grid.setCell(0, 19, METALS.ALUMINUM); // 1.0t
  grid.setCell(1, 19, METALS.BRONZE);   // 1.6t
  grid.setCell(2, 18, METALS.IRON);     // 2.6t

  assert.equal(grid.getTotalWeight(), 5.2);
  assert.equal(grid.getStackHeight(), 2);
});

test('Valve reduction ALWAYS exceeds cleared row weight and Heavy Iron drains valve faster', () => {
  const alumRowWeight = 10 * METAL_META[METALS.ALUMINUM].weight; // 10t
  const ironRowWeight = 10 * METAL_META[METALS.IRON].weight;     // 26t

  const alumReduction = computeValveReduction(alumRowWeight, 1);
  const ironReduction = computeValveReduction(ironRowWeight, 1);
  const doubleReduction = computeValveReduction(alumRowWeight * 2, 2);

  assert.ok(alumReduction > alumRowWeight);
  assert.ok(ironReduction > ironRowWeight);
  assert.ok(ironReduction > alumReduction);
  assert.ok(doubleReduction > alumReduction * 2);
});

test('HydraulicsEngine rises when weight < pressure and pushes down when weight > pressure', () => {
  const hyd = new HydraulicsEngine(1); // 50 BAR, starts at 4.0 rows
  const initialWater = hyd.waterRows;

  // With 0 weight, water pushes platform UP
  hyd.update(1.0, 0);
  assert.ok(hyd.waterRows > initialWater);
  assert.equal(hyd.getBalanceDirection(0), 1);

  // With 70t of metal (> 50 BAR), platform pushes DOWN toward minimum cushion
  const peakWater = hyd.waterRows;
  for (let i = 0; i < 30; i++) {
    hyd.update(0.1, 70);
  }
  assert.ok(hyd.waterRows < peakWater);
  assert.equal(hyd.getBalanceDirection(70), -1);
  // While pressure > 0, water stays compressed above 0 (cannot win without closing valve!)
  assert.ok(hyd.waterRows >= hyd.getMinWaterCushion() - 0.01);
  assert.equal(hyd.completed, false);
});

test('Closing pressure valve to 0 BAR crushes water completely to 0 and completes level', () => {
  const hyd = new HydraulicsEngine(1); // 50 BAR

  // Clear enough rows to bring pressure to 0 BAR
  const res1 = hyd.applyLineClear(26, 1); // -32 BAR -> 18 BAR
  assert.equal(res1.valveClosed, false);
  assert.equal(res1.newPressure, 18);

  const res2 = hyd.applyLineClear(20, 1); // -26 BAR -> 0 BAR
  assert.equal(res2.valveClosed, true);
  assert.equal(hyd.finishing, true);

  // Simulate final crush animation to floor
  let levelDone = false;
  for (let i = 0; i < 40; i++) {
    const ev = hyd.update(0.1, 10);
    if (ev.levelCompleted) {
      levelDone = true;
      break;
    }
  }
  assert.equal(levelDone, true);
  assert.equal(hyd.waterRows, 0);
  assert.equal(hyd.completed, true);
});

test('Overtime triggers when par timer expires and accelerates pressure creep', () => {
  const hyd = new HydraulicsEngine(1); // parTimeSec = 50, creep = 0
  let overtimeTriggered = false;
  for (let i = 0; i < 55; i++) {
    const ev = hyd.update(1.0, 50);
    if (ev.overtimeStarted) overtimeTriggered = true;
  }
  assert.equal(overtimeTriggered, true);
  assert.equal(hyd.overtime, true);
  assert.ok(hyd.pressure > 50);
  assert.equal(hyd.getStars(), 1);
});

test('Level difficulty scales pressure, creep, drop speed, and enables surges on Lv 3+', () => {
  const lv1 = getLevelConfig(1);
  const lv2 = getLevelConfig(2);
  const lv3 = getLevelConfig(3);
  const lv5 = getLevelConfig(5);

  assert.equal(lv1.startPressure, 50);
  assert.ok(lv2.startPressure > lv1.startPressure);
  assert.ok(lv3.startPressure > lv2.startPressure);
  assert.ok(lv5.startPressure > lv3.startPressure);

  assert.equal(lv1.creepPerSec, 0);
  assert.ok(lv2.creepPerSec > 0);
  assert.ok(lv3.creepPerSec > lv2.creepPerSec);

  assert.ok(lv3.dropIntervalMs < lv2.dropIntervalMs);
  assert.ok(lv5.dropIntervalMs < lv3.dropIntervalMs);

  assert.equal(lv1.surgeEnabled, false);
  assert.equal(lv3.surgeEnabled, true);
});

test('Ceiling crush detection triggers when waterRows + stackHeight reaches GRID_ROWS', () => {
  const hyd = new HydraulicsEngine(1);
  hyd.waterRows = 6.0;

  assert.equal(hyd.isCrushed(13), false);
  assert.equal(hyd.isCrushed(14), true);
  assert.equal(hyd.getClearanceRows(12), GRID_ROWS - 18);
});

test('Opening hydraulic rise spools up gradually without reducing full mid-level force', () => {
  const hydEarly = new HydraulicsEngine(1);
  assert.ok(hydEarly.getRiseRampFactor() < 0.3);
  const startW = hydEarly.waterRows;
  hydEarly.update(1.0, 0);
  const earlyDelta = hydEarly.waterRows - startW;

  const hydFull = new HydraulicsEngine(1);
  hydFull.elapsedSec = hydFull.config.rampDurationSec;
  assert.equal(hydFull.getRiseRampFactor(), 1);
  const startW2 = hydFull.waterRows;
  hydFull.update(1.0, 0);
  const fullDelta = hydFull.waterRows - startW2;

  assert.ok(earlyDelta > 0);
  assert.ok(fullDelta > earlyDelta * 2.5);
});
