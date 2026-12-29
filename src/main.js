import {
  ELEMENT_META,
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

const BEST_SCORE_STORAGE_KEY = 'elementa_best_score_v1';

class ElementaGame {
  constructor() {
    this.grid = new Grid();
    this.bag = new PieceBag();
    this.chainResolver = new ChainResolver();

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
    this.highlightKeys = new Set();
    this.bannerTimerMs = 0;
    this.activeHoldTimers = new Map();

    this.dom = {
      stageWrapper: document.getElementById('stage-wrapper'),
      canvasContainer: document.getElementById('canvas-container'),
      nextCanvas: document.getElementById('next-canvas'),
      nextMeta: document.getElementById('next-meta'),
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
    this.inputManager.resetHeldKeys();
    this.#clearAllHoldTimers();

    this.score = 0;
    this.lines = 0;
    this.level = 1;
    this.maxChain = 1;
    this.dropAccumulatorMs = 0;
    this.reactionTimerMs = 0;
    this.highlightKeys.clear();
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
    return this.activePiece.move(dx, dy, this.grid);
  }

  tryRotate(direction = 1) {
    if (this.state !== GAME_STATES.PLAYING || !this.activePiece) {
      return false;
    }
    return this.activePiece.rotate(this.grid, direction);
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
    this.#lockActivePiece();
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
    this.#lockActivePiece();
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

  #lockActivePiece() {
    if (!this.activePiece) {
      return;
    }

    const { overflow } = this.grid.lockPiece(this.activePiece);
    this.activePiece = null;
    this.dropAccumulatorMs = 0;
    this.chainResolver.reset();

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
    this.highlightKeys.clear();
    const pending = ElementsEngine.getPendingHighlights(this.grid);
    for (const item of pending) {
      this.highlightKeys.add(`${item.x},${item.y}`);
    }
  }

  #advanceReactionPhase() {
    this.highlightKeys.clear();

    if (ElementsEngine.hasPendingStep(this.grid)) {
      const result = ElementsEngine.runStep(this.grid);
      if (result.happened) {
        this.chainResolver.recordReactionStep(result);

        const removedCount = result.burned.length + result.vaporized.length;
        if (removedCount > 0) {
          const mult = Math.max(1, this.chainResolver.chainCount || 1);
          this.#addScore(removedCount * REACTION_BLOCK_SCORE * mult);
        }

        if (result.vaporized.length > 0 && result.burned.length > 0) {
          this.#showBanner('Buhar & Alev Reaksiyonu!', false);
        } else if (result.vaporized.length > 0) {
          this.#showBanner('Su Ateşi Söndürdü!', false);
        } else if (result.burned.length > 0) {
          this.#showBanner('Ahşap Yandı!', false);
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

    if (isChain) {
      this.#showBanner(`CHAIN x${multiplier}! +${awarded}`, true);
    } else if (count >= 4) {
      this.#showBanner(`ELEMENTA x4! +${awarded}`, true);
    } else {
      this.#showBanner(`${count} Satır! +${awarded}`, false);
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
    this.highlightKeys.clear();
    this.inputManager.resetHeldKeys();
    this.#clearAllHoldTimers();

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
          this.#lockActivePiece();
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
    const dtMs = Math.min(50, Math.max(0, now - this.lastFrameTime));
    this.lastFrameTime = now;

    this.#update(dtMs);

    const ghostCells =
      this.state === GAME_STATES.PLAYING && this.activePiece
        ? this.activePiece.getGhostCells(this.grid)
        : [];

    this.sceneManager.sync(
      this.grid,
      this.activePiece,
      ghostCells,
      this.state === GAME_STATES.REACTION ? this.highlightKeys : null,
      now / 1000
    );
    this.sceneManager.render();

    requestAnimationFrame(this.#loop);
  };
}

const game = new ElementaGame();
window.__ELEMENTA__ = game;
