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

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.positions[i * 3 + 2] = -999;
    }

    this.cursor = 0;

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.colAttr = new THREE.BufferAttribute(this.colors, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('color', this.colAttr);

    this.texture = createSoftParticleTexture();
    this.material = new THREE.PointsMaterial({
      size: 0.4,
      map: this.texture,
      vertexColors: true,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    parentGroup.add(this.points);

    // Normal-blended layer for pressurized steam jets & water mist
    this.mistPositions = new Float32Array(MAX_PARTICLES * 3);
    this.mistColors = new Float32Array(MAX_PARTICLES * 3);
    this.mistVelocities = new Float32Array(MAX_PARTICLES * 3);
    this.mistGravities = new Float32Array(MAX_PARTICLES);
    this.mistDrags = new Float32Array(MAX_PARTICLES);
    this.mistAges = new Float32Array(MAX_PARTICLES);
    this.mistLifetimes = new Float32Array(MAX_PARTICLES);
    this.mistBaseColors = new Float32Array(MAX_PARTICLES * 3);
    this.mistActive = new Uint8Array(MAX_PARTICLES);
    this.mistCursor = 0;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.mistPositions[i * 3 + 2] = -999;
    }

    this.mistGeometry = new THREE.BufferGeometry();
    this.mistPosAttr = new THREE.BufferAttribute(this.mistPositions, 3);
    this.mistColAttr = new THREE.BufferAttribute(this.mistColors, 3);
    this.mistPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.mistColAttr.setUsage(THREE.DynamicDrawUsage);
    this.mistGeometry.setAttribute('position', this.mistPosAttr);
    this.mistGeometry.setAttribute('color', this.mistColAttr);

    this.mistMaterial = new THREE.PointsMaterial({
      size: 0.68,
      map: this.texture,
      vertexColors: true,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.NormalBlending,
      sizeAttenuation: true,
    });

    this.mistPoints = new THREE.Points(this.mistGeometry, this.mistMaterial);
    this.mistPoints.frustumCulled = false;
    parentGroup.add(this.mistPoints);

    this._tmpColor = new THREE.Color();
  }

  #spawnSpark(x, y, z, vx, vy, vz, gravity, drag, life, hexColor) {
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

  #spawnMist(x, y, z, vx, vy, vz, gravity, drag, life, hexColor) {
    const idx = this.mistCursor;
    this.mistCursor = (this.mistCursor + 1) % MAX_PARTICLES;
    const i3 = idx * 3;

    this.mistPositions[i3] = x;
    this.mistPositions[i3 + 1] = y;
    this.mistPositions[i3 + 2] = z;

    this.mistVelocities[i3] = vx;
    this.mistVelocities[i3 + 1] = vy;
    this.mistVelocities[i3 + 2] = vz;

    this._tmpColor.setHex(hexColor);
    this.mistBaseColors[i3] = this._tmpColor.r;
    this.mistBaseColors[i3 + 1] = this._tmpColor.g;
    this.mistBaseColors[i3 + 2] = this._tmpColor.b;
    this.mistColors[i3] = this._tmpColor.r;
    this.mistColors[i3 + 1] = this._tmpColor.g;
    this.mistColors[i3 + 2] = this._tmpColor.b;

    this.mistGravities[idx] = gravity;
    this.mistDrags[idx] = drag;
    this.mistAges[idx] = 0;
    this.mistLifetimes[idx] = life;
    this.mistActive[idx] = 1;
  }

  emitMetalImpact(wx, wy, heavy = false) {
    const count = heavy ? 10 : 5;
    for (let i = 0; i < count; i++) {
      const dir = i % 2 === 0 ? -1 : 1;
      this.#spawnSpark(
        wx + (Math.random() - 0.5) * 0.65,
        wy - 0.42,
        0.35,
        dir * (1.2 + Math.random() * (heavy ? 3.2 : 1.8)),
        0.6 + Math.random() * (heavy ? 2.2 : 1.2),
        0.4 + Math.random() * 0.9,
        -8.5,
        0.94,
        0.24 + Math.random() * 0.22,
        heavy && i % 3 === 0 ? 0xffcb6b : 0xdbe9ff
      );
    }
  }

  emitLineClear(wx, wy, hexColor, multiLine = false) {
    const count = multiLine ? 10 : 6;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (multiLine ? 2.5 : 1.8) + Math.random() * 3.0;
      this.#spawnSpark(
        wx + (Math.random() - 0.5) * 0.5,
        wy + (Math.random() - 0.5) * 0.4,
        0.35,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed + 1.1,
        1.4 + Math.random() * 2.2,
        -7.2,
        0.95,
        0.34 + Math.random() * 0.28,
        multiLine && i % 3 === 0 ? 0xffe082 : hexColor
      );
    }
  }

  /**
   * Pressurized steam & spray venting from both sides of the hydraulic piston when the valve turns down.
   */
  emitValveVent(platformY, intensity = 1) {
    const count = Math.min(44, Math.round(16 * intensity));
    const steamColors = [0xdaf4ff, 0xffffff, 0x89d6ff];
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.#spawnMist(
        side * 5.05,
        platformY - 0.2 + (Math.random() - 0.5) * 0.5,
        0.45,
        side * (2.2 + Math.random() * 3.2),
        1.0 + Math.random() * 2.4,
        0.6 + Math.random() * 1.1,
        0.9,
        0.92,
        0.42 + Math.random() * 0.42,
        steamColors[i % steamColors.length]
      );
    }
  }

  /**
   * Rising pressurized bubbles inside the water column beneath the platform.
   */
  emitWaterBubble(wx, wy, maxY, urgent = false) {
    const speed = (urgent ? 3.2 : 1.9) + Math.random() * 1.6;
    const distToTop = Math.max(0.25, maxY - wy);
    const maxLife = Math.min(urgent ? 0.55 : 0.72, distToTop / speed);
    this.#spawnSpark(
      wx,
      wy,
      0.34,
      (Math.random() - 0.5) * (urgent ? 0.9 : 0.55),
      speed,
      0.06,
      0.8,
      0.98,
      Math.max(0.16, maxLife),
      urgent ? 0xc2f5ff : Math.random() < 0.4 ? 0xb5ecff : 0x5cc8ff
    );
  }

  /**
   * Frothy turbulent foam bubbles churning right under the metal platform bar.
   */
  emitWaterFoam(wx, underBarY, urgent = false) {
    this.#spawnMist(
      wx,
      underBarY - 0.08 - Math.random() * 0.16,
      0.3,
      (Math.random() - 0.5) * (urgent ? 2.0 : 1.15),
      0.15 + Math.random() * 0.35,
      0.05,
      -0.4,
      0.93,
      0.24 + Math.random() * 0.24,
      urgent ? 0xffffff : 0xbceeff
    );
  }

  emitFloorSealBurst() {
    for (let x = -4.5; x <= 4.5; x += 0.9) {
      for (let i = 0; i < 6; i++) {
        this.#spawnMist(
          x + (Math.random() - 0.5) * 0.6,
          -9.8,
          0.45,
          (Math.random() - 0.5) * 4.5,
          1.5 + Math.random() * 3.4,
          0.8 + Math.random() * 1.5,
          -1.5,
          0.93,
          0.55 + Math.random() * 0.45,
          i % 2 === 0 ? 0xffffff : 0x7be0ff
        );
      }
      this.#spawnSpark(
        x,
        -9.7,
        0.5,
        (Math.random() - 0.5) * 5.0,
        2.0 + Math.random() * 4.2,
        1.5 + Math.random() * 1.8,
        -9.0,
        0.94,
        0.45 + Math.random() * 0.35,
        0x78f0b2
      );
    }
  }

  update(dtSec) {
    let sparkDirty = false;
    let mistDirty = false;
    const dragPow = Math.max(0.01, dtSec * 60);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.active[i]) {
        sparkDirty = true;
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

      if (this.mistActive[i]) {
        mistDirty = true;
        this.mistAges[i] += dtSec;
        const life = this.mistLifetimes[i];
        const i3 = i * 3;

        if (this.mistAges[i] >= life) {
          this.mistActive[i] = 0;
          this.mistPositions[i3 + 2] = -999;
          this.mistColors[i3] = 0;
          this.mistColors[i3 + 1] = 0;
          this.mistColors[i3 + 2] = 0;
        } else {
          const drag = Math.pow(this.mistDrags[i], dragPow);
          this.mistVelocities[i3] *= drag;
          this.mistVelocities[i3 + 1] =
            this.mistVelocities[i3 + 1] * drag + this.mistGravities[i] * dtSec;
          this.mistVelocities[i3 + 2] *= drag;

          this.mistPositions[i3] += this.mistVelocities[i3] * dtSec;
          this.mistPositions[i3 + 1] += this.mistVelocities[i3 + 1] * dtSec;
          this.mistPositions[i3 + 2] += this.mistVelocities[i3 + 2] * dtSec;

          const fade = Math.max(0, 1 - this.mistAges[i] / life);
          this.mistColors[i3] = this.mistBaseColors[i3] * fade;
          this.mistColors[i3 + 1] = this.mistBaseColors[i3 + 1] * fade;
          this.mistColors[i3 + 2] = this.mistBaseColors[i3 + 2] * fade;
        }
      }
    }

    if (sparkDirty) {
      this.posAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
    }
    if (mistDirty) {
      this.mistPosAttr.needsUpdate = true;
      this.mistColAttr.needsUpdate = true;
    }
  }

  clear() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.active[i] = 0;
      this.mistActive[i] = 0;
      this.positions[i * 3 + 2] = -999;
      this.mistPositions[i * 3 + 2] = -999;
    }
    this.posAttr.needsUpdate = true;
    this.mistPosAttr.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.mistGeometry.dispose();
    this.mistMaterial.dispose();
    this.texture.dispose();
  }
}
