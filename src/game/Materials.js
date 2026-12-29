import * as THREE from 'three';
import { BLOCK_COLORS, SHAPE_KEYS } from './constants.js';
import cavernBgUrl from '../assets/cavern-bg.webp';
import sunkenRuinsUrl from '../assets/sunken-ruins.webp';

const textureLoader = new THREE.TextureLoader();

function loadGameTexture(url, isRepeat = false) {
  const tex = textureLoader.load(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (isRepeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  return tex;
}

/**
 * High-contrast sunlit temple studio environment map so every 3D carved jewel cube
 * catches crisp bright specular highlights along its beveled edges.
 */
export function createStudioEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x165e96);

  const panels = [
    { pos: [0, 11, 7], rot: [Math.PI / 2.6, 0, 0], size: [24, 6], color: 0xffffff },
    { pos: [0, 6, 12], rot: [Math.PI / 6, 0, 0], size: [20, 4.5], color: 0xfff8e2 },
    { pos: [-11, 3, 6], rot: [0, Math.PI / 2.3, 0], size: [10, 16], color: 0xffe6b3 },
    { pos: [11, 2, 6], rot: [0, -Math.PI / 2.3, 0], size: [10, 16], color: 0x7ce8ff },
    { pos: [0, -10, 6], rot: [-Math.PI / 2.4, 0, 0], size: [18, 8], color: 0x1ac8ff },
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
 * Ancient Temple Carved Jewel-Cube Texture:
 * - Preserves crisp 3D square cube form with inlaid concentric temple-gem bevel relief
 * - Rich saturated jewel gradient + crisp top specular rim + chiseled inner square medallion
 * - Blazing white-gold 4-point star emblem on charged 2x Pump bonus cubes
 */
function createGlossyBlockTexture(colorKey, charged = false) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const meta = BLOCK_COLORS[colorKey];

  // Rich jewel base vertical gradient
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, meta.light);
  grad.addColorStop(0.22, meta.cssColor);
  grad.addColorStop(0.76, meta.cssColor);
  grad.addColorStop(1, meta.dark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Outer carved temple stone-gem bevel frame
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(14, 14, size - 28, size - 28, 26);
  ctx.stroke();

  // Concentric carved Mayan-temple stepped inner square relief (matches reference jewel blocks!)
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(42, 42, size - 84, size - 84, 18);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(47, 47, size - 94, size - 94, 14);
  ctx.stroke();

  // Center recessed jewel square
  const midPad = 76;
  const midGrad = ctx.createLinearGradient(midPad, midPad, midPad, size - midPad);
  midGrad.addColorStop(0, 'rgba(0, 0, 0, 0.24)');
  midGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.08)');
  midGrad.addColorStop(1, 'rgba(255, 255, 255, 0.28)');
  ctx.fillStyle = midGrad;
  ctx.beginPath();
  ctx.roundRect(midPad, midPad, size - midPad * 2, size - midPad * 2, 12);
  ctx.fill();

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.24)';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.restore();

  // Crisp glossy top-edge bevel highlight
  const topRim = ctx.createLinearGradient(0, 0, 0, 28);
  topRim.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
  topRim.addColorStop(0.55, 'rgba(255, 255, 255, 0.14)');
  topRim.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = topRim;
  ctx.fillRect(0, 0, size, 28);

  // Dark carved crease along outer seam so stacked cubes separate cleanly
  ctx.save();
  ctx.strokeStyle = 'rgba(6, 12, 26, 0.48)';
  ctx.lineWidth = 10;
  ctx.strokeRect(0, 0, size, size);
  ctx.restore();

  // Supercharged golden star emblem for 2x Pump Energy bonus cubes
  if (charged) {
    ctx.save();
    ctx.strokeStyle = '#fff4a8';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.roundRect(14, 14, size - 28, size - 28, 26);
    ctx.stroke();

    ctx.shadowColor = 'rgba(255, 232, 110, 0.98)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#fffef0';
    drawFourPointStar(ctx, size / 2, size / 2, 46, 16);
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
      emissiveIntensity: 0.12,
      roughness: 0.2,
      metalness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      reflectivity: 1.0,
      envMapIntensity: 0.88,
    });

    chargedMaterials[key] = new THREE.MeshPhysicalMaterial({
      map: chargedMap,
      emissive: new THREE.Color(meta.color),
      emissiveIntensity: 0.34,
      roughness: 0.15,
      metalness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 1.0,
      envMapIntensity: 1.05,
    });

    ghostMaterials[key] = new THREE.MeshStandardMaterial({
      map: normalMap,
      color: meta.color,
      emissive: new THREE.Color(meta.color),
      emissiveIntensity: 0.15,
      transparent: true,
      opacity: 0.28,
      roughness: 0.35,
      metalness: 0.05,
      depthWrite: false,
    });
  }

  return { materials, chargedMaterials, ghostMaterials, textures };
}

