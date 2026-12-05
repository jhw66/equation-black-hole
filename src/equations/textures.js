import * as THREE from 'three';
import { EQUATION_LIBRARY, measureNode, drawNode } from './mathRenderer.js';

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
 * 0. Master Hero Sovereign Curtain Texture (4096 x 1024)
 * Exclusively for the 1–2 monumental main hero ribbons:
 * 4 rich visual layers — translucent golden silk scroll + subtle scientific coordinate ruling +
 * giant ghostly watermark equations + 12 dense packed micro-lanes + monumental bold incandescent
 * marquee formulas for maximal information density and visual hierarchy!
 */
function buildMasterHeroTexture(maxAnisotropy) {
  const W = 4096;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rng = createRng(777);

  ctx.clearRect(0, 0, W, H);

  // Layer 0: Rich translucent illuminated golden-bronze silk scroll body
  const veilGrad = ctx.createLinearGradient(0, 0, 0, H);
  veilGrad.addColorStop(0.0, 'rgba(215, 175, 110, 0.0)');
  veilGrad.addColorStop(0.03, 'rgba(235, 195, 128, 0.14)');
  veilGrad.addColorStop(0.18, 'rgba(175, 134, 76, 0.085)');
  veilGrad.addColorStop(0.5, 'rgba(145, 108, 58, 0.065)');
  veilGrad.addColorStop(0.82, 'rgba(175, 134, 76, 0.085)');
  veilGrad.addColorStop(0.97, 'rgba(235, 195, 128, 0.12)');
  veilGrad.addColorStop(1.0, 'rgba(215, 175, 110, 0.0)');
  ctx.fillStyle = veilGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle scientific ruling lines & coordinate tick marks along upper/lower edges
  ctx.fillStyle = 'rgba(255, 228, 178, 0.16)';
  ctx.fillRect(0, 26, W, 1.5);
  ctx.fillRect(0, H - 28, W, 1.5);
  for (let tx = 0; tx < W; tx += 64) {
    const major = tx % 256 === 0;
    const tickH = major ? 12 : 6;
    ctx.fillStyle = major ? 'rgba(255, 232, 185, 0.34)' : 'rgba(235, 198, 140, 0.16)';
    ctx.fillRect(tx, 14, 1.5, tickH);
    ctx.fillRect(tx, H - 14 - tickH, 1.5, tickH);
  }

  // Fine longitudinal plasma-silk streamlines
  for (let i = 0; i < 95; i++) {
    const y = 32 + rng() * (H - 64);
    const h = 0.8 + rng() * 2.0;
    ctx.fillStyle = `rgba(235, 200, 142, ${0.025 + rng() * 0.06})`;
    ctx.fillRect(0, y, W, h);
  }

  // Layer 1: Monumental faint ghostly watermark equations across the full height
  const ghostY = [H * 0.32, H * 0.70];
  for (let g = 0; g < ghostY.length; g++) {
    let gx = 90 + g * 210;
    while (gx < W - 200) {
      const eq = EQUATION_LIBRARY[Math.floor(rng() * EQUATION_LIBRARY.length)];
      const size = 128 + rng() * 48;
      const m = measureNode(ctx, eq, size);
      drawWrappedEquation(ctx, eq, gx, ghostY[g] + (rng() - 0.5) * 90, size, W, 0.12 + rng() * 0.07, '#d4aa6a', 3);
      gx += m.w + 260 + rng() * 260;
    }
  }

  // Layer 2: 14 ultra-dense micro-lanes packed with crisp physics/math/chemistry formulas & constants
  const microTracks = 14;
  for (let r = 0; r < microTracks; r++) {
    let x = rng() * 90;
    const baseY = 62 + (r / (microTracks - 1)) * (H - 124);
    while (x < W - 24) {
      const eq = EQUATION_LIBRARY[Math.floor(rng() * EQUATION_LIBRARY.length)];
      const bright = rng() > 0.72;
      const size = bright ? (26 + rng() * 14) : (16 + rng() * 10);
      const m = measureNode(ctx, eq, size);
      const jitterY = (rng() - 0.5) * 26;
      const alpha = bright ? (0.48 + rng() * 0.28) : (0.20 + rng() * 0.24);
      drawWrappedEquation(ctx, eq, x, baseY + jitterY, size, W, alpha, bright ? '#faecc8' : '#e0be86', bright ? 3 : 0);
      x += m.w + (bright ? 42 : 24) + rng() * 58;
    }
  }

  // Layer 3: Monumental blazing Hero Marquee Equations (3 staggered stately lanes!)
  const heroOrderA = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let hx = 48;
  let hi = 0;
  while (hx < W - 180) {
    const eq = EQUATION_LIBRARY[heroOrderA[hi % heroOrderA.length]];
    hi++;
    const size = 78 + (hi % 3) * 12;
    const m = measureNode(ctx, eq, size);
    const y = 265 + ((hi % 2) === 0 ? -36 : 32);
    drawWrappedEquation(ctx, eq, hx, y, size, W, 0.96, '#fff8e8', 10);
    hx += m.w + 150;
  }

  hx = 290;
  hi = 5;
  while (hx < W - 180) {
    const eq = EQUATION_LIBRARY[heroOrderA[hi % heroOrderA.length]];
    hi++;
    const size = 66 + (hi % 3) * 11;
    const m = measureNode(ctx, eq, size);
    const y = 555 + ((hi % 2) === 0 ? -30 : 34);
    drawWrappedEquation(ctx, eq, hx, y, size, W, 0.90, '#fae8c2', 8);
    hx += m.w + 160;
  }

  hx = 140;
  hi = 9;
  while (hx < W - 180) {
    const eq = EQUATION_LIBRARY[heroOrderA[hi % heroOrderA.length]];
    hi++;
    const size = 56 + (hi % 3) * 10;
    const m = measureNode(ctx, eq, size);
    const y = 825 + ((hi % 2) === 0 ? -26 : 24);
    drawWrappedEquation(ctx, eq, hx, y, size, W, 0.84, '#f2d9a8', 7);
    hx += m.w + 155;
  }

  // Crisp luminous golden upper & lower architectural borders
  const topEdge = ctx.createLinearGradient(0, 0, 0, 18);
  topEdge.addColorStop(0, 'rgba(255, 244, 214, 0.0)');
  topEdge.addColorStop(0.35, 'rgba(255, 236, 194, 0.72)');
  topEdge.addColorStop(1, 'rgba(255, 224, 170, 0.0)');
  ctx.fillStyle = topEdge;
  ctx.fillRect(0, 2, W, 18);

  const botEdge = ctx.createLinearGradient(0, H - 18, 0, H);
  botEdge.addColorStop(0, 'rgba(255, 224, 170, 0.0)');
  botEdge.addColorStop(0.65, 'rgba(255, 230, 182, 0.45)');
  botEdge.addColorStop(1, 'rgba(255, 244, 214, 0.0)');
  ctx.fillStyle = botEdge;
  ctx.fillRect(0, H - 18, W, 18);

  return makeTexture(canvas, maxAnisotropy);
}

