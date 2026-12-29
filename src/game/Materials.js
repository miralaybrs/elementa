import * as THREE from 'three';
import { METAL_META, METALS } from './constants.js';

/**
 * Generates a lightweight procedural studio softbox environment map so metallic PBR surfaces
 * reflect realistic crisp highlights on mobile GPUs without loading external HDRI files.
 */
export function createStudioEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0c131d);

  const panels = [
    { pos: [0, 8, 6], rot: [Math.PI / 3, 0, 0], size: [14, 6], color: 0xffffff },
    { pos: [-9, 3, 4], rot: [0, Math.PI / 2.4, 0], size: [8, 10], color: 0x7fd2ff },
    { pos: [9, 2, 4], rot: [0, -Math.PI / 2.4, 0], size: [8, 10], color: 0xffd2a1 },
    { pos: [0, -8, 5], rot: [-Math.PI / 2.5, 0, 0], size: [12, 5], color: 0x2277bb },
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

function createMetalTextures(metalKey) {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  const meta = METAL_META[metalKey];
  const baseColor = new THREE.Color(meta.color);
  const darkHex = `#${baseColor.clone().multiplyScalar(0.68).getHexString()}`;
  const midHex = `#${baseColor.getHexString()}`;
  const lightHex = meta.highlight;

  // Base metallic gradient
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, lightHex);
  grad.addColorStop(0.42, midHex);
  grad.addColorStop(1, darkHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  // Directional brushed-metal streaks
  const streakCount = metalKey === METALS.IRON ? 140 : 210;
  for (let i = 0; i < streakCount; i++) {
    const y = Math.random() * size;
    const alpha = metalKey === METALS.ALUMINUM ? 0.09 : 0.06;
    ctx.fillStyle = i % 2 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.fillRect(0, y, size, 1 + Math.random() * 1.5);

    bctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
    bctx.fillRect(0, y, size, 1);
  }

  // Machined inner plate recess border
  const inset = 22;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.lineWidth = 5;
  ctx.strokeRect(inset, inset, size - inset * 2, size - inset * 2);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(inset + 4, inset + 4, size - (inset + 4) * 2, size - (inset + 4) * 2);

  bctx.strokeStyle = '#383838';
  bctx.lineWidth = 6;
  bctx.strokeRect(inset, inset, size - inset * 2, size - inset * 2);
  bctx.strokeStyle = '#c8c8c8';
  bctx.lineWidth = 3;
  bctx.strokeRect(inset + 4, inset + 4, size - (inset + 4) * 2, size - (inset + 4) * 2);

  // Distinct industrial detail per metal tier so shapes read instantly even peripherally
  if (metalKey === METALS.IRON) {
    // 4 heavy bolted corner rivets + subtle center X reinforcement
    const rivets = [
      [38, 38],
      [size - 38, 38],
      [38, size - 38],
      [size - 38, size - 38],
    ];
    for (const [rx, ry] of rivets) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.beginPath();
      ctx.arc(rx + 2, ry + 2, 11, 0, Math.PI * 2);
      ctx.fill();

      const rGrad = ctx.createRadialGradient(rx - 3, ry - 3, 2, rx, ry, 10);
      rGrad.addColorStop(0, '#c0d0e0');
      rGrad.addColorStop(1, '#3d4754');
      ctx.fillStyle = rGrad;
      ctx.beginPath();
      ctx.arc(rx, ry, 9.5, 0, Math.PI * 2);
      ctx.fill();

      bctx.fillStyle = '#e5e5e5';
      bctx.beginPath();
      bctx.arc(rx, ry, 9, 0, Math.PI * 2);
      bctx.fill();
    }

    // Center forged cross ribs
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(68, 68);
    ctx.lineTo(size - 68, size - 68);
    ctx.moveTo(size - 68, 68);
    ctx.lineTo(68, size - 68);
    ctx.stroke();

    bctx.strokeStyle = '#b4b4b4';
    bctx.lineWidth = 10;
    bctx.beginPath();
    bctx.moveTo(68, 68);
    bctx.lineTo(size - 68, size - 68);
    bctx.moveTo(size - 68, 68);
    bctx.lineTo(68, size - 68);
    bctx.stroke();
  } else if (metalKey === METALS.BRONZE) {
    // Machined horizontal bronze plate bands + dual rivets
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    ctx.fillRect(inset + 6, size / 2 - 4, size - (inset + 6) * 2, 8);
    ctx.fillStyle = 'rgba(255, 232, 194, 0.22)';
    ctx.fillRect(inset + 6, size / 2 - 6, size - (inset + 6) * 2, 2.5);

    bctx.fillStyle = '#505050';
    bctx.fillRect(inset + 6, size / 2 - 4, size - (inset + 6) * 2, 8);

    const studs = [
      [44, size / 2],
      [size - 44, size / 2],
    ];
    for (const [sx, sy] of studs) {
      ctx.fillStyle = '#f5cb93';
      ctx.beginPath();
      ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
      ctx.fill();
      bctx.fillStyle = '#dcdcdc';
      bctx.beginPath();
      bctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
      bctx.fill();
    }
  } else {
    // Clean brushed aluminum diagonal specular sheen
    const sheen = ctx.createLinearGradient(0, 0, size, size);
    sheen.addColorStop(0.28, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    sheen.addColorStop(0.72, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(inset + 5, inset + 5, size - (inset + 5) * 2, size - (inset + 5) * 2);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = 4;

  return { map, bumpMap };
}

export function createMetalMaterials() {
  const materials = {};
  const ghostMaterials = {};
  const textures = [];

  for (const key of Object.values(METALS)) {
    const meta = METAL_META[key];
    const { map, bumpMap } = createMetalTextures(key);
    textures.push(map, bumpMap);

    materials[key] = new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale: key === METALS.IRON ? 0.055 : 0.032,
      roughness: key === METALS.ALUMINUM ? 0.24 : key === METALS.BRONZE ? 0.3 : 0.36,
      metalness: key === METALS.IRON ? 0.84 : 0.78,
      envMapIntensity: key === METALS.IRON ? 1.15 : 1.05,
    });

    ghostMaterials[key] = new THREE.MeshStandardMaterial({
      color: meta.color,
      emissive: new THREE.Color(meta.color),
      emissiveIntensity: 0.05,
      transparent: true,
      opacity: 0.11,
      roughness: 0.45,
      metalness: 0.1,
      depthWrite: false,
    });
  }

  return { materials, ghostMaterials, textures };
}

/**
 * Industrial hazard-chevron brushed steel texture for the moving barrier platform.
 */
export function createBarrierTexture() {
  const w = 512;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Dark forged steel base
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#5a6b80');
  grad.addColorStop(0.5, '#384556');
  grad.addColorStop(1, '#222b36');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle industrial hazard chevrons along bottom bevel
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, h - 18, w, 18);
  ctx.clip();
  ctx.fillStyle = '#1b222c';
  ctx.fillRect(0, h - 18, w, 18);
  ctx.fillStyle = 'rgba(235, 168, 62, 0.58)';
  for (let x = -32; x < w + 32; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + 14, h);
    ctx.lineTo(x + 26, h - 18);
    ctx.lineTo(x + 12, h - 18);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Top metallic highlight rim
  ctx.fillStyle = 'rgba(220, 238, 255, 0.32)';
  ctx.fillRect(0, 0, w, 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Single-texture 10x20 machined recessed chamber grid (replaces 200 individual tile draw calls!).
 */
export function createChamberBackplateTexture(cols = 10, rows = 20) {
  const cellPx = 48;
  const w = cols * cellPx;
  const h = rows * cellPx;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0c121a';
  ctx.fillRect(0, 0, w, h);

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const px = x * cellPx;
      const py = y * cellPx;
      ctx.fillStyle = (x + y) % 2 === 0 ? '#131c28' : '#101823';
      ctx.fillRect(px + 2, py + 2, cellPx - 4, cellPx - 4);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 2.5, py + 2.5, cellPx - 5, cellPx - 5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Custom lightweight GLSL fragment shader for animated pressurized submarine chamber water:
 * - Deep oceanic depth gradient
 * - Dual-layer caustic light ribbons & turbulent ripples
 * - Luminous frothy top meniscus strictly beneath the metal barrier
 * - Smooth color & ice-crystal transition when frozen by the Emergency Pump!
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
      varying vec3 vNormal;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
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
      varying vec3 vNormal;

      float wavePattern(vec2 p, float t) {
        float w1 = sin(p.x * 5.2 + t * 2.1 + sin(p.y * 3.1 - t * 1.4));
        float w2 = sin(p.x * 9.4 - t * 2.9 + cos(p.y * 4.8 + t * 1.8));
        float w3 = cos((p.x + p.y) * 6.5 - t * 2.4);
        return (w1 * 0.45 + w2 * 0.35 + w3 * 0.2) * 0.5 + 0.5;
      }

      void main() {
        float speed = mix(1.0, 2.35, uUrgency);
        float t = uTime * mix(speed, 0.08, uFrozen);

        // Scale vertical coordinates by real water height so waves don't stretch
        vec2 p = vec2(vUv.x * 2.2, vUv.y * max(1.0, uHeight * 0.45));

        float c1 = wavePattern(p, t);
        float c2 = wavePattern(p * 1.45 + vec2(0.7, -t * 0.28), t * 1.25);
        float caustics = pow(c1 * c2, 1.65) * 1.45;

        // Vertical depth gradient: deep ocean bottom -> glowing turquoise near surface
        vec3 deepCol = vec3(0.025, 0.19, 0.42);
        vec3 midCol  = vec3(0.07, 0.48, 0.84);
        vec3 topCol  = vec3(0.22, 0.78, 0.99);

        vec3 baseWater = mix(deepCol, midCol, smoothstep(0.0, 0.65, vUv.y));
        baseWater = mix(baseWater, topCol, smoothstep(0.55, 1.0, vUv.y));

        // Add rising luminous caustic ribbons
        vec3 causticTint = vec3(0.55, 0.92, 1.0);
        vec3 color = baseWater + causticTint * caustics * (0.28 + 0.22 * uUrgency);

        // Frothy animated pressure meniscus hugging the underside of the metal bar (vUv.y near 1.0)
        float foamWave = 0.035 * sin(vUv.x * 24.0 + t * 4.5) + 0.02 * cos(vUv.x * 38.0 - t * 6.0);
        float meniscus = smoothstep(0.84 + foamWave, 0.99, vUv.y);
        color = mix(color, vec3(0.84, 0.97, 1.0), meniscus * (0.68 + 0.25 * uUrgency));

        // Subtle pressure warning tint in final 3 seconds
        if (uUrgency > 0.01) {
          float pulse = 0.5 + 0.5 * sin(uTime * 13.0);
          vec3 warnGlow = vec3(1.0, 0.34, 0.38);
          color = mix(color, color + warnGlow * 0.22, uUrgency * (0.45 + 0.55 * pulse) * smoothstep(0.5, 1.0, vUv.y));
        }

        // Crystalline frost transformation when Emergency Pump freezes the flood
        if (uFrozen > 0.01) {
          float facet = abs(sin((vUv.x * 8.0 + vUv.y * 5.0) * 3.14159));
          float glint = pow(facet, 6.0) * 0.45;
          vec3 iceCol = mix(vec3(0.28, 0.72, 0.92), vec3(0.76, 0.97, 1.0), vUv.y * 0.7 + 0.25);
          iceCol += vec3(0.92, 0.99, 1.0) * glint;
          color = mix(color, iceCol, uFrozen * 0.82);
        }

        // Subtle chamber side-wall vignette for cylindrical glass-tank depth
        float edgeShade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
        color *= mix(0.74, 1.04, edgeShade);

        float alpha = mix(0.84, 0.93, smoothstep(0.75, 1.0, vUv.y));
        alpha = mix(alpha, 0.92, uFrozen);

        gl_FragColor = vec4(color, alpha);
      }
    `,
  });
}
