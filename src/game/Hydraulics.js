import { GRID_ROWS, computeValveReduction, getLevelConfig } from './constants.js';

export class HydraulicsEngine {
  constructor(level = 1) {
    this.configureLevel(level);
  }

  configureLevel(level) {
    this.config = getLevelConfig(level);
    this.level = this.config.level;
    this.startPressure = this.config.startPressure;
    this.pressure = this.config.startPressure;
    this.waterRows = this.config.startWaterRows;
    this.waterVelocity = 0;

    this.timeRemainingSec = this.config.parTimeSec;
    this.elapsedSec = 0;
    this.overtime = false;

    this.surgeTimerSec = this.config.surgeIntervalSec;
    this.surgeActive = false;
    this.surgeRemainingSec = 0;

    this.finishing = false;
    this.completed = false;
    this.lastWeight = 0;
  }

  getEffectivePressure() {
    if (this.finishing || this.pressure <= 0) {
      return 0;
    }
    return this.pressure + (this.surgeActive ? this.config.surgeBonusBar : 0);
  }

  getNetForce(totalWeight = this.lastWeight) {
    if (this.finishing || this.pressure <= 0) {
      return -Math.max(20, totalWeight);
    }
    return this.getEffectivePressure() - totalWeight;
  }

  /**
   * Returns -1 when pushing down (player winning), 0 when balanced, +1 when rising (danger).
   */
  getBalanceDirection(totalWeight = this.lastWeight) {
    if (this.finishing || this.pressure <= 0) return -1;
    const net = this.getNetForce(totalWeight);
    if (net > 2.5) return 1;
    if (net < -2.5) return -1;
    return 0;
  }

  getMinWaterCushion() {
    if (this.finishing || this.pressure <= 0) {
      return 0;
    }
    const ratio = Math.min(1, this.pressure / Math.max(1, this.startPressure));
    return 1.1 + ratio * 1.1;
  }

  applyLineClear(clearedWeight, lineCount) {
    if (lineCount <= 0) {
      return { reduction: 0, newPressure: this.pressure, valveClosed: false };
    }

    const reduction = computeValveReduction(clearedWeight, lineCount);
    this.pressure = Math.max(0, this.pressure - reduction);

    // Hydraulic downward slam impulse when valve vents
    this.waterVelocity = Math.min(this.waterVelocity, -(1.7 + lineCount * 0.65));

    const valveClosed = this.pressure <= 0;
    if (valveClosed) {
      this.pressure = 0;
      this.finishing = true;
      this.surgeActive = false;
      this.surgeRemainingSec = 0;
    }

    return {
      reduction,
      newPressure: this.pressure,
      valveClosed,
    };
  }

  getRiseRampFactor() {
    const duration = this.config.rampDurationSec || 10;
    const t = Math.min(1, Math.max(0, this.elapsedSec / duration));
    // Smoothstep ramp from 22% opening thrust up to 100% full hydraulic pressure
    const smooth = t * t * (3 - 2 * t);
    return 0.22 + 0.78 * smooth;
  }

  update(dtSec, totalWeight) {
    this.lastWeight = totalWeight;
    this.elapsedSec += dtSec;

    const events = {
      overtimeStarted: false,
      surgeStarted: false,
      surgeEnded: false,
      levelCompleted: false,
    };

    // Final crush sequence once pressure valve reaches 0 BAR
    if (this.finishing) {
      this.waterVelocity = -5.8;
      this.waterRows = Math.max(0, this.waterRows + this.waterVelocity * dtSec);
      if (this.waterRows <= 0.005) {
        this.waterRows = 0;
        this.waterVelocity = 0;
        if (!this.completed) {
          this.completed = true;
          events.levelCompleted = true;
        }
      }
      return events;
    }

    // Target countdown timer -> Overtime alarm if expired
    if (this.timeRemainingSec > 0) {
      this.timeRemainingSec = Math.max(0, this.timeRemainingSec - dtSec);
      if (this.timeRemainingSec === 0 && !this.overtime) {
        this.overtime = true;
        events.overtimeStarted = true;
      }
    }

    // Pressure creep (gentle on Lv 2+, boosted during Overtime)
    const creepRate = this.config.creepPerSec + (this.overtime ? 1.15 : 0);
    if (creepRate > 0) {
      const cap = this.startPressure * 1.45;
      this.pressure = Math.min(cap, this.pressure + creepRate * dtSec);
    }

    // Level 3+ Periodic Pressure Surge waves
    if (this.config.surgeEnabled) {
      if (this.surgeActive) {
        this.surgeRemainingSec -= dtSec;
        if (this.surgeRemainingSec <= 0) {
          this.surgeActive = false;
          this.surgeRemainingSec = 0;
          this.surgeTimerSec = this.config.surgeIntervalSec;
          events.surgeEnded = true;
        }
      } else {
        this.surgeTimerSec -= dtSec;
        if (this.surgeTimerSec <= 0) {
          this.surgeActive = true;
          this.surgeRemainingSec = this.config.surgeDurationSec;
          events.surgeStarted = true;
        }
      }
    }

    // Compute smooth platform velocity from Pressure vs Metal Weight
    const netForce = this.getNetForce(totalWeight);
    let targetVel = 0;
    if (netForce > 0) {
      // Water pushes platform UP — spools up gradually at level start to avoid instant opening panic
      const ramp = this.getRiseRampFactor();
      targetVel = Math.min(1.2, (netForce / 50) * 0.42 * this.config.riseScale * ramp);
    } else if (netForce < 0) {
      // Metal weight pushes platform DOWN
      targetVel = Math.max(-1.65, (netForce / 50) * 0.7);
    }

    const blend = 1 - Math.exp(-5.0 * dtSec);
    this.waterVelocity += (targetVel - this.waterVelocity) * blend;

    const minCushion = this.getMinWaterCushion();
    const maxWater = GRID_ROWS - 1;
    this.waterRows = Math.min(maxWater, Math.max(minCushion, this.waterRows + this.waterVelocity * dtSec));

    if (this.waterRows <= minCushion + 0.001 && this.waterVelocity < 0) {
      this.waterVelocity = 0;
    }

    return events;
  }

  getClearanceRows(stackHeight) {
    return GRID_ROWS - (this.waterRows + stackHeight);
  }

  isCrushed(stackHeight) {
    if (this.finishing) return false;
    return this.waterRows + stackHeight >= GRID_ROWS;
  }

  getStars() {
    if (this.overtime) return 1;
    const ratio = this.timeRemainingSec / Math.max(1, this.config.parTimeSec);
    if (ratio >= 0.35) return 3;
    return 2;
  }
}