/**
 * 1. Secondary Hero Ribbon Texture (2048 x 512)
 * Crisp, bold marquee equations layered over rich medium/small formulas for the sweeping
 * bottom-right foreground ribbon (matching orb_02.png).
 */
function buildHeroRibbonTexture(maxAnisotropy) {
  const W = 2048;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rng = createRng(101);

  ctx.clearRect(0, 0, W, H);

  // Whisper-subtle translucent golden silk veil so the sweeping ribbon has cohesive volume
  const veilGrad = ctx.createLinearGradient(0, 0, 0, H);
  veilGrad.addColorStop(0.0, 'rgba(190, 150, 92, 0.0)');
  veilGrad.addColorStop(0.08, 'rgba(180, 142, 85, 0.06)');
  veilGrad.addColorStop(0.5, 'rgba(145, 110, 62, 0.045)');
  veilGrad.addColorStop(0.92, 'rgba(180, 142, 85, 0.05)');
  veilGrad.addColorStop(1.0, 'rgba(190, 150, 92, 0.0)');
  ctx.fillStyle = veilGrad;
  ctx.fillRect(0, 0, W, H);

  for (let i = 0; i < 36; i++) {
    const y = 14 + rng() * (H - 28);
    const h = 0.8 + rng() * 1.4;
    ctx.fillStyle = `rgba(225, 190, 132, ${0.025 + rng() * 0.055})`;
    ctx.fillRect(0, y, W, h);
  }

  // Layer 1: Dense small & medium equations filling the backdrop of the foreground highway
  const bgRows = 8;
  for (let r = 0; r < bgRows; r++) {
    let x = rng() * 70;
    const baseY = 44 + (r / (bgRows - 1)) * (H - 88);
    while (x < W - 20) {
      const eq = EQUATION_LIBRARY[Math.floor(rng() * EQUATION_LIBRARY.length)];
      const size = 14 + rng() * 11;
      const m = measureNode(ctx, eq, size);
      const jitterY = (rng() - 0.5) * 18;
      const alpha = 0.16 + rng() * 0.28;
      drawWrappedEquation(ctx, eq, x, baseY + jitterY, size, W, alpha, '#e2c490', 1);
      x += m.w + 22 + rng() * 52;
    }
  }

  // Layer 2: Large hero marquee equations (crisp, stately, ultra-readable in bottom-right foreground)
  const heroIndices = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let hx = 24;
  let hi = 0;
  while (hx < W - 90) {
    const eq = EQUATION_LIBRARY[heroIndices[hi % heroIndices.length]];
    hi++;
    const size = 42 + (hi % 3) * 8;
    const m = measureNode(ctx, eq, size);
    const y = 152 + ((hi % 2) === 0 ? -20 : 20);
    drawWrappedEquation(ctx, eq, hx, y, size, W, 0.92, '#fff5df', 5);
    hx += m.w + 78;
  }

  hx = 140;
  hi = 4;
  while (hx < W - 90) {
    const eq = EQUATION_LIBRARY[heroIndices[hi % heroIndices.length]];
    hi++;
    const size = 36 + (hi % 3) * 7;
    const m = measureNode(ctx, eq, size);
    const y = 356 + ((hi % 2) === 0 ? -18 : 18);
    drawWrappedEquation(ctx, eq, hx, y, size, W, 0.84, '#f3dcb2', 4);
    hx += m.w + 84;
  }

  // Delicate architectural edge highlight at top edge of foreground ribbon
  const edgeGrad = ctx.createLinearGradient(0, 0, 0, 10);
  edgeGrad.addColorStop(0, 'rgba(255, 240, 206, 0.0)');
  edgeGrad.addColorStop(0.32, 'rgba(255, 232, 188, 0.42)');
  edgeGrad.addColorStop(1, 'rgba(255, 224, 170, 0.0)');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 2, W, 10);

  return makeTexture(canvas, maxAnisotropy);
}

