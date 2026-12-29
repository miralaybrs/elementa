import {
  GAME_STATES,
  HARD_DROP_SCORE,
  LINE_CLEAR_SCORES,
  LOCK_DELAY_MS,
  MAX_LOCK_RESETS,
  METAL_META,
  SOFT_DROP_SCORE,
  getLevelConfig,
} from './game/constants.js';
import { Grid } from './game/Grid.js';
import { HydraulicsEngine } from './game/Hydraulics.js';
import { InputManager } from './game/InputManager.js';
import { PieceBag } from './game/Piece.js';
import { SceneManager } from './game/SceneManager.js';
import { SoundManager } from './game/SoundManager.js';

const BEST_SCORE_STORAGE_KEY = 'elementa_hydraulic_best_v1';

function formatTimer(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
}

class ElementaGame {
  constructor() {
    this.grid = new Grid();
    this.bag = new PieceBag();
    this.hydraulics = new HydraulicsEngine(1);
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

    this.dropAccumulatorMs = 0;
    this.lockTimerMs = 0;
    this.lockResets = 0;
    this.bannerTimerMs = 0;
    this.activeHoldTimers = new Map();

    // Rolling FPS tracker
    this.fpsFrames = 0;
    this.fpsAccumMs = 0;
    this.currentFps = 0;

    this.dom = {
      stageWrapper: document.getElementById('stage-wrapper'),
      canvasContainer: document.getElementById('canvas-container'),
      nextCanvas: document.getElementById('next-canvas'),
      nextMeta: document.getElementById('next-meta'),
      fpsCounter: document.getElementById('fps-counter'),
      surgePill: document.getElementById('surge-pill'),
      popupLayer: document.getElementById('popup-layer'),
      score: document.getElementById('hud-score'),
      best: document.getElementById('hud-best'),
      level: document.getElementById('hud-level'),
      timer: document.getElementById('hud-timer'),
      banner: document.getElementById('event-banner'),
      gaugeBarVal: document.getElementById('gauge-bar-val'),
      gaugePressureFill: document.getElementById('gauge-pressure-fill'),
      gaugeWeightMarker: document.getElementById('gauge-weight-marker'),
      gaugeDir: document.getElementById('gauge-dir'),
      gaugeWeightVal: document.getElementById('gauge-weight-val'),
      overlayMenu: document.getElementById('overlay-menu'),
      overlayLevelClear: document.getElementById('overlay-levelclear'),
      overlayPause: document.getElementById('overlay-pause'),
      overlayHelp: document.getElementById('overlay-help'),
      overlayGameOver: document.getElementById('overlay-gameover'),
      clearStars: document.getElementById('clear-stars'),
      clearSub: document.getElementById('levelclear-sub'),
      clearBonus: document.getElementById('clear-bonus'),
      clearNextBar: document.getElementById('clear-next-bar'),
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

    window.addEventListener('resize', () => this.sceneManager.resize());
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.sceneManager.resize());
      this.resizeObserver.observe(this.dom.canvasContainer);
    }

    this.#updateOverlays();
    this.#updateHud();
    this.#updateGauge();
    this.#renderNextPreview();

    this.lastFrameTime = performance.now();
    requestAnimationFrame(this.#loop);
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
    this.dom.btnStart.addEventListener('click', () => this.startNewGame());
    this.dom.btnNextLevel.addEventListener('click', () => this.startNextLevel());
    this.dom.btnResume.addEventListener('click', () => this.togglePause());
    this.dom.btnPauseRestart.addEventListener('click', () => this.startNewGame());
    this.dom.btnRestart.addEventListener('click', () => this.startNewGame());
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

    this.#bindTouchAction(this.dom.touchLeft, () => this.tryMove(-1, 0), true, 62);
    this.#bindTouchAction(this.dom.touchRight, () => this.tryMove(1, 0), true, 62);
    this.#bindTouchAction(this.dom.touchRotate, () => this.tryRotate(1), false);
    this.#bindTouchAction(this.dom.touchDown, () => this.trySoftDrop(), true, 48);
    this.#bindTouchAction(this.dom.touchDrop, () => this.tryHardDrop(), false);
  }

