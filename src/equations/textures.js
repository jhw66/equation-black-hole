import * as THREE from 'three';
import { EQUATION_LIBRARY, measureNode, drawNode } from './mathRenderer.js';

/**
 * Deterministic PRNG so the cosmic tapestry looks consistently curated.
 */
function createRng(seed = 421337) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeTexture(canvas, maxAnisotropy, wrapS = THREE.RepeatWrapping, wrapT = THREE.ClampToEdgeWrapping) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.anisotropy = Math.min(16, maxAnisotropy || 8);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Draws an equation with wrap-around tiling on X so annular strips have zero seams.
 */
function drawWrappedEquation(ctx, eq, x, y, size, canvasWidth, alpha, color, glowBlur = 0) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  if (glowBlur > 0) {
    ctx.shadowColor = color;
    ctx.shadowBlur = glowBlur;
  }
  drawNode(ctx, eq, x, y, size);
  const m = measureNode(ctx, eq, size);
  if (x + m.w > canvasWidth) {
    drawNode(ctx, eq, x - canvasWidth, y, size);
  }
  if (x < 0) {
    drawNode(ctx, eq, x + canvasWidth, y, size);
  }
  ctx.restore();
}

/**
 * 1. Hero Foreground Ribbon Texture (4096 x 768)
 * Crisp, bold, oversized marquee equations layered over dimmer smaller background equations,
 * matching the sweeping bottom-right foreground band from the reference video.
 */
function buildHeroRibbonTexture(maxAnisotropy) {
  const W = 4096;
  const H = 768;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rng = createRng(101);

  ctx.clearRect(0, 0, W, H);

  // Subtle background dust streaks along the ribbon
  for (let i = 0; i < 42; i++) {
    const y = rng() * H;
    const h = 1 + rng() * 2.5;
    const alpha = 0.03 + rng() * 0.06;
    ctx.fillStyle = `rgba(232, 200, 145, ${alpha})`;
    ctx.fillRect(0, y, W, h);
  }

  // Layer 1: Dense medium-small dimmer equations filling the depth of the ribbon
  const bgRows = 6;
  for (let r = 0; r < bgRows; r++) {
    let x = rng() * 140;
    const baseY = 95 + (r / (bgRows - 1)) * (H - 180);
    while (x < W - 40) {
      const eq = EQUATION_LIBRARY[Math.floor(rng() * EQUATION_LIBRARY.length)];
      const size = 24 + rng() * 20;
      const m = measureNode(ctx, eq, size);
      const jitterY = (rng() - 0.5) * 34;
      const alpha = 0.16 + rng() * 0.24;
      drawWrappedEquation(ctx, eq, x, baseY + jitterY, size, W, alpha, '#e5cc9c', 2);
      x += m.w + 48 + rng() * 110;
    }
  }

  // Layer 2: Large hero marquee equations (bold, iconic, ultra-readable in foreground!)
  const heroIndices = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  // Top hero lane
  let hx = 40;
  let hi = 0;
  while (hx < W - 180) {
    const eq = EQUATION_LIBRARY[heroIndices[hi % heroIndices.length]];
    hi++;
    const size = 76 + (hi % 3) * 14;
    const m = measureNode(ctx, eq, size);
    const y = 240 + ((hi % 2) === 0 ? -38 : 34);
    drawWrappedEquation(ctx, eq, hx, y, size, W, 0.94, '#fff6e2', 10);
    hx += m.w + 135;
  }

  // Bottom hero lane (offset phase)
  hx = 260;
  hi = 3;
  while (hx < W - 180) {
    const eq = EQUATION_LIBRARY[heroIndices[hi % heroIndices.length]];
    hi++;
    const size = 66 + (hi % 3) * 12;
    const m = measureNode(ctx, eq, size);
    const y = 550 + ((hi % 2) === 0 ? -30 : 28);
    drawWrappedEquation(ctx, eq, hx, y, size, W, 0.88, '#f6e2be', 8);
    hx += m.w + 150;
  }

  // Crisp subtle glowing outer hairline border along top edge (like the architectural arc in video)
  const edgeGrad = ctx.createLinearGradient(0, 0, 0, 18);
  edgeGrad.addColorStop(0, 'rgba(255, 244, 218, 0.0)');
  edgeGrad.addColorStop(0.28, 'rgba(255, 236, 198, 0.65)');
  edgeGrad.addColorStop(0.45, 'rgba(255, 224, 170, 0.22)');
  edgeGrad.addColorStop(1, 'rgba(255, 224, 170, 0.0)');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 4, W, 18);

  return makeTexture(canvas, maxAnisotropy);
}

/**
 * 2. Dense Spiral Tapestry Texture (4096 x 1024)
 * Multi-scale equations & glowing orbital filaments for the main swirling spiral ribbons.
 */
