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
    // Keep pure black event horizon shadow crisp and unobstructed
    float distToBh = length(vWorldPos - uBhPos);
    float innerShadowGuard = smoothstep(uShadowRadius * 0.97, uShadowRadius * 1.12, distToBh);
    if (innerShadowGuard < 0.005) discard;

    // Continuous inward gravitational flow along each vertical spiral curtain
    float accelStretch = 1.0 + 0.42 * exp(-vStreamT * 5.0);
    float flowU = vArcU * uTexScaleU * accelStretch + uTime * uSpeed * uInfallSpeed;
    vec2 sampleUv = vec2(fract(flowU), vUv.y);

    // Tidal shatter UV fracture when camera zooms close to the black hole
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

    // Sleek crisp ribbon borders on top & bottom edges of the vertical curtain
    float edgeV = smoothstep(0.0, 0.03, vUv.y) * smoothstep(1.0, 0.97, vUv.y);
    float topHairline = uBorderGlow * exp(-abs(vUv.y - 0.985) * 85.0);
    float botHairline = (uBorderGlow * 0.55) * exp(-abs(vUv.y - 0.015) * 85.0);
    float hairline = (topHairline + botHairline) * shardMask;

    // Smooth entry from outer space & luminous compression into the golden photon funnel
    float outerFade = smoothstep(1.0, 0.84, vStreamT);
    float innerFade = smoothstep(0.0, 0.05, vStreamT);
    float endEnvelope = outerFade * innerFade * innerShadowGuard;

    // Thermal heating: rich antique bronze-gold outside -> glowing champagne-white near core
    float infallHeat = exp(-max(0.0, distToBh - uShadowRadius) * 0.21);
    vec3 colHot = vec3(1.0, 0.96, 0.87);
    vec3 col = mix(uTint, colHot, clamp(infallHeat * 0.82 + tex.a * 0.24, 0.0, 1.0));

    // Close camera soft clip
    float camDist = length(vWorldPos - cameraPosition);
    float nearFade = smoothstep(1.2, 3.8, camDist);

    // Event horizon shadow occlusion for ribbons passing behind the black hole
    float bhMask = computeBhOcclusion(vWorldPos, cameraPosition, uBhPos, uShadowRadius);

    float infallPulse = 0.93 + 0.07 * sin(vArcU * 1.5 + uTime * uSpeed * 2.2);

    float eqAlpha = tex.a * edgeV * uOpacity * shardMask;
    float alpha = (eqAlpha + hairline + crackGlow * edgeV * 0.50) * endEnvelope * nearFade * bhMask * infallPulse;
    if (alpha < 0.003) discard;

    float funnelBoost = 0.94 + 0.86 * infallHeat;
    vec3 eqRgb = col * tex.rgb * eqAlpha * funnelBoost;
    vec3 borderRgb = vec3(1.0, 0.90, 0.70) * hairline * (0.72 + 0.75 * infallHeat);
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
 * Builds a STANDING VERTICAL 3D SPIRAL CURTAIN RIBBON!
 * - On the outer & mid sweep, the ribbon stands UPRIGHT/VERTICAL (`outerTilt` ~ 78°–89°),
 *   so in Edge View you see the full dramatic vertical face & graceful U-turn folds
 *   (matching both reference screenshots!).
 * - As the ribbon spirals inward toward the black hole (t -> 0), it smoothly twists &
 *   narrows (`innerTilt` ~ 12°–28°) to fold seamlessly into the glowing golden photon funnel!
 */
