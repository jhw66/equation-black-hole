import * as THREE from 'three';

function createRng(seed = 54321) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Shared GLSL helpers: Black Hole event-horizon occlusion + Voronoi shatter noise.
 */
const SHARED_GLSL = /* glsl */ `
  float computeBhOcclusion(vec3 worldPos, vec3 camPos, vec3 bhPos, float shadowRadius) {
    vec3 toFrag = worldPos - camPos;
    float fragDist = length(toFrag);
    vec3 rayDir = toFrag / max(fragDist, 1e-5);

    vec3 toBh = bhPos - camPos;
    float proj = dot(toBh, rayDir);

    if (fragDist <= proj) {
      return 1.0;
    }

    vec3 closestPt = camPos + rayDir * proj;
    float perpDist = length(closestPt - bhPos);
    return smoothstep(shadowRadius * 0.96, shadowRadius * 1.14, perpDist);
  }

  vec2 hash22(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453123);
  }

  vec2 voronoiCrack(vec2 x) {
    vec2 n = floor(x);
    vec2 f = fract(x);

    vec2 mg, mr;
    float md = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = hash22(n + g);
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < md) {
          md = d;
          mr = r;
          mg = g;
        }
      }
    }

    md = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = mg + vec2(float(i), float(j));
        vec2 o = hash22(n + g);
        vec2 r = g + o - f;
        if (dot(mr - r, mr - r) > 0.00001) {
          md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
        }
      }
    }
    return vec2(length(mr), md);
  }
`;

