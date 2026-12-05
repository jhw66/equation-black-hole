import * as THREE from 'three';

function createRng(seed = 54321) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Shared GLSL helpers: Black Hole event-horizon occlusion + procedural Voronoi shatter noise.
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
    return smoothstep(shadowRadius * 0.94, shadowRadius * 1.14, perpDist);
  }

  vec2 hash22(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453123);
  }

  // Returns vec2(minDistToCenter, edgeDist) for crisp polygonal shattering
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
  attribute float aStreamT; // 0.0 = swallowed at photon ring, 1.0 = far outer space
  attribute float aArcU;    // true arc-length coordinate from inner (0) to outer (L)

  uniform float uTime;
  uniform float uSpeed;
  uniform float uProximity;
  uniform float uShatter;
  uniform vec3 uBhPos;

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

    // Tidal vertex fracturing as camera approaches the singularity!
    float tearAmt = pow(uProximity, 1.55) * uShatter;
    if (tearAmt > 0.001) {
      vec2 shardId = floor(vec2(aArcU * 6.5, uv.y * 5.0));
      float h1 = hash12(shardId) - 0.5;
      float h2 = hash12(shardId + 19.7) - 0.5;
      float h3 = hash12(shardId + 43.1) - 0.5;

      // Stronger spaghettification & shard separation on inner/mid portions of the stream
      float localShear = (0.45 + 0.95 * (1.0 - aStreamT)) * tearAmt;
      float pulse = 0.65 + 0.35 * sin(uTime * 11.0 + h1 * 40.0);

      // Pull shards erratically inward and scatter vertically off the ribbon plane
      vec3 inwardDir = -normalize(pos + vec3(0.0001));
      pos += inwardDir * (h1 * 1.45 * localShear * pulse);
      pos.y += h2 * 1.65 * localShear;
      pos.xz += vec2(h3, -h1) * 0.85 * localShear;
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
    // Non-linear gravitational acceleration along the stream:
    // Equations accelerate & stretch slightly as they plunge toward vStreamT -> 0!
    float accelStretch = 1.0 + 0.42 * exp(-vStreamT * 4.5);
    float flowU = vArcU * uTexScaleU * accelStretch + uTime * uSpeed * uInfallSpeed;
    vec2 sampleUv = vec2(fract(flowU), vUv.y);

    // Tidal shatter UV crack displacement & glowing fracture lines when close to black hole
    float tearAmt = pow(uProximity, 1.45) * uShatter;
    float crackGlow = 0.0;
    float shardMask = 1.0;

    if (tearAmt > 0.01) {
      vec2 voroCoord = vec2(flowU * 3.8, vUv.y * 4.5);
      vec2 voro = voronoiCrack(voroCoord);
      vec2 cellJitter = hash22(floor(voroCoord)) - 0.5;

      // Displace UV inside each fractured shard
      sampleUv = vec2(fract(flowU + cellJitter.x * 0.09 * tearAmt), clamp(vUv.y + cellJitter.y * 0.14 * tearAmt, 0.01, 0.99));

      // Dissolve gaps along Voronoi fractures so the ribbon literally breaks into shards!
      float crackWidth = 0.025 + 0.13 * tearAmt * (0.45 + 0.55 * (1.0 - vStreamT));
      shardMask = smoothstep(crackWidth * 0.45, crackWidth * 1.15, voro.y);

      // Glowing molten gold fracture edges along torn shard borders
      crackGlow = exp(-abs(voro.y - crackWidth) * 32.0) * tearAmt * 1.35;
    }

    vec4 tex = texture2D(uMap, sampleUv);

    // Crisp ribbon edges with subtle glowing architectural hairline borders
    float edgeV = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
    float topHairline = uBorderGlow * exp(-abs(vUv.y - 0.97) * 62.0);
    float botHairline = (uBorderGlow * 0.45) * exp(-abs(vUv.y - 0.03) * 62.0);
    float hairline = (topHairline + botHairline) * shardMask;

    // Smooth fade-in from far deep space (vStreamT -> 1) and plunge into photon ring (vStreamT -> 0)
    float outerFade = smoothstep(1.0, 0.80, vStreamT);
    float innerFade = smoothstep(0.0, 0.07, vStreamT);
    float endEnvelope = outerFade * innerFade;

    // Thermal heating as the stream plunges closer to the event horizon!
    float distToBh = length(vWorldPos - uBhPos);
    float infallHeat = exp(-max(0.0, distToBh - 3.0) * 0.17);
    vec3 colHot = vec3(1.0, 0.96, 0.86);
    vec3 col = mix(uTint, colHot, clamp(infallHeat * 0.78 + tex.a * 0.24, 0.0, 1.0));

    // Close camera soft clip
    float camDist = length(vWorldPos - cameraPosition);
    float nearFade = smoothstep(0.9, 3.2, camDist);

    // Occlusion behind black hole event horizon shadow
    float bhMask = computeBhOcclusion(vWorldPos, cameraPosition, uBhPos, uShadowRadius);

    // Subtle longitudinal energy pulse traveling inward along the stream
    float infallPulse = 0.90 + 0.10 * sin(vArcU * 1.6 + uTime * uSpeed * 2.4);

    float eqAlpha = tex.a * edgeV * uOpacity * shardMask;
    float alpha = (eqAlpha + hairline + crackGlow * edgeV * 0.55) * endEnvelope * nearFade * bhMask * infallPulse;
    if (alpha < 0.003) discard;

    vec3 eqRgb = col * tex.rgb * eqAlpha * (0.95 + 0.55 * infallHeat);
    vec3 borderRgb = vec3(1.0, 0.91, 0.72) * hairline;
    vec3 crackRgb = vec3(1.0, 0.86, 0.60) * crackGlow * edgeV * (0.4 + tex.a);

    vec3 outRgb = (eqRgb + borderRgb + crackRgb) * endEnvelope * nearFade * bhMask * infallPulse;
    gl_FragColor = vec4(outRgb, alpha);
  }
