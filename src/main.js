import {
  ELEMENT_META,
  ELEMENTS,
  GAME_STATES,
  HARD_DROP_SCORE,
  LINE_CLEAR_SCORES,
  LINES_PER_LEVEL,
  REACTION_BLOCK_SCORE,
  REACTION_DELAY_MS,
  SOFT_DROP_SCORE,
  getDropIntervalMs,
} from './game/constants.js';
import { ChainResolver, ElementsEngine } from './game/Elements.js';
import { Grid } from './game/Grid.js';
import { InputManager } from './game/InputManager.js';
import { PieceBag } from './game/Piece.js';
import { SceneManager } from './game/SceneManager.js';
import { SoundManager } from './game/SoundManager.js';

const BEST_SCORE_STORAGE_KEY = 'elementa_best_score_v1';

class ElementaGame {
  constructor() {
    this.grid = new Grid();
    this.bag = new PieceBag();
    this.chainResolver = new ChainResolver();
    this.sound = new SoundManager();

    this.state = GAME_STATES.MENU;
    this.prePauseState = null;
    this.helpOpen = false;
    this.helpPausedGame = false;

    this.activePiece = null;
    this.nextPiece = null;

    this.score = 0;
    this.bestScore = this.#loadBestScore();
    this.lines = 0;
    this.level = 1;
    this.maxChain = 1;

    this.dropAccumulatorMs = 0;
    this.reactionTimerMs = 0;
    this.highlightMap = new Map();
    this.bannerTimerMs = 0;
    this.activeHoldTimers = new Map();

    // Rolling FPS tracker (updates DOM every ~400ms for negligible overhead)
    this.fpsFrames = 0;
    this.fpsAccumMs = 0;
    this.currentFps = 0;

    this.dom = {
      stageWrapper: document.getElementById('stage-wrapper'),
      canvasContainer: document.getElementById('canvas-container'),
      nextCanvas: document.getElementById('next-canvas'),
      nextMeta: document.getElementById('next-meta'),
      fpsCounter: document.getElementById('fps-counter'),
      popupLayer: document.getElementById('popup-layer'),
      score: document.getElementById('hud-score'),
      best: document.getElementById('hud-best'),
      level: document.getElementById('hud-level'),
      lines: document.getElementById('hud-lines'),
      phasePill: document.getElementById('hud-phase-pill'),
      phase: document.getElementById('hud-phase'),
      chain: document.getElementById('hud-chain'),
      banner: document.getElementById('event-banner'),
      overlayMenu: document.getElementById('overlay-menu'),
      overlayPause: document.getElementById('overlay-pause'),
      overlayHelp: document.getElementById('overlay-help'),
      overlayGameOver: document.getElementById('overlay-gameover'),
      finalScore: document.getElementById('final-score'),
      finalBest: document.getElementById('final-best'),
      finalLines: document.getElementById('final-lines'),
      finalChain: document.getElementById('final-chain'),
      btnStart: document.getElementById('btn-start'),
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
      fn();
      if (!repeatable) return;

      this.#clearHoldTimer(el);
      const delayId = setTimeout(() => {
        const repeatId = setInterval(fn, repeatIntervalMs);
        this.activeHoldTimers.set(el, { delayId, repeatId });
      }, 170);
      this.activeHoldTimers.set(el, { delayId, repeatId: null });
    });

