import {
  BLOCK_COLORS,
  GAME_STATES,
  HARD_DROP_SCORE,
  LINE_CLEAR_SCORES,
  LOCK_DELAY_MS,
  MAX_LOCK_RESETS,
  PUMP_MAX_CHARGE,
  SOFT_DROP_SCORE,
  getLevelConfig,
} from './game/constants.js';
import { Grid } from './game/Grid.js';
import { FloodEngine } from './game/Hydraulics.js';
import { InputManager } from './game/InputManager.js';
import { PieceBag } from './game/Piece.js';
import { SceneManager } from './game/SceneManager.js';
import { SoundManager } from './game/SoundManager.js';

const BEST_SCORE_STORAGE_KEY = 'elementa_flood_best_v1';

class ElementaGame {
  constructor() {
    this.grid = new Grid();
    this.bag = new PieceBag();
    this.flood = new FloodEngine(1);
    this.sound = new SoundManager();

    this.state = GAME_STATES.MENU;
    this.prePauseState = null;
    this.helpOpen = false;
    this.helpPausedGame = false;

    this.activePiece = null;
    this.nextPiece = null;

    this.score = 0;
    this.bestScore = this.#loadBestScore();
    this.totalLines = 0;
    this.level = 1;
    this.comboStreak = 0;

    this.dropAccumulatorMs = 0;
    this.lockTimerMs = 0;
    this.lockResets = 0;
    this.bannerTimerMs = 0;
    this.levelClearDelayMs = 0;
    this.activeHoldTimers = new Map();

    // Rolling FPS tracker
    this.fpsFrames = 0;
    this.fpsAccumMs = 0;
    this.currentFps = 0;

    this.dom = {
      stageWrapper: document.getElementById('stage-wrapper'),
      canvasContainer: document.getElementById('canvas-container'),
      nextCard: document.querySelector('.next-mini-card'),
      nextCanvas: document.getElementById('next-canvas'),
      nextMeta: document.getElementById('next-meta'),
      fpsCounter: document.getElementById('fps-counter'),
      statusPill: document.getElementById('status-pill'),
      waterDepthHud: document.getElementById('water-depth-hud'),
      waterDepthVal: document.getElementById('water-depth-val'),
      waterDepthSub: document.getElementById('water-depth-sub'),
      popupLayer: document.getElementById('popup-layer'),
      score: document.getElementById('hud-score'),
      best: document.getElementById('hud-best'),
      level: document.getElementById('hud-level'),
      waterTop: document.getElementById('hud-water-top'),
      banner: document.getElementById('event-banner'),
      gaugeWaterVal: document.getElementById('gauge-water-val'),
      gaugeSurgeFill: document.getElementById('gauge-surge-fill'),
      gaugeTimer: document.getElementById('gauge-timer'),
      btnPump: document.getElementById('btn-pump'),
      pumpFillBg: document.getElementById('pump-fill-bg'),
      pumpLabel: document.getElementById('pump-label'),
      overlayMenu: document.getElementById('overlay-menu'),
      overlayLevelClear: document.getElementById('overlay-levelclear'),
      overlayPause: document.getElementById('overlay-pause'),
      overlayHelp: document.getElementById('overlay-help'),
      overlayGameOver: document.getElementById('overlay-gameover'),
      clearStars: document.getElementById('clear-stars'),
      clearSub: document.getElementById('levelclear-sub'),
      clearBonus: document.getElementById('clear-bonus'),
      clearNextWater: document.getElementById('clear-next-water'),
      finalScore: document.getElementById('final-score'),
      finalBest: document.getElementById('final-best'),
      finalLevel: document.getElementById('final-level'),
      finalLines: document.getElementById('final-lines'),
      btnStart: document.getElementById('btn-start'),
      btnNextLevel: document.getElementById('btn-next-level'),
      btnResume: document.getElementById('btn-resume'),
      btnPauseRestart: document.getElementById('btn-pause-restart'),
      btnRestart: document.getElementById('btn-restart'),
      btnMute: document.getElementById('btn-mute'),
      btnPause: document.getElementById('btn-pause'),
      btnHelp: document.getElementById('btn-help'),
      btnHelpClose: document.getElementById('btn-help-close'),
      touchLeft: document.getElementById('touch-left'),
      touchRight: document.getElementById('touch-right'),
      touchRotate: document.getElementById('touch-rotate'),
      touchDown: document.getElementById('touch-down'),
      touchDrop: document.getElementById('touch-drop'),
    };

    this.sceneManager = new SceneManager(this.dom.canvasContainer);
    this.inputManager = new InputManager(this.dom.stageWrapper, {
      moveLeft: () => this.tryMove(-1, 0),
      moveRight: () => this.tryMove(1, 0),
      softDrop: () => this.trySoftDrop(),
      rotateCW: () => this.tryRotate(1),
      rotateCCW: () => this.tryRotate(-1),
      hardDrop: () => this.tryHardDrop(),
      activatePump: () => this.tryActivatePump(),
      togglePause: () => {
        if (this.helpOpen) {
          this.closeHelp();
        } else {
          this.togglePause();
        }
      },
      restart: () => {
        if (this.state !== GAME_STATES.MENU) {
          this.startNewGame();
        }
      },
      confirm: () => {
        if (this.helpOpen) {
          this.closeHelp();
        } else if (this.state === GAME_STATES.MENU || this.state === GAME_STATES.GAME_OVER) {
          this.startNewGame();
        } else if (this.state === GAME_STATES.LEVEL_CLEAR) {
          this.startNextLevel();
        } else if (this.state === GAME_STATES.PAUSED) {
          this.togglePause();
        }
      },
    });

    this.#bindButtons();
    this.#updateMuteButton();

    this.gyroEnabled = false;
    this.gyroPermissionAsked = false;
    this.gyroNeutralBeta = null;
    this.#initMotionParallax();

    window.addEventListener('resize', () => this.sceneManager.resize());
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.sceneManager.resize());
      this.resizeObserver.observe(this.dom.canvasContainer);
    }

    this.#updateOverlays();
    this.#updateHud();
    this.#updateSidebar();
    this.#renderNextPreview();

    this.lastFrameTime = performance.now();
    requestAnimationFrame(this.#loop);
  }

  #onDeviceOrientation = (event) => {
    if (typeof event.gamma !== 'number' || typeof event.beta !== 'number') return;
    if (this.gyroNeutralBeta === null) {
      this.gyroNeutralBeta = event.beta;
    } else {
      // Gently drift neutral vertical angle so changing posture stays comfortable
      this.gyroNeutralBeta += (event.beta - this.gyroNeutralBeta) * 0.004;
    }

    const nx = Math.max(-1, Math.min(1, event.gamma / 26));
    const ny = Math.max(-1, Math.min(1, (event.beta - this.gyroNeutralBeta) / 22));
    this.sceneManager.setParallaxInput(nx, -ny, true);
  };

  #attachGyroListener() {
    if (this.gyroEnabled) return;
    this.gyroEnabled = true;
    this.gyroNeutralBeta = null;
    window.addEventListener('deviceorientation', this.#onDeviceOrientation, { passive: true });
  }

  #requestGyroPermission() {
    if (this.gyroEnabled || this.gyroPermissionAsked) return;
    if (typeof window === 'undefined' || typeof window.DeviceOrientationEvent === 'undefined') {
      return;
    }
    this.gyroPermissionAsked = true;

    if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
      window.DeviceOrientationEvent.requestPermission()
        .then((res) => {
          if (res === 'granted') {
            this.#attachGyroListener();
          }
        })
        .catch(() => {
          // Ignore if iOS user declines or non-HTTPS context
        });
    } else {
      this.#attachGyroListener();
    }
  }

  #initMotionParallax() {
    // Non-iOS mobile devices expose DeviceOrientationEvent directly without prompt
    if (
      typeof window !== 'undefined' &&
      typeof window.DeviceOrientationEvent !== 'undefined' &&
      typeof window.DeviceOrientationEvent.requestPermission !== 'function'
    ) {
      this.#attachGyroListener();
    }

    // Desktop mouse pointer parallax fallback (ignored when touch/gyro is active)
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType === 'touch' || this.sceneManager.usingGyro) return;
        const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
        const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
        this.sceneManager.setParallaxInput(nx * 0.65, -ny * 0.45, false);
      },
      { passive: true }
    );
  }

  #triggerStagePulse(kind = 'clear') {
    const el = this.dom.stageWrapper;
    if (el) {
      el.classList.remove('fx-clear', 'fx-pump', 'fx-surge');
      void el.offsetWidth;
      const cls = kind === 'pump' ? 'fx-pump' : kind === 'surge' ? 'fx-surge' : 'fx-clear';
      el.classList.add(cls);
      setTimeout(() => el.classList.remove(cls), 360);
    }

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        if (kind === 'clear') navigator.vibrate([18, 22, 28]);
        else if (kind === 'pump') navigator.vibrate([30, 20, 40]);
        else if (kind === 'drop') navigator.vibrate(12);
        else if (kind === 'surge') navigator.vibrate([26, 18, 26]);
      } catch {
        // Ignore if vibration blocked
      }
    }
  }

  #clearHoldTimer(el) {
    const timers = this.activeHoldTimers.get(el);
    if (timers) {
      clearTimeout(timers.delayId);
      clearInterval(timers.repeatId);
      this.activeHoldTimers.delete(el);
    }
  }

  #clearAllHoldTimers() {
    for (const el of Array.from(this.activeHoldTimers.keys())) {
      this.#clearHoldTimer(el);
    }
  }

  #bindTouchAction(el, fn, repeatable = false, repeatIntervalMs = 60) {
    if (!el) return;

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture unsupported
      }
      fn();
      if (!repeatable) return;

      this.#clearHoldTimer(el);
      const delayId = setTimeout(() => {
        const repeatId = setInterval(fn, repeatIntervalMs);
        this.activeHoldTimers.set(el, { delayId, repeatId });
      }, 155);
      this.activeHoldTimers.set(el, { delayId, repeatId: null });
    });

    const stop = () => this.#clearHoldTimer(el);
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
    el.addEventListener('lostpointercapture', stop);
  }

  #bindButtons() {
    this.dom.btnStart.addEventListener('click', () => {
      this.#requestGyroPermission();
      this.startNewGame();
    });
    this.dom.btnNextLevel.addEventListener('click', () => {
      this.#requestGyroPermission();
      this.startNextLevel();
    });
    this.dom.btnResume.addEventListener('click', () => {
      this.#requestGyroPermission();
      this.togglePause();
    });
    this.dom.btnPauseRestart.addEventListener('click', () => {
      this.#requestGyroPermission();
      this.startNewGame();
    });
    this.dom.btnRestart.addEventListener('click', () => {
      this.#requestGyroPermission();
      this.startNewGame();
    });
    this.dom.btnPause.addEventListener('click', () => this.togglePause());
    this.dom.btnMute.addEventListener('click', () => {
      this.sound.toggleMute();
      this.#updateMuteButton();
    });
    this.dom.btnHelp.addEventListener('click', () => {
      if (this.helpOpen) {
        this.closeHelp();
      } else {
        this.openHelp();
      }
    });
    this.dom.btnHelpClose.addEventListener('click', () => this.closeHelp());

    this.#bindTouchAction(this.dom.btnPump, () => this.tryActivatePump(), false);
    this.#bindTouchAction(this.dom.touchLeft, () => this.tryMove(-1, 0), true, 62);
    this.#bindTouchAction(this.dom.touchRight, () => this.tryMove(1, 0), true, 62);
    this.#bindTouchAction(this.dom.touchRotate, () => this.tryRotate(1), false);
    this.#bindTouchAction(this.dom.touchDown, () => this.trySoftDrop(), true, 48);
    this.#bindTouchAction(this.dom.touchDrop, () => this.tryHardDrop(), false);
  }

  #updateMuteButton() {
    const muted = this.sound.isMuted();
    this.dom.btnMute.classList.toggle('is-muted', muted);
    this.dom.btnMute.setAttribute('aria-label', muted ? 'Sesi Aç' : 'Sesi Kapat');
  }

  #loadBestScore() {
    try {
      const raw = window.localStorage.getItem(BEST_SCORE_STORAGE_KEY);
      const parsed = Number.parseInt(raw ?? '0', 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  }

  #saveBestScore(value) {
    try {
      window.localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(value));
    } catch {
      // Ignore storage errors
    }
  }

  openHelp() {
    if (this.helpOpen) return;
    this.helpOpen = true;
    this.helpPausedGame = false;

    if (this.state === GAME_STATES.PLAYING) {
      this.prePauseState = this.state;
      this.state = GAME_STATES.PAUSED;
      this.helpPausedGame = true;
      this.inputManager.resetHeldKeys();
      this.#clearAllHoldTimers();
    }

    this.#updateOverlays();
    this.#updateHud();
  }

  closeHelp() {
    if (!this.helpOpen) return;
    this.helpOpen = false;

    if (this.helpPausedGame && this.state === GAME_STATES.PAUSED) {
      this.state = this.prePauseState || GAME_STATES.PLAYING;
      this.lastFrameTime = performance.now();
    }
    this.helpPausedGame = false;

    this.#updateOverlays();
    this.#updateHud();
  }

  startNewGame() {
    this.score = 0;
    this.totalLines = 0;
    this.comboStreak = 0;
    this.#startLevel(1, 0);
  }

  startNextLevel() {
    this.#startLevel(this.level + 1, Math.round(this.flood.pumpCharge * 0.5));
  }

  #startLevel(levelNumber, carryPumpCharge = 0) {
    this.helpOpen = false;
    this.helpPausedGame = false;
    this.level = levelNumber;
    this.comboStreak = 0;

    this.grid.reset();
    this.flood.configureLevel(this.level, carryPumpCharge);
    this.bag.reset(this.level);
    this.sceneManager.resetEffects();
    this.inputManager.resetHeldKeys();
    this.#clearAllHoldTimers();

    this.dropAccumulatorMs = 0;
    this.lockTimerMs = 0;
    this.lockResets = 0;
    this.levelClearDelayMs = 0;
    this.#hideBanner();

    this.nextPiece = this.bag.next();
    this.state = GAME_STATES.PLAYING;
    this.#spawnNextPiece();
    this.#updateOverlays();
    this.#updateHud();
    this.#updateSidebar();
    this.#showBanner(`Seviye ${this.level} · ${this.flood.waterLayers}.0 m Su`, true);
  }

  togglePause() {
    if (this.helpOpen) {
      this.closeHelp();
      return;
    }

    if (this.state === GAME_STATES.PLAYING) {
      this.prePauseState = this.state;
      this.state = GAME_STATES.PAUSED;
      this.inputManager.resetHeldKeys();
      this.#clearAllHoldTimers();
      this.#updateOverlays();
      this.#updateHud();
    } else if (this.state === GAME_STATES.PAUSED) {
      this.state = this.prePauseState || GAME_STATES.PLAYING;
      this.lastFrameTime = performance.now();
      this.#updateOverlays();
      this.#updateHud();
    }
  }

  #isPieceGrounded() {
    if (!this.activePiece) return false;
    return this.grid.collides(this.activePiece.matrix, this.activePiece.x, this.activePiece.y + 1);
  }

  #onTuckAction(wasGrounded) {
    const nowGrounded = this.#isPieceGrounded();
    if (!nowGrounded) {
      this.lockTimerMs = 0;
      return;
    }
    if ((wasGrounded || nowGrounded) && this.lockResets < MAX_LOCK_RESETS) {
      this.lockTimerMs = 0;
      this.lockResets += 1;
    }
  }

  tryMove(dx, dy) {
    if (this.state !== GAME_STATES.PLAYING || !this.activePiece || this.flood.completed) {
      return false;
    }
    const wasGrounded = this.#isPieceGrounded();
    const moved = this.activePiece.move(dx, dy, this.grid);
    if (moved && dx !== 0) {
      this.sound.playMove();
      this.sceneManager.triggerMoveTilt(dx);
      this.#onTuckAction(wasGrounded);
    }
    return moved;
  }

  tryRotate(direction = 1) {
    if (this.state !== GAME_STATES.PLAYING || !this.activePiece || this.flood.completed) {
      return false;
    }
    const wasGrounded = this.#isPieceGrounded();
    const rotated = this.activePiece.rotate(this.grid, direction);
    if (rotated) {
      this.sound.playRotate();
      this.sceneManager.triggerRotateBounce();
      this.#onTuckAction(wasGrounded);
    }
    return rotated;
  }

  trySoftDrop() {
    if (this.state !== GAME_STATES.PLAYING || !this.activePiece || this.flood.completed) {
      return false;
    }
    if (this.activePiece.move(0, 1, this.grid)) {
      this.#addScore(SOFT_DROP_SCORE, false);
      this.dropAccumulatorMs = 0;
      this.lockTimerMs = 0;
      this.#updateHud();
      return true;
    }
    this.lockTimerMs += 110;
    return false;
  }

  tryHardDrop() {
    if (this.state !== GAME_STATES.PLAYING || !this.activePiece || this.flood.completed) {
      return;
    }
    const cellsBefore = this.activePiece.getCells();
    const distance = this.activePiece.hardDrop(this.grid);
    const cellsAfter = this.activePiece.getCells();
    if (distance > 1) {
      this.sceneManager.triggerHardDropTrail(cellsBefore, cellsAfter, this.flood.visualWaterRows);
    }
    if (distance > 0) {
      this.#addScore(distance * HARD_DROP_SCORE, false);
    }
    this.#lockActivePiece(true);
  }

  tryActivatePump() {
    if (this.state !== GAME_STATES.PLAYING || this.flood.completed) {
      return false;
    }
    const res = this.flood.activatePump();
    if (!res.activated) {
      return false;
    }

    this.sound.playPumpActivate();
    this.sceneManager.triggerPumpEffect(this.flood.visualWaterRows);
    this.#triggerStagePulse('pump');
    this.#addScore(150 * this.level, true);

    if (res.levelCleared) {
      this.activePiece = null;
      this.#showBanner('⚡ POMPA · SU KURUDU!', true);
      this.#spawnPopup('SU KURUDU!', 'popup-seal');
      this.levelClearDelayMs = 480;
    } else {
      this.#showBanner('❄ POMPA: 6sn DONDURDU · -1.0 m!', true);
      this.#spawnPopup('❄ DONDURDU -1.0 m!', 'popup-valve');
    }

    this.#updateHud();
    this.#updateSidebar();
    return true;
  }

  #addScore(points, popVisual = true) {
    if (points <= 0) return;
    this.score += points;
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      this.#saveBestScore(this.bestScore);
    }
    if (popVisual && this.dom.score) {
      this.dom.score.classList.remove('pop');
      void this.dom.score.offsetWidth;
      this.dom.score.classList.add('pop');
      setTimeout(() => this.dom.score.classList.remove('pop'), 180);
    }
  }

  #spawnPopup(text, variant = '') {
    if (!this.dom.popupLayer) return;
    const el = document.createElement('div');
    el.className = `float-popup${variant ? ` ${variant}` : ''}`;
    el.textContent = text;
    this.dom.popupLayer.appendChild(el);
    el.addEventListener('animationend', () => el.remove(), { once: true });
    setTimeout(() => {
      if (el.isConnected) el.remove();
    }, 1050);
  }

  #lockActivePiece(isHardDrop = false) {
    if (!this.activePiece) return;

    const isCharged = this.activePiece.charged;
    const ceilingGridY = this.flood.waterLayers;
    const { lockedCells, overflow } = this.grid.lockPiece(this.activePiece, ceilingGridY);
    this.activePiece = null;
    this.dropAccumulatorMs = 0;
    this.lockTimerMs = 0;
    this.lockResets = 0;

    this.sceneManager.triggerLockEffect(lockedCells, this.flood.visualWaterRows, isHardDrop);
    this.sound.playBlockDrop(isCharged, isHardDrop);
    if (isHardDrop && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(12);
      } catch {
        // Ignore
      }
    }

    const pieceCharge = isCharged ? 9 : 4;
    const readyFromDrop = this.flood.addPumpEnergy(pieceCharge);

    const clearResult = this.grid.clearFullRows();
    if (clearResult.count > 0) {
      this.comboStreak += 1;
      const drainRes = this.flood.applyLineClear(clearResult.count, clearResult.clearedEnergy);
      const basePoints = LINE_CLEAR_SCORES[clearResult.count] ?? clearResult.count * 300;
      const starBonus = clearResult.chargedCount * 25;
      const comboMult = Math.min(4, this.comboStreak);
      const awarded = Math.round((basePoints + starBonus) * this.level * (1 + (comboMult - 1) * 0.25));

      this.#addScore(awarded, true);
      this.totalLines += clearResult.count;

      this.sceneManager.triggerLineClearEffects(
        clearResult.clearedCells,
        this.flood.visualWaterRows,
        clearResult.count
      );
      this.#triggerStagePulse('clear');
      this.sound.playLineClear(clearResult.count, this.comboStreak);

      if (drainRes.levelCleared) {
        this.#showBanner('SU KURUDU · BÖLÜM GEÇİLDİ!', true);
        this.#spawnPopup('SU KURUDU!', 'popup-seal');
        this.levelClearDelayMs = 480;
        this.#updateHud();
        this.#updateSidebar();
        return;
      } else if (this.comboStreak >= 2) {
        this.#showBanner(`COMBO x${this.comboStreak}! -${drainRes.drained}.0 m · +${awarded}`, true);
        this.#spawnPopup(`COMBO x${this.comboStreak}!`, 'popup-combo');
      } else {
        this.#showBanner(`-${drainRes.drained}.0 m TAHLİYE · +${awarded}`, true);
        this.#spawnPopup(`-${drainRes.drained}.0 m SU!`, 'popup-valve');
      }

      if (drainRes.pumpBecameReady) {
        this.#spawnPopup('⚡ POMPA HAZIR!', 'popup-seal');
      }
    } else {
      if (readyFromDrop) {
        this.#spawnPopup('⚡ POMPA HAZIR!', 'popup-seal');
      }
    }

    if (overflow || this.flood.isCrushed(this.grid.getStackHeight())) {
      this.#triggerGameOver();
      return;
    }

    this.#spawnNextPiece();
    this.#updateHud();
    this.#updateSidebar();
  }

  #spawnNextPiece() {
    const candidate = this.nextPiece ?? this.bag.next();
    this.nextPiece = this.bag.next();

    candidate.y = candidate.getSpawnYForCeiling(this.flood.waterLayers);

    if (this.grid.collides(candidate.matrix, candidate.x, candidate.y)) {
      this.activePiece = null;
      this.#renderNextPreview();
      this.#triggerGameOver();
      return;
    }

    this.activePiece = candidate;
    this.dropAccumulatorMs = 0;
    this.lockTimerMs = 0;
    this.lockResets = 0;
    this.sceneManager.triggerSpawnPop();
    this.#renderNextPreview();
  }

  #triggerLevelClear() {
    this.state = GAME_STATES.LEVEL_CLEAR;
    this.activePiece = null;
    this.inputManager.resetHeldKeys();
    this.#clearAllHoldTimers();

    this.sceneManager.triggerFloorSealEffect();
    this.sound.playLevelClear();

    const stars = this.flood.getStars();
    const cleanBonus = stars === 3 ? 350 * this.level : stars === 2 ? 150 * this.level : 0;
    const levelBonus = 400 * this.level + cleanBonus;
    this.#addScore(levelBonus, true);

    const nextCfg = getLevelConfig(this.level + 1);
    this.dom.clearStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    this.dom.clearSub.textContent =
      stars === 3
        ? `Seviye ${this.level} hiç su yükselmeden kurutuldu!`
        : `Seviye ${this.level} başarıyla tahliye edildi!`;
    this.dom.clearBonus.textContent = `+${levelBonus.toLocaleString('tr-TR')}`;
    this.dom.clearNextWater.textContent = `${nextCfg.startWaterLayers} KAT`;

    this.#updateOverlays();
    this.#updateHud();
    this.#updateSidebar();
  }

  #triggerGameOver() {
    this.state = GAME_STATES.GAME_OVER;
    this.activePiece = null;
    this.inputManager.resetHeldKeys();
    this.#clearAllHoldTimers();
    this.sound.playGameOver();

    this.dom.finalScore.textContent = this.score.toLocaleString('tr-TR');
    this.dom.finalBest.textContent = this.bestScore.toLocaleString('tr-TR');
    this.dom.finalLevel.textContent = String(this.level);
    this.dom.finalLines.textContent = String(this.totalLines);

    this.#updateOverlays();
    this.#updateHud();
  }

  #showBanner(text, highlight = false) {
    this.dom.banner.textContent = text;
    this.dom.banner.classList.toggle('is-highlight', highlight);
    this.dom.banner.classList.add('visible');
    this.bannerTimerMs = highlight ? 1500 : 1050;
  }

  #hideBanner() {
    this.dom.banner.classList.remove('visible');
    this.bannerTimerMs = 0;
  }

  #updateOverlays() {
    this.dom.overlayHelp.classList.toggle('visible', this.helpOpen);
    this.dom.overlayMenu.classList.toggle('visible', !this.helpOpen && this.state === GAME_STATES.MENU);
    this.dom.overlayLevelClear.classList.toggle(
      'visible',
      !this.helpOpen && this.state === GAME_STATES.LEVEL_CLEAR
    );
    this.dom.overlayPause.classList.toggle(
      'visible',
      !this.helpOpen && this.state === GAME_STATES.PAUSED
    );
    this.dom.overlayGameOver.classList.toggle(
      'visible',
      !this.helpOpen && this.state === GAME_STATES.GAME_OVER
    );

    const canPause = this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.PAUSED;
    this.dom.btnPause.disabled = !canPause;
    this.dom.btnPause.classList.toggle('is-paused', this.state === GAME_STATES.PAUSED);
    this.dom.btnPause.setAttribute('aria-label', this.state === GAME_STATES.PAUSED ? 'Devam Et' : 'Duraklat');
  }

  #updateHud() {
    this.dom.score.textContent = this.score.toLocaleString('tr-TR');
    this.dom.best.textContent = this.bestScore.toLocaleString('tr-TR');
    this.dom.level.textContent = String(this.level);
    this.dom.waterTop.textContent = String(this.flood.waterLayers);

    const isFrozen = this.flood.isFrozen();
    const isWarning = this.flood.isWarning();
    const showPill = this.state === GAME_STATES.PLAYING && !this.flood.completed && (isFrozen || isWarning);

    if (isFrozen) {
      this.dom.statusPill.textContent = `❄ DONDU (${Math.ceil(this.flood.freezeRemainingSec)}s)`;
    } else {
      this.dom.statusPill.textContent = `SU GELİYOR! ${Math.ceil(this.flood.getSurgeTimeRemaining())}s`;
    }
    this.dom.statusPill.classList.toggle('is-frozen', isFrozen);
    this.dom.statusPill.classList.toggle('visible', showPill);
  }

  #updateSidebar() {
    const layers = this.flood.waterLayers;
    const isFrozen = this.flood.isFrozen();
    const isWarning = this.flood.isWarning();
    const pct = Math.round(this.flood.getSurgeProgress() * 100);

    this.dom.gaugeWaterVal.textContent = String(layers);
    this.dom.gaugeWaterVal.classList.toggle('is-zero', layers === 0);
    this.dom.gaugeWaterVal.classList.toggle('is-urgent', layers > 0 && isWarning);

    this.dom.gaugeSurgeFill.style.height = `${isFrozen ? 100 : pct}%`;
    this.dom.gaugeSurgeFill.classList.toggle('is-warning', isWarning);
    this.dom.gaugeSurgeFill.classList.toggle('is-frozen', isFrozen);

    this.dom.gaugeTimer.classList.toggle('is-warning', isWarning);
    this.dom.gaugeTimer.classList.toggle('is-frozen', isFrozen);
    if (layers === 0) {
      this.dom.gaugeTimer.textContent = '0s';
    } else if (isFrozen) {
      this.dom.gaugeTimer.textContent = `❄${Math.ceil(this.flood.freezeRemainingSec)}s`;
    } else {
      this.dom.gaugeTimer.textContent = `${Math.ceil(this.flood.getSurgeTimeRemaining())}s`;
    }

    const pumpPct = Math.round((this.flood.pumpCharge / PUMP_MAX_CHARGE) * 100);
    const ready = this.flood.isPumpReady() && this.state === GAME_STATES.PLAYING;
    this.dom.pumpFillBg.style.height = `${pumpPct}%`;
    this.dom.btnPump.disabled = !ready;
    this.dom.btnPump.classList.toggle('is-ready', ready);
    this.dom.pumpLabel.textContent = ready ? 'BAS!' : `${pumpPct}%`;
  }

  #updateFps(rawDtMs) {
    this.fpsFrames += 1;
    this.fpsAccumMs += rawDtMs;
    if (this.fpsAccumMs >= 400) {
      const fps = Math.round((this.fpsFrames * 1000) / this.fpsAccumMs);
      this.currentFps = fps;
      this.fpsFrames = 0;
      this.fpsAccumMs = 0;

      if (this.dom.fpsCounter) {
        this.dom.fpsCounter.textContent = `${fps} FPS`;
        this.dom.fpsCounter.classList.toggle('fps-mid', fps >= 30 && fps < 50);
        this.dom.fpsCounter.classList.toggle('fps-low', fps < 30);
      }
    }
  }

  #renderNextPreview() {
    const canvas = this.dom.nextCanvas;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!this.nextPiece) {
      this.dom.nextMeta.textContent = '—';
      this.dom.nextMeta.style.color = '';
      if (this.dom.nextCard) this.dom.nextCard.classList.remove('is-charged');
      return;
    }

    const meta = BLOCK_COLORS[this.nextPiece.colorKey] ?? BLOCK_COLORS.I;
    const charged = this.nextPiece.charged;
    this.dom.nextMeta.textContent = charged ? '★ 2x' : meta.label;
    this.dom.nextMeta.style.color = charged ? '#c96a00' : meta.dark;
    if (this.dom.nextCard) this.dom.nextCard.classList.toggle('is-charged', charged);

    const cells = this.nextPiece.getCells(0, 0);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of cells) {
      minX = Math.min(minX, c.x);
      maxX = Math.max(maxX, c.x);
      minY = Math.min(minY, c.y);
      maxY = Math.max(maxY, c.y);
    }

    const cols = maxX - minX + 1;
    const rows = maxY - minY + 1;
    const tile = 9;
    const gap = 1.5;
    const totalW = cols * tile + (cols - 1) * gap;
    const totalH = rows * tile + (rows - 1) * gap;
    const startX = Math.round((canvas.width - totalW) / 2);
    const startY = Math.round((canvas.height - totalH) / 2);

    for (const c of cells) {
      const px = startX + (c.x - minX) * (tile + gap);
      const py = startY + (c.y - minY) * (tile + gap);

      ctx.fillStyle = meta.cssColor;
      ctx.beginPath();
      ctx.roundRect(px, py, tile, tile, 3);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.beginPath();
      ctx.roundRect(px + 1.2, py + 1.2, tile - 2.4, 2.5, 1.2);
      ctx.fill();

      if (charged) {
        ctx.fillStyle = '#fff9c4';
        ctx.beginPath();
        ctx.arc(px + tile / 2, py + tile / 2 + 0.5, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  #update(dtMs) {
    const dtSec = dtMs / 1000;

    if (this.bannerTimerMs > 0) {
      this.bannerTimerMs -= dtMs;
      if (this.bannerTimerMs <= 0) {
        this.#hideBanner();
      }
    }

    if (this.state === GAME_STATES.PLAYING) {
      const events = this.flood.update(dtSec);

      if (this.flood.completed) {
        this.levelClearDelayMs -= dtMs;
        if (this.levelClearDelayMs <= 0 && this.flood.visualWaterRows <= 0.08) {
          this.#triggerLevelClear();
          return;
        }
        this.#updateHud();
        this.#updateSidebar();
        return;
      }

      if (events.warningTick) {
        this.sound.playWarningTick();
      }

      if (events.waterRose) {
        this.comboStreak = 0;
        this.sound.playWaterRise();
        this.sceneManager.triggerWaterRiseEffect(this.flood.waterLayers);
        this.#triggerStagePulse('surge');
        this.#spawnPopup('+1.0 m SU YÜKSELDİ!', 'popup-alert');

        if (this.activePiece) {
          const minY = this.activePiece.getSpawnYForCeiling(this.flood.waterLayers);
          if (this.activePiece.y < minY) {
            if (!this.grid.collides(this.activePiece.matrix, this.activePiece.x, minY)) {
              this.activePiece.y = minY;
            }
          }
        }

        if (this.flood.isCrushed(this.grid.getStackHeight())) {
          this.#triggerGameOver();
          return;
        }
      }

      this.inputManager.update(dtMs);

      if (this.activePiece) {
        if (this.#isPieceGrounded()) {
          this.dropAccumulatorMs = 0;
          this.lockTimerMs += dtMs;
          if (this.lockTimerMs >= LOCK_DELAY_MS) {
            this.#lockActivePiece(false);
          }
        } else {
          this.lockTimerMs = 0;
          const dropInterval = this.flood.config.dropIntervalMs;
          this.dropAccumulatorMs += dtMs;
          if (this.dropAccumulatorMs >= dropInterval) {
            this.dropAccumulatorMs -= dropInterval;
            this.activePiece.move(0, 1, this.grid);
          }
        }
      }

      this.#updateHud();
      this.#updateSidebar();
    }
  }

  #updateWaterDepthHud() {
    if (!this.dom.waterDepthHud) return;
    const activeVisible =
      this.state === GAME_STATES.PLAYING ||
      this.state === GAME_STATES.PAUSED;

    const proj = this.sceneManager.getWaterHudPosition();
    const show = activeVisible && proj.visible && this.flood.visualWaterRows >= 0.9;

    this.dom.waterDepthHud.classList.toggle('visible', show);
    if (!show) return;

    const isFrozen = this.flood.isFrozen();
    const isWarning = this.flood.isWarning();
    const meters = Math.max(0, this.flood.visualWaterRows).toFixed(1);

    this.dom.waterDepthHud.style.top = `${Math.round(proj.yPx)}px`;
    this.dom.waterDepthHud.classList.toggle('is-frozen', isFrozen);
    this.dom.waterDepthHud.classList.toggle('is-warning', isWarning);

    if (isFrozen) {
      this.dom.waterDepthVal.textContent = `❄ ${meters} m`;
      this.dom.waterDepthSub.textContent = `DONDU · ${Math.ceil(this.flood.freezeRemainingSec)}s`;
    } else if (isWarning) {
      this.dom.waterDepthVal.textContent = `▲ ${meters} m`;
      this.dom.waterDepthSub.textContent = `YÜKSELİYOR · ${Math.ceil(this.flood.getSurgeTimeRemaining())}s`;
    } else {
      this.dom.waterDepthVal.textContent = `${meters} m`;
      this.dom.waterDepthSub.textContent = 'SU SEVİYESİ';
    }
  }

  #loop = (now) => {
    const rawDtMs = Math.max(0, now - this.lastFrameTime);
    const dtMs = Math.min(50, rawDtMs);
    this.lastFrameTime = now;

    this.#updateFps(rawDtMs);
    this.#update(dtMs);

    const ghostCells =
      this.state === GAME_STATES.PLAYING && this.activePiece && !this.flood.completed
        ? this.activePiece.getGhostCells(this.grid)
        : [];

    const lockProgress =
      this.state === GAME_STATES.PLAYING && this.#isPieceGrounded()
        ? Math.min(1, this.lockTimerMs / LOCK_DELAY_MS)
        : 0;

    this.sceneManager.sync(
      this.grid,
      this.activePiece,
      ghostCells,
      this.flood,
      now / 1000,
      dtMs / 1000,
      lockProgress
    );
    this.#updateWaterDepthHud();
    this.sceneManager.render();

    requestAnimationFrame(this.#loop);
  };
}

const game = new ElementaGame();
window.__ELEMENTA__ = game;
