<div align="center">

# Gargantua — Singularity of Equations

**An interactive 3D WebGL / Three.js black hole experience featuring real-time Schwarzschild gravitational lensing, 50 multi-directional dynamic equation ribbons, tactile touch ripples, and proximity spacetime shattering.**

**English** | [简体中文](./README.zh-CN.md)

[![Live Demo](https://img.shields.io/badge/Live_Demo-blackhole.jhw233.online-f0cd8a?style=for-the-badge)](https://blackhole.jhw233.online/)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL2-111111?style=for-the-badge&logo=threedotjs)](https://threejs.org/)
[![Vite](https://img.shields.io/badge/Vite-6.x-646cff?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev/)

</div>

---

## Live Demo

Experience it directly in your browser (desktop & mobile supported):

👉 **https://blackhole.jhw233.online/**

---

## Highlights

- **Real-Time Schwarzschild Gravitational Lensing Core**
  - Custom GLSL null-geodesic raymarching shader ($\frac{d^2\mathbf{r}}{d\lambda^2} = -\frac{3}{2} R_s h^2 \frac{\mathbf{r}}{|\mathbf{r}|^5}$) producing a pure obsidian event horizon shadow, razor-sharp golden-white photon ring, relativistic Doppler beaming, and gravitationally lensed upper/lower arches.
- **Procedural LaTeX-Style Formula Engine**
  - Zero-dependency high-DPI Canvas 2D mathematical typesetter generating 4K anisotropic textures of 42 physics, mathematics, and chemistry equations (Einstein field equations, Stokes' theorem, Schrödinger equation, Maxwell's equations, wave equation, Gibbs free energy, Bayes' theorem, Euler's identity, and more) with true fractions, integrals, roots, Greek symbols, and sub/superscripts.
- **50 Multi-Directional Dynamic 3D Vertical Ribbons**
  - **2 Master Hero Ribbons**: Long 1.6-turn sweeping 4K encyclopedic curtains with scientific coordinate ruling ticks, ghost watermarks, dense micro-lanes, and incandescent marquee equations.
  - **48 Supporting Medium & Slender Streams**: Asymmetrically distributed across all 3D spherical inclinations with mixed clockwise/counter-clockwise rotation, live 3D gyroscopic precession, nutation, and GPU silk-wave undulation — paired with 380 infalling 3D equation sprites.
- **Tactile Ribbon Interactions**
  - Hover or swipe across any ribbon to physically part the silk in 3D, trigger localized incandescent glow flares, and resonate the entire ribbon trajectory.
  - Click any ribbon to emit an expanding 3D golden shockwave ripple across surrounding streams and floating formulas.
- **Proximity Spacetime Shattering**
  - Zooming close toward the event horizon progressively fractures spacetime into displaced Voronoi crystalline shards with gravitational chromatic dispersion, tidal ribbon disintegration, relativistic FOV widening, and micro-tremor.

---

## Controls

| Interaction | Effect |
| --- | --- |
| **Hover / Swipe on Ribbons** | 3D silk deflection, localized golden flare & whole-ribbon resonance |
| **Click / Tap on Ribbons** | Emit an expanding 3D golden shockwave ripple |
| **Drag Empty Space** | 360° 3D orbital camera rotation |
| **Grab Black Hole Core / Right-Drag / Shift+Drag** | Shift singularity position with real-time lensing & elastic spring-back |
| **Scroll / Pinch Zoom** | Zoom in closely to trigger proximity spacetime shattering (`TIDAL SHEAR`) |
| **`( EDGE VIEW )` / `( TOP VIEW )` or `1` / `2`** | Smoothly switch between cinematic Gargantua and overhead vortex views |
| **`( CONTROLS )`** | Adjust Orbital Velocity, Gravitational Lensing, Photon Bloom & Tidal Shatter |
| **`Space` / `R`** | Pause / Reset all parameters |

---

## Quick Start

### Windows One-Click Launch
Double-click [`start.bat`](./start.bat) — it checks Node.js, automatically runs `npm install` if needed, starts the Vite dev server, and opens your browser.

### Manual Setup
```bash
git clone https://github.com/jhw66/equation-black-hole.git
cd equation-black-hole
npm install
npm run dev
```

Open `http://127.0.0.1:5173/` in your browser.

### Production Build
```bash
npm run build
npm run preview
```

---

## Project Structure

```text
├── index.html                      # Minimalist HUD & viewport container
├── start.bat                       # Windows one-click launch script
├── vite.config.js                  # Vite configuration
└── src/
    ├── main.js                     # Three.js scene, EffectComposer, camera & ray interaction
    ├── equations/
    │   ├── mathRenderer.js         # Procedural LaTeX-style AST math typesetter (42 equations)
    │   └── textures.js             # 4K master hero, tapestry, inner disk & sprite atlas generators
    ├── shaders/
    │   ├── blackHoleShader.js      # Full-screen Schwarzschild geodesic raymarching shader
    │   └── shatterPass.js          # Proximity Voronoi spacetime shattering post-processing pass
    ├── scene/
    │   ├── equationDisk.js         # 50 dynamic 3D vertical ribbons + 380 infalling sprites
    │   └── starfield.js            # 3,400 twinkling deep-space stars
    └── styles/
        └── main.css                # Minimalist editorial cosmic UI styling
```