/**
 * Bold sun-gold & dark charcoal diagonal hazard-striped barrier beam (matching reference design).
 */
export function createBarrierTexture() {
  const w = 512;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Charcoal dark-stone base
  ctx.fillStyle = '#24201c';
  ctx.fillRect(0, 0, w, h);

  // Crisp bright golden-yellow diagonal stripes
  ctx.fillStyle = '#ffd41c';
  for (let x = -48; x < w + 48; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + 20, h);
    ctx.lineTo(x + 36, 0);
    ctx.lineTo(x + 16, 0);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle 3D cylindrical specular highlight along top & shadow along bottom
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
  shade.addColorStop(0.22, 'rgba(255, 255, 255, 0.05)');
  shade.addColorStop(0.78, 'rgba(0, 0, 0, 0.14)');
  shade.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Cute glowing tropical clownfish sprite texture for swimming inside the sunken temple water!
 */
export function createClownfishTexture() {
  const w = 128;
  const h = 72;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Tail fin
  ctx.fillStyle = '#ff6a00';
  ctx.beginPath();
  ctx.moveTo(34, 36);
  ctx.quadraticCurveTo(14, 18, 8, 22);
  ctx.quadraticCurveTo(14, 36, 8, 50);
  ctx.quadraticCurveTo(14, 54, 34, 36);
  ctx.fill();
  ctx.strokeStyle = '#1c120a';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Top dorsal fin
  ctx.fillStyle = '#ff7b14';
  ctx.beginPath();
  ctx.moveTo(46, 22);
  ctx.quadraticCurveTo(68, 4, 84, 21);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bottom fin
  ctx.beginPath();
  ctx.moveTo(52, 50);
  ctx.quadraticCurveTo(66, 65, 78, 51);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Plump bright tangerine body
  const bodyGrad = ctx.createLinearGradient(0, 16, 0, 56);
  bodyGrad.addColorStop(0, '#ffa030');
  bodyGrad.addColorStop(0.5, '#ff6808');
  bodyGrad.addColorStop(1, '#d94400');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(72, 36, 40, 20, 0, 0, Math.PI * 2);
  ctx.fill();

  // Classic crisp white clownfish stripes with dark rim
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(72, 36, 39, 19, 0, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#24140a';
  ctx.lineWidth = 3;

  // Rear stripe
  ctx.beginPath();
  ctx.rect(44, 12, 9, 48);
  ctx.fill();
  ctx.stroke();

  // Mid stripe
  ctx.beginPath();
  ctx.ellipse(72, 36, 8, 26, 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Head stripe
  ctx.beginPath();
  ctx.ellipse(94, 36, 5.5, 22, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Glossy eye
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(100, 32, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#121216';
  ctx.beginPath();
  ctx.arc(101.5, 32, 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(102.5, 30.8, 1.1, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Animated Deep-Sapphire Temple Waterfall Cavern Backdrop:
 * - Renders our Nanobanana-painted waterfall cavern (`./assets/cavern-bg.webp`)
 * - Adds animated falling waterfall shimmer down the right cascade & sunlit rays
 * - Overlays crisp luminous cyan 10x20 grid lines so square blocks align effortlessly
 * - Reacts to urgency (coral warning glow) and Pump freeze (crystal aurora frost)
 */
export function createAnimatedBackdropMaterial(cols = 10, rows = 20) {
  const cavernTex = loadGameTexture(cavernBgUrl, false);

  return new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: {
      uMap: { value: cavernTex },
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
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uUrgency;
      uniform float uFrozen;
      uniform float uCols;
      uniform float uRows;

      varying vec2 vUv;

      void main() {
        // Gentle flowing waterfall UV ripple along right side of cavern
        float rightMask = smoothstep(0.45, 0.92, vUv.x);
        vec2 sampleUv = vUv;
        sampleUv.x += sin(vUv.y * 22.0 + uTime * 3.8) * 0.0028 * rightMask;

        vec3 texCol = texture2D(uMap, sampleUv).rgb;

        // Deep rich sapphire-teal cavern tint so vibrant jewel blocks pop with crisp contrast
        vec3 deepSapphire = mix(vec3(0.02, 0.16, 0.34), vec3(0.04, 0.30, 0.56), smoothstep(0.0, 0.95, vUv.y));
        vec3 col = mix(deepSapphire, texCol * 1.08, 0.78);

        // Animated luminous waterfall mist shimmer streaming downward on right side
        float fallStream = pow(0.5 + 0.5 * sin(vUv.y * 26.0 + uTime * 5.2 + sin(vUv.x * 16.0)), 3.0);
        float waterfallGlow = smoothstep(0.52, 0.84, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
        col += vec3(0.28, 0.84, 1.0) * fallStream * waterfallGlow * 0.18;

        // Gentle sunlit shafts descending from top
        float ray = pow(0.5 + 0.5 * sin(vUv.x * 11.0 - vUv.y * 2.5 + sin(uTime * 0.65) * 0.8), 4.0);
        col += vec3(0.32, 0.88, 1.0) * ray * smoothstep(0.25, 1.0, vUv.y) * 0.12;

        // Crisp subtle glowing cyan 10x20 temple grid lines (exact match to reference!)
        vec2 gridUv = vec2(vUv.x * uCols, vUv.y * uRows);
        vec2 cellFrac = fract(gridUv);
        float lineX = smoothstep(0.042, 0.0, min(cellFrac.x, 1.0 - cellFrac.x));
        float lineY = smoothstep(0.042, 0.0, min(cellFrac.y, 1.0 - cellFrac.y));
        float gridLine = max(lineX, lineY);
        col = mix(col, vec3(0.35, 0.85, 1.0), gridLine * 0.24);

        // Coral warning glow pulsing from bottom during final 3 seconds
        if (uUrgency > 0.01) {
          float pulse = 0.5 + 0.5 * sin(uTime * 10.0);
          col = mix(col, vec3(0.95, 0.22, 0.34), uUrgency * (0.16 + 0.14 * pulse) * smoothstep(0.7, 0.0, vUv.y));
        }

        // Cool shimmering glacier frost when Pump freeze is active
        if (uFrozen > 0.01) {
          float frostWave = 0.5 + 0.5 * sin(vUv.y * 14.0 - uTime * 2.4 + vUv.x * 4.0);
          col = mix(col, vec3(0.45, 0.90, 1.0) + vec3(0.14) * frostWave, uFrozen * 0.38);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Sunken Temple Ruins Animated Lagoon Water Shader:
 * - Displays our Nanobanana-painted sunken temple arches (`./assets/sunken-ruins.webp`) submerged inside the water!
 * - Ripples gently with underwater sunlit caustics, rising procedural bubbles, glowing turquoise meniscus foam,
 *   urgent coral warning pulse, and crystalline ice-freeze mode!
 */
export function createWaterShaderMaterial() {
  const ruinsTex = loadGameTexture(sunkenRuinsUrl, false);

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uRuinsMap: { value: ruinsTex },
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
      uniform sampler2D uRuinsMap;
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

      float bubbleLayer(vec2 worldUv, float scale, float speed, float t) {
        vec2 st = worldUv * scale;
        st.y -= t * speed;
        vec2 id = floor(st);
        vec2 gv = fract(st) - 0.5;

        float rnd = hash12(id);
        if (rnd < 0.50) return 0.0;

        float rnd2 = hash12(id + 19.37);
        float wobbleX = sin(t * (2.2 + rnd * 2.4) + rnd2 * 6.28) * 0.15;
        vec2 center = vec2((rnd - 0.72) * 0.65 + wobbleX, (rnd2 - 0.5) * 0.55);

        float radius = mix(0.08, 0.20, fract(rnd * 7.3));
        float d = length(gv - center);

        float rim = smoothstep(radius, radius - 0.035, d) * smoothstep(radius * 0.45, radius * 0.92, d);
        float fill = smoothstep(radius, 0.0, d) * 0.20;
        float spec = smoothstep(radius * 0.36, 0.0, length(gv - center - vec2(-radius * 0.34, radius * 0.34)));

        return rim * 0.68 + fill + spec * 0.95;
      }

      void main() {
        float speed = mix(1.0, 2.35, uUrgency);
        float t = uTime * mix(speed, 0.05, uFrozen);

        vec2 worldUv = vec2(vUv.x * 10.0, vUv.y * max(0.8, uHeight));
        vec2 p = vec2(vUv.x * 2.2, vUv.y * max(1.0, uHeight * 0.46));

        // Gently ripple the submerged sunken temple ruins panorama
        vec2 ruinsUv = vec2(
          vUv.x + sin(vUv.y * 12.0 + t * 2.2) * 0.008,
          clamp(vUv.y * 0.85 + 0.08 + cos(vUv.x * 10.0 - t * 1.8) * 0.006, 0.0, 1.0)
        );
        vec3 ruinsCol = texture2D(uRuinsMap, ruinsUv).rgb;

        float c1 = wavePattern(p, t);
        float c2 = wavePattern(p * 1.45 + vec2(0.65, -t * 0.3), t * 1.25);
        float caustics = pow(c1 * c2, 1.55) * 1.55;

        // Luminous tropical underwater tint blended with sunken ruins artwork
        vec3 deepAqua = vec3(0.0, 0.38, 0.68);
        vec3 topAqua  = vec3(0.16, 0.86, 0.98);
        vec3 waterTint = mix(deepAqua, topAqua, smoothstep(0.0, 0.92, vUv.y));

        vec3 color = mix(waterTint, ruinsCol * vec3(0.82, 1.06, 1.12), 0.68);
        color += vec3(0.62, 0.96, 1.0) * caustics * (0.28 + 0.18 * uUrgency);

        // Dual-depth rising bubbles inside the water
        float bub1 = bubbleLayer(worldUv, 0.78, 1.35, t);
        float bub2 = bubbleLayer(worldUv + vec2(3.7, 1.4), 1.32, 1.95, t);
        float bubbleMask = smoothstep(0.02, 0.14, vUv.y) * smoothstep(0.99, 0.84, vUv.y);
        color += vec3(0.88, 0.99, 1.0) * (bub1 * 0.78 + bub2 * 0.62) * bubbleMask * 0.62;

        // Bright sparkling surface foam wave right below the yellow-black hazard barrier
        float foamWave = 0.03 * sin(vUv.x * 24.0 + t * 4.4) + 0.018 * cos(vUv.x * 38.0 - t * 5.6);
        float meniscus = smoothstep(0.86 + foamWave, 0.99, vUv.y);
        color = mix(color, vec3(0.94, 1.0, 1.0), meniscus * (0.82 + 0.18 * uUrgency));

        // Urgent coral-red warning surge pulse in final 3 seconds
        if (uUrgency > 0.01) {
          float pulse = 0.5 + 0.5 * sin(uTime * 13.0);
          vec3 warnTint = vec3(1.0, 0.30, 0.42);
          color = mix(color, warnTint, uUrgency * (0.28 + 0.30 * pulse) * smoothstep(0.28, 1.0, vUv.y));
        }

        // Sparkling glacier frost when Frozen by Emergency Pump
        if (uFrozen > 0.01) {
          float facet = abs(sin((vUv.x * 7.5 + vUv.y * 5.0) * 3.14159));
          float glint = pow(facet, 5.0) * 0.55;
          vec3 iceCol = mix(vec3(0.46, 0.86, 1.0), vec3(0.92, 0.99, 1.0), vUv.y * 0.65 + 0.25);
          iceCol += vec3(1.0) * glint;
          color = mix(color, iceCol, uFrozen * 0.78);
        }

        gl_FragColor = vec4(color, 0.95);
      }
    `,
  });
}
