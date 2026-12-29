import {
  GRID_ROWS,
  LINE_DRAIN_LAYERS,
  PUMP_DRAIN_LAYERS,
  PUMP_FREEZE_SEC,
  PUMP_MAX_CHARGE,
  getLevelConfig,
} from './constants.js';

export class FloodEngine {
  constructor(level = 1) {
    this.configureLevel(level);
  }

  configureLevel(level, carryPumpCharge = 0) {
    this.config = getLevelConfig(level);
    this.level = this.config.level;

    // Discrete integer water layers at the bottom of the chamber (0 = completely drained / WIN!)
    this.waterLayers = this.config.startWaterLayers;
    // Smoothly interpolated visual water height for crisp 180ms step transitions
    this.visualWaterRows = this.waterLayers;

    this.surgeIntervalSec = this.config.surgeIntervalSec;
    this.surgeElapsedSec = 0;

    this.freezeRemainingSec = 0;
    this.pumpCharge = Math.min(PUMP_MAX_CHARGE, Math.max(0, carryPumpCharge));

    this.elapsedSec = 0;
    this.risesCount = 0;
    this.completed = false;
  }

  getSurgeProgress() {
    if (this.waterLayers <= 0 || this.completed) return 0;
    return Math.min(1, Math.max(0, this.surgeElapsedSec / Math.max(0.1, this.surgeIntervalSec)));
  }

  getSurgeTimeRemaining() {
    if (this.waterLayers <= 0 || this.completed) return 0;
    return Math.max(0, this.surgeIntervalSec - this.surgeElapsedSec);
  }

  isFrozen() {
    return this.freezeRemainingSec > 0;
  }

  isWarning() {
    return !this.isFrozen() && !this.completed && this.getSurgeTimeRemaining() <= 3.2;
  }

  isPumpReady() {
    return this.pumpCharge >= PUMP_MAX_CHARGE && !this.completed && this.waterLayers > 0;
  }

  addPumpEnergy(amount) {
    if (amount <= 0 || this.completed) return false;
    const wasReady = this.pumpCharge >= PUMP_MAX_CHARGE;
    this.pumpCharge = Math.min(PUMP_MAX_CHARGE, this.pumpCharge + amount);
    return !wasReady && this.pumpCharge >= PUMP_MAX_CHARGE;
  }

  /**
   * Clearing full rows STOPS/RESETS the rising surge timer and DRAINS discrete water layers.
   */
  applyLineClear(lineCount, clearedEnergySum = 0) {
    if (lineCount <= 0 || this.completed) {
      return { drained: 0, remainingWater: this.waterLayers, levelCleared: false, pumpBecameReady: false };
    }

    const drain = LINE_DRAIN_LAYERS[lineCount] ?? lineCount;
    const prevWater = this.waterLayers;
    this.waterLayers = Math.max(0, this.waterLayers - drain);
    const actualDrained = prevWater - this.waterLayers;

    // Reset the rising water surge countdown!
    this.surgeElapsedSec = 0;

    // Charge emergency Pump from cleared blocks (Heavy Iron charges much faster!)
    const chargeGain = 14 * lineCount + clearedEnergySum * 1.6;
    const pumpBecameReady = this.addPumpEnergy(chargeGain);

    const levelCleared = this.waterLayers === 0;
    if (levelCleared) {
      this.completed = true;
      this.freezeRemainingSec = 0;
    }

    return {
      drained: actualDrained,
      remainingWater: this.waterLayers,
      levelCleared,
      pumpBecameReady,
    };
  }

  /**
   * Player activates the Emergency Drain Pump (100% charged by score/blocks):
   * Freezes the flood surge for 6s, resets the surge bar, and drains 1 water layer immediately!
   */
  activatePump() {
    if (!this.isPumpReady()) {
      return { activated: false, drained: 0, levelCleared: false };
    }

    this.pumpCharge = 0;
    this.surgeElapsedSec = 0;
    this.freezeRemainingSec = PUMP_FREEZE_SEC;

    const prevWater = this.waterLayers;
    this.waterLayers = Math.max(0, this.waterLayers - PUMP_DRAIN_LAYERS);
    const drained = prevWater - this.waterLayers;
    const levelCleared = this.waterLayers === 0;

    if (levelCleared) {
      this.completed = true;
      this.freezeRemainingSec = 0;
    }

    return {
      activated: true,
      drained,
      remainingWater: this.waterLayers,
      levelCleared,
    };
  }

  update(dtSec) {
    this.elapsedSec += dtSec;

    // Smooth visual interpolation toward discrete integer waterLayers (board stays rock-solid between steps!)
    const diff = this.waterLayers - this.visualWaterRows;
    if (Math.abs(diff) < 0.008) {
      this.visualWaterRows = this.waterLayers;
    } else {
      const rate = diff < 0 ? 14 : 11;
      this.visualWaterRows += diff * (1 - Math.exp(-rate * dtSec));
    }

    const events = {
      waterRose: false,
      warningTick: false,
      freezeEnded: false,
    };

    if (this.completed) {
      return events;
    }

    if (this.freezeRemainingSec > 0) {
      this.freezeRemainingSec = Math.max(0, this.freezeRemainingSec - dtSec);
      if (this.freezeRemainingSec === 0) {
        events.freezeEnded = true;
      }
      return events;
    }

    const prevRem = Math.ceil(this.getSurgeTimeRemaining());
    this.surgeElapsedSec += dtSec;
    const nextRem = Math.ceil(this.getSurgeTimeRemaining());

    if (nextRem > 0 && nextRem <= 3 && nextRem < prevRem) {
      events.warningTick = true;
    }

    if (this.surgeElapsedSec >= this.surgeIntervalSec) {
      this.surgeElapsedSec -= this.surgeIntervalSec;
      this.waterLayers = Math.min(GRID_ROWS - 1, this.waterLayers + 1);
      this.risesCount += 1;
      events.waterRose = true;
    }

    return events;
  }

  getClearanceRows(stackHeight) {
    return GRID_ROWS - (this.waterLayers + stackHeight);
  }

  isCrushed(stackHeight) {
    if (this.completed) return false;
    return this.waterLayers + stackHeight >= GRID_ROWS;
  }

  getStars() {
    if (this.risesCount === 0) return 3;
    if (this.risesCount <= 2) return 2;
    return 1;
  }
}
