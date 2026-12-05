/**
 * Procedural LaTeX-style mathematical, physics, and chemistry formula typesetter
 * rendered onto high-DPI Canvas 2D contexts for crisp WebGL textures.
 */

const SERIF_FONT = '"STIX Two Math", "Cambria Math", "Latin Modern Math", "Times New Roman", Georgia, serif';

// AST Node Constructors
export const t = (text, style = 'it') => ({ kind: 'text', text, style });
export const rm = (text) => ({ kind: 'text', text, style: 'rm' });
export const bf = (text) => ({ kind: 'text', text, style: 'bf' });
export const op = (text) => ({ kind: 'text', text, style: 'op' });
export const sp = (em = 0.22) => ({ kind: 'space', em });
export const row = (...items) => ({ kind: 'row', items });
export const frac = (num, den) => ({ kind: 'frac', num, den });
export const sup = (base, upper) => ({ kind: 'script', base, upper, lower: null });
export const sub = (base, lower) => ({ kind: 'script', base, upper: null, lower });
export const subsup = (base, lower, upper) => ({ kind: 'script', base, upper, lower });
export const bigOp = (sym, lower = null, upper = null) => ({ kind: 'bigOp', sym, lower, upper });
export const sqrt = (inner) => ({ kind: 'sqrt', inner });
export const parens = (inner, l = '(', r = ')') => ({ kind: 'parens', inner, l, r });

function fontFor(style, size) {
  if (style === 'it') return `italic 400 ${size}px ${SERIF_FONT}`;
  if (style === 'bf') return `normal 700 ${size}px ${SERIF_FONT}`;
  if (style === 'rm') return `normal 400 ${size}px ${SERIF_FONT}`;
  if (style === 'op') return `normal 400 ${size}px ${SERIF_FONT}`;
  return `normal 400 ${size}px ${SERIF_FONT}`;
}

/**
 * Measure a math AST node returning { w, ascent, descent }
 */
