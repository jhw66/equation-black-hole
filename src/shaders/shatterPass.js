import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const ShatterShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uProximity: { value: 0 },     // 0.0 (far/clean) -> 1.0 (extreme tidal horizon approach)
    uShatter: { value: 1.0 },     // user intensity multiplier (0..1.5)
    uAspect: { value: 16 / 9 },
    uBhScreenPos: { value: new THREE.Vector2(0.5, 0.5) }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;

    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uProximity;
    uniform float uShatter;
    uniform float uAspect;
    uniform vec2 uBhScreenPos;

    varying vec2 vUv;

    vec2 hash22(vec2 p) {
      p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
      return fract(sin(p) * 43758.5453123);
    }

    float hash21(vec2 p) {
      p = fract(p * vec2(234.34, 435.345));
      p += dot(p, p + 34.23);
      return fract(p.x * p.y);
    }

    // Continuous 2D Voronoi returning vec4(cellId.x, cellId.y, edgeDist, distToCenter)
    vec4 voronoiShard(vec2 x) {
      vec2 n = floor(x);
      vec2 f = fract(x);

      vec2 mg = vec2(0.0);
      vec2 mr = vec2(0.0);
      vec2 bestId = vec2(0.0);
      float md = 8.0;

      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          vec2 g = vec2(float(i), float(j));
          vec2 cell = n + g;
          vec2 o = hash22(cell);
          vec2 r = g + o - f;
          float d = dot(r, r);
          if (d < md) {
            md = d;
            mr = r;
            mg = g;
            bestId = cell;
          }
        }
      }

      float edgeDist = 8.0;
      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          vec2 g = mg + vec2(float(i), float(j));
          vec2 o = hash22(n + g);
          vec2 r = g + o - f;
          if (dot(mr - r, mr - r) > 0.00001) {
            edgeDist = min(edgeDist, dot(0.5 * (mr + r), normalize(r - mr)));
          }
        }
      }

      return vec4(bestId, edgeDist, length(mr));
    }

    void main() {
      float strength = clamp(uProximity, 0.0, 1.0) * uShatter;

      // Zero cost & zero distortion at normal viewing distances
      if (strength < 0.003) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }

      // Aspect-corrected vector from black hole center (continuous everywhere — no atan seam!)
      vec2 delta = vUv - uBhScreenPos;
      vec2 deltaAsp = vec2(delta.x * uAspect, delta.y);
      float rad = length(deltaAsp);
      vec2 dirAsp = deltaAsp / max(rad, 0.0001);
      vec2 dirUv = vec2(dirAsp.x / uAspect, dirAsp.y);

      // Smooth radial intensity envelope: stronger across outer & luminous tidal shear zones
      float spatialMask = smoothstep(0.06, 0.56, rad + strength * 0.25);
      float localShatter = pow(strength, 1.35) * (0.26 + 0.74 * spatialMask);

      // Smooth seamless radial-stretched Cartesian coordinates (zero branch-cut, zero pinch knot!)
      float radialCompression = 1.0 + 0.52 / (rad + 0.32);
      vec2 warpedPos = deltaAsp * radialCompression;

      // Primary macro crystalline glass shards (drifting subtly inward over time)
      vec2 macroCoord = warpedPos * (5.8 + strength * 2.8) + dirAsp * (uTime * 0.14 * strength);
      vec4 v1 = voronoiShard(macroCoord);
      vec2 rand1 = hash22(v1.xy) - 0.5;
      float shardSeed = hash21(v1.xy + 7.13);

      // Secondary micro-splinter crystalline layer activating at close approach
      float microWeight = smoothstep(0.30, 0.96, strength);
      vec2 microCoord = warpedPos * (14.5 + strength * 5.0) + rand1 * 1.25;
      vec4 v2 = voronoiShard(microCoord);
      vec2 rand2 = hash22(v2.xy) - 0.5;

      // Per-shard inward tidal rip + stepped displacement + micro-rotation
      float pullAmt = (0.008 + 0.036 * shardSeed) * localShatter;
      vec2 shardOffset = -dirUv * pullAmt;
      shardOffset += vec2(rand1.x / uAspect, rand1.y) * (0.030 * localShatter);
      shardOffset += vec2(rand2.x / uAspect, rand2.y) * (0.011 * localShatter * microWeight);

      float tiltAngle = (shardSeed - 0.5) * 0.10 * localShatter;
      float ct = cos(tiltAngle);
      float st = sin(tiltAngle);
      vec2 localTilt = vec2(deltaAsp.x * ct - deltaAsp.y * st, deltaAsp.x * st + deltaAsp.y * ct) - deltaAsp;
      shardOffset += vec2(localTilt.x / uAspect, localTilt.y) * 0.12;

      vec2 baseUv = clamp(vUv + shardOffset, 0.001, 0.999);

      // Refined prismatic gravitational chromatic dispersion along fracture edges
      float chroma = (0.0018 + 0.0082 * localShatter) * (0.35 + 0.65 * rad);
      vec2 chromaVec = dirUv * chroma + vec2(rand1.y / uAspect, -rand1.x) * chroma * 0.38;

      vec3 col;
      col.r = texture2D(tDiffuse, clamp(baseUv + chromaVec, 0.001, 0.999)).r;
      col.g = texture2D(tDiffuse, baseUv).g;
      col.b = texture2D(tDiffuse, clamp(baseUv - chromaVec, 0.001, 0.999)).b;

      // Subtle 3-tap radial tidal speed-streak pull when plunging into the Roche limit
      if (localShatter > 0.22) {
        vec3 streak = vec3(0.0);
        float streakStep = 0.010 * localShatter * rad;
        for (int k = 1; k <= 3; k++) {
          float fk = float(k);
          streak += texture2D(tDiffuse, clamp(baseUv - dirUv * streakStep * fk, 0.001, 0.999)).rgb;
        }
        col = mix(col, streak / 3.0, 0.18 * localShatter);
      }

      // Subtle per-shard optical facet contrast (broken crystal depth)
      float facetGlint = 1.0 + (shardSeed - 0.5) * 0.28 * localShatter;
      col *= facetGlint;

      // Keep highlights rich and prevent close-up whiteout glare
      col *= mix(1.0, 0.84, smoothstep(0.35, 1.0, strength));

      // Dark chasm gaps inside major shattered fractures
      float voidCrack = smoothstep(0.0, 0.022 * localShatter, v1.z);
      col *= mix(1.0, 0.28 + 0.72 * voidCrack, smoothstep(0.25, 0.92, strength));

      // Crisp incandescent champagne-gold fracture veins (bright on torn glowing matter, whisper-faint on black shadow)
      float sceneLuma = dot(col, vec3(0.299, 0.587, 0.114));
      float crack1 = exp(-v1.z * (52.0 - 20.0 * strength)) * smoothstep(0.04, 0.52, localShatter);
      float crack2 = exp(-v2.z * (64.0 - 18.0 * strength)) * microWeight * 0.52;

      // Subtle organic shimmering highlight along fracture seams (no blocky square specks!)
      float seamShimmer = 0.65 + 0.35 * sin(dot(vUv * 42.0, vec2(1.7, 2.3)) + uTime * 7.0 + shardSeed * 25.0);
      vec3 crackColor = mix(vec3(0.92, 0.70, 0.36), vec3(1.0, 0.96, 0.88), clamp(sceneLuma * 1.5, 0.0, 1.0));
      float lumaGate = 0.07 + 1.15 * smoothstep(0.02, 0.65, sceneLuma);
      col += crackColor * (crack1 * 0.68 + crack2 * 0.38) * lumaGate * seamShimmer * localShatter;

      // Deep dramatic vignette toward viewport edges at extreme proximity
      float vig = 1.0 - smoothstep(0.42, 1.28, rad) * 0.38 * strength;
      col *= vig;

      gl_FragColor = vec4(col, 1.0);
    }
  `
};

export function createShatterPass() {
  return new ShaderPass(ShatterShader);
}
