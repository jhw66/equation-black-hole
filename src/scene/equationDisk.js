import * as THREE from 'three';

function createRng(seed = 54321) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Shared GLSL helper to occlude 3D disk/sprite fragments lying behind the Black Hole shadow.
 */
const BH_OCCLUSION_GLSL = /* glsl */ `
  float computeBhOcclusion(vec3 worldPos, vec3 camPos, vec3 bhPos, float shadowRadius) {
    vec3 toFrag = worldPos - camPos;
    float fragDist = length(toFrag);
    vec3 rayDir = toFrag / max(fragDist, 1e-5);

    vec3 toBh = bhPos - camPos;
    float proj = dot(toBh, rayDir);

    // Only occlude fragments that are actually behind the black hole plane
    if (fragDist <= proj) {
      return 1.0;
    }

    vec3 closestPt = camPos + rayDir * proj;
    float perpDist = length(closestPt - bhPos);
    return smoothstep(shadowRadius * 0.94, shadowRadius * 1.14, perpDist);
  }
`;

const ribbonVertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vRadialNorm;

  attribute float aRadialNorm;

  void main() {
    vUv = uv;
    vRadialNorm = aRadialNorm;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const ribbonFragmentShader = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vRadialNorm;

  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uScrollSpeed;
  uniform float uRepeatU;
  uniform float uOpacity;
  uniform float uBorderGlow;
  uniform vec3 uTint;
  uniform vec3 uBhPos;
  uniform float uShadowRadius;

  ${BH_OCCLUSION_GLSL}

  void main() {
    // Scroll equations right-to-left along the sweeping orbital path (matching video)
    vec2 uv = vec2(fract(vUv.x * uRepeatU + uTime * uSpeed * uScrollSpeed), vUv.y);
    vec4 tex = texture2D(uMap, uv);

    // Soft cross-ribbon edge feathering
    float edgeV = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);

    // Optional subtle luminous architectural hairline along top edge (seen on outer hero ribbon)
    float hairline = uBorderGlow * exp(-abs(vUv.y - 0.96) * 58.0);

    // Radial thermal glow: warmer white closer to singularity, antique gold farther out
    float distToBh = length(vWorldPos - uBhPos);
    float heat = exp(-max(0.0, distToBh - 4.2) * 0.14);
    vec3 warmWhite = vec3(1.0, 0.96, 0.87);
    vec3 col = mix(uTint, warmWhite, clamp(heat * 0.72 + tex.a * 0.25, 0.0, 1.0));

    // Smooth distance fade at very far / very close edges
    float camDist = length(vWorldPos - cameraPosition);
    float nearFade = smoothstep(1.2, 3.8, camDist);

    // Occlusion behind black hole event horizon shadow
    float bhMask = computeBhOcclusion(vWorldPos, cameraPosition, uBhPos, uShadowRadius);

    // Subtle shimmer along the equations
    float shimmer = 0.92 + 0.08 * sin(vUv.x * 18.0 - uTime * 1.4);

    float alpha = (tex.a * edgeV * uOpacity + hairline) * nearFade * bhMask * shimmer;
    if (alpha < 0.003) discard;

    vec3 outRgb = col * (tex.rgb * tex.a * edgeV * uOpacity * 1.25 + vec3(1.0, 0.93, 0.78) * hairline) * nearFade * bhMask;
    gl_FragColor = vec4(outRgb, alpha);
  }
