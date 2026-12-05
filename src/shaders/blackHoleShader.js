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

  // Hash / smooth 2D noise for fine hot plasma filaments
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
      p = p * 2.03 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }

  // Sample the rotating inner equation + plasma accretion disk at polar hit point
  vec4 sampleAccretionDisk(vec3 hitPos, vec3 rayDir, int hitCount) {
    float r = length(hitPos.xz);
    const float rIn = 1.56;
    const float rOut = 9.8;

    if (r < rIn || r > rOut) return vec4(0.0);

    float normR = (r - rIn) / (rOut - rIn);

    // Smooth inner and outer radial envelopes
    float innerFade = smoothstep(0.0, 0.045, normR);
    float outerFade = pow(1.0 - smoothstep(0.28, 1.0, normR), 1.65);

    float angle = atan(hitPos.x, hitPos.z);

    // Keplerian differential angular velocity (inner orbits noticeably faster, gliding right-to-left in foreground)
    float omega = 0.52 / pow(max(r * 0.45, 0.5), 0.72);
    float rotAngle = angle + uTime * uSpeed * omega;

    // Primary crisp equation layer mapped right-side-up & left-to-right around the disk
    float u1 = fract(rotAngle / TWO_PI * 2.0);
    float v1 = clamp(1.0 - normR * 1.08, 0.01, 0.99);
    vec4 eq1 = texture2D(uInnerDiskTex, vec2(u1, v1));

    // Secondary spiral-twisted inner filament layer for rich layered depth
    float spiralAngle = angle + log(max(r, 1.0)) * 2.4 + uTime * uSpeed * omega * 1.18;
    float u2 = fract(spiralAngle / TWO_PI * 3.0);
    float v2 = clamp(1.0 - (normR * 0.85 + 0.05), 0.01, 0.99);
    vec4 eq2 = texture2D(uInnerDiskTex, vec2(u2, v2));

    // Fine luminous concentric plasma striations (characteristic of Gargantua)
    float ringCoord = r * 7.5 - uTime * uSpeed * 0.35;
    float radialStreaks = 0.55 + 0.45 * sin(ringCoord + fbm(vec2(rotAngle * 3.0, r * 2.5)) * 4.5);
    float fineStreaks = 0.5 + 0.5 * fbm(vec2(rotAngle * 6.0 / PI * 3.0, r * 5.2));
    float innerGlow = exp(-normR * 7.2) * (0.72 + 0.45 * radialStreaks * fineStreaks);
    float midGlow = exp(-normR * 2.8) * 0.24 * radialStreaks;

    // Combine equations & plasma glow
    float eqSignal = eq1.a * 1.15 + eq2.a * 0.52 * (1.0 - normR * 0.4);
    float density = (eqSignal * (0.85 + 0.65 * exp(-normR * 3.2)) + innerGlow + midGlow) * innerFade * outerFade;

    // Warm blackbody-inspired champagne/gold/incandescent palette matching reference video
    vec3 colHot = vec3(1.00, 0.97, 0.90);     // incandescent ivory-white near photon ring
    vec3 colMid = vec3(0.94, 0.78, 0.52);     // luminous champagne gold
    vec3 colCool = vec3(0.58, 0.41, 0.21);    // antique deep amber-gold outer dust

    float heat = exp(-normR * 4.0);
    vec3 baseCol = mix(colCool, colMid, smoothstep(0.0, 0.55, 1.0 - normR));
    baseCol = mix(baseCol, colHot, smoothstep(0.32, 0.92, heat + eq1.a * 0.38));

    // Relativistic Doppler beaming: approaching side slightly brighter & whiter
    vec3 tangent = normalize(vec3(-hitPos.z, 0.0, hitPos.x));
    float doppler = dot(tangent, -rayDir);
    float beaming = 1.0 + 0.34 * doppler * (1.0 - normR * 0.55);
    baseCol *= beaming;
    baseCol = mix(baseCol, vec3(1.0, 0.98, 0.94), max(0.0, doppler) * 0.22 * heat);

    // Secondary / lensed crossings slightly softer in opacity so they layer smoothly
    float orderGain = (hitCount == 0) ? 1.18 : (hitCount == 1 ? 0.92 : 0.62);

    vec3 emission = baseCol * density * orderGain * 1.38;
    float alpha = clamp(density * (hitCount == 0 ? 0.92 : 0.65), 0.0, 0.95);
    return vec4(emission, alpha);
  }

  void main() {
    // Reconstruct exact world-space camera ray for this pixel
    vec4 viewPos = uInvProjectionMatrix * vec4(vNdc, -1.0, 1.0);
    vec3 rayDirView = normalize(viewPos.xyz / viewPos.w);
    vec3 rayDirWorld = normalize((uCameraWorldMatrix * vec4(rayDirView, 0.0)).xyz);

    // Transform into normalized Black Hole disk space (Rs = 1.0, disk on y = 0)
    vec3 ro = uInvDiskMatrix * ((uCameraPos - uBhPos) / uRs);
    vec3 rd = normalize(uInvDiskMatrix * rayDirWorld);

    // Bounding sphere fast-forward (R_bound = 14.5 Rs)
    const float R_BOUND = 14.5;
    float bProj = dot(ro, rd);
    float cProj = dot(ro, ro) - R_BOUND * R_BOUND;
    float disc = bProj * bProj - cProj;

    if (disc < 0.0) {
      discard;
    }

    float tStart = max(0.0, -bProj - sqrt(disc));
    vec3 pos = ro + rd * tStart;
    vec3 vel = rd;

    // Conserved specific angular momentum squared h^2 = |r x v|^2
    vec3 hVec = cross(pos, vel);
    float h2 = dot(hVec, hVec);

    vec3 accumColor = vec3(0.0);
    float transmittance = 1.0;
    float minR = 1e6;
    bool captured = false;
    int hitCount = 0;

    // Velocity-Verlet / Leapfrog integration of Schwarzschild null geodesic
    // d2r/dl2 = -1.5 * uLensing * h^2 * r / |r|^5
    const int MAX_STEPS = 110;
    for (int i = 0; i < MAX_STEPS; i++) {
      float r2 = dot(pos, pos);
      float r = sqrt(r2);
      minR = min(minR, r);

      // Event horizon capture
      if (r < 1.02) {
        captured = true;
        break;
      }

      // Escaped bounding sphere (only after entering)
      if (r > R_BOUND + 0.5 && dot(pos, vel) > 0.0) {
        break;
      }

      // Adaptive step size: tight near photon sphere, larger far out
      float dt = clamp(r * 0.072, 0.036, 0.52);

      // Acceleration at current position
      float invR5 = 1.0 / (r2 * r2 * r);
      vec3 acc = (-1.5 * uLensing * h2 * invR5) * pos;

      // Half-step velocity & full-step position
      vec3 velHalf = vel + acc * (0.5 * dt);
      vec3 nextPos = pos + velHalf * dt;

      // Check equatorial accretion disk plane crossing (y = 0)
      if ((pos.y > 0.0 && nextPos.y <= 0.0) || (pos.y < 0.0 && nextPos.y >= 0.0)) {
        float denom = abs(pos.y) + abs(nextPos.y) + 1e-6;
        float frac = abs(pos.y) / denom;
        vec3 hitPos = mix(pos, nextPos, frac);

        vec4 diskSample = sampleAccretionDisk(hitPos, normalize(velHalf), hitCount);
        if (diskSample.a > 0.001) {
          accumColor += transmittance * diskSample.rgb;
          transmittance *= (1.0 - diskSample.a * 0.72);
          hitCount++;
        }
      }

      // Update acceleration & velocity
      float nr2 = dot(nextPos, nextPos);
      float nr = sqrt(nr2);
      vec3 nextAcc = (-1.5 * uLensing * h2 / (nr2 * nr2 * nr)) * nextPos;
      vel = velHalf + nextAcc * (0.5 * dt);
      pos = nextPos;
    }

    // Razor-sharp glowing photon ring right at the critical shadow rim (r_min -> 1.5 Rs)
    if (!captured) {
      float photonProx = exp(-abs(minR - 1.50) * 14.5);
      float outerHalo = exp(-max(0.0, minR - 1.50) * 3.8) * 0.26;
      vec3 photonCol = vec3(1.0, 0.95, 0.85) * (photonProx * 1.45 + outerHalo);
      accumColor += transmittance * photonCol;
    } else {
      // Subtle crisp rim glow on the exact inner edge of the shadow
      float rim = exp(-max(0.0, minR - 1.02) * 18.0) * 0.12;
      accumColor += transmittance * vec3(1.0, 0.94, 0.82) * rim;
    }

    // Premultiplied alpha output:
    // - Captured rays have alpha = 1.0 (pitch-black shadow + any front-disk crossing on top)
    // - Escaped rays have soft alpha proportional to plasma opacity, glowing seamlessly over stars
    float outAlpha = captured ? 1.0 : clamp(1.0 - transmittance + max(accumColor.r, max(accumColor.g, accumColor.b)) * 0.35, 0.0, 1.0);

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
    uRs: { value: 1.55 },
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
    // Premultiplied alpha blending: out = src.rgb * 1 + dst.rgb * (1 - src.a)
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
