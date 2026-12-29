import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GRID_COLS, GRID_ROWS, METAL_META, METALS } from './constants.js';
import {
  createBarrierTexture,
  createChamberBackplateTexture,
  createMetalMaterials,
  createStudioEnvMap,
  createWaterShaderMaterial,
} from './Materials.js';
import { ParticleSystem } from './ParticleSystem.js';

const BLOCK_POOL_SIZE = GRID_COLS * GRID_ROWS + 16;
const GHOST_POOL_SIZE = 8;
const FX_POOL_SIZE = 48;

export class SceneManager {
  constructor(container) {
    this.container = container;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a0f16);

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
    this.renderer.toneMappingExposure = 1.18;
    this.container.appendChild(this.renderer.domElement);

    // Procedural studio reflection map so brushed metals gleam realistically
    this.envRenderTarget = createStudioEnvMap(this.renderer);
    this.scene.environment = this.envRenderTarget.texture;

    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);

    this.blockGeometry = new RoundedBoxGeometry(0.92, 0.92, 0.92, 3, 0.1);
    this.ghostGeometry = new RoundedBoxGeometry(0.84, 0.84, 0.84, 2, 0.09);

    const { materials, ghostMaterials, textures } = createMetalMaterials();
    this.materials = materials;
    this.ghostMaterials = ghostMaterials;
    this.ownedTextures = textures;

    this.#initLights();
    this.#buildBoardFrame();
    this.#buildHydraulicsMeshes();

    this.blockPool = [];
    this.ghostPool = [];
    this.fxPool = [];
    this.activeFx = [];
    this.#initMeshPools();

    this.particles = new ParticleSystem(this.boardGroup);

    this.cellVisuals = new Map();
    this.bubbleTimer = 0;
    this.foamTimer = 0;
    this.currentWaterRows = 0;
    this.frozenLerp = 0;
    this.urgencyLerp = 0;
    this._projVec = new THREE.Vector3();

    this.resize();
  }

  #initLights() {
    const hemiLight = new THREE.HemisphereLight(0xe4f0ff, 0x162231, 0.95);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff6eb, 1.5);
    keyLight.position.set(7, 15, 18);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x58c4ff, 0.95);
    rimLight.position.set(-10, -8, 12);
    this.scene.add(rimLight);

    // Subtle cool aquatic uplight from inside the bottom tank
    this.tankLight = new THREE.PointLight(0x28b8ff, 2.2, 16, 1.6);
    this.tankLight.position.set(0, -8.5, 2.2);
    this.scene.add(this.tankLight);
  }

  #buildBoardFrame() {
    const backplateGeo = new THREE.BoxGeometry(GRID_COLS + 0.16, GRID_ROWS + 0.16, 0.22);
    const backplateMat = new THREE.MeshStandardMaterial({
      color: 0x0e141d,
      roughness: 0.78,
      metalness: 0.28,
    });
    const backplate = new THREE.Mesh(backplateGeo, backplateMat);
    backplate.position.set(0, 0, -0.64);
    this.boardGroup.add(backplate);

    // Single-draw-call 10x20 recessed grid panel (saves 199 WebGL draw calls per frame on mobile!)
    const gridTex = createChamberBackplateTexture(GRID_COLS, GRID_ROWS);
    this.ownedTextures.push(gridTex);
    const gridPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(GRID_COLS, GRID_ROWS),
      new THREE.MeshBasicMaterial({ map: gridTex })
    );
    gridPlane.position.set(0, 0, -0.51);
    this.boardGroup.add(gridPlane);

    // Brushed steel chamber rails
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x324052,
      roughness: 0.34,
      metalness: 0.76,
    });

    const railThickness = 0.38;
    const railDepth = 1.32;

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

    // Etched 1m depth ruler tick marks along inner left/right steel walls
    const tickMatMinor = new THREE.MeshBasicMaterial({
      color: 0x6783a3,
      transparent: true,
      opacity: 0.45,
    });
    const tickMatMajor = new THREE.MeshBasicMaterial({
      color: 0x9fd8ff,
      transparent: true,
      opacity: 0.78,
    });
    const minorGeo = new THREE.BoxGeometry(0.16, 0.035, 0.05);
    const majorGeo = new THREE.BoxGeometry(0.28, 0.055, 0.05);

    for (let m = 1; m < GRID_ROWS; m++) {
      const isMajor = m % 5 === 0;
      const geo = isMajor ? majorGeo : minorGeo;
      const mat = isMajor ? tickMatMajor : tickMatMinor;
      const wy = -GRID_ROWS / 2 + m;

      const leftTick = new THREE.Mesh(geo, mat);
      leftTick.position.set(-GRID_COLS / 2 + (isMajor ? 0.14 : 0.08), wy, 0.56);
      this.boardGroup.add(leftTick);

      const rightTick = new THREE.Mesh(geo, mat);
      rightTick.position.set(GRID_COLS / 2 - (isMajor ? 0.14 : 0.08), wy, 0.56);
      this.boardGroup.add(rightTick);
    }

    // Top ceiling danger rail
    const topGeo = new RoundedBoxGeometry(GRID_COLS + railThickness * 2, 0.24, 0.78, 2, 0.05);
    this.topRailMat = new THREE.MeshStandardMaterial({
      color: 0x55677f,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
      roughness: 0.32,
      metalness: 0.72,
    });
    const topRail = new THREE.Mesh(topGeo, this.topRailMat);
    topRail.position.set(0, GRID_ROWS / 2 + 0.14, 0.02);
    this.boardGroup.add(topRail);
  }

  #buildHydraulicsMeshes() {
    // 1. Twin chrome hydraulic piston rods visible through the translucent shader water
    const rodGeo = new THREE.CylinderGeometry(0.17, 0.17, 1, 14);
    const rodMat = new THREE.MeshStandardMaterial({
      color: 0xcfe2f5,
      roughness: 0.16,
      metalness: 0.94,
    });
    this.leftRod = new THREE.Mesh(rodGeo, rodMat);
    this.leftRod.position.set(-2.9, -10, -0.22);
    this.boardGroup.add(this.leftRod);

    this.rightRod = new THREE.Mesh(rodGeo, rodMat);
    this.rightRod.position.set(2.9, -10, -0.22);
    this.boardGroup.add(this.rightRod);

    // 2. Custom GLSL Pressurized Water Volume (strictly below the metal slab bottom!)
    const waterGeo = new THREE.BoxGeometry(GRID_COLS - 0.06, 1, 0.94);
    this.waterMat = createWaterShaderMaterial();
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    this.waterMesh.position.set(0, -10, -0.02);
    this.boardGroup.add(this.waterMesh);

    // 3. Heavy Industrial Metal Barrier Slab with hazard-chevron texture + glowing status bar
    this.pistonGroup = new THREE.Group();
    const barrierTex = createBarrierTexture();
    this.ownedTextures.push(barrierTex);

    const slabGeo = new RoundedBoxGeometry(GRID_COLS - 0.02, 0.44, 1.2, 2, 0.06);
    const slabMat = new THREE.MeshStandardMaterial({
      map: barrierTex,
      roughness: 0.34,
      metalness: 0.78,
    });
    const slab = new THREE.Mesh(slabGeo, slabMat);
    this.pistonGroup.add(slab);

    const stripGeo = new THREE.BoxGeometry(GRID_COLS - 0.55, 0.1, 0.08);
    this.pistonStripMat = new THREE.MeshStandardMaterial({
      color: 0x3ab6ff,
      emissive: new THREE.Color(0x2194e6),
      emissiveIntensity: 0.95,
      roughness: 0.2,
    });
    const strip = new THREE.Mesh(stripGeo, this.pistonStripMat);
    strip.position.set(0, 0.05, 0.58);
    this.pistonGroup.add(strip);

    // Twin machined hydraulic guide clamps on the left/right rails
    const collarGeo = new RoundedBoxGeometry(0.32, 0.58, 1.28, 2, 0.05);
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0x6c7f98,
      roughness: 0.26,
      metalness: 0.88,
    });
    const leftCollar = new THREE.Mesh(collarGeo, collarMat);
    leftCollar.position.set(-(GRID_COLS / 2 - 0.04), 0, 0);
    this.pistonGroup.add(leftCollar);

    const rightCollar = new THREE.Mesh(collarGeo, collarMat);
    rightCollar.position.set(GRID_COLS / 2 - 0.04, 0, 0);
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
        roughness: 0.3,
        metalness: 0.72,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.blockGeometry, mat);
      mesh.visible = false;
      this.boardGroup.add(mesh);
      this.fxPool.push(mesh);
    }
  }

  gridToWorld(x, y, waterRows = 0, z = 0) {
    return {
      x: x - (GRID_COLS - 1) / 2,
      y: (GRID_ROWS - 1) / 2 - y + waterRows,
      z,
    };
  }

  /**
   * Projects the vertical center of the current water zone to CSS pixels inside container
   * so the diegetic meter badge (e.g. "4.0 m") floats smoothly right on top of the water!
   */
  getWaterHudPosition() {
    const floorY = -GRID_ROWS / 2;
    const pistonBottomY = floorY + this.currentWaterRows - 0.44;
    const waterColHeight = Math.max(0, pistonBottomY - floorY);
    if (waterColHeight <= 0.35) {
      return { visible: false, yPx: 0 };
    }

    const midY = floorY + waterColHeight * 0.5;
    this._projVec.set(0, midY, 0.52).project(this.camera);
    const height = this.container.clientHeight || 1;
    const yPx = (1 - (this._projVec.y + 1) * 0.5) * height;
    return { visible: true, yPx };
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

    // Smooth shader uniform transitions
    const stateBlend = 1 - Math.exp(-8 * dtSec);
    this.frozenLerp += ((isFrozen ? 1 : 0) - this.frozenLerp) * stateBlend;
    this.urgencyLerp += ((isWarning ? 1 : 0) - this.urgencyLerp) * stateBlend;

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

    // 1. Ceiling Danger Rail pulse when stack nears ceiling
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

    // 2. Pressurized GLSL Shader Water Volume + Twin Chrome Piston Rods (strictly BELOW metal slab!)
    const floorY = -GRID_ROWS / 2;
    const platformTopY = floorY + waterRows;
    const pistonHeight = 0.44;
    const pistonBottomY = platformTopY - pistonHeight;
    const waterColHeight = Math.max(0, pistonBottomY - floorY);

    if (waterColHeight > 0.04) {
      this.waterMesh.visible = true;
      this.waterMesh.scale.set(1, waterColHeight, 1);
      this.waterMesh.position.set(0, floorY + waterColHeight / 2, -0.02);

      this.waterMat.uniforms.uTime.value = elapsedSec;
      this.waterMat.uniforms.uUrgency.value = this.urgencyLerp;
      this.waterMat.uniforms.uFrozen.value = this.frozenLerp;
      this.waterMat.uniforms.uHeight.value = waterColHeight;

      this.leftRod.visible = true;
      this.rightRod.visible = true;
      this.leftRod.scale.set(1, waterColHeight + 0.06, 1);
      this.rightRod.scale.set(1, waterColHeight + 0.06, 1);
      this.leftRod.position.y = floorY + waterColHeight / 2;
      this.rightRod.position.y = floorY + waterColHeight / 2;

      this.tankLight.intensity = isFrozen ? 2.6 : isWarning ? 3.2 : 2.1;
      this.tankLight.color.setHex(isFrozen ? 0x8ef2ff : isWarning ? 0x45c4ff : 0x22a6f2);
      this.tankLight.position.y = floorY + waterColHeight * 0.6;

      // Rich pressurized bubbling & turbulent under-bar foam (paused when frozen)
      if (!isFrozen) {
        this.bubbleTimer += dtSec;
        const bubbleInterval = isWarning ? 0.022 : Math.max(0.032, 0.052 - surgeProgress * 0.018);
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
        const foamInterval = isWarning ? 0.045 : 0.088;
        if (this.foamTimer >= foamInterval && waterColHeight > 0.28) {
          this.foamTimer = 0;
          const fx = (Math.random() - 0.5) * (GRID_COLS - 0.9);
          this.particles.emitWaterFoam(fx, pistonBottomY, isWarning);
        }
      }
    } else {
      this.waterMesh.visible = false;
      this.leftRod.visible = false;
      this.rightRod.visible = false;
      this.tankLight.intensity = 0.4;
    }

    // Metal barrier slab sits flush beneath y = 19
    const tremor =
      !isDrained && !isFrozen && isWarning && waterRows > 0.05
        ? Math.sin(elapsedSec * 48) * 0.03
        : 0;
    this.pistonGroup.position.set(tremor, platformTopY - pistonHeight / 2, 0.02);

    if (isDrained) {
      this.pistonStripMat.color.setHex(0x4be39a);
      this.pistonStripMat.emissive.setHex(0x4be39a);
    } else if (isFrozen) {
      this.pistonStripMat.color.setHex(0x8cf4ff);
      this.pistonStripMat.emissive.setHex(0x52dcff);
    } else if (isWarning) {
      this.pistonStripMat.color.setHex(0xff5252);
      this.pistonStripMat.emissive.setHex(0xff3838);
    } else {
      this.pistonStripMat.color.setHex(0x3ab6ff);
      this.pistonStripMat.emissive.setHex(0x2194e6);
    }

    // 3. Render locked metal blocks riding cleanly on the barrier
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

    // 5. Render whisper-subtle translucent ghost preview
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
    this.pistonStripMat.dispose();
    this.topRailMat.dispose();
    if (this.envRenderTarget) this.envRenderTarget.dispose();
    for (const tex of this.ownedTextures) tex.dispose();
    for (const mat of Object.values(this.materials)) mat.dispose();
    for (const mat of Object.values(this.ghostMaterials)) mat.dispose();
    for (const mesh of this.fxPool) mesh.material.dispose();
    this.renderer.dispose();
  }
}
