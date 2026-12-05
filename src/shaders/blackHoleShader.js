import * as THREE from 'three';

const vertexShader = /* glsl */ `
  varying vec2 vNdc;
  void main() {
    vNdc = position.xy;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  varying vec2 vNdc;

  uniform mat4 uInvProjectionMatrix;
  uniform mat4 uCameraWorldMatrix;
  uniform vec3 uCameraPos;
  uniform vec3 uBhPos;
  uniform mat3 uInvDiskMatrix;
  uniform float uRs;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uLensing;
  uniform sampler2D uInnerDiskTex;

  const float PI = 3.14159265359;
  const float TWO_PI = 6.28318530718;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float noise2D(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise2D(p);
      p = p * 2.02 + vec2(13.7, 29.3);
      a *= 0.5;
    }
    return v;
  }

  // Sample the rotating inner equation + golden plasma accretion disk at polar crossing
  vec4 sampleAccretionDisk(vec3 hitPos, vec3 rayDir, int hitCount) {
    float r = length(hitPos.xz);
    // Physically inspired ISCO inner edge leaving a crisp dark gap inside the photon sphere
    const float rIn = 2.15;
    const float rOut = 10.6;

    if (r < rIn || r > rOut) return vec4(0.0);

    float normR = (r - rIn) / (rOut - rIn);

    // Crisp inner cutoff & graceful outer decay into 3D outer ribbons
    float innerFade = smoothstep(0.0, 0.06, normR);
    float outerFade = pow(1.0 - smoothstep(0.22, 1.0, normR), 1.9);

    float angle = atan(hitPos.x, hitPos.z);

    // Spiral inward infall streamlines: equations & plasma physically spiral INTO the event horizon!
    float omega = 0.46 / pow(max(r * 0.42, 0.6), 0.72);
    float infallLog = log(max(r, 1.0)) * 2.55;
    float rotAngle = angle + infallLog + uTime * uSpeed * omega;

    // Continuous radial infall advection (v moves inward toward the photon ring over time)
    float radialFlow1 = fract(normR * 1.10 + uTime * uSpeed * 0.16);
    float u1 = fract(rotAngle / TWO_PI * 2.0);
    float v1 = clamp(1.0 - radialFlow1, 0.02, 0.98);
    vec4 eq1 = texture2D(uInnerDiskTex, vec2(u1, v1));

    // Secondary tighter logarithmic spiral infall layer
    float spiralAngle = angle + log(max(r, 1.0)) * 3.8 + uTime * uSpeed * omega * 1.2;
    float radialFlow2 = fract(normR * 0.85 + uTime * uSpeed * 0.22 + 0.37);
    float u2 = fract(spiralAngle / TWO_PI * 3.0);
    float v2 = clamp(1.0 - radialFlow2, 0.02, 0.98);
    vec4 eq2 = texture2D(uInnerDiskTex, vec2(u2, v2));

    // Smooth silky spiraling plasma filaments pouring inward
    float n1 = fbm(vec2(rotAngle * 1.4, r * 1.35 + uTime * uSpeed * 0.45));
    float n2 = fbm(vec2(spiralAngle * 2.4 + 4.1, r * 2.2 + uTime * uSpeed * 0.65));
    float silkyStreaks = 0.42 + 0.58 * (n1 * 0.62 + n2 * 0.38);

    // Dual-arm tidal density modulation matching the two bold infalling spiral streams in top view!
    float spiralArmWave = 0.68 + 0.32 * cos(2.0 * (angle + infallLog * 0.92) + uTime * uSpeed * 0.35);

    // Concentrated hot golden-white rim right near inner ISCO, quickly falling off
    float innerRimGlow = exp(-normR * 8.2) * (0.58 + 0.36 * silkyStreaks);
    float midPlasma = exp(-normR * 3.2) * 0.17 * silkyStreaks * spiralArmWave;

    float eqSignal = (eq1.a * 0.90 + eq2.a * 0.44 * (1.0 - normR * 0.45)) * (0.55 + 0.45 * spiralArmWave);
    float density = (eqSignal * (0.68 + 0.50 * exp(-normR * 3.4)) + innerRimGlow + midPlasma) * innerFade * outerFade;

    // Rich champagne-gold & warm ivory-white Interstellar palette
    vec3 colHot = vec3(1.00, 0.96, 0.87);   // incandescent warm-white near ISCO
    vec3 colMid = vec3(0.88, 0.69, 0.40);   // rich golden champagne
    vec3 colCool = vec3(0.45, 0.30, 0.14);  // deep antique bronze-gold outer dust

    float heat = exp(-normR * 4.6);
    vec3 baseCol = mix(colCool, colMid, smoothstep(0.0, 0.65, 1.0 - normR));
    baseCol = mix(baseCol, colHot, smoothstep(0.40, 0.94, heat + eq1.a * 0.30));

    // Relativistic Doppler beaming (subtle approaching-side brightening on bottom-left)
    vec3 tangent = normalize(vec3(-hitPos.z, 0.0, hitPos.x));
    float doppler = dot(tangent, -rayDir);
    float beaming = 1.0 + 0.28 * doppler * (1.0 - normR * 0.5);
    baseCol *= beaming;
    baseCol = mix(baseCol, vec3(1.0, 0.98, 0.92), max(0.0, doppler) * 0.18 * heat);

    // Keep lensed arches silky & controlled rather than blown-out white
    float orderGain = (hitCount == 0) ? 0.95 : (hitCount == 1 ? 0.72 : 0.45);

    vec3 emission = baseCol * density * orderGain;
    float alpha = clamp(density * (hitCount == 0 ? 0.95 : 0.68), 0.0, 0.96);
    return vec4(emission, alpha);
  }

  void main() {
    // Reconstruct exact camera ray in world space
    vec4 viewPos = uInvProjectionMatrix * vec4(vNdc, -1.0, 1.0);
    vec3 rayDirView = normalize(viewPos.xyz / viewPos.w);
    vec3 rayDirWorld = normalize((uCameraWorldMatrix * vec4(rayDirView, 0.0)).xyz);

    // Transform into Black Hole disk space (Rs = 1.0, accretion disk on y = 0)
    vec3 ro = uInvDiskMatrix * ((uCameraPos - uBhPos) / uRs);
    vec3 rd = normalize(uInvDiskMatrix * rayDirWorld);

    // Bounding sphere fast-forward (R_bound = 16.0 Rs)
    const float R_BOUND = 16.0;
    float bProj = dot(ro, rd);
    float cProj = dot(ro, ro) - R_BOUND * R_BOUND;
    float disc = bProj * bProj - cProj;

    if (disc < 0.0) {
      discard;
    }

    float tStart = max(0.0, -bProj - sqrt(disc));
    vec3 pos = ro + rd * tStart;
    vec3 vel = rd;

    vec3 hVec = cross(pos, vel);
    float h2 = dot(hVec, hVec);

    vec3 accumColor = vec3(0.0);
    float transmittance = 1.0;
    float minR = 1e6;
    bool captured = false;
    int hitCount = 0;

    // High-precision leapfrog integration of Schwarzschild null geodesic
    const int MAX_STEPS = 140;
    for (int i = 0; i < MAX_STEPS; i++) {
      float r2 = dot(pos, pos);
      float r = sqrt(r2);
      minR = min(minR, r);

      // Event horizon capture -> pure obsidian black shadow unless front disk crossed earlier
      if (r < 1.02) {
        captured = true;
        break;
      }

      if (r > R_BOUND + 0.5 && dot(pos, vel) > 0.0) {
        break;
      }

      float dt = clamp(r * 0.056, 0.026, 0.44);

      float invR5 = 1.0 / (r2 * r2 * r);
      vec3 acc = (-1.5 * uLensing * h2 * invR5) * pos;

      vec3 velHalf = vel + acc * (0.5 * dt);
      vec3 nextPos = pos + velHalf * dt;

      // Exact equatorial disk crossing
      if ((pos.y > 0.0 && nextPos.y <= 0.0) || (pos.y < 0.0 && nextPos.y >= 0.0)) {
        float denom = abs(pos.y) + abs(nextPos.y) + 1e-6;
        float frac = abs(pos.y) / denom;
        vec3 hitPos = mix(pos, nextPos, frac);

        vec4 diskSample = sampleAccretionDisk(hitPos, normalize(velHalf), hitCount);
        if (diskSample.a > 0.001) {
          accumColor += transmittance * diskSample.rgb;
          transmittance *= (1.0 - diskSample.a * 0.78);
          hitCount++;
        }
      }

      float nr2 = dot(nextPos, nextPos);
      float nr = sqrt(nr2);
      vec3 nextAcc = (-1.5 * uLensing * h2 / (nr2 * nr2 * nr)) * nextPos;
      vel = velHalf + nextAcc * (0.5 * dt);
      pos = nextPos;
    }

    // Razor-sharp, crisp golden-white photon ring right outside the pitch-black shadow boundary!
    if (!captured) {
      // Very tight critical photon sphere ring (r_min -> 1.50 Rs)
      float photonRing = exp(-abs(minR - 1.50) * 26.0) * 1.15;
      float softGoldenHalo = exp(-max(0.0, minR - 1.50) * 5.2) * 0.18;
      vec3 ringCol = vec3(1.0, 0.96, 0.86) * photonRing + vec3(0.92, 0.74, 0.44) * softGoldenHalo;
      accumColor += transmittance * ringCol;
    }

    // Soft-knee HDR shoulder compression: preserves crisp glowing highlights (~1.35 peak)
    // while preventing nuclear whiteout or grey bloom fog over the pitch-black shadow & space!
    accumColor = accumColor / (1.0 + accumColor * 0.48);

    // Premultiplied alpha:
    // Captured shadow pixels have alpha = 1.0 and rgb = (0,0,0) (pure obsidian black!)
    // except where the front accretion disk cleanly crosses in front of the lower shadow edge.
    float outAlpha = captured
      ? 1.0
      : clamp(1.0 - transmittance + max(accumColor.r, max(accumColor.g, accumColor.b)) * 0.25, 0.0, 1.0);

    if (outAlpha < 0.002 && !captured) {
      discard;
    }

    gl_FragColor = vec4(accumColor, outAlpha);
  }
`;

export function createBlackHoleCore(innerDiskTexture) {
  const geometry = new THREE.PlaneGeometry(2, 2);

  const uniforms = {
    uInvProjectionMatrix: { value: new THREE.Matrix4() },
    uCameraWorldMatrix: { value: new THREE.Matrix4() },
    uCameraPos: { value: new THREE.Vector3() },
    uBhPos: { value: new THREE.Vector3(0, 0, 0) },
    uInvDiskMatrix: { value: new THREE.Matrix3() },
    uRs: { value: 1.18 },
    uTime: { value: 0 },
    uSpeed: { value: 1.0 },
    uLensing: { value: 1.0 },
    uInnerDiskTex: { value: innerDiskTexture }
  };

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;

  return { mesh, uniforms };
}
