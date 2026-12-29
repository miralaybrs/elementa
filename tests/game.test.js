import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BLOCK_COLORS,
  GRID_ROWS,
  PUMP_FREEZE_SEC,
  PUMP_MAX_CHARGE,
  getLevelConfig,
} from '../src/game/constants.js';
import { Grid } from '../src/game/Grid.js';
import { FloodEngine } from '../src/game/Hydraulics.js';
import { Piece, PieceBag } from '../src/game/Piece.js';

test('PieceBag yields all 7 colorful classic tetrominoes every 7 draws', () => {
  const bag = new PieceBag();
  const seen = new Set();
  for (let i = 0; i < 7; i++) {
    const piece = bag.next();
    seen.add(piece.shapeKey);
    assert.ok(BLOCK_COLORS[piece.colorKey]);
  }
  assert.equal(seen.size, 7);
});

test('Piece wall-kick rotation works flush against wall and calculates ghostY', () => {
  const grid = new Grid();
  const iPiece = new Piece('I', false, 0, 6);

  assert.equal(iPiece.rotate(grid, 1), true);
  while (iPiece.move(-1, 0, grid)) {
    // flush to left wall
  }
  assert.equal(iPiece.rotate(grid, 1), true);
  assert.equal(grid.collides(iPiece.matrix, iPiece.x, iPiece.y), false);

  const ghostY = iPiece.getGhostY(grid);
  assert.equal(ghostY > iPiece.y, true);
  assert.equal(grid.collides(iPiece.matrix, iPiece.x, ghostY + 1), true);
});

test('Grid clearFullRows awards higher Pump energy for charged star blocks', () => {
  const gridNormal = new Grid();
  const gridCharged = new Grid();
  for (let x = 0; x < 10; x++) {
    gridNormal.setCell(x, 19, 'I', false);
    gridCharged.setCell(x, 19, 'O', true);
  }
  const resN = gridNormal.clearFullRows();
  const resC = gridCharged.clearFullRows();

  assert.equal(resN.count, 1);
  assert.equal(resC.count, 1);
  assert.equal(resN.clearedEnergy, 10);
  assert.equal(resC.clearedEnergy, 22);
  assert.equal(resC.chargedCount, 10);
});

test('FloodEngine keeps water layers fixed until surge timer expires, then rises +1 layer', () => {
  const flood = new FloodEngine(1);
  assert.equal(flood.waterLayers, 4);

  const ev1 = flood.update(10.0);
  assert.equal(ev1.waterRose, false);
  assert.equal(flood.waterLayers, 4);

  const ev2 = flood.update(5.2);
  assert.equal(ev2.waterRose, true);
  assert.equal(flood.waterLayers, 5);
  assert.equal(flood.risesCount, 1);
});

test('Clearing rows resets surge timer, drains discrete water layers, and completes level at 0', () => {
  const flood = new FloodEngine(1);
  flood.update(11.0);

  const r1 = flood.applyLineClear(1, 14);
  assert.equal(r1.drained, 1);
  assert.equal(r1.remainingWater, 3);
  assert.equal(r1.levelCleared, false);
  assert.equal(flood.surgeElapsedSec, 0);

  const r2 = flood.applyLineClear(3, 40);
  assert.equal(r2.drained, 3);
  assert.equal(r2.remainingWater, 0);
  assert.equal(r2.levelCleared, true);
  assert.equal(flood.completed, true);
  assert.equal(flood.getStars(), 3);
});

test('Emergency Drain Pump charges to 100%, freezes flood for 6s, and drains 1 water layer', () => {
  const flood = new FloodEngine(2);
  assert.equal(flood.isPumpReady(), false);

  flood.addPumpEnergy(PUMP_MAX_CHARGE);
  assert.equal(flood.isPumpReady(), true);

  flood.update(9.0);
  const res = flood.activatePump();
  assert.equal(res.activated, true);
  assert.equal(res.drained, 1);
  assert.equal(flood.waterLayers, 4);
  assert.equal(flood.surgeElapsedSec, 0);
  assert.equal(flood.isFrozen(), true);
  assert.equal(flood.freezeRemainingSec, PUMP_FREEZE_SEC);

  flood.update(4.0);
  assert.equal(flood.surgeElapsedSec, 0);
  assert.equal(flood.isFrozen(), true);
});

test('Level config scales starting water layers, surge speed, and drop interval', () => {
  const lv1 = getLevelConfig(1);
  const lv2 = getLevelConfig(2);
  const lv3 = getLevelConfig(3);
  const lv5 = getLevelConfig(5);

  assert.equal(lv1.startWaterLayers, 4);
  assert.ok(lv2.startWaterLayers > lv1.startWaterLayers);
  assert.ok(lv3.startWaterLayers > lv2.startWaterLayers);
  assert.ok(lv2.surgeIntervalSec < lv1.surgeIntervalSec);
  assert.ok(lv5.surgeIntervalSec < lv3.surgeIntervalSec);
  assert.ok(lv5.dropIntervalMs < lv2.dropIntervalMs);
});

test('Ceiling crush triggers when waterLayers + stackHeight >= GRID_ROWS', () => {
  const flood = new FloodEngine(1);
  assert.equal(flood.isCrushed(15), false);
  assert.equal(flood.isCrushed(16), true);
  assert.equal(flood.getClearanceRows(10), GRID_ROWS - 14);
});
