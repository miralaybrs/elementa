import * as THREE from 'three';
import { BLOCK_COLORS, SHAPE_KEYS } from './constants.js';

/**
 * High-contrast sunlit crystal-studio environment map with overhead softbox strip
 * so every 3D cube's rounded top bevel catches a razor-sharp glossy white specular highlight.
 */
export function createStudioEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x52b6f0);

  const panels = [
    // Crisp bright overhead & front-top softbox strips for glossy top-bevel gleam
    { pos: [0, 11, 7], rot: [Math.PI / 2.6, 0, 0], size: [24, 6], color: 0xffffff },
    { pos: [0, 6, 12], rot: [Math.PI / 6, 0, 0], size: [20, 4.5], color: 0xffffff },
    // Warm sunlit left rim + cool aqua right rim for rich 3D side-face contrast
    { pos: [-11, 3, 6], rot: [0, Math.PI / 2.3, 0], size: [10, 16], color: 0xfff4d8 },
    { pos: [11, 2, 6], rot: [0, -Math.PI / 2.3, 0], size: [10, 16], color: 0xbef5ff },
    // Lower aqua water-bounce reflection
    { pos: [0, -10, 6], rot: [-Math.PI / 2.4, 0, 0], size: [18, 8], color: 0x22c8ff },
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

  const rt = pmrem.fromScene(envScene, 0.035);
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

/**
 * Clean sculptural 3D lacquered cube face texture:
 * - Pure rich color saturation with smooth top-to-bottom glossy studio gradient
 * - Crisp bright top specular rim & subtle bottom/side seam AO so stacked cubes pop in 3D
 * - Glowing white-gold 4-point star emblem on charged 2x Pump bonus blocks
 */
function createGlossyBlockTexture(colorKey, charged = false) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const meta = BLOCK_COLORS[colorKey];

  // Deep saturated candy-lacquer vertical gradient (vivid body, glossy rich base)
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, meta.cssColor);
  grad.addColorStop(0.58, meta.cssColor);
  grad.addColorStop(1, meta.dark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Razor-crisp bright specular highlight right along the upper bevel edge
  const topRim = ctx.createLinearGradient(0, 0, 0, 22);
  topRim.addColorStop(0, 'rgba(255, 255, 255, 0.78)');
  topRim.addColorStop(0.5, 'rgba(255, 255, 255, 0.16)');
  topRim.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = topRim;
  ctx.fillRect(0, 0, size, 22);

  // Tight glossy top-right bevel glint
  const cornerGlow = ctx.createRadialGradient(size - 20, 20, 1, size - 20, 20, 58);
  cornerGlow.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
  cornerGlow.addColorStop(0.45, 'rgba(255, 255, 255, 0.12)');
  cornerGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = cornerGlow;
  ctx.fillRect(0, 0, size, size);

  // Crisp subtle dark crease along outer edges so adjacent 3D cubes pop cleanly
  ctx.save();
  ctx.strokeStyle = 'rgba(4, 10, 28, 0.34)';
  ctx.lineWidth = 10;
  ctx.strokeRect(0, 0, size, size);
  ctx.restore();

  // Supercharged star emblem for 2x Pump Energy bonus pieces
  if (charged) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 250, 195, 0.94)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.roundRect(14, 14, size - 28, size - 28, 34);
    ctx.stroke();

    ctx.shadowColor = 'rgba(255, 245, 165, 0.98)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#fffef2';
    drawFourPointStar(ctx, size / 2, size / 2 + 2, 46, 15);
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

    materials[key] = new THREE.MeshPhysicalMaterial({
      map: normalMap,
      emissive: new THREE.Color(meta.color),
      emissiveIntensity: 0.14,
      roughness: 0.18,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 1.0,
      envMapIntensity: 0.72,
    });

    chargedMaterials[key] = new THREE.MeshPhysicalMaterial({
      map: chargedMap,
      emissive: new THREE.Color(meta.color),
      emissiveIntensity: 0.34,
      roughness: 0.14,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      reflectivity: 1.0,
      envMapIntensity: 0.9,
    });

    ghostMaterials[key] = new THREE.MeshPhysicalMaterial({
      color: meta.color,
      emissive: new THREE.Color(meta.color),
      emissiveIntensity: 0.12,
      transparent: true,
      opacity: 0.16,
      roughness: 0.25,
      metalness: 0.0,
      clearcoat: 0.6,
      depthWrite: false,
    });
  }

  return { materials, chargedMaterials, ghostMaterials, textures };
}

