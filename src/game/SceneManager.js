import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GRID_COLS, GRID_ROWS, METAL_META, METALS } from './constants.js';
import { ParticleSystem } from './ParticleSystem.js';

const BLOCK_POOL_SIZE = GRID_COLS * GRID_ROWS + 16;
const GHOST_POOL_SIZE = 8;
const FX_POOL_SIZE = 48;

export class SceneManager {
  constructor(container) {
    this.container = container;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1118);

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 120);
    this.baseCamPos = new THREE.Vector3(0, 0.7, 28);
    this.shakeIntensity = 0;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.container.appendChild(this.renderer.domElement);

    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);

    this.blockGeometry = new RoundedBoxGeometry(0.92, 0.92, 0.92, 3, 0.1);
    this.ghostGeometry = new RoundedBoxGeometry(0.84, 0.84, 0.84, 2, 0.09);

    this.materials = {};
    this.ghostMaterials = {};
    this.#initMaterials();
    this.#initLights();
    this.#buildBoardFrame();
    this.#buildHydraulicsMeshes();

    this.blockPool = [];
    this.ghostPool = [];
    this.fxPool = [];
    this.activeFx = [];
    this.#initMeshPools();

    this.particles = new ParticleSystem(this.boardGroup);

    // Visual tweening per cell.id -> { gridY, squash }
    this.cellVisuals = new Map();
    this.bubbleTimer = 0;
    this.foamTimer = 0;
    this.currentWaterRows = 0;

    this.resize();
  }

  #initMaterials() {
    for (const key of Object.values(METALS)) {
      const meta = METAL_META[key];

      this.materials[key] = new THREE.MeshStandardMaterial({
        color: meta.color,
        roughness: meta.roughness,
        metalness: meta.metalness,
        emissive: new THREE.Color(key === METALS.IRON ? 0x101720 : 0x000000),
        emissiveIntensity: key === METALS.IRON ? 0.35 : 0,
      });

      this.ghostMaterials[key] = new THREE.MeshStandardMaterial({
        color: meta.color,
        emissive: new THREE.Color(meta.color),
        emissiveIntensity: 0.06,
        transparent: true,
        opacity: 0.11,
        roughness: 0.45,
        metalness: 0.1,
        depthWrite: false,
      });
    }
  }

  #initLights() {
    const hemiLight = new THREE.HemisphereLight(0xe4effc, 0x1a2636, 1.1);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ee, 1.55);
    keyLight.position.set(8, 16, 18);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x6ec3ff, 0.85);
    rimLight.position.set(-10, -8, 12);
    this.scene.add(rimLight);
  }

  #buildBoardFrame() {
    const backplateGeo = new THREE.BoxGeometry(GRID_COLS + 0.16, GRID_ROWS + 0.16, 0.2);
    const backplateMat = new THREE.MeshStandardMaterial({
      color: 0x10161f,
      roughness: 0.88,
      metalness: 0.16,
    });
    const backplate = new THREE.Mesh(backplateGeo, backplateMat);
    backplate.position.set(0, 0, -0.62);
    this.boardGroup.add(backplate);

    const cellGeo = new THREE.PlaneGeometry(0.9, 0.9);
    const cellMatA = new THREE.MeshBasicMaterial({ color: 0x161f2b });
    const cellMatB = new THREE.MeshBasicMaterial({ color: 0x141c27 });

    for (let y = 0; y < GRID_ROWS; y++) {
      for (let x = 0; x < GRID_COLS; x++) {
        const tile = new THREE.Mesh(cellGeo, (x + y) % 2 === 0 ? cellMatA : cellMatB);
        const pos = this.gridToWorld(x, y, 0, -0.5);
        tile.position.set(pos.x, pos.y, pos.z);
        this.boardGroup.add(tile);
      }
    }

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x2d3a4b,
      roughness: 0.44,
      metalness: 0.62,
    });

    const railThickness = 0.36;
    const railDepth = 1.28;

    const sideGeo = new RoundedBoxGeometry(
      railThickness,
      GRID_ROWS + railThickness * 2,
      railDepth,
      2,
      0.06
    );
    const leftRail = new THREE.Mesh(sideGeo, frameMat);
    leftRail.position.set(-(GRID_COLS / 2 + railThickness / 2), 0, -0.02);
    this.boardGroup.add(leftRail);

    const rightRail = new THREE.Mesh(sideGeo, frameMat);
    rightRail.position.set(GRID_COLS / 2 + railThickness / 2, 0, -0.02);
    this.boardGroup.add(rightRail);

    const bottomGeo = new RoundedBoxGeometry(
      GRID_COLS + railThickness * 2,
      railThickness,
      railDepth,
      2,
      0.06
    );
    const bottomRail = new THREE.Mesh(bottomGeo, frameMat);
    bottomRail.position.set(0, -(GRID_ROWS / 2 + railThickness / 2), -0.02);
    this.boardGroup.add(bottomRail);

    // Top ceiling danger rail
    const topGeo = new RoundedBoxGeometry(GRID_COLS + railThickness * 2, 0.22, 0.72, 2, 0.05);
    this.topRailMat = new THREE.MeshStandardMaterial({
      color: 0x55677f,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
      roughness: 0.38,
      metalness: 0.55,
    });
    const topRail = new THREE.Mesh(topGeo, this.topRailMat);
    topRail.position.set(0, GRID_ROWS / 2 + 0.14, 0.02);
    this.boardGroup.add(topRail);
  }

  #buildHydraulicsMeshes() {
    // 1. Pressurized 3D Water Column — strictly below the bottom face of the metal slab
    const waterGeo = new THREE.BoxGeometry(GRID_COLS - 0.08, 1, 0.92);
    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x158ce0,
      emissive: new THREE.Color(0x0c4c85),
      emissiveIntensity: 0.45,
      roughness: 0.16,
      metalness: 0.12,
      transparent: true,
      opacity: 0.78,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    this.waterMesh.position.set(0, -10, -0.06);
    this.boardGroup.add(this.waterMesh);

    // Pressurized foam crest neatly tucked strictly underneath the metal platform slab
    const crestGeo = new THREE.BoxGeometry(GRID_COLS - 0.1, 0.14, 0.94);
    this.waterCrestMat = new THREE.MeshStandardMaterial({
      color: 0x9be9ff,
      emissive: new THREE.Color(0x52c8ff),
      emissiveIntensity: 0.72,
      roughness: 0.18,
      transparent: true,
      opacity: 0.85,
    });
    this.waterCrestMesh = new THREE.Mesh(crestGeo, this.waterCrestMat);
    this.boardGroup.add(this.waterCrestMesh);

    // Animated internal swell/pressure bands rising inside the water column
    const bandGeo = new THREE.PlaneGeometry(GRID_COLS - 0.16, 0.28);
    this.waterBandMat = new THREE.MeshBasicMaterial({
      color: 0x8be2ff,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    });
    this.waterBands = [];
    for (let i = 0; i < 3; i++) {
      const band = new THREE.Mesh(bandGeo, this.waterBandMat);
      band.position.set(0, -10, 0.41);
      band.visible = false;
      this.boardGroup.add(band);
      this.waterBands.push(band);
    }

    // 2. Heavy Moving Metal Platform (Hydraulic Piston Slab)
    this.pistonGroup = new THREE.Group();
    const slabGeo = new RoundedBoxGeometry(GRID_COLS - 0.04, 0.44, 1.18, 2, 0.06);
    const slabMat = new THREE.MeshStandardMaterial({
      color: 0x3f4c5e,
      roughness: 0.35,
      metalness: 0.82,
    });
    const slab = new THREE.Mesh(slabGeo, slabMat);
    this.pistonGroup.add(slab);

    // Front status LED / hydraulic indicator strip across the metal piston
    const stripGeo = new THREE.BoxGeometry(GRID_COLS - 0.45, 0.11, 0.08);
    this.pistonStripMat = new THREE.MeshStandardMaterial({
      color: 0xf6b93b,
      emissive: new THREE.Color(0xf6b93b),
      emissiveIntensity: 0.85,
      roughness: 0.25,
    });
    const strip = new THREE.Mesh(stripGeo, this.pistonStripMat);
    strip.position.set(0, 0, 0.57);
    this.pistonGroup.add(strip);

    // Twin hydraulic guide collars gripping the left/right rails
    const collarGeo = new RoundedBoxGeometry(0.28, 0.56, 1.24, 2, 0.05);
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0x62748b,
      roughness: 0.32,
      metalness: 0.86,
    });
    const leftCollar = new THREE.Mesh(collarGeo, collarMat);
    leftCollar.position.set(-(GRID_COLS / 2 - 0.05), 0, 0);
    this.pistonGroup.add(leftCollar);

    const rightCollar = new THREE.Mesh(collarGeo, collarMat);
    rightCollar.position.set(GRID_COLS / 2 - 0.05, 0, 0);
    this.pistonGroup.add(rightCollar);

    this.boardGroup.add(this.pistonGroup);
  }

  #initMeshPools() {
    for (let i = 0; i < BLOCK_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(this.blockGeometry, this.materials[METALS.BRONZE]);
      mesh.visible = false;
      this.boardGroup.add(mesh);
      this.blockPool.push(mesh);
    }

    for (let i = 0; i < GHOST_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(this.ghostGeometry, this.ghostMaterials[METALS.BRONZE]);
      mesh.visible = false;
      this.boardGroup.add(mesh);
      this.ghostPool.push(mesh);
    }

    for (let i = 0; i < FX_POOL_SIZE; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0,
        roughness: 0.32,
        metalness: 0.65,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.blockGeometry, mat);
      mesh.visible = false;
      this.boardGroup.add(mesh);
      this.fxPool.push(mesh);
    }
  }

  /**
   * Maps platform-anchored grid (x, y) to world space:
   * - y = 19 sits flush on top of the rising metal platform at wy = -10 + waterRows + 0.5
   * - y = 0 sits 19 rows above the platform
   */
  gridToWorld(x, y, waterRows = 0, z = 0) {
    return {
      x: x - (GRID_COLS - 1) / 2,
      y: (GRID_ROWS - 1) / 2 - y + waterRows,
      z,
    };
  }

  addScreenShake(amount) {
    this.shakeIntensity = Math.min(0.45, Math.max(this.shakeIntensity, amount));
  }

  #spawnExitBlock(x, y, metal, waterRows) {
    const mesh = this.fxPool.find((m) => !m.visible);
    if (!mesh) return;

    const pos = this.gridToWorld(x, y, waterRows, 0.08);
    const meta = METAL_META[metal] ?? METAL_META[METALS.BRONZE];

    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.rotation.set(0, 0, 0);
    mesh.scale.set(1, 1, 1);

    mesh.material.color.setHex(meta.color);
    mesh.material.emissive.setHex(0xfff1cc);
    mesh.material.emissiveIntensity = 0.72;
    mesh.material.opacity = 1;
    mesh.visible = true;

    this.activeFx.push({
      mesh,
      age: 0,
      duration: 0.32,
      spinX: (Math.random() - 0.5) * 7,
      spinY: (Math.random() - 0.5) * 7,
      vx: (Math.random() - 0.5) * 1.8,
      vy: 1.0 + Math.random() * 1.2,
      vz: 2.8 + Math.random() * 1.5,
    });
  }

  triggerLockEffect(lockedCells, waterRows, isHardDrop = false) {
    let maxWeight = 1.0;

    for (const cell of lockedCells) {
      const weight = METAL_META[cell.metal]?.weight ?? 1.0;
      if (weight > maxWeight) maxWeight = weight;

      this.cellVisuals.set(cell.id, {
        gridY: cell.y,
        squash: isHardDrop ? 0.16 + weight * 0.06 : 0.1 + weight * 0.04,
      });

      if (isHardDrop || weight >= 2.2) {
        const pos = this.gridToWorld(cell.x, cell.y, waterRows, 0);
        this.particles.emitMetalImpact(pos.x, pos.y, weight >= 2.2);
      }
    }

    if (isHardDrop) {
      this.addScreenShake(maxWeight >= 2.2 ? 0.24 : 0.13);
    } else if (maxWeight >= 2.2) {
      this.addScreenShake(0.08);
    }
  }

  triggerValveClearEffects(clearedCells, waterRows, lineCount) {
    const multiLine = lineCount >= 2;
    for (const item of clearedCells) {
      const pos = this.gridToWorld(item.x, item.y, waterRows, 0.15);
      const meta = METAL_META[item.metal] ?? METAL_META[METALS.BRONZE];
      this.particles.emitLineClear(pos.x, pos.y, meta.color, multiLine);
      this.#spawnExitBlock(item.x, item.y, item.metal, waterRows);
      this.cellVisuals.delete(item.id);
    }

    const platformWorldY = -GRID_ROWS / 2 + waterRows;
    this.particles.emitValveVent(platformWorldY, 0.9 + lineCount * 0.45);
    this.addScreenShake(Math.min(0.38, 0.16 + lineCount * 0.07));
  }

  triggerWaterRiseEffect(waterRows) {
    const platformWorldY = -GRID_ROWS / 2 + waterRows;
    this.particles.emitValveVent(platformWorldY, 0.95);
    this.addScreenShake(0.24);
  }

  triggerPumpEffect(waterRows) {
    const platformWorldY = -GRID_ROWS / 2 + waterRows;
    this.particles.emitValveVent(platformWorldY, 1.8);
    this.addScreenShake(0.22);
  }

  triggerFloorSealEffect() {
    this.particles.emitFloorSealBurst();
    this.addScreenShake(0.36);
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

    const boardHeight = GRID_ROWS + 1.45;
    const boardWidth = GRID_COLS + 1.35;
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const distForHeight = boardHeight / (2 * Math.tan(vFovRad / 2));
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * this.camera.aspect);
    const distForWidth = boardWidth / (2 * Math.tan(hFovRad / 2));

    const zDist = Math.max(distForHeight, distForWidth, 24);
    this.baseCamPos.set(0, 0.7, zDist);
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

      const s = t < 0.22 ? 1 + t * 0.5 : Math.max(0.05, (1 - (t - 0.22) / 0.78) * 1.1);
      fx.mesh.scale.set(s, s, s);
      fx.mesh.rotation.x += fx.spinX * dtSec;
      fx.mesh.rotation.y += fx.spinY * dtSec;
      fx.mesh.material.opacity = inv;
    }
  }

  sync(grid, activePiece, ghostCells, flood, elapsedSec = 0, dtSec = 0.016, lockProgress = 0) {
    this.particles.update(dtSec);
    this.#updateExitFx(dtSec);

    const waterRows = flood ? flood.visualWaterRows : 0;
    this.currentWaterRows = waterRows;

    const stackHeight = grid.getStackHeight();
    const clearance = flood ? flood.getClearanceRows(stackHeight) : GRID_ROWS;
    const isWarning = Boolean(flood && flood.isWarning());
    const isFrozen = Boolean(flood && flood.isFrozen());
    const isDrained = Boolean(flood && flood.completed);
    const surgeProgress = flood ? flood.getSurgeProgress() : 0;

    // 0. Camera screen shake
    if (this.shakeIntensity > 0.002) {
      const ox = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      const oy = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      this.camera.position.set(this.baseCamPos.x + ox, this.baseCamPos.y + oy, this.baseCamPos.z);
      this.shakeIntensity *= Math.pow(0.82, dtSec * 60);
    } else {
      this.shakeIntensity = 0;
      this.camera.position.copy(this.baseCamPos);
    }

    // 1. Update Ceiling Danger Rail pulse when stack nears ceiling
    if (!isDrained && clearance <= 3) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 14);
      this.topRailMat.color.setHex(0xd93838);
      this.topRailMat.emissive.setHex(0xff3b3b);
      this.topRailMat.emissiveIntensity = 0.35 + pulse * 0.75;
    } else {
      this.topRailMat.color.setHex(0x55677f);
      this.topRailMat.emissive.setHex(0x000000);
      this.topRailMat.emissiveIntensity = 0;
    }

    // 2. Update Pressurized Water Column (strictly BELOW the metal slab bottom!) + Fixed-Step Barrier
    const floorY = -GRID_ROWS / 2;
    const platformTopY = floorY + waterRows;
    const pistonHeight = 0.44;
    const pistonBottomY = platformTopY - pistonHeight;
    const waterColHeight = Math.max(0, pistonBottomY - floorY);

    if (waterColHeight > 0.04) {
      this.waterMesh.visible = true;
      this.waterMesh.scale.set(1, waterColHeight, 1);
      this.waterMesh.position.set(0, floorY + waterColHeight / 2, -0.06);

      const showCrest = waterColHeight > 0.16;
      this.waterCrestMesh.visible = showCrest;
      if (showCrest) {
        const waveOffset = isFrozen ? 0 : Math.sin(elapsedSec * (isWarning ? 14 : 5.5)) * 0.018;
        this.waterCrestMesh.position.set(0, pistonBottomY - 0.08 + waveOffset, -0.04);
      }

      // Rising pressurized swell bands inside the water column (paused when frozen!)
      const bandSpeed = isFrozen ? 0.08 : isWarning ? 1.55 : 0.68 + surgeProgress * 0.45;
      for (let i = 0; i < this.waterBands.length; i++) {
        const band = this.waterBands[i];
        if (waterColHeight > 0.65) {
          const phase = (elapsedSec * bandSpeed + i / this.waterBands.length) % 1;
          band.position.y = floorY + 0.15 + phase * (waterColHeight - 0.32);
          band.scale.y = 0.75 + 0.45 * Math.sin(elapsedSec * 5 + i * 2);
          band.visible = true;
        } else {
          band.visible = false;
        }
      }

      if (isFrozen) {
        this.waterMat.color.setHex(0x69e2ff);
        this.waterMat.emissive.setHex(0x2896c7);
        this.waterMat.emissiveIntensity = 0.55;
        this.waterCrestMat.color.setHex(0xe0fbff);
      } else if (isWarning) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 14);
        this.waterMat.color.setHex(0x22a8ff);
        this.waterMat.emissive.setHex(0x2277c7);
        this.waterMat.emissiveIntensity = 0.55 + pulse * 0.45;
        this.waterCrestMat.color.setHex(0xb8f0ff);
      } else {
        this.waterMat.color.setHex(0x158ce0);
        this.waterMat.emissive.setHex(0x0c4c85);
        this.waterMat.emissiveIntensity = 0.42 + 0.1 * Math.sin(elapsedSec * 3.5);
        this.waterCrestMat.color.setHex(0x9be9ff);
      }

      // Rich pressurized bubbling & foam (slows to crisp shimmer when frozen!)
      if (!isFrozen) {
        this.bubbleTimer += dtSec;
        const bubbleInterval = isWarning ? 0.022 : Math.max(0.032, 0.055 - surgeProgress * 0.02);
        if (this.bubbleTimer >= bubbleInterval) {
          this.bubbleTimer = 0;
          const burst = isWarning ? 3 : 2;
          for (let b = 0; b < burst; b++) {
            const bx = (Math.random() - 0.5) * (GRID_COLS - 0.7);
            const by = floorY + Math.random() * Math.max(0.15, waterColHeight - 0.25);
            this.particles.emitWaterBubble(bx, by, pistonBottomY - 0.06, isWarning);
          }
        }

        this.foamTimer += dtSec;
        const foamInterval = isWarning ? 0.045 : 0.09;
        if (this.foamTimer >= foamInterval && waterColHeight > 0.28) {
          this.foamTimer = 0;
          const fx = (Math.random() - 0.5) * (GRID_COLS - 0.9);
          this.particles.emitWaterFoam(fx, pistonBottomY, isWarning);
        }
      }
    } else {
      this.waterMesh.visible = false;
      this.waterCrestMesh.visible = false;
      for (const band of this.waterBands) band.visible = false;
    }

    // Metal floor barrier sits rock-solid at exact step height (slight warning tremor in final 3s)
    const tremor =
      !isDrained && !isFrozen && isWarning && waterRows > 0.05
        ? Math.sin(elapsedSec * 48) * 0.03
        : 0;
    this.pistonGroup.position.set(tremor, platformTopY - pistonHeight / 2, 0.02);

    // Barrier LED strip state
    if (isDrained) {
      this.pistonStripMat.color.setHex(0x4be39a);
      this.pistonStripMat.emissive.setHex(0x4be39a);
    } else if (isFrozen) {
      this.pistonStripMat.color.setHex(0x7eeeff);
      this.pistonStripMat.emissive.setHex(0x52dcff);
    } else if (isWarning) {
      this.pistonStripMat.color.setHex(0xff5252);
      this.pistonStripMat.emissive.setHex(0xff3838);
    } else {
      this.pistonStripMat.color.setHex(0x3ab6ff);
      this.pistonStripMat.emissive.setHex(0x2194e6);
    }

    // 3. Render locked metal blocks riding smoothly on the platform
    const liveIds = new Set();
    const lerpAlpha = 1 - Math.exp(-20 * dtSec);
    const squashDecay = Math.exp(-15 * dtSec);
    let blockIdx = 0;

    for (let y = 0; y < grid.rows; y++) {
      for (let x = 0; x < grid.cols; x++) {
        const cell = grid.cells[y][x];
        if (!cell) continue;
        if (blockIdx >= this.blockPool.length) break;

        liveIds.add(cell.id);
        let vis = this.cellVisuals.get(cell.id);
        if (!vis) {
          vis = { gridY: y, squash: 0 };
          this.cellVisuals.set(cell.id, vis);
        } else {
          vis.gridY += (y - vis.gridY) * lerpAlpha;
          if (Math.abs(y - vis.gridY) < 0.005) vis.gridY = y;
          vis.squash *= squashDecay;
        }

        const pos = this.gridToWorld(x, vis.gridY, waterRows, 0);
        if (pos.y > GRID_ROWS / 2 + 0.7) continue;

        const mesh = this.blockPool[blockIdx++];
        mesh.position.set(pos.x, pos.y, pos.z);
        mesh.material = this.materials[cell.metal];
        const sx = 1 + vis.squash * 0.55;
        const sy = 1 - vis.squash * 0.75;
        const sz = 1 + vis.squash * 0.35;
        mesh.scale.set(sx, sy, sz);
        mesh.visible = true;
      }
    }

    for (const id of this.cellVisuals.keys()) {
      if (!liveIds.has(id)) {
        this.cellVisuals.delete(id);
      }
    }

    // 4. Render active falling metal piece (with subtle pulse during lock-delay tuck window)
    const activeCoordSet = new Set();
    if (activePiece) {
      const lockPulse = lockProgress > 0 ? 1 - 0.045 * Math.sin(lockProgress * Math.PI * 3) : 1;
      for (const cell of activePiece.getCells()) {
        activeCoordSet.add(`${cell.x},${cell.y}`);
        const pos = this.gridToWorld(cell.x, cell.y, waterRows, 0.04);
        if (pos.y > GRID_ROWS / 2 + 0.6 || cell.x < 0 || cell.x >= GRID_COLS) {
          continue;
        }
        if (blockIdx >= this.blockPool.length) break;

        const mesh = this.blockPool[blockIdx++];
        mesh.position.set(pos.x, pos.y, pos.z);
        mesh.material = this.materials[cell.metal];
        mesh.scale.set(lockPulse, lockPulse, lockPulse);
        mesh.visible = true;
      }
    }

    for (let i = blockIdx; i < this.blockPool.length; i++) {
      this.blockPool[i].visible = false;
    }

    // 5. Render subtle translucent ghost preview anchored to the moving platform
    let ghostIdx = 0;
    if (activePiece && ghostCells && ghostCells.length > 0) {
      for (const cell of ghostCells) {
        if (activeCoordSet.has(`${cell.x},${cell.y}`)) continue;
        const pos = this.gridToWorld(cell.x, cell.y, waterRows, -0.04);
        if (pos.y > GRID_ROWS / 2 + 0.4 || cell.x < 0 || cell.x >= GRID_COLS) {
          continue;
        }
        if (ghostIdx >= this.ghostPool.length) break;

        const mesh = this.ghostPool[ghostIdx++];
        mesh.position.set(pos.x, pos.y, pos.z);
        mesh.material = this.ghostMaterials[cell.metal];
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
    this.waterMat.dispose();
    this.waterCrestMat.dispose();
    this.waterBandMat.dispose();
    this.pistonStripMat.dispose();
    this.topRailMat.dispose();
    for (const mat of Object.values(this.materials)) mat.dispose();
    for (const mat of Object.values(this.ghostMaterials)) mat.dispose();
    for (const mesh of this.fxPool) mesh.material.dispose();
    this.renderer.dispose();
  }
}