/**
 * 2. Ultra-Dense Cosmic Scroll Tapestry Texture (2048 x 1024 POT)
 * Matches orb_04.png, orb_05.png, orb_06.png:
 * - Translucent warm dark-gold ribbon body with whisper-delicate longitudinal flow lines
 * - Faint gigantic ghostly watermark equations (alpha ~0.12) floating underneath
 * - 20 dense packed lanes of crisp small & medium math/physics/chemistry equations across the entire width!
 */
function buildDenseTapestryTexture(maxAnisotropy) {
  const W = 2048;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rng = createRng(2026);

  ctx.clearRect(0, 0, W, H);

  const bodyGrad = ctx.createLinearGradient(0, 0, 0, H);
  bodyGrad.addColorStop(0.0, 'rgba(175, 138, 82, 0.0)');
  bodyGrad.addColorStop(0.04, 'rgba(195, 155, 95, 0.08)');
  bodyGrad.addColorStop(0.5, 'rgba(145, 112, 66, 0.06)');
  bodyGrad.addColorStop(0.96, 'rgba(195, 155, 95, 0.08)');
  bodyGrad.addColorStop(1.0, 'rgba(175, 138, 82, 0.0)');
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(0, 0, W, H);

  for (let i = 0; i < 110; i++) {
    const y = 10 + rng() * (H - 20);
    const alpha = 0.02 + rng() * 0.055;
    const h = 0.7 + rng() * 1.4;
    ctx.fillStyle = `rgba(228, 192, 132, ${alpha})`;
    ctx.fillRect(0, y, W, h);
  }

  // Layer 1: Giant ghostly watermark equations sweeping faintly across the wide ribbon (orb_04 / orb_05!)
  const ghostLanes = [H * 0.24, H * 0.52, H * 0.78];
  for (let gRow = 0; gRow < ghostLanes.length; gRow++) {
    let gx = rng() * 140;
    while (gx < W - 100) {
      const eq = EQUATION_LIBRARY[Math.floor(rng() * EQUATION_LIBRARY.length)];
      const size = 76 + rng() * 36;
      const m = measureNode(ctx, eq, size);
      const y = ghostLanes[gRow] + (rng() - 0.5) * 80;
      drawWrappedEquation(ctx, eq, gx, y, size, W, 0.10 + rng() * 0.08, '#cfa668', 2);
      gx += m.w + 130 + rng() * 180;
    }
  }

  // Layer 2: 20 dense packed rows of crisp small & medium equations marching along the stream!
  const tracks = 20;
  for (let tIdx = 0; tIdx < tracks; tIdx++) {
    const trackY = 34 + (tIdx / (tracks - 1)) * (H - 68);
    let x = rng() * 64;
    while (x < W - 18) {
      const eq = EQUATION_LIBRARY[Math.floor(rng() * EQUATION_LIBRARY.length)];
      const tier = rng();
      const isBright = tier > 0.80;
      const isMedium = tier > 0.42;
      const size = isBright ? (19 + rng() * 9) : (isMedium ? (14 + rng() * 7) : (10 + rng() * 5));
      const m = measureNode(ctx, eq, size);
      const jitterY = (rng() - 0.5) * 20;
      const alpha = isBright ? (0.74 + rng() * 0.24) : (isMedium ? (0.36 + rng() * 0.30) : (0.18 + rng() * 0.22));
      const col = isBright ? '#fff4dc' : '#e4c690';
      drawWrappedEquation(ctx, eq, x, trackY + jitterY, size, W, alpha, col, isBright ? 3 : 0);
      x += m.w + (isBright ? 34 : 18) + rng() * 40;
    }
  }

  // Whisper-thin ribbon boundary hairline on both edges
  ctx.fillStyle = 'rgba(245, 215, 162, 0.24)';
  ctx.fillRect(0, 4, W, 1.8);
  ctx.fillRect(0, H - 6, W, 1.8);

  return makeTexture(canvas, maxAnisotropy);
}