const streamVertexShader = /* glsl */ `
  attribute float aStreamT; // 0.0 = plunged into photon funnel, 1.0 = far outer space
  attribute float aArcU;    // true cumulative arc length from inner (0) to outer (L)

  uniform float uTime;
  uniform float uSpeed;
  uniform float uProximity;
  uniform float uShatter;

  varying vec2 vUv;
  varying float vStreamT;
  varying float vArcU;
  varying vec3 vWorldPos;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vUv = uv;
    vStreamT = aStreamT;
    vArcU = aArcU;

    vec3 pos = position;

    // Tidal vertex fracturing as camera approaches the singularity
    float tearAmt = (uProximity > 0.001 ? pow(uProximity, 1.55) : 0.0) * uShatter;
    if (tearAmt > 0.001) {
      vec2 shardId = floor(vec2(aArcU * 6.0, uv.y * 5.0));
      float h1 = hash12(shardId) - 0.5;
      float h2 = hash12(shardId + 19.7) - 0.5;
      float h3 = hash12(shardId + 43.1) - 0.5;

      float localShear = (0.45 + 0.95 * (1.0 - aStreamT)) * tearAmt;
      float pulse = 0.65 + 0.35 * sin(uTime * 11.0 + h1 * 40.0);

      vec3 inwardDir = -normalize(pos + vec3(0.0001));
      pos += inwardDir * (h1 * 1.40 * localShear * pulse);
      pos.y += h2 * 1.55 * localShear;
      pos.xz += vec2(h3, -h1) * 0.80 * localShear;
    }

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const streamFragmentShader = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  varying float vStreamT;
  varying float vArcU;
  varying vec3 vWorldPos;

  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uInfallSpeed;
  uniform float uTexScaleU;
  uniform float uOpacity;
  uniform float uBorderGlow;
  uniform float uProximity;
  uniform float uShatter;
  uniform vec3 uTint;
  uniform vec3 uBhPos;
  uniform float uShadowRadius;

  ${SHARED_GLSL}

  void main() {
    // Hard radial inner guard so NO 3D ribbon ever pokes inside the pure obsidian event horizon!
    float distToBh = length(vWorldPos - uBhPos);
    float innerShadowGuard = smoothstep(uShadowRadius * 0.98, uShadowRadius * 1.14, distToBh);
    if (innerShadowGuard < 0.005) discard;

    // Non-linear gravitational infall acceleration: equations accelerate & stretch toward vStreamT -> 0!
    float accelStretch = 1.0 + 0.45 * exp(-vStreamT * 5.2);
    float flowU = vArcU * uTexScaleU * accelStretch + uTime * uSpeed * uInfallSpeed;
    vec2 sampleUv = vec2(fract(flowU), vUv.y);

    // Tidal shatter UV crack displacement & glowing fracture seams at close approach
    float tearAmt = (uProximity > 0.001 ? pow(uProximity, 1.45) : 0.0) * uShatter;
    float crackGlow = 0.0;
    float shardMask = 1.0;

    if (tearAmt > 0.01) {
      vec2 voroCoord = vec2(flowU * 3.8, vUv.y * 4.5);
      vec2 voro = voronoiCrack(voroCoord);
      vec2 cellJitter = hash22(floor(voroCoord)) - 0.5;

      sampleUv = vec2(
        fract(flowU + cellJitter.x * 0.08 * tearAmt),
        clamp(vUv.y + cellJitter.y * 0.13 * tearAmt, 0.01, 0.99)
      );

      float crackWidth = 0.024 + 0.12 * tearAmt * (0.45 + 0.55 * (1.0 - vStreamT));
      shardMask = smoothstep(crackWidth * 0.45, crackWidth * 1.15, voro.y);
      crackGlow = exp(-abs(voro.y - crackWidth) * 34.0) * tearAmt * 1.25;
    }

    vec4 tex = texture2D(uMap, sampleUv);

    // Delicate silk ribbon edges (subtle architectural border, NOT bright neon wire!)
    float edgeV = smoothstep(0.0, 0.035, vUv.y) * smoothstep(1.0, 0.965, vUv.y);
    float topHairline = uBorderGlow * exp(-abs(vUv.y - 0.985) * 95.0);
    float botHairline = (uBorderGlow * 0.65) * exp(-abs(vUv.y - 0.015) * 95.0);
    float hairline = (topHairline + botHairline) * shardMask;

    // Smooth entry from far deep space & bright compression into the golden photon funnel
    float outerFade = smoothstep(1.0, 0.82, vStreamT);
    float innerFade = smoothstep(0.0, 0.055, vStreamT);
    float endEnvelope = outerFade * innerFade * innerShadowGuard;

    // Thermal heating: dim warm antique bronze-gold in deep space -> incandescent warm-white near funnel!
    float infallHeat = exp(-max(0.0, distToBh - uShadowRadius) * 0.22);
    vec3 colHot = vec3(1.0, 0.96, 0.86);
    vec3 col = mix(uTint, colHot, clamp(infallHeat * 0.82 + tex.a * 0.20, 0.0, 1.0));

    // Close camera soft clip
    float camDist = length(vWorldPos - cameraPosition);
    float nearFade = smoothstep(1.1, 3.6, camDist);

    // Occlusion behind black hole event horizon shadow
    float bhMask = computeBhOcclusion(vWorldPos, cameraPosition, uBhPos, uShadowRadius);

    // Subtle inward-traveling luminance wave
    float infallPulse = 0.92 + 0.08 * sin(vArcU * 1.4 + uTime * uSpeed * 2.2);

    float eqAlpha = tex.a * edgeV * uOpacity * shardMask;
    float alpha = (eqAlpha + hairline + crackGlow * edgeV * 0.50) * endEnvelope * nearFade * bhMask * infallPulse;
    if (alpha < 0.003) discard;

    // Brighten strongly as equations compress into the glowing golden photon funnel
    float funnelBoost = 0.88 + 0.92 * infallHeat;
    vec3 eqRgb = col * tex.rgb * eqAlpha * funnelBoost;
    vec3 borderRgb = vec3(0.96, 0.84, 0.62) * hairline * (0.65 + 0.8 * infallHeat);
    vec3 crackRgb = vec3(1.0, 0.86, 0.60) * crackGlow * edgeV * (0.35 + tex.a);

    vec3 outRgb = (eqRgb + borderRgb + crackRgb) * endEnvelope * nearFade * bhMask * infallPulse;
    gl_FragColor = vec4(outRgb, alpha);
  }
`;

