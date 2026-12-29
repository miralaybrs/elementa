import * as THREE from 'three';

const MAX_PARTICLES = 750;

const CONFETTI_COLORS = [
  0x10c8e8,
  0xffb81c,
  0xe84797,
  0x26cf68,
  0xff4d5a,
  0x3b7cff,
  0xff7b24,
  0xfff078,
];

function createSoftParticleTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.42, 'rgba(255, 255, 255, 0.9)');
  grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.3)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function createBubbleSpriteTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const c = size / 2;
  const r = size * 0.43;

  // Translucent glossy bubble fill
  const fillGrad = ctx.createRadialGradient(c - 5, c - 5, 2, c, c, r);
  fillGrad.addColorStop(0, 'rgba(255, 255, 255, 0.25)');
  fillGrad.addColorStop(0.68, 'rgba(215, 250, 255, 0.16)');
  fillGrad.addColorStop(0.9, 'rgba(255, 255, 255, 0.72)');
  fillGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = fillGrad;
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.fill();

  // Crisp bright rim
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(c, c, r - 2.5, 0, Math.PI * 2);
  ctx.stroke();

  // Top-left specular highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.beginPath();
  ctx.ellipse(c - 9, c - 10, 6.5, 3.8, -0.55, 0, Math.PI * 2);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export class ParticleSystem {
  constructor(parentGroup) {
    // Layer 1: Crisp normal-blended vibrant confetti, colored sparks, and splash droplets
    // (Normal blending reads MUCH brighter and punchier against a sunny light background!)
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
    this.bubbleTexture = createBubbleSpriteTexture();
    this.material = new THREE.PointsMaterial({
      size: 0.44,
      map: this.texture,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      blending: THREE.NormalBlending,
      sizeAttenuation: true,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    parentGroup.add(this.points);

    // Layer 2: Glossy water bubbles, sparkling foam, and splash rings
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
      size: 0.54,
      map: this.bubbleTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.NormalBlending,
      sizeAttenuation: true,
    });

    this.mistPoints = new THREE.Points(this.mistGeometry, this.mistMaterial);
    this.mistPoints.frustumCulled = false;
    parentGroup.add(this.mistPoints);

    this._tmpColor = new THREE.Color();
  }

  #spawnPop(x, y, z, vx, vy, vz, gravity, drag, life, hexColor) {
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

  emitDropTrail(wx, startY, endY, hexColor) {
    const span = Math.max(0.5, startY - endY);
    const steps = Math.min(14, Math.max(5, Math.floor(span * 1.15)));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const py = endY + t * span;
      this.#spawnPop(
        wx + (Math.random() - 0.5) * 0.58,
        py,
        0.42,
        (Math.random() - 0.5) * 1.1,
        1.5 + Math.random() * 1.8,
        0.35,
        -1.6,
        0.92,
        0.24 + Math.random() * 0.16,
        i % 2 === 0 ? 0xffffff : hexColor
      );
    }
  }

  emitBlockImpact(wx, wy, hexColor, charged = false, hard = false) {
    const count = charged ? 16 : hard ? 12 : 6;
    for (let i = 0; i < count; i++) {
      const dir = i % 2 === 0 ? -1 : 1;
      this.#spawnPop(
        wx + (Math.random() - 0.5) * 0.72,
        wy - 0.4,
        0.52,
        dir * (1.6 + Math.random() * (hard ? 4.2 : 2.1)),
        1.2 + Math.random() * (hard ? 3.2 : 1.6),
        0.8 + Math.random() * 1.4,
        -9.5,
        0.94,
        0.28 + Math.random() * 0.28,
        charged && i % 2 === 0 ? 0xffe866 : i % 3 === 0 ? 0xffffff : hexColor
      );
    }
  }

  emitLineClear(wx, wy, hexColor, multiLine = false) {
    const count = multiLine ? 18 : 13;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (multiLine ? 3.8 : 2.8) + Math.random() * 4.5;
      const col =
        i % 3 === 0
          ? CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)]
          : i % 4 === 1
            ? 0xffffff
            : hexColor;

      this.#spawnPop(
        wx + (Math.random() - 0.5) * 0.65,
        wy + (Math.random() - 0.5) * 0.5,
        0.62,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed + 2.4,
        2.2 + Math.random() * 3.0,
        -9.0,
        0.95,
        0.48 + Math.random() * 0.44,
        col
      );
    }
  }

  emitRowShockwaveSparks(worldY, multiLine = false) {
    const count = multiLine ? 42 : 26;
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 9.8;
      const col =
        i % 2 === 0
          ? 0xffffff
          : CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)];
      this.#spawnPop(
        x,
        worldY + (Math.random() - 0.5) * 0.35,
        0.78,
        (Math.random() - 0.5) * 5.2,
        (Math.random() - 0.35) * 4.2,
        3.0 + Math.random() * 2.8,
        -5.5,
        0.94,
        0.38 + Math.random() * 0.36,
        col
      );
    }
  }

  emitValveVent(platformY, intensity = 1) {
    const count = Math.min(58, Math.round(24 * intensity));
    const splashColors = [0xffffff, 0xb8f3ff, 0x5be0ff];
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.#spawnMist(
        side * 4.95,
        platformY - 0.15 + (Math.random() - 0.5) * 0.45,
        0.65,
        side * (2.4 + Math.random() * 3.6),
        1.8 + Math.random() * 3.2,
        0.9 + Math.random() * 1.4,
        -2.2,
        0.92,
        0.45 + Math.random() * 0.42,
        splashColors[i % splashColors.length]
      );
    }
  }

  emitFreezeBurst(platformY) {
    const iceColors = [0xffffff, 0xb8f6ff, 0x4be0ff, 0xffe878];
    for (let i = 0; i < 48; i++) {
      const x = (Math.random() - 0.5) * 9.4;
      this.#spawnPop(
        x,
        platformY - 0.25 + (Math.random() - 0.5) * 0.5,
        0.55,
        (Math.random() - 0.5) * 3.6,
        1.8 + Math.random() * 3.6,
        1.0 + Math.random() * 1.5,
        -5.0,
        0.94,
        0.45 + Math.random() * 0.4,
        iceColors[i % iceColors.length]
      );
    }
  }

  emitWaterBubble(wx, wy, maxY, urgent = false) {
    const speed = (urgent ? 3.2 : 1.9) + Math.random() * 1.6;
    const distToTop = Math.max(0.25, maxY - wy);
    const maxLife = Math.min(urgent ? 0.55 : 0.72, distToTop / speed);
    this.#spawnMist(
      wx,
      wy,
      0.38,
      (Math.random() - 0.5) * (urgent ? 0.9 : 0.55),
      speed,
      0.06,
      0.8,
      0.98,
      Math.max(0.16, maxLife),
      urgent ? 0xffe0e6 : Math.random() < 0.55 ? 0xffffff : 0xc2f6ff
    );
  }

  emitWaterFoam(wx, underBarY, urgent = false) {
    this.#spawnMist(
      wx,
      underBarY - 0.08 - Math.random() * 0.16,
      0.34,
      (Math.random() - 0.5) * (urgent ? 2.1 : 1.2),
      0.15 + Math.random() * 0.35,
      0.05,
      -0.4,
      0.93,
      0.24 + Math.random() * 0.24,
      urgent ? 0xffd2dc : 0xffffff
    );
  }

  emitChargedGlint(wx, wy) {
    this.#spawnPop(
      wx + (Math.random() - 0.5) * 0.65,
      wy + (Math.random() - 0.5) * 0.65,
      0.55,
      (Math.random() - 0.5) * 0.7,
      0.8 + Math.random() * 1.1,
      0.2,
      0.3,
      0.96,
      0.32 + Math.random() * 0.22,
      Math.random() < 0.5 ? 0xfff59d : 0xffffff
    );
  }

  emitConfettiShower() {
    for (let i = 0; i < 95; i++) {
      const col = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
      this.#spawnPop(
        (Math.random() - 0.5) * 9.5,
        -8.8 + Math.random() * 2.5,
        0.7,
        (Math.random() - 0.5) * 6.5,
        5.5 + Math.random() * 7.5,
        1.2 + Math.random() * 2.2,
        -9.5,
        0.96,
        0.9 + Math.random() * 0.7,
        col
      );
    }
  }

  update(dtSec) {
    let popDirty = false;
    let mistDirty = false;
    const dragPow = Math.max(0.01, dtSec * 60);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.active[i]) {
        popDirty = true;
        this.ages[i] += dtSec;
        const life = this.lifetimes[i];
        const i3 = i * 3;

        if (this.ages[i] >= life) {
          this.active[i] = 0;
          this.positions[i3 + 2] = -999;
        } else {
          const drag = Math.pow(this.drags[i], dragPow);
          this.velocities[i3] *= drag;
          this.velocities[i3 + 1] = this.velocities[i3 + 1] * drag + this.gravities[i] * dtSec;
          this.velocities[i3 + 2] *= drag;

          this.positions[i3] += this.velocities[i3] * dtSec;
          this.positions[i3 + 1] += this.velocities[i3 + 1] * dtSec;
          this.positions[i3 + 2] += this.velocities[i3 + 2] * dtSec;

          // Keep colors punchy on bright background, fading cleanly toward sky white
          const fade = Math.max(0, 1 - this.ages[i] / life);
          const blend = 1 - fade * fade;
          this.colors[i3] = this.baseColors[i3] * (1 - blend) + 0.9 * blend;
          this.colors[i3 + 1] = this.baseColors[i3 + 1] * (1 - blend) + 0.97 * blend;
          this.colors[i3 + 2] = this.baseColors[i3 + 2] * (1 - blend) + 1.0 * blend;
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
        } else {
          const drag = Math.pow(this.mistDrags[i], dragPow);
          this.mistVelocities[i3] *= drag;
          this.mistVelocities[i3 + 1] =
            this.mistVelocities[i3 + 1] * drag + this.mistGravities[i] * dtSec;
          this.mistVelocities[i3 + 2] *= drag;

          this.mistPositions[i3] += this.mistVelocities[i3] * dtSec;
          this.mistPositions[i3 + 1] += this.mistVelocities[i3 + 1] * dtSec;
          this.mistPositions[i3 + 2] += this.mistVelocities[i3 + 2] * dtSec;
        }
      }
    }

    if (popDirty) {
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
    this.bubbleTexture.dispose();
  }
}