export function measureNode(ctx, node, size) {
  if (!node) return { w: 0, ascent: 0, descent: 0 };

  switch (node.kind) {
    case 'space':
      return { w: size * node.em, ascent: 0, descent: 0 };

    case 'text': {
      ctx.font = fontFor(node.style, size);
      const m = ctx.measureText(node.text);
      const pad = node.style === 'it' ? size * 0.06 : 0;
      return {
        w: m.width + pad,
        ascent: size * 0.72,
        descent: size * 0.24
      };
    }

    case 'row': {
      let w = 0;
      let ascent = 0;
      let descent = 0;
      for (const item of node.items) {
        const m = measureNode(ctx, item, size);
        w += m.w;
        if (m.ascent > ascent) ascent = m.ascent;
        if (m.descent > descent) descent = m.descent;
      }
      return { w, ascent, descent };
    }

    case 'frac': {
      const subSize = size * 0.74;
      const nm = measureNode(ctx, node.num, subSize);
      const dm = measureNode(ctx, node.den, subSize);
      const w = Math.max(nm.w, dm.w) + size * 0.24;
      const gap = size * 0.14;
      const axis = size * 0.26;
      const ascent = axis + gap + nm.descent + nm.ascent;
      const descent = Math.max(0, -axis + gap + dm.ascent + dm.descent);
      return { w, ascent, descent, nm, dm, subSize, axis, gap };
    }

    case 'script': {
      const bm = measureNode(ctx, node.base, size);
      const sSize = size * 0.62;
      const um = node.upper ? measureNode(ctx, node.upper, sSize) : { w: 0, ascent: 0, descent: 0 };
      const lm = node.lower ? measureNode(ctx, node.lower, sSize) : { w: 0, ascent: 0, descent: 0 };
      const scriptW = Math.max(um.w, lm.w);
      const w = bm.w + scriptW + (scriptW > 0 ? size * 0.04 : 0);
      const ascent = Math.max(bm.ascent, node.upper ? size * 0.36 + um.ascent : 0);
      const descent = Math.max(bm.descent, node.lower ? size * 0.22 + lm.descent : 0);
      return { w, ascent, descent, bm, um, lm, sSize };
    }

    case 'bigOp': {
      const opSize = size * 1.65;
      ctx.font = fontFor('op', opSize);
      const om = ctx.measureText(node.sym);
      const sSize = size * 0.56;
      const um = node.upper ? measureNode(ctx, node.upper, sSize) : { w: 0, ascent: 0, descent: 0 };
      const lm = node.lower ? measureNode(ctx, node.lower, sSize) : { w: 0, ascent: 0, descent: 0 };
      const isIntegral = node.sym.includes('∫') || node.sym.includes('∮') || node.sym.includes('∬');
      if (isIntegral) {
        const w = om.width + Math.max(um.w, lm.w) + size * 0.12;
        const ascent = Math.max(opSize * 0.58, opSize * 0.42 + um.ascent);
        const descent = Math.max(opSize * 0.36, opSize * 0.28 + lm.descent);
        return { w, ascent, descent, om, um, lm, opSize, sSize, isIntegral };
      } else {
        const w = Math.max(om.width, um.w, lm.w) + size * 0.14;
        const ascent = opSize * 0.54 + (node.upper ? um.ascent + um.descent + size * 0.06 : 0);
        const descent = opSize * 0.32 + (node.lower ? lm.ascent + lm.descent + size * 0.06 : 0);
        return { w, ascent, descent, om, um, lm, opSize, sSize, isIntegral };
      }
    }

    case 'sqrt': {
      const im = measureNode(ctx, node.inner, size);
      const hookW = size * 0.56;
      return {
        w: hookW + im.w + size * 0.12,
        ascent: im.ascent + size * 0.18,
        descent: im.descent,
        im,
        hookW
      };
    }

    case 'parens': {
      const im = measureNode(ctx, node.inner, size);
      const h = im.ascent + im.descent;
      const pSize = Math.max(size, h * 0.92);
      ctx.font = fontFor('rm', pSize);
      const lw = ctx.measureText(node.l).width;
      const rw = ctx.measureText(node.r).width;
      return {
        w: lw + im.w + rw + size * 0.06,
        ascent: Math.max(im.ascent, pSize * 0.65),
        descent: Math.max(im.descent, pSize * 0.25),
        im,
        pSize,
        lw,
        rw
      };
    }

    default:
      return { w: 0, ascent: 0, descent: 0 };
  }
}

/**
 * Draw a math AST node at (x, baselineY)
 */