function smoothstepJS(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Builds an OPEN, wide, sculptural 3D infalling cosmic highway ribbon that sweeps in from
 * far off-screen deep space (rEnd = 40..54), bends gracefully ONCE around the black hole
 * (turns ~ 0.68..0.88, NEVER tightly coiled rings!), narrows dramatically like a tidal funnel,
 * and plunges directly into the photon collar (rStart ~ 3.15).
 *
 * Uses true tangent-perpendicular ribbon extrusion so wide open spirals stay silky and crease-free!
 */
function buildInfallingHighwayGeometry({
  rStart = 3.18,
  rEnd = 52.0,
  turns = 0.78,
  startAngle = 0,
  widthStart = 1.9,
  widthEnd = 15.5,
  segments = 260,
  widthSegs = 10,
  yOuter = 0.0,
  yMidLift = 0.0,
  bankAngle = 0.14,
  spiralPower = 1.18,
  arcUnitScale = 22.0
}) {
  const positions = [];
  const uvs = [];
  const streamTs = [];
  const arcUs = [];
  const indices = [];

  // 1. Sample 3D spine curve from inner funnel (t = 0) -> far deep space (t = 1)
  const spine = [];
  let cumLen = 0;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    // Open sweeping exponential spiral: curls tightly near core, opens rapidly into wide cosmic highway!
    const angle = startAngle + t * turns * Math.PI * 2;
    const r = rStart * Math.pow(rEnd / rStart, Math.pow(t, spiralPower));

    // Graceful 3D elevation curve that flattens cleanly into y = 0 at the photon funnel
    const funnelFlat = smoothstepJS(0.0, 0.30, t);
    const y = (yOuter * Math.pow(t, 1.35) + yMidLift * Math.sin(t * Math.PI)) * funnelFlat;

    const x = r * Math.sin(angle);
    const z = r * Math.cos(angle);

    if (i > 0) {
      const prev = spine[i - 1];
      cumLen += Math.hypot(x - prev.pos.x, y - prev.pos.y, z - prev.pos.z);
    }

    // Dramatic tidal funnel tapering: huge wide highway outside -> tight compressed funnel at photon ring!
    const halfW = THREE.MathUtils.lerp(widthStart, widthEnd, Math.pow(t, 0.92)) * 0.5;
    spine.push({ pos: new THREE.Vector3(x, y, z), r, angle, t, arcLen: cumLen, halfW });
  }

  // 2. Extrude ribbon cross-section perpendicular to TRUE 3D curve tangent
  const upVec = new THREE.Vector3(0, 1, 0);
  const tangent = new THREE.Vector3();
  const sideDir = new THREE.Vector3();
  const bankedSide = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const p = spine[i];
    const pPrev = spine[Math.max(0, i - 1)].pos;
    const pNext = spine[Math.min(segments, i + 1)].pos;

    // Tangent points from inner (t=0) outward (t=1)
    tangent.subVectors(pNext, pPrev).normalize();

    // Horizontal ribbon normal perpendicular to curve flow (points outward-right of flow)
    sideDir.crossVectors(upVec, tangent);
    if (sideDir.lengthSq() < 1e-6) {
      sideDir.set(1, 0, 0);
    } else {
      sideDir.normalize();
    }

    // Ensure sideDir generally points away from black hole center (consistent UV orientation!)
    const radialXZ = new THREE.Vector3(p.pos.x, 0, p.pos.z);
    if (radialXZ.lengthSq() > 1e-6 && sideDir.dot(radialXZ) < 0) {
      sideDir.negate();
    }

    // Gentle 3D sculptural banking on the outer sweep that levels flat into the accretion plane near core
    const bank = bankAngle * Math.sin(p.t * Math.PI * 0.85) * smoothstepJS(0.05, 0.55, p.t);
    bankedSide.copy(sideDir).applyAxisAngle(tangent, bank);

    for (let j = 0; j <= widthSegs; j++) {
      const v = j / widthSegs; // 0 = inner-facing edge, 1 = outer-facing edge
      const offset = (v - 0.5) * 2.0 * p.halfW;

      const vx = p.pos.x + bankedSide.x * offset;
      const vy = p.pos.y + bankedSide.y * offset;
      const vz = p.pos.z + bankedSide.z * offset;

      positions.push(vx, vy, vz);
      uvs.push(p.t, 1.0 - v);
      streamTs.push(p.t);
      arcUs.push(p.arcLen / arcUnitScale);
    }
  }

  const stride = widthSegs + 1;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < widthSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setAttribute('aStreamT', new THREE.Float32BufferAttribute(streamTs, 1));
  geom.setAttribute('aArcU', new THREE.Float32BufferAttribute(arcUs, 1));
  geom.setIndex(indices);
  return geom;
}

/**
 * Crisp Floating 3D Equation Sprites spiraling INWARD along the two primary sweeping highways
 * (matching the bright crisp readable clusters near the streams in orb_02.png & orb_04.png!).
 */
