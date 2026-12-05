import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { generateAllEquationTextures } from './equations/textures.js';
import { createBlackHoleCore } from './shaders/blackHoleShader.js';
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

const camera = new THREE.PerspectiveCamera(
  48,
  window.innerWidth / window.innerHeight,
  0.1,
  600
);

// Post-processing pipeline (velvety Interstellar-style photon bloom)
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

// 3. 3D Layered Equation Disk, Spiral Arms & Floating Sprites (renderOrder 2-3)
const equationDisk = createEquationDiskSystem(textures);
scene.add(equationDisk.rootGroup);

// ============================================================================
// Camera Presets & Interactive Controls State
// ============================================================================
const PRESETS = {
  edge: {
    azimuth: 0.08,
    elevation: 0.24, // ~14 deg above tilted disk plane -> crisp dark shadow + sweeping foreground hero ribbon
    distance: 27.2,
    lookOffset: new THREE.Vector3(1.15, -0.35, 0)
  },
  top: {
    azimuth: 0.35,
    elevation: 1.24, // ~71 deg steep overhead spiral vortex (matches frame_09)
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
  paused: false,
  simTime: 0
};

// ============================================================================
// Pointer Interaction: Orbit Camera + Grab-and-Drag Black Hole Core + Zoom
// ============================================================================
let dragMode = 'none'; // 'none' | 'orbit' | 'core'
let lastX = 0;
let lastY = 0;
let activePointers = new Map();
let lastPinchDist = 0;

function getBhScreenPos() {
  const projected = state.bhPos.clone().project(camera);
  return {
    x: (projected.x * 0.5 + 0.5) * window.innerWidth,
    y: (-projected.y * 0.5 + 0.5) * window.innerHeight,
    z: projected.z
  };
}

function isPointerOverCore(clientX, clientY) {
  const center = getBhScreenPos();
  if (center.z > 1) return false;
  // Approximate apparent pixel radius of the event horizon shadow
  const distToCam = camera.position.distanceTo(state.bhPos);
  const shadowWorldR = blackHole.uniforms.uRs.value * 2.65;
  const vFovRad = THREE.MathUtils.degToRad(camera.fov);
  const worldHeightAtBh = 2 * Math.tan(vFovRad * 0.5) * Math.max(1, distToCam);
  const pixelRadius = (shadowWorldR / worldHeightAtBh) * window.innerHeight * 1.18;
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

  if (e.button === 2 || e.shiftKey || isPointerOverCore(e.clientX, e.clientY)) {
    dragMode = 'core';
    canvas.classList.remove('cursor-grab');
    canvas.classList.add('cursor-grabbing');
  } else {
    dragMode = 'orbit';
    canvas.classList.add('cursor-orbiting');
  }
});

canvas.addEventListener('pointermove', (e) => {
  state.mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
  state.mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;

  if (activePointers.has(e.pointerId)) {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  if (dragMode === 'pinch' && activePointers.size === 2) {
    const pts = [...activePointers.values()];
    const pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const delta = lastPinchDist - pinchDist;
    state.targetDistance = THREE.MathUtils.clamp(state.targetDistance + delta * 0.06, 12.5, 45);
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

    // Move black hole parallel to camera view plane
    const distToCam = camera.position.distanceTo(state.bhPos);
    const vFovRad = THREE.MathUtils.degToRad(camera.fov);
    const worldPerPx = (2 * Math.tan(vFovRad * 0.5) * distToCam) / window.innerHeight;

    const camRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const camUp = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);

    state.targetBhPos.addScaledVector(camRight, dx * worldPerPx);
    state.targetBhPos.addScaledVector(camUp, -dy * worldPerPx);

    // Clamp max drag excursion so the black hole stays framed
    if (state.targetBhPos.length() > 10.5) {
      state.targetBhPos.setLength(10.5);
    }
  } else {
    // Update hover cursor hint when hovering over the event horizon
    if (isPointerOverCore(e.clientX, e.clientY)) {
      canvas.classList.add('cursor-grab');
    } else {
      canvas.classList.remove('cursor-grab');
    }
  }
});

function endPointer(e) {
  activePointers.delete(e.pointerId);
  if (activePointers.size === 0) {
    if (dragMode === 'core') {
      // Smooth elastic spring return to center after dragging core (matches reference video)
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
    state.targetDistance = THREE.MathUtils.clamp(
      state.targetDistance + e.deltaY * 0.015,
      12.5,
      46.0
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
const valSpeed = document.getElementById('val-speed');
const valLensing = document.getElementById('val-lensing');
const valBloom = document.getElementById('val-bloom');
const telemetryAngles = document.getElementById('telemetry-angles');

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
  bloomPass.strength = 0.32;
  sliderSpeed.value = '1.0';
  sliderLensing.value = '1.0';
  sliderBloom.value = '0.32';
  valSpeed.textContent = '1.00×';
  valLensing.textContent = '1.00';
  valBloom.textContent = '0.32';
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

// Keyboard shortcuts (Space: pause, 1: Edge view, 2: Top view, R: Reset)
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

function updateCamera(dt) {
  const damp = 1.0 - Math.exp(-dt * 6.0);
  const coreDamp = 1.0 - Math.exp(-dt * (dragMode === 'core' ? 14.0 : 5.2));

  state.azimuth += (state.targetAzimuth - state.azimuth) * damp;
  state.elevation += (state.targetElevation - state.elevation) * damp;
  state.distance += (state.targetDistance - state.distance) * damp;
  state.lookOffset.lerp(state.targetLookOffset, damp);
  state.bhPos.lerp(state.targetBhPos, coreDamp);

  // Subtle ambient hover parallax
  const targetPx = dragMode === 'none' ? state.mouseNdc.x * 0.032 : 0;
  const targetPy = dragMode === 'none' ? state.mouseNdc.y * 0.024 : 0;
  state.parallax.x += (targetPx - state.parallax.x) * (1.0 - Math.exp(-dt * 4.0));
  state.parallax.y += (targetPy - state.parallax.y) * (1.0 - Math.exp(-dt * 4.0));

  const az = state.azimuth + state.parallax.x;
  const el = THREE.MathUtils.clamp(state.elevation + state.parallax.y, -1.42, 1.46);

  // Compute camera position in disk-local spherical coordinates, then transform by disk tilt
  const cosEl = Math.cos(el);
  const localCam = new THREE.Vector3(
    state.distance * cosEl * Math.sin(az),
    state.distance * Math.sin(el),
    state.distance * cosEl * Math.cos(az)
  );
  localCam.applyQuaternion(equationDisk.rootGroup.quaternion);

  camera.position.copy(localCam);
  targetLookAt.copy(state.lookOffset);
  camera.lookAt(targetLookAt);
  camera.updateMatrixWorld();

  // Update telemetry readout
  const thetaDeg = Math.round(THREE.MathUtils.radToDeg(state.elevation));
  const phiDeg = ((Math.round(THREE.MathUtils.radToDeg(state.azimuth)) % 360) + 360) % 360;
  telemetryAngles.textContent = `θ ${String(thetaDeg).padStart(2, '0')}° · φ ${String(phiDeg).padStart(3, '0')}°`;
}

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05);
  if (!state.paused) {
    state.simTime += dt;
  }

  updateCamera(dt);

  // Update starfield twinkle & ultra-subtle drift
  starfield.uniforms.uTime.value = state.simTime;
  starfield.points.rotation.y = state.simTime * 0.0025;

  // Update 3D equation ribbons, spirals & sprites
  equationDisk.update(dt, state.simTime, state.paused ? 0 : state.speed, state.bhPos);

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

  composer.render();
}

animate();
