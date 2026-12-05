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

  // Interactive touch / swipe / click shockwave uniforms
  uniform vec3 uRayOrigin;
  uniform vec3 uRayDir;
  uniform vec3 uPointerVel;
  uniform float uHoverStrength;
  uniform float uRibbonFocus;
  uniform vec3 uClickPos;
  uniform float uClickAge;

  varying vec2 vUv;
  varying float vStreamT;
  varying float vArcU;
  varying vec3 vWorldPos;
  varying float vTouchField;
  varying float vShockWave;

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

    // Live organic silk-ribbon undulation & gravitational flutter traveling inward along each ribbon
    float motionEnv = smoothstep(0.04, 0.35, aStreamT);
    float tWave = uTime * uSpeed * uWaveSpeed;
    float w1 = sin(aArcU * uWaveFreq + tWave + uPhase);
    float w2 = cos(aArcU * (uWaveFreq * 1.73) - tWave * 0.72 + uPhase * 1.9);
    float edgeFlutter = (uv.y - 0.5) * sin(aArcU * 2.1 + tWave * 1.35 + uPhase * 0.7);

    // Extra harmonic silk vibration when this specific ribbon is touched/focused!
    float focusAmp = 1.0 + uRibbonFocus * 0.55;
    vec3 radialXZ = normalize(vec3(pos.x, 0.0, pos.z) + vec3(0.0001, 0.0, 0.0));
    pos.y += (w1 * 0.72 + w2 * 0.36) * uWaveAmp * focusAmp * motionEnv;
    pos += radialXZ * ((w2 * 0.48 + edgeFlutter * 0.65) * uWaveAmp * focusAmp * motionEnv);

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

    // =========================================================================
    // INTERACTIVE TOUCH REACTION: 3D Pointer Ray Repulsion, Swipe & Ripple!
    // =========================================================================
    float touchField = 0.0;
    if (uHoverStrength > 0.002) {
      vec3 toPt = worldPos.xyz - uRayOrigin;
      float proj = dot(toPt, uRayDir);
      if (proj > 0.5) {
        vec3 closestOnRay = uRayOrigin + uRayDir * proj;
        vec3 awayVec = worldPos.xyz - closestOnRay;
        float rayDist = length(awayVec);
        vec3 awayDir = awayVec / max(rayDist, 0.001);

        // Depth-scaled tactile radius so touching near OR distant ribbons feels responsive
        float touchRadius = 1.65 + proj * 0.085;
        touchField = exp(-(rayDist * rayDist) / (touchRadius * touchRadius)) * uHoverStrength;

        // Focused ribbon reacts extra vividly; neighboring ribbons react subtly
        float reactGain = (0.42 + 0.88 * uRibbonFocus) * motionEnv;

        // Physical silk parting + dynamic cursor swipe wake + high-frequency touch ripple!
        float touchRipple = sin(rayDist * 2.8 - uTime * 13.0) * 0.42;
        vec3 deflect = awayDir * (touchField * (1.25 + touchRipple) * reactGain);
        deflect += uPointerVel * (touchField * 1.15 * reactGain);
        worldPos.xyz += deflect;
      }
    }

    // =========================================================================
    // CLICK / TAP 3D SHOCKWAVE RIPPLE expanding outward from exact click point!
    // =========================================================================
    float shockWave = 0.0;
    if (uClickAge > 0.0 && uClickAge < 2.2) {
      vec3 fromClick = worldPos.xyz - uClickPos;
      float clickDist = length(fromClick);
      float waveRadius = uClickAge * 24.0;
      float ringDelta = clickDist - waveRadius;
      float ringEnv = exp(-(ringDelta * ringDelta) * 0.12) * exp(-uClickAge * 1.45);
      float osc = sin(ringDelta * 1.8);
      shockWave = ringEnv * (0.65 + 0.35 * abs(osc));

      vec3 pushDir = fromClick / max(clickDist, 0.001);
      worldPos.xyz += pushDir * (ringEnv * osc * 1.45 * motionEnv);
      worldPos.y += ringEnv * 0.85 * motionEnv;
    }

    vTouchField = touchField;
    vShockWave = shockWave;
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
  varying float vTouchField;
  varying float vShockWave;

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
  uniform float uRibbonFocus;
  uniform vec3 uRayOrigin;
  uniform vec3 uRayDir;
  uniform float uHoverStrength;
  uniform vec3 uTint;
  uniform vec3 uBhPos;
  uniform float uShadowRadius;

  ${SHARED_GLSL}

  void main() {
    // Keep pure obsidian black event horizon shadow clean from EVERY 3D direction
    float distToBh = length(vWorldPos - uBhPos);
    float innerShadowGuard = smoothstep(uShadowRadius * 1.01, uShadowRadius * 1.52, distToBh);
    if (innerShadowGuard < 0.005) discard;

    // Exact per-pixel touch proximity for razor-sharp localized glow right under the cursor!
    float pixelTouch = vTouchField;
    if (uHoverStrength > 0.002) {
      vec3 toFrag = vWorldPos - uRayOrigin;
      float proj = dot(toFrag, uRayDir);
      if (proj > 0.5) {
        vec3 closestOnRay = uRayOrigin + uRayDir * proj;
        float rDist = length(vWorldPos - closestOnRay);
        float tightR = 1.15 + proj * 0.068;
        pixelTouch = max(pixelTouch, exp(-(rDist * rDist) / (tightR * tightR)) * uHoverStrength);
      }
    }

    // Continuous inward gravitational flow (surges softly when touched!)
    float accelStretch = 1.0 + 0.44 * exp(-vStreamT * 4.8);
    float touchFlowOffset = pixelTouch * 0.045 * (0.4 + 0.6 * uRibbonFocus);
    float flowU = vArcU * uTexScaleU * accelStretch + uTime * uSpeed * uInfallSpeed + touchFlowOffset;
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

    // Sleek ribbon borders (ignite brightly along touched/focused ribbon edges!)
    float edgeV = smoothstep(0.0, 0.03, vUv.y) * smoothstep(1.0, 0.97, vUv.y);
    float borderBoost = 1.0 + uRibbonFocus * 1.15 + pixelTouch * 1.65 + vShockWave * 1.8;
    float topHairline = uBorderGlow * borderBoost * exp(-abs(vUv.y - 0.985) * 85.0);
    float botHairline = (uBorderGlow * 0.55) * borderBoost * exp(-abs(vUv.y - 0.015) * 85.0);
    float hairline = (topHairline + botHairline) * shardMask;

    // Smooth entry from outer space (kept visible far out along long hero trajectories!)
    float outerFade = smoothstep(1.0, 0.90, vStreamT);
    float innerFade = smoothstep(0.0, 0.055, vStreamT);
    float endEnvelope = outerFade * innerFade * innerShadowGuard;

    // Thermal heating + interactive touch energy ignition!
    float infallHeat = exp(-max(0.0, distToBh - uShadowRadius) * 0.22);
    vec3 colHot = vec3(1.0, 0.97, 0.89);
    vec3 colTouchAura = vec3(1.0, 0.94, 0.78);
    vec3 col = mix(uTint, colHot, clamp(infallHeat * 0.74 + tex.a * 0.22, 0.0, 1.0));

    // Touched area & resonant ribbon glow shift toward blazing ivory-champagne with subtle gold shimmer
    float energyExcite = clamp(pixelTouch * (0.55 + 0.75 * uRibbonFocus) + vShockWave * 1.15, 0.0, 1.5);
    col = mix(col, vec3(1.0, 0.98, 0.92), clamp(energyExcite * 0.65 + uRibbonFocus * 0.22, 0.0, 0.9));

    // Close camera soft clip
    float camDist = length(vWorldPos - cameraPosition);
    float nearFade = smoothstep(1.6, 4.8, camDist);

    // Event horizon shadow occlusion for ribbons passing behind the black hole
    float bhMask = computeBhOcclusion(vWorldPos, cameraPosition, uBhPos, uShadowRadius);

    // Alive traveling luminance shimmer (accelerates along resonant ribbon when touched!)
    float resonanceWave = 1.0 + uRibbonFocus * (0.34 + 0.16 * sin(vArcU * 2.8 + uTime * 7.5));
    float infallPulse = (0.86 + 0.14 * sin(vArcU * 1.7 + uTime * uSpeed * 2.6 + uPhase)) * resonanceWave;

    // Soft translucent silk glow halo directly beneath cursor touch point & shockwave ring
    float touchSheen = (pixelTouch * (0.14 + 0.22 * uRibbonFocus) + vShockWave * 0.36) * edgeV * shardMask;

    float eqAlpha = tex.a * edgeV * uOpacity * shardMask;
    float alpha = (eqAlpha * (1.0 + energyExcite * 0.55) + hairline + touchSheen + crackGlow * edgeV * 0.50) * endEnvelope * nearFade * bhMask * infallPulse;
    if (alpha < 0.003) discard;

    float funnelBoost = (0.88 + 0.52 * infallHeat) * (1.0 + energyExcite * 0.95 + uRibbonFocus * 0.28);
    vec3 eqRgb = col * tex.rgb * eqAlpha * funnelBoost;
    vec3 borderRgb = vec3(1.0, 0.93, 0.78) * hairline * (0.65 + 0.58 * infallHeat + energyExcite * 0.6);
    vec3 sheenRgb = colTouchAura * touchSheen * (0.75 + 0.85 * tex.a);
    vec3 crackRgb = vec3(1.0, 0.86, 0.60) * crackGlow * edgeV * (0.35 + tex.a);

    vec3 outRgb = (eqRgb + borderRgb + sheenRgb + crackRgb) * endEnvelope * nearFade * bhMask * infallPulse;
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
      uShatter: sharedUniforms.uShatter,
      uRayOrigin: sharedUniforms.uRayOrigin,
      uRayDir: sharedUniforms.uRayDir,
      uHoverStrength: sharedUniforms.uHoverStrength,
      uClickPos: sharedUniforms.uClickPos,
      uClickAge: sharedUniforms.uClickAge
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
      uniform vec3 uRayOrigin;
      uniform vec3 uRayDir;
      uniform float uHoverStrength;
      uniform vec3 uClickPos;
      uniform float uClickAge;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vOpacity;
      varying float vLife;
      varying float vTouchExcite;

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

        // Scatter & flare floating equations under pointer ray & click shockwave!
        float touchExcite = 0.0;
        if (uHoverStrength > 0.002) {
          vec3 toPt = worldCenter.xyz - uRayOrigin;
          float proj = dot(toPt, uRayDir);
          if (proj > 0.5) {
            vec3 closest = uRayOrigin + uRayDir * proj;
            vec3 away = worldCenter.xyz - closest;
            float d = length(away);
            float rad = 1.8 + proj * 0.09;
            float f = exp(-(d * d) / (rad * rad)) * uHoverStrength;
            touchExcite = f;
            worldCenter.xyz += (away / max(d, 0.001)) * (f * 1.6);
          }
        }
        if (uClickAge > 0.0 && uClickAge < 2.2) {
          vec3 fromClick = worldCenter.xyz - uClickPos;
          float cd = length(fromClick);
          float rd = cd - uClickAge * 24.0;
          float env = exp(-(rd * rd) * 0.10) * exp(-uClickAge * 1.45);
          touchExcite = max(touchExcite, env * 1.3);
          worldCenter.xyz += (fromClick / max(cd, 0.001)) * (env * 2.2);
        }
        vTouchExcite = touchExcite;

        vec4 viewCenter = viewMatrix * worldCenter;

        float sizeScale = aMeta.z * (0.42 + 0.68 * life) * (1.0 + touchExcite * 0.34);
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
      varying float vTouchExcite;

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
        vec3 col = mix(vec3(0.92, 0.78, 0.52), vec3(1.0, 0.98, 0.92), clamp(heat + vTouchExcite * 0.85, 0.0, 1.0));

        float alpha = tex.a * vOpacity * (1.0 + vTouchExcite * 0.5) * nearFade * bhMask * innerGuard;
        if (alpha < 0.004) discard;

        gl_FragColor = vec4(col * tex.rgb * alpha * (1.08 + 0.38 * heat + vTouchExcite * 1.05), alpha);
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
    uShatter: { value: 1.0 },
    // Interactive ribbon touch & click shockwave uniforms
    uRayOrigin: { value: new THREE.Vector3() },
    uRayDir: { value: new THREE.Vector3(0, 0, -1) },
    uPointerVel: { value: new THREE.Vector3() },
    uHoverStrength: { value: 0.0 },
    uClickPos: { value: new THREE.Vector3() },
    uClickAge: { value: 99.0 }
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
        uRibbonFocus: { value: 0.0 },
        uRayOrigin: sharedUniforms.uRayOrigin,
        uRayDir: sharedUniforms.uRayDir,
        uPointerVel: sharedUniforms.uPointerVel,
        uHoverStrength: sharedUniforms.uHoverStrength,
        uClickPos: sharedUniforms.uClickPos,
        uClickAge: sharedUniforms.uClickAge,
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
  // CALIBRATED 3-TIER CINEMATIC HIERARCHY (50 DYNAMIC 3D VERTICAL RIBBONS):
  // - TIER 1 (2 LONG SWEEPING MASTER HERO RIBBONS): sleek majestic scale (height 6.8–7.6),
  //   long 1.6-turn trajectories sweeping far across the entire viewport with 4K ultra-rich detail!
  // - TIER 2 (16 CLEAR MEDIUM SUPPORTING RIBBONS): vivid, legible multi-directional 3D ribbons.
  // - TIER 3 (32 BRIGHT SLENDER FAST RIBBONS): rich, lively, crisp multi-directional streams
  //   filling every quadrant of deep 3D space!
  // ============================================================================
  const ribbonConfigs = [
    // =========================================================================
    // TIER 1 — MASTER HERO RIBBON #1: LONG FOREGROUND SOVEREIGN CURTAIN
    // Sleek majestic height (7.6), LONG 1.62-turn trajectory sweeping far across the screen!
    // =========================================================================
    {
      planeEuler: [0.02, 0.0, -0.04],
      startAngle: -1.78,
      turns: 1.62,
      chirality: 1,
      rStart: 3.16,
      rEnd: 56.0,
      heightStart: 1.45,
      heightEnd: 7.6,
      outerTiltDeg: 87,
      innerTiltDeg: 18,
      segments: 260,
      heightSegs: 8,
      yOuter: -2.4,
      yMidLift: -0.7,
      yWaveAmp: 0.42,
      yWaveFreq: 1.4,
      yWavePhase: 0.4,
      spiralPower: 1.06,
      arcUnitScale: 22.0,
      tex: textures.masterHero,
      infallSpeed: 0.12,
      texScaleU: 0.64,
      opacity: 0.95,
      borderGlow: 0.30,
      waveAmp: 0.32,
      waveFreq: 1.3,
      waveSpeed: 0.88,
      phase: 0.2,
      tint: new THREE.Color('#fff1d2'),
      targetGroup: outerHeroGroup,
      spinSpeed: 0.036,
      precessRate: [0.011, 0.014, 0.009],
      nutateAmp: [0.05, 0.04, 0.05],
      nutateFreq: [0.19, 0.16, 0.15]
    },

    // =========================================================================
    // TIER 1 — MASTER HERO RIBBON #2: LONG CROSS-OBLIQUE SOVEREIGN CURTAIN
    // Sleek majestic height (6.9), LONG 1.68-turn counter-swirling trajectory from upper-left!
    // =========================================================================
    {
      planeEuler: [0.54, 0.24, -0.74],
      startAngle: -0.68,
      turns: 1.68,
      chirality: -1,
      rStart: 3.18,
      rEnd: 58.0,
      heightStart: 1.35,
      heightEnd: 6.9,
      outerTiltDeg: 84,
      innerTiltDeg: 16,
      segments: 260,
      heightSegs: 8,
      yOuter: 0.9,
      yMidLift: 0.65,
      yWaveAmp: 0.56,
      yWaveFreq: 1.6,
      yWavePhase: 2.1,
      spiralPower: 1.08,
      arcUnitScale: 22.0,
      tex: textures.masterHero,
      infallSpeed: 0.135,
      texScaleU: 0.66,
      opacity: 0.88,
      borderGlow: 0.26,
      waveAmp: 0.40,
      waveFreq: 1.4,
      waveSpeed: 0.98,
      phase: 2.4,
      tint: new THREE.Color('#f7dfa8'),
      targetGroup: innerGroup,
      spinSpeed: -0.042,
      precessRate: [-0.016, 0.019, 0.014],
      nutateAmp: [0.07, 0.06, 0.07],
      nutateFreq: [0.22, 0.19, 0.18]
    }
  ];

  // TIER 2 (16 Clear Medium Supporting Ribbons) + TIER 3 (32 Visible Bright Slender Fast Ribbons)
  const rng = createRng(20261205);
  const tintPalette = [
    new THREE.Color('#f5dca8'),
    new THREE.Color('#eccb92'),
    new THREE.Color('#e2be80'),
    new THREE.Color('#d8af6d'),
    new THREE.Color('#fae6be')
  ];

  const EXTRA_RIBBON_COUNT = 48;
  for (let i = 0; i < EXTRA_RIBBON_COUNT; i++) {
    const u = (i + 0.35 + (rng() - 0.5) * 0.45) / EXTRA_RIBBON_COUNT;
    const rx = (u - 0.5) * Math.PI * 1.52 + (rng() - 0.5) * 0.42;
    const ry = i * 2.399963 + (rng() - 0.5) * 0.62;
    const rz = (rng() - 0.5) * Math.PI * 1.42;

    const chirality = rng() < 0.5 ? 1 : -1;
    const isTier2Medium = i < 16; // 16 medium ribbons + 32 bright slender ribbons = 48 supporting!
    const isHeroTex = i % 4 === 0;

    // Clearly visible & substantial while still distinctly subordinate to the 2 Master Hero ribbons!
    const heightStart = isTier2Medium ? (0.85 + rng() * 0.38) : (0.52 + rng() * 0.32);
    const heightEnd = isTier2Medium ? (3.5 + rng() * 1.8) : (1.9 + rng() * 1.4);

    const opacity = isTier2Medium
      ? (0.52 + rng() * 0.18)
      : (0.44 + rng() * 0.22);

    const rStart = 3.20 + rng() * 0.70;
    const rEnd = 34.0 + rng() * 22.0;
    const turns = isTier2Medium ? (1.05 + rng() * 0.58) : (0.95 + rng() * 0.65);
    const spinMag = isTier2Medium ? (0.055 + rng() * 0.068) : (0.085 + rng() * 0.115);

    ribbonConfigs.push({
      planeEuler: [rx, ry, rz],
      startAngle: rng() * Math.PI * 2,
      turns,
      chirality,
      rStart,
      rEnd,
      heightStart,
      heightEnd,
      outerTiltDeg: 66 + rng() * 26,
      innerTiltDeg: 10 + rng() * 22,
      segments: isTier2Medium ? 160 : 130,
      heightSegs: isTier2Medium ? 6 : 4,
      yOuter: (rng() - 0.5) * 6.0,
      yMidLift: (rng() - 0.5) * 3.0,
      yWaveAmp: 0.38 + rng() * 1.15,
      yWaveFreq: 1.1 + rng() * 1.7,
      yWavePhase: rng() * Math.PI * 2,
      spiralPower: 0.98 + rng() * 0.24,
      arcUnitScale: isHeroTex ? (17.0 + rng() * 4.0) : (16.0 + rng() * 6.0),
      tex: isHeroTex ? textures.heroRibbon : textures.denseTapestry,
      infallSpeed: isTier2Medium ? (0.15 + rng() * 0.14) : (0.19 + rng() * 0.21),
      texScaleU: isHeroTex ? (0.50 + rng() * 0.16) : (0.68 + rng() * 0.24),
      opacity,
      borderGlow: isTier2Medium ? (0.16 + rng() * 0.10) : (0.18 + rng() * 0.12),
      waveAmp: 0.34 + rng() * 0.65,
      waveFreq: 1.1 + rng() * 1.5,
      waveSpeed: 0.85 + rng() * 1.15,
      phase: rng() * Math.PI * 2,
      tint: tintPalette[Math.floor(rng() * tintPalette.length)],
      targetGroup: isTier2Medium && i < 5 ? outerHeroGroup : innerGroup,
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
  const interactableMeshes = [];

  for (const cfg of ribbonConfigs) {
    const geom = buildVerticalSpiralRibbonGeometry(cfg);
    const mat = makeStreamMaterial(cfg.tex, cfg);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.renderOrder = cfg.targetGroup === outerHeroGroup ? 3 : 2;
    mesh.userData.streamIndex = animatedStreams.length;

    const pivot = new THREE.Group();
    pivot.rotation.set(cfg.planeEuler[0], cfg.planeEuler[1], cfg.planeEuler[2], 'XYZ');
    pivot.add(mesh);
    cfg.targetGroup.add(pivot);

    interactableMeshes.push(mesh);
    animatedStreams.push({
      mesh,
      mat,
      pivot,
      baseEuler: cfg.planeEuler,
      spinSpeed: cfg.spinSpeed,
      precessRate: cfg.precessRate,
      nutateAmp: cfg.nutateAmp,
      nutateFreq: cfg.nutateFreq,
      phase: cfg.phase,
      focus: 0,
      targetFocus: 0,
      impulseBoost: 0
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
    interactableMeshes,
    setHoveredStream(streamIndex) {
      for (let i = 0; i < animatedStreams.length; i++) {
        animatedStreams[i].targetFocus = i === streamIndex ? 1.0 : 0.0;
      }
    },
    triggerRippleAt(worldPoint, streamIndex = -1) {
      sharedUniforms.uClickPos.value.copy(worldPoint);
      sharedUniforms.uClickAge.value = 0.001;
      if (streamIndex >= 0 && streamIndex < animatedStreams.length) {
        animatedStreams[streamIndex].impulseBoost = 1.0;
      }
    },
    update(dt, elapsed, speed, bhPos, proximity, shatterIntensity, interaction = null) {
      motionTime += dt * speed;
      sharedUniforms.uTime.value = motionTime;
      sharedUniforms.uSpeed.value = 1.0;
      sharedUniforms.uBhPos.value.copy(bhPos);
      sharedUniforms.uProximity.value = proximity;
      sharedUniforms.uShatter.value = shatterIntensity;

      if (sharedUniforms.uClickAge.value < 5.0) {
        sharedUniforms.uClickAge.value += dt;
      }

      if (interaction) {
        sharedUniforms.uRayOrigin.value.copy(interaction.rayOrigin);
        sharedUniforms.uRayDir.value.copy(interaction.rayDir);
        sharedUniforms.uPointerVel.value.copy(interaction.pointerVel);
        sharedUniforms.uHoverStrength.value = interaction.hoverStrength;
      }

      const focusDamp = 1.0 - Math.exp(-dt * 9.5);
      const impulseDecay = Math.exp(-dt * 2.8);

      const t = motionTime;
      for (const s of animatedStreams) {
        s.focus += (s.targetFocus - s.focus) * focusDamp;
        s.impulseBoost *= impulseDecay;

        const excitedFocus = Math.min(1.4, s.focus + s.impulseBoost * 0.8);
        s.mat.uniforms.uRibbonFocus.value = excitedFocus;

        // Touched ribbon briefly surges faster in its swirl!
        const localSpinMult = 1.0 + excitedFocus * 0.55;
        s.mesh.rotation.y += dt * speed * s.spinSpeed * localSpinMult;

        // Live 3D gyroscopic plane precession + organic nutation wobble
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