export function drawNode(ctx, node, x, y, size) {
  if (!node) return 0;

  switch (node.kind) {
    case 'space':
      return size * node.em;

    case 'text': {
      ctx.font = fontFor(node.style, size);
      ctx.fillText(node.text, x, y);
      const pad = node.style === 'it' ? size * 0.06 : 0;
      return ctx.measureText(node.text).width + pad;
    }

    case 'row': {
      let cx = x;
      for (const item of node.items) {
        cx += drawNode(ctx, item, cx, y, size);
      }
      return cx - x;
    }

    case 'frac': {
      const m = measureNode(ctx, node, size);
      const barY = y - m.axis;
      const numX = x + (m.w - m.nm.w) * 0.5;
      const denX = x + (m.w - m.dm.w) * 0.5;
      const numY = barY - m.gap - m.nm.descent;
      const denY = barY + m.gap + m.dm.ascent;

      drawNode(ctx, node.num, numX, numY, m.subSize);
      drawNode(ctx, node.den, denX, denY, m.subSize);

      ctx.save();
      ctx.lineWidth = Math.max(1.2, size * 0.055);
      ctx.beginPath();
      ctx.moveTo(x + size * 0.06, barY);
      ctx.lineTo(x + m.w - size * 0.06, barY);
      ctx.stroke();
      ctx.restore();
      return m.w;
    }

    case 'script': {
      const m = measureNode(ctx, node, size);
      drawNode(ctx, node.base, x, y, size);
      const sx = x + m.bm.w + size * 0.02;
      if (node.upper) {
        drawNode(ctx, node.upper, sx, y - size * 0.36, m.sSize);
      }
      if (node.lower) {
        drawNode(ctx, node.lower, sx, y + size * 0.22, m.sSize);
      }
      return m.w;
    }

    case 'bigOp': {
      const m = measureNode(ctx, node, size);
      ctx.font = fontFor('op', m.opSize);
      if (m.isIntegral) {
        ctx.fillText(node.sym, x, y + m.opSize * 0.14);
        const sx = x + m.om.width + size * 0.02;
        if (node.upper) drawNode(ctx, node.upper, sx, y - m.opSize * 0.44, m.sSize);
        if (node.lower) drawNode(ctx, node.lower, sx - size * 0.06, y + m.opSize * 0.32, m.sSize);
      } else {
        const ox = x + (m.w - m.om.width) * 0.5;
        ctx.fillText(node.sym, ox, y + m.opSize * 0.12);
        if (node.upper) {
          const ux = x + (m.w - m.um.w) * 0.5;
          drawNode(ctx, node.upper, ux, y - m.opSize * 0.54 - m.um.descent, m.sSize);
        }
        if (node.lower) {
          const lx = x + (m.w - m.lm.w) * 0.5;
          drawNode(ctx, node.lower, lx, y + m.opSize * 0.32 + m.lm.ascent, m.sSize);
        }
      }
      return m.w;
    }

    case 'sqrt': {
      const m = measureNode(ctx, node, size);
      const topY = y - m.im.ascent - size * 0.12;
      const botY = y + m.im.descent * 0.4;
      const midY = y - m.im.ascent * 0.25;
      ctx.save();
      ctx.lineWidth = Math.max(1.3, size * 0.055);
      ctx.lineJoin = 'miter';
      ctx.beginPath();
      ctx.moveTo(x + size * 0.06, midY);
      ctx.lineTo(x + size * 0.18, midY - size * 0.06);
      ctx.lineTo(x + size * 0.32, botY);
      ctx.lineTo(x + m.hookW, topY);
      ctx.lineTo(x + m.w - size * 0.04, topY);
      ctx.stroke();
      ctx.restore();
      drawNode(ctx, node.inner, x + m.hookW + size * 0.04, y, size);
      return m.w;
    }

    case 'parens': {
      const m = measureNode(ctx, node, size);
      const centerShift = (m.im.ascent - m.im.descent) * 0.5;
      const py = y - centerShift + m.pSize * 0.28;
      ctx.font = fontFor('rm', m.pSize);
      ctx.fillText(node.l, x, py);
      drawNode(ctx, node.inner, x + m.lw + size * 0.03, y, size);
      ctx.font = fontFor('rm', m.pSize);
      ctx.fillText(node.r, x + m.lw + m.im.w + size * 0.06, py);
      return m.w;
    }

    default:
      return 0;
  }
}

/**
 * Curated library of authentic Physics, Mathematics, and Chemistry equations
 * matching the Gargantua equation disk aesthetic.
 */