`;

/**
 * Builds a smooth circular annular ribbon geometry with optional subtle vertical cup/wave.
 */
function buildAnnularRibbonGeometry({
  rInner,
  rOuter,
  segments = 220,
  rings = 6,
  yOffset = 0,
  yTilt = 0,
  waveAmp = 0,
  waveFreq = 2
}) {
  const positions = [];
  const uvs = [];
  const radialNorms = [];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const angle = u * Math.PI * 2;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);

      for (let j = 0; j <= rings; j++) {
        const v = j / rings;
        const r = THREE.MathUtils.lerp(rInner, rOuter, v);
        const wave = waveAmp * Math.sin(angle * waveFreq + v * 1.5);
        const y = yOffset + (v - 0.5) * yTilt + wave;

        // sinA for X, cosA for Z so near side (z > 0) reads left-to-right as u increases;
        // uv.y = 1 - v so rInner (upper edge on screen) aligns with top of glyphs & hairline!
        positions.push(r * sinA, y, r * cosA);
        uvs.push(u, 1.0 - v);
        radialNorms.push(v);
      }
  }

  const stride = rings + 1;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < rings; j++) {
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
  geom.setAttribute('aRadialNorm', new THREE.Float32BufferAttribute(radialNorms, 1));
  geom.setIndex(indices);
  return geom;
}

/**
 * Builds a sweeping logarithmic-like spiral ribbon curving inward from rEnd to rStart,
 * creating the unmistakable layered vortex seen from top-down (frame_09) and edge-on (frame_01).
 */
function buildSpiralRibbonGeometry({
  rStart = 4.6,
  rEnd = 24.5,
  turns = 1.35,
  startAngle = 0,
  widthStart = 1.8,
  widthEnd = 6.8,
  segments = 240,
  yOffset = 0,
  yWaveAmp = 0.25
}) {
  const positions = [];
  const uvs = [];
  const radialNorms = [];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments; // 0 = inner, 1 = outer
    const angle = startAngle + t * turns * Math.PI * 2;
    // Exponential/power spiral spacing (tighter near center, wide sweeping arms outside)
    const rCenter = rStart * Math.pow(rEnd / rStart, Math.pow(t, 0.92));
    const halfW = THREE.MathUtils.lerp(widthStart, widthEnd, Math.pow(t, 0.85)) * 0.5;

    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const yBase = yOffset + Math.sin(t * Math.PI * 2.5 + startAngle) * yWaveAmp * t;

    // Fade tips cleanly by tapering width at both ends
    const tipFade = Math.sin(Math.min(1, t * 7.0) * Math.PI * 0.5) * Math.sin(Math.min(1, (1 - t) * 5.0) * Math.PI * 0.5);
    const hw = halfW * (0.2 + 0.8 * tipFade);

    const r0 = Math.max(3.8, rCenter - hw);
    const r1 = rCenter + hw;

    positions.push(r0 * cosA, yBase, r0 * sinA);
    uvs.push(t, 1);
    radialNorms.push(t);

    positions.push(r1 * cosA, yBase + 0.08 * t, r1 * sinA);
    uvs.push(t, 0);
    radialNorms.push(t);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    indices.push(a, c, b);
    indices.push(b, c, d);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setAttribute('aRadialNorm', new THREE.Float32BufferAttribute(radialNorms, 1));
  geom.setIndex(indices);
  return geom;
}

/**
 * Builds crisp floating 3D equation billboard clusters orbiting along the accretion plane.
 */
function buildFloatingEquationSprites(spriteAtlas, sharedUniforms) {
  const rng = createRng(8844);
  const count = 210;
  const baseQuad = new THREE.PlaneGeometry(1, 0.42);
  const geom = new THREE.InstancedBufferGeometry();
  geom.index = baseQuad.index;
  geom.attributes.position = baseQuad.attributes.position;
  geom.attributes.uv = baseQuad.attributes.uv;

  const orbitData = new Float32Array(count * 4); // radius, baseAngle, angularSpeed, yHeight
  const spriteMeta = new Float32Array(count * 4); // tileCol, tileRow, scale, opacity

  for (let i = 0; i < count; i++) {
    // Cluster sprites more heavily along spiral arms & inner-mid disk
    const u = rng();
    const radius = 5.6 + Math.pow(u, 1.15) * 16.8;
    const arm = Math.floor(rng() * 3);
    const spiralBias = (arm / 3) * Math.PI * 2 + Math.log(radius / 5.0) * 1.9;
    const angle = spiralBias + (rng() - 0.5) * 1.25;

    // Keplerian orbital speed
    const angSpeed = 0.24 / Math.pow(radius * 0.22, 0.72);
    const yHeight = (rng() - 0.5) * (0.35 + (radius / 22.0) * 1.4);

    orbitData[i * 4] = radius;
    orbitData[i * 4 + 1] = angle;
    orbitData[i * 4 + 2] = angSpeed;
    orbitData[i * 4 + 3] = yHeight;

    const tileIdx = Math.floor(rng() * (spriteAtlas.cols * spriteAtlas.rows));
    const col = tileIdx % spriteAtlas.cols;
    const row = Math.floor(tileIdx / spriteAtlas.cols);

    const scale = (0.75 + rng() * 1.45) * (0.65 + (radius / 20.0) * 0.75);
    const opacity = 0.34 + rng() * 0.62;

    spriteMeta[i * 4] = col;
    spriteMeta[i * 4 + 1] = row;
    spriteMeta[i * 4 + 2] = scale;
    spriteMeta[i * 4 + 3] = opacity;
  }

  geom.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(orbitData, 4));
  geom.setAttribute('aMeta', new THREE.InstancedBufferAttribute(spriteMeta, 4));
  geom.instanceCount = count;

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: spriteAtlas.texture },
      uGrid: { value: new THREE.Vector2(spriteAtlas.cols, spriteAtlas.rows) },
      uTime: sharedUniforms.uTime,
      uSpeed: sharedUniforms.uSpeed,
      uBhPos: sharedUniforms.uBhPos,
      uShadowRadius: sharedUniforms.uShadowRadius
    },
    vertexShader: /* glsl */ `
      attribute vec4 aOrbit;
      attribute vec4 aMeta;

      uniform float uTime;
      uniform float uSpeed;
      uniform vec2 uGrid;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vOpacity;
      varying float vRadius;

      void main() {
        float r = aOrbit.x;
        float angle = aOrbit.y - uTime * uSpeed * aOrbit.z;
        float y = aOrbit.w + sin(uTime * 0.6 + aOrbit.y * 2.0) * 0.08;

        vec3 localCenter = vec3(r * cos(angle), y, r * sin(angle));
        vec4 worldCenter = modelMatrix * vec4(localCenter, 1.0);

        // Camera-facing billboard offset in view space
        vec4 viewCenter = viewMatrix * worldCenter;
        float scale = aMeta.z;
        viewCenter.xy += position.xy * scale;

        vWorldPos = worldCenter.xyz;
        vRadius = r;
        vOpacity = aMeta.w;

        // Compute sub-rect UV inside sprite atlas
        vec2 cellSize = 1.0 / uGrid;
        // Canvas row 0 is top -> flip Y for WebGL texture coords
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

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vOpacity;
      varying float vRadius;

      ${BH_OCCLUSION_GLSL}

      void main() {
        vec4 tex = texture2D(uAtlas, vUv);
        if (tex.a < 0.02) discard;

        float camDist = length(vWorldPos - cameraPosition);
        float nearFade = smoothstep(2.2, 6.0, camDist);
        float bhMask = computeBhOcclusion(vWorldPos, cameraPosition, uBhPos, uShadowRadius);

        float heat = exp(-max(0.0, vRadius - 5.5) * 0.16);
        vec3 col = mix(vec3(0.93, 0.80, 0.56), vec3(1.0, 0.97, 0.90), heat);

        float alpha = tex.a * vOpacity * nearFade * bhMask;
        if (alpha < 0.004) discard;

        gl_FragColor = vec4(col * tex.rgb * alpha * 1.25, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  const mesh = new THREE.Mesh(geom, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}

export function createEquationDiskSystem(textures) {
  // Root container tilted diagonally (~22 deg) matching the Gargantua orientation
  const rootGroup = new THREE.Group();
  rootGroup.rotation.z = 0.39; // ~22.3 deg bottom-left to top-right diagonal tilt

  // Inner/mid group tracks black hole core tightly; outer hero group follows with slight parallax lag
  const innerGroup = new THREE.Group();
  const outerHeroGroup = new THREE.Group();
  rootGroup.add(innerGroup);
  rootGroup.add(outerHeroGroup);

  const sharedUniforms = {
    uTime: { value: 0 },
    uSpeed: { value: 1.0 },
    uBhPos: { value: new THREE.Vector3(0, 0, 0) },
    uShadowRadius: { value: 1.55 * 2.58 } // matches Schwarzschild b_crit = 2.598 * uRs
  };

  function makeRibbonMaterial(tex, {
    scrollSpeed,
    repeatU,
    opacity,
    borderGlow = 0.0,
    tint = new THREE.Color('#e2be82')
  }) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: tex },
        uTime: sharedUniforms.uTime,
        uSpeed: sharedUniforms.uSpeed,
        uScrollSpeed: { value: scrollSpeed },
        uRepeatU: { value: repeatU },
        uOpacity: { value: opacity },
        uBorderGlow: { value: borderGlow },
        uTint: { value: tint },
        uBhPos: sharedUniforms.uBhPos,
        uShadowRadius: sharedUniforms.uShadowRadius
      },
      vertexShader: ribbonVertexShader,
      fragmentShader: ribbonFragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    });
  }

  // 1. Sweeping Giant Foreground Hero Ribbon (passes near camera bottom-right at default view!)
  const heroGeom = buildAnnularRibbonGeometry({
    rInner: 17.8,
    rOuter: 24.8,
    segments: 260,
    rings: 8,
    yOffset: -0.35,
    yTilt: 0.45,
    waveAmp: 0.22,
    waveFreq: 2
  });
  const heroMesh = new THREE.Mesh(
    heroGeom,
    makeRibbonMaterial(textures.heroRibbon, {
      scrollSpeed: 0.022,
      repeatU: 4.0,
      opacity: 0.96,
      borderGlow: 0.58,
      tint: new THREE.Color('#f4dca8')
    })
  );
  heroMesh.renderOrder = 3;
  outerHeroGroup.add(heroMesh);

  // Subtle companion thin outer orbital track just inside hero ribbon
  const outerTrackGeom = buildAnnularRibbonGeometry({
    rInner: 14.6,
    rOuter: 17.2,
    segments: 200,
    rings: 4,
    yOffset: 0.12,
    yTilt: -0.18,
    waveAmp: 0.14,
    waveFreq: 3
  });
  const outerTrackMesh = new THREE.Mesh(
    outerTrackGeom,
    makeRibbonMaterial(textures.denseTapestry, {
      scrollSpeed: 0.032,
      repeatU: 3.0,
      opacity: 0.42,
      borderGlow: 0.22,
      tint: new THREE.Color('#c8a268')
    })
  );
  outerTrackMesh.renderOrder = 2;
  outerHeroGroup.add(outerTrackMesh);

  // 2. Four Layered Logarithmic Spiral Ribbon Sheets (dramatic vortex in top-down & edge-on views!)
  const spiralConfigs = [
    { startAngle: 0.0, turns: 1.42, rStart: 4.8, rEnd: 24.5, widthStart: 2.2, widthEnd: 7.4, yOffset: 0.02, yWaveAmp: 0.28, opacity: 0.62, speed: 0.055, repeatU: 3.0 },
    { startAngle: Math.PI * 0.52, turns: 1.38, rStart: 5.0, rEnd: 22.8, widthStart: 2.0, widthEnd: 6.4, yOffset: -0.12, yWaveAmp: 0.34, opacity: 0.54, speed: 0.048, repeatU: 2.8 },
    { startAngle: Math.PI * 1.05, turns: 1.45, rStart: 4.7, rEnd: 25.0, widthStart: 2.1, widthEnd: 7.0, yOffset: 0.14, yWaveAmp: 0.25, opacity: 0.58, speed: 0.052, repeatU: 3.2 },
    { startAngle: Math.PI * 1.56, turns: 1.32, rStart: 5.2, rEnd: 21.5, widthStart: 1.8, widthEnd: 5.6, yOffset: -0.06, yWaveAmp: 0.3, opacity: 0.46, speed: 0.062, repeatU: 2.6 }
  ];

  const spiralMeshes = [];
  for (const cfg of spiralConfigs) {
    const geom = buildSpiralRibbonGeometry(cfg);
    const mesh = new THREE.Mesh(
      geom,
      makeRibbonMaterial(textures.denseTapestry, {
        scrollSpeed: cfg.speed,
        repeatU: cfg.repeatU,
        opacity: cfg.opacity,
        borderGlow: 0.14,
        tint: new THREE.Color('#dcb678')
      })
    );
    mesh.renderOrder = 2;
    innerGroup.add(mesh);
    spiralMeshes.push({ mesh, rotSpeed: cfg.speed * 0.45 });
  }

  // 3. Mid-Disk Continuous Annular Equation Bands (bridges raymarched inner core to outer ribbons)
  const midBand1 = new THREE.Mesh(
    buildAnnularRibbonGeometry({ rInner: 5.6, rOuter: 11.4, segments: 180, rings: 5, yOffset: 0.0, waveAmp: 0.08, waveFreq: 2 }),
    makeRibbonMaterial(textures.denseTapestry, {
      scrollSpeed: 0.075,
      repeatU: 2.0,
      opacity: 0.66,
      borderGlow: 0.0,
      tint: new THREE.Color('#edd09c')
    })
  );
  midBand1.renderOrder = 2;
  innerGroup.add(midBand1);

  const midBand2 = new THREE.Mesh(
    buildAnnularRibbonGeometry({ rInner: 10.2, rOuter: 15.8, segments: 200, rings: 5, yOffset: -0.16, yTilt: 0.22, waveAmp: 0.14, waveFreq: 3 }),
    makeRibbonMaterial(textures.denseTapestry, {
      scrollSpeed: 0.044,
      repeatU: 3.0,
      opacity: 0.52,
      borderGlow: 0.12,
      tint: new THREE.Color('#d2ab6e')
    })
  );
  midBand2.renderOrder = 2;
  innerGroup.add(midBand2);

  // Far whisper-faint outer halo band for grand top-down framing
  const farBand = new THREE.Mesh(
    buildAnnularRibbonGeometry({ rInner: 24.5, rOuter: 31.5, segments: 200, rings: 4, yOffset: 0.25, waveAmp: 0.35, waveFreq: 2 }),
    makeRibbonMaterial(textures.denseTapestry, {
      scrollSpeed: 0.015,
      repeatU: 5.0,
      opacity: 0.24,
      borderGlow: 0.08,
      tint: new THREE.Color('#9e7c4c')
    })
  );
  farBand.renderOrder = 2;
  outerHeroGroup.add(farBand);

  // 4. Crisp Floating 3D Equation Sprites
  const sprites = buildFloatingEquationSprites(textures.spriteAtlas, sharedUniforms);
  innerGroup.add(sprites);

  return {
    rootGroup,
    innerGroup,
    outerHeroGroup,
    sharedUniforms,
    update(dt, elapsed, speed, bhPos) {
      sharedUniforms.uTime.value = elapsed;
      sharedUniforms.uSpeed.value = speed;
      sharedUniforms.uBhPos.value.copy(bhPos);

      // Gentle physical rotation of spiral arms for organic swirling motion
      for (const s of spiralMeshes) {
        s.mesh.rotation.y -= dt * speed * s.rotSpeed;
      }

      // Inner disk follows the dragged black hole core tightly; outer hero band follows gently
      // (recreating the exhilarating elastic gravitational drag seen in the reference video!)
      const invRootQuat = rootGroup.quaternion.clone().invert();
      const localBhOffset = bhPos.clone().applyQuaternion(invRootQuat);
      innerGroup.position.copy(localBhOffset);
      outerHeroGroup.position.copy(localBhOffset).multiplyScalar(0.22);
    }
  };
}
