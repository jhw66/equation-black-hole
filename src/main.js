import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { generateAllEquationTextures } from './equations/textures.js';
import { createBlackHoleCore } from './shaders/blackHoleShader.js';
import { createShatterPass } from './shaders/shatterPass.js';
import { createStarfield } from './scene/starfield.js';
import { createEquationDiskSystem } from './scene/equationDisk.js';

// ============================================================================
// Renderer & Scene Setup
// ============================================================================
const canvas = document.getElementById('scene-canvas');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance'
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.98;

const scene = new THREE.Scene();

const BASE_FOV = 48;
const camera = new THREE.PerspectiveCamera(
  BASE_FOV,
  window.innerWidth / window.innerHeight,
  0.1,
  600
);

// Post-processing pipeline: Render -> Tight Photon Bloom -> Proximity Spacetime Shatter -> Output
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.32, // tight velvety bloom strength (keeps space & shadow obsidian black)
  0.35, // crisp focused radius
  0.82  // high threshold so only incandescent photon ring & hot highlights glow
);
composer.addPass(bloomPass);

const shatterPass = createShatterPass();
shatterPass.uniforms.uAspect.value = window.innerWidth / window.innerHeight;
composer.addPass(shatterPass);

const outputPass = new OutputPass();
composer.addPass(outputPass);

// ============================================================================
// Procedural Equation Textures & 3D Scene Assembly
// ============================================================================
const textures = generateAllEquationTextures(renderer);

// 1. Deep space starfield (renderOrder 0)
const starfield = createStarfield(3400);
scene.add(starfield.points);

// 2. Raymarched Schwarzschild Black Hole Core (renderOrder 1)
const blackHole = createBlackHoleCore(textures.innerDisk);
scene.add(blackHole.mesh);

// 3. 3D Infalling Tidal Spiral Equation Streams & Sprites (renderOrder 2-3)
const equationDisk = createEquationDiskSystem(textures);
scene.add(equationDisk.rootGroup);

// ============================================================================
// Camera Presets & Interactive Controls State
// ============================================================================
const MIN_ZOOM_DIST = 7.4;
const MAX_ZOOM_DIST = 46.0;
const SHATTER_START_DIST = 21.5; // shattering begins gently below 21.5 units, peaks near ~8 units

const PRESETS = {
  edge: {
    azimuth: 0.08,
    elevation: 0.24, // ~14 deg above tilted disk plane -> crisp dark shadow + sweeping foreground infall stream
    distance: 27.2,
    lookOffset: new THREE.Vector3(1.15, -0.35, 0)
  },
  top: {
    azimuth: 0.35,
    elevation: 1.24, // ~71 deg steep overhead spiral infall vortex
    distance: 28.5,
    lookOffset: new THREE.Vector3(0, 0, 0)
  }
};

const state = {
  azimuth: PRESETS.edge.azimuth,
  targetAzimuth: PRESETS.edge.azimuth,
  elevation: PRESETS.edge.elevation,
  targetElevation: PRESETS.edge.elevation,
  distance: PRESETS.edge.distance,
  targetDistance: PRESETS.edge.distance,
  lookOffset: PRESETS.edge.lookOffset.clone(),
  targetLookOffset: PRESETS.edge.lookOffset.clone(),

  // Draggable Black Hole core position (elastic spring-back like reference video)
  bhPos: new THREE.Vector3(0, 0, 0),
  targetBhPos: new THREE.Vector3(0, 0, 0),

  // Gentle cursor parallax
  mouseNdc: new THREE.Vector2(0, 0),
  parallax: new THREE.Vector2(0, 0),

  // Simulation parameters
  speed: 1.0,
  lensing: 1.0,
  shatter: 1.0,
  proximity: 0.0, // computed smoothly from camera distance to black hole
  paused: false,
  simTime: 0
};

// ============================================================================
// Pointer Interaction: Orbit Camera + Grab-and-Drag Black Hole Core + Zoom
// ============================================================================
let dragMode = 'none'; // 'none' | 'orbit' | 'core' | 'pinch'
let lastX = 0;
let lastY = 0;
let downX = 0;
let downY = 0;
let downTime = 0;
const activePointers = new Map();
let lastPinchDist = 0;

// 3D Pointer Ray + Swipe Velocity + Throttled Ribbon Raycaster for tactile ribbon touch reactions!
const raycaster = new THREE.Raycaster();
const interaction = {
  pointerInside: false,
  hoverStrength: 0,
  rayOrigin: new THREE.Vector3(),
  rayDir: new THREE.Vector3(0, 0, -1),
  pointerVel: new THREE.Vector3(),
  lastHitWorld: new THREE.Vector3(),
  hasLastHit: false,
  hoveredStreamIndex: -1,
  lastRaycastMs: 0
};
const _tempVel = new THREE.Vector3();
const _tempPlanePt = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();

