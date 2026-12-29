import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ELEMENT_META, ELEMENTS, GRID_COLS, GRID_ROWS } from './constants.js';
import { ParticleSystem } from './ParticleSystem.js';

const BLOCK_POOL_SIZE = GRID_COLS * GRID_ROWS + 16;
const GHOST_POOL_SIZE = 8;
const FX_POOL_SIZE = 48;

export class SceneManager {
  constructor(container) {
    this.container = container;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d1218);

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 120);
    this.baseCamPos = new THREE.Vector3(0, 0.75, 28);
    this.shakeIntensity = 0;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.container.appendChild(this.renderer.domElement);

    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);

    this.blockGeometry = new RoundedBoxGeometry(0.92, 0.92, 0.92, 3, 0.11);
    this.ghostGeometry = new RoundedBoxGeometry(0.9, 0.9, 0.9, 2, 0.1);

    this.materials = {};
    this.burnTelegraphMat = null;
    this.vaporizeTelegraphMat = null;
    this.highlightMaterials = {};
    this.ghostMaterials = {};

    this.#initMaterials();
    this.#initLights();
    this.#buildBoardFrame();

    this.blockPool = [];
    this.ghostPool = [];
    this.fxPool = [];
    this.activeFx = [];
    this.#initMeshPools();

    this.particles = new ParticleSystem(this.boardGroup);

    // Visual tween state keyed by Grid cell.id -> { vx, vy, squash }
    this.cellVisuals = new Map();
    this.ambientTimer = 0;

    this.resize();
  }

  #initMaterials() {
    for (const key of Object.values(ELEMENTS)) {
      const meta = ELEMENT_META[key];

      const isFire = key === ELEMENTS.FIRE;
      const isWater = key === ELEMENTS.WATER;

      this.materials[key] = new THREE.MeshStandardMaterial({
        color: meta.color,
        emissive: isFire ? new THREE.Color(0xc8300c) : isWater ? new THREE.Color(0x0b3a63) : new THREE.Color(0x000000),
        emissiveIntensity: isFire ? 0.28 : isWater ? 0.14 : 0,
        roughness: meta.roughness,
        metalness: meta.metalness,
        transparent: isWater,
        opacity: isWater ? 0.9 : 1.0,
      });

      this.highlightMaterials[key] = new THREE.MeshStandardMaterial({
        color: new THREE.Color(meta.highlight),
        emissive: new THREE.Color(meta.color),
        emissiveIntensity: 0.45,
        roughness: Math.max(0.15, meta.roughness - 0.15),
        metalness: meta.metalness,
      });

      this.ghostMaterials[key] = new THREE.MeshStandardMaterial({
        color: meta.color,
        emissive: new THREE.Color(meta.color),
        emissiveIntensity: 0.18,
        transparent: true,
        opacity: 0.28,
        roughness: 0.3,
        metalness: 0.0,
        depthWrite: false,
      });
    }

    this.burnTelegraphMat = new THREE.MeshStandardMaterial({
      color: 0x5c2614,
      emissive: new THREE.Color(0xff521b),
      emissiveIntensity: 0.85,
      roughness: 0.5,
      metalness: 0.05,
    });

    this.vaporizeTelegraphMat = new THREE.MeshStandardMaterial({
      color: 0xdff6ff,
      emissive: new THREE.Color(0x7fd8ff),
      emissiveIntensity: 0.8,
      roughness: 0.2,
      metalness: 0.05,
    });
  }

  #initLights() {
    const hemiLight = new THREE.HemisphereLight(0xdce8f7, 0x1a222d, 0.95);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff6eb, 1.35);
    keyLight.position.set(8, 16, 18);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7fb4e8, 0.55);
    rimLight.position.set(-10, -6, 12);
    this.scene.add(rimLight);
  }

  #buildBoardFrame() {
    const backplateGeo = new THREE.BoxGeometry(GRID_COLS + 0.16, GRID_ROWS + 0.16, 0.2);
    const backplateMat = new THREE.MeshStandardMaterial({
      color: 0x111720,
      roughness: 0.9,
      metalness: 0.1,
    });
    const backplate = new THREE.Mesh(backplateGeo, backplateMat);
    backplate.position.set(0, 0, -0.62);
    this.boardGroup.add(backplate);

    const cellGeo = new THREE.PlaneGeometry(0.9, 0.9);
    const cellMatA = new THREE.MeshBasicMaterial({ color: 0x17202b });
    const cellMatB = new THREE.MeshBasicMaterial({ color: 0x151d28 });

    for (let y = 0; y < GRID_ROWS; y++) {
      for (let x = 0; x < GRID_COLS; x++) {
        const tile = new THREE.Mesh(cellGeo, (x + y) % 2 === 0 ? cellMatA : cellMatB);
        const pos = this.gridToWorld(x, y, -0.5);
        tile.position.set(pos.x, pos.y, pos.z);
        this.boardGroup.add(tile);
      }
    }

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x2a3645,
      roughness: 0.52,
      metalness: 0.42,
    });

    const railThickness = 0.34;
    const railDepth = 1.24;

    const sideGeo = new RoundedBoxGeometry(
      railThickness,
      GRID_ROWS + railThickness * 2,
      railDepth,
      2,
      0.06
    );
    const leftRail = new THREE.Mesh(sideGeo, frameMat);
    leftRail.position.set(-(GRID_COLS / 2 + railThickness / 2), 0, -0.04);
    this.boardGroup.add(leftRail);

    const rightRail = new THREE.Mesh(sideGeo, frameMat);
    rightRail.position.set(GRID_COLS / 2 + railThickness / 2, 0, -0.04);
    this.boardGroup.add(rightRail);

    const bottomGeo = new RoundedBoxGeometry(
      GRID_COLS + railThickness * 2,
      railThickness,
      railDepth,
      2,
      0.06
    );
    const bottomRail = new THREE.Mesh(bottomGeo, frameMat);
    bottomRail.position.set(0, -(GRID_ROWS / 2 + railThickness / 2), -0.04);
    this.boardGroup.add(bottomRail);

    const topGeo = new RoundedBoxGeometry(GRID_COLS + railThickness * 2, 0.14, 0.45, 2, 0.04);
    const topMat = new THREE.MeshStandardMaterial({
      color: 0x4b5c72,
      roughness: 0.45,
      metalness: 0.45,
    });
    const topRail = new THREE.Mesh(topGeo, topMat);
    topRail.position.set(0, GRID_ROWS / 2 + 0.1, -0.28);
    this.boardGroup.add(topRail);
  }

  #initMeshPools() {
    for (let i = 0; i < BLOCK_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(this.blockGeometry, this.materials[ELEMENTS.STONE]);
      mesh.visible = false;
      this.boardGroup.add(mesh);
      this.blockPool.push(mesh);
    }

    for (let i = 0; i < GHOST_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(this.ghostGeometry, this.ghostMaterials[ELEMENTS.STONE]);
      mesh.visible = false;
      this.boardGroup.add(mesh);
      this.ghostPool.push(mesh);
    }

    for (let i = 0; i < FX_POOL_SIZE; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0,
        roughness: 0.4,
        metalness: 0.1,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.blockGeometry, mat);
      mesh.visible = false;
      this.boardGroup.add(mesh);
      this.fxPool.push(mesh);
    }
  }

  gridToWorld(x, y, z = 0) {
    return {
      x: x - (GRID_COLS - 1) / 2,
      y: (GRID_ROWS - 1) / 2 - y,
      z,
    };
  }

  addScreenShake(amount) {
    this.shakeIntensity = Math.min(0.45, Math.max(this.shakeIntensity, amount));
  }

  #spawnExitBlock(x, y, element, kind) {
    const mesh = this.fxPool.find((m) => !m.visible);
    if (!mesh) return;

    const pos = this.gridToWorld(x, y, 0.05);
    const meta = ELEMENT_META[element] ?? ELEMENT_META[ELEMENTS.STONE];

    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.rotation.set(0, 0, 0);
    mesh.scale.set(1, 1, 1);

    if (kind === 'BURN') {
      mesh.material.color.setHex(0x4a2312);
      mesh.material.emissive.setHex(0xff5e1a);
      mesh.material.emissiveIntensity = 1.05;
    } else if (kind === 'VAPORIZE') {
      mesh.material.color.setHex(0xe8f9ff);
      mesh.material.emissive.setHex(0x8be2ff);
      mesh.material.emissiveIntensity = 0.9;
    } else {
      mesh.material.color.setHex(meta.color);
      mesh.material.emissive.setHex(0xffffff);
      mesh.material.emissiveIntensity = 0.65;
    }
    mesh.material.opacity = 1;
    mesh.visible = true;

    this.activeFx.push({
      mesh,
      kind,
      age: 0,
      duration: kind === 'BURN' ? 0.34 : kind === 'VAPORIZE' ? 0.28 : 0.3,
      spinX: (Math.random() - 0.5) * 6,
      spinY: (Math.random() - 0.5) * 6,
      vx: (Math.random() - 0.5) * 1.4,
      vy: kind === 'BURN' ? 0.7 : kind === 'CLEAR' ? 1.2 : 0.4,
      vz: kind === 'CLEAR' ? 3.2 : 0.6,
    });
  }

  triggerLockEffect(lockedCells, isHardDrop = false) {
    let hasStone = false;
    let hasWater = false;

    for (const cell of lockedCells) {
      const pos = this.gridToWorld(cell.x, cell.y, 0);
      this.cellVisuals.set(cell.id, {
        vx: pos.x,
        vy: pos.y,
        squash: isHardDrop ? 0.24 : 0.14,
      });

      if (cell.element === ELEMENTS.STONE) {
        hasStone = true;
        if (isHardDrop) {
          this.particles.emitStoneDust(pos.x, pos.y);
        }
      } else if (cell.element === ELEMENTS.WATER) {
        hasWater = true;
        if (isHardDrop) {
          this.particles.emitWaterSplash(pos.x, pos.y);
        }
      }
    }

    if (isHardDrop) {
      this.addScreenShake(hasStone ? 0.2 : 0.12);
    } else if (hasStone) {
      this.addScreenShake(0.06);
    } else if (hasWater) {
      this.addScreenShake(0.04);
    }
  }

  triggerReactionEffects(stepResult) {
    if (!stepResult || !stepResult.happened) return;

    if (stepResult.burned.length > 0) {
      for (const item of stepResult.burned) {
        const pos = this.gridToWorld(item.x, item.y, 0.1);
        this.particles.emitBurn(pos.x, pos.y);
        this.#spawnExitBlock(item.x, item.y, item.element, 'BURN');
        this.cellVisuals.delete(item.id);
      }
      this.addScreenShake(Math.min(0.24, 0.08 + stepResult.burned.length * 0.03));
    }

    if (stepResult.vaporized.length > 0) {
      for (const item of stepResult.vaporized) {
        const pos = this.gridToWorld(item.x, item.y, 0.15);
        this.particles.emitSteam(pos.x, pos.y);
        this.#spawnExitBlock(item.x, item.y, item.element, 'VAPORIZE');
        this.cellVisuals.delete(item.id);
      }
      this.addScreenShake(Math.min(0.22, 0.09 + stepResult.vaporized.length * 0.025));
    }

    if (stepResult.moved.length > 0) {
      let stoneMoved = false;
      for (const item of stepResult.moved) {
        const fromPos = this.gridToWorld(item.from.x, item.from.y, 0);
        const toPos = this.gridToWorld(item.to.x, item.to.y, 0);

        const existing = this.cellVisuals.get(item.id);
        this.cellVisuals.set(item.id, {
          vx: existing ? existing.vx : fromPos.x,
          vy: existing ? existing.vy : fromPos.y,
          squash: item.element === ELEMENTS.STONE ? 0.22 : 0.16,
        });

        if (item.element === ELEMENTS.STONE) {
          stoneMoved = true;
          this.particles.emitStoneDust(toPos.x, toPos.y);
        } else if (item.element === ELEMENTS.WATER) {
          this.particles.emitWaterSplash(toPos.x, toPos.y);
        }
      }

      if (stoneMoved) {
        this.addScreenShake(0.14);
      }
    }
  }

  triggerLineClearEffects(clearedCells, isChain = false) {
    for (const item of clearedCells) {
      const pos = this.gridToWorld(item.x, item.y, 0.15);
      const meta = ELEMENT_META[item.element] ?? ELEMENT_META[ELEMENTS.STONE];
      this.particles.emitLineClear(pos.x, pos.y, meta.color, isChain);
      this.#spawnExitBlock(item.x, item.y, item.element, 'CLEAR');
      this.cellVisuals.delete(item.id);
    }
    this.addScreenShake(isChain ? 0.32 : 0.2);
  }

  resetEffects() {
    this.cellVisuals.clear();
    this.particles.clear();
    this.shakeIntensity = 0;
    for (const fx of this.activeFx) {
      fx.mesh.visible = false;
    }
    this.activeFx = [];
  }

  resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);

    // Fit full 10x20 board + frame tightly inside the 9:16 portrait viewport
    const boardHeight = GRID_ROWS + 1.45;
    const boardWidth = GRID_COLS + 1.35;
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const distForHeight = boardHeight / (2 * Math.tan(vFovRad / 2));
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * this.camera.aspect);
    const distForWidth = boardWidth / (2 * Math.tan(hFovRad / 2));

    const zDist = Math.max(distForHeight, distForWidth, 24);
    this.baseCamPos.set(0, 0.75, zDist);
    this.camera.position.copy(this.baseCamPos);
    this.camera.lookAt(0, -0.1, 0);
  }

  #updateExitFx(dtSec) {
    for (let i = this.activeFx.length - 1; i >= 0; i--) {
      const fx = this.activeFx[i];
      fx.age += dtSec;
      const t = Math.min(1, fx.age / fx.duration);

      if (t >= 1) {
        fx.mesh.visible = false;
        this.activeFx.splice(i, 1);
        continue;
      }

      const inv = 1 - t;
      fx.mesh.position.x += fx.vx * dtSec;
      fx.mesh.position.y += fx.vy * dtSec;
      fx.mesh.position.z += fx.vz * dtSec;

      if (fx.kind === 'BURN') {
        const s = Math.max(0.05, 1 - t * 0.92);
        fx.mesh.scale.set(s, s * (1 - t * 0.2), s);
        fx.mesh.rotation.z += fx.spinX * 0.5 * dtSec;
        fx.mesh.material.emissiveIntensity = 1.15 * inv;
        fx.mesh.material.opacity = inv;
      } else if (fx.kind === 'VAPORIZE') {
        const s = 1 + t * 0.35;
        fx.mesh.scale.set(s, s, s);
        fx.mesh.material.opacity = inv * inv;
      } else {
        const s = t < 0.25 ? 1 + t * 0.6 : Math.max(0.05, (1 - (t - 0.25) / 0.75) * 1.15);
        fx.mesh.scale.set(s, s, s);
        fx.mesh.rotation.x += fx.spinX * dtSec;
        fx.mesh.rotation.y += fx.spinY * dtSec;
        fx.mesh.material.opacity = inv;
      }
    }
  }

  sync(grid, activePiece, ghostCells = [], highlightMap = null, elapsedSec = 0, dtSec = 0.016) {
    // 0. Update particles, exit FX, ambient material pulse, and camera shake
    this.particles.update(dtSec);
    this.#updateExitFx(dtSec);

    // Subtle animated fire glow & water shimmer
    this.materials[ELEMENTS.FIRE].emissiveIntensity = 0.24 + 0.14 * Math.sin(elapsedSec * 7.5);
    this.materials[ELEMENTS.WATER].emissiveIntensity = 0.1 + 0.08 * Math.sin(elapsedSec * 4.2);

    if (this.shakeIntensity > 0.002) {
      const ox = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      const oy = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      this.camera.position.set(this.baseCamPos.x + ox, this.baseCamPos.y + oy, this.baseCamPos.z);
      this.shakeIntensity *= Math.pow(0.82, dtSec * 60);
    } else {
      this.shakeIntensity = 0;
      this.camera.position.copy(this.baseCamPos);
    }

    // Track live cell IDs to prune removed visuals
    const liveIds = new Set();
    const lerpAlpha = 1 - Math.exp(-18 * dtSec);
    const squashDecay = Math.exp(-14 * dtSec);

    this.ambientTimer += dtSec;
    const emitAmbientNow = this.ambientTimer >= 0.16;
    if (emitAmbientNow) {
      this.ambientTimer = 0;
    }

    let blockIdx = 0;

    // 1. Render locked grid cells with smooth position tweening & squash-stretch
    for (let y = 0; y < grid.rows; y++) {
      for (let x = 0; x < grid.cols; x++) {
        const cell = grid.cells[y][x];
        if (!cell) continue;
        if (blockIdx >= this.blockPool.length) break;

        liveIds.add(cell.id);
        const target = this.gridToWorld(x, y, 0);
        let vis = this.cellVisuals.get(cell.id);
        if (!vis) {
          vis = { vx: target.x, vy: target.y, squash: 0 };
          this.cellVisuals.set(cell.id, vis);
        } else {
          vis.vx += (target.x - vis.vx) * lerpAlpha;
          vis.vy += (target.y - vis.vy) * lerpAlpha;
          if (Math.abs(target.x - vis.vx) < 0.005) vis.vx = target.x;
          if (Math.abs(target.y - vis.vy) < 0.005) vis.vy = target.y;
          vis.squash *= squashDecay;
        }

        // Subtle ambient micro-particles on Fire & Water cubes
        if (emitAmbientNow) {
          if (cell.element === ELEMENTS.FIRE && Math.random() < 0.16) {
            this.particles.emitAmbientEmber(vis.vx, vis.vy);
          } else if (cell.element === ELEMENTS.WATER && Math.random() < 0.07) {
            this.particles.emitAmbientBubble(vis.vx, vis.vy);
          }
        }

        const mesh = this.blockPool[blockIdx++];
        const highlightKind = highlightMap ? highlightMap.get(`${x},${y}`) : null;

        let jitterX = 0;
        let jitterY = 0;
        let sx = 1 + vis.squash * 0.65;
        let sy = 1 - vis.squash * 0.85;
        let sz = 1 + vis.squash * 0.45;

        if (highlightKind === 'BURN') {
          mesh.material = this.burnTelegraphMat;
          jitterX = Math.sin(elapsedSec * 52 + x) * 0.05;
          jitterY = Math.cos(elapsedSec * 48 + y) * 0.04;
          const pulse = 0.96 + 0.08 * Math.sin(elapsedSec * 24);
          sx *= pulse;
          sy *= pulse;
          sz *= pulse;
        } else if (highlightKind === 'VAPORIZE') {
          mesh.material = this.vaporizeTelegraphMat;
          jitterX = Math.sin(elapsedSec * 65 + y) * 0.06;
          const pulse = 1.0 + 0.09 * Math.sin(elapsedSec * 28);
          sx *= pulse;
          sy *= pulse;
          sz *= pulse;
        } else if (highlightKind === 'FALL' || highlightKind === 'FLOW') {
          mesh.material = this.highlightMaterials[cell.element];
          const pulse = 0.95 + 0.06 * Math.sin(elapsedSec * 18);
          sx *= pulse;
          sy *= pulse;
          sz *= pulse;
        } else {
          mesh.material = this.materials[cell.element];
          if (cell.element === ELEMENTS.WATER) {
            const wave = 0.025 * Math.sin(elapsedSec * 4.5 + x * 0.9 + y * 0.5);
            sx += wave;
            sy -= wave;
          }
        }

        mesh.position.set(vis.vx + jitterX, vis.vy + jitterY, 0);
        mesh.scale.set(sx, sy, sz);
        mesh.visible = true;
      }
    }

    // Prune stale cell visuals
    for (const id of this.cellVisuals.keys()) {
      if (!liveIds.has(id)) {
        this.cellVisuals.delete(id);
      }
    }

    // 2. Render active falling piece
    const activeCoordSet = new Set();
    if (activePiece) {
      for (const cell of activePiece.getCells()) {
        activeCoordSet.add(`${cell.x},${cell.y}`);
        if (cell.y < 0 || cell.y >= GRID_ROWS || cell.x < 0 || cell.x >= GRID_COLS) {
          continue;
        }
        if (blockIdx >= this.blockPool.length) break;

        const mesh = this.blockPool[blockIdx++];
        const pos = this.gridToWorld(cell.x, cell.y, 0.03);
        mesh.position.set(pos.x, pos.y, pos.z);
        mesh.material = this.materials[cell.element];
        mesh.scale.set(1, 1, 1);
        mesh.visible = true;
      }
    }

    for (let i = blockIdx; i < this.blockPool.length; i++) {
      this.blockPool[i].visible = false;
    }

    // 3. Render ghost piece preview
    let ghostIdx = 0;
    if (activePiece && ghostCells && ghostCells.length > 0) {
      for (const cell of ghostCells) {
        if (cell.y < 0 || cell.y >= GRID_ROWS || cell.x < 0 || cell.x >= GRID_COLS) {
          continue;
        }
        if (activeCoordSet.has(`${cell.x},${cell.y}`)) continue;
        if (ghostIdx >= this.ghostPool.length) break;

        const mesh = this.ghostPool[ghostIdx++];
        const pos = this.gridToWorld(cell.x, cell.y, -0.02);
        mesh.position.set(pos.x, pos.y, pos.z);
        mesh.material = this.ghostMaterials[cell.element];
        mesh.visible = true;
      }
    }

    for (let i = ghostIdx; i < this.ghostPool.length; i++) {
      this.ghostPool[i].visible = false;
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.particles.dispose();
    this.blockGeometry.dispose();
    this.ghostGeometry.dispose();
    this.burnTelegraphMat.dispose();
    this.vaporizeTelegraphMat.dispose();
    for (const mat of Object.values(this.materials)) mat.dispose();
    for (const mat of Object.values(this.highlightMaterials)) mat.dispose();
    for (const mat of Object.values(this.ghostMaterials)) mat.dispose();
    for (const mesh of this.fxPool) mesh.material.dispose();
    this.renderer.dispose();
  }
}
