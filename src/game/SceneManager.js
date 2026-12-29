import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ELEMENT_META, ELEMENTS, GRID_COLS, GRID_ROWS } from './constants.js';

const BLOCK_POOL_SIZE = GRID_COLS * GRID_ROWS + 16;
const GHOST_POOL_SIZE = 8;

export class SceneManager {
  constructor(container) {
    this.container = container;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d1218);

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 120);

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
    this.highlightMaterials = {};
    this.ghostMaterials = {};
    this.#initMaterials();
    this.#initLights();
    this.#buildBoardFrame();

    this.blockPool = [];
    this.ghostPool = [];
    this.#initMeshPools();

    this.resize();
  }

  #initMaterials() {
    for (const key of Object.values(ELEMENTS)) {
      const meta = ELEMENT_META[key];

      this.materials[key] = new THREE.MeshStandardMaterial({
        color: meta.color,
        roughness: meta.roughness,
        metalness: meta.metalness,
      });

      this.highlightMaterials[key] = new THREE.MeshStandardMaterial({
        color: new THREE.Color(meta.highlight),
        emissive: new THREE.Color(meta.color),
        emissiveIntensity: 0.42,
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
    // Solid recessed backplate
    const backplateGeo = new THREE.BoxGeometry(GRID_COLS + 0.16, GRID_ROWS + 0.16, 0.2);
    const backplateMat = new THREE.MeshStandardMaterial({
      color: 0x111720,
      roughness: 0.9,
      metalness: 0.1,
    });
    const backplate = new THREE.Mesh(backplateGeo, backplateMat);
    backplate.position.set(0, 0, -0.62);
    this.boardGroup.add(backplate);

    // Subtle recessed grid cells for crisp visual alignment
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

    // 3D beveled graphite border frame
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

    // Slim top ceiling indicator rail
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
  }

  gridToWorld(x, y, z = 0) {
    return {
      x: x - (GRID_COLS - 1) / 2,
      y: (GRID_ROWS - 1) / 2 - y,
      z,
    };
  }

  resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);

    // Fit full 10x20 board + frame with comfortable padding on both desktop and mobile aspect ratios
    const boardHeight = GRID_ROWS + 2.4;
    const boardWidth = GRID_COLS + 2.4;
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const distForHeight = boardHeight / (2 * Math.tan(vFovRad / 2));
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * this.camera.aspect);
    const distForWidth = boardWidth / (2 * Math.tan(hFovRad / 2));

    const zDist = Math.max(distForHeight, distForWidth, 26);
    this.camera.position.set(0, 0.9, zDist);
    this.camera.lookAt(0, -0.15, 0);
  }

  sync(grid, activePiece, ghostCells = [], highlightKeys = null, elapsedSec = 0) {
    let blockIdx = 0;

    // 1. Render locked grid cells
    for (let y = 0; y < grid.rows; y++) {
      for (let x = 0; x < grid.cols; x++) {
        const cell = grid.cells[y][x];
        if (!cell) {
          continue;
        }
        if (blockIdx >= this.blockPool.length) {
          break;
        }

        const mesh = this.blockPool[blockIdx++];
        const pos = this.gridToWorld(x, y, 0);
        const isHighlighted = highlightKeys ? highlightKeys.has(`${x},${y}`) : false;

        mesh.position.set(pos.x, pos.y, pos.z);
        mesh.material = isHighlighted
          ? this.highlightMaterials[cell.element]
          : this.materials[cell.element];

        if (isHighlighted) {
          const pulse = 0.94 + 0.08 * Math.sin(elapsedSec * 20);
          mesh.scale.set(pulse, pulse, pulse);
        } else {
          mesh.scale.set(1, 1, 1);
        }
        mesh.visible = true;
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
        if (blockIdx >= this.blockPool.length) {
          break;
        }
        const mesh = this.blockPool[blockIdx++];
        const pos = this.gridToWorld(cell.x, cell.y, 0.02);
        mesh.position.set(pos.x, pos.y, pos.z);
        mesh.material = this.materials[cell.element];
        mesh.scale.set(1, 1, 1);
        mesh.visible = true;
      }
    }

    // Hide remaining solid pool meshes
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
        if (activeCoordSet.has(`${cell.x},${cell.y}`)) {
          continue;
        }
        if (ghostIdx >= this.ghostPool.length) {
          break;
        }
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
    this.blockGeometry.dispose();
    this.ghostGeometry.dispose();
    for (const mat of Object.values(this.materials)) {
      mat.dispose();
    }
    for (const mat of Object.values(this.highlightMaterials)) {
      mat.dispose();
    }
    for (const mat of Object.values(this.ghostMaterials)) {
      mat.dispose();
    }
    this.renderer.dispose();
  }
}