function getBhScreenPos() {
  const projected = state.bhPos.clone().project(camera);
  return {
    x: (projected.x * 0.5 + 0.5) * window.innerWidth,
    y: (-projected.y * 0.5 + 0.5) * window.innerHeight,
    uvX: projected.x * 0.5 + 0.5,
    uvY: projected.y * 0.5 + 0.5,
    z: projected.z
  };
}

function isPointerOverCore(clientX, clientY) {
  const center = getBhScreenPos();
  if (center.z > 1) return false;
  const distToCam = camera.position.distanceTo(state.bhPos);
  const shadowWorldR = blackHole.uniforms.uRs.value * 2.65;
  const vFovRad = THREE.MathUtils.degToRad(camera.fov);
  const worldHeightAtBh = 2 * Math.tan(vFovRad * 0.5) * Math.max(1, distToCam);
  const pixelRadius = (shadowWorldR / worldHeightAtBh) * window.innerHeight * 1.15;
  const dx = clientX - center.x;
  const dy = clientY - center.y;
  return dx * dx + dy * dy <= pixelRadius * pixelRadius;
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 2) {
    const pts = [...activePointers.values()];
    lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    dragMode = 'pinch';
    return;
  }

  lastX = e.clientX;
  lastY = e.clientY;
  downX = e.clientX;
  downY = e.clientY;
  downTime = performance.now();
  interaction.pointerInside = true;

  if (e.button === 2 || e.shiftKey || isPointerOverCore(e.clientX, e.clientY)) {
    dragMode = 'core';
    canvas.classList.remove('cursor-grab', 'cursor-ribbon');
    canvas.classList.add('cursor-grabbing');
  } else {
    dragMode = 'orbit';
    canvas.classList.remove('cursor-ribbon');
    canvas.classList.add('cursor-orbiting');
  }
});

canvas.addEventListener('pointermove', (e) => {
  const prevDx = e.clientX - lastX;
  const prevDy = e.clientY - lastY;

  state.mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
  state.mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
  interaction.pointerInside = true;

  // Compute smooth 3D world-space swipe velocity vector for silk ribbon wake deflection
  if (dragMode === 'none') {
    _camRight.setFromMatrixColumn(camera.matrixWorld, 0);
    _camUp.setFromMatrixColumn(camera.matrixWorld, 1);
    const velScale = Math.min(2.2, Math.hypot(prevDx, prevDy) * 0.045);
    if (velScale > 0.01) {
      const invLen = 1 / Math.max(1, Math.hypot(prevDx, prevDy));
      _tempVel
        .set(0, 0, 0)
        .addScaledVector(_camRight, prevDx * invLen * velScale)
        .addScaledVector(_camUp, -prevDy * invLen * velScale);
      interaction.pointerVel.lerp(_tempVel, 0.45);
    }
    lastX = e.clientX;
    lastY = e.clientY;
  }

  if (activePointers.has(e.pointerId)) {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  if (dragMode === 'pinch' && activePointers.size === 2) {
    const pts = [...activePointers.values()];
    const pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const delta = lastPinchDist - pinchDist;
    state.targetDistance = THREE.MathUtils.clamp(
      state.targetDistance + delta * 0.055,
      MIN_ZOOM_DIST,
      MAX_ZOOM_DIST
    );
    lastPinchDist = pinchDist;
    return;
  }

  if (dragMode === 'orbit') {
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    state.targetAzimuth -= dx * 0.0055;
    state.targetElevation = THREE.MathUtils.clamp(
      state.targetElevation + dy * 0.0052,
      -1.36,
      1.42
    );
    clearActivePresetHighlight();
  } else if (dragMode === 'core') {
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    const distToCam = camera.position.distanceTo(state.bhPos);
    const vFovRad = THREE.MathUtils.degToRad(camera.fov);
    const worldPerPx = (2 * Math.tan(vFovRad * 0.5) * distToCam) / window.innerHeight;

    const camRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const camUp = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);

    state.targetBhPos.addScaledVector(camRight, dx * worldPerPx);
    state.targetBhPos.addScaledVector(camUp, -dy * worldPerPx);

    if (state.targetBhPos.length() > 10.5) {
      state.targetBhPos.setLength(10.5);
    }
  } else {
    if (isPointerOverCore(e.clientX, e.clientY)) {
      canvas.classList.add('cursor-grab');
      canvas.classList.remove('cursor-ribbon');
    } else {
      canvas.classList.remove('cursor-grab');
    }
  }
});