function buildVerticalSpiralRibbonGeometry({
  rStart = 3.12,
  rEnd = 40.0,
  turns = 1.05,
  startAngle = 0,
  heightStart = 1.2,
  heightEnd = 7.0,
  outerTiltDeg = 85,   // ~85 deg = standing vertical wall!
  innerTiltDeg = 18,   // folds smoothly into accretion funnel near core
  segments = 240,
  heightSegs = 8,
  yOuter = 0.0,
  yMidLift = 0.0,
  spiralPower = 1.12,
  arcUnitScale = 20.0
}) {
  const positions = [];
  const uvs = [];
  const streamTs = [];
  const arcUs = [];
  const indices = [];

  const spine = [];
  let cumLen = 0;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments; // 0 = sucked into photon ring, 1 = far outer space
    const angle = startAngle + t * turns * Math.PI * 2;
    const r = rStart * Math.pow(rEnd / rStart, Math.pow(t, spiralPower));

    // Graceful 3D vertical elevation curve that funnels cleanly into y = 0 at the singularity
    const funnelFlat = smoothstepJS(0.0, 0.28, t);
    const y = (yOuter * Math.pow(t, 1.25) + yMidLift * Math.sin(t * Math.PI)) * funnelFlat;

    const x = r * Math.sin(angle);
    const z = r * Math.cos(angle);

    if (i > 0) {
      const prev = spine[i - 1];
      cumLen += Math.hypot(x - prev.pos.x, y - prev.pos.y, z - prev.pos.z);
    }

    const halfH = THREE.MathUtils.lerp(heightStart, heightEnd, Math.pow(t, 0.86)) * 0.5;
    spine.push({ pos: new THREE.Vector3(x, y, z), r, angle, t, arcLen: cumLen, halfH });
  }

  const worldUp = new THREE.Vector3(0, 1, 0);
  const tangent = new THREE.Vector3();
  const radialPerp = new THREE.Vector3();
  const vertPerp = new THREE.Vector3();
  const extrudeDir = new THREE.Vector3();

  const outerTilt = THREE.MathUtils.degToRad(outerTiltDeg);
  const innerTilt = THREE.MathUtils.degToRad(innerTiltDeg);

  for (let i = 0; i <= segments; i++) {
    const p = spine[i];
    const pPrev = spine[Math.max(0, i - 1)].pos;
    const pNext = spine[Math.min(segments, i + 1)].pos;

    // Curve tangent pointing from inner (t=0) outward (t=1)
    tangent.subVectors(pNext, pPrev).normalize();

    // Horizontal normal perpendicular to curve tangent
    radialPerp.crossVectors(worldUp, tangent);
    if (radialPerp.lengthSq() < 1e-6) {
      radialPerp.set(1, 0, 0);
    } else {
      radialPerp.normalize();
    }

    // Orient radialPerp outward away from black hole center
    const radialXZ = new THREE.Vector3(p.pos.x, 0, p.pos.z);
    if (radialXZ.lengthSq() > 1e-6 && radialPerp.dot(radialXZ) < 0) {
      radialPerp.negate();
    }

    // Upright vertical axis perpendicular to both tangent and radialPerp (points toward +Y!)
    vertPerp.crossVectors(tangent, radialPerp).normalize();
    if (vertPerp.y < 0) {
      vertPerp.negate();
    }

    // Smooth twist from flat-ish inner funnel (innerTilt) -> tall standing vertical curtain (outerTilt)!
    const tilt = THREE.MathUtils.lerp(innerTilt, outerTilt, smoothstepJS(0.0, 0.36, p.t));
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);

    // Note: -cosT on radialPerp puts v=1 (top of glyphs) on the inner/upper edge when flat,
    // and +sinT on vertPerp puts v=1 (top of glyphs) at +Y top when standing vertically!
    extrudeDir
      .set(0, 0, 0)
      .addScaledVector(radialPerp, -cosT)
      .addScaledVector(vertPerp, sinT)
      .normalize();

    for (let j = 0; j <= heightSegs; j++) {
      const v = j / heightSegs; // 0 = bottom edge (-Y), 1 = top edge (+Y)
      const offset = (v - 0.5) * 2.0 * p.halfH;

      const vx = p.pos.x + extrudeDir.x * offset;
      const vy = p.pos.y + extrudeDir.y * offset;
      const vz = p.pos.z + extrudeDir.z * offset;

      positions.push(vx, vy, vz);
      // uv.y = v so v=1 (+Y top of standing vertical curtain) maps to top of glyphs & crisp upper hairline!
      uvs.push(p.t, v);
      streamTs.push(p.t);
      arcUs.push(p.arcLen / arcUnitScale);
    }
  }

  const stride = heightSegs + 1;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < heightSegs; j++) {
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
 * Crisp Floating 3D Equation Sprites spiraling INWARD along the vertical ribbon streams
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
    const arm = Math.floor(rng() * 4);
    const baseAngle = -0.55 + (arm / 4) * Math.PI * 2 + (rng() - 0.5) * 0.55;
    const infallRate = 0.026 + rng() * 0.024;
    const ySpread = (rng() - 0.5) * 3.4;

    streamData[i * 4] = phase;
    streamData[i * 4 + 1] = baseAngle;
    streamData[i * 4 + 2] = infallRate;
    streamData[i * 4 + 3] = ySpread;

    const tileIdx = Math.floor(rng() * (spriteAtlas.cols * spriteAtlas.rows));
    const col = tileIdx % spriteAtlas.cols;
    const row = Math.floor(tileIdx / spriteAtlas.cols);

    const scale = 0.58 + rng() * 1.15;
    const opacity = 0.38 + rng() * 0.60;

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
        float life = 1.0 - fract(aStream.x + uTime * uSpeed * aStream.z);
        vLife = life;

        float r = 3.4 * pow(34.0 / 3.4, pow(max(1e-4, life), 1.12));
        float spiralAngle = aStream.y + life * 6.2;

        float y = aStream.w * smoothstep(0.0, 0.42, life) + sin(uTime * 0.8 + aStream.y * 3.0) * 0.10 * life;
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
  // Diagonal Gargantua tilt (~22 deg bottom-left to top-right)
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
    borderGlow = 0.14,
    tint = new THREE.Color('#dfb97c')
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
  // 11 LAYERED STANDING-VERTICAL 3D SPIRAL CURTAINS (matching user's 2 reference screenshots!)
  // Every ribbon stands UPRIGHT/VERTICAL on its sweeping outer & mid curves (showing full
  // broad readable equation faces & dramatic curved U-turn folds!) and smoothly twists &
  // funnels straight INTO the black hole photon ring!
  // ============================================================================
  const ribbonConfigs = [
    // 1. FOREGROUND HERO VERTICAL CURTAIN: sweeps tall & upright across bottom-right foreground!
    {
      startAngle: -1.78,
      turns: 0.96,
      rStart: 3.18,
      rEnd: 35.0,
      heightStart: 1.15,
      heightEnd: 6.4,
      outerTiltDeg: 88,
      innerTiltDeg: 18,
      yOuter: -2.4,
      yMidLift: -0.9,
      spiralPower: 1.10,
      arcUnitScale: 19.0,
      tex: textures.heroRibbon,
      infallSpeed: 0.115,
      texScaleU: 0.56,
      opacity: 0.94,
      borderGlow: 0.30,
      tint: new THREE.Color('#f4dca8'),
      targetGroup: outerHeroGroup,
      rotSpeed: 0.008
    },

    // 2. PRIMARY TALL VERTICAL SPIRAL WALL A (sweeps from lower-left -> loops U-turn upper-right -> into core!)
    {
      startAngle: -0.52,
      turns: 1.08,
      rStart: 3.12,
      rEnd: 42.0,
      heightStart: 1.65,
      heightEnd: 9.8,
      outerTiltDeg: 84,
      innerTiltDeg: 14,
      yOuter: -0.7,
      yMidLift: 0.45,
      spiralPower: 1.14,
      arcUnitScale: 21.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.135,
      texScaleU: 0.72,
      opacity: 0.82,
      borderGlow: 0.16,
      tint: new THREE.Color('#e0be82'),
      targetGroup: innerGroup,
      rotSpeed: 0.010
    },

    // 3. PRIMARY TALL VERTICAL SPIRAL WALL B (180° twin sweeping up-right & around back into core!)
    {
      startAngle: -0.52 + Math.PI,
      turns: 1.10,
      rStart: 3.12,
      rEnd: 44.0,
      heightStart: 1.65,
      heightEnd: 9.8,
      outerTiltDeg: 84,
      innerTiltDeg: 14,
      yOuter: 1.8,
      yMidLift: -0.55,
      spiralPower: 1.14,
      arcUnitScale: 21.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.132,
      texScaleU: 0.72,
      opacity: 0.78,
      borderGlow: 0.15,
      tint: new THREE.Color('#d6b072'),
      targetGroup: innerGroup,
      rotSpeed: 0.010
    },

    // 4. MID-WIDTH VERTICAL RIBBON C (sleek curved vertical strip sweeping across middle-right space!)
    {
      startAngle: 0.22,
      turns: 1.18,
      rStart: 3.14,
      rEnd: 35.0,
      heightStart: 0.95,
      heightEnd: 4.5,
      outerTiltDeg: 87,
      innerTiltDeg: 20,
      yOuter: -1.35,
      yMidLift: -0.5,
      spiralPower: 1.12,
      arcUnitScale: 18.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.165,
      texScaleU: 0.78,
      opacity: 0.66,
      borderGlow: 0.18,
      tint: new THREE.Color('#e6c58b'),
      targetGroup: innerGroup,
      rotSpeed: 0.013
    },

    // 5. MID-WIDTH VERTICAL RIBBON D (opposite twin)
    {
      startAngle: 0.22 + Math.PI,
      turns: 1.18,
      rStart: 3.14,
      rEnd: 35.0,
      heightStart: 0.95,
      heightEnd: 4.3,
      outerTiltDeg: 87,
      innerTiltDeg: 20,
      yOuter: 1.45,
      yMidLift: 0.55,
      spiralPower: 1.12,
      arcUnitScale: 18.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.162,
      texScaleU: 0.78,
      opacity: 0.62,
      borderGlow: 0.16,
      tint: new THREE.Color('#cfa86a'),
      targetGroup: innerGroup,
      rotSpeed: 0.013
    },

    // 6. HIGH-ELEVATION VERTICAL CURTAIN E (sweeps gracefully above the equatorial plane)
    {
      startAngle: 0.98,
      turns: 1.04,
      rStart: 3.20,
      rEnd: 39.0,
      heightStart: 1.1,
      heightEnd: 5.6,
      outerTiltDeg: 80,
      innerTiltDeg: 18,
      yOuter: 3.1,
      yMidLift: 1.5,
      spiralPower: 1.15,
      arcUnitScale: 20.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.145,
      texScaleU: 0.74,
      opacity: 0.52,
      borderGlow: 0.14,
      tint: new THREE.Color('#d8b375'),
      targetGroup: innerGroup,
      rotSpeed: 0.011
    },

    // 7. LOW-ELEVATION VERTICAL CURTAIN F (sweeps gracefully below the equatorial plane)
    {
      startAngle: 0.98 + Math.PI,
      turns: 1.04,
      rStart: 3.20,
      rEnd: 39.0,
      heightStart: 1.1,
      heightEnd: 5.4,
      outerTiltDeg: 80,
      innerTiltDeg: 18,
      yOuter: -2.9,
      yMidLift: -1.35,
      spiralPower: 1.15,
      arcUnitScale: 20.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.145,
      texScaleU: 0.74,
      opacity: 0.50,
      borderGlow: 0.14,
      tint: new THREE.Color('#cca566'),
      targetGroup: innerGroup,
      rotSpeed: 0.011
    },

    // 8. SLENDER FAST VERTICAL STREAM G (crisp thin high-speed stream weaving around the mid-field)
    {
      startAngle: -1.15,
      turns: 1.32,
      rStart: 3.08,
      rEnd: 31.0,
      heightStart: 0.65,
      heightEnd: 2.6,
      outerTiltDeg: 89,
      innerTiltDeg: 22,
      yOuter: 0.55,
      yMidLift: 0.8,
      spiralPower: 1.08,
      arcUnitScale: 16.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.21,
      texScaleU: 0.85,
      opacity: 0.58,
      borderGlow: 0.22,
      tint: new THREE.Color('#ebd09c'),
      targetGroup: innerGroup,
      rotSpeed: 0.016
    },

    // 9. SLENDER FAST VERTICAL STREAM H (180° twin)
    {
      startAngle: -1.15 + Math.PI,
      turns: 1.32,
      rStart: 3.08,
      rEnd: 31.0,
      heightStart: 0.65,
      heightEnd: 2.5,
      outerTiltDeg: 89,
      innerTiltDeg: 22,
      yOuter: -0.65,
      yMidLift: -0.75,
      spiralPower: 1.08,
      arcUnitScale: 16.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.205,
      texScaleU: 0.85,
      opacity: 0.54,
      borderGlow: 0.20,
      tint: new THREE.Color('#d8b578'),
      targetGroup: innerGroup,
      rotSpeed: 0.016
    },

    // 10. SECONDARY MARQUEE VERTICAL RIBBON I (adds extra rich foreground/midground readable formulas!)
    {
      startAngle: 1.42,
      turns: 0.94,
      rStart: 3.30,
      rEnd: 37.0,
      heightStart: 0.9,
      heightEnd: 4.6,
      outerTiltDeg: 88,
      innerTiltDeg: 18,
      yOuter: -1.8,
      yMidLift: 0.6,
      spiralPower: 1.12,
      arcUnitScale: 19.0,
      tex: textures.heroRibbon,
      infallSpeed: 0.125,
      texScaleU: 0.58,
      opacity: 0.60,
      borderGlow: 0.18,
      tint: new THREE.Color('#e8ca94'),
      targetGroup: outerHeroGroup,
      rotSpeed: 0.009
    },

    // 11. GRAND OUTER ATMOSPHERIC VERTICAL VEIL J (sweeping distant tall translucent scroll for deep scale!)
    {
      startAngle: -0.05,
      turns: 0.88,
      rStart: 4.5,
      rEnd: 50.0,
      heightStart: 2.0,
      heightEnd: 11.5,
      outerTiltDeg: 74,
      innerTiltDeg: 15,
      yOuter: 0.6,
      yMidLift: -0.9,
      spiralPower: 1.18,
      arcUnitScale: 24.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.095,
      texScaleU: 0.66,
      opacity: 0.42,
      borderGlow: 0.10,
      tint: new THREE.Color('#c2995a'),
      targetGroup: outerHeroGroup,
      rotSpeed: 0.007
    }
  ];

  const animatedStreams = [];
  for (const cfg of ribbonConfigs) {
    const geom = buildVerticalSpiralRibbonGeometry(cfg);
    const mesh = new THREE.Mesh(geom, makeStreamMaterial(cfg.tex, cfg));
    mesh.renderOrder = cfg.targetGroup === outerHeroGroup ? 3 : 2;
    cfg.targetGroup.add(mesh);
    animatedStreams.push({ mesh, rotSpeed: cfg.rotSpeed });
  }

  // Crisp Floating 3D Equation Sprites spiraling inward along the ribbons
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
