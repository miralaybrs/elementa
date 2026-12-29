import * as THREE from 'three';
import { BLOCK_COLORS, SHAPE_KEYS } from './constants.js';

/**
 * Bright sunny daylight softbox studio environment map for juicy glossy toy-gem specular shine.
 */
export function createStudioEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x9be2ff);

  const panels = [
    { pos: [0, 9, 6], rot: [Math.PI / 3, 0, 0], size: [18, 8], color: 0xffffff },
    { pos: [-10, 4, 5], rot: [0, Math.PI / 2.4, 0], size: [10, 12], color: 0xfff5d6 },
    { pos: [10, 3, 5], rot: [0, -Math.PI / 2.4, 0], size: [10, 12], color: 0xc2f2ff },
    { pos: [0, -9, 6], rot: [-Math.PI / 2.5, 0, 0], size: [14, 6], color: 0x45d1ff },
  ];

  const disposables = [];
  for (const p of panels) {
    const geo = new THREE.PlaneGeometry(p.size[0], p.size[1]);
    const mat = new THREE.MeshBasicMaterial({ color: p.color, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
    mesh.rotation.set(p.rot[0], p.rot[1], p.rot[2]);
    envScene.add(mesh);
    disposables.push(geo, mat);
  }

  const rt = pmrem.fromScene(envScene, 0.04);
  for (const d of disposables) d.dispose();
  pmrem.dispose();
  return rt;
}

function drawFourPointStar(ctx, cx, cy, outerR, innerR) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function createGlossyBlockTexture(colorKey, charged = false) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const meta = BLOCK_COLORS[colorKey];

  // Rich juicy vertical gradient
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, meta.light);
  grad.addColorStop(0.45, meta.cssColor);
  grad.addColorStop(1, meta.dark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Soft glossy pill inner bevel (tactile Nintendo / arcade toy brick look)
  const pad = 20;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(pad, pad, size - pad * 2, size - pad * 2, 34);
  const innerGrad = ctx.createLinearGradient(pad, pad, pad, size - pad);
  innerGrad.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
  innerGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0.08)');
  innerGrad.addColorStop(0.75, 'rgba(0, 0, 0, 0.05)');
  innerGrad.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
  ctx.fillStyle = innerGrad;
  ctx.fill();

  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.stroke();
  ctx.restore();

  // Crisp top-left candy specular reflection highlight
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.beginPath();
  ctx.ellipse(88, 56, 48, 17, -0.18, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.beginPath();
  ctx.arc(54, 48, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Supercharged star emblem for 2x Pump Energy bonus pieces
  if (charged) {
    ctx.save();
    ctx.strokeStyle = '#fff5b8';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.roundRect(14, 14, size - 28, size - 28, 36);
    ctx.stroke();

    // Glowing white-gold 4-point star in the center
    ctx.shadowColor = 'rgba(255, 240, 140, 0.9)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#fffbe0';
    drawFourPointStar(ctx, size / 2, size / 2 + 4, 46, 17);
    ctx.fill();
    ctx.restore();
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function createBlockMaterials() {
  const materials = {};
  const chargedMaterials = {};
  const ghostMaterials = {};
  const textures = [];

  for (const key of SHAPE_KEYS) {
    const meta = BLOCK_COLORS[key];

    const normalMap = createGlossyBlockTexture(key, false);
    const chargedMap = createGlossyBlockTexture(key, true);
    textures.push(normalMap, chargedMap);

    materials[key] = new THREE.MeshStandardMaterial({
      map: normalMap,
      roughness: 0.2,
      metalness: 0.08,
      envMapIntensity: 0.9,
    });

    chargedMaterials[key] = new THREE.MeshStandardMaterial({
      map: chargedMap,
      emissive: new THREE.Color(meta.color),
      emissiveIntensity: 0.26,
      roughness: 0.14,
      metalness: 0.14,
      envMapIntensity: 1.15,
    });

    ghostMaterials[key] = new THREE.MeshStandardMaterial({
      color: meta.color,
      emissive: new THREE.Color(meta.color),
      emissiveIntensity: 0.05,
      transparent: true,
      opacity: 0.15,
      roughness: 0.4,
      metalness: 0.0,
      depthWrite: false,
    });
  }

  return { materials, chargedMaterials, ghostMaterials, textures };
}

/**
 * Cheerful sunlit poolside/arcade buoyant platform deck texture (crisp white-sky & sunny stripes).
 */
export function createBarrierTexture() {
  const w = 512;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.55, '#dff3ff');
  grad.addColorStop(1, '#9ad1f5');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Playful sunny amber & turquoise diagonal stripes along lower trim
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, h - 20, w, 20);
  ctx.clip();
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(0, h - 20, w, 20);
  ctx.fillStyle = '#ffd043';
  for (let x = -36; x < w + 36; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + 16, h);
    ctx.lineTo(x + 28, h - 20);
    ctx.lineTo(x + 12, h - 20);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.fillRect(0, 0, w, 5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Single-draw-call bright, airy sunlit sky-blue chamber grid texture (1 draw call instead of 200!).
 */
export function createChamberBackplateTexture(cols = 10, rows = 20) {
  const cellPx = 48;
  const w = cols * cellPx;
  const h = rows * cellPx;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Bright soft-sky vertical gradient background inside the chamber
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#eef9ff');
  bg.addColorStop(0.55, '#dff3ff');
  bg.addColorStop(1, '#cbeaff');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const px = x * cellPx;
      const py = y * cellPx;
      ctx.fillStyle =
        (x + y) % 2 === 0 ? 'rgba(255, 255, 255, 0.56)' : 'rgba(186, 228, 255, 0.34)';
      ctx.beginPath();
      ctx.roundRect(px + 2.5, py + 2.5, cellPx - 5, cellPx - 5, 6);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Custom lightweight GLSL fragment shader for sparkling sunlit Tropical Crystal Lagoon water:
 * - Luminous turquoise-aqua swimming-pool caustics & shimmering sunlight rays
 * - Crisp bubbly white foam meniscus right below the barrier deck
 * - Bright energetic coral-pink pulse on final 3s surge warning
 * - Sparkling glacier-crystal frost shader when frozen by the Pump!
 */
export function createWaterShaderMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uUrgency: { value: 0 },
      uFrozen: { value: 0 },
      uHeight: { value: 4.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision mediump float;
      uniform float uTime;
      uniform float uUrgency;
      uniform float uFrozen;
      uniform float uHeight;

      varying vec2 vUv;

      float wavePattern(vec2 p, float t) {
        float w1 = sin(p.x * 5.0 + t * 2.2 + sin(p.y * 3.2 - t * 1.5));
        float w2 = sin(p.x * 8.8 - t * 2.8 + cos(p.y * 4.5 + t * 1.9));
        float w3 = cos((p.x + p.y) * 6.2 - t * 2.3);
        return (w1 * 0.45 + w2 * 0.35 + w3 * 0.2) * 0.5 + 0.5;
      }

      void main() {
        float speed = mix(1.05, 2.45, uUrgency);
        float t = uTime * mix(speed, 0.08, uFrozen);

        vec2 p = vec2(vUv.x * 2.2, vUv.y * max(1.0, uHeight * 0.46));

        float c1 = wavePattern(p, t);
        float c2 = wavePattern(p * 1.45 + vec2(0.65, -t * 0.3), t * 1.25);
        float caustics = pow(c1 * c2, 1.55) * 1.55;

        // Vibrant sunny tropical pool palette
        vec3 deepCol = vec3(0.0, 0.52, 0.86);
        vec3 midCol  = vec3(0.06, 0.74, 0.96);
        vec3 topCol  = vec3(0.38, 0.92, 1.0);

        vec3 baseWater = mix(deepCol, midCol, smoothstep(0.0, 0.6, vUv.y));
        baseWater = mix(baseWater, topCol, smoothstep(0.5, 1.0, vUv.y));

        // Sparkling sunlit caustic ribbons
        vec3 color = baseWater + vec3(0.76, 0.98, 1.0) * caustics * (0.34 + 0.22 * uUrgency);

        // Bright bouncy white foam crest right underneath the platform bar
        float foamWave = 0.036 * sin(vUv.x * 22.0 + t * 4.6) + 0.02 * cos(vUv.x * 36.0 - t * 5.8);
        float meniscus = smoothstep(0.83 + foamWave, 0.99, vUv.y);
        color = mix(color, vec3(0.96, 1.0, 1.0), meniscus * (0.78 + 0.2 * uUrgency));

        // Vibrant coral-red warning surge pulse in final 3 seconds
        if (uUrgency > 0.01) {
          float pulse = 0.5 + 0.5 * sin(uTime * 13.0);
          vec3 warnTint = vec3(1.0, 0.32, 0.44);
          color = mix(color, warnTint, uUrgency * (0.28 + 0.32 * pulse) * smoothstep(0.35, 1.0, vUv.y));
        }

        // Sparkling ice-pop crystal frost when Frozen by Emergency Pump
        if (uFrozen > 0.01) {
          float facet = abs(sin((vUv.x * 7.5 + vUv.y * 5.0) * 3.14159));
          float glint = pow(facet, 5.0) * 0.5;
          vec3 iceCol = mix(vec3(0.55, 0.88, 1.0), vec3(0.92, 0.99, 1.0), vUv.y * 0.65 + 0.25);
          iceCol += vec3(1.0) * glint;
          color = mix(color, iceCol, uFrozen * 0.82);
        }

        // Gentle glass-edge luminosity
        float edgeShade = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x);
        color *= mix(0.86, 1.03, edgeShade);

        float alpha = mix(0.82, 0.92, smoothstep(0.7, 1.0, vUv.y));
        alpha = mix(alpha, 0.92, uFrozen);

        gl_FragColor = vec4(color, alpha);
      }
    `,
  });
}