canvas.addEventListener('pointerleave', () => {
  interaction.pointerInside = false;
  interaction.hoveredStreamIndex = -1;
  equationDisk.setHoveredStream(-1);
  canvas.classList.remove('cursor-grab', 'cursor-ribbon');
});

function endPointer(e) {
  const movedDist = Math.hypot(e.clientX - downX, e.clientY - downY);
  const elapsedMs = performance.now() - downTime;

  // Short click / tap on any ribbon triggers a blazing 3D golden shockwave ripple!
  if (dragMode === 'orbit' && movedDist < 7 && elapsedMs < 380) {
    raycaster.setFromCamera(state.mouseNdc, camera);
    const hits = raycaster.intersectObjects(equationDisk.interactableMeshes, false);
    if (hits.length > 0) {
      const hit = hits[0];
      const idx = hit.object.userData.streamIndex ?? -1;
      equationDisk.triggerRippleAt(hit.point, idx);
    } else {
      // Even clicking near a ribbon sends a gentle shockwave into the nearest orbital depth
      _tempPlanePt.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, state.distance * 0.72);
      equationDisk.triggerRippleAt(_tempPlanePt, -1);
    }
  }

  activePointers.delete(e.pointerId);
  if (activePointers.size === 0) {
    if (dragMode === 'core') {
      state.targetBhPos.set(0, 0, 0);
    }
    dragMode = 'none';
    canvas.classList.remove('cursor-grabbing', 'cursor-orbiting');
  }
}

canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    // Smooth logarithmic-feel zoom so approaching close to the event horizon is finely controllable
    const zoomStep = e.deltaY * (0.006 + 0.00045 * state.targetDistance);
    state.targetDistance = THREE.MathUtils.clamp(
      state.targetDistance + zoomStep,
      MIN_ZOOM_DIST,
      MAX_ZOOM_DIST
    );
  },
  { passive: false }
);

// ============================================================================
// HUD Controls Wiring
// ============================================================================
const btnEdge = document.getElementById('btn-edge');
const btnTop = document.getElementById('btn-top');
const btnControls = document.getElementById('btn-controls');
const controlDrawer = document.getElementById('control-drawer');
const btnPause = document.getElementById('btn-pause');
const btnReset = document.getElementById('btn-reset');
const sliderSpeed = document.getElementById('slider-speed');
const sliderLensing = document.getElementById('slider-lensing');
const sliderBloom = document.getElementById('slider-bloom');
const sliderShatter = document.getElementById('slider-shatter');
const valSpeed = document.getElementById('val-speed');
const valLensing = document.getElementById('val-lensing');
const valBloom = document.getElementById('val-bloom');
const valShatter = document.getElementById('val-shatter');
const telemetryAngles = document.getElementById('telemetry-angles');
const telemetryTidal = document.getElementById('telemetry-tidal');

function clearActivePresetHighlight() {
  btnEdge.classList.remove('active');
  btnTop.classList.remove('active');
}

function applyPreset(name) {
  const p = PRESETS[name];
  state.targetAzimuth = p.azimuth;
  state.targetElevation = p.elevation;
  state.targetDistance = p.distance;
  state.targetLookOffset.copy(p.lookOffset);
  state.targetBhPos.set(0, 0, 0);
  btnEdge.classList.toggle('active', name === 'edge');
  btnTop.classList.toggle('active', name === 'top');
}

btnEdge.addEventListener('click', () => applyPreset('edge'));
btnTop.addEventListener('click', () => applyPreset('top'));

btnControls.addEventListener('click', () => {
  const isOpen = controlDrawer.classList.toggle('open');
  btnControls.classList.toggle('active', isOpen);
  btnControls.setAttribute('aria-expanded', String(isOpen));
  controlDrawer.setAttribute('aria-hidden', String(!isOpen));
});

btnPause.addEventListener('click', () => {
  state.paused = !state.paused;
  btnPause.textContent = state.paused ? 'PLAY' : 'PAUSE';
});

btnReset.addEventListener('click', () => {
  applyPreset('edge');
  state.speed = 1.0;
  state.lensing = 1.0;
  state.shatter = 1.0;
  bloomPass.strength = 0.32;
  sliderSpeed.value = '1.0';
  sliderLensing.value = '1.0';
  sliderBloom.value = '0.32';
  sliderShatter.value = '1.0';
  valSpeed.textContent = '1.00×';
  valLensing.textContent = '1.00';
  valBloom.textContent = '0.32';
  valShatter.textContent = '1.00';
  if (state.paused) {
    state.paused = false;
    btnPause.textContent = 'PAUSE';
  }
});

