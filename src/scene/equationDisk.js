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
  uniform float uWaveAmp;
  uniform float uWaveFreq;
  uniform float uWaveSpeed;
  uniform float uPhase;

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

    // Live organic silk-ribbon undulation & gravitational flutter traveling inward along each ribbon!
    float motionEnv = smoothstep(0.04, 0.35, aStreamT);
    float tWave = uTime * uSpeed * uWaveSpeed;
    float w1 = sin(aArcU * uWaveFreq + tWave + uPhase);
    float w2 = cos(aArcU * (uWaveFreq * 1.73) - tWave * 0.72 + uPhase * 1.9);
    float edgeFlutter = (uv.y - 0.5) * sin(aArcU * 2.1 + tWave * 1.35 + uPhase * 0.7);

    vec3 radialXZ = normalize(vec3(pos.x, 0.0, pos.z) + vec3(0.0001, 0.0, 0.0));
    pos.y += (w1 * 0.72 + w2 * 0.36) * uWaveAmp * motionEnv;
    pos += radialXZ * ((w2 * 0.48 + edgeFlutter * 0.65) * uWaveAmp * motionEnv);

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
  uniform float uPhase;
  uniform vec3 uTint;
  uniform vec3 uBhPos;
  uniform float uShadowRadius;

  ${SHARED_GLSL}

  void main() {
    // Keep pure obsidian black event horizon shadow clean from EVERY 3D direction
    // and smoothly balance convergence energy where 34 ribbons plunge into the core
    float distToBh = length(vWorldPos - uBhPos);
    float innerShadowGuard = smoothstep(uShadowRadius * 1.01, uShadowRadius * 1.52, distToBh);
    if (innerShadowGuard < 0.005) discard;

    // Continuous inward gravitational flow along each vertical spiral curtain
    float accelStretch = 1.0 + 0.44 * exp(-vStreamT * 4.8);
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

    // Sleek ribbon borders on top & bottom edges of the vertical curtain
    float edgeV = smoothstep(0.0, 0.03, vUv.y) * smoothstep(1.0, 0.97, vUv.y);
    float topHairline = uBorderGlow * exp(-abs(vUv.y - 0.985) * 85.0);
    float botHairline = (uBorderGlow * 0.55) * exp(-abs(vUv.y - 0.015) * 85.0);
    float hairline = (topHairline + botHairline) * shardMask;

    // Smooth entry from outer space & luminous compression into the golden photon funnel
    float outerFade = smoothstep(1.0, 0.80, vStreamT);
    float innerFade = smoothstep(0.0, 0.06, vStreamT);
    float endEnvelope = outerFade * innerFade * innerShadowGuard;

    // Thermal heating: antique bronze-gold in deep space -> glowing champagne-white near core
    float infallHeat = exp(-max(0.0, distToBh - uShadowRadius) * 0.22);
    vec3 colHot = vec3(1.0, 0.96, 0.87);
    vec3 col = mix(uTint, colHot, clamp(infallHeat * 0.74 + tex.a * 0.22, 0.0, 1.0));

    // Close camera soft clip
    float camDist = length(vWorldPos - cameraPosition);
    float nearFade = smoothstep(1.6, 4.8, camDist);

    // Event horizon shadow occlusion for ribbons passing behind the black hole
    float bhMask = computeBhOcclusion(vWorldPos, cameraPosition, uBhPos, uShadowRadius);

    // Alive traveling luminance shimmer racing inward along the ribbon
    float infallPulse = 0.86 + 0.14 * sin(vArcU * 1.7 + uTime * uSpeed * 2.6 + uPhase);

    float eqAlpha = tex.a * edgeV * uOpacity * shardMask;
    float alpha = (eqAlpha + hairline + crackGlow * edgeV * 0.50) * endEnvelope * nearFade * bhMask * infallPulse;
    if (alpha < 0.003) discard;

    float funnelBoost = 0.88 + 0.52 * infallHeat;
    vec3 eqRgb = col * tex.rgb * eqAlpha * funnelBoost;
    vec3 borderRgb = vec3(1.0, 0.90, 0.70) * hairline * (0.65 + 0.58 * infallHeat);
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
 * Builds an organic STANDING VERTICAL 3D SPIRAL CURTAIN RIBBON with configurable chirality
 * (clockwise or counter-clockwise swirl), organic 3D spine waves, and vertical-to-funnel twist.
 */
function buildVerticalSpiralRibbonGeometry({
  rStart = 3.2,
  rEnd = 40.0,
  turns = 1.05,
  chirality = 1, // +1 or -1 for organic counter-swirling chaos
  startAngle = 0,
  heightStart = 1.0,
  heightEnd = 6.5,
  outerTiltDeg = 84,
  innerTiltDeg = 18,
  segments = 160,
  heightSegs = 6,
  yOuter = 0.0,
  yMidLift = 0.0,
  yWaveAmp = 0.45,
  yWaveFreq = 1.6,
  yWavePhase = 0.0,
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
    const t = i / segments;
    const angle = startAngle + chirality * t * turns * Math.PI * 2;
    const r = rStart * Math.pow(rEnd / rStart, Math.pow(t, spiralPower));

    const funnelFlat = smoothstepJS(0.0, 0.28, t);
    const organicWave = yWaveAmp * Math.sin(t * Math.PI * 2.0 * yWaveFreq + yWavePhase) * t;
    const y = (yOuter * Math.pow(t, 1.25) + yMidLift * Math.sin(t * Math.PI) + organicWave) * funnelFlat;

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

    tangent.subVectors(pNext, pPrev).normalize();

    radialPerp.crossVectors(worldUp, tangent);
    if (radialPerp.lengthSq() < 1e-6) {
      radialPerp.set(1, 0, 0);
    } else {
      radialPerp.normalize();
    }

    const radialXZ = new THREE.Vector3(p.pos.x, 0, p.pos.z);
    if (radialXZ.lengthSq() > 1e-6 && radialPerp.dot(radialXZ) < 0) {
      radialPerp.negate();
    }

    vertPerp.crossVectors(tangent, radialPerp).normalize();
    if (vertPerp.y < 0) {
      vertPerp.negate();
    }

    const tilt = THREE.MathUtils.lerp(innerTilt, outerTilt, smoothstepJS(0.0, 0.36, p.t));
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);

    extrudeDir
      .set(0, 0, 0)
      .addScaledVector(radialPerp, -cosT)
      .addScaledVector(vertPerp, sinT)
      .normalize();

    for (let j = 0; j <= heightSegs; j++) {
      const v = j / heightSegs;
      const offset = (v - 0.5) * 2.0 * p.halfH;

      const vx = p.pos.x + extrudeDir.x * offset;
      const vy = p.pos.y + extrudeDir.y * offset;
      const vz = p.pos.z + extrudeDir.z * offset;

      positions.push(vx, vy, vz);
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
 * 380 Multi-directional 3D Floating Equation Sprites swirling & plunging from every 3D direction!
 */
function buildInfallingEquationSprites(spriteAtlas, sharedUniforms) {
  const rng = createRng(9933);
  const count = 380;
  const baseQuad = new THREE.PlaneGeometry(1, 0.42);
  const geom = new THREE.InstancedBufferGeometry();
  geom.index = baseQuad.index;
  geom.attributes.position = baseQuad.attributes.position;
  geom.attributes.uv = baseQuad.attributes.uv;

  const streamData = new Float32Array(count * 4);
  const spriteMeta = new Float32Array(count * 4);
  const planeAngles = new Float32Array(count * 4); // rx, ry, rz, chirality

  for (let i = 0; i < count; i++) {
    const phase = rng();
    const baseAngle = rng() * Math.PI * 2;
    const infallRate = 0.028 + rng() * 0.036;
    const ySpread = (rng() - 0.5) * 3.8;

    streamData[i * 4] = phase;
    streamData[i * 4 + 1] = baseAngle;
    streamData[i * 4 + 2] = infallRate;
    streamData[i * 4 + 3] = ySpread;

    // 30% near primary equatorial belt, 70% organically scattered across ALL 3D spherical planes!
    if (rng() < 0.30) {
      planeAngles[i * 4] = (rng() - 0.5) * 0.35;
      planeAngles[i * 4 + 1] = (rng() - 0.5) * 0.45;
      planeAngles[i * 4 + 2] = (rng() - 0.5) * 0.35;
    } else {
      planeAngles[i * 4] = (rng() - 0.5) * Math.PI * 1.6;
      planeAngles[i * 4 + 1] = (rng() - 0.5) * Math.PI * 2.0;
      planeAngles[i * 4 + 2] = (rng() - 0.5) * Math.PI * 1.4;
    }
    planeAngles[i * 4 + 3] = rng() < 0.5 ? 1.0 : -1.0;

    const tileIdx = Math.floor(rng() * (spriteAtlas.cols * spriteAtlas.rows));
    const col = tileIdx % spriteAtlas.cols;
    const row = Math.floor(tileIdx / spriteAtlas.cols);

    const scale = 0.50 + rng() * 1.15;
    const opacity = 0.30 + rng() * 0.58;

    spriteMeta[i * 4] = col;
    spriteMeta[i * 4 + 1] = row;
    spriteMeta[i * 4 + 2] = scale;
    spriteMeta[i * 4 + 3] = opacity;
  }

  geom.setAttribute('aStream', new THREE.InstancedBufferAttribute(streamData, 4));
  geom.setAttribute('aMeta', new THREE.InstancedBufferAttribute(spriteMeta, 4));
  geom.setAttribute('aPlaneRot', new THREE.InstancedBufferAttribute(planeAngles, 4));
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
      attribute vec4 aPlaneRot;

      uniform float uTime;
      uniform float uSpeed;
      uniform vec2 uGrid;
      uniform float uProximity;
      uniform float uShatter;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vOpacity;
      varying float vLife;

      vec3 rotateEulerXYZ(vec3 p, vec3 e) {
        float cx = cos(e.x), sx = sin(e.x);
        float cy = cos(e.y), sy = sin(e.y);
        float cz = cos(e.z), sz = sin(e.z);

        p = vec3(p.x, p.y * cx - p.z * sx, p.y * sx + p.z * cx);
        p = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
        p = vec3(p.x * cz - p.y * sz, p.x * sz + p.y * cz, p.z);
        return p;
      }

      void main() {
        float life = 1.0 - fract(aStream.x + uTime * uSpeed * aStream.z);
        vLife = life;

        float r = 3.6 * pow(36.0 / 3.6, pow(max(1e-4, life), 1.12));
        float spiralAngle = aStream.y + aPlaneRot.w * (life * 6.2 - uTime * uSpeed * 0.14);

        float y = aStream.w * smoothstep(0.0, 0.42, life) + sin(uTime * 1.1 + aStream.y * 3.0) * 0.18 * life;
        vec3 planePos = vec3(r * sin(spiralAngle), y, r * cos(spiralAngle));

        // Gentle live 3D precession of sprite orbital plane
        vec3 liveEuler = aPlaneRot.xyz + vec3(
          sin(uTime * uSpeed * 0.18 + aStream.y) * 0.12,
          uTime * uSpeed * 0.04 * aPlaneRot.w,
          cos(uTime * uSpeed * 0.15 + aStream.x * 6.0) * 0.12
        );
        vec3 localCenter = rotateEulerXYZ(planePos, liveEuler);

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
        float innerGuard = smoothstep(uShadowRadius * 1.06, uShadowRadius * 1.40, distToBh);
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
        float nearFade = smoothstep(1.8, 4.8, camDist);
        float bhMask = computeBhOcclusion(vWorldPos, cameraPosition, uBhPos, uShadowRadius);

        float heat = exp(-vLife * 3.8);
        vec3 col = mix(vec3(0.92, 0.78, 0.52), vec3(1.0, 0.97, 0.90), heat);

        float alpha = tex.a * vOpacity * nearFade * bhMask * innerGuard;
        if (alpha < 0.004) discard;

        gl_FragColor = vec4(col * tex.rgb * alpha * (1.08 + 0.38 * heat), alpha);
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
    waveAmp = 0.42,
    waveFreq = 1.6,
    waveSpeed = 1.1,
    phase = 0.0,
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
        uWaveAmp: { value: waveAmp },
        uWaveFreq: { value: waveFreq },
        uWaveSpeed: { value: waveSpeed },
        uPhase: { value: phase },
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
  // 34 ORGANIC, NON-SYMMETRIC, DYNAMICALLY PRECESSING & ROTATING 3D VERTICAL RIBBONS!
  // - 6 Curated Hero Anchor Ribbons (foreground sweeping readable marquee + key vertical curtains)
  // - 28 Procedurally Varied Multi-Directional 3D Ribbons (irregular inclinations, mixed clockwise &
  //   counter-clockwise swirl, live gyroscopic plane precession, nutation & silk-wave flutter!)
  // ============================================================================
  const ribbonConfigs = [
    // 1. FOREGROUND HERO VERTICAL CURTAIN (sweeps bold across bottom-right foreground)
    {
      planeEuler: [0.02, 0.0, -0.04],
      startAngle: -1.78,
      turns: 0.96,
      chirality: 1,
      rStart: 3.22,
      rEnd: 36.0,
      heightStart: 1.1,
      heightEnd: 6.2,
      outerTiltDeg: 88,
      innerTiltDeg: 18,
      yOuter: -2.3,
      yMidLift: -0.8,
      yWaveAmp: 0.35,
      yWaveFreq: 1.4,
      yWavePhase: 0.5,
      spiralPower: 1.10,
      arcUnitScale: 19.0,
      tex: textures.heroRibbon,
      infallSpeed: 0.14,
      texScaleU: 0.56,
      opacity: 0.84,
      borderGlow: 0.24,
      waveAmp: 0.32,
      waveFreq: 1.4,
      waveSpeed: 0.95,
      phase: 0.2,
      tint: new THREE.Color('#f4dca8'),
      targetGroup: outerHeroGroup,
      spinSpeed: 0.045,
      precessRate: [0.014, 0.018, 0.012],
      nutateAmp: [0.06, 0.05, 0.06],
      nutateFreq: [0.22, 0.19, 0.17]
    },
    // 2. PRIMARY EQUATORIAL VERTICAL WALL A
    {
      planeEuler: [-0.08, 0.15, 0.06],
      startAngle: -0.52,
      turns: 1.08,
      chirality: 1,
      rStart: 3.18,
      rEnd: 42.0,
      heightStart: 1.4,
      heightEnd: 8.6,
      outerTiltDeg: 84,
      innerTiltDeg: 15,
      yOuter: -0.6,
      yMidLift: 0.5,
      yWaveAmp: 0.55,
      yWaveFreq: 1.8,
      yWavePhase: 1.1,
      spiralPower: 1.14,
      arcUnitScale: 21.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.17,
      texScaleU: 0.72,
      opacity: 0.66,
      borderGlow: 0.14,
      waveAmp: 0.45,
      waveFreq: 1.7,
      waveSpeed: 1.15,
      phase: 1.4,
      tint: new THREE.Color('#e0be82'),
      targetGroup: innerGroup,
      spinSpeed: 0.068,
      precessRate: [0.022, -0.026, 0.018],
      nutateAmp: [0.09, 0.08, 0.09],
      nutateFreq: [0.28, 0.23, 0.25]
    },
    // 3. UPPER-LEFT CROSS-OBLIQUE HERO CURTAIN
    {
      planeEuler: [0.62, 0.28, -0.84],
      startAngle: -0.70,
      turns: 1.02,
      chirality: -1,
      rStart: 3.22,
      rEnd: 40.0,
      heightStart: 1.15,
      heightEnd: 7.0,
      outerTiltDeg: 84,
      innerTiltDeg: 18,
      yOuter: 0.7,
      yMidLift: 0.6,
      yWaveAmp: 0.65,
      yWaveFreq: 1.6,
      yWavePhase: 2.3,
      spiralPower: 1.13,
      arcUnitScale: 20.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.185,
      texScaleU: 0.72,
      opacity: 0.62,
      borderGlow: 0.16,
      waveAmp: 0.52,
      waveFreq: 1.8,
      waveSpeed: 1.25,
      phase: 2.7,
      tint: new THREE.Color('#e5c489'),
      targetGroup: innerGroup,
      spinSpeed: -0.085,
      precessRate: [-0.032, 0.028, 0.024],
      nutateAmp: [0.12, 0.10, 0.11],
      nutateFreq: [0.31, 0.26, 0.21]
    },
    // 4. POLAR ZENITH WATERFALL CURTAIN
    {
      planeEuler: [1.18, 0.44, 0.36],
      startAngle: -0.15,
      turns: 0.96,
      chirality: 1,
      rStart: 3.24,
      rEnd: 39.0,
      heightStart: 1.1,
      heightEnd: 6.4,
      outerTiltDeg: 82,
      innerTiltDeg: 18,
      yOuter: 0.9,
      yMidLift: 0.55,
      yWaveAmp: 0.60,
      yWaveFreq: 1.9,
      yWavePhase: 3.5,
      spiralPower: 1.15,
      arcUnitScale: 20.0,
      tex: textures.denseTapestry,
      infallSpeed: 0.195,
      texScaleU: 0.74,
      opacity: 0.58,
      borderGlow: 0.15,
      waveAmp: 0.48,
      waveFreq: 1.6,
      waveSpeed: 1.3,
      phase: 4.1,
      tint: new THREE.Color('#dfb97a'),
      targetGroup: innerGroup,
      spinSpeed: 0.095,
      precessRate: [0.028, 0.036, -0.026],
      nutateAmp: [0.13, 0.11, 0.12],
      nutateFreq: [0.27, 0.33, 0.24]
    },
    // 5. COUNTER-OBLIQUE UPPER-RIGHT HERO MARQUEE
    {
      planeEuler: [-0.58, 0.42, 0.68],
      startAngle: 1.15,
      turns: 0.94,
      chirality: -1,
      rStart: 3.28,
      rEnd: 37.0,
      heightStart: 0.95,
      heightEnd: 4.9,
      outerTiltDeg: 87,
      innerTiltDeg: 20,
      yOuter: 1.2,
      yMidLift: -0.6,
      yWaveAmp: 0.50,
      yWaveFreq: 1.5,
      yWavePhase: 4.8,
      spiralPower: 1.11,
      arcUnitScale: 19.0,
      tex: textures.heroRibbon,
      infallSpeed: 0.175,
      texScaleU: 0.56,
      opacity: 0.62,
      borderGlow: 0.20,
      waveAmp: 0.44,
      waveFreq: 1.5,
      waveSpeed: 1.1,
      phase: 5.3,
      tint: new THREE.Color('#f0d49f'),
      targetGroup: outerHeroGroup,
      spinSpeed: -0.075,
      precessRate: [0.026, -0.030, -0.022],
      nutateAmp: [0.10, 0.09, 0.10],
      nutateFreq: [0.29, 0.22, 0.26]
    },
    // 6. SECONDARY MARQUEE RIBBON (MID-LEFT SWEEP)
    {
      planeEuler: [0.38, -0.56, -0.52],
      startAngle: 2.35,
      turns: 1.04,
      chirality: 1,
      rStart: 3.26,
      rEnd: 35.0,
      heightStart: 0.85,
      heightEnd: 4.5,
      outerTiltDeg: 88,
      innerTiltDeg: 20,
      yOuter: -1.4,
      yMidLift: 0.7,
      yWaveAmp: 0.48,
      yWaveFreq: 1.7,
      yWavePhase: 0.9,
      spiralPower: 1.09,
      arcUnitScale: 18.5,
      tex: textures.heroRibbon,
      infallSpeed: 0.165,
      texScaleU: 0.58,
      opacity: 0.58,
      borderGlow: 0.18,
      waveAmp: 0.40,
      waveFreq: 1.6,
      waveSpeed: 1.2,
      phase: 0.9,
      tint: new THREE.Color('#ebd09b'),
      targetGroup: outerHeroGroup,
      spinSpeed: 0.082,
      precessRate: [-0.024, 0.032, 0.020],
      nutateAmp: [0.11, 0.10, 0.09],
      nutateFreq: [0.25, 0.30, 0.22]
    }
  ];

  // Procedurally generate 28 organic, asymmetric, richly varied 3D ribbons filling the entire cosmic sphere!
  const rng = createRng(20261205);
  const tintPalette = [
    new THREE.Color('#f2d7a2'),
    new THREE.Color('#e6c489'),
    new THREE.Color('#d9b272'),
    new THREE.Color('#cca160'),
    new THREE.Color('#f6e2ba'),
    new THREE.Color('#c29452')
  ];

  const EXTRA_RIBBON_COUNT = 28;
  for (let i = 0; i < EXTRA_RIBBON_COUNT; i++) {
    // Organic Fibonacci-jittered 3D plane normals covering every direction without artificial grid patterns
    const u = (i + 0.35 + (rng() - 0.5) * 0.5) / EXTRA_RIBBON_COUNT;
    const rx = (u - 0.5) * Math.PI * 1.45 + (rng() - 0.5) * 0.45;
    const ry = i * 2.399963 + (rng() - 0.5) * 0.65; // golden-angle azimuth distribution!
    const rz = (rng() - 0.5) * Math.PI * 1.35;

    const chirality = rng() < 0.5 ? 1 : -1;
    const isHeroTex = i % 5 === 0;
    const isSlender = rng() < 0.42;
    const isWideVeil = !isSlender && rng() < 0.30;

    const heightStart = isSlender ? (0.45 + rng() * 0.35) : (isWideVeil ? (1.2 + rng() * 0.65) : (0.75 + rng() * 0.5));
    const heightEnd = isSlender ? (1.8 + rng() * 1.8) : (isWideVeil ? (6.4 + rng() * 4.2) : (3.4 + rng() * 3.0));

    const opacity = isWideVeil
      ? (0.28 + rng() * 0.16)
      : (isSlender ? (0.38 + rng() * 0.22) : (0.34 + rng() * 0.22));

    const rStart = 3.14 + rng() * 0.65;
    const rEnd = 28.0 + rng() * 22.0;
    const turns = 0.78 + rng() * 0.70;
    const spinMag = 0.055 + rng() * 0.115;

    ribbonConfigs.push({
      planeEuler: [rx, ry, rz],
      startAngle: rng() * Math.PI * 2,
      turns,
      chirality,
      rStart,
      rEnd,
      heightStart,
      heightEnd,
      outerTiltDeg: 62 + rng() * 30, // organic mix of tall upright & steeply canted walls!
      innerTiltDeg: 10 + rng() * 22,
      yOuter: (rng() - 0.5) * 5.2,
      yMidLift: (rng() - 0.5) * 2.8,
      yWaveAmp: 0.35 + rng() * 1.15,
      yWaveFreq: 1.1 + rng() * 1.7,
      yWavePhase: rng() * Math.PI * 2,
      spiralPower: 0.98 + rng() * 0.26,
      arcUnitScale: isHeroTex ? (17.0 + rng() * 5.0) : (16.0 + rng() * 8.0),
      tex: isHeroTex ? textures.heroRibbon : textures.denseTapestry,
      infallSpeed: 0.13 + rng() * 0.21,
      texScaleU: isHeroTex ? (0.48 + rng() * 0.18) : (0.64 + rng() * 0.26),
      opacity,
      borderGlow: isSlender ? (0.14 + rng() * 0.12) : (0.08 + rng() * 0.10),
      waveAmp: 0.32 + rng() * 0.62,
      waveFreq: 1.1 + rng() * 1.4,
      waveSpeed: 0.8 + rng() * 1.1,
      phase: rng() * Math.PI * 2,
      tint: tintPalette[Math.floor(rng() * tintPalette.length)],
      targetGroup: rng() < 0.22 ? outerHeroGroup : innerGroup,
      spinSpeed: chirality * spinMag,
      precessRate: [
        (rng() - 0.5) * 0.095,
        (rng() - 0.5) * 0.095,
        (rng() - 0.5) * 0.095
      ],
      nutateAmp: [
        0.06 + rng() * 0.16,
        0.06 + rng() * 0.16,
        0.06 + rng() * 0.16
      ],
      nutateFreq: [
        0.16 + rng() * 0.32,
        0.16 + rng() * 0.32,
        0.16 + rng() * 0.32
      ]
    });
  }

  const animatedStreams = [];

  for (const cfg of ribbonConfigs) {
    const geom = buildVerticalSpiralRibbonGeometry(cfg);
    const mesh = new THREE.Mesh(geom, makeStreamMaterial(cfg.tex, cfg));
    mesh.renderOrder = cfg.targetGroup === outerHeroGroup ? 3 : 2;

    const pivot = new THREE.Group();
    pivot.rotation.set(cfg.planeEuler[0], cfg.planeEuler[1], cfg.planeEuler[2], 'XYZ');
    pivot.add(mesh);
    cfg.targetGroup.add(pivot);

    animatedStreams.push({
      mesh,
      pivot,
      baseEuler: cfg.planeEuler,
      spinSpeed: cfg.spinSpeed,
      precessRate: cfg.precessRate,
      nutateAmp: cfg.nutateAmp,
      nutateFreq: cfg.nutateFreq,
      phase: cfg.phase
    });
  }

  // 380 Multi-directional 3D Floating Equation Sprites swirling & plunging in all directions!
  const sprites = buildInfallingEquationSprites(textures.spriteAtlas, sharedUniforms);
  innerGroup.add(sprites);

  let motionTime = 0;

  return {
    rootGroup,
    innerGroup,
    outerHeroGroup,
    sharedUniforms,
    update(dt, elapsed, speed, bhPos, proximity, shatterIntensity) {
      motionTime += dt * speed;
      sharedUniforms.uTime.value = motionTime;
      sharedUniforms.uSpeed.value = 1.0;
      sharedUniforms.uBhPos.value.copy(bhPos);
      sharedUniforms.uProximity.value = proximity;
      sharedUniforms.uShatter.value = shatterIntensity;

      const t = motionTime;
      for (const s of animatedStreams) {
        // 1. Active orbital swirl around each ribbon's own spiral axis (mixed CW & CCW!)
        s.mesh.rotation.y += dt * speed * s.spinSpeed;

        // 2. Live 3D gyroscopic plane precession + organic nutation wobble!
        s.pivot.rotation.x =
          s.baseEuler[0] +
          t * s.precessRate[0] +
          Math.sin(t * s.nutateFreq[0] + s.phase) * s.nutateAmp[0];
        s.pivot.rotation.y =
          s.baseEuler[1] +
          t * s.precessRate[1] +
          Math.cos(t * s.nutateFreq[1] + s.phase * 1.3) * s.nutateAmp[1];
        s.pivot.rotation.z =
          s.baseEuler[2] +
          t * s.precessRate[2] +
          Math.sin(t * s.nutateFreq[2] + s.phase * 0.7) * s.nutateAmp[2];
      }

      const invRootQuat = rootGroup.quaternion.clone().invert();
      const localBhOffset = bhPos.clone().applyQuaternion(invRootQuat);
      innerGroup.position.copy(localBhOffset);
      outerHeroGroup.position.copy(localBhOffset).multiplyScalar(0.28);
    }
  };
}
