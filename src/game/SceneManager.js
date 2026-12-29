import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BLOCK_COLORS, GRID_COLS, GRID_ROWS } from './constants.js';
import {
  createAnimatedBackdropMaterial,
  createBarrierTexture,
  createBlockMaterials,
  createClownfishTexture,
  createStudioEnvMap,
  createWaterShaderMaterial,
} from './Materials.js';
import { ParticleSystem } from './ParticleSystem.js';

const BLOCK_POOL_SIZE = GRID_COLS * GRID_ROWS + 16;
const GHOST_POOL_SIZE = 8;
const FX_POOL_SIZE = 56;
const BEAM_POOL_SIZE = 8;
const WATER_BUBBLE_COUNT = 44;

export class SceneManager {
  constructor(container) {
    this.container = container;

    this.scene = new THREE.Scene();

    // Exact 1:1 edge-to-edge OrthographicCamera mapped directly to the 10x20 grid (100% square cubes, ZERO double frames!)
    this.camera = new THREE.OrthographicCamera(
      -GRID_COLS / 2,
      GRID_COLS / 2,
      GRID_ROWS / 2,
      -GRID_ROWS / 2,
      0.1,
      60
    );
    this.baseCamPos = new THREE.Vector3(0, 0, 20);
    this.camera.position.copy(this.baseCamPos);
    this.camera.lookAt(0, 0, 0);

    // Punchy arcade screen shake & elastic board recoil
    this.shakeIntensity = 0;
    this.camZoomKick = 0;
    this.boardRecoilY = 0;
    this.boardRecoilVel = 0;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x062a54, 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.container.appendChild(this.renderer.domElement);

    this.envRenderTarget = createStudioEnvMap(this.renderer);
    this.scene.environment = this.envRenderTarget.texture;

    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);

    // Plump glossy beveled square cubes filling each grid cell cleanly
    this.blockGeometry = new RoundedBoxGeometry(0.95, 0.95, 0.95, 3, 0.14);
    this.ghostGeometry = new RoundedBoxGeometry(0.9, 0.9, 0.9, 2, 0.12);
    this.beamGeometry = new THREE.BoxGeometry(GRID_COLS + 1.0, 0.94, 1.2);

    const { materials, chargedMaterials, ghostMaterials, textures } = createBlockMaterials();
    this.materials = materials;
    this.chargedMaterials = chargedMaterials;
    this.ghostMaterials = ghostMaterials;
    this.ownedTextures = textures;

    this.#initLights();
    this.#buildBoardBackdrop();
    this.#buildHydraulicsMeshes();

    this.blockPool = [];
    this.ghostPool = [];
    this.fxPool = [];
    this.activeFx = [];
    this.beamPool = [];
    this.activeBeams = [];
    this.#initMeshPools();

    this.particles = new ParticleSystem(this.boardGroup);

    this.cellVisuals = new Map();
    this.bubbleTimer = 0;
    this.foamTimer = 0;
    this.glintTimer = 0;
    this.currentWaterRows = 0;
    this.frozenLerp = 0;
    this.urgencyLerp = 0;

    // Juicy active-piece spring animations
    this.spawnPopTimer = 0;
    this.rotateBounce = 0;
    this.moveTilt = 0;

    this._projVec = new THREE.Vector3();