sliderSpeed.addEventListener('input', (e) => {
  state.speed = parseFloat(e.target.value);
  valSpeed.textContent = `${state.speed.toFixed(2)}×`;
});

sliderLensing.addEventListener('input', (e) => {
  state.lensing = parseFloat(e.target.value);
  valLensing.textContent = state.lensing.toFixed(2);
});

sliderBloom.addEventListener('input', (e) => {
  bloomPass.strength = parseFloat(e.target.value);
  valBloom.textContent = bloomPass.strength.toFixed(2);
});

sliderShatter.addEventListener('input', (e) => {
  state.shatter = parseFloat(e.target.value);
  valShatter.textContent = state.shatter.toFixed(2);
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    btnPause.click();
  } else if (e.key === '1') {
    applyPreset('edge');
  } else if (e.key === '2') {
    applyPreset('top');
  } else if (e.key === 'r' || e.key === 'R') {
    btnReset.click();
  }
});

// ============================================================================
// Resize Handling
// ============================================================================
window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloomPass.setSize(w, h);
  shatterPass.uniforms.uAspect.value = w / h;
  starfield.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
});

// ============================================================================
// Animation Loop
// ============================================================================
const clock = new THREE.Clock();
const diskRotationMat3 = new THREE.Matrix3();
const invDiskMat3 = new THREE.Matrix3();
const diskQuatMat4 = new THREE.Matrix4();
const targetLookAt = new THREE.Vector3();

function smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function updateCamera(dt) {
  const damp = 1.0 - Math.exp(-dt * 6.0);
  const coreDamp = 1.0 - Math.exp(-dt * (dragMode === 'core' ? 14.0 : 5.2));

  state.azimuth += (state.targetAzimuth - state.azimuth) * damp;
  state.elevation += (state.targetElevation - state.elevation) * damp;
  state.distance += (state.targetDistance - state.distance) * damp;
  state.lookOffset.lerp(state.targetLookOffset, damp);
  state.bhPos.lerp(state.targetBhPos, coreDamp);

  // Compute proximity intensity (0 = far/normal, 1 = plunging right into the tidal horizon!)
  const prox = smoothstep(SHATTER_START_DIST, MIN_ZOOM_DIST + 0.6, state.distance);
  state.proximity = prox;

  // Dynamic relativistic FOV widening as camera plunges toward the singularity (48 deg -> 66 deg)
  const targetFov = BASE_FOV + prox * prox * 18.0 * Math.min(state.shatter, 1.2);
  if (Math.abs(camera.fov - targetFov) > 0.02) {
    camera.fov = targetFov;
    camera.updateProjectionMatrix();
  }

  // Subtle ambient hover parallax
  const targetPx = dragMode === 'none' ? state.mouseNdc.x * 0.032 : 0;
  const targetPy = dragMode === 'none' ? state.mouseNdc.y * 0.024 : 0;
  state.parallax.x += (targetPx - state.parallax.x) * (1.0 - Math.exp(-dt * 4.0));
  state.parallax.y += (targetPy - state.parallax.y) * (1.0 - Math.exp(-dt * 4.0));

  const az = state.azimuth + state.parallax.x;
  const el = THREE.MathUtils.clamp(state.elevation + state.parallax.y, -1.42, 1.46);

  // Camera position in disk-local spherical coordinates transformed by disk tilt
  const cosEl = Math.cos(el);
  const localCam = new THREE.Vector3(
    state.distance * cosEl * Math.sin(az),
    state.distance * Math.sin(el),
    state.distance * cosEl * Math.cos(az)
  );
  localCam.applyQuaternion(equationDisk.rootGroup.quaternion);

  // Center lookOffset smoothly toward black hole core when zooming in close
  const closeCenterWeight = 1.0 - prox * 0.85;
  targetLookAt.copy(state.lookOffset).multiplyScalar(closeCenterWeight);

  // Visceral high-frequency tidal micro-tremor when plunging close to the black hole!
  const tremorAmp = Math.pow(prox, 2.2) * 0.14 * state.shatter;
  if (tremorAmp > 0.0005 && !state.paused) {
    const t = state.simTime;
    const shakeX = (Math.sin(t * 47.3) * 0.6 + Math.sin(t * 83.1) * 0.4) * tremorAmp;
    const shakeY = (Math.cos(t * 53.7) * 0.6 + Math.sin(t * 97.4) * 0.4) * tremorAmp;
    localCam.x += shakeX;
    localCam.y += shakeY;
    targetLookAt.x += shakeX * 0.45;
    targetLookAt.y += shakeY * 0.45;
  }

  camera.position.copy(localCam);
  camera.lookAt(targetLookAt);
  camera.updateMatrixWorld();

  // Update HUD telemetry readouts
  const thetaDeg = Math.round(THREE.MathUtils.radToDeg(state.elevation));
  const phiDeg = ((Math.round(THREE.MathUtils.radToDeg(state.azimuth)) % 360) + 360) % 360;
  telemetryAngles.textContent = `θ ${String(thetaDeg).padStart(2, '0')}° · φ ${String(phiDeg).padStart(3, '0')}°`;

  const tidalPct = Math.round(prox * Math.min(state.shatter, 1.0) * 100);
  telemetryTidal.textContent = `TIDAL SHEAR ${tidalPct}%`;
  telemetryTidal.classList.toggle('critical', tidalPct >= 35);
}

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05);
  if (!state.paused) {
    state.simTime += dt;
  }

  updateCamera(dt);

  // Update 3D pointer ray, smooth hover strength, swipe wake decay & throttled ribbon focus pick
  raycaster.setFromCamera(state.mouseNdc, camera);
  interaction.rayOrigin.copy(raycaster.ray.origin);
  interaction.rayDir.copy(raycaster.ray.direction);

  const wantHover = interaction.pointerInside && dragMode === 'none' ? 1.0 : 0.0;
  interaction.hoverStrength += (wantHover - interaction.hoverStrength) * (1.0 - Math.exp(-dt * 10.0));
  interaction.pointerVel.multiplyScalar(Math.exp(-dt * 7.5));

  const nowMs = performance.now();
  if (interaction.pointerInside && dragMode === 'none' && nowMs - interaction.lastRaycastMs > 36) {
    interaction.lastRaycastMs = nowMs;
    const hits = raycaster.intersectObjects(equationDisk.interactableMeshes, false);
    const hitIdx = hits.length > 0 ? (hits[0].object.userData.streamIndex ?? -1) : -1;
    if (hitIdx !== interaction.hoveredStreamIndex) {
      interaction.hoveredStreamIndex = hitIdx;
      equationDisk.setHoveredStream(hitIdx);
    }
    if (!canvas.classList.contains('cursor-grab')) {
      canvas.classList.toggle('cursor-ribbon', hitIdx >= 0);
    }
  } else if (dragMode !== 'none' && interaction.hoveredStreamIndex !== -1) {
    interaction.hoveredStreamIndex = -1;
    equationDisk.setHoveredStream(-1);
  }

  // Update starfield twinkle & ultra-subtle drift
  starfield.uniforms.uTime.value = state.simTime;
  starfield.points.rotation.y = state.simTime * 0.0025;

  // Update 3D infalling spiral equation streams & sprites (with proximity shattering + touch reactions!)
  equationDisk.update(
    dt,
    state.simTime,
    state.paused ? 0 : state.speed,
    state.bhPos,
    state.proximity,
    state.shatter,
    interaction
  );

  // Sync raymarched Schwarzschild black hole uniforms with camera & disk tilt
  diskQuatMat4.makeRotationFromQuaternion(equationDisk.rootGroup.quaternion);
  diskRotationMat3.setFromMatrix4(diskQuatMat4);
  invDiskMat3.copy(diskRotationMat3).invert();

  const bhU = blackHole.uniforms;
  bhU.uInvProjectionMatrix.value.copy(camera.projectionMatrixInverse);
  bhU.uCameraWorldMatrix.value.copy(camera.matrixWorld);
  bhU.uCameraPos.value.copy(camera.position);
  bhU.uBhPos.value.copy(state.bhPos);
  bhU.uInvDiskMatrix.value.copy(invDiskMat3);
  bhU.uTime.value = state.simTime;
  bhU.uSpeed.value = state.speed;
  bhU.uLensing.value = state.lensing;

  // Sync proximity spacetime shatter post-processing uniforms
  const bhScreen = getBhScreenPos();
  shatterPass.uniforms.uTime.value = state.simTime;
  shatterPass.uniforms.uProximity.value = state.proximity;
  shatterPass.uniforms.uShatter.value = state.shatter;
  shatterPass.uniforms.uBhScreenPos.value.set(bhScreen.uvX, bhScreen.uvY);

  composer.render();
}

animate();