function buildDenseTapestryTexture(maxAnisotropy) {
  const W = 4096;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rng = createRng(202);

  ctx.clearRect(0, 0, W, H);

  // Fine luminous orbital flow lines
  for (let i = 0; i < 90; i++) {
    const y = rng() * H;
    const alpha = 0.03 + rng() * 0.09;
    const h = 0.8 + rng() * 2.0;
    ctx.fillStyle = `rgba(235, 198, 138, ${alpha})`;
    ctx.fillRect(0, y, W, h);
  }

  // Layer 1: Giant ghostly watermark equations (seen faintly in the wide spiral arms)
  let gx = 80;
  for (let i = 0; i < 9; i++) {
    const eq = EQUATION_LIBRARY[(i * 3) % EQUATION_LIBRARY.length];
    const size = 108 + rng() * 38;
    const m = measureNode(ctx, eq, size);
    const y = 200 + rng() * (H - 360);
    drawWrappedEquation(ctx, eq, gx, y, size, W, 0.14 + rng() * 0.09, '#d6b076', 4);
    gx += m.w + 180 + rng() * 220;
    if (gx > W - 120) break;
  }

  // Layer 2: Dense crisp medium & small formula streams (14 tracks)
  const tracks = 14;
  for (let tIdx = 0; tIdx < tracks; tIdx++) {
    const trackY = 56 + (tIdx / (tracks - 1)) * (H - 112);
    let x = rng() * 120;
    while (x < W - 30) {
      const eq = EQUATION_LIBRARY[Math.floor(rng() * EQUATION_LIBRARY.length)];
      const isHighlight = rng() > 0.78;
      const size = isHighlight ? 34 + rng() * 18 : 19 + rng() * 14;
      const m = measureNode(ctx, eq, size);
      const jitterY = (rng() - 0.5) * 28;
      const alpha = isHighlight ? (0.68 + rng() * 0.28) : (0.25 + rng() * 0.36);
      const col = isHighlight ? '#fff4dd' : '#e6c996';
      drawWrappedEquation(ctx, eq, x, trackY + jitterY, size, W, alpha, col, isHighlight ? 6 : 1);
      x += m.w + (isHighlight ? 62 : 34) + rng() * 75;
    }
  }

  return makeTexture(canvas, maxAnisotropy);
}

/**
 * 3. Raymarched Inner Accretion Disk Texture (2048 x 512)
 * Polar-mapped texture (U = angle around BH, V = radial distance from ISCO to outer core):
 * Fine, blazing golden-white formula filaments + luminous hot plasma streaks near V=0
 * transitioning cleanly into crisp orbital equations toward V=1.
 */
function buildInnerDiskTexture(maxAnisotropy) {
  const W = 2048;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rng = createRng(303);

  ctx.clearRect(0, 0, W, H);

  // Smooth horizontal filament noise streaks (radial rings)
  for (let i = 0; i < 160; i++) {
    const v = rng();
    const y = v * H;
    const streakAlpha = (1.0 - v * 0.65) * (0.08 + rng() * 0.18);
    const thick = 0.8 + rng() * 2.4;
    const xStart = rng() * W;
    const len = 180 + rng() * 900;
    const grad = ctx.createLinearGradient(xStart, y, xStart + len, y);
    grad.addColorStop(0, 'rgba(255, 232, 185, 0)');
    grad.addColorStop(0.3, `rgba(255, 238, 200, ${streakAlpha})`);
    grad.addColorStop(0.7, `rgba(245, 205, 140, ${streakAlpha})`);
    grad.addColorStop(1, 'rgba(255, 232, 185, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(xStart, y, len, thick);
    if (xStart + len > W) {
      ctx.fillRect(xStart - W, y, len, thick);
    }
  }

  // Dense equations wrapped around the polar disk so gravitational lensing bends real equations!
  const rings = 11;
  for (let r = 0; r < rings; r++) {
    const v = (r + 0.5) / rings;
    const y = v * H;
    let x = rng() * 90;
    while (x < W - 20) {
      const eq = EQUATION_LIBRARY[Math.floor(rng() * EQUATION_LIBRARY.length)];
      // Inner rings slightly smaller & brighter, outer rings slightly larger
      const size = 15 + v * 17 + rng() * 7;
      const m = measureNode(ctx, eq, size);
      const alpha = 0.42 + (1.0 - v * 0.45) * 0.48;
      const col = v < 0.35 ? '#fff8e8' : '#f2d8a8';
      drawWrappedEquation(ctx, eq, x, y + (rng() - 0.5) * 14, size, W, alpha, col, v < 0.35 ? 4 : 2);
      x += m.w + 22 + rng() * 44;
    }
  }

  return makeTexture(canvas, maxAnisotropy, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping);
}

/**
 * 4. Floating 3D Equation Sprite Atlas (2048 x 2048, 4x8 = 32 sharp individual equation cards)
 */
function buildSpriteAtlas(maxAnisotropy) {
  const W = 2048;
  const H = 2048;
  const cols = 4;
  const rows = 8;
  const cellW = W / cols;
  const cellH = H / rows;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);

  for (let i = 0; i < cols * rows; i++) {
    const eq = EQUATION_LIBRARY[i % EQUATION_LIBRARY.length];
    const col = i % cols;
    const r = Math.floor(i / cols);
    const cx = col * cellW;
    const cy = r * cellH;

    // Fit equation cleanly inside cell
    let size = 50;
    let m = measureNode(ctx, eq, size);
    const maxW = cellW * 0.86;
    const maxH = cellH * 0.72;
    const scale = Math.min(1, maxW / Math.max(1, m.w), maxH / Math.max(1, m.ascent + m.descent));
    size *= scale;
    m = measureNode(ctx, eq, size);

    const drawX = cx + (cellW - m.w) * 0.5;
    const drawY = cy + cellH * 0.5 + (m.ascent - m.descent) * 0.5;

    ctx.save();
    ctx.fillStyle = '#fff5e0';
    ctx.strokeStyle = '#fff5e0';
    ctx.shadowColor = 'rgba(255, 220, 155, 0.7)';
    ctx.shadowBlur = 8;
    drawNode(ctx, eq, drawX, drawY, size);
    ctx.restore();
  }

  const tex = makeTexture(canvas, maxAnisotropy, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
  return { texture: tex, cols, rows };
}

export function generateAllEquationTextures(renderer) {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  return {
    heroRibbon: buildHeroRibbonTexture(maxAniso),
    denseTapestry: buildDenseTapestryTexture(maxAniso),
    innerDisk: buildInnerDiskTexture(maxAniso),
    spriteAtlas: buildSpriteAtlas(maxAniso)
  };
}