/**
 * 3. Raymarched Inner Accretion Funnel Texture (2048 x 512)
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

  for (let i = 0; i < 180; i++) {
    const v = rng();
    const y = v * H;
    const streakAlpha = (1.0 - v * 0.6) * (0.08 + rng() * 0.2);
    const thick = 0.8 + rng() * 2.2;
    const xStart = rng() * W;
    const len = 180 + rng() * 860;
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

  const rings = 12;
  for (let r = 0; r < rings; r++) {
    const v = (r + 0.5) / rings;
    const y = v * H;
    let x = rng() * 80;
    while (x < W - 20) {
      const eq = EQUATION_LIBRARY[Math.floor(rng() * EQUATION_LIBRARY.length)];
      const size = 14 + v * 15 + rng() * 6;
      const m = measureNode(ctx, eq, size);
      const alpha = 0.42 + (1.0 - v * 0.45) * 0.48;
      const col = v < 0.35 ? '#fff8e8' : '#f2d8a8';
      drawWrappedEquation(ctx, eq, x, y + (rng() - 0.5) * 12, size, W, alpha, col, v < 0.35 ? 3 : 1);
      x += m.w + 20 + rng() * 40;
    }
  }

  return makeTexture(canvas, maxAnisotropy, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping);
}

/**
 * 4. Floating 3D Equation Sprite Atlas (2048 x 2048, 4x8 = 32 crisp individual equation cards)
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

    let size = 48;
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
    ctx.shadowColor = 'rgba(255, 220, 155, 0.65)';
    ctx.shadowBlur = 7;
    drawNode(ctx, eq, drawX, drawY, size);
    ctx.restore();
  }

  const tex = makeTexture(canvas, maxAnisotropy, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
  return { texture: tex, cols, rows };
}

export function generateAllEquationTextures(renderer) {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  return {
    masterHero: buildMasterHeroTexture(maxAniso),
    heroRibbon: buildHeroRibbonTexture(maxAniso),
    denseTapestry: buildDenseTapestryTexture(maxAniso),
    innerDisk: buildInnerDiskTexture(maxAniso),
    spriteAtlas: buildSpriteAtlas(maxAniso)
  };
}
