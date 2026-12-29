import * as THREE from 'three';

const MAX_PARTICLES = 700;

function createSoftParticleTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.38, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.72, 'rgba(255, 255, 255, 0.28)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export class ParticleSystem {
  constructor(parentGroup) {
    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.colors = new Float32Array(MAX_PARTICLES * 3);

    this.velocities = new Float32Array(MAX_PARTICLES * 3);
    this.gravities = new Float32Array(MAX_PARTICLES);
    this.drags = new Float32Array(MAX_PARTICLES);
    this.ages = new Float32Array(MAX_PARTICLES);
    this.lifetimes = new Float32Array(MAX_PARTICLES);
    this.baseColors = new Float32Array(MAX_PARTICLES * 3);
    this.active = new Uint8Array(MAX_PARTICLES);

    // Park inactive particles far off-screen
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.positions[i * 3 + 2] = -999;
    }

    this.cursor = 0;
    this.activeCount = 0;

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.colAttr = new THREE.BufferAttribute(this.colors, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('color', this.colAttr);

    this.texture = createSoftParticleTexture();
    this.material = new THREE.PointsMaterial({
      size: 0.42,
      map: this.texture,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    parentGroup.add(this.points);

    // Secondary normal-blended layer for dark smoke & stone dust so smoke reads visibly dark/gray
    this.smokePositions = new Float32Array(MAX_PARTICLES * 3);
    this.smokeColors = new Float32Array(MAX_PARTICLES * 3);
    this.smokeVelocities = new Float32Array(MAX_PARTICLES * 3);
    this.smokeGravities = new Float32Array(MAX_PARTICLES);
    this.smokeDrags = new Float32Array(MAX_PARTICLES);
    this.smokeAges = new Float32Array(MAX_PARTICLES);
    this.smokeLifetimes = new Float32Array(MAX_PARTICLES);
    this.smokeBaseColors = new Float32Array(MAX_PARTICLES * 3);
    this.smokeActive = new Uint8Array(MAX_PARTICLES);
    this.smokeCursor = 0;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.smokePositions[i * 3 + 2] = -999;
    }

    this.smokeGeometry = new THREE.BufferGeometry();
    this.smokePosAttr = new THREE.BufferAttribute(this.smokePositions, 3);
    this.smokeColAttr = new THREE.BufferAttribute(this.smokeColors, 3);
    this.smokePosAttr.setUsage(THREE.DynamicDrawUsage);
    this.smokeColAttr.setUsage(THREE.DynamicDrawUsage);
    this.smokeGeometry.setAttribute('position', this.smokePosAttr);
    this.smokeGeometry.setAttribute('color', this.smokeColAttr);

    this.smokeMaterial = new THREE.PointsMaterial({
      size: 0.72,
      map: this.texture,
      vertexColors: true,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      blending: THREE.NormalBlending,
      sizeAttenuation: true,
    });

    this.smokePoints = new THREE.Points(this.smokeGeometry, this.smokeMaterial);
    this.smokePoints.frustumCulled = false;
    parentGroup.add(this.smokePoints);

    this._tmpColor = new THREE.Color();
  }

  #spawnAdditive(x, y, z, vx, vy, vz, gravity, drag, life, hexColor) {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;

    const i3 = idx * 3;
    this.positions[i3] = x;
    this.positions[i3 + 1] = y;
    this.positions[i3 + 2] = z;

    this.velocities[i3] = vx;
    this.velocities[i3 + 1] = vy;
    this.velocities[i3 + 2] = vz;

    this._tmpColor.setHex(hexColor);
    this.baseColors[i3] = this._tmpColor.r;
    this.baseColors[i3 + 1] = this._tmpColor.g;
    this.baseColors[i3 + 2] = this._tmpColor.b;
    this.colors[i3] = this._tmpColor.r;
    this.colors[i3 + 1] = this._tmpColor.g;
    this.colors[i3 + 2] = this._tmpColor.b;

    this.gravities[idx] = gravity;
    this.drags[idx] = drag;
    this.ages[idx] = 0;
    this.lifetimes[idx] = life;
    this.active[idx] = 1;
  }

  #spawnSmoke(x, y, z, vx, vy, vz, gravity, drag, life, hexColor) {
    const idx = this.smokeCursor;
    this.smokeCursor = (this.smokeCursor + 1) % MAX_PARTICLES;

    const i3 = idx * 3;
    this.smokePositions[i3] = x;
    this.smokePositions[i3 + 1] = y;
    this.smokePositions[i3 + 2] = z;

    this.smokeVelocities[i3] = vx;
    this.smokeVelocities[i3 + 1] = vy;
    this.smokeVelocities[i3 + 2] = vz;

    this._tmpColor.setHex(hexColor);
    this.smokeBaseColors[i3] = this._tmpColor.r;
    this.smokeBaseColors[i3 + 1] = this._tmpColor.g;
    this.smokeBaseColors[i3 + 2] = this._tmpColor.b;
    this.smokeColors[i3] = this._tmpColor.r;
    this.smokeColors[i3 + 1] = this._tmpColor.g;
    this.smokeColors[i3 + 2] = this._tmpColor.b;

    this.smokeGravities[idx] = gravity;
    this.smokeDrags[idx] = drag;
    this.smokeAges[idx] = 0;
    this.smokeLifetimes[idx] = life;
    this.smokeActive[idx] = 1;
  }

  emitBurn(wx, wy, wz = 0.2) {
    const flameColors = [0xff4b1f, 0xff8c24, 0xffcf40];
    for (let i = 0; i < 16; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.2 + Math.random() * 2.6;
      this.#spawnAdditive(
        wx + (Math.random() - 0.5) * 0.65,
        wy + (Math.random() - 0.5) * 0.65,
        wz + Math.random() * 0.35,
        Math.cos(angle) * speed * 0.7,
        1.4 + Math.random() * 3.1,
        0.4 + Math.random() * 1.4,
        1.2, // buoyant upward pull
        0.95,
        0.38 + Math.random() * 0.36,
        flameColors[i % flameColors.length]
      );
    }

    // Rising charcoal smoke puffs
    const smokeColors = [0x4c4846, 0x6b6460, 0x353231];
    for (let i = 0; i < 10; i++) {
      this.#spawnSmoke(
        wx + (Math.random() - 0.5) * 0.6,
        wy + (Math.random() - 0.3) * 0.5,
        wz + 0.25 + Math.random() * 0.3,
        (Math.random() - 0.5) * 1.2,
        1.1 + Math.random() * 1.8,
        0.3 + Math.random() * 0.7,
        0.9,
        0.96,
        0.55 + Math.random() * 0.45,
        smokeColors[i % smokeColors.length]
      );
    }
  }

  emitSteam(wx, wy, wz = 0.25) {
    const steamColors = [0xdaf3ff, 0xffffff, 0x9fd8f8];
    for (let i = 0; i < 16; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.9 + Math.random() * 2.1;
      this.#spawnSmoke(
        wx + (Math.random() - 0.5) * 0.55,
        wy + (Math.random() - 0.5) * 0.55,
        wz + Math.random() * 0.35,
        Math.cos(angle) * speed,
        1.2 + Math.random() * 2.2,
        0.5 + Math.random() * 1.1,
        1.1,
        0.94,
        0.5 + Math.random() * 0.48,
        steamColors[i % steamColors.length]
      );
    }

    // Sizzle flash sparks
    for (let i = 0; i < 8; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.6 + Math.random() * 2.2;
      this.#spawnAdditive(
        wx,
        wy,
        wz + 0.2,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed + 0.8,
        0.8 + Math.random() * 1.2,
        -2.0,
        0.93,
        0.22 + Math.random() * 0.2,
        i % 2 === 0 ? 0xffffff : 0x7fd8ff
      );
    }
  }

  emitStoneDust(wx, wy, wz = 0.15) {
    const dustColors = [0x9aa4b0, 0x76818f, 0xc3cbd4];
    for (let i = 0; i < 10; i++) {
      const dir = i % 2 === 0 ? -1 : 1;
      this.#spawnSmoke(
        wx + (Math.random() - 0.5) * 0.7,
        wy - 0.42,
        wz + Math.random() * 0.25,
        dir * (0.9 + Math.random() * 2.1),
        0.4 + Math.random() * 1.1,
        0.4 + Math.random() * 0.8,
        -2.2,
        0.92,
        0.34 + Math.random() * 0.28,
        dustColors[i % dustColors.length]
      );
    }
  }

  emitWaterSplash(wx, wy, wz = 0.2) {
    const splashColors = [0x59c2ff, 0x2698e6, 0xb8e6ff];
    for (let i = 0; i < 9; i++) {
      this.#spawnAdditive(
        wx + (Math.random() - 0.5) * 0.55,
        wy + (Math.random() - 0.5) * 0.4,
        wz + Math.random() * 0.25,
        (Math.random() - 0.5) * 3.0,
        1.4 + Math.random() * 2.4,
        0.5 + Math.random() * 1.0,
        -7.5,
        0.96,
        0.28 + Math.random() * 0.24,
        splashColors[i % splashColors.length]
      );
    }
  }

  emitLineClear(wx, wy, hexColor, isChain = false) {
    const count = isChain ? 10 : 6;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (isChain ? 2.4 : 1.7) + Math.random() * 2.8;
      this.#spawnAdditive(
        wx + (Math.random() - 0.5) * 0.5,
        wy + (Math.random() - 0.5) * 0.4,
        0.3,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed + 1.0,
        1.4 + Math.random() * 2.2,
        -6.5,
        0.95,
        0.36 + Math.random() * 0.3,
        isChain && i % 3 === 0 ? 0xffdf7a : hexColor
      );
    }
  }

  emitAmbientEmber(wx, wy) {
    this.#spawnAdditive(
      wx + (Math.random() - 0.5) * 0.6,
      wy + 0.25,
      0.32,
      (Math.random() - 0.5) * 0.5,
      0.9 + Math.random() * 1.2,
      0.15,
      0.6,
      0.98,
      0.42 + Math.random() * 0.35,
      Math.random() < 0.5 ? 0xff7a29 : 0xffc84a
    );
  }

  emitAmbientBubble(wx, wy) {
    this.#spawnAdditive(
      wx + (Math.random() - 0.5) * 0.6,
      wy + (Math.random() - 0.5) * 0.5,
      0.32,
      (Math.random() - 0.5) * 0.35,
      0.45 + Math.random() * 0.6,
      0.12,
      0.2,
      0.98,
      0.35 + Math.random() * 0.3,
      0x8cd8ff
    );
  }

  update(dtSec) {
    let addDirty = false;
    let smokeDirty = false;
    const dragPow = Math.max(0.01, dtSec * 60);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.active[i]) {
        addDirty = true;
        this.ages[i] += dtSec;
        const life = this.lifetimes[i];
        const i3 = i * 3;

        if (this.ages[i] >= life) {
          this.active[i] = 0;
          this.positions[i3 + 2] = -999;
          this.colors[i3] = 0;
          this.colors[i3 + 1] = 0;
          this.colors[i3 + 2] = 0;
        } else {
          const drag = Math.pow(this.drags[i], dragPow);
          this.velocities[i3] *= drag;
          this.velocities[i3 + 1] = this.velocities[i3 + 1] * drag + this.gravities[i] * dtSec;
          this.velocities[i3 + 2] *= drag;

          this.positions[i3] += this.velocities[i3] * dtSec;
          this.positions[i3 + 1] += this.velocities[i3 + 1] * dtSec;
          this.positions[i3 + 2] += this.velocities[i3 + 2] * dtSec;

          const fade = Math.max(0, 1 - this.ages[i] / life);
          const intensity = fade * fade;
          this.colors[i3] = this.baseColors[i3] * intensity;
          this.colors[i3 + 1] = this.baseColors[i3 + 1] * intensity;
          this.colors[i3 + 2] = this.baseColors[i3 + 2] * intensity;
        }
      }

      if (this.smokeActive[i]) {
        smokeDirty = true;
        this.smokeAges[i] += dtSec;
        const life = this.smokeLifetimes[i];
        const i3 = i * 3;

        if (this.smokeAges[i] >= life) {
          this.smokeActive[i] = 0;
          this.smokePositions[i3 + 2] = -999;
          this.smokeColors[i3] = 0;
          this.smokeColors[i3 + 1] = 0;
          this.smokeColors[i3 + 2] = 0;
        } else {
          const drag = Math.pow(this.smokeDrags[i], dragPow);
          this.smokeVelocities[i3] *= drag;
          this.smokeVelocities[i3 + 1] =
            this.smokeVelocities[i3 + 1] * drag + this.smokeGravities[i] * dtSec;
          this.smokeVelocities[i3 + 2] *= drag;

          this.smokePositions[i3] += this.smokeVelocities[i3] * dtSec;
          this.smokePositions[i3 + 1] += this.smokeVelocities[i3 + 1] * dtSec;
          this.smokePositions[i3 + 2] += this.smokeVelocities[i3 + 2] * dtSec;

          const fade = Math.max(0, 1 - this.smokeAges[i] / life);
          this.smokeColors[i3] = this.smokeBaseColors[i3] * fade;
          this.smokeColors[i3 + 1] = this.smokeBaseColors[i3 + 1] * fade;
          this.smokeColors[i3 + 2] = this.smokeBaseColors[i3 + 2] * fade;
        }
      }
    }

    if (addDirty) {
      this.posAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
    }
    if (smokeDirty) {
      this.smokePosAttr.needsUpdate = true;
      this.smokeColAttr.needsUpdate = true;
    }
  }

  clear() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.active[i] = 0;
      this.smokeActive[i] = 0;
      this.positions[i * 3 + 2] = -999;
      this.smokePositions[i * 3 + 2] = -999;
    }
    this.posAttr.needsUpdate = true;
    this.smokePosAttr.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.smokeGeometry.dispose();
    this.smokeMaterial.dispose();
    this.texture.dispose();
  }
}