/**
 * Sleek pearl-glass & sunlit turquoise-gold floating deck texture.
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
  grad.addColorStop(0.5, '#e8f7ff');
  grad.addColorStop(1, '#a9defa');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle sunlit aqua & gold chevron trim along lower edge
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, h - 18, w, 18);
  ctx.clip();
  ctx.fillStyle = '#14b6f0';
  ctx.fillRect(0, h - 18, w, 18);
  ctx.fillStyle = '#ffd75e';
  for (let x = -36; x < w + 36; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + 15, h);
    ctx.lineTo(x + 26, h - 18);
    ctx.lineTo(x + 11, h - 18);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fillRect(0, 0, w, 5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Living, gently animated GLSL chamber backdrop (replaces static white-gray checkerboard!):
 * - Dreamy sunlit pastel sky-aqua, mint, warm sunrise-cream & soft lavender aurora ribbons
 * - Gently swaying sunlit god-rays from top-left
 * - Soft floating bokeh light orbs drifting smoothly upward
 * - Whisper-delicate luminous glass micro-dots at grid intersections for effortless alignment
 * - Smoothly shifts with coral urgency glow (final 3s) or aurora ice shimmer (Pump freeze)
 */
export function createAnimatedBackdropMaterial(cols = 10, rows = 20) {
  return new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uUrgency: { value: 0 },
      uFrozen: { value: 0 },
      uCols: { value: cols },
      uRows: { value: rows },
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
      uniform float uCols;
      uniform float uRows;

      varying vec2 vUv;

      float bokehOrb(vec2 uv, vec2 center, float radius) {
        vec2 d = (uv - center) * vec2(1.0, 2.0);
        float dist = length(d);
        return smoothstep(radius, radius * 0.12, dist);
      }

      void main() {
        float t = uTime * 0.42;

        // Luminous vibrant sunlit sky-aqua base gradient (bright & joyful, with crisp contrast for white-rimmed 3D cubes)
        vec3 topSky = vec3(0.45, 0.79, 0.99);
        vec3 midSky = vec3(0.58, 0.86, 1.0);
        vec3 lowSky = vec3(0.36, 0.75, 0.98);
        vec3 col = mix(lowSky, midSky, smoothstep(0.0, 0.55, vUv.y));
        col = mix(col, topSky, smoothstep(0.5, 1.0, vUv.y));

        // Gently flowing sunlit liquid aurora ribbons (tropical mint, warm sun-cream, soft sky-periwinkle)
        float w1 = sin(vUv.x * 3.8 + vUv.y * 2.6 - t * 1.15) * 0.5 + 0.5;
        float w2 = cos(vUv.x * 2.7 - vUv.y * 3.4 + t * 0.9) * 0.5 + 0.5;
        float w3 = sin((vUv.x - vUv.y * 0.7) * 4.2 + t * 0.75) * 0.5 + 0.5;

        vec3 mintRibbon  = vec3(0.42, 0.92, 0.92);
        vec3 sunRibbon   = vec3(0.96, 0.93, 0.84);
        vec3 lilacRibbon = vec3(0.64, 0.76, 1.0);

        col = mix(col, mintRibbon, w1 * 0.28);
        col = mix(col, sunRibbon, w2 * 0.18 * smoothstep(0.28, 1.0, vUv.y));
        col = mix(col, lilacRibbon, w3 * 0.22 * smoothstep(0.0, 0.75, vUv.y));

        // Soft diagonal swaying sunlight rays from upper left
        float rayCoord = vUv.x * 1.35 - vUv.y * 0.55;
        float ray1 = pow(0.5 + 0.5 * sin(rayCoord * 7.5 + sin(t * 0.8) * 1.1), 4.0);
        float ray2 = pow(0.5 + 0.5 * sin(rayCoord * 12.0 - t * 0.65), 6.0);
        float rayMask = smoothstep(0.15, 0.98, vUv.y);
        col += vec3(1.0, 0.99, 0.94) * (ray1 * 0.16 + ray2 * 0.1) * rayMask;

        // Soft drifting sunlit bokeh light orbs
        float orbSum = 0.0;
        orbSum += bokehOrb(vUv, vec2(0.22 + 0.09 * sin(t * 0.9), fract(0.18 + t * 0.06)), 0.16) * 0.34;
        orbSum += bokehOrb(vUv, vec2(0.76 + 0.08 * cos(t * 0.75), fract(0.54 + t * 0.048)), 0.20) * 0.30;
        orbSum += bokehOrb(vUv, vec2(0.48 + 0.11 * sin(t * 0.65 + 2.0), fract(0.82 + t * 0.055)), 0.14) * 0.28;
        orbSum += bokehOrb(vUv, vec2(0.84 + 0.06 * sin(t * 1.1 + 1.0), fract(0.32 + t * 0.072)), 0.11) * 0.25;
        orbSum += bokehOrb(vUv, vec2(0.16 + 0.07 * cos(t * 0.85 + 3.1), fract(0.69 + t * 0.042)), 0.13) * 0.26;
        col += vec3(1.0, 1.0, 1.0) * orbSum * 0.32;

        // Whisper-delicate glass micro-dots at grid corners (helps align columns without checkerboard!)
        vec2 gridUv = vec2(vUv.x * uCols, vUv.y * uRows);
        vec2 cellFrac = fract(gridUv);
        vec2 toCorner = min(cellFrac, 1.0 - cellFrac);
        float cornerDot = smoothstep(0.085, 0.025, length(toCorner));
        // Exclude outer frame border edges
        float innerMask = step(0.5, gridUv.x) * step(gridUv.x, uCols - 0.5)
                        * step(0.5, gridUv.y) * step(gridUv.y, uRows - 0.5);
        col = mix(col, vec3(1.0, 1.0, 1.0), cornerDot * innerMask * 0.38);

        // Ultra-subtle hairline vertical lane shimmer
        float laneLine = smoothstep(0.022, 0.0, min(cellFrac.x, 1.0 - cellFrac.x)) * innerMask;
        col = mix(col, vec3(1.0, 1.0, 1.0), laneLine * 0.08);

        // Warm coral urgency glow blooming softly from bottom during final 3s
        if (uUrgency > 0.01) {
          float pulse = 0.5 + 0.5 * sin(uTime * 10.0);
          vec3 coralGlow = vec3(1.0, 0.62, 0.68);
          col = mix(col, coralGlow, uUrgency * (0.14 + 0.12 * pulse) * smoothstep(0.68, 0.0, vUv.y));
        }

        // Cool shimmering glacier-aurora sheen while Pump freeze is active
        if (uFrozen > 0.01) {
          float frostWave = 0.5 + 0.5 * sin(vUv.y * 14.0 - uTime * 2.4 + vUv.x * 4.0);
          vec3 frostTint = vec3(0.72, 0.96, 1.0) + vec3(0.16) * frostWave;
          col = mix(col, frostTint, uFrozen * 0.42);
        }

        // Subtle inner edge vignette for crystal-tank depth
        float edgeX = smoothstep(0.0, 0.07, vUv.x) * smoothstep(1.0, 0.93, vUv.x);
        col *= mix(0.94, 1.01, edgeX);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Custom GLSL shader for sparkling sunlit Tropical Crystal Lagoon water with
 * procedural rising underwater bubbles, bright caustics, bubbly foam meniscus,
 * urgent coral pulse, and glacier-crystal freeze mode!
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

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      float wavePattern(vec2 p, float t) {
        float w1 = sin(p.x * 5.0 + t * 2.2 + sin(p.y * 3.2 - t * 1.5));
        float w2 = sin(p.x * 8.8 - t * 2.8 + cos(p.y * 4.5 + t * 1.9));
        float w3 = cos((p.x + p.y) * 6.2 - t * 2.3);
        return (w1 * 0.45 + w2 * 0.35 + w3 * 0.2) * 0.5 + 0.5;
      }

      // Crisp shimmering underwater bubble layer (circular glass ring + specular dot)
      float bubbleLayer(vec2 worldUv, float scale, float speed, float t) {
        vec2 st = worldUv * scale;
        st.y -= t * speed;
        vec2 id = floor(st);
        vec2 gv = fract(st) - 0.5;

        float rnd = hash12(id);
        if (rnd < 0.48) return 0.0;

        float rnd2 = hash12(id + 19.37);
        float wobbleX = sin(t * (2.2 + rnd * 2.4) + rnd2 * 6.28) * 0.16;
        vec2 center = vec2((rnd - 0.72) * 0.65 + wobbleX, (rnd2 - 0.5) * 0.55);

        float radius = mix(0.08, 0.21, fract(rnd * 7.3));
        float d = length(gv - center);

        // Soft translucent rim + bright top-left specular highlight
        float rim = smoothstep(radius, radius - 0.035, d) * smoothstep(radius * 0.45, radius * 0.92, d);
        float fill = smoothstep(radius, 0.0, d) * 0.22;
        float spec = smoothstep(radius * 0.36, 0.0, length(gv - center - vec2(-radius * 0.34, radius * 0.34)));

        return rim * 0.65 + fill + spec * 0.95;
      }

      void main() {
        float speed = mix(1.05, 2.45, uUrgency);
        float t = uTime * mix(speed, 0.05, uFrozen);

        vec2 worldUv = vec2(vUv.x * 10.0, vUv.y * max(0.8, uHeight));
        vec2 p = vec2(vUv.x * 2.2, vUv.y * max(1.0, uHeight * 0.46));

        float c1 = wavePattern(p, t);
        float c2 = wavePattern(p * 1.45 + vec2(0.65, -t * 0.3), t * 1.25);
        float caustics = pow(c1 * c2, 1.55) * 1.6;

        // Luminous tropical crystal lagoon palette
        vec3 deepCol = vec3(0.0, 0.48, 0.86);
        vec3 midCol  = vec3(0.04, 0.74, 0.96);
        vec3 topCol  = vec3(0.36, 0.94, 1.0);

        vec3 baseWater = mix(deepCol, midCol, smoothstep(0.0, 0.58, vUv.y));
        baseWater = mix(baseWater, topCol, smoothstep(0.48, 1.0, vUv.y));

        // Sunlit swimming-pool caustic ribbons
        vec3 color = baseWater + vec3(0.78, 0.99, 1.0) * caustics * (0.34 + 0.2 * uUrgency);

        // Dual-depth rising underwater bubbles inside the shader
        float bub1 = bubbleLayer(worldUv, 0.78, 1.35, t);
        float bub2 = bubbleLayer(worldUv + vec2(3.7, 1.4), 1.32, 1.95, t);
        float bubbleMask = smoothstep(0.02, 0.14, vUv.y) * smoothstep(0.99, 0.84, vUv.y);
        float bubbles = (bub1 * 0.8 + bub2 * 0.65) * bubbleMask;
        color += vec3(0.88, 0.99, 1.0) * bubbles * 0.62;

        // Sparkling white bubbly foam crest right underneath the platform bar
        float foamWave = 0.036 * sin(vUv.x * 22.0 + t * 4.6) + 0.02 * cos(vUv.x * 36.0 - t * 5.8);
        float meniscus = smoothstep(0.82 + foamWave, 0.99, vUv.y);
        color = mix(color, vec3(0.97, 1.0, 1.0), meniscus * (0.82 + 0.18 * uUrgency));

        // Coral-rose warning pulse in final 3 seconds
        if (uUrgency > 0.01) {
          float pulse = 0.5 + 0.5 * sin(uTime * 13.0);
          vec3 warnTint = vec3(1.0, 0.34, 0.48);
          color = mix(color, warnTint, uUrgency * (0.28 + 0.32 * pulse) * smoothstep(0.32, 1.0, vUv.y));
        }

        // Sparkling crystal glacier frost when Frozen by Pump
        if (uFrozen > 0.01) {
          float facet = abs(sin((vUv.x * 7.5 + vUv.y * 5.0) * 3.14159));
          float glint = pow(facet, 5.0) * 0.55;
          vec3 iceCol = mix(vec3(0.56, 0.89, 1.0), vec3(0.94, 0.99, 1.0), vUv.y * 0.65 + 0.25);
          iceCol += vec3(1.0) * glint;
          color = mix(color, iceCol, uFrozen * 0.82);
        }

        // Soft liquid-glass edge refraction
        float edgeShade = smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.91, vUv.x);
        color *= mix(0.88, 1.03, edgeShade);

        float alpha = mix(0.80, 0.92, smoothstep(0.68, 1.0, vUv.y));
        alpha = mix(alpha, 0.92, uFrozen);

        gl_FragColor = vec4(color, alpha);
      }
    `,
  });
}