    const stop = () => this.#clearHoldTimer(el);
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
    el.addEventListener('pointerleave', stop);
  }

  #bindButtons() {
    this.dom.btnStart.addEventListener('click', () => this.startNewGame());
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
      // Ignore storage errors in restricted contexts
    }
  }

  openHelp() {
    if (this.helpOpen) return;
    this.helpOpen = true;
    this.helpPausedGame = false;

    if (this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.REACTION) {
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
    this.helpOpen = false;
    this.helpPausedGame = false;
    this.grid.reset();
    this.bag.reset();
    this.chainResolver.reset();
    this.sceneManager.resetEffects();
    this.inputManager.resetHeldKeys();
    this.#clearAllHoldTimers();

    this.score = 0;
    this.lines = 0;
    this.level = 1;
    this.maxChain = 1;
    this.dropAccumulatorMs = 0;
    this.reactionTimerMs = 0;
    this.highlightMap.clear();
    this.#hideBanner();

    this.nextPiece = this.bag.next();
    this.state = GAME_STATES.PLAYING;
    this.#spawnNextPiece();
    this.#updateOverlays();
    this.#updateHud();
  }

  togglePause() {
    if (this.helpOpen) {
      this.closeHelp();
      return;
    }

    if (this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.REACTION) {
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

  tryMove(dx, dy) {
    if (this.state !== GAME_STATES.PLAYING || !this.activePiece) {
      return false;
    }
    const moved = this.activePiece.move(dx, dy, this.grid);
    if (moved && dx !== 0) {
      this.sound.playMove();
    }
    return moved;
  }

  tryRotate(direction = 1) {
    if (this.state !== GAME_STATES.PLAYING || !this.activePiece) {
      return false;
    }
    const rotated = this.activePiece.rotate(this.grid, direction);
    if (rotated) {
      this.sound.playRotate();
    }
    return rotated;
  }

  trySoftDrop() {
    if (this.state !== GAME_STATES.PLAYING || !this.activePiece) {
      return false;
    }
    if (this.activePiece.move(0, 1, this.grid)) {
      this.#addScore(SOFT_DROP_SCORE);
      this.dropAccumulatorMs = 0;
      this.#updateHud();
      return true;
    }
    this.#lockActivePiece(false);
    return false;
  }

  tryHardDrop() {
    if (this.state !== GAME_STATES.PLAYING || !this.activePiece) {
      return;
    }
    const distance = this.activePiece.hardDrop(this.grid);
    if (distance > 0) {
      this.#addScore(distance * HARD_DROP_SCORE);
    }
    this.#lockActivePiece(true);
  }

  #addScore(points) {
    if (points <= 0) {
      return;
    }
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
    if (!this.activePiece) {
      return;
    }

    const { lockedCells, overflow } = this.grid.lockPiece(this.activePiece);
    this.activePiece = null;
    this.dropAccumulatorMs = 0;
    this.chainResolver.reset();

    const hasStone = lockedCells.some((c) => c.element === ELEMENTS.STONE);
    this.sceneManager.triggerLockEffect(lockedCells, isHardDrop);
    this.sound.playDrop(isHardDrop || hasStone);

    if (overflow) {
      this.#triggerGameOver();
      return;
    }

    if (ElementsEngine.hasPendingStep(this.grid)) {
      this.#enterReactionWait();
      return;
    }

    if (this.grid.findFullRows().length > 0) {
      this.#resolveLineClears();
      if (ElementsEngine.hasPendingStep(this.grid) || this.grid.findFullRows().length > 0) {
        this.#enterReactionWait();
        return;
      }
    }

    this.#spawnNextPiece();
    this.#updateHud();
  }

  #enterReactionWait() {
    this.state = GAME_STATES.REACTION;
    this.reactionTimerMs = REACTION_DELAY_MS;
    this.#refreshHighlights();
    this.#updateHud();
  }

  #refreshHighlights() {
    this.highlightMap.clear();
    const pending = ElementsEngine.getPendingHighlights(this.grid);
    for (const item of pending) {
      this.highlightMap.set(`${item.x},${item.y}`, item.kind);
    }
  }

  #advanceReactionPhase() {
    this.highlightMap.clear();

    if (ElementsEngine.hasPendingStep(this.grid)) {
      const result = ElementsEngine.runStep(this.grid);
      if (result.happened) {
        this.chainResolver.recordReactionStep(result);
        this.sceneManager.triggerReactionEffects(result);

        const removedCount = result.burned.length + result.vaporized.length;
        if (removedCount > 0) {
          const mult = Math.max(1, this.chainResolver.chainCount || 1);
          this.#addScore(removedCount * REACTION_BLOCK_SCORE * mult);
        }

        if (result.vaporized.length > 0 && result.burned.length > 0) {
          this.sound.playBurn();
          this.sound.playSteam();
          this.#showBanner('Buhar & Alev!', false);
          this.#spawnPopup('BUHAR & ALEV!', 'popup-burn');
        } else if (result.vaporized.length > 0) {
          this.sound.playSteam();
          this.#showBanner('Buharlaştı!', false);
          this.#spawnPopup('BUHARLAŞTI!', 'popup-steam');
        } else if (result.burned.length > 0) {
          this.sound.playBurn();
          this.#showBanner('Ahşap Yandı!', false);
          this.#spawnPopup('YANDI!', 'popup-burn');
        } else if (result.moved.length > 0) {
          const stoneMoved = result.moved.some((m) => m.element === ELEMENTS.STONE);
          const waterMoved = result.moved.some((m) => m.element === ELEMENTS.WATER);
          if (stoneMoved) this.sound.playDrop(true);
          if (waterMoved) this.sound.playWaterFlow();
        }

        if (ElementsEngine.hasPendingStep(this.grid) || this.grid.findFullRows().length > 0) {
          this.#enterReactionWait();
          return;
        }
      }
    }

    if (this.grid.findFullRows().length > 0) {
      this.#resolveLineClears();

      if (ElementsEngine.hasPendingStep(this.grid) || this.grid.findFullRows().length > 0) {
        this.#enterReactionWait();
        return;
      }
    }

    this.state = GAME_STATES.PLAYING;
    this.#spawnNextPiece();
    this.#updateHud();
  }

  #resolveLineClears() {
    const fullRows = this.grid.findFullRows();
    if (fullRows.length === 0) {
      return;
    }

    // Snapshot cells before clearing so visual shatter FX knows exact colors & coords
    const clearedCells = [];
    for (const y of fullRows) {
      for (let x = 0; x < this.grid.cols; x++) {
        const cell = this.grid.cells[y][x];
        if (cell) {
          clearedCells.push({ x, y, element: cell.element, id: cell.id });
        }
      }
    }

    const { count } = this.grid.clearFullRows();
    if (count <= 0) {
      return;
    }

    const { multiplier, isChain } = this.chainResolver.recordLineClear(count);
    const basePoints = LINE_CLEAR_SCORES[count] ?? count * 250;
    const awarded = basePoints * this.level * multiplier;

    this.#addScore(awarded);
    this.lines += count;
    this.level = Math.floor(this.lines / LINES_PER_LEVEL) + 1;
    if (multiplier > this.maxChain) {
      this.maxChain = multiplier;
    }

    this.sceneManager.triggerLineClearEffects(clearedCells, isChain);
    this.sound.playLineClear(multiplier);

    if (isChain) {
      this.#showBanner(`CHAIN x${multiplier}! +${awarded}`, true);
      this.#spawnPopup(`CHAIN x${multiplier}! +${awarded}`, 'popup-chain');
    } else if (count >= 4) {
      this.#showBanner(`ELEMENTA x4! +${awarded}`, true);
      this.#spawnPopup(`ELEMENTA! +${awarded}`, 'popup-chain');
    } else {
      this.#showBanner(`${count} Satır! +${awarded}`, false);
      this.#spawnPopup(`+${awarded}`);
    }

    this.#updateHud();
  }

  #spawnNextPiece() {
    const candidate = this.nextPiece ?? this.bag.next();
    this.nextPiece = this.bag.next();

    if (this.grid.collides(candidate.matrix, candidate.x, candidate.y)) {
      this.activePiece = null;
      this.#renderNextPreview();
      this.#triggerGameOver();
      return;
    }

    this.activePiece = candidate;
    this.dropAccumulatorMs = 0;
    this.#renderNextPreview();
  }

  #triggerGameOver() {
    this.state = GAME_STATES.GAME_OVER;
    this.activePiece = null;
    this.highlightMap.clear();
    this.inputManager.resetHeldKeys();
    this.#clearAllHoldTimers();
    this.sound.playGameOver();

    this.dom.finalScore.textContent = this.score.toLocaleString('tr-TR');
    this.dom.finalBest.textContent = this.bestScore.toLocaleString('tr-TR');
    this.dom.finalLines.textContent = String(this.lines);
    this.dom.finalChain.textContent = `x${this.maxChain}`;

    this.#updateOverlays();
    this.#updateHud();
  }

  #showBanner(text, isChain = false) {
    this.dom.banner.textContent = text;
    this.dom.banner.classList.toggle('is-chain', isChain);
    this.dom.banner.classList.add('visible');
    this.bannerTimerMs = isChain ? 1600 : 1050;
  }

  #hideBanner() {
    this.dom.banner.classList.remove('visible');
    this.bannerTimerMs = 0;
  }

  #updateOverlays() {
    this.dom.overlayHelp.classList.toggle('visible', this.helpOpen);
    this.dom.overlayMenu.classList.toggle('visible', !this.helpOpen && this.state === GAME_STATES.MENU);
    this.dom.overlayPause.classList.toggle(
      'visible',
      !this.helpOpen && this.state === GAME_STATES.PAUSED
    );
    this.dom.overlayGameOver.classList.toggle(
      'visible',
      !this.helpOpen && this.state === GAME_STATES.GAME_OVER
    );

    const activePlay =
      this.state === GAME_STATES.PLAYING ||
      this.state === GAME_STATES.REACTION ||
      this.state === GAME_STATES.PAUSED;

    this.dom.btnPause.disabled = !activePlay;
    this.dom.btnPause.textContent = this.state === GAME_STATES.PAUSED ? '▶' : '⏸';
    this.dom.phasePill.classList.toggle(
      'visible',
      this.state === GAME_STATES.REACTION || (this.chainResolver.chainCount || 1) >= 2
    );
  }

  #updateHud() {
    this.dom.score.textContent = this.score.toLocaleString('tr-TR');
    this.dom.best.textContent = this.bestScore.toLocaleString('tr-TR');
    this.dom.level.textContent = String(this.level);
    this.dom.lines.textContent = String(this.lines);

    const phaseLabels = {
      [GAME_STATES.MENU]: 'Hazır',
      [GAME_STATES.PLAYING]: 'Aktif',
      [GAME_STATES.REACTION]: 'Reaksiyon...',
      [GAME_STATES.PAUSED]: 'Duraklatıldı',
      [GAME_STATES.GAME_OVER]: 'Oyun Bitti',
    };
    this.dom.phase.textContent = phaseLabels[this.state] ?? 'Hazır';
    this.dom.phase.classList.toggle('is-reacting', this.state === GAME_STATES.REACTION);

    const activeChain = Math.max(1, this.chainResolver.chainCount || 1);
    this.dom.chain.textContent = `x${activeChain}`;
    this.dom.chain.classList.toggle('active', activeChain >= 2);
    this.dom.phasePill.classList.toggle(
      'visible',
      this.state === GAME_STATES.REACTION || activeChain >= 2
    );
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

    const meta = ELEMENT_META[this.nextPiece.element];
    this.dom.nextMeta.textContent = meta.label;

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

      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.beginPath();
      ctx.roundRect(px + 1, py + 1, tile - 2, 2.2, 1);
      ctx.fill();
    }
  }

  #update(dtMs) {
    if (this.bannerTimerMs > 0) {
      this.bannerTimerMs -= dtMs;
      if (this.bannerTimerMs <= 0) {
        this.#hideBanner();
      }
    }

    if (this.state === GAME_STATES.PLAYING) {
      this.inputManager.update(dtMs);

      const dropInterval = getDropIntervalMs(this.level);
      this.dropAccumulatorMs += dtMs;
      if (this.dropAccumulatorMs >= dropInterval) {
        this.dropAccumulatorMs -= dropInterval;
        if (this.activePiece && !this.activePiece.move(0, 1, this.grid)) {
          this.#lockActivePiece(false);
        }
      }
    } else if (this.state === GAME_STATES.REACTION) {
      this.reactionTimerMs -= dtMs;
      if (this.reactionTimerMs <= 0) {
        this.#advanceReactionPhase();
      }
    }
  }

  #loop = (now) => {
    const rawDtMs = Math.max(0, now - this.lastFrameTime);
    const dtMs = Math.min(50, rawDtMs);
    this.lastFrameTime = now;

    this.#updateFps(rawDtMs);
    this.#update(dtMs);

    const ghostCells =
      this.state === GAME_STATES.PLAYING && this.activePiece
        ? this.activePiece.getGhostCells(this.grid)
        : [];

    this.sceneManager.sync(
      this.grid,
      this.activePiece,
      ghostCells,
      this.state === GAME_STATES.REACTION ? this.highlightMap : null,
      now / 1000,
      dtMs / 1000
    );
    this.sceneManager.render();

    requestAnimationFrame(this.#loop);
  };
}

const game = new ElementaGame();
window.__ELEMENTA__ = game;