`;

/**
 * Builds a genuine 3D infalling tidal spiral ribbon that originates far in deep space (rEnd)
 * and curves gracefully INWARD to plunge straight into the black hole photon ring (rStart).
 * Uses true cumulative arc length for UV.x so equations stay undistorted and flow continuously inward!
 */
function buildInfallingSpiralStreamGeometry({
  rStart = 2.75,
  rEnd = 34.0,
  turns = 1.32,
  startAngle = 0,
  widthStart = 1.35,
  widthEnd = 7.4,
  segments = 280,
  widthSegs = 6,
  yOuter = 0.0,
  yArcAmp = 0.65,
  bankAngle = 0.12,
  spiralPower = 1.08
}) {
  const positions = [];
  const uvs = [];
  const streamTs = [];
  const arcUs = [];
  const indices = [];

  // First pass: compute spine points & cumulative arc length from inner (t=0) to outer (t=1)
  const spine = [];
  let cumLen = 0;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments; // 0 = sucked into black hole, 1 = far outer space
    // Logarithmic/power spiral: tight dramatic curl near core, sweeping majestic arc outside
    const angle = startAngle + t * turns * Math.PI * 2;
    const r = rStart * Math.pow(rEnd / rStart, Math.pow(t, spiralPower));

    // Gentle 3D sculptural wave & funneling into y = 0 at the singularity
    const funnelFactor = smoothstepJS(0.0, 0.35, t);
    const y = (yOuter * Math.pow(t, 1.2) + Math.sin(t * Math.PI * 2.0 + startAngle) * yArcAmp * t) * funnelFactor;

    const x = r * Math.sin(angle);
    const z = r * Math.cos(angle);

    if (i > 0) {
      const prev = spine[i - 1];
      cumLen += Math.hypot(x - prev.x, y - prev.y, z - prev.z);
    }

    // Ribbon tapers slightly narrower as tidal forces squeeze it into the photon ring
    const tipOuter = Math.sin(Math.min(1, (1 - t) * 6.0) * Math.PI * 0.5);
    const halfW = THREE.MathUtils.lerp(widthStart, widthEnd, Math.pow(t, 0.82)) * 0.5 * (0.35 + 0.65 * tipOuter);

    spine.push({ x, y, z, r, angle, t, arcLen: cumLen, halfW });
  }

  // Second pass: extrude ribbon cross-section perpendicular to radial/spiral direction with subtle 3D banking
  for (let i = 0; i <= segments; i++) {
    const p = spine[i];
    const sinA = Math.sin(p.angle);
    const cosA = Math.cos(p.angle);

    // Radial outward vector in XZ plane
    const rx = sinA;
    const rz = cosA;

    // Subtle 3D tilt/banking on outer reaches that flattens cleanly into the equatorial plane at the photon ring
    const bank = bankAngle * Math.sin(p.t * Math.PI) * (0.4 + 0.6 * p.t);
    const cosB = Math.cos(bank);
    const sinB = Math.sin(bank);

    for (let j = 0; j <= widthSegs; j++) {
      const v = j / widthSegs; // 0 = inner edge of ribbon, 1 = outer edge of ribbon
      const offset = (v - 0.5) * 2.0 * p.halfW;

      const vx = p.x + rx * offset * cosB;
      const vy = p.y + offset * sinB;
      const vz = p.z + rz * offset * cosB;

      positions.push(vx, vy, vz);
      // uv.y = 1 - v so inner-facing edge aligns with top of glyphs & crisp top hairline
      uvs.push(p.t, 1.0 - v);
      streamTs.push(p.t);
      arcUs.push(p.arcLen / 18.0); // normalized world arc-length units for crisp text aspect ratio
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

function smoothstepJS(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Floating 3D Equation Sprites that continuously spiral INWARD into the black hole along tidal streams,
 * accelerating, heating up, and stretching/shattering as the camera gets closer!
 */
function buildInfallingEquationSprites(spriteAtlas, sharedUniforms) {
  const rng = createRng(8844);
  const count = 230;
  const baseQuad = new THREE.PlaneGeometry(1, 0.42);
  const geom = new THREE.InstancedBufferGeometry();
  geom.index = baseQuad.index;
  geom.attributes.position = baseQuad.attributes.position;
  geom.attributes.uv = baseQuad.attributes.uv;

  // phase (0..1 along infall lifecycle), baseAngle, infallRate, ySpread
  const streamData = new Float32Array(count * 4);
  // tileCol, tileRow, scale, opacity
  const spriteMeta = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    const phase = rng();
    const arm = Math.floor(rng() * 4);
    const baseAngle = (arm / 4) * Math.PI * 2 + (rng() - 0.5) * 0.72;
    const infallRate = 0.032 + rng() * 0.028;
    const ySpread = (rng() - 0.5) * 1.9;

    streamData[i * 4] = phase;
    streamData[i * 4 + 1] = baseAngle;
    streamData[i * 4 + 2] = infallRate;
    streamData[i * 4 + 3] = ySpread;

    const tileIdx = Math.floor(rng() * (spriteAtlas.cols * spriteAtlas.rows));
    const col = tileIdx % spriteAtlas.cols;
    const row = Math.floor(tileIdx / spriteAtlas.cols);

    const scale = 0.72 + rng() * 1.48;
    const opacity = 0.38 + rng() * 0.6;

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
        // Life progresses from 1.0 (far outer space) -> 0.0 (swallowed by black hole!)
        float life = 1.0 - fract(aStream.x + uTime * uSpeed * aStream.z);
        vLife = life;

        // Exponential spiral plunge into the singularity
        float r = 3.2 * pow(27.0 / 3.2, pow(life, 1.15));
        float spiralAngle = aStream.y + life * 7.8;

        // Funnel vertically into y = 0 as it approaches the event horizon
        float y = aStream.w * smoothstep(0.0, 0.45, life) + sin(uTime * 0.8 + aStream.y * 3.0) * 0.08 * life;

        vec3 localCenter = vec3(r * sin(spiralAngle), y, r * cos(spiralAngle));

        // Tidal jitter & spaghettification stretch when camera approaches
        float tearAmt = pow(uProximity, 1.5) * uShatter;
        if (tearAmt > 0.001) {
          float shake = sin(uTime * 22.0 + aStream.x * 120.0);
          localCenter.y += shake * 0.35 * tearAmt;
        }

        vec4 worldCenter = modelMatrix * vec4(localCenter, 1.0);
        vec4 viewCenter = viewMatrix * worldCenter;

        // Scale down gently right as it plunges into the horizon; stretch slightly under tidal shear
        float sizeScale = aMeta.z * (0.45 + 0.65 * life);
        vec2 quadOffset = position.xy * sizeScale;
        quadOffset.x *= (1.0 + 0.65 * tearAmt);
        quadOffset.y *= (1.0 - 0.25 * tearAmt);
        viewCenter.xy += quadOffset;

        vWorldPos = worldCenter.xyz;

        // Fade cleanly in from deep space & out inside photon ring
        float lifeFade = smoothstep(0.0, 0.09, life) * smoothstep(1.0, 0.85, life);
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
        vec2 uv = vUv;
        float tearAmt = pow(uProximity, 1.5) * uShatter;
        if (tearAmt > 0.01) {
          // Micro-fragment slices on close-up formulas
          float slice = floor(uv.y * 28.0);
          float shift = (fract(sin(slice * 91.7) * 43758.5) - 0.5) * 0.018 * tearAmt;
          uv.x += shift;
        }

        vec4 tex = texture2D(uAtlas, uv);
        if (tex.a < 0.02) discard;

        float camDist = length(vWorldPos - cameraPosition);
        float nearFade = smoothstep(1.4, 4.2, camDist);
        float bhMask = computeBhOcclusion(vWorldPos, cameraPosition, uBhPos, uShadowRadius);

        float heat = exp(-vLife * 3.8);
        vec3 col = mix(vec3(0.92, 0.77, 0.50), vec3(1.0, 0.97, 0.90), heat);

        float alpha = tex.a * vOpacity * nearFade * bhMask;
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
  // Root container tilted diagonally (~22 deg) matching the Gargantua orientation
  const rootGroup = new THREE.Group();
  rootGroup.rotation.z = 0.39;

  // Inner streams track the dragged black hole core tightly; outer hero streams have elastic parallax lag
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
    borderGlow = 0.25,
    tint = new THREE.Color('#dfc088')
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
  // 1. TWO PRIMARY HERO INFALLING TIDAL STREAMS (bold wide sweeping ribbons sucked into the core!)
  //    One sweeps right across the bottom-right foreground in Edge View, then spirals straight INTO the black hole!
  // ============================================================================
  const heroStreams = [
    {
      startAngle: -1.15,
      turns: 1.24,
      rStart: 2.75,
      rEnd: 33.5,
      widthStart: 1.45,
      widthEnd: 7.8,
      yOuter: -0.6,
      yArcAmp: 0.55,
      bankAngle: 0.14,
      spiralPower: 1.05,
      tex: textures.heroRibbon,
      infallSpeed: 0.14,
      texScaleU: 0.42,
      opacity: 0.90,
      borderGlow: 0.48,
      tint: new THREE.Color('#f0d49c'),
      targetGroup: outerHeroGroup,
      rotSpeed: 0.016
    },
    {
      startAngle: -1.15 + Math.PI,
      turns: 1.26,
      rStart: 2.75,
      rEnd: 32.5,
      widthStart: 1.45,
      widthEnd: 7.5,
      yOuter: 0.55,
      yArcAmp: 0.50,
      bankAngle: -0.14,
      spiralPower: 1.06,
      tex: textures.heroRibbon,
      infallSpeed: 0.135,
      texScaleU: 0.42,
      opacity: 0.82,
      borderGlow: 0.40,
      tint: new THREE.Color('#e8c78a'),
      targetGroup: innerGroup,
      rotSpeed: 0.016
    }
  ];

  // ============================================================================
  // 2. FOUR LAYERED SPIRAL ACCRETION SHEETS (creating the dramatic swirling funnel seen in Top View!)
  //    Clean dark starry space remains visible between the sweeping spiral arms!
  // ============================================================================
  const spiralSheets = [
    {
      startAngle: -0.78,
      turns: 1.38,
      rStart: 2.85,
      rEnd: 30.5,
      widthStart: 1.5,
      widthEnd: 7.2,
      yOuter: 0.32,
      yArcAmp: 0.62,
      bankAngle: 0.10,
      spiralPower: 1.04,
      tex: textures.denseTapestry,
      infallSpeed: 0.16,
      texScaleU: 0.50,
      opacity: 0.62,
      borderGlow: 0.22,
      tint: new THREE.Color('#d9b474'),
      targetGroup: innerGroup,
      rotSpeed: 0.020
    },
    {
      startAngle: -0.78 + Math.PI,
      turns: 1.40,
      rStart: 2.85,
      rEnd: 29.8,
      widthStart: 1.5,
      widthEnd: 6.9,
      yOuter: -0.35,
      yArcAmp: 0.58,
      bankAngle: -0.10,
      spiralPower: 1.04,
      tex: textures.denseTapestry,
      infallSpeed: 0.155,
      texScaleU: 0.50,
      opacity: 0.58,
      borderGlow: 0.20,
      tint: new THREE.Color('#d2ab6a'),
      targetGroup: innerGroup,
      rotSpeed: 0.020
    },
    // Narrower fast-infall outer filament streams weaving in from far space
    {
      startAngle: 0.25,
      turns: 1.52,
      rStart: 2.65,
      rEnd: 36.0,
      widthStart: 0.85,
      widthEnd: 3.4,
      yOuter: -0.9,
      yArcAmp: 0.72,
      bankAngle: 0.18,
      spiralPower: 1.12,
      tex: textures.denseTapestry,
      infallSpeed: 0.21,
      texScaleU: 0.62,
      opacity: 0.48,
      borderGlow: 0.26,
      tint: new THREE.Color('#e2c086'),
      targetGroup: outerHeroGroup,
      rotSpeed: 0.024
    },
    {
      startAngle: 0.25 + Math.PI,
      turns: 1.50,
      rStart: 2.65,
      rEnd: 35.0,
      widthStart: 0.85,
      widthEnd: 3.2,
      yOuter: 0.85,
      yArcAmp: 0.68,
      bankAngle: -0.18,
      spiralPower: 1.12,
      tex: textures.denseTapestry,
      infallSpeed: 0.205,
      texScaleU: 0.62,
      opacity: 0.44,
      borderGlow: 0.24,
      tint: new THREE.Color('#cba160'),
      targetGroup: innerGroup,
      rotSpeed: 0.024
    }
  ];

  const animatedStreams = [];
  for (const cfg of [...heroStreams, ...spiralSheets]) {
    const geom = buildInfallingSpiralStreamGeometry(cfg);
    const mesh = new THREE.Mesh(geom, makeStreamMaterial(cfg.tex, cfg));
    mesh.renderOrder = cfg.targetGroup === outerHeroGroup ? 3 : 2;
    cfg.targetGroup.add(mesh);
    animatedStreams.push({ mesh, rotSpeed: cfg.rotSpeed });
  }

  // 3. Infalling 3D Floating Equation Sprites spiraling continuously into the black hole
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

      // Gentle slow precession of the tidal spiral arms while equations race inward along them
      for (const s of animatedStreams) {
        s.mesh.rotation.y += dt * speed * s.rotSpeed;
      }

      // Inner streams follow core tightly; outer sweeping streams lag elastically
      const invRootQuat = rootGroup.quaternion.clone().invert();
      const localBhOffset = bhPos.clone().applyQuaternion(invRootQuat);
      innerGroup.position.copy(localBhOffset);
      outerHeroGroup.position.copy(localBhOffset).multiplyScalar(0.28);
    }
  };
}
