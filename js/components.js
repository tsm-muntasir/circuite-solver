/* Component library: definitions, symbols, geometry and SI helpers. */
(function () {
  'use strict';
  const EE = (globalThis.EE = globalThis.EE || {});
  const GRID = 20;

  /* ---------- SI helpers ---------- */
  const PREFIXES = [['T', 1e12], ['G', 1e9], ['M', 1e6], ['k', 1e3], ['', 1], ['m', 1e-3], ['µ', 1e-6], ['n', 1e-9], ['p', 1e-12], ['f', 1e-15]];

  function formatSI(v, unit = '', digits = 3) {
    if (v === undefined || v === null || Number.isNaN(v)) return '– ' + unit;
    if (!isFinite(v)) return (v > 0 ? '∞' : '−∞') + ' ' + unit;
    if (Math.abs(v) < 1e-15) return ('0 ' + unit).trim();
    const a = Math.abs(v);
    let p = PREFIXES[PREFIXES.length - 1];
    for (const q of PREFIXES) if (a >= q[1] * 0.99995) { p = q; break; }
    const n = +(v / p[1]).toPrecision(digits);
    return `${n} ${p[0]}${unit}`.trim();
  }

  function parseSI(str) {
    if (typeof str === 'number') return str;
    const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-zA-Zµμ°Ω%]*)/i.exec(String(str));
    if (!m) return NaN;
    const v = parseFloat(m[1]);
    const s = m[2];
    if (!s) return v;
    if (s.toLowerCase().startsWith('meg')) return v * 1e6;
    switch (s[0]) {
      case 'T': case 't': return v * 1e12;
      case 'G': case 'g': return v * 1e9;
      case 'M': return v * 1e6;
      case 'k': case 'K': return v * 1e3;
      case 'm': return v * 1e-3;
      case 'u': case 'µ': case 'μ': return v * 1e-6;
      case 'n': return v * 1e-9;
      case 'p': return v * 1e-12;
      case 'f': return v * 1e-15;
      default: return v;
    }
  }

  /* ---------- Geometry ---------- */
  function rotateVec(dx, dy, rot) {
    switch (rot & 3) {
      case 0: return [dx, dy];
      case 1: return [-dy, dx];
      case 2: return [-dx, -dy];
      default: return [dy, -dx];
    }
  }
  function unrotateVec(dx, dy, rot) {
    switch (rot & 3) {
      case 0: return [dx, dy];
      case 1: return [dy, -dx];
      case 2: return [-dx, -dy];
      default: return [-dy, dx];
    }
  }

  /* ---------- Drawing helpers (local coordinates, pixels) ---------- */
  function ln(ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.stroke();
  }
  function circle(ctx, x, y, r, fill) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    fill ? ctx.fill() : ctx.stroke();
  }
  function tri(ctx, pts, fill) {
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.closePath();
    fill ? ctx.fill() : ctx.stroke();
  }

  /* ---------- Definitions ---------- */
  const DEFS = {};
  const num = (key, label, unit, def, extra) => Object.assign({ key, label, unit, def, type: 'number' }, extra);
  const bool = (key, label, def) => ({ key, label, def, type: 'bool' });

  function reg(type, d) {
    DEFS[type] = Object.assign({
      type,
      terminals: [[0, 0], [4, 0]],
      bounds: [0, -16, 80, 16],
      pins: ['A', 'B'],
      props: [],
    }, d);
  }

  reg('resistor', {
    label: 'Resistor', prefix: 'R', pins: ['1', '2'],
    props: [num('value', 'Resistance', 'Ω', 1000)],
    draw(ctx) { ln(ctx, [0, 0, 20, 0, 25, -9, 32.5, 9, 40, -9, 47.5, 9, 55, -9, 60, 0, 80, 0]); },
  });

  reg('capacitor', {
    label: 'Capacitor', prefix: 'C', pins: ['1', '2'],
    props: [num('value', 'Capacitance', 'F', 1e-6), num('ic', 'Initial voltage', 'V', 0)],
    draw(ctx) {
      ln(ctx, [0, 0, 35, 0]); ln(ctx, [35, -14, 35, 14]);
      ln(ctx, [45, -14, 45, 14]); ln(ctx, [45, 0, 80, 0]);
    },
  });

  reg('inductor', {
    label: 'Inductor', prefix: 'L', pins: ['1', '2'],
    props: [num('value', 'Inductance', 'H', 1e-2), num('ic', 'Initial current', 'A', 0)],
    draw(ctx) {
      ln(ctx, [0, 0, 15, 0]);
      ctx.beginPath(); ctx.moveTo(15, 0);
      for (let i = 0; i < 4; i++) ctx.ellipse(15 + 6.25 + 12.5 * i, 0, 6.25, 9, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      ln(ctx, [65, 0, 80, 0]);
    },
  });

  reg('vdc', {
    label: 'DC Voltage Source', short: 'DC Voltage', prefix: 'V', pins: ['+', '−'],
    props: [num('value', 'Voltage', 'V', 5), num('ac', 'AC magnitude (AC sweep)', 'V', 0)],
    draw(ctx) {
      ln(ctx, [0, 0, 34, 0]); ln(ctx, [34, -14, 34, 14]);
      ctx.save(); ctx.lineWidth *= 1.8; ln(ctx, [46, -8, 46, 8]); ctx.restore();
      ln(ctx, [46, 0, 80, 0]);
      ln(ctx, [20, -10, 28, -10]); ln(ctx, [24, -14, 24, -6]); ln(ctx, [52, -10, 60, -10]);
    },
  });

  reg('vac', {
    label: 'AC Voltage Source (sine)', short: 'AC Voltage', prefix: 'V', pins: ['+', '−'],
    bounds: [0, -22, 80, 22],
    props: [num('amp', 'Amplitude (peak)', 'V', 5), num('freq', 'Frequency', 'Hz', 1000),
      num('phase', 'Phase', '°', 0), num('offset', 'DC offset', 'V', 0)],
    draw(ctx) {
      ln(ctx, [0, 0, 20, 0]); ln(ctx, [60, 0, 80, 0]); circle(ctx, 40, 0, 20);
      ctx.beginPath(); ctx.moveTo(28, 0);
      for (let x = -12; x <= 12; x++) ctx.lineTo(40 + x, -8 * Math.sin((x / 12) * Math.PI));
      ctx.stroke();
    },
  });

  reg('vpulse', {
    label: 'Pulse / Square Source', short: 'Pulse Source', prefix: 'V', pins: ['+', '−'],
    bounds: [0, -22, 80, 22],
    props: [num('v1', 'Low level', 'V', 0), num('v2', 'High level', 'V', 5),
      num('freq', 'Frequency', 'Hz', 1000), num('duty', 'Duty cycle', '%', 50),
      num('ac', 'AC magnitude (AC sweep)', 'V', 0)],
    draw(ctx) {
      ln(ctx, [0, 0, 20, 0]); ln(ctx, [60, 0, 80, 0]); circle(ctx, 40, 0, 20);
      ln(ctx, [27, 6, 27, -6, 40, -6, 40, 6, 53, 6]);
    },
  });

  reg('idc', {
    label: 'DC Current Source', short: 'DC Current', prefix: 'I', pins: ['in', 'out'],
    bounds: [0, -22, 80, 22],
    props: [num('value', 'Current', 'A', 1e-3)],
    draw(ctx) {
      ln(ctx, [0, 0, 20, 0]); ln(ctx, [60, 0, 80, 0]); circle(ctx, 40, 0, 20);
      ln(ctx, [28, 0, 50, 0]); tri(ctx, [54, 0, 45, -5, 45, 5], true);
    },
  });

  function diodeBody(ctx) {
    ln(ctx, [0, 0, 30, 0]); tri(ctx, [30, -13, 30, 13, 52, 0]);
    ln(ctx, [52, -13, 52, 13]); ln(ctx, [52, 0, 80, 0]);
  }
  reg('diode', {
    label: 'Diode', prefix: 'D', pins: ['A', 'K'], bounds: [0, -16, 80, 16],
    props: [num('is', 'Saturation current', 'A', 1e-14), num('n', 'Ideality factor', '', 1)],
    draw: diodeBody,
  });
  reg('led', {
    label: 'LED', prefix: 'D', pins: ['A', 'K'], bounds: [0, -32, 80, 16],
    props: [num('is', 'Saturation current', 'A', 1e-18), num('n', 'Ideality factor', '', 2)],
    draw(ctx, c, o) {
      diodeBody(ctx);
      ln(ctx, [46, -18, 58, -30]); ln(ctx, [52, -30, 58, -30, 58, -24]);
      ln(ctx, [56, -14, 68, -26]); ln(ctx, [62, -26, 68, -26, 68, -20]);
      const i = o && o.info ? Math.abs(o.info.i) : 0;
      if (i > 1e-5) {
        const a = Math.min(1, i / 0.015);
        const g = ctx.createRadialGradient(40, 0, 2, 40, 0, 34);
        g.addColorStop(0, `rgba(255,190,60,${0.75 * a})`); g.addColorStop(1, 'rgba(255,190,60,0)');
        ctx.save(); ctx.fillStyle = g; circle(ctx, 40, 0, 34, true); ctx.restore();
      }
    },
  });
  reg('zener', {
    label: 'Zener Diode', prefix: 'D', pins: ['A', 'K'],
    props: [num('vz', 'Zener voltage', 'V', 5.1), num('is', 'Saturation current', 'A', 1e-14), num('n', 'Ideality factor', '', 1)],
    draw(ctx) {
      diodeBody(ctx);
      ln(ctx, [52, -13, 48, -17]); ln(ctx, [52, 13, 56, 17]);
    },
  });

  reg('switch', {
    label: 'Switch (SPST)', prefix: 'S', pins: ['1', '2'], bounds: [0, -26, 80, 12],
    props: [bool('closed', 'Closed', true)],
    draw(ctx, c) {
      ln(ctx, [0, 0, 20, 0]); ln(ctx, [60, 0, 80, 0]);
      circle(ctx, 20, 0, 3, true); circle(ctx, 60, 0, 3, true);
      c.props.closed ? ln(ctx, [20, 0, 60, 0]) : ln(ctx, [20, 0, 56, -20]);
    },
  });

  reg('opamp', {
    label: 'Op-Amp (ideal, with rails)', short: 'Op-Amp', prefix: 'U',
    terminals: [[0, -1], [0, 1], [4, 0]], bounds: [0, -40, 80, 40],
    pins: ['−', '+', 'OUT'],
    props: [num('vsat', 'Output saturation (±)', 'V', 15)],
    draw(ctx) {
      tri(ctx, [0, -40, 0, 40, 80, 0]);
      ln(ctx, [8, -20, 16, -20]); ln(ctx, [8, 20, 16, 20]); ln(ctx, [12, 16, 12, 24]);
    },
  });

  reg('ground', {
    label: 'Ground', prefix: 'GND', terminals: [[0, 0]], bounds: [-16, -4, 16, 30], pins: ['G'],
    props: [], noLabel: true,
    draw(ctx) {
      ln(ctx, [0, 0, 0, 14]); ln(ctx, [-14, 14, 14, 14]); ln(ctx, [-9, 20, 9, 20]); ln(ctx, [-4, 26, 4, 26]);
    },
  });

  const CATEGORIES = [
    ['Passive', ['resistor', 'capacitor', 'inductor']],
    ['Sources', ['vdc', 'vac', 'vpulse', 'idc']],
    ['Semiconductors', ['diode', 'led', 'zener']],
    ['Active', ['opamp']],
    ['Other', ['switch', 'ground']],
  ];

  /* ---------- Component helpers ---------- */
  function createComponent(type, x, y, rot = 0, props = {}) {
    const d = DEFS[type];
    const p = {};
    for (const pr of d.props) p[pr.key] = pr.def;
    return { type, x, y, rot, name: '', props: Object.assign(p, props) };
  }

  function terminalPoints(c) {
    return DEFS[c.type].terminals.map(([dx, dy]) => {
      const [rx, ry] = rotateVec(dx, dy, c.rot);
      return { x: c.x + rx, y: c.y + ry };
    });
  }

  /** All grid points covered by an axis-aligned wire (inclusive). */
  function wirePoints(w) {
    const pts = [];
    if (w.x1 === w.x2) {
      const s = Math.sign(w.y2 - w.y1) || 1;
      for (let y = w.y1; s > 0 ? y <= w.y2 : y >= w.y2; y += s) pts.push([w.x1, y]);
    } else if (w.y1 === w.y2) {
      const s = Math.sign(w.x2 - w.x1) || 1;
      for (let x = w.x1; s > 0 ? x <= w.x2 : x >= w.x2; x += s) pts.push([x, w.y1]);
    } else {
      pts.push([w.x1, w.y1], [w.x2, w.y2]);
    }
    return pts;
  }

  function valueLabel(c) {
    const p = c.props;
    switch (c.type) {
      case 'resistor': return formatSI(p.value, 'Ω');
      case 'capacitor': return formatSI(p.value, 'F');
      case 'inductor': return formatSI(p.value, 'H');
      case 'vdc': return formatSI(p.value, 'V');
      case 'vac': return `${formatSI(p.amp, 'V')} ${formatSI(p.freq, 'Hz')}`;
      case 'vpulse': return `${formatSI(p.v1, 'V')}…${formatSI(p.v2, 'V')} ${formatSI(p.freq, 'Hz')}`;
      case 'idc': return formatSI(p.value, 'A');
      case 'zener': return formatSI(p.vz, 'V');
      case 'switch': return p.closed ? 'closed' : 'open';
      case 'opamp': return '±' + formatSI(p.vsat, 'V');
      default: return '';
    }
  }

  Object.assign(EE, {
    GRID, DEFS, CATEGORIES, formatSI, parseSI, rotateVec, unrotateVec,
    createComponent, terminalPoints, wirePoints, valueLabel,
  });
})();