export const EQUATION_LIBRARY = [
  // 0: Einstein Field Equations
  row(
    sub(t('G'), row(t('μ'), t('ν'))), sp(), op('+'), sp(),
    rm('Λ'), sub(t('g'), row(t('μ'), t('ν'))), sp(), op('='), sp(),
    frac(row(rm('8'), t('π'), t('G')), sup(t('c'), rm('4'))), sp(0.14),
    sub(t('T'), row(t('μ'), t('ν')))
  ),

  // 1: Stokes' Theorem
  row(
    bigOp('∮', row(rm('∂'), t('S'))), sp(0.12),
    bf('F'), sp(0.14), op('·'), sp(0.14), t('d'), bf('r'), sp(), op('='), sp(),
    bigOp('∬', t('S')), sp(0.1),
    parens(row(op('∇'), sp(0.12), op('×'), sp(0.12), bf('F'))), sp(0.14),
    op('·'), sp(0.14), t('d'), bf('S')
  ),

  // 2: Wave Equation
  row(
    frac(row(rm('∂'), sup(rm(''), rm('2')), t('u')), row(rm('∂'), sup(t('t'), rm('2')))),
    sp(), op('='), sp(),
    sup(t('c'), rm('2')), sp(0.1), sup(op('∇'), rm('2')), t('u')
  ),

  // 3: Gibbs Free Energy
  row(
    rm('Δ'), sup(t('G'), rm('°')), sp(), op('='), sp(),
    op('−'), t('R'), t('T'), sp(0.16), rm('ln'), sp(0.14), t('K')
  ),

  // 4: Gaussian Integral
  row(
    bigOp('∫', rm('−∞'), rm('+∞')), sp(0.12),
    sup(t('e'), row(op('−'), sup(t('x'), rm('2')))), sp(0.16),
    t('d'), t('x'), sp(), op('='), sp(), sqrt(t('π'))
  ),

  // 5: Bayes' Theorem
  row(
    t('P'), parens(row(t('A'), sp(0.16), op('|'), sp(0.16), t('B'))), sp(), op('='), sp(),
    frac(
      row(t('P'), parens(row(t('B'), sp(0.14), op('|'), sp(0.14), t('A'))), t('P'), parens(t('A'))),
      row(t('P'), parens(t('B')))
    )
  ),

  // 6: Schrödinger Equation
  row(
    t('i'), t('ℏ'), sp(0.1),
    frac(row(rm('∂'), rm('Ψ')), row(rm('∂'), t('t'))), sp(), op('='), sp(),
    op('−'), frac(sup(t('ℏ'), rm('2')), row(rm('2'), t('m'))), sp(0.1),
    sup(op('∇'), rm('2')), rm('Ψ'), sp(), op('+'), sp(), t('V'), rm('Ψ')
  ),

  // 7: Euler's Identity
  row(
    sup(t('e'), row(t('i'), t('π'))), sp(), op('+'), sp(), rm('1'), sp(), op('='), sp(), rm('0')
  ),

  // 8: Schwarzschild Radius
  row(
    sub(t('r'), t('s')), sp(), op('='), sp(),
    frac(row(rm('2'), t('G'), t('M')), sup(t('c'), rm('2')))
  ),

  // 9: Ampère-Maxwell Law
  row(
    op('∇'), sp(0.12), op('×'), sp(0.12), bf('B'), sp(), op('='), sp(),
    sub(t('μ'), rm('0')), bf('J'), sp(), op('+'), sp(),
    sub(t('μ'), rm('0')), sub(t('ε'), rm('0')), sp(0.1),
    frac(row(rm('∂'), bf('E')), row(rm('∂'), t('t')))
  ),

  // 10: Bekenstein-Hawking Entropy
  row(
    t('S'), sp(), op('='), sp(),
    frac(row(sub(t('k'), t('B')), sup(t('c'), rm('3')), t('A')), row(rm('4'), t('G'), t('ℏ')))
  ),

  // 11: Geodesic Equation
  row(
    frac(row(sup(t('d'), rm('2')), sup(t('x'), t('μ'))), row(t('d'), sup(t('τ'), rm('2')))),
    sp(), op('+'), sp(),
    subsup(rm('Γ'), row(t('α'), t('β')), t('μ')), sp(0.08),
    frac(row(t('d'), sup(t('x'), t('α'))), row(t('d'), t('τ'))), sp(0.08),
    frac(row(t('d'), sup(t('x'), t('β'))), row(t('d'), t('τ'))), sp(), op('='), sp(), rm('0')
  ),

  // 12: Faraday's Law
  row(
    op('∇'), sp(0.12), op('×'), sp(0.12), bf('E'), sp(), op('='), sp(),
    op('−'), frac(row(rm('∂'), bf('B')), row(rm('∂'), t('t')))
  ),

  // 13: Gauss's Law
  row(
    op('∇'), sp(0.12), op('·'), sp(0.12), bf('E'), sp(), op('='), sp(),
    frac(t('ρ'), sub(t('ε'), rm('0')))
  ),

  // 14: Gauss's Law for Magnetism
  row(
    op('∇'), sp(0.12), op('·'), sp(0.12), bf('B'), sp(), op('='), sp(), rm('0')
  ),

  // 15: Relativistic Energy-Momentum
  row(
    sup(t('E'), rm('2')), sp(), op('='), sp(),
    sup(t('p'), rm('2')), sup(t('c'), rm('2')), sp(), op('+'), sp(),
    sup(t('m'), rm('2')), sup(t('c'), rm('4'))
  ),

  // 16: Euler-Lagrange Equation
  row(
    frac(t('d'), row(t('d'), t('t'))), sp(0.08),
    frac(row(rm('∂'), t('L')), row(rm('∂'), t('q̇'))), sp(), op('−'), sp(),
    frac(row(rm('∂'), t('L')), row(rm('∂'), t('q'))), sp(), op('='), sp(), rm('0')
  ),

  // 17: Boltzmann Entropy
  row(
    t('S'), sp(), op('='), sp(), sub(t('k'), t('B')), sp(0.12), rm('ln'), sp(0.12), rm('Ω')
  ),

  // 18: Heisenberg Uncertainty
  row(
    rm('Δ'), t('x'), sp(0.12), op('·'), sp(0.12), rm('Δ'), t('p'), sp(), op('≥'), sp(),
    frac(t('ℏ'), rm('2'))
  ),

  // 19: Planck's Constant
  row(
    t('h'), sp(), op('='), sp(), rm('6.62607015'), sp(0.12), op('×'), sp(0.12),
    sup(rm('10'), rm('−34')), sp(0.16), rm('J·s')
  ),

  // 20: Speed of Light
  row(
    t('c'), sp(), op('='), sp(), rm('2.99792458'), sp(0.12), op('×'), sp(0.12),
    sup(rm('10'), rm('8')), sp(0.16), rm('m·s'), sup(rm(''), rm('−1'))
  ),

  // 21: Fine Structure Constant
  row(
    t('α'), sp(), op('≈'), sp(), frac(rm('1'), rm('137.036'))
  ),

  // 22: de Broglie Wavelength
  row(
    t('λ'), sp(), op('='), sp(), frac(t('h'), t('p'))
  ),

  // 23: Poisson's Equation for Gravity
  row(
    sup(op('∇'), rm('2')), rm('Φ'), sp(), op('='), sp(), rm('4'), t('π'), t('G'), t('ρ')
  ),

  // 24: Riemann Zeta Function
  row(
    t('ζ'), parens(t('s')), sp(), op('='), sp(),
    bigOp('∑', row(t('n'), op('='), rm('1')), rm('∞')), sp(0.1),
    frac(rm('1'), sup(t('n'), t('s')))
  ),

  // 25: Basel Problem
  row(
    bigOp('∑', row(t('n'), op('='), rm('1')), rm('∞')), sp(0.1),
    frac(rm('1'), sup(t('n'), rm('2'))), sp(), op('='), sp(),
    frac(sup(t('π'), rm('2')), rm('6'))
  ),

  // 26: Gamma Function
  row(
    rm('Γ'), parens(t('z')), sp(), op('='), sp(),
    bigOp('∫', rm('0'), rm('∞')), sp(0.1),
    sup(t('t'), row(t('z'), op('−'), rm('1'))), sp(0.08),
    sup(t('e'), row(op('−'), t('t'))), sp(0.12), t('d'), t('t')
  ),

  // 27: Eigenvalue Determinant
  row(
    rm('det'), parens(row(t('A'), sp(0.14), op('−'), sp(0.14), t('λ'), t('I'))),
    sp(), op('='), sp(), rm('0')
  ),

  // 28: Canonical Commutator
  row(
    rm('['), t('x̂'), rm(','), sp(0.12), t('p̂'), rm(']'), sp(), op('='), sp(), t('i'), t('ℏ')
  ),

  // 29: Quantum Eigenvalue
  row(
    t('Ĥ'), rm('|'), sub(t('ψ'), t('n')), rm('⟩'), sp(), op('='), sp(),
    sub(t('E'), t('n')), rm('|'), sub(t('ψ'), t('n')), rm('⟩')
  ),

  // 30: Arrhenius Equation
  row(
    t('k'), sp(), op('='), sp(), t('A'), sp(0.14), rm('exp'),
    parens(row(op('−'), frac(sub(t('E'), t('a')), row(t('R'), t('T')))))
  ),

  // 31: Gibbs-Helmholtz
  row(
    rm('Δ'), t('G'), sp(), op('='), sp(), rm('Δ'), t('H'), sp(), op('−'), sp(), t('T'), rm('Δ'), t('S')
  ),

  // 32: Ideal Gas Law
  row(
    t('p'), t('V'), sp(), op('='), sp(), t('n'), t('R'), t('T')
  ),

  // 33: pH Definition
  row(
    rm('pH'), sp(), op('='), sp(), op('−'), sub(rm('log'), rm('10')),
    rm('['), sup(rm('H'), rm('+')), rm(']')
  ),

  // 34: Water Synthesis
  row(
    rm('2'), sub(rm('H'), rm('2')), sp(), op('+'), sp(), sub(rm('O'), rm('2')),
    sp(0.24), op('→'), sp(0.24), rm('2'), sub(rm('H'), rm('2')), rm('O')
  ),

  // 35: Haber Process
  row(
    sub(rm('N'), rm('2')), sp(), op('+'), sp(), rm('3'), sub(rm('H'), rm('2')),
    sp(0.24), op('⇌'), sp(0.24), rm('2'), rm('N'), sub(rm('H'), rm('3'))
  ),

  // 36: Carbonic Acid Equilibrium
  row(
    rm('C'), sub(rm('O'), rm('2')), sp(), op('+'), sp(), sub(rm('H'), rm('2')), rm('O'),
    sp(0.24), op('⇌'), sp(0.24), sub(rm('H'), rm('2')), rm('C'), sub(rm('O'), rm('3'))
  ),

  // 37: Avogadro Constant
  row(
    sub(t('N'), t('A')), sp(), op('='), sp(), rm('6.02214076'), sp(0.12), op('×'), sp(0.12),
    sup(rm('10'), rm('23')), sp(0.14), rm('mol'), sup(rm(''), rm('−1'))
  ),

  // 38: Michaelis-Menten Kinetics
  row(
    t('v'), sp(), op('='), sp(),
    frac(row(sub(t('V'), rm('max')), rm('['), t('S'), rm(']')), row(sub(t('K'), t('M')), sp(0.12), op('+'), sp(0.12), rm('['), t('S'), rm(']')))
  ),

  // 39: Nernst Equation
  row(
    t('E'), sp(), op('='), sp(), sup(t('E'), rm('°')), sp(), op('−'), sp(),
    frac(row(t('R'), t('T')), row(t('n'), t('F'))), sp(0.12), rm('ln'), sp(0.1), t('Q')
  ),

  // 40: Hawking Temperature
  row(
    sub(t('T'), t('H')), sp(), op('='), sp(),
    frac(row(t('ℏ'), sup(t('c'), rm('3'))), row(rm('8'), t('π'), t('G'), t('M'), sub(t('k'), t('B'))))
  ),

  // 41: Classical Lagrangian
  row(
    t('ℒ'), sp(), op('='), sp(), frac(rm('1'), rm('2')), t('m'), sup(t('q̇'), rm('2')),
    sp(), op('−'), sp(), t('V'), parens(t('q'))
  )
];