function buildInfallingEquationSprites(spriteAtlas, sharedUniforms) {
  const rng = createRng(8844);
  const count = 210;
  const baseQuad = new THREE.PlaneGeometry(1, 0.42);
  const geom = new THREE.InstancedBufferGeometry();
  geom.index = baseQuad.index;
  geom.attributes.position = baseQuad.attributes.position;
  geom.attributes.uv = baseQuad.attributes.uv;

  const streamData = new Float32Array(count * 4);
  const spriteMeta = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    const phase = rng();
    // Follow the 2 main sweeping highways + subtle spread
    const arm = Math.floor(rng() * 2);
    const baseAngle = -0.35 + arm * Math.PI + (rng() - 0.5) * 0.65;
    const infallRate = 0.026 + rng() * 0.024;
    const ySpread = (rng() - 0.5) * 2.2;

    streamData[i * 4] = phase;
    streamData[i * 4 + 1] = baseAngle;
    streamData[i * 4 + 2] = infallRate;
    streamData[i * 4 + 3] = ySpread;

    const tileIdx = Math.floor(rng() * (spriteAtlas.cols * spriteAtlas.rows));
    const col = tileIdx % spriteAtlas.cols;
    const row = Math.floor(tileIdx / spriteAtlas.cols);

    const scale = 0.62 + rng() * 1.18;
    const opacity = 0.36 + rng() * 0.60;

    spriteMeta[i * 4] = col;
    spriteMeta[i * 4 + 1] = row;
    spriteMeta[i * 4 + 2] = scale;
    spriteMeta[i * 4 + 3] = opacity;
  }

  geom.setAttribute('aStream', new THREE.InstancedBufferAttribute(streamData, 4));
  geom.setAttribute('aMeta', new THREE.InstancedBufferAttribute(spriteMeta, 4));
  geom.instanceCount = count;

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: spriteAtlas.texture },
      uGrid: { value: new THREE.Vector2(spriteAtlas.cols, spriteAtlas.rows) },
      uTime: sharedUniforms.uTime,
      uSpeed: sharedUniforms.uSpeed,
      uBhPos: sharedUniforms.uBhPos,
      uShadowRadius: sharedUniforms.uShadowRadius,
      uProximity: sharedUniforms.uProximity,
      uShatter: sharedUniforms.uShatter
    },
    vertexShader: /* glsl */ `
      attribute vec4 aStream;
      attribute vec4 aMeta;

      uniform float uTime;
      uniform float uSpeed;
      uniform vec2 uGrid;
      uniform float uProximity;
      uniform float uShatter;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vOpacity;
      varying float vLife;

      void main() {
        // Flows continuously from deep space (life=1) into the black hole funnel (life=0)
        float life = 1.0 - fract(aStream.x + uTime * uSpeed * aStream.z);
        vLife = life;

        // Match the open 0.8-turn sweeping spiral geometry!
        float r = 3.4 * pow(34.0 / 3.4, pow(max(1e-4, life), 1.16));
        float spiralAngle = aStream.y + life * 4.95;

        float y = aStream.w * smoothstep(0.0, 0.42, life) + sin(uTime * 0.8 + aStream.y * 3.0) * 0.08 * life;
        vec3 localCenter = vec3(r * sin(spiralAngle), y, r * cos(spiralAngle));

        float tearAmt = (uProximity > 0.001 ? pow(uProximity, 1.5) : 0.0) * uShatter;
        if (tearAmt > 0.001) {
          float shake = sin(uTime * 22.0 + aStream.x * 120.0);
          localCenter.y += shake * 0.35 * tearAmt;
        }

        vec4 worldCenter = modelMatrix * vec4(localCenter, 1.0);
        vec4 viewCenter = viewMatrix * worldCenter;

        float sizeScale = aMeta.z * (0.42 + 0.68 * life);
        vec2 quadOffset = position.xy * sizeScale;
        quadOffset.x *= (1.0 + 0.65 * tearAmt);
        quadOffset.y *= (1.0 - 0.25 * tearAmt);
        viewCenter.xy += quadOffset;

        vWorldPos = worldCenter.xyz;

        float lifeFade = smoothstep(0.0, 0.10, life) * smoothstep(1.0, 0.84, life);
        vOpacity = aMeta.w * lifeFade;

        vec2 cellSize = 1.0 / uGrid;
        vec2 cellOrigin = vec2(aMeta.x * cellSize.x, 1.0 - (aMeta.y + 1.0) * cellSize.y);
        vUv = cellOrigin + uv * cellSize;

        gl_Position = projectionMatrix * viewCenter;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform sampler2D uAtlas;
      uniform vec3 uBhPos;
      uniform float uShadowRadius;
      uniform float uProximity;
      uniform float uShatter;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vOpacity;
      varying float vLife;

      ${SHARED_GLSL}

      void main() {
        float distToBh = length(vWorldPos - uBhPos);
        float innerGuard = smoothstep(uShadowRadius * 1.02, uShadowRadius * 1.25, distToBh);
        if (innerGuard < 0.01) discard;

        vec2 uv = vUv;
        float tearAmt = (uProximity > 0.001 ? pow(uProximity, 1.5) : 0.0) * uShatter;
        if (tearAmt > 0.01) {
          float slice = floor(uv.y * 28.0);
          float shift = (fract(sin(slice * 91.7) * 43758.5) - 0.5) * 0.018 * tearAmt;
          uv.x += shift;
        }

        vec4 tex = texture2D(uAtlas, uv);
        if (tex.a < 0.02) discard;

        float camDist = length(vWorldPos - cameraPosition);
        float nearFade = smoothstep(1.6, 4.4, camDist);
        float bhMask = computeBhOcclusion(vWorldPos, cameraPosition, uBhPos, uShadowRadius);

        float heat = exp(-vLife * 3.8);
        vec3 col = mix(vec3(0.92, 0.78, 0.52), vec3(1.0, 0.97, 0.90), heat);

        float alpha = tex.a * vOpacity * nearFade * bhMask * innerGuard;
        if (alpha < 0.004) discard;

        gl_FragColor = vec4(col * tex.rgb * alpha * (1.15 + 0.45 * heat), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  const mesh = new THREE.Mesh(geom, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

export function createEquationDiskSystem(textures) {
  // Root container tilted diagonally (~22 deg) matching Gargantua orientation
  const rootGroup = new THREE.Group();
  rootGroup.rotation.z = 0.39;

  const innerGroup = new THREE.Group();
  const outerHeroGroup = new THREE.Group();
  rootGroup.add(innerGroup);
  rootGroup.add(outerHeroGroup);

  const sharedUniforms = {
    uTime: { value: 0 },
    uSpeed: { value: 1.0 },
    uBhPos: { value: new THREE.Vector3(0, 0, 0) },
    uShadowRadius: { value: 1.18 * 2.58 },
    uProximity: { value: 0.0 },
    uShatter: { value: 1.0 }
  };

  function makeStreamMaterial(tex, {
    infallSpeed,
    texScaleU,
    opacity,
    borderGlow = 0.09,
    tint = new THREE.Color('#d9b678')
  }) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: tex },
        uTime: sharedUniforms.uTime,
        uSpeed: sharedUniforms.uSpeed,
        uInfallSpeed: { value: infallSpeed },
        uTexScaleU: { value: texScaleU },
        uOpacity: { value: opacity },
        uBorderGlow: { value: borderGlow },
        uProximity: sharedUniforms.uProximity,
        uShatter: sharedUniforms.uShatter,
        uTint: { value: tint },
        uBhPos: sharedUniforms.uBhPos,
        uShadowRadius: sharedUniforms.uShadowRadius
      },
      vertexShader: streamVertexShader,
      fragmentShader: streamFragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    });
  }

  // ============================================================================
  // EXACT SCULPTURAL 3D INFALLING HIGHWAY ENSEMBLE (matching orb_02, orb_04, orb_05, orb_06!)
  // Open ~0.72-0.86 turn wide cosmic scrolls sweeping straight in from off-screen into the funnel,
  // with clean dark starry horseshoe voids & twin dark diagonal clefts right next to the core!
  // ============================================================================
  const highwayConfigs = [
    // 1. Primary Wide Cosmic Scroll Highway A (sweeps straight in from bottom-left -> wraps around top -> plunges into core!)
    {
      startAngle: -0.35,
      turns: 0.78,
      rStart: 3.16,
      rEnd: 54.0,
      widthStart: 2.1,
      widthEnd: 16.5,
      yOuter: -0.9,
      yMidLift: 0.35,
      bankAngle: 0.14,
      spiralPower: 1.18,
      arcUnitScale: 24.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.12,
      texScaleU: 0.72,
      opacity: 0.88,
      borderGlow: 0.08,
      tint: new THREE.Color('#dbb87c'),
      targetGroup: innerGroup,
      rotSpeed: 0.008
    },
    // 2. Primary Wide Cosmic Scroll Highway B (180° twin: curls up into upper-right & sweeps around bottom -> plunges into core!)
    {
      startAngle: -0.35 + Math.PI,
      turns: 0.79,
      rStart: 3.16,
      rEnd: 54.0,
      widthStart: 2.1,
      widthEnd: 16.5,
      yOuter: 2.2,
      yMidLift: -0.45,
      bankAngle: -0.16,
      spiralPower: 1.18,
      arcUnitScale: 24.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.12,
      texScaleU: 0.72,
      opacity: 0.84,
      borderGlow: 0.08,
      tint: new THREE.Color('#d2ac6d'),
      targetGroup: innerGroup,
      rotSpeed: 0.008
    },
    // 3. Secondary Sleek Curved Stream C (dips gracefully below-right of core like orb_04.png mid-right ribbon!)
    {
      startAngle: 0.35,
      turns: 0.86,
      rStart: 3.22,
      rEnd: 44.0,
      widthStart: 1.15,
      widthEnd: 6.4,
      yOuter: -1.8,
      yMidLift: -0.85,
      bankAngle: 0.22,
      spiralPower: 1.22,
      arcUnitScale: 20.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.165,
      texScaleU: 0.78,
      opacity: 0.62,
      borderGlow: 0.10,
      tint: new THREE.Color('#e0bf84'),
      targetGroup: innerGroup,
      rotSpeed: 0.011
    },
    // 4. Secondary Sleek Curved Stream D (opposite twin adding layered depth in Top View)
    {
      startAngle: 0.35 + Math.PI,
      turns: 0.86,
      rStart: 3.22,
      rEnd: 44.0,
      widthStart: 1.15,
      widthEnd: 6.2,
      yOuter: 1.9,
      yMidLift: 0.75,
      bankAngle: -0.20,
      spiralPower: 1.22,
      arcUnitScale: 20.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.165,
      texScaleU: 0.78,
      opacity: 0.56,
      borderGlow: 0.09,
      tint: new THREE.Color('#cba363'),
      targetGroup: innerGroup,
      rotSpeed: 0.011
    },
    // 5. Sweeping Foreground Hero Marquee Stream (passes close across bottom-right foreground in Edge View,
    //    then curves cleanly away and spirals straight INTO the black hole!)
    {
      startAngle: -1.85,
      turns: 0.66,
      rStart: 3.32,
      rEnd: 38.0,
      widthStart: 1.0,
      widthEnd: 6.8,
      yOuter: -1.15,
      yMidLift: -0.45,
      bankAngle: 0.18,
      spiralPower: 1.14,
      arcUnitScale: 22.0,
      tex: textures.heroRibbon,
      infallSpeed: 0.105,
      texScaleU: 0.48,
      opacity: 0.90,
      borderGlow: 0.14,
      tint: new THREE.Color('#f2d8a4'),
      targetGroup: outerHeroGroup,
      rotSpeed: 0.006
    }
  ];

  const animatedStreams = [];
  for (const cfg of highwayConfigs) {
    const geom = buildInfallingHighwayGeometry(cfg);
    const mesh = new THREE.Mesh(geom, makeStreamMaterial(cfg.tex, cfg));
    mesh.renderOrder = cfg.targetGroup === outerHeroGroup ? 3 : 2;
    cfg.targetGroup.add(mesh);
    animatedStreams.push({ mesh, rotSpeed: cfg.rotSpeed });
  }

  // Crisp Floating 3D Equation Sprites plunging along the highways
  const sprites = buildInfallingEquationSprites(textures.spriteAtlas, sharedUniforms);
  innerGroup.add(sprites);

  return {
    rootGroup,
    innerGroup,
    outerHeroGroup,
    sharedUniforms,
    update(dt, elapsed, speed, bhPos, proximity, shatterIntensity) {
      sharedUniforms.uTime.value = elapsed;
      sharedUniforms.uSpeed.value = speed;
      sharedUniforms.uBhPos.value.copy(bhPos);
      sharedUniforms.uProximity.value = proximity;
      sharedUniforms.uShatter.value = shatterIntensity;

      // Ultra-gentle precession while equations flow visibly inward along the sweeping highways
      for (const s of animatedStreams) {
        s.mesh.rotation.y += dt * speed * s.rotSpeed;
      }

      const invRootQuat = rootGroup.quaternion.clone().invert();
      const localBhOffset = bhPos.clone().applyQuaternion(invRootQuat);
      innerGroup.position.copy(localBhOffset);
      outerHeroGroup.position.copy(localBhOffset).multiplyScalar(0.28);
    }
  };
}