    this.resize();
  }

  #initLights() {
    const hemiLight = new THREE.HemisphereLight(0xfffdf5, 0x165a96, 0.78);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff8e6, 1.6);
    keyLight.position.set(7, 14, 18);
    this.scene.add(keyLight);

    const rimLeft = new THREE.DirectionalLight(0x88e6ff, 0.65);
    rimLeft.position.set(-12, 5, 14);
    this.scene.add(rimLeft);

    this.tankLight = new THREE.PointLight(0x2ce0ff, 1.4, 16, 1.5);
    this.tankLight.position.set(0, -8.5, 2.5);
    this.scene.add(this.tankLight);
  }

  #buildBoardBackdrop() {
    // Deep sapphire waterfall cavern aligned 1:1 to the 10x20 grid so grid lines align dead-on with every cube
    this.backdropMat = createAnimatedBackdropMaterial(GRID_COLS, GRID_ROWS);
    const backdropPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(GRID_COLS, GRID_ROWS),
      this.backdropMat
    );
    backdropPlane.position.set(0, 0, -0.8);
    this.scene.add(backdropPlane);

    // Subtle top ceiling danger glow strip (pulses coral when stack nears top)
    const topGeo = new THREE.PlaneGeometry(GRID_COLS + 0.6, 0.24);
    this.topRailMat = new THREE.MeshBasicMaterial({
      color: 0xff3b52,
      transparent: true,
      opacity: 0,
    });
    const topRail = new THREE.Mesh(topGeo, this.topRailMat);
    topRail.position.set(0, GRID_ROWS / 2 - 0.12, 0.85);
    this.boardGroup.add(topRail);
  }

  #buildHydraulicsMeshes() {
    // 1. Full-width GLSL Sunken Temple Ruins Water Shader (wall-to-wall, zero gaps!)
    const waterGeo = new THREE.PlaneGeometry(GRID_COLS + 1.2, 1);
    this.waterMat = createWaterShaderMaterial();
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    this.waterMesh.position.set(0, -10, 0.05);
    this.boardGroup.add(this.waterMesh);

    // 2. Two cute animated clownfish swimming gently inside the sunken temple lagoon!
    const fishTex = createClownfishTexture();
    this.ownedTextures.push(fishTex);
    this.fishGeo = new THREE.PlaneGeometry(1.0, 0.56);
    this.fishMat = new THREE.MeshBasicMaterial({
      map: fishTex,
      transparent: true,
      depthWrite: false,
    });
    this.fishList = [
      { mesh: new THREE.Mesh(this.fishGeo, this.fishMat), x: -2.4, dir: 1, speed: 0.72, yFrac: 0.52, scale: 0.92, phase: 0.4 },
      { mesh: new THREE.Mesh(this.fishGeo, this.fishMat), x: 2.1, dir: -1, speed: 0.54, yFrac: 0.28, scale: 0.68, phase: 2.8 },
    ];
    for (const f of this.fishList) {
      f.mesh.position.set(f.x, -10, 0.18);
      f.mesh.renderOrder = 2;
      f.mesh.visible = false;
      this.boardGroup.add(f.mesh);
    }

    // 3. 44 Glossy Instanced Rising Bubbles inside the water column (1 single draw call!)
    this.waterBubbleGeo = new THREE.SphereGeometry(1, 14, 12);
    this.waterBubbleMat = new THREE.MeshPhysicalMaterial({
      color: 0xe4fcff,
      emissive: new THREE.Color(0x88ebff),
      emissiveIntensity: 0.28,
      roughness: 0.04,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
    });
    this.waterBubbleMesh = new THREE.InstancedMesh(
      this.waterBubbleGeo,
      this.waterBubbleMat,
      WATER_BUBBLE_COUNT
    );
    this.waterBubbleMesh.frustumCulled = false;
    this.waterBubbleMesh.renderOrder = 3;
    this.boardGroup.add(this.waterBubbleMesh);

    this._bubbleDummy = new THREE.Object3D();
    this.waterBubbles = [];
    for (let i = 0; i < WATER_BUBBLE_COUNT; i++) {
      this.waterBubbles.push({
        baseX: (Math.random() - 0.5) * (GRID_COLS - 0.4),
        yFrac: Math.random(),
        z: 0.26 + Math.random() * 0.3,
        radius: 0.07 + Math.pow(Math.random(), 1.8) * 0.16,
        speed: 0.22 + Math.random() * 0.36,
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleFreq: 2.2 + Math.random() * 2.4,
        wobbleAmp: 0.08 + Math.random() * 0.16,
      });
    }

    // 4. Crisp Wall-to-Wall Yellow & Charcoal Hazard-Striped Floating Barrier Beam
    this.pistonGroup = new THREE.Group();
    const barrierTex = createBarrierTexture();
    this.ownedTextures.push(barrierTex);

    const slabGeo = new RoundedBoxGeometry(GRID_COLS + 0.8, 0.38, 0.96, 2, 0.05);
    const slabMat = new THREE.MeshStandardMaterial({
      map: barrierTex,
      roughness: 0.28,
      metalness: 0.15,
    });
    const slab = new THREE.Mesh(slabGeo, slabMat);
    this.pistonGroup.add(slab);

    // Thin subtle glowing status trim underneath the hazard beam
    const stripGeo = new THREE.BoxGeometry(GRID_COLS + 0.4, 0.06, 0.08);
    this.pistonStripMat = new THREE.MeshStandardMaterial({
      color: 0x26dcff,
      emissive: new THREE.Color(0x26dcff),
      emissiveIntensity: 0.9,
      roughness: 0.14,
    });
    const strip = new THREE.Mesh(stripGeo, this.pistonStripMat);
    strip.position.set(0, -0.2, 0.52);
    this.pistonGroup.add(strip);

    this.boardGroup.add(this.pistonGroup);
  }

  #initMeshPools() {
    for (let i = 0; i < BLOCK_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(this.blockGeometry, this.materials.I);
      mesh.visible = false;
      this.boardGroup.add(mesh);
      this.blockPool.push(mesh);
    }

    for (let i = 0; i < GHOST_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(this.ghostGeometry, this.ghostMaterials.I);
      mesh.visible = false;
      this.boardGroup.add(mesh);
      this.ghostPool.push(mesh);
    }

    for (let i = 0; i < FX_POOL_SIZE; i++) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0,
        roughness: 0.14,
        metalness: 0.06,
        clearcoat: 1.0,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.blockGeometry, mat);
      mesh.visible = false;
      this.boardGroup.add(mesh);
      this.fxPool.push(mesh);
    }

    for (let i = 0; i < BEAM_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.beamGeometry, mat);
      mesh.visible = false;
      mesh.renderOrder = 5;
      this.boardGroup.add(mesh);
      this.beamPool.push(mesh);
    }
  }

  gridToWorld(x, y, waterRows = 0, z = 0) {
    return {
      x: x - (GRID_COLS - 1) / 2,
      y: (GRID_ROWS - 1) / 2 - y + waterRows,
      z,
    };
  }

  getWaterHudPosition() {
    const floorY = -GRID_ROWS / 2;
    const pistonBottomY = floorY + this.currentWaterRows - 0.38;
    const waterColHeight = Math.max(0, pistonBottomY - floorY);
    if (waterColHeight <= 0.35) {
      return { visible: false, yPx: 0 };
    }

    const midY = floorY + waterColHeight * 0.5;
    this._projVec.set(0, midY, 0.5).project(this.camera);
    const height = this.container.clientHeight || 1;
    const yPx = (1 - (this._projVec.y + 1) * 0.5) * height;
    return { visible: true, yPx };
  }

  addScreenShake(amount) {
    this.shakeIntensity = Math.min(0.5, Math.max(this.shakeIntensity, amount));
  }

  addCameraPunch(zoomKick = 0.03, recoilVel = -3.4) {
    this.camZoomKick = Math.min(0.06, Math.max(this.camZoomKick, zoomKick));
    this.boardRecoilVel += recoilVel;
  }

  triggerSpawnPop() {
    this.spawnPopTimer = 0.18;
  }

  triggerMoveTilt(dir) {
    this.moveTilt = THREE.MathUtils.clamp(this.moveTilt - dir * 0.13, -0.18, 0.18);
  }

  triggerRotateBounce() {
    this.rotateBounce = 1.0;
  }

  triggerHardDropTrail(cellsBefore, cellsAfter, waterRows) {
    if (!cellsBefore || !cellsAfter) return;
    for (let i = 0; i < cellsBefore.length; i++) {
      const a = cellsBefore[i];
      const b = cellsAfter[i];
      if (!a || !b) continue;
      const startPos = this.gridToWorld(a.x, a.y, waterRows, 0.12);
      const endPos = this.gridToWorld(b.x, b.y, waterRows, 0.12);
      const hex = BLOCK_COLORS[a.colorKey]?.color ?? 0x06ccff;
      this.particles.emitDropTrail(endPos.x, startPos.y, endPos.y, hex);
    }
  }

  #spawnRowBeam(worldY, colorHex = 0xffffff, duration = 0.34) {
    const mesh = this.beamPool.find((m) => !m.visible);
    if (!mesh) return;
    mesh.position.set(0, worldY, 0.45);
    mesh.scale.set(0.3, 1.0, 1.0);
    mesh.material.color.setHex(colorHex);
    mesh.material.opacity = 0.92;
    mesh.visible = true;

    this.activeBeams.push({
      mesh,
      age: 0,
      duration,
    });
  }

  #spawnExitBlock(x, y, colorKey, waterRows, staggerDelay = 0, power = 1) {
    const mesh = this.fxPool.find((m) => !m.visible);
    if (!mesh) return;

    const pos = this.gridToWorld(x, y, waterRows, 0.35);
    const meta = BLOCK_COLORS[colorKey] ?? BLOCK_COLORS.I;

    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.rotation.set(0, 0, 0);
    mesh.scale.set(1, 1, 1);

    mesh.material.color.setHex(meta.color);
    mesh.material.emissive.setHex(0xffffff);
    mesh.material.emissiveIntensity = 0.72;
    mesh.material.opacity = 1;
    mesh.visible = true;

    const spreadX = (x - (GRID_COLS - 1) / 2) * 0.75 + (Math.random() - 0.5) * 3.0;

    this.activeFx.push({
      mesh,
      delay: staggerDelay,
      age: 0,
      duration: 0.42,
      spinX: (Math.random() - 0.5) * 14,
      spinY: (Math.random() - 0.5) * 14,
      spinZ: (Math.random() - 0.5) * 10,
      vx: spreadX * power,
      vy: (2.6 + Math.random() * 2.6) * power,
      vz: 2.2 * power,
    });
  }

  triggerLockEffect(lockedCells, waterRows, isHardDrop = false) {
    let anyCharged = false;

    for (const cell of lockedCells) {
      if (cell.charged) anyCharged = true;
      const meta = BLOCK_COLORS[cell.colorKey] ?? BLOCK_COLORS.I;

      this.cellVisuals.set(cell.id, {
        gridY: cell.y,
        squash: isHardDrop ? 0.4 : 0.22,
      });

      const pos = this.gridToWorld(cell.x, cell.y, waterRows, 0.12);
      this.particles.emitBlockImpact(pos.x, pos.y, meta.color, cell.charged, isHardDrop);
    }

    if (isHardDrop) {
      this.addScreenShake(anyCharged ? 0.24 : 0.15);
      this.addCameraPunch(anyCharged ? 0.025 : 0.014, anyCharged ? -4.2 : -2.9);
    } else if (anyCharged) {
      this.addScreenShake(0.1);
      this.addCameraPunch(0.01, -1.4);
    } else {
      this.boardRecoilVel -= 0.9;
    }
  }

  triggerLineClearEffects(clearedCells, waterRows, lineCount) {
    const multiLine = lineCount >= 2;
    const power = 1 + (lineCount - 1) * 0.22;
    const rowSet = new Set();

    for (const item of clearedCells) {
      rowSet.add(item.y);
      const pos = this.gridToWorld(item.x, item.y, waterRows, 0.25);
      const meta = BLOCK_COLORS[item.colorKey] ?? BLOCK_COLORS.I;
      this.particles.emitLineClear(pos.x, pos.y, meta.color, multiLine);
      this.#spawnExitBlock(item.x, item.y, item.colorKey, waterRows, item.x * 0.012, power);
      this.cellVisuals.delete(item.id);
    }

    for (const rowY of rowSet) {
      const pos = this.gridToWorld(0, rowY, waterRows, 0.3);
      this.#spawnRowBeam(pos.y, multiLine ? 0xfff59d : 0xd6fcff, multiLine ? 0.42 : 0.32);
      this.particles.emitRowShockwaveSparks(pos.y, multiLine);
    }

    const platformWorldY = -GRID_ROWS / 2 + waterRows;
    this.particles.emitValveVent(platformWorldY, 1.3 + lineCount * 0.55);

    this.addScreenShake(Math.min(0.46, 0.22 + lineCount * 0.08));
    this.addCameraPunch(Math.min(0.055, 0.025 + lineCount * 0.01), -3.2 - lineCount * 1.0);
  }

  triggerWaterRiseEffect(waterRows) {
    const platformWorldY = -GRID_ROWS / 2 + waterRows;
    this.particles.emitValveVent(platformWorldY, 1.25);
    this.addScreenShake(0.24);
    this.addCameraPunch(0.018, 3.6);
  }

  triggerPumpEffect(waterRows) {
    const platformWorldY = -GRID_ROWS / 2 + waterRows;
    this.#spawnRowBeam(platformWorldY, 0x9af6ff, 0.5);
    this.particles.emitFreezeBurst(platformWorldY);
    this.particles.emitValveVent(platformWorldY, 2.0);
    this.addScreenShake(0.32);
    this.addCameraPunch(0.042, -4.4);
  }

  triggerFloorSealEffect() {
    this.#spawnRowBeam(-GRID_ROWS / 2 + 0.5, 0x9affc4, 0.65);
    this.particles.emitConfettiShower();
    this.addScreenShake(0.34);
    this.addCameraPunch(0.045, -3.8);
  }

  resetEffects() {
    this.cellVisuals.clear();
    this.particles.clear();
    this.shakeIntensity = 0;
    this.camZoomKick = 0;
    this.boardRecoilY = 0;
    this.boardRecoilVel = 0;
    this.boardGroup.position.set(0, 0, 0);
    this.spawnPopTimer = 0;
    this.rotateBounce = 0;
    this.moveTilt = 0;
    for (const fx of this.activeFx) {
      fx.mesh.visible = false;
    }
    this.activeFx = [];
    for (const b of this.activeBeams) {
      b.mesh.visible = false;
    }
    this.activeBeams = [];
  }

  resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    // Exact 100% edge-to-edge 10x20 mapping — fills the ENTIRE single Liquid Glass stage box!
    this.camera.left = -GRID_COLS / 2;
    this.camera.right = GRID_COLS / 2;
    this.camera.top = GRID_ROWS / 2;
    this.camera.bottom = -GRID_ROWS / 2;
    this.camera.zoom = 1;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  #updateExitFx(dtSec) {
    for (let i = this.activeFx.length - 1; i >= 0; i--) {
      const fx = this.activeFx[i];
      if (fx.delay > 0) {
        fx.delay -= dtSec;
        continue;
      }
      fx.age += dtSec;
      const t = Math.min(1, fx.age / fx.duration);

      if (t >= 1) {
        fx.mesh.visible = false;
        this.activeFx.splice(i, 1);
        continue;
      }

      const inv = 1 - t;
      fx.vy -= 11.5 * dtSec;
      fx.mesh.position.x += fx.vx * dtSec;
      fx.mesh.position.y += fx.vy * dtSec;
      fx.mesh.position.z += fx.vz * dtSec;

      const s = t < 0.22 ? 1 + t * 1.1 : Math.max(0.05, (1 - (t - 0.22) / 0.78) * 1.24);
      fx.mesh.scale.set(s, s, s);
      fx.mesh.rotation.x += fx.spinX * dtSec;
      fx.mesh.rotation.y += fx.spinY * dtSec;
      fx.mesh.rotation.z += fx.spinZ * dtSec;
      fx.mesh.material.opacity = inv;
    }

    for (let i = this.activeBeams.length - 1; i >= 0; i--) {
      const b = this.activeBeams[i];
      b.age += dtSec;
      const t = Math.min(1, b.age / b.duration);
      if (t >= 1) {
        b.mesh.visible = false;
        this.activeBeams.splice(i, 1);
        continue;
      }
      const easeOut = 1 - Math.pow(1 - t, 3);
      b.mesh.scale.set(0.35 + easeOut * 0.95, 1.15 - t * 0.85, 1);
      b.mesh.material.opacity = (1 - t) * 0.88;
    }
  }

  sync(grid, activePiece, ghostCells, flood, elapsedSec = 0, dtSec = 0.016, lockProgress = 0) {
    this.particles.update(dtSec);
    this.#updateExitFx(dtSec);

    if (this.spawnPopTimer > 0) {
      this.spawnPopTimer = Math.max(0, this.spawnPopTimer - dtSec);
    }
    if (this.rotateBounce > 0.005) {
      this.rotateBounce *= Math.exp(-16 * dtSec);
    } else {
      this.rotateBounce = 0;
    }
    if (Math.abs(this.moveTilt) > 0.003) {
      this.moveTilt *= Math.exp(-14 * dtSec);
    } else {
      this.moveTilt = 0;
    }

    // Spring physics for elastic vertical recoil on hard drops & line clears
    const springK = 200;
    const damping = 15;
    const accel = -springK * this.boardRecoilY - damping * this.boardRecoilVel;
    this.boardRecoilVel += accel * dtSec;
    this.boardRecoilY += this.boardRecoilVel * dtSec;
    if (Math.abs(this.boardRecoilY) < 0.001 && Math.abs(this.boardRecoilVel) < 0.01) {
      this.boardRecoilY = 0;
      this.boardRecoilVel = 0;
    }
    this.boardGroup.position.y = THREE.MathUtils.clamp(this.boardRecoilY, -0.35, 0.3);

    const waterRows = flood ? flood.visualWaterRows : 0;
    this.currentWaterRows = waterRows;

    const stackHeight = grid.getStackHeight();
    const clearance = flood ? flood.getClearanceRows(stackHeight) : GRID_ROWS;
    const isWarning = Boolean(flood && flood.isWarning());
    const isFrozen = Boolean(flood && flood.isFrozen());
    const isDrained = Boolean(flood && flood.completed);
    const surgeProgress = flood ? flood.getSurgeProgress() : 0;

    const stateBlend = 1 - Math.exp(-8 * dtSec);
    this.frozenLerp += ((isFrozen ? 1 : 0) - this.frozenLerp) * stateBlend;
    this.urgencyLerp += ((isWarning ? 1 : 0) - this.urgencyLerp) * stateBlend;

    // Animate the full-bleed sunlit coastal backdrop
    this.backdropMat.uniforms.uTime.value = elapsedSec;
    this.backdropMat.uniforms.uUrgency.value = this.urgencyLerp;
    this.backdropMat.uniforms.uFrozen.value = this.frozenLerp;

    // 0. Crisp camera screen shake + brief zoom kick (stays locked edge-to-edge!)
    this.camZoomKick *= Math.exp(-12 * dtSec);
    if (this.camZoomKick < 0.001) this.camZoomKick = 0;
    const targetZoom = 1 + this.camZoomKick;
    if (Math.abs(this.camera.zoom - targetZoom) > 0.0005) {
      this.camera.zoom = targetZoom;
      this.camera.updateProjectionMatrix();
    }

    if (this.shakeIntensity > 0.003) {
      const shakeX = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      const shakeY = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      this.camera.position.set(shakeX, shakeY, this.baseCamPos.z);
      this.shakeIntensity *= Math.pow(0.84, dtSec * 60);
    } else {
      this.shakeIntensity = 0;
      this.camera.position.copy(this.baseCamPos);
    }

    // 1. Ceiling Danger Pulse along top edge when stack nears top
    if (!isDrained && clearance <= 3) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 14);
      this.topRailMat.opacity = 0.45 + pulse * 0.45;
    } else {
      this.topRailMat.opacity = 0;
    }

    // 2. Full-Width Bubbling Sunken Ruins Water + Swimming Clownfish
    const floorY = -GRID_ROWS / 2;
    const platformTopY = floorY + waterRows;
    const pistonHeight = 0.38;
    const pistonBottomY = platformTopY - pistonHeight;
    const waterColHeight = Math.max(0, pistonBottomY - floorY);

    if (waterColHeight > 0.04) {
      this.waterMesh.visible = true;
      this.waterMesh.scale.set(1, waterColHeight + 0.4, 1);
      this.waterMesh.position.set(0, floorY + waterColHeight / 2 - 0.2, 0.05);

      this.waterMat.uniforms.uTime.value = elapsedSec;
      this.waterMat.uniforms.uUrgency.value = this.urgencyLerp;
      this.waterMat.uniforms.uFrozen.value = this.frozenLerp;
      this.waterMat.uniforms.uHeight.value = waterColHeight;

      // Animate cute tropical clownfish swimming smoothly inside the sunken ruins water
      const showFish = waterColHeight > 1.2;
      for (const f of this.fishList) {
        f.mesh.visible = showFish;
        if (!showFish) continue;
        const swimSpeed = isFrozen ? 0.05 : isWarning ? 1.8 : 1.0;
        f.x += f.dir * f.speed * swimSpeed * dtSec;
        if (f.x > GRID_COLS / 2 - 1.1) {
          f.x = GRID_COLS / 2 - 1.1;
          f.dir = -1;
        } else if (f.x < -GRID_COLS / 2 + 1.1) {
          f.x = -GRID_COLS / 2 + 1.1;
          f.dir = 1;
        }
        const bob = Math.sin(elapsedSec * 2.4 + f.phase) * 0.16;
        const fy = THREE.MathUtils.clamp(
          floorY + waterColHeight * f.yFrac + bob,
          floorY + 0.42,
          pistonBottomY - 0.46
        );
        f.mesh.position.set(f.x, fy, 0.18);
        f.mesh.scale.set(f.scale * f.dir, f.scale, 1);
        f.mesh.rotation.z = Math.sin(elapsedSec * 3.8 + f.phase) * 0.06;
      }

      this.tankLight.intensity = isFrozen ? 1.8 : isWarning ? 2.2 : 1.4;
      this.tankLight.color.setHex(isFrozen ? 0xb8f8ff : isWarning ? 0xff7088 : 0x35d4ff);
      this.tankLight.position.y = floorY + waterColHeight * 0.6;

      // Update 44 glossy rising bubbles strictly beneath pistonBottomY
      const showBubbles = waterColHeight > 0.35;
      this.waterBubbleMesh.visible = showBubbles;
      if (showBubbles) {
        const riseSpeedScale = isFrozen
          ? 0.03
          : isWarning
            ? 2.2
            : 1.0 + surgeProgress * 0.55;
        const maxTravel = Math.max(0.15, waterColHeight - 0.24);
        const dummy = this._bubbleDummy;

        this.waterBubbleMat.color.setHex(isWarning ? 0xffe4ea : 0xe4fcff);
        this.waterBubbleMat.emissive.setHex(isWarning ? 0xff94a8 : 0x8ef0ff);

        for (let i = 0; i < WATER_BUBBLE_COUNT; i++) {
          const b = this.waterBubbles[i];
          b.yFrac += (b.speed * riseSpeedScale * dtSec) / Math.max(1.2, waterColHeight * 0.42);
          if (b.yFrac >= 1) {
            b.yFrac -= 1;
            b.baseX = (Math.random() - 0.5) * (GRID_COLS - 0.4);
            b.radius = 0.07 + Math.pow(Math.random(), 1.8) * 0.16;
          }

          const by = floorY + 0.12 + b.yFrac * maxTravel;
          const clampedY = Math.min(by, pistonBottomY - b.radius - 0.04);
          const wobble = Math.sin(elapsedSec * b.wobbleFreq + b.wobblePhase) * b.wobbleAmp;
          const bx = THREE.MathUtils.clamp(
            b.baseX + wobble,
            -GRID_COLS / 2 + 0.18,
            GRID_COLS / 2 - 0.18
          );

          const edgeScale = Math.min(1, b.yFrac * 5.0) * Math.min(1, (1 - b.yFrac) * 6.5);
          const squish = 1 + 0.09 * Math.sin(elapsedSec * 5.5 + b.wobblePhase);
          const r = b.radius * edgeScale;

          dummy.position.set(bx, clampedY, b.z);
          dummy.scale.set(r * squish, r / squish, r);
          dummy.updateMatrix();
          this.waterBubbleMesh.setMatrixAt(i, dummy.matrix);
        }
        this.waterBubbleMesh.instanceMatrix.needsUpdate = true;
      }

      if (!isFrozen) {
        this.bubbleTimer += dtSec;
        const bubbleInterval = isWarning ? 0.02 : Math.max(0.03, 0.05 - surgeProgress * 0.018);
        if (this.bubbleTimer >= bubbleInterval) {
          this.bubbleTimer = 0;
          const burst = isWarning ? 3 : 2;
          for (let b = 0; b < burst; b++) {
            const bx = (Math.random() - 0.5) * (GRID_COLS - 0.5);
            const by = floorY + Math.random() * Math.max(0.15, waterColHeight - 0.25);
            this.particles.emitWaterBubble(bx, by, pistonBottomY - 0.06, isWarning);
          }
        }

        this.foamTimer += dtSec;
        const foamInterval = isWarning ? 0.045 : 0.085;
        if (this.foamTimer >= foamInterval && waterColHeight > 0.28) {
          this.foamTimer = 0;
          const fx = (Math.random() - 0.5) * (GRID_COLS - 0.6);
          this.particles.emitWaterFoam(fx, pistonBottomY, isWarning);
        }
      }
    } else {
      this.waterMesh.visible = false;
      this.waterBubbleMesh.visible = false;
      for (const f of this.fishList) f.mesh.visible = false;
      this.tankLight.intensity = 0.2;
    }

    const tremor =
      !isDrained && !isFrozen && isWarning && waterRows > 0.05
        ? Math.sin(elapsedSec * 48) * 0.04
        : 0;
    this.pistonGroup.position.set(tremor, platformTopY - pistonHeight / 2, 0.08);

    if (isDrained) {
      this.pistonStripMat.color.setHex(0x26cf68);
      this.pistonStripMat.emissive.setHex(0x26cf68);
    } else if (isFrozen) {
      this.pistonStripMat.color.setHex(0x9af6ff);
      this.pistonStripMat.emissive.setHex(0x4be0ff);
    } else if (isWarning) {
      this.pistonStripMat.color.setHex(0xff4d5a);
      this.pistonStripMat.emissive.setHex(0xff3347);
    } else {
      this.pistonStripMat.color.setHex(0x10c8e8);
      this.pistonStripMat.emissive.setHex(0x0ea5e9);
    }

    // 3. Render locked glossy candy blocks with squash-and-stretch + charged glints
    this.glintTimer += dtSec;
    const emitGlintNow = this.glintTimer >= 0.2;
    if (emitGlintNow) this.glintTimer = 0;

    const liveIds = new Set();
    const lerpAlpha = 1 - Math.exp(-20 * dtSec);
    const squashDecay = Math.exp(-13 * dtSec);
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

        const pos = this.gridToWorld(x, vis.gridY, waterRows, 0.08);
        if (pos.y > GRID_ROWS / 2 + 0.7) continue;

        if (emitGlintNow && cell.charged && Math.random() < 0.24) {
          this.particles.emitChargedGlint(pos.x, pos.y);
        }

        const mesh = this.blockPool[blockIdx++];
        mesh.position.set(pos.x, pos.y, pos.z);
        mesh.rotation.set(0, 0, 0);
        mesh.material = cell.charged
          ? this.chargedMaterials[cell.colorKey]
          : this.materials[cell.colorKey];

        const sx = 1 + vis.squash * 0.62;
        const sy = 1 - vis.squash * 0.72;
        const sz = 1 + vis.squash * 0.4;
        mesh.scale.set(sx, sy, sz);
        mesh.visible = true;
      }
    }

    for (const id of this.cellVisuals.keys()) {
      if (!liveIds.has(id)) {
        this.cellVisuals.delete(id);
      }
    }

    // 4. Render active falling piece with juicy spawn pop, move tilt, rotate bounce & lock pulse
    const activeCoordSet = new Set();
    if (activePiece) {
      let spawnScale = 1;
      if (this.spawnPopTimer > 0) {
        const p = 1 - this.spawnPopTimer / 0.18;
        spawnScale = 1 + Math.sin(p * Math.PI) * 0.16 - (1 - p) * 0.46;
      }

      const rotSx = 1 + this.rotateBounce * 0.16;
      const rotSy = 1 - this.rotateBounce * 0.13;
      const rotTwistZ = this.rotateBounce * 0.14;
      const lockPulse = lockProgress > 0 ? 1 - 0.06 * Math.sin(lockProgress * Math.PI * 3.5) : 1;

      const fx = spawnScale * rotSx * lockPulse;
      const fy = spawnScale * rotSy * lockPulse;
      const fz = spawnScale * lockPulse;

      for (const cell of activePiece.getCells()) {
        activeCoordSet.add(`${cell.x},${cell.y}`);
        const pos = this.gridToWorld(cell.x, cell.y, waterRows, 0.16);
        if (pos.y > GRID_ROWS / 2 + 0.6 || cell.x < 0 || cell.x >= GRID_COLS) {
          continue;
        }
        if (blockIdx >= this.blockPool.length) break;

        const mesh = this.blockPool[blockIdx++];
        mesh.position.set(pos.x, pos.y, pos.z);
        mesh.rotation.set(0, 0, this.moveTilt + rotTwistZ);
        mesh.material = cell.charged
          ? this.chargedMaterials[cell.colorKey]
          : this.materials[cell.colorKey];
        mesh.scale.set(fx, fy, fz);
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
        const pos = this.gridToWorld(cell.x, cell.y, waterRows, 0.0);
        if (pos.y > GRID_ROWS / 2 + 0.4 || cell.x < 0 || cell.x >= GRID_COLS) {
          continue;
        }
        if (ghostIdx >= this.ghostPool.length) break;

        const mesh = this.ghostPool[ghostIdx++];
        mesh.position.set(pos.x, pos.y, pos.z);
        mesh.material = this.ghostMaterials[cell.colorKey];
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
    this.beamGeometry.dispose();
    this.backdropMat.uniforms?.uMap?.value?.dispose();
    this.backdropMat.dispose();
    this.waterMat.uniforms?.uRuinsMap?.value?.dispose();
    this.waterMat.dispose();
    if (this.fishGeo) this.fishGeo.dispose();
    if (this.fishMat) this.fishMat.dispose();
    this.waterBubbleGeo.dispose();
    this.waterBubbleMat.dispose();
    this.pistonStripMat.dispose();
    this.topRailMat.dispose();
    if (this.envRenderTarget) this.envRenderTarget.dispose();
    for (const tex of this.ownedTextures) tex.dispose();
    for (const mat of Object.values(this.materials)) mat.dispose();
    for (const mat of Object.values(this.chargedMaterials)) mat.dispose();
    for (const mat of Object.values(this.ghostMaterials)) mat.dispose();
    for (const mesh of this.fxPool) mesh.material.dispose();
    for (const mesh of this.beamPool) mesh.material.dispose();
    this.renderer.dispose();
  }
}
