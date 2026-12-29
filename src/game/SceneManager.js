import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BLOCK_COLORS, GRID_COLS, GRID_ROWS } from './constants.js';
import {
  createAnimatedBackdropMaterial,
  createBarrierTexture,
  createBlockMaterials,
  createStudioEnvMap,
  createWaterShaderMaterial,
} from './Materials.js';
import { ParticleSystem } from './ParticleSystem.js';

const BLOCK_POOL_SIZE = GRID_COLS * GRID_ROWS + 16;
const GHOST_POOL_SIZE = 8;
const FX_POOL_SIZE = 48;
const WATER_BUBBLE_COUNT = 44;

export class SceneManager {
  constructor(container) {
    this.container = container;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 120);
    this.baseCamPos = new THREE.Vector3(0, 0.7, 28);
    this.shakeIntensity = 0;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.container.appendChild(this.renderer.domElement);

    this.envRenderTarget = createStudioEnvMap(this.renderer);
    this.scene.environment = this.envRenderTarget.texture;

    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);

    this.blockGeometry = new RoundedBoxGeometry(0.93, 0.93, 0.93, 3, 0.13);
    this.ghostGeometry = new RoundedBoxGeometry(0.84, 0.84, 0.84, 2, 0.1);

    const { materials, chargedMaterials, ghostMaterials, textures } = createBlockMaterials();
    this.materials = materials;
    this.chargedMaterials = chargedMaterials;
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
    this.glintTimer = 0;
    this.currentWaterRows = 0;
    this.frozenLerp = 0;
    this.urgencyLerp = 0;

    // Juicy active-piece spring animations
    this.spawnPopTimer = 0;
    this.rotateBounce = 0;

    this._projVec = new THREE.Vector3();

    this.resize();
  }

  #initLights() {
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x7fd4ff, 1.15);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.25);
    keyLight.position.set(7, 15, 18);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x9be6ff, 0.65);
    fillLight.position.set(-10, -4, 14);
    this.scene.add(fillLight);

    this.tankLight = new THREE.PointLight(0x4be2ff, 1.4, 15, 1.5);
    this.tankLight.position.set(0, -8.5, 2.2);
    this.scene.add(this.tankLight);
  }

  #buildBoardFrame() {
    const backplateGeo = new THREE.BoxGeometry(GRID_COLS + 0.18, GRID_ROWS + 0.18, 0.2);
    const backplateMat = new THREE.MeshStandardMaterial({
      color: 0xc2ecff,
      roughness: 0.3,
      metalness: 0.05,
    });
    const backplate = new THREE.Mesh(backplateGeo, backplateMat);
    backplate.position.set(0, 0, -0.64);
    this.boardGroup.add(backplate);

    // Living sunlit coastal-aurora animated GLSL backdrop (replaces static checkerboard)
    this.backdropMat = createAnimatedBackdropMaterial(GRID_COLS, GRID_ROWS);
    const backdropPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(GRID_COLS, GRID_ROWS),
      this.backdropMat
    );
    backdropPlane.position.set(0, 0, -0.51);
    this.boardGroup.add(backdropPlane);

    // Translucent frosted liquid-glass rounded frame rails
    const frameMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4fcff,
      roughness: 0.12,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.78,
    });

    const railThickness = 0.38;
    const railDepth = 1.32;

    const sideGeo = new RoundedBoxGeometry(
      railThickness,
      GRID_ROWS + railThickness * 2,
      railDepth,
      2,
      0.1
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
      0.1
    );
    const bottomRail = new THREE.Mesh(bottomGeo, frameMat);
    bottomRail.position.set(0, -(GRID_ROWS / 2 + railThickness / 2), -0.02);
    this.boardGroup.add(bottomRail);

    // Delicate luminous crystal 1m / 5m depth ruler tick marks along inner walls
    const tickMatMinor = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.52,
    });
    const tickMatMajor = new THREE.MeshBasicMaterial({
      color: 0x0c88d4,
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

    // Top ceiling glass rail (luminous sky aqua normally, pulsing coral-rose in danger!)
    const topGeo = new RoundedBoxGeometry(GRID_COLS + railThickness * 2, 0.24, 0.78, 2, 0.08);
    this.topRailMat = new THREE.MeshPhysicalMaterial({
      color: 0x56c8ff,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
      roughness: 0.14,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
      transparent: true,
      opacity: 0.88,
    });
    const topRail = new THREE.Mesh(topGeo, this.topRailMat);
    topRail.position.set(0, GRID_ROWS / 2 + 0.14, 0.02);
    this.boardGroup.add(topRail);
  }

  #buildHydraulicsMeshes() {
    // 1. Gleaming chrome hydraulic rods visible through the sunlit crystal water
    const rodGeo = new THREE.CylinderGeometry(0.16, 0.16, 1, 14);
    const rodMat = new THREE.MeshStandardMaterial({
      color: 0xeef9ff,
      roughness: 0.12,
      metalness: 0.88,
    });
    this.leftRod = new THREE.Mesh(rodGeo, rodMat);
    this.leftRod.position.set(-2.9, -10, -0.22);
    this.boardGroup.add(this.leftRod);

    this.rightRod = new THREE.Mesh(rodGeo, rodMat);
    this.rightRod.position.set(2.9, -10, -0.22);
    this.boardGroup.add(this.rightRod);

    // 2. Custom GLSL Tropical Crystal Lagoon Water Shader (with layered underwater bubbles)
    const waterGeo = new THREE.BoxGeometry(GRID_COLS - 0.06, 1, 0.94);
    this.waterMat = createWaterShaderMaterial();
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    this.waterMesh.position.set(0, -10, -0.02);
    this.boardGroup.add(this.waterMesh);

    // 3. 3D Glossy Instanced Rising Bubbles inside the water column (1 single draw call!)
    this.waterBubbleGeo = new THREE.SphereGeometry(1, 14, 12);
    this.waterBubbleMat = new THREE.MeshPhysicalMaterial({
      color: 0xd8faff,
      emissive: new THREE.Color(0x88ebff),
      emissiveIntensity: 0.24,
      roughness: 0.04,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.62,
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
        baseX: (Math.random() - 0.5) * (GRID_COLS - 0.9),
        yFrac: Math.random(),
        z: 0.14 + Math.random() * 0.34,
        radius: 0.065 + Math.pow(Math.random(), 1.8) * 0.16,
        speed: 0.22 + Math.random() * 0.36,
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleFreq: 2.2 + Math.random() * 2.4,
        wobbleAmp: 0.08 + Math.random() * 0.16,
      });
    }

    // 4. Sleek Pearl-Glass & Sunlit Stripe Floating Platform Deck + glowing LED bar
    this.pistonGroup = new THREE.Group();
    const barrierTex = createBarrierTexture();
    this.ownedTextures.push(barrierTex);

    const slabGeo = new RoundedBoxGeometry(GRID_COLS - 0.02, 0.44, 1.2, 2, 0.09);
    const slabMat = new THREE.MeshPhysicalMaterial({
      map: barrierTex,
      roughness: 0.16,
      metalness: 0.1,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
    });
    const slab = new THREE.Mesh(slabGeo, slabMat);
    this.pistonGroup.add(slab);

    const stripGeo = new THREE.BoxGeometry(GRID_COLS - 0.55, 0.1, 0.08);
    this.pistonStripMat = new THREE.MeshStandardMaterial({
      color: 0x16c2f5,
      emissive: new THREE.Color(0x16c2f5),
      emissiveIntensity: 0.72,
      roughness: 0.14,
    });
    const strip = new THREE.Mesh(stripGeo, this.pistonStripMat);
    strip.position.set(0, 0.06, 0.58);
    this.pistonGroup.add(strip);

    // Glossy crystal-aqua side guide collars
    const collarGeo = new RoundedBoxGeometry(0.32, 0.58, 1.28, 2, 0.09);
    const collarMat = new THREE.MeshPhysicalMaterial({
      color: 0x32c4ff,
      roughness: 0.14,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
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
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0,
        roughness: 0.2,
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

  gridToWorld(x, y, waterRows = 0, z = 0) {
    return {
      x: x - (GRID_COLS - 1) / 2,
      y: (GRID_ROWS - 1) / 2 - y + waterRows,
      z,
    };
  }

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

  triggerSpawnPop() {
    this.spawnPopTimer = 0.18;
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
      const startPos = this.gridToWorld(a.x, a.y, waterRows, 0);
      const endPos = this.gridToWorld(b.x, b.y, waterRows, 0);
      const hex = BLOCK_COLORS[a.colorKey]?.color ?? 0x10c8e8;
      this.particles.emitDropTrail(endPos.x, startPos.y, endPos.y, hex);
    }
  }

  #spawnExitBlock(x, y, colorKey, waterRows, staggerDelay = 0) {
    const mesh = this.fxPool.find((m) => !m.visible);
    if (!mesh) return;

    const pos = this.gridToWorld(x, y, waterRows, 0.12);
    const meta = BLOCK_COLORS[colorKey] ?? BLOCK_COLORS.I;

    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.rotation.set(0, 0, 0);
    mesh.scale.set(1, 1, 1);

    mesh.material.color.setHex(meta.color);
    mesh.material.emissive.setHex(0xffffff);
    mesh.material.emissiveIntensity = 0.55;
    mesh.material.opacity = 1;
    mesh.visible = true;

    this.activeFx.push({
      mesh,
      delay: staggerDelay,
      age: 0,
      duration: 0.36,
      spinX: (Math.random() - 0.5) * 9,
      spinY: (Math.random() - 0.5) * 9,
      vx: (Math.random() - 0.5) * 2.4,
      vy: 1.8 + Math.random() * 1.8,
      vz: 3.0 + Math.random() * 1.6,
    });
  }

  triggerLockEffect(lockedCells, waterRows, isHardDrop = false) {
    let anyCharged = false;

    for (const cell of lockedCells) {
      if (cell.charged) anyCharged = true;
      const meta = BLOCK_COLORS[cell.colorKey] ?? BLOCK_COLORS.I;

      this.cellVisuals.set(cell.id, {
        gridY: cell.y,
        squash: isHardDrop ? 0.34 : 0.2,
      });

      const pos = this.gridToWorld(cell.x, cell.y, waterRows, 0);
      this.particles.emitBlockImpact(pos.x, pos.y, meta.color, cell.charged, isHardDrop);
    }

    if (isHardDrop) {
      this.addScreenShake(anyCharged ? 0.22 : 0.14);
    } else if (anyCharged) {
      this.addScreenShake(0.08);
    }
  }

  triggerLineClearEffects(clearedCells, waterRows, lineCount) {
    const multiLine = lineCount >= 2;
    for (const item of clearedCells) {
      const pos = this.gridToWorld(item.x, item.y, waterRows, 0.18);
      const meta = BLOCK_COLORS[item.colorKey] ?? BLOCK_COLORS.I;
      this.particles.emitLineClear(pos.x, pos.y, meta.color, multiLine);
      this.#spawnExitBlock(item.x, item.y, item.colorKey, waterRows, item.x * 0.014);
      this.cellVisuals.delete(item.id);
    }

    const platformWorldY = -GRID_ROWS / 2 + waterRows;
    this.particles.emitValveVent(platformWorldY, 1.0 + lineCount * 0.45);
    this.addScreenShake(Math.min(0.36, 0.15 + lineCount * 0.07));
  }

  triggerWaterRiseEffect(waterRows) {
    const platformWorldY = -GRID_ROWS / 2 + waterRows;
    this.particles.emitValveVent(platformWorldY, 1.05);
    this.addScreenShake(0.24);
  }

  triggerPumpEffect(waterRows) {
    const platformWorldY = -GRID_ROWS / 2 + waterRows;
    this.particles.emitFreezeBurst(platformWorldY);
    this.particles.emitValveVent(platformWorldY, 1.6);
    this.addScreenShake(0.2);
  }

  triggerFloorSealEffect() {
    this.particles.emitConfettiShower();
    this.addScreenShake(0.28);
  }

  resetEffects() {
    this.cellVisuals.clear();
    this.particles.clear();
    this.shakeIntensity = 0;
    this.spawnPopTimer = 0;
    this.rotateBounce = 0;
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
      fx.vy -= 9.5 * dtSec;
      fx.mesh.position.x += fx.vx * dtSec;
      fx.mesh.position.y += fx.vy * dtSec;
      fx.mesh.position.z += fx.vz * dtSec;

      const s = t < 0.2 ? 1 + t * 0.9 : Math.max(0.05, (1 - (t - 0.2) / 0.8) * 1.18);
      fx.mesh.scale.set(s, s, s);
      fx.mesh.rotation.x += fx.spinX * dtSec;
      fx.mesh.rotation.y += fx.spinY * dtSec;
      fx.mesh.material.opacity = inv;
    }
  }

  sync(grid, activePiece, ghostCells, flood, elapsedSec = 0, dtSec = 0.016, lockProgress = 0) {
    this.particles.update(dtSec);
    this.#updateExitFx(dtSec);

    if (this.spawnPopTimer > 0) {
      this.spawnPopTimer = Math.max(0, this.spawnPopTimer - dtSec);
    }
    if (this.rotateBounce > 0.005) {
      this.rotateBounce *= Math.exp(-18 * dtSec);
    } else {
      this.rotateBounce = 0;
    }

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

    // Animate the living sunlit coastal backdrop
    this.backdropMat.uniforms.uTime.value = elapsedSec;
    this.backdropMat.uniforms.uUrgency.value = this.urgencyLerp;
    this.backdropMat.uniforms.uFrozen.value = this.frozenLerp;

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

    // 1. Ceiling Danger Rail pulse when stack nears top
    if (!isDrained && clearance <= 3) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 14);
      this.topRailMat.color.setHex(0xff4d5a);
      this.topRailMat.emissive.setHex(0xff384c);
      this.topRailMat.emissiveIntensity = 0.35 + pulse * 0.65;
    } else {
      this.topRailMat.color.setHex(0x56c8ff);
      this.topRailMat.emissive.setHex(0x000000);
      this.topRailMat.emissiveIntensity = 0;
    }

    // 2. Tropical Crystal Lagoon GLSL Water Volume + 3D Rising Bubbles + Chrome Rods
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

      this.tankLight.intensity = isFrozen ? 1.8 : isWarning ? 2.1 : 1.3;
      this.tankLight.color.setHex(isFrozen ? 0xb8f8ff : isWarning ? 0xff7088 : 0x35d4ff);
      this.tankLight.position.y = floorY + waterColHeight * 0.6;

      // Update 44 3D glossy rising bubbles strictly beneath pistonBottomY
      const showBubbles = waterColHeight > 0.35;
      this.waterBubbleMesh.visible = showBubbles;
      if (showBubbles) {
        const riseSpeedScale = isFrozen
          ? 0.03
          : isWarning
            ? 2.15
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
            b.baseX = (Math.random() - 0.5) * (GRID_COLS - 0.9);
            b.radius = 0.065 + Math.pow(Math.random(), 1.8) * 0.16;
          }

          const by = floorY + 0.12 + b.yFrac * maxTravel;
          const clampedY = Math.min(by, pistonBottomY - b.radius - 0.04);
          const wobble = Math.sin(elapsedSec * b.wobbleFreq + b.wobblePhase) * b.wobbleAmp;
          const bx = THREE.MathUtils.clamp(b.baseX + wobble, -GRID_COLS / 2 + 0.32, GRID_COLS / 2 - 0.32);

          // Gentle fade-in at bottom & pop-shrink right under the barrier
          const edgeScale =
            Math.min(1, b.yFrac * 5.0) * Math.min(1, (1 - b.yFrac) * 6.5);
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
        const foamInterval = isWarning ? 0.045 : 0.085;
        if (this.foamTimer >= foamInterval && waterColHeight > 0.28) {
          this.foamTimer = 0;
          const fx = (Math.random() - 0.5) * (GRID_COLS - 0.9);
          this.particles.emitWaterFoam(fx, pistonBottomY, isWarning);
        }
      }
    } else {
      this.waterMesh.visible = false;
      this.waterBubbleMesh.visible = false;
      this.leftRod.visible = false;
      this.rightRod.visible = false;
      this.tankLight.intensity = 0.2;
    }

    const tremor =
      !isDrained && !isFrozen && isWarning && waterRows > 0.05
        ? Math.sin(elapsedSec * 48) * 0.035
        : 0;
    this.pistonGroup.position.set(tremor, platformTopY - pistonHeight / 2, 0.02);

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

    // 3. Render locked glossy colorful blocks with squash-and-stretch + charged glints
    this.glintTimer += dtSec;
    const emitGlintNow = this.glintTimer >= 0.22;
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

        const pos = this.gridToWorld(x, vis.gridY, waterRows, 0);
        if (pos.y > GRID_ROWS / 2 + 0.7) continue;

        if (emitGlintNow && cell.charged && Math.random() < 0.22) {
          this.particles.emitChargedGlint(pos.x, pos.y);
        }

        const mesh = this.blockPool[blockIdx++];
        mesh.position.set(pos.x, pos.y, pos.z);
        mesh.material = cell.charged
          ? this.chargedMaterials[cell.colorKey]
          : this.materials[cell.colorKey];

        const sx = 1 + vis.squash * 0.6;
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

    // 4. Render active falling piece with juicy spawn pop-in, rotate spring, & lock-delay pulse
    const activeCoordSet = new Set();
    if (activePiece) {
      let spawnScale = 1;
      if (this.spawnPopTimer > 0) {
        const p = 1 - this.spawnPopTimer / 0.18;
        // Elastic pop overshoot: 0.45 -> 1.1 -> 1.0
        spawnScale = 1 + Math.sin(p * Math.PI) * 0.14 - (1 - p) * 0.45;
      }

      const rotSx = 1 + this.rotateBounce * 0.14;
      const rotSy = 1 - this.rotateBounce * 0.11;
      const lockPulse = lockProgress > 0 ? 1 - 0.05 * Math.sin(lockProgress * Math.PI * 3) : 1;

      const fx = spawnScale * rotSx * lockPulse;
      const fy = spawnScale * rotSy * lockPulse;
      const fz = spawnScale * lockPulse;

      for (const cell of activePiece.getCells()) {
        activeCoordSet.add(`${cell.x},${cell.y}`);
        const pos = this.gridToWorld(cell.x, cell.y, waterRows, 0.04);
        if (pos.y > GRID_ROWS / 2 + 0.6 || cell.x < 0 || cell.x >= GRID_COLS) {
          continue;
        }
        if (blockIdx >= this.blockPool.length) break;

        const mesh = this.blockPool[blockIdx++];
        mesh.position.set(pos.x, pos.y, pos.z);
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

    // 5. Render whisper-subtle colored ghost preview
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
    this.backdropMat.dispose();
    this.waterMat.dispose();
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
    this.renderer.dispose();
  }
}