  #updateMuteButton() {
    const muted = this.sound.isMuted();
    this.dom.btnMute.textContent = muted ? '🔇' : '🔊';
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
    this.#startLevel(1);
  }

  startNextLevel() {
    this.#startLevel(this.level + 1);
  }

  #startLevel(levelNumber) {
    this.helpOpen = false;
    this.helpPausedGame = false;
    this.level = levelNumber;

    this.grid.reset();
    this.hydraulics.configureLevel(this.level);
    this.bag.reset(this.level);
    this.sceneManager.resetEffects();
    this.inputManager.resetHeldKeys();
    this.#clearAllHoldTimers();

    this.dropAccumulatorMs = 0;
    this.#hideBanner();

    this.nextPiece = this.bag.next();
    this.state = GAME_STATES.PLAYING;
    this.#spawnNextPiece();
    this.#updateOverlays();
    this.#updateHud();
    this.#updateGauge();
    this.#showBanner(`Seviye ${this.level} · ${this.hydraulics.startPressure} BAR`, true);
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
      // Piece slid off an edge over a gap — immediately resume falling
      this.lockTimerMs = 0;
      return;
    }
    if ((wasGrounded || nowGrounded) && this.lockResets < MAX_LOCK_RESETS) {
      this.lockTimerMs = 0;
      this.lockResets += 1;
    }
  }

  tryMove(dx, dy) {
    if (this.state !== GAME_STATES.PLAYING || !this.activePiece || this.hydraulics.finishing) {
      return false;
    }
    const wasGrounded = this.#isPieceGrounded();
    const moved = this.activePiece.move(dx, dy, this.grid);
    if (moved && dx !== 0) {
      this.sound.playMove();
      this.#onTuckAction(wasGrounded);
    }
    return moved;
  }

  tryRotate(direction = 1) {
    if (this.state !== GAME_STATES.PLAYING || !this.activePiece || this.hydraulics.finishing) {
      return false;
    }
    const wasGrounded = this.#isPieceGrounded();
    const rotated = this.activePiece.rotate(this.grid, direction);
    if (rotated) {
      this.sound.playRotate();
      this.#onTuckAction(wasGrounded);
    }
    return rotated;
  }

  trySoftDrop() {
    if (this.state !== GAME_STATES.PLAYING || !this.activePiece || this.hydraulics.finishing) {
      return false;
    }
    if (this.activePiece.move(0, 1, this.grid)) {
      this.#addScore(SOFT_DROP_SCORE);
      this.dropAccumulatorMs = 0;
      this.lockTimerMs = 0;
      this.#updateHud();
      return true;
    }
    // Gently speed up lock when pressing Down while grounded, still leaving room for a last slide
    this.lockTimerMs += 110;
    return false;
  }

  tryHardDrop() {
    if (this.state !== GAME_STATES.PLAYING || !this.activePiece || this.hydraulics.finishing) {
      return;
    }
    const distance = this.activePiece.hardDrop(this.grid);
    if (distance > 0) {
      this.#addScore(distance * HARD_DROP_SCORE);
    }
    this.#lockActivePiece(true);
  }

  #addScore(points) {
    if (points <= 0) return;
    this.score += points;
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      this.#saveBestScore(this.bestScore);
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

    const unitWeight = METAL_META[this.activePiece.metal]?.weight ?? 1.6;
    const ceilingGridY = Math.floor(this.hydraulics.waterRows);
    const { lockedCells, overflow } = this.grid.lockPiece(this.activePiece, ceilingGridY);
    this.activePiece = null;
    this.dropAccumulatorMs = 0;
    this.lockTimerMs = 0;
    this.lockResets = 0;

    this.sceneManager.triggerLockEffect(lockedCells, this.hydraulics.waterRows, isHardDrop);
    this.sound.playMetalDrop(unitWeight, isHardDrop);

    // Check full rows first — a clutch line clear right near the ceiling saves the player!
    const clearResult = this.grid.clearFullRows();
    if (clearResult.count > 0) {
      const valve = this.hydraulics.applyLineClear(clearResult.clearedWeight, clearResult.count);
      const basePoints = LINE_CLEAR_SCORES[clearResult.count] ?? clearResult.count * 260;
      const weightBonus = Math.round(clearResult.clearedWeight * 12);
      const awarded = (basePoints + weightBonus) * this.level;

      this.#addScore(awarded);
      this.totalLines += clearResult.count;

      this.sceneManager.triggerValveClearEffects(
        clearResult.clearedCells,
        this.hydraulics.waterRows,
        clearResult.count
      );
      this.sound.playValveVent(clearResult.count);

      if (valve.valveClosed) {
        this.#showBanner('VANA KAPANDI · 0 BAR!', true);
        this.#spawnPopup('0 BAR! SU EZİLİYOR!', 'popup-seal');
        // Stop spawning pieces and let the platform slam all the way to the floor!
        this.#updateHud();
        this.#updateGauge();
        return;
      } else {
        this.#showBanner(`Vana -${valve.reduction} BAR · +${awarded}`, true);
        this.#spawnPopup(`VANA -${valve.reduction} BAR`, 'popup-valve');
      }
    }

    if (overflow || this.hydraulics.isCrushed(this.grid.getStackHeight())) {
      this.#triggerGameOver();
      return;
    }

    this.#spawnNextPiece();
    this.#updateHud();
    this.#updateGauge();
  }

  #spawnNextPiece() {
    const candidate = this.nextPiece ?? this.bag.next();
    this.nextPiece = this.bag.next();

    candidate.y = candidate.getSpawnYForCeiling(this.hydraulics.waterRows);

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
    this.#renderNextPreview();
  }

  #triggerLevelClear() {
    this.state = GAME_STATES.LEVEL_CLEAR;
    this.activePiece = null;
    this.inputManager.resetHeldKeys();
    this.#clearAllHoldTimers();

    this.sceneManager.triggerFloorSealEffect();
    this.sound.playLevelClear();

    const stars = this.hydraulics.getStars();
    const speedBonus = this.hydraulics.overtime
      ? 0
      : Math.round(this.hydraulics.timeRemainingSec * 25 * this.level);
    const levelBonus = 400 * this.level + speedBonus;
    this.#addScore(levelBonus);

    const nextCfg = getLevelConfig(this.level + 1);
    this.dom.clearStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    this.dom.clearSub.textContent = this.hydraulics.overtime
      ? `Seviye ${this.level} aşırı basınçta mühürlendi!`
      : `Seviye ${this.level} hedef sürede mühürlendi!`;
    this.dom.clearBonus.textContent = `+${levelBonus.toLocaleString('tr-TR')}`;
    this.dom.clearNextBar.textContent = `${nextCfg.startPressure} BAR`;

    this.#updateOverlays();
    this.#updateHud();
    this.#updateGauge();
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
    this.dom.btnPause.textContent = this.state === GAME_STATES.PAUSED ? '▶' : '⏸';
  }

  #updateHud() {
    this.dom.score.textContent = this.score.toLocaleString('tr-TR');
    this.dom.best.textContent = this.bestScore.toLocaleString('tr-TR');
    this.dom.level.textContent = String(this.level);

    if (this.hydraulics.finishing || this.hydraulics.completed) {
      this.dom.timer.textContent = '0 BAR';
      this.dom.timer.classList.remove('is-overtime');
    } else if (this.hydraulics.overtime) {
      this.dom.timer.textContent = 'AŞIRI!';
      this.dom.timer.classList.add('is-overtime');
    } else {
      this.dom.timer.textContent = formatTimer(this.hydraulics.timeRemainingSec);
      this.dom.timer.classList.remove('is-overtime');
    }

    const showSurge =
      this.state === GAME_STATES.PLAYING &&
      !this.hydraulics.finishing &&
      (this.hydraulics.surgeActive || this.hydraulics.overtime);
    this.dom.surgePill.textContent = this.hydraulics.surgeActive
      ? `DALGA +${this.hydraulics.config.surgeBonusBar} BAR!`
      : 'AŞIRI BASINÇ!';
    this.dom.surgePill.classList.toggle('visible', showSurge);
  }

  #updateGauge() {
    const totalWeight = this.grid.getTotalWeight();
    const effPressure = this.hydraulics.getEffectivePressure();
    const scaleMax = Math.max(this.hydraulics.startPressure * 1.2, effPressure, totalWeight, 10);

    const pressurePct = Math.min(100, Math.max(0, (effPressure / scaleMax) * 100));
    const weightPct = Math.min(100, Math.max(0, (totalWeight / scaleMax) * 100));
    const dir = this.hydraulics.getBalanceDirection(totalWeight);
    const urgent = this.hydraulics.surgeActive || this.hydraulics.overtime || dir > 0;

    this.dom.gaugeBarVal.textContent = String(Math.ceil(effPressure));
    this.dom.gaugeBarVal.classList.toggle('is-zero', effPressure <= 0);
    this.dom.gaugeBarVal.classList.toggle('is-urgent', effPressure > 0 && urgent);

    this.dom.gaugePressureFill.style.height = `${pressurePct}%`;
    this.dom.gaugePressureFill.classList.toggle('is-urgent', effPressure > 0 && urgent);
    this.dom.gaugePressureFill.classList.toggle('is-safe', effPressure <= 0 || dir < 0);

    this.dom.gaugeWeightMarker.style.bottom = `${weightPct}%`;
    this.dom.gaugeWeightVal.textContent = `${totalWeight.toFixed(totalWeight % 1 === 0 ? 0 : 1)}t`;

    this.dom.gaugeDir.classList.remove('dir-up', 'dir-even', 'dir-down');
    if (effPressure <= 0 || dir < 0) {
      this.dom.gaugeDir.textContent = '▼';
      this.dom.gaugeDir.classList.add('dir-down');
    } else if (dir > 0) {
      this.dom.gaugeDir.textContent = '▲';
      this.dom.gaugeDir.classList.add('dir-up');
    } else {
      this.dom.gaugeDir.textContent = '═';
      this.dom.gaugeDir.classList.add('dir-even');
    }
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
      return;
    }

    const meta = METAL_META[this.nextPiece.metal];
    this.dom.nextMeta.textContent = `${meta.shortLabel} ${meta.weight}t`;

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
      ctx.roundRect(px, py, tile, tile, 2.5);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.beginPath();
      ctx.roundRect(px + 1, py + 1, tile - 2, 2.2, 1);
      ctx.fill();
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
      const totalWeight = this.grid.getTotalWeight();
      const events = this.hydraulics.update(dtSec, totalWeight);

      if (events.overtimeStarted) {
        this.sound.playAlarm();
        this.#spawnPopup('AŞIRI BASINÇ!', 'popup-alert');
      }
      if (events.surgeStarted) {
        this.sound.playAlarm();
        this.#spawnPopup(`DALGA +${this.hydraulics.config.surgeBonusBar} BAR!`, 'popup-alert');
      }
      if (events.levelCompleted) {
        this.#triggerLevelClear();
        return;
      }

      if (!this.hydraulics.finishing) {
        // Check ceiling crush as rising water lifts the stacked metal
        if (this.hydraulics.isCrushed(this.grid.getStackHeight())) {
          this.#triggerGameOver();
          return;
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
            const dropInterval = this.hydraulics.config.dropIntervalMs;
            this.dropAccumulatorMs += dtMs;
            if (this.dropAccumulatorMs >= dropInterval) {
              this.dropAccumulatorMs -= dropInterval;
              this.activePiece.move(0, 1, this.grid);
            }
          }
        }
      }

      this.#updateHud();
      this.#updateGauge();
    }
  }

  #loop = (now) => {
    const rawDtMs = Math.max(0, now - this.lastFrameTime);
    const dtMs = Math.min(50, rawDtMs);
    this.lastFrameTime = now;

    this.#updateFps(rawDtMs);
    this.#update(dtMs);

    const ghostCells =
      this.state === GAME_STATES.PLAYING && this.activePiece && !this.hydraulics.finishing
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
      this.hydraulics,
      now / 1000,
      dtMs / 1000,
      lockProgress
    );
    this.sceneManager.render();

    requestAnimationFrame(this.#loop);
  };
}

const game = new ElementaGame();
window.__ELEMENTA__ = game;
