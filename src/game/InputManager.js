const DAS_MS = 155;
const ARR_MS = 48;
const SOFT_DROP_ARR_MS = 42;

const SWIPE_STEP_PX = 28;
const TAP_MAX_DIST_PX = 16;
const TAP_MAX_DURATION_MS = 240;
const HARD_DROP_FLICK_PX = 68;
const HARD_DROP_FLICK_MS = 210;

export class InputManager {
  constructor(touchTarget, handlers) {
    this.touchTarget = touchTarget;
    this.handlers = handlers;

    this.heldKeys = new Map();
    this.touchState = null;

    window.addEventListener('keydown', this.#onKeyDown);
    window.addEventListener('keyup', this.#onKeyUp);
    window.addEventListener('blur', this.#onBlur);

    if (this.touchTarget) {
      this.touchTarget.addEventListener('touchstart', this.#onTouchStart, { passive: false });
      this.touchTarget.addEventListener('touchmove', this.#onTouchMove, { passive: false });
      this.touchTarget.addEventListener('touchend', this.#onTouchEnd, { passive: false });
      this.touchTarget.addEventListener('touchcancel', this.#onTouchEnd, { passive: false });
    }
  }

  #emit(action) {
    if (this.handlers && typeof this.handlers[action] === 'function') {
      this.handlers[action]();
    }
  }

  #mapKeyToRepeatAction(code) {
    switch (code) {
      case 'ArrowLeft':
      case 'KeyA':
        return 'moveLeft';
      case 'ArrowRight':
      case 'KeyD':
        return 'moveRight';
      case 'ArrowDown':
      case 'KeyS':
        return 'softDrop';
      default:
        return null;
    }
  }

  #onKeyDown = (event) => {
    const { code } = event;

    if (
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'Space'
    ) {
      event.preventDefault();
    }

    if (event.repeat) {
      return;
    }

    const repeatAction = this.#mapKeyToRepeatAction(code);
    if (repeatAction) {
      this.#emit(repeatAction);
      this.heldKeys.set(code, {
        action: repeatAction,
        elapsed: 0,
        repeating: false,
      });
      return;
    }

    switch (code) {
      case 'ArrowUp':
      case 'KeyW':
      case 'KeyX':
        this.#emit('rotateCW');
        break;
      case 'KeyZ':
      case 'KeyQ':
        this.#emit('rotateCCW');
        break;
      case 'Space':
        this.#emit('hardDrop');
        break;
      case 'KeyE':
      case 'ShiftLeft':
      case 'ShiftRight':
        this.#emit('activatePump');
        break;
      case 'KeyP':
      case 'Escape':
        this.#emit('togglePause');
        break;
      case 'KeyR':
        this.#emit('restart');
        break;
      case 'Enter':
        this.#emit('confirm');
        break;
      default:
        break;
    }
  };

  #onKeyUp = (event) => {
    this.heldKeys.delete(event.code);
  };

  #onBlur = () => {
    this.resetHeldKeys();
  };

  #onTouchStart = (event) => {
    if (event.touches.length !== 1) {
      return;
    }
    if (event.target && event.target.closest('button, .overlay-card.visible')) {
      return;
    }
    const touch = event.touches[0];
    this.touchState = {
      startX: touch.clientX,
      startY: touch.clientY,
      lastStepX: touch.clientX,
      lastStepY: touch.clientY,
      startTime: performance.now(),
      axis: null,
      movedHorizontally: false,
      movedVertically: false,
      maxDist: 0,
    };
  };

  #onTouchMove = (event) => {
    if (!this.touchState || event.touches.length !== 1) {
      return;
    }
    event.preventDefault();

    const touch = event.touches[0];
    const totalDx = touch.clientX - this.touchState.startX;
    const totalDy = touch.clientY - this.touchState.startY;
    this.touchState.maxDist = Math.max(this.touchState.maxDist, Math.hypot(totalDx, totalDy));

    // Lock gesture axis once displacement passes deadzone so steering never triggers accidental drops
    if (!this.touchState.axis && this.touchState.maxDist >= 14) {
      this.touchState.axis = Math.abs(totalDx) >= Math.abs(totalDy) ? 'x' : 'y';
      this.touchState.lastStepX = touch.clientX;
      this.touchState.lastStepY = touch.clientY;
    }

    if (this.touchState.axis === 'x') {
      let stepDx = touch.clientX - this.touchState.lastStepX;
      while (Math.abs(stepDx) >= SWIPE_STEP_PX) {
        if (stepDx > 0) {
          this.#emit('moveRight');
          this.touchState.lastStepX += SWIPE_STEP_PX;
        } else {
          this.#emit('moveLeft');
          this.touchState.lastStepX -= SWIPE_STEP_PX;
        }
        this.touchState.movedHorizontally = true;
        stepDx = touch.clientX - this.touchState.lastStepX;
      }
    } else if (this.touchState.axis === 'y') {
      let stepDy = touch.clientY - this.touchState.lastStepY;
      while (stepDy >= SWIPE_STEP_PX) {
        this.#emit('softDrop');
        this.touchState.lastStepY += SWIPE_STEP_PX;
        this.touchState.movedVertically = true;
        stepDy = touch.clientY - this.touchState.lastStepY;
      }
    }
  };

  #onTouchEnd = (event) => {
    if (!this.touchState) {
      return;
    }

    const duration = performance.now() - this.touchState.startTime;
    const changed = event.changedTouches[0];
    const endX = changed ? changed.clientX : this.touchState.startX;
    const endY = changed ? changed.clientY : this.touchState.startY;
    const dx = endX - this.touchState.startX;
    const dy = endY - this.touchState.startY;

    if (
      this.touchState.axis !== 'x' &&
      !this.touchState.movedHorizontally &&
      dy >= HARD_DROP_FLICK_PX &&
      Math.abs(dy) > Math.abs(dx) * 1.8 &&
      duration <= HARD_DROP_FLICK_MS
    ) {
      this.#emit('hardDrop');
    } else if (this.touchState.maxDist <= TAP_MAX_DIST_PX && duration <= TAP_MAX_DURATION_MS) {
      this.#emit('rotateCW');
    }

    this.touchState = null;
  };

  update(dtMs) {
    for (const entry of this.heldKeys.values()) {
      entry.elapsed += dtMs;
      const delay = entry.action === 'softDrop' ? SOFT_DROP_ARR_MS : DAS_MS;
      const interval = entry.action === 'softDrop' ? SOFT_DROP_ARR_MS : ARR_MS;

      if (!entry.repeating) {
        if (entry.elapsed >= delay) {
          entry.repeating = true;
          entry.elapsed -= delay;
          this.#emit(entry.action);
        }
      } else {
        while (entry.elapsed >= interval) {
          entry.elapsed -= interval;
          this.#emit(entry.action);
        }
      }
    }
  }

  resetHeldKeys() {
    this.heldKeys.clear();
    this.touchState = null;
  }

  dispose() {
    window.removeEventListener('keydown', this.#onKeyDown);
    window.removeEventListener('keyup', this.#onKeyUp);
    window.removeEventListener('blur', this.#onBlur);
    if (this.touchTarget) {
      this.touchTarget.removeEventListener('touchstart', this.#onTouchStart);
      this.touchTarget.removeEventListener('touchmove', this.#onTouchMove);
      this.touchTarget.removeEventListener('touchend', this.#onTouchEnd);
      this.touchTarget.removeEventListener('touchcancel', this.#onTouchEnd);
    }
  }
}
