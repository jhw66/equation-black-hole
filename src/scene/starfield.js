import * as THREE from 'three';

function createRng(seed = 9001) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createStarfield(count = 3200) {
  const rng = createRng(7777);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

  const palette = [
    new THREE.Color('#ffffff'),
    new THREE.Color('#f7f9ff'),
    new THREE.Color('#cfe2ff'), // cool blue-white star
    new THREE.Color('#ffe8c4'), // warm champagne star
    new THREE.Color('#ffd8a3')  // faint golden star
  ];

  for (let i = 0; i < count; i++) {
    // Uniform distribution on sphere
    const u = rng() * 2 - 1;
    const theta = rng() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const radius = 140 + rng() * 140;

    positions[i * 3] = radius * s * Math.cos(theta);
    positions[i * 3 + 1] = radius * u;
    positions[i * 3 + 2] = radius * s * Math.sin(theta);

    // Weighted star magnitudes: mostly faint pinpoint dust, a few luminous beacons
    const mag = rng();
    let size;
    let brightness;
    if (mag > 0.985) {
      size = 4.2 + rng() * 2.8;
      brightness = 0.95 + rng() * 0.25;
    } else if (mag > 0.92) {
      size = 2.4 + rng() * 1.6;
      brightness = 0.65 + rng() * 0.3;
    } else {
      size = 0.9 + rng() * 1.4;
      brightness = 0.22 + rng() * 0.48;
    }

    const col = palette[Math.floor(rng() * palette.length)];
    colors[i * 3] = col.r * brightness;
    colors[i * 3 + 1] = col.g * brightness;
    colors[i * 3 + 2] = col.b * brightness;

    sizes[i] = size;
    phases[i] = rng() * Math.PI * 2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const uniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) }
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;

      uniform float uTime;
      uniform float uPixelRatio;

      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        vColor = aColor;
        vTwinkle = 0.84 + 0.16 * sin(uTime * (0.9 + fract(aPhase) * 1.6) + aPhase);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = aSize * uPixelRatio * (180.0 / max(1.0, -mvPos.z));
        gl_PointSize = clamp(gl_PointSize, 1.0, 14.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision mediump float;
      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        vec2 d = gl_PointCoord - vec2(0.5);
        float dist = length(d) * 2.0;
        if (dist > 1.0) discard;

        // Crisp bright core + soft subtle diffraction halo
        float core = exp(-dist * dist * 9.0);
        float halo = exp(-dist * 3.0) * 0.35;
        float intensity = (core + halo) * vTwinkle;

        gl_FragColor = vec4(vColor * intensity, intensity);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  const points = new THREE.Points(geometry, material);
  points.renderOrder = 0;
  points.frustumCulled = false;

  return { points, uniforms };
}
